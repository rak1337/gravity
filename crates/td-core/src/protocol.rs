//! The versioned JSON protocol: one request object in, one envelope out.
//! `{"op": "...", ...args}` → `{"ok": true, "result": {...}}` or
//! `{"ok": false, "error": {"kind": "...", "message": "..."}}`.
//! Every result carries `"model"` (what was computed) and `"kind"`: `exact` (closed form in
//! the stated metric), `1PN` (first post-Newtonian), or `numerical` (integrated, with an
//! error estimate).

use crate::bodies::{self, BODIES};
use crate::consts::{self, C, DAY, LY, YEAR};
use crate::earth::{self, Leg, Surface};
use crate::error::{Error, Res};
use crate::geodesic::{self, Kind, Limits, Start};
use crate::json::{self, Json};
use crate::num::{Rate, linspace, logspace};
use crate::{cosmo, gr, kerr, scenarios, sr};

pub const VERSION: &str = "1.0";
const MAX_REQUEST: usize = 1 << 20;
const MAX_POINTS: usize = 4096;

pub fn handle(text: &str) -> String {
    let out = if text.len() > MAX_REQUEST {
        Err(Error::budget("Request larger than 1 MiB"))
    } else {
        json::parse(text)
            .map_err(Error::invalid)
            .and_then(|j| dispatch(&j))
    };
    match out {
        Ok(r) => Json::obj()
            .set("ok", true)
            .set("result", r)
            .build()
            .to_string(),
        Err(e) => Json::obj()
            .set("ok", false)
            .set(
                "error",
                Json::obj()
                    .set("kind", e.kind_str())
                    .set("message", e.message)
                    .build(),
            )
            .build()
            .to_string(),
    }
}

struct Args<'a>(&'a Json);

impl Args<'_> {
    fn num(&self, k: &str) -> Res<f64> {
        self.0
            .get(k)
            .and_then(Json::as_f64)
            .filter(|v| v.is_finite())
            .ok_or_else(|| Error::invalid(format!("`{k}` must be a finite number")))
    }
    fn opt(&self, k: &str) -> Res<Option<f64>> {
        match self.0.get(k) {
            None | Some(Json::Null) => Ok(None),
            Some(_) => self.num(k).map(Some),
        }
    }
    fn or(&self, k: &str, d: f64) -> Res<f64> {
        Ok(self.opt(k)?.unwrap_or(d))
    }
    fn str(&self, k: &str) -> Option<&str> {
        self.0.get(k).and_then(Json::as_str)
    }
    fn flag(&self, k: &str) -> bool {
        self.0.get(k).and_then(Json::as_bool).unwrap_or(false)
    }
    fn count(&self, k: &str, d: usize, max: usize) -> Res<usize> {
        let n = self.or(k, d as f64)?;
        if !(n >= 2.0 && n <= max as f64) {
            return Err(Error::budget(format!("`{k}` must be between 2 and {max}")));
        }
        Ok(n as usize)
    }
}

fn arr(xs: impl IntoIterator<Item = f64>) -> Json {
    Json::Arr(xs.into_iter().map(Json::Num).collect())
}

/// The standard description of a clock rate. `offset` = 1 − dτ/dt (positive: runs slow);
/// `per_day_s` = seconds gained per reference day (negative: loses).
fn rate_json(r: Rate) -> Json {
    let off = r.offset();
    Json::obj()
        .set("rate", r.value())
        .set("ln_rate", r.0)
        .set("offset", off)
        .set("per_day_s", -off * DAY)
        .set("per_year_s", -off * YEAR)
        .set("redshift", (-r.0).exp_m1())
        .build()
}

fn with(mut base: Json, extra: Json) -> Json {
    if let (Json::Obj(a), Json::Obj(b)) = (&mut base, extra) {
        a.extend(b);
    }
    base
}

fn body_arg(a: &Args) -> Res<(f64, f64, &'static str)> {
    // Returns (GM, radius, name). Accepts a catalogue id or an explicit mass in solar masses.
    if let Some(id) = a.str("body") {
        let b = bodies::find(id).ok_or_else(|| Error::invalid(format!("Unknown body `{id}`")))?;
        return Ok((b.gm, b.radius, b.name));
    }
    let m = a.num("mass_solar")?;
    if !(m > 0.0) {
        return Err(Error::invalid("Mass must be positive"));
    }
    Ok((m * consts::GM_SUN, a.or("radius_m", 0.0)?, "Custom mass"))
}

fn kin_arg(a: &Args) -> Res<sr::Kin> {
    if let Some(b) = a.opt("beta")? {
        return sr::Kin::from_beta(b);
    }
    if let Some(v) = a.opt("speed_mps")? {
        return sr::Kin::from_beta(v / C);
    }
    if let Some(g) = a.opt("gamma")? {
        return sr::Kin::from_gamma(g);
    }
    if let Some(e) = a.opt("one_minus_beta")? {
        return sr::Kin::from_one_minus_beta(e);
    }
    if let Some(w) = a.opt("rapidity")? {
        return sr::Kin::from_rapidity(w);
    }
    if let Some(k) = a.opt("kinetic_over_rest")? {
        return sr::Kin::from_gamma_minus_one(k);
    }
    Err(Error::invalid(
        "Give one of beta, speed_mps, gamma, one_minus_beta, rapidity, kinetic_over_rest",
    ))
}

fn spin_arg(a: &Args) -> Res<kerr::Spin> {
    if let Some(e) = a.opt("one_minus_spin")? {
        return kerr::Spin::with_eps(a.or("spin_sign", 1.0)?, e);
    }
    kerr::Spin::new(a.num("spin")?)
}

fn surface_arg(a: &Args) -> Surface {
    if a.str("surface") == Some("ellipsoid") {
        Surface::Ellipsoid
    } else {
        Surface::Geoid
    }
}

fn dispatch(j: &Json) -> Res<Json> {
    let a = Args(j);
    let op = a.str("op").ok_or_else(|| Error::invalid("Missing `op`"))?;
    match op {
        "capabilities" => Ok(Json::obj()
            .set("version", VERSION)
            .set(
                "ops",
                Json::Arr(
                    OPS.iter()
                        .map(|&(o, d)| Json::obj().set("op", o).set("about", d).build())
                        .collect(),
                ),
            )
            .build()),
        "batch" => {
            let items = match j.get("requests") {
                Some(Json::Arr(x)) if x.len() <= 512 => x,
                _ => {
                    return Err(Error::invalid(
                        "`requests` must be an array of at most 512 requests",
                    ));
                }
            };
            Ok(Json::Arr(
                items
                    .iter()
                    .map(|r| match dispatch(r) {
                        Ok(v) => Json::obj().set("ok", true).set("result", v).build(),
                        Err(e) => Json::obj()
                            .set("ok", false)
                            .set(
                                "error",
                                Json::obj()
                                    .set("kind", e.kind_str())
                                    .set("message", e.message)
                                    .build(),
                            )
                            .build(),
                    })
                    .collect(),
            ))
        }
        "constants" => Ok(Json::Arr(
            consts::TABLE
                .iter()
                .map(|&(k, v, u, n)| {
                    Json::obj()
                        .set("key", k)
                        .set("value", v)
                        .set("unit", u)
                        .set("note", n)
                        .build()
                })
                .collect(),
        )),
        "bodies" => Ok(Json::Arr(
            BODIES
                .iter()
                .map(|b| {
                    let (rp, _) = kerr::horizons(
                        kerr::Spin::with_eps(1.0, (1.0 - b.spin).max(1e-300))
                            .unwrap_or(kerr::Spin { a: 0.0, eps: 1.0 }),
                    );
                    let rs = b.schwarzschild_radius();
                    let surface = if b.radius > rs {
                        gr::static_rate(rs, b.radius).ok()
                    } else {
                        None
                    };
                    Json::obj()
                        .set("id", b.id)
                        .set("name", b.name)
                        .set("kind", b.kind.as_str())
                        .set("gm", b.gm)
                        .set("mass_kg", b.gm / consts::G)
                        .set("mass_solar", b.gm / consts::GM_SUN)
                        .set("radius_m", b.radius)
                        .set("rs_m", rs)
                        .set(
                            "horizon_m",
                            if b.radius == 0.0 {
                                Json::Num(rp * b.m_geo())
                            } else {
                                Json::Null
                            },
                        )
                        .set("spin", b.spin)
                        .set("rotation_s", b.rotation)
                        .set("surface_speed", b.surface_speed())
                        .set(
                            "compactness",
                            if b.radius > 0.0 {
                                Json::Num(rs / b.radius)
                            } else {
                                Json::Num(1.0)
                            },
                        )
                        .set("surface", surface.map(rate_json))
                        .set("host", b.host.map(|h| h.0))
                        .set("note", b.note)
                        .build()
                })
                .collect(),
        )),

        // ── Special relativity ──
        "sr.kinematics" => {
            let k = kin_arg(&a)?;
            let mass = a.or("rest_energy_ev", 0.0)?;
            Ok(with(
                rate_json(k.rate),
                Json::obj()
                    .set("beta", k.beta)
                    .set("one_minus_beta", k.one_minus_beta)
                    .set("speed_mps", k.beta * C)
                    .set("gamma", k.gamma)
                    .set("gamma_minus_one", k.gamma_minus_one)
                    .set("rapidity", k.rapidity)
                    .set("momentum_over_mc", k.gamma * k.beta)
                    .set(
                        "energy_ev",
                        if mass > 0.0 {
                            Json::Num(mass * k.gamma)
                        } else {
                            Json::Null
                        },
                    )
                    .set("length_contraction", 1.0 / k.gamma)
                    .set(
                        "doppler_approach",
                        ((2.0 - k.one_minus_beta) / k.one_minus_beta).sqrt(),
                    )
                    .set(
                        "doppler_recede",
                        (k.one_minus_beta / (2.0 - k.one_minus_beta)).sqrt(),
                    )
                    .set("model", "Special relativity")
                    .set("kind", "exact")
                    .build(),
            ))
        }
        "sr.curve" => {
            // γ, dτ/dt and Doppler factors over β in log space of 1-β, for plotting.
            let n = a.count("n", 400, MAX_POINTS)?;
            let lo = a.or("min_one_minus_beta", 1e-8)?;
            let mut betas = Vec::with_capacity(n);
            for x in linspace(0.0, 1.0, n) {
                // Dense near 0 and near 1.
                let e = (lo.ln() * x).exp();
                betas.push(1.0 - e);
            }
            let ks: Vec<_> = betas
                .iter()
                .map(|&b| sr::Kin::from_one_minus_beta(1.0 - b).unwrap())
                .collect();
            Ok(Json::obj()
                .set("beta", arr(ks.iter().map(|k| k.beta)))
                .set("one_minus_beta", arr(ks.iter().map(|k| k.one_minus_beta)))
                .set("gamma", arr(ks.iter().map(|k| k.gamma)))
                .set("rate", arr(ks.iter().map(|k| k.rate.value())))
                .set("kind", "exact")
                .build())
        }
        "sr.doppler" => {
            let b = a.num("beta")?;
            let n = a.count("n", 181, MAX_POINTS)?;
            let th: Vec<f64> = linspace(0.0, std::f64::consts::PI, n).collect();
            Ok(Json::obj()
                .set("theta", arr(th.iter().copied()))
                .set(
                    "doppler",
                    arr(th.iter().map(|&t| sr::doppler(b, t).unwrap_or(f64::NAN))),
                )
                .set("aberrated", arr(th.iter().map(|&t| sr::aberrate(b, t))))
                .set(
                    "model",
                    "D = 1 / γ(1 − β cos θ); cos θ' = (cos θ + β)/(1 + β cos θ)",
                )
                .set("kind", "exact")
                .build())
        }
        "sr.compose" => {
            let (u, v) = (a.num("u")?, a.num("v")?);
            let w = sr::compose(u, v)?;
            Ok(Json::obj()
                .set("result", w)
                .set("galilean", u + v)
                .set("rapidity_sum", u.atanh() + v.atanh())
                .set("kind", "exact")
                .build())
        }
        "sr.boost" => {
            let beta = a.num("beta")?;
            let ev = match j.get("events") {
                Some(Json::Arr(x)) if x.len() <= MAX_POINTS => x,
                _ => return Err(Error::invalid("`events` must be an array of [ct, x] pairs")),
            };
            let mut out = Vec::with_capacity(ev.len());
            for e in ev {
                let p = match e {
                    Json::Arr(p) if p.len() == 2 => (p[0].as_f64(), p[1].as_f64()),
                    _ => (None, None),
                };
                let (ct, x) = match p {
                    (Some(a), Some(b)) => (a, b),
                    _ => return Err(Error::invalid("Each event is [ct, x]")),
                };
                let (ct2, x2) = sr::boost(beta, ct, x)?;
                out.push(arr([ct2, x2]));
            }
            Ok(Json::obj()
                .set("events", Json::Arr(out))
                .set("gamma", sr::Kin::from_beta(beta)?.gamma)
                .set("kind", "exact")
                .build())
        }
        "sr.rocket" => {
            let accel = a.or("accel_g", 1.0)? * consts::G0;
            let d = a.num("distance_ly")?;
            let j = sr::rocket(
                accel,
                d,
                a.opt("max_beta")?,
                a.flag("round_trip"),
                a.count("n", 400, MAX_POINTS)?,
            )?;
            let p = &j.points;
            Ok(Json::obj()
                .set("earth_time_yr", j.coordinate_time_yr)
                .set("ship_time_yr", j.proper_time_yr)
                .set("difference_yr", j.coordinate_time_yr - j.proper_time_yr)
                .set("peak_beta", j.peak_beta)
                .set("peak_gamma", j.peak_gamma)
                .set("one_minus_peak_beta", j.one_minus_peak_beta)
                .set("coast_yr", j.coast_time_yr)
                .set(
                    "phases",
                    Json::Arr(
                        j.phases
                            .iter()
                            .map(|&(n, tau, t)| {
                                Json::obj()
                                    .set("phase", n)
                                    .set("ship_yr", tau)
                                    .set("earth_yr", t)
                                    .build()
                            })
                            .collect(),
                    ),
                )
                .set("t", arr(p.iter().map(|q| q.t_yr)))
                .set("x", arr(p.iter().map(|q| q.x_ly)))
                .set("tau", arr(p.iter().map(|q| q.tau_yr)))
                .set("beta", arr(p.iter().map(|q| q.beta)))
                .set("gamma", arr(p.iter().map(|q| q.gamma)))
                .set("model", "Hyperbolic motion at constant proper acceleration")
                .set("kind", "exact")
                .build())
        }
        "sr.twin" => {
            // Instantaneous turnaround at constant speed: the textbook twin paradox.
            let k = kin_arg(&a)?;
            let d = a.num("distance_ly")?;
            if !(d > 0.0) {
                return Err(Error::invalid("Distance must be positive"));
            }
            let t = 2.0 * d / k.beta;
            let tau = t / k.gamma;
            Ok(Json::obj()
                .set("earth_time_yr", t)
                .set("ship_time_yr", tau)
                .set("difference_yr", t - tau)
                .set("beta", k.beta)
                .set("gamma", k.gamma)
                // The traveller's line of simultaneity meets Earth at t ∓ βd; it swings by 2βd.
                .set("simultaneity_jump_yr", 2.0 * d * k.beta)
                // Years of Earth's broadcast received: τ_out·√((1−β)/(1+β)) = d(1−β)/β outbound,
                // and the rest, d(1+β)/β, on the way home.
                .set("signals_out", d * k.one_minus_beta / k.beta)
                .set("signals_back", d * (2.0 - k.one_minus_beta) / k.beta)
                .set("model", "Two inertial legs with instantaneous turnaround")
                .set("kind", "exact")
                .build())
        }

        // ── Gravity: single body ──
        "clock.rate" => {
            let (gm, radius, name) = body_arg(&a)?;
            let rs = 2.0 * gm / consts::C2;
            let r = match (a.opt("r_m")?, a.opt("altitude_m")?, a.opt("r_over_rs")?) {
                (Some(r), _, _) => r,
                (_, Some(h), _) => radius + h,
                (_, _, Some(x)) => x * rs,
                _ => radius.max(rs * 1.0001),
            };
            let orbit = a.str("motion").unwrap_or("static");
            let (rate, beta, label) = match orbit {
                "static" => (gr::static_rate(rs, r)?, 0.0, "Static observer"),
                "circular" => (
                    gr::circular_rate(rs, r)?,
                    gr::circular_local_beta(rs, r),
                    "Circular geodesic orbit",
                ),
                "moving" => {
                    let b = a.or("speed_mps", 0.0)? / C;
                    (gr::moving_rate(rs, r, b)?, b, "Moving at given local speed")
                }
                "freefall" => {
                    // Falling radially from rest at infinity: local speed equals escape speed.
                    let b = (rs / r).sqrt();
                    (
                        gr::moving_rate(rs, r, b)?,
                        b,
                        "Radial free fall from infinity",
                    )
                }
                _ => {
                    return Err(Error::invalid(
                        "`motion` is static, circular, moving or freefall",
                    ));
                }
            };
            let grav = gr::static_rate(rs, r)?;
            let (weak, _) = {
                let u = gm / (r * consts::C2);
                (Rate(-u - 0.5 * beta * beta), ())
            };
            Ok(with(
                rate_json(rate),
                Json::obj()
                    .set("body", name)
                    .set("r_m", r)
                    .set("rs_m", rs)
                    .set("r_over_rs", r / rs)
                    .set("local_beta", beta)
                    .set("gravity_only", rate_json(grav))
                    .set("weak_field_estimate", weak.offset())
                    .set("escape_beta", (rs / r).sqrt())
                    .set("g_local", gm / (r * r) / (1.0 - rs / r).sqrt())
                    .set("model", format!("Schwarzschild exterior: {label}"))
                    .set("kind", "exact")
                    .build(),
            ))
        }
        "clock.profile" => {
            let (gm, radius, _) = body_arg(&a)?;
            let rs = 2.0 * gm / consts::C2;
            let lo = a
                .or(
                    "from_r_over_rs",
                    if radius > rs { radius / rs } else { 1.0001 },
                )?
                .max(1.0 + 1e-9);
            let hi = a.or("to_r_over_rs", lo * 1e4)?;
            let n = a.count("n", 300, MAX_POINTS)?;
            let xs: Vec<f64> = logspace(lo, hi, n).collect();
            let f = |g: &dyn Fn(f64) -> Res<Rate>| {
                arr(xs
                    .iter()
                    .map(|&x| g(x * rs).map(|r| r.value()).unwrap_or(f64::NAN)))
            };
            let off = |g: &dyn Fn(f64) -> Res<Rate>| {
                arr(xs
                    .iter()
                    .map(|&x| g(x * rs).map(|r| r.offset()).unwrap_or(f64::NAN)))
            };
            Ok(Json::obj()
                .set("r_over_rs", arr(xs.iter().copied()))
                .set("static", f(&|r| gr::static_rate(rs, r)))
                .set("circular", f(&|r| gr::circular_rate(rs, r)))
                .set("static_offset", off(&|r| gr::static_rate(rs, r)))
                .set("circular_offset", off(&|r| gr::circular_rate(rs, r)))
                .set("rs_m", rs)
                .set("kind", "exact")
                .build())
        }
        "clock.nested" => {
            let id = a.str("body").unwrap_or("earth");
            let b = bodies::find(id).ok_or_else(|| Error::invalid("Unknown body"))?;
            let r = b.radius + a.or("altitude_m", 0.0)?;
            let (rate, terms) = gr::nested(
                b,
                r,
                a.or("speed_mps", b.surface_speed())?,
                !a.flag("no_hosts"),
            )?;
            Ok(with(
                rate_json(rate),
                Json::obj()
                    .set(
                        "terms",
                        Json::Arr(
                            terms
                                .into_iter()
                                .map(|t| {
                                    Json::obj()
                                        .set("label", t.label)
                                        .set("value", t.value)
                                        .build()
                                })
                                .collect(),
                        ),
                    )
                    .set(
                        "model",
                        "Nested weak-field potentials, circular host orbits, speeds in quadrature",
                    )
                    .set("kind", "1PN")
                    .build(),
            ))
        }
        "clock.compare" => {
            // Two arbitrary clock.rate requests, compared.
            let x = j.get("a").ok_or_else(|| Error::invalid("Missing `a`"))?;
            let y = j.get("b").ok_or_else(|| Error::invalid("Missing `b`"))?;
            let ra = dispatch(&tag(x, "clock.rate"))?;
            let rb = dispatch(&tag(y, "clock.rate"))?;
            let la = ra.get("ln_rate").and_then(Json::as_f64).unwrap_or(0.0);
            let lb = rb.get("ln_rate").and_then(Json::as_f64).unwrap_or(0.0);
            Ok(with(
                rate_json(Rate(la - lb)),
                Json::obj()
                    .set("a", ra)
                    .set("b", rb)
                    .set("kind", "exact")
                    .build(),
            ))
        }

        // ── Earth ──
        "earth.clock" => {
            let lat = a.or("lat_deg", 0.0)?.to_radians();
            let c = earth::surface_clock(
                surface_arg(&a),
                lat,
                a.or("height_m", 0.0)?,
                a.or("east_mps", 0.0)?,
                a.or("north_mps", 0.0)?,
            )?;
            Ok(with(
                rate_json(c.rate),
                Json::obj()
                    .set("gravity", c.gravity)
                    .set("motion", c.motion)
                    .set("potential", c.potential)
                    .set("speed_inertial", c.speed_inertial)
                    .set("normal_gravity", earth::normal_gravity(lat))
                    .set("reference", "TT (geoid clock)")
                    .set(
                        "model",
                        if surface_arg(&a) == Surface::Geoid {
                            "Chronometric geodesy: W0 − ∫g dh, GRS80"
                        } else {
                            "WGS84 ellipsoid, zonal J2–J4, rotation"
                        },
                    )
                    .set("kind", "1PN")
                    .build(),
            ))
        }
        "earth.height_profile" => {
            let lat = a.or("lat_deg", 45.0)?.to_radians();
            let hi = a.or("max_height_m", 1e4)?;
            let n = a.count("n", 200, MAX_POINTS)?;
            let hs: Vec<f64> = linspace(0.0, hi, n).collect();
            Ok(Json::obj()
                .set("height_m", arr(hs.iter().copied()))
                .set(
                    "offset",
                    arr(hs.iter().map(|&h| {
                        earth::surface_clock(Surface::Geoid, lat, h, 0.0, 0.0)
                            .map(|c| c.rate.offset())
                            .unwrap_or(f64::NAN)
                    })),
                )
                .set(
                    "linear",
                    arr(hs
                        .iter()
                        .map(|&h| -earth::normal_gravity(lat) * h / consts::C2)),
                )
                .set("kind", "1PN")
                .build())
        }
        "earth.orbit" => {
            let a_m = match (a.opt("a_m")?, a.opt("altitude_m")?) {
                (Some(x), _) => x,
                (_, Some(h)) => consts::R_EARTH_EQ + h,
                _ => return Err(Error::invalid("Give a_m or altitude_m")),
            };
            let o = earth::orbit_clock(a_m, a.or("e", 0.0)?)?;
            Ok(with(
                rate_json(o.rate),
                Json::obj()
                    .set("gravity", o.gravity)
                    .set("motion", o.motion)
                    .set("periodic_amplitude_s", o.periodic_amplitude)
                    .set("period_s", o.period)
                    .set("speed_mps", o.speed_mean)
                    .set("reference", "TT (geoid clock)")
                    .set(
                        "model",
                        "Keplerian orbit, monopole, orbit-averaged; J2 neglected",
                    )
                    .set("kind", "1PN")
                    .build(),
            ))
        }
        "earth.altitude_sweep" => {
            let n = a.count("n", 300, MAX_POINTS)?;
            let lo = a.or("from_altitude_m", 1e5)?;
            let hi = a.or("to_altitude_m", 1e8)?;
            let hs: Vec<f64> = logspace(lo, hi, n).collect();
            let os: Vec<_> = hs
                .iter()
                .map(|&h| earth::orbit_clock(consts::R_EARTH_EQ + h, 0.0).ok())
                .collect();
            let g = |f: &dyn Fn(&earth::OrbitClock) -> f64| {
                arr(os.iter().map(|o| o.as_ref().map(f).unwrap_or(f64::NAN)))
            };
            Ok(Json::obj()
                .set("altitude_m", arr(hs.iter().copied()))
                .set("total", g(&|o| -o.rate.offset()))
                .set("gravity", g(&|o| o.gravity))
                .set("motion", g(&|o| o.motion))
                .set(
                    "crossover_altitude_m",
                    earth::crossover_radius() - consts::R_EARTH_EQ,
                )
                .set("kind", "1PN")
                .build())
        }
        "earth.trip" => {
            let legs = match j.get("legs") {
                Some(Json::Arr(x)) => x,
                _ => return Err(Error::invalid("`legs` must be an array")),
            };
            let mut ls = Vec::with_capacity(legs.len());
            for l in legs {
                let la = Args(l);
                ls.push(Leg {
                    hours: la.num("hours")?,
                    height: la.or("height_m", 0.0)?,
                    lat: la.or("lat_deg", 0.0)?.to_radians(),
                    speed: la.or("speed_mps", 0.0)?,
                    heading: la.or("heading_deg", 90.0)?.to_radians(),
                });
            }
            let t = earth::trip(
                &ls,
                a.or("home_lat_deg", 0.0)?.to_radians(),
                a.or("home_height_m", 0.0)?,
            )?;
            Ok(Json::obj()
                .set("total_s", t.total)
                .set("gravity_s", t.gravity)
                .set("motion_s", t.motion)
                .set(
                    "legs",
                    Json::Arr(
                        t.legs
                            .iter()
                            .map(|&(d, g, m)| {
                                Json::obj()
                                    .set("total_s", d)
                                    .set("gravity_s", g)
                                    .set("motion_s", m)
                                    .build()
                            })
                            .collect(),
                    ),
                )
                .set(
                    "model",
                    "Earth-centred inertial frame, WGS84 zonal potential",
                )
                .set("kind", "1PN")
                .build())
        }

        // ── Kerr ──
        "kerr.properties" => {
            let s = spin_arg(&a)?;
            let (rp, rm) = horizons_json(s);
            let n = a.count("n", 240, MAX_POINTS)?;
            let ip = kerr::isco(s, true);
            let ir = kerr::isco(s, false);
            let rs: Vec<f64> = logspace(rp * (1.0 + 1e-6), 40.0, n).collect();
            let rate = |f: &dyn Fn(f64) -> Res<Rate>| {
                arr(rs
                    .iter()
                    .map(|&r| f(r).map(|x| x.value()).unwrap_or(f64::NAN)))
            };
            let th = std::f64::consts::FRAC_PI_2;
            Ok(Json::obj()
                .set("spin", s.a)
                .set("one_minus_spin", s.eps)
                .set("horizon_outer", rp)
                .set("horizon_inner", rm)
                .set("ergosphere_equator", kerr::ergosphere(s, th))
                .set("isco_prograde", ip)
                .set("isco_retrograde", ir)
                .set("photon_prograde", kerr::photon_orbit(s, true))
                .set("photon_retrograde", kerr::photon_orbit(s, false))
                .set(
                    "isco_rate_prograde",
                    rate_json(kerr::circular_rate(s, ip, true)?),
                )
                .set(
                    "isco_rate_retrograde",
                    rate_json(kerr::circular_rate(s, ir, false)?),
                )
                .set("horizon_omega", s.a / (2.0 * rp))
                .set(
                    "ergo_shape",
                    arr(linspace(0.0, std::f64::consts::PI, 91).map(|t| kerr::ergosphere(s, t))),
                )
                .set("r", arr(rs.iter().copied()))
                .set("zamo", rate(&|r| kerr::zamo_rate(s, r, th)))
                .set("static", rate(&|r| kerr::static_rate(s, r, th)))
                .set("prograde", rate(&|r| kerr::circular_rate(s, r, true)))
                .set("retrograde", rate(&|r| kerr::circular_rate(s, r, false)))
                .set(
                    "frame_dragging",
                    arr(rs.iter().map(|&r| kerr::frame_dragging(s, r, th))),
                )
                .set("units", "G = c = M = 1")
                .set("kind", "exact")
                .build())
        }
        "kerr.rate" => {
            let s = spin_arg(&a)?;
            let r = a.num("r")?;
            let th = a.or("theta_deg", 90.0)?.to_radians();
            let who = a.str("observer").unwrap_or("prograde");
            let rate = match who {
                "prograde" => kerr::circular_rate(s, r, true)?,
                "retrograde" => kerr::circular_rate(s, r, false)?,
                "zamo" => kerr::zamo_rate(s, r, th)?,
                "static" => kerr::static_rate(s, r, th)?,
                _ => {
                    return Err(Error::invalid(
                        "`observer` is prograde, retrograde, zamo or static",
                    ));
                }
            };
            Ok(with(
                rate_json(rate),
                Json::obj()
                    .set("frame_dragging", kerr::frame_dragging(s, r, th))
                    .set("kind", "exact")
                    .build(),
            ))
        }
        "kerr.solve" => {
            let target = match (a.opt("rate")?, a.opt("hours_per_years")?) {
                (Some(r), _) => r,
                // e.g. 1 hour per 7 years
                (_, Some(y)) => 3600.0 / (y * YEAR),
                _ => return Err(Error::invalid("Give `rate` or `hours_per_years`")),
            };
            let eps = kerr::spin_for_isco_rate(target)?;
            let s = kerr::Spin::with_eps(1.0, eps)?;
            Ok(Json::obj()
                .set("one_minus_spin", eps)
                .set("isco", kerr::isco(s, true))
                .set("rate", target)
                .set("years_per_hour", 1.0 / target / YEAR * 3600.0)
                .set("model", "Kerr prograde ISCO, solved for spin")
                .set("kind", "numerical")
                .build())
        }

        // ── Geodesics ──
        "geodesic.schwarzschild" => {
            let kind = if a.str("kind") == Some("null") {
                Kind::Null
            } else {
                Kind::Timelike
            };
            let r0 = a.num("r")?;
            let (e, l, rd) = if let (Some(rp), Some(ra)) = (a.opt("periapsis")?, a.opt("apoapsis")?)
            {
                let (e, l) = geodesic::bound_orbit(rp, ra)?;
                (e, l, 0.0)
            } else {
                geodesic::constants(
                    kind,
                    Start {
                        r: r0,
                        beta_r: a.or("beta_r", 0.0)?,
                        beta_phi: a.or("beta_phi", 0.0)?,
                    },
                )?
            };
            let r_start = if a.opt("periapsis")?.is_some() {
                a.num("periapsis")?
            } else {
                r0
            };
            let lim = Limits {
                max_tau: a.or("max_tau", 5000.0)?,
                r_max: a.or("r_max", 500.0)?,
                max_samples: a.count("n", 2000, 20_000)?,
                max_steps: 400_000,
                tol: a.or("tol", 1e-10)?.clamp(1e-14, 1e-4),
            };
            let p = geodesic::integrate(kind, e, l, r_start, rd, &lim)?;
            let s = &p.samples;
            let m = a.or("mass_solar", 1.0)? * consts::GM_SUN / consts::C2;
            let pre: Vec<f64> = p
                .periapses
                .windows(2)
                .map(|w| w[1].1 - w[0].1 - 2.0 * std::f64::consts::PI)
                .collect();
            Ok(Json::obj()
                .set("energy", p.energy)
                .set("angular_momentum", p.ang_mom)
                .set("fate", p.fate)
                .set("steps", p.steps)
                .set("max_constraint_error", p.max_constraint_error)
                .set("tau", arr(s.iter().map(|q| q.tau)))
                .set("t", arr(s.iter().map(|q| q.t)))
                .set("r", arr(s.iter().map(|q| q.r)))
                .set("phi", arr(s.iter().map(|q| q.phi)))
                .set("precession_per_orbit", arr(pre))
                .set("m_seconds", m / C)
                .set("m_meters", m)
                .set("units", "G = c = M = 1")
                .set(
                    "model",
                    "Schwarzschild equatorial geodesic, Dormand–Prince 5(4)",
                )
                .set("kind", "numerical")
                .build())
        }
        "lensing.deflection" => {
            let n = a.count("n", 200, MAX_POINTS)?;
            let bc = 27f64.sqrt();
            let lo = a.or("from_b", bc * (1.0 + 1e-6))?.max(bc * (1.0 + 1e-9));
            let hi = a.or("to_b", 1000.0)?;
            let bs: Vec<f64> = logspace(lo - bc, hi - bc, n).map(|x| x + bc).collect();
            Ok(Json::obj()
                .set("b", arr(bs.iter().copied()))
                .set(
                    "alpha",
                    arr(bs
                        .iter()
                        .map(|&b| geodesic::deflection(b).unwrap_or(f64::NAN))),
                )
                .set("weak", arr(bs.iter().map(|&b| 4.0 / b)))
                .set("b_critical", bc)
                .set("units", "G = c = M = 1")
                .set("kind", "numerical")
                .build())
        }

        // ── Cosmology ──
        "cosmo.at" => {
            let m = model_arg(&a)?;
            let r = cosmo::at(m, a.or("z", 1.0)?)?;
            Ok(cosmo_json(&r))
        }
        "cosmo.curve" => {
            let m = model_arg(&a)?;
            let n = a.count("n", 200, 1000)?;
            let zmax = a.or("z_max", 20.0)?;
            let rows: Vec<_> = logspace(1e-3, zmax, n)
                .filter_map(|z| cosmo::at(m, z).ok())
                .collect();
            Ok(Json::obj()
                .set("z", arr(rows.iter().map(|r| r.z)))
                .set("age_gyr", arr(rows.iter().map(|r| r.age_gyr)))
                .set("lookback_gyr", arr(rows.iter().map(|r| r.lookback_gyr)))
                .set("luminosity_mpc", arr(rows.iter().map(|r| r.luminosity_mpc)))
                .set("comoving_mpc", arr(rows.iter().map(|r| r.comoving_mpc)))
                .set(
                    "age_now_gyr",
                    rows.first().map(|r| r.age_now_gyr).unwrap_or(f64::NAN),
                )
                .set("kind", "numerical")
                .build())
        }

        "scenarios" => {
            let all = scenarios::all()?;
            Ok(Json::Arr(
                all.into_iter()
                    .map(|s| {
                        with(
                            rate_json(s.rate),
                            Json::obj()
                                .set("id", s.id)
                                .set("name", s.name)
                                .set("group", s.group)
                                .set("clock", s.clock)
                                .set("reference", s.reference)
                                .set("span_s", s.span_s)
                                .set("accumulated_s", s.rate.0.exp_m1() * s.span_s)
                                .set("model", s.model)
                                .set("kind", s.kind)
                                .set("measured", s.measured)
                                .set("cause", s.cause)
                                .build(),
                        )
                    })
                    .collect(),
            ))
        }
        "units" => Ok(Json::obj()
            .set("ly_m", LY)
            .set("year_s", YEAR)
            .set("day_s", DAY)
            .set("c", C)
            .build()),
        _ => Err(Error::unsupported(format!("Unknown op `{op}`"))),
    }
}

fn horizons_json(s: kerr::Spin) -> (f64, f64) {
    kerr::horizons(s)
}

fn model_arg(a: &Args) -> Res<cosmo::Model> {
    let p = cosmo::Model::PLANCK18;
    let om = a.or("omega_m", p.om)?;
    let or = a.or("omega_r", p.or)?;
    let ol = if a.flag("flat") {
        1.0 - om - or
    } else {
        a.or("omega_l", p.ol)?
    };
    Ok(cosmo::Model {
        h0: a.or("h0", p.h0)?,
        om,
        ol,
        or,
    })
}

fn cosmo_json(r: &cosmo::AtZ) -> Json {
    Json::obj()
        .set("z", r.z)
        .set("dilation", r.dilation)
        .set("age_gyr", r.age_gyr)
        .set("lookback_gyr", r.lookback_gyr)
        .set("age_now_gyr", r.age_now_gyr)
        .set("comoving_mpc", r.comoving_mpc)
        .set("luminosity_mpc", r.luminosity_mpc)
        .set("angular_mpc", r.angular_mpc)
        .set("hubble", r.hubble_rate)
        .set(
            "model",
            "FLRW, Λ + matter + radiation, numerical quadrature",
        )
        .set("kind", "numerical")
        .build()
}

fn tag(j: &Json, op: &str) -> Json {
    match j {
        Json::Obj(kv) => {
            let mut kv: Vec<_> = kv.iter().filter(|(k, _)| k != "op").cloned().collect();
            kv.push(("op".into(), Json::Str(op.into())));
            Json::Obj(kv)
        }
        other => other.clone(),
    }
}

pub const OPS: &[(&str, &str)] = &[
    ("capabilities", "List operations and protocol version"),
    ("batch", "Run up to 512 requests in one call"),
    ("constants", "Physical constants used by the engine"),
    ("bodies", "Catalogue of bodies with surface clock rates"),
    (
        "sr.kinematics",
        "γ, rapidity, 1−β, Doppler and clock rate from any speed measure",
    ),
    ("sr.curve", "γ and dτ/dt across speeds, dense near c"),
    ("sr.doppler", "Doppler factor and aberration against angle"),
    ("sr.compose", "Relativistic velocity addition"),
    ("sr.boost", "Lorentz-transform events"),
    ("sr.rocket", "Constant-acceleration journey with worldline"),
    ("sr.twin", "Twin paradox with instantaneous turnaround"),
    (
        "clock.rate",
        "Exact Schwarzschild clock: static, orbiting, moving, falling",
    ),
    ("clock.profile", "Clock rate against radius"),
    (
        "clock.nested",
        "Weak-field budget through nested potentials (e.g. Earth in the Sun's field)",
    ),
    ("clock.compare", "Ratio of two clock.rate requests"),
    (
        "earth.clock",
        "Clock on Earth relative to TT, geoid or ellipsoid model",
    ),
    (
        "earth.height_profile",
        "Rate against height above the geoid",
    ),
    ("earth.orbit", "Satellite clock relative to TT"),
    (
        "earth.altitude_sweep",
        "Gravity and speed terms against orbital altitude",
    ),
    (
        "earth.trip",
        "Hafele–Keating-style flight relative to a ground clock",
    ),
    (
        "kerr.properties",
        "Horizons, ergosphere, ISCO, photon orbits and clock curves of a Kerr hole",
    ),
    ("kerr.rate", "Kerr clock for a chosen observer"),
    (
        "kerr.solve",
        "Spin needed for a given ISCO time dilation (Miller's planet)",
    ),
    (
        "geodesic.schwarzschild",
        "Integrate a timelike or null equatorial geodesic",
    ),
    (
        "lensing.deflection",
        "Light-bending angle against impact parameter",
    ),
    (
        "cosmo.at",
        "Age, lookback, distances and dilation at redshift z",
    ),
    ("cosmo.curve", "Cosmological quantities against redshift"),
    ("scenarios", "Worked comparisons across the universe"),
];

#[cfg(test)]
mod tests {
    use super::handle;

    #[test]
    fn every_op_answers() {
        let reqs = [
            r#"{"op":"capabilities"}"#,
            r#"{"op":"constants"}"#,
            r#"{"op":"bodies"}"#,
            r#"{"op":"sr.kinematics","gamma":2}"#,
            r#"{"op":"sr.curve","n":10}"#,
            r#"{"op":"sr.doppler","beta":0.5,"n":5}"#,
            r#"{"op":"sr.compose","u":0.5,"v":0.5}"#,
            r#"{"op":"sr.boost","beta":0.5,"events":[[1,0],[0,1]]}"#,
            r#"{"op":"sr.rocket","distance_ly":4.2,"n":10}"#,
            r#"{"op":"sr.twin","beta":0.8,"distance_ly":4}"#,
            r#"{"op":"clock.rate","body":"earth","motion":"circular","altitude_m":400000}"#,
            r#"{"op":"clock.profile","body":"sun","n":10}"#,
            r#"{"op":"clock.nested","body":"earth"}"#,
            r#"{"op":"clock.compare","a":{"body":"earth","altitude_m":1000},"b":{"body":"earth"}}"#,
            r#"{"op":"earth.clock","lat_deg":45,"height_m":100}"#,
            r#"{"op":"earth.height_profile","n":10}"#,
            r#"{"op":"earth.orbit","altitude_m":20200000}"#,
            r#"{"op":"earth.altitude_sweep","n":10}"#,
            r#"{"op":"earth.trip","legs":[{"hours":10,"height_m":10000,"speed_mps":250}]}"#,
            r#"{"op":"kerr.properties","spin":0.9,"n":10}"#,
            r#"{"op":"kerr.rate","spin":0.9,"r":5,"observer":"zamo"}"#,
            r#"{"op":"kerr.solve","hours_per_years":7}"#,
            r#"{"op":"geodesic.schwarzschild","r":10,"beta_phi":0.4,"n":50,"max_tau":200}"#,
            r#"{"op":"lensing.deflection","n":10}"#,
            r#"{"op":"cosmo.at","z":2}"#,
            r#"{"op":"cosmo.curve","n":10}"#,
            r#"{"op":"scenarios"}"#,
        ];
        for r in reqs {
            let out = handle(r);
            assert!(out.starts_with(r#"{"ok":true"#), "{r} → {out}");
        }
        assert_eq!(reqs.len(), super::OPS.len() - 1);
    }

    #[test]
    fn twin_signals_cover_earth_time() {
        // β = 0.8 over 4 ly: Earth ages 10 years, the traveller sees 1 year outbound and 9 inbound.
        let out = handle(r#"{"op":"sr.twin","beta":0.8,"distance_ly":4}"#);
        let num = |k: &str| -> f64 {
            let i = out.find(&format!("\"{k}\":")).unwrap() + k.len() + 3;
            let j = out[i..].find([',', '}']).unwrap();
            out[i..i + j].parse().unwrap()
        };
        assert!((num("signals_out") - 1.0).abs() < 1e-12);
        assert!((num("signals_back") - 9.0).abs() < 1e-12);
        assert!((num("ship_time_yr") - 6.0).abs() < 1e-12);
    }

    #[test]
    fn errors_are_envelopes() {
        assert!(handle("nope").contains(r#""kind":"invalid""#));
        assert!(handle(r#"{"op":"sr.kinematics","beta":1.5}"#).contains(r#""kind":"domain""#));
        assert!(
            handle(r#"{"op":"clock.rate","mass_solar":1,"r_m":100}"#)
                .contains(r#""kind":"domain""#)
        );
        assert!(handle(r#"{"op":"warp"}"#).contains(r#""kind":"unsupported""#));
    }
}

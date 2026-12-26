//! The versioned JSON protocol: one request object in, one envelope out.
//! `{"op": "...", ...args}` → `{"ok": true, "result": {...}}` or
//! `{"ok": false, "error": {"kind": "...", "message": "..."}}`.
//! Every result carries `"model"` (what was computed) and `"kind"`: `exact` (closed form in
//! the stated metric), `1PN` (first post-Newtonian), `leading` (lowest order in an expansion,
//! such as the quadrupole formula), or `numerical` (integrated, with an
//! error estimate).

use crate::bodies::{self, BODIES};
use crate::consts::{self, C, DAY, LY, YEAR};
use crate::earth::{self, Leg, Surface};
use crate::error::{Error, Res};
use crate::geodesic::{self, Kind, Limits, Start};
use crate::json::{self, Json};
use crate::num::{Rate, linspace, logspace};
use crate::{
    cosmo, frontiers, galaxy, gr, horizon, kerr, landmarks, motion, rays, scenarios, ship, sights,
    sr, universe, zoom,
};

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
            if !(lo > 0.0 && lo < 1.0) {
                return Err(Error::domain("min_one_minus_beta must lie between 0 and 1"));
            }
            // Spaced evenly in ln(1 − β), so the curve is dense near c. 1 − β is carried as is:
            // forming β first would round it to 1 long before 1e-16.
            let ks = linspace(0.0, 1.0, n)
                .map(|x| sr::Kin::from_one_minus_beta((lo.ln() * x).exp()))
                .collect::<Result<Vec<_>, _>>()?;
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
            let doppler = th
                .iter()
                .map(|&t| sr::doppler(b, t))
                .collect::<Result<Vec<_>, _>>()?;
            Ok(Json::obj()
                .set("theta", arr(th.iter().copied()))
                .set("doppler", arr(doppler))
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
            if !(k.beta > 0.0) {
                return Err(Error::domain("The travelling twin must move"));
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

        "kerr.shadow" => {
            let s = spin_arg(&a)?;
            let inc = a.or("inclination_deg", 90.0)?;
            let n = a.count("n", 180, MAX_POINTS / 2)?;
            let sh = kerr::shadow(s, inc.to_radians(), n)?;
            // θ_g = GM/(c² D) in µas for the two Event Horizon Telescope targets.
            let theta_g = |m_solar: f64, d_m: f64| {
                m_solar * consts::GM_SUN / consts::C2 / d_m * 180.0 / std::f64::consts::PI * 3.6e9
            };
            let target = |name: &str, m: f64, d_m: f64, ring: f64, err: f64| {
                let tg = theta_g(m, d_m);
                Json::obj()
                    .set("name", name)
                    .set("mass_solar", m)
                    .set("distance_m", d_m)
                    .set("theta_g_uas", tg)
                    .set("predicted_uas", sh.area_diameter * tg)
                    .set("eht_ring_uas", ring)
                    .set("eht_error_uas", err)
                    .build()
            };
            Ok(Json::obj()
                .set("spin", s.a)
                .set("inclination_deg", inc)
                .set("alpha", arr(sh.alpha.iter().copied()))
                .set("beta", arr(sh.beta.iter().copied()))
                .set("width", sh.width)
                .set("height", sh.height)
                .set("shift", sh.shift)
                .set("area_diameter", sh.area_diameter)
                .set("schwarzschild_diameter", 2.0 * 27f64.sqrt())
                .set(
                    "targets",
                    Json::Arr(vec![
                        // M87*: 6.5e9 M☉ at 16.8 Mpc; EHT 2019 ring 42 ± 3 µas.
                        target("M87*", 6.5e9, 16.8 * consts::MPC, 42.0, 3.0),
                        // Sgr A*: 4.0e6 M☉ at 8.15 kpc; EHT 2022 ring 51.8 ± 2.3 µas.
                        target("Sgr A*", 4.0e6, 8.15e3 * consts::PC, 51.8, 2.3),
                    ]),
                )
                .set("units", "G = c = M = 1 (α, β); µas for targets")
                .set(
                    "model",
                    "Kerr critical curve (Bardeen 1973) for a distant observer; the EHT ring is the emission ring, which tracks the critical curve to ~10%",
                )
                .set("kind", "exact")
                .build())
        }
        "kerr.disk" => {
            let s = spin_arg(&a)?;
            let r_out = a.or("r_out", 30.0)?;
            let n = a.count("n", 64, MAX_POINTS)?;
            let m = a.or("mass_solar", 10.0)?;
            let edd = a.or("eddington", 0.1)?;
            if !(m > 0.0 && edd > 0.0) {
                return Err(Error::domain(
                    "`mass_solar` and `eddington` must be positive",
                ));
            }
            let d = kerr::disk(s, r_out, n)?;
            // Eddington luminosity 4πGMm_p c/σ_T, per solar mass.
            const L_EDD_SUN: f64 = 1.257e31;
            const SIGMA_SB: f64 = 5.670_374_419e-8;
            const K_B: f64 = 1.380_649e-23;
            const KEV: f64 = 1.602_176_634e-16;
            let lum = edd * L_EDD_SUN * m;
            let mdot = lum / (d.efficiency * consts::C2);
            let rg = m * consts::GM_SUN / consts::C2;
            let t_peak = (d.flux_peak * mdot * consts::C2 / (rg * rg) / SIGMA_SB).powf(0.25);
            Ok(Json::obj()
                .set("spin", s.a)
                .set("r_in", d.r_in)
                .set("efficiency", d.efficiency)
                .set("r", arr(d.r.iter().copied()))
                .set("flux", arr(d.flux.iter().copied()))
                .set(
                    "temperature_rel",
                    arr(d.flux.iter().map(|f| (f / d.flux_peak).max(0.0).powf(0.25))),
                )
                .set("r_peak", d.r_peak)
                .set("flux_peak", d.flux_peak)
                .set("r_half", d.r_half)
                .set("mass_solar", m)
                .set("eddington", edd)
                .set("luminosity_w", lum)
                .set("mdot_kg_s", mdot)
                .set("t_peak_k", t_peak)
                .set("peak_photon_kev", 2.821 * K_B * t_peak / KEV)
                .set(
                    "units",
                    "G = c = M = 1; flux in Ṁ/M² per face, in the gas frame",
                )
                .set(
                    "model",
                    "Novikov–Thorne thin disk (Page & Thorne 1974), prograde, inner edge at the ISCO, zero torque there",
                )
                .set("kind", "numerical")
                .build())
        }
        "kerr.infall" => {
            let s = spin_arg(&a)?;
            let r0 = a.or("r_start", 20.0)?;
            let n = a.count("n", 240, MAX_POINTS)?;
            let pts = kerr::infall(s, r0, n)?;
            let (rp, rm) = kerr::horizons(s);
            let col = |f: &dyn Fn(&kerr::FallPoint) -> f64| arr(pts.iter().map(f));
            let m = a.or("mass_solar", 1.0)?;
            if !(m > 0.0) {
                return Err(Error::domain("`mass_solar` must be positive"));
            }
            Ok(Json::obj()
                .set("spin", s.a)
                .set("r_start", r0)
                .set("r", col(&|p| p.r))
                .set("tau", col(&|p| p.tau))
                .set("t", col(&|p| p.t))
                .set("phi", col(&|p| p.phi))
                .set("rate", col(&|p| p.rate))
                .set("v_zamo", col(&|p| p.v_zamo))
                .set("tau_to_horizon", kerr::fall_tau(s, r0, rp))
                .set("tau_to_inner_horizon", kerr::fall_tau(s, r0, rm))
                .set("tau_to_singularity", kerr::fall_tau(s, r0, 0.0))
                .set("horizon_outer", rp)
                .set("horizon_inner", rm)
                .set("mass_solar", m)
                .set("time_unit_s", m * consts::GM_SUN / (consts::C2 * C))
                .set("units", "G = c = M = 1; multiply times by time_unit_s for seconds")
                .set(
                    "model",
                    "Kerr equatorial plunge from rest at infinity (E = 1, L = 0); speed measured by the local ZAMO",
                )
                .set("kind", "numerical")
                .build())
        }

        "kerr.rays" => {
            let s = spin_arg(&a)?;
            let body = match a.str("body").unwrap_or("light") {
                "light" => rays::Body::Light,
                "matter" => rays::Body::Matter(a.or("speed", 0.0)?),
                other => return Err(Error::invalid(format!("Unknown body `{other}`"))),
            };
            let list = match j.get("rays") {
                Some(Json::Arr(x)) if !x.is_empty() && x.len() <= 64 => x,
                _ => {
                    return Err(Error::invalid(
                        "`rays` must be 1 to 64 [x, y, dir_deg] triples",
                    ));
                }
            };
            let mut launches = Vec::with_capacity(list.len());
            for r in list {
                let t = match r {
                    Json::Arr(p) if p.len() == 3 => (p[0].as_f64(), p[1].as_f64(), p[2].as_f64()),
                    _ => (None, None, None),
                };
                match t {
                    (Some(x), Some(y), Some(d))
                        if x.is_finite() && y.is_finite() && d.is_finite() =>
                    {
                        launches.push(rays::Launch {
                            x,
                            y,
                            dir: d.to_radians(),
                        })
                    }
                    _ => return Err(Error::invalid("Each ray is [x, y, dir_deg]")),
                }
            }
            let far = launches
                .iter()
                .map(|l| l.x.hypot(l.y))
                .fold(0.0f64, f64::max);
            let lim = rays::Limits {
                r_escape: a.or("r_escape", (far * 1.25).max(30.0))?,
                max_lambda: a.or("max_lambda", 4000.0)?.clamp(1.0, 1e5),
                max_steps: 120_000,
                samples: a.count("n", 300, 1200)?,
            };
            let m = a.or("mass_solar", 1.0)?;
            if !(m > 0.0) {
                return Err(Error::domain("`mass_solar` must be positive"));
            }
            let (rp, rm) = kerr::horizons(s);
            let mut out = Vec::with_capacity(launches.len());
            let mut worst: f64 = 0.0;
            for l in &launches {
                let r = rays::trace(s, body, l, &lim)?;
                worst = worst.max(r.max_constraint_error);
                out.push(
                    Json::obj()
                        .set("fate", r.fate)
                        .set("x", arr(r.x))
                        .set("y", arr(r.y))
                        .set("r", arr(r.r))
                        .set("lambda", arr(r.lambda))
                        .set(
                            "zamo_energy",
                            Json::Arr(r.zamo_energy.into_iter().map(Json::from).collect()),
                        )
                        .set("horizon_index", r.horizon_index)
                        .set("lambda_horizon", r.lambda_horizon)
                        .set("turns", r.turns)
                        .set("energy", r.energy)
                        .set("ang_mom", r.ang_mom)
                        .build(),
                );
            }
            Ok(Json::obj()
                .set("spin", s.a)
                .set("body", if body == rays::Body::Light { "light" } else { "matter" })
                .set("horizon_outer", rp)
                .set("horizon_inner", rm)
                .set("horizon_radius_drawn", (rp * rp + s.a * s.a).sqrt())
                .set("inner_radius_drawn", (rm * rm + s.a * s.a).sqrt())
                .set("rays", Json::Arr(out))
                .set("max_constraint_error", worst)
                .set("mass_solar", m)
                .set("time_unit_s", m * consts::GM_SUN / (consts::C2 * C))
                .set(
                    "units",
                    "G = c = M = 1; multiply proper times by time_unit_s for seconds; x, y are Kerr–Schild (x + iy = (r + ia)e^{iφ̃}); lambda is affine for light, proper time in M for matter",
                )
                .set(
                    "model",
                    "Kerr equatorial geodesics in ingoing Kerr coordinates, launched in the local ZAMO frame, followed to the inner horizon",
                )
                .set("kind", "numerical")
                .build())
        }

        // ── Through the horizon (Painlevé–Gullstrand rain frame) ──
        "horizon.fall" => {
            let r0 = a.or("r_start", 30.0)?;
            let r1 = a.or("r_end", 0.03)?;
            let n = a.count("n", 1200, MAX_POINTS)?;
            let m = a.or("mass_solar", 10.0)?;
            if !(m > 0.0) {
                return Err(Error::domain("`mass_solar` must be positive"));
            }
            let len = a.or("body_m", 2.0)?;
            if !(len > 0.0) {
                return Err(Error::domain("`body_m` must be positive"));
            }
            let pts = horizon::fall(r0, r1, n)?;
            let col = |f: &dyn Fn(&horizon::FallPoint) -> f64| arr(pts.iter().map(f));
            Ok(Json::obj()
                .set("r_start", r0)
                .set("r", col(&|p| p.r))
                .set("tau", col(&|p| p.tau))
                .set("tau_left", col(&|p| p.tau_left))
                .set("beta", col(&|p| p.beta))
                .set("out_light", col(&|p| p.out_light))
                .set("in_light", col(&|p| -1.0 - p.beta))
                .set("sky_up", col(&|p| p.sky_up))
                .set("t", col(&|p| p.t))
                .set("tidal_g", col(&|p| horizon::tidal_g(m, p.r, len)))
                .set("tau_to_horizon", horizon::tau_left(r0) - horizon::tau_left(2.0))
                .set("tau_horizon_to_singularity", horizon::tau_left(2.0))
                .set("tidal_g_at_horizon", horizon::tidal_g(m, 2.0, len))
                .set("r_tidal_10g", horizon::tidal_radius(m, 10.0, len))
                .set("r_tidal_1000g", horizon::tidal_radius(m, 1000.0, len))
                .set("body_m", len)
                .set("mass_solar", m)
                .set("time_unit_s", horizon::time_unit(m))
                .set("units", "G = c = M = 1; multiply times by time_unit_s for seconds")
                .set(
                    "model",
                    "Schwarzschild, Painlevé–Gullstrand coordinates; radial fall from rest at infinity (rain frame); t is Schwarzschild time, null inside the horizon",
                )
                .set("kind", "exact")
                .build())
        }
        "horizon.beacon" => {
            let r0 = a.or("r_start", 10.0)?;
            let ro = a.or("r_obs", 1e6)?;
            let n = a.count("n", 600, MAX_POINTS)?;
            let m = a.or("mass_solar", 10.0)?;
            if !(m > 0.0) {
                return Err(Error::domain("`mass_solar` must be positive"));
            }
            let pts = horizon::beacon(r0, ro, n)?;
            let col = |f: &dyn Fn(&horizon::BeaconPoint) -> f64| arr(pts.iter().map(f));
            let fade = |g: f64| horizon::beacon_time_at(&pts, g.ln()).unwrap_or(f64::NAN);
            Ok(Json::obj()
                .set("r_start", r0)
                .set("r_obs", ro)
                .set("tau", col(&|p| p.tau))
                .set("r", col(&|p| p.r))
                .set("t_obs", col(&|p| p.t_obs))
                .set("ln_g", col(&|p| p.ln_g))
                .set("efold", 4.0)
                .set("tau_to_horizon", horizon::tau_left(r0) - horizon::tau_left(2.0))
                .set("t_g_0p1", fade(0.1))
                .set("t_g_1em3", fade(1e-3))
                .set("t_g_1em6", fade(1e-6))
                .set("mass_solar", m)
                .set("time_unit_s", horizon::time_unit(m))
                .set("units", "G = c = M = 1; multiply times by time_unit_s for seconds")
                .set(
                    "model",
                    "Schwarzschild; rain beacon sending radially outward light to a static observer at r_obs; g = (1 − β)/√(1 − 2/r_obs)",
                )
                .set("kind", "exact")
                .build())
        }
        "horizon.flash" => {
            let n_rays = a.count("n_rays", 96, 256)?;
            let n_t = a.count("n_t", 90, 240)?;
            let f = horizon::flash(a.num("x")?, a.num("y")?, n_rays, a.or("t_max", 30.0)?, n_t)?;
            let river: Vec<f64> = logspace(0.05, 200.0, 160).collect();
            Ok(Json::obj()
                .set("n_rays", n_rays as f64)
                .set("t", arr(f.t.iter().copied()))
                .set("xy", Json::Arr(f.xy.into_iter().map(arr).collect()))
                .set("shift", Json::Arr(f.shift.into_iter().map(arr).collect()))
                .set("null_error", f.null_error)
                .set("river_r", arr(river.iter().copied()))
                .set("river_beta", arr(river.iter().map(|&r| horizon::beta(r))))
                .set("units", "G = c = M = 1; T is rain-observer time")
                .set(
                    "model",
                    "Schwarzschild null geodesics in Painlevé–Gullstrand coordinates, emitted isotropically in the rain frame; RK4 on the Hamiltonian; shift = E measured by a local rain observer",
                )
                .set("kind", "numerical")
                .build())
        }
        "horizon.lightcones" => {
            let r_max = a.or("r_max", 8.0)?;
            let t_max = a.or("t_max", 10.0)?;
            if !(r_max > 2.5 && r_max <= 100.0 && t_max > 0.0 && t_max <= 200.0) {
                return Err(Error::domain("Need 2.5 < r_max ≤ 100 and 0 < t_max ≤ 200"));
            }
            let n = a.count("n", 9, 40)?;
            let starts: Vec<f64> = linspace(0.5, r_max, n).collect();
            let tracks = |dir: i32| {
                Json::Arr(
                    starts
                        .iter()
                        .map(|&r0| {
                            let tr = horizon::radial(r0, dir, t_max, r_max * 1.5);
                            Json::obj().set("r", arr(tr.r)).set("t", arr(tr.t)).build()
                        })
                        .collect(),
                )
            };
            let grid: Vec<f64> = linspace(0.25, r_max, 4 * n).collect();
            Ok(Json::obj()
                .set("starts", arr(starts.iter().copied()))
                .set("outgoing", tracks(1))
                .set("ingoing", tracks(-1))
                .set("rain", tracks(0))
                .set("grid_r", arr(grid.iter().copied()))
                .set("slope_out", arr(grid.iter().map(|&r| horizon::one_minus_beta(r))))
                .set("slope_in", arr(grid.iter().map(|&r| -1.0 - horizon::beta(r))))
                .set("units", "G = c = M = 1; T is rain-observer time")
                .set(
                    "model",
                    "Radial null rays and rain worldlines of Schwarzschild in Painlevé–Gullstrand coordinates: dr/dT = ±1 − √(2/r)",
                )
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
            let (e, l, rd, r_start) = match (a.opt("periapsis")?, a.opt("apoapsis")?) {
                (Some(rp), Some(ra)) => {
                    let (e, l) = geodesic::bound_orbit(rp, ra)?;
                    (e, l, 0.0, rp)
                }
                (None, None) => {
                    let (e, l, rd) = geodesic::constants(
                        kind,
                        Start {
                            r: r0,
                            beta_r: a.or("beta_r", 0.0)?,
                            beta_phi: a.or("beta_phi", 0.0)?,
                        },
                    )?;
                    (e, l, rd, r0)
                }
                _ => return Err(Error::invalid("Give periapsis and apoapsis together")),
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
            let mut rows = Vec::with_capacity(n);
            let mut refused = None;
            for z in logspace(1e-3, zmax, n) {
                match cosmo::at(m, z) {
                    Ok(r) => rows.push(r),
                    Err(e) => refused = Some(e),
                }
            }
            // Some models stop short of z_max; one that answers nowhere is a bad request.
            if let (true, Some(e)) = (rows.is_empty(), refused) {
                return Err(e);
            }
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

        "cosmo.lightcone" => {
            let m = model_arg(&a)?;
            let n = a.count("n", 240, 2000)?;
            let zs = match a.0.get("z_marks") {
                Some(Json::Arr(v)) => v.iter().filter_map(Json::as_f64).collect(),
                _ => vec![1.0, 3.0, 10.0, 1089.9],
            };
            if zs.len() > 16 {
                return Err(Error::invalid("At most 16 z_marks"));
            }
            let lc = cosmo::light_cone(m, a.or("a_max", 4.0)?, n, &zs)?;
            let gal = Json::Arr(
                lc.galaxies
                    .iter()
                    .map(|g| {
                        Json::obj()
                            .set("z", g.z)
                            .set("comoving_gly", g.comoving_gly)
                            .set("t_emit_gyr", g.t_emit_gyr)
                            .set("eta_emit_gyr", g.eta_emit_gyr)
                            .set("proper_emit_gly", g.proper_emit_gly)
                            .set("proper_gly", arr(g.proper_gly.iter().copied()))
                            .build()
                    })
                    .collect(),
            );
            Ok(Json::obj()
                .set("a", arr(lc.a.iter().copied()))
                .set("t_gyr", arr(lc.t_gyr.iter().copied()))
                .set("eta_gyr", arr(lc.eta_gyr.iter().copied()))
                .set(
                    "hubble_proper_gly",
                    arr(lc.hubble_proper_gly.iter().copied()),
                )
                .set(
                    "hubble_comoving_gly",
                    arr(lc.hubble_comoving_gly.iter().copied()),
                )
                .set(
                    "particle_proper_gly",
                    arr(lc.particle_proper_gly.iter().copied()),
                )
                .set(
                    "event_comoving_gly",
                    arr(lc.event_comoving_gly.iter().copied()),
                )
                .set("event_proper_gly", arr(lc.event_proper_gly.iter().copied()))
                .set("cone_n", lc.cone_n as f64)
                .set(
                    "cone_comoving_gly",
                    arr(lc.cone_comoving_gly.iter().copied()),
                )
                .set("cone_proper_gly", arr(lc.cone_proper_gly.iter().copied()))
                .set("age_now_gyr", lc.age_now_gyr)
                .set("eta_now_gyr", lc.eta_now_gyr)
                .set("eta_end_gyr", lc.eta_end_gyr.map_or(Json::Null, Json::Num))
                .set("galaxies", gal)
                .set("model", "FLRW, Davis–Lineweaver light cone")
                .set("kind", "numerical")
                .build())
        }

        // ── Frontiers: hypotheses and beyond-GR ──
        "ppn.tests" => {
            let (gamma, beta, theory) = match a.opt("omega_bd")? {
                Some(w) => (frontiers::brans_dicke_gamma(w)?, 1.0, "Brans–Dicke"),
                None => (a.or("gamma", 1.0)?, a.or("beta", 1.0)?, "PPN"),
            };
            let p = frontiers::ppn(gamma, beta)?;
            let bounds: Vec<Json> = frontiers::BOUNDS
                .iter()
                .map(|b| {
                    let v = b.a * (gamma - 1.0) + b.b * (beta - 1.0);
                    Json::obj()
                        .set("name", b.name)
                        .set("a", b.a)
                        .set("b", b.b)
                        .set("value", b.value)
                        .set("sigma", b.sigma)
                        .set("source", b.source)
                        .set("predicted", v)
                        .set("pull", (v - b.value) / b.sigma)
                        .build()
                })
                .collect();
            let gr = frontiers::ppn(1.0, 1.0)?;
            Ok(Json::obj()
                .set("gamma", p.gamma)
                .set("beta", p.beta)
                .set("theory", theory)
                .set("deflection_arcsec", p.deflection_arcsec)
                .set("shapiro_us", p.shapiro_us)
                .set("perihelion_arcsec_cy", p.perihelion_arcsec_cy)
                .set("nordtvedt_eta", p.nordtvedt_eta)
                .set("llr_range_m", p.llr_range_m)
                .set(
                    "gr",
                    Json::obj()
                        .set("deflection_arcsec", gr.deflection_arcsec)
                        .set("shapiro_us", gr.shapiro_us)
                        .set("perihelion_arcsec_cy", gr.perihelion_arcsec_cy)
                        .build(),
                )
                .set("bounds", Json::Arr(bounds))
                .set("model", "Parametrized post-Newtonian metric, solar system")
                .set("kind", "1PN")
                .build())
        }
        "warp.alcubierre" => {
            let v = a.or("v", 2.0)?;
            let sigma = a.or("sigma", 8.0)?;
            let n = a.count("n", 96, 256)?;
            let w = frontiers::alcubierre(v, sigma, n, a.or("extent", 2.5)?)?;
            let r_m = a.or("radius_m", 100.0)?;
            let e_j = w.total_energy * consts::C2 * consts::C2 * r_m / consts::G;
            Ok(Json::obj()
                .set("x", arr(w.x))
                .set("rho", arr(w.rho))
                .set("york", arr(w.york))
                .set("energy", arr(w.energy))
                .set("total_energy", w.total_energy)
                .set("total_energy_error", w.total_energy_error)
                .set("total_energy_j", e_j)
                .set("mass_equivalent_kg", e_j / consts::C2)
                .set("mass_equivalent_suns", e_j / consts::C2 / consts::M_SUN)
                .set("horizon", w.horizon.map(|(f, b)| arr([f, b])))
                .set("ship", rate_json(Rate::ONE))
                .set("units", "R = 1, c = 1; energy density in c⁴/(G R²)")
                .set("model", "Alcubierre 1994 metric, Eulerian observers")
                .set("kind", "numerical")
                .build())
        }
        "wormhole.timemachine" => {
            let n = a.count("n", 200, MAX_POINTS)?;
            let m = frontiers::time_machine(
                a.or("beta", 0.8)?,
                a.or("trip_yr", 10.0)?,
                a.or("separation_ly", 1.0)?,
                n,
            )?;
            let (l, r, z) = frontiers::ellis_embedding(a.count("embed_n", 80, 512)?, 4.0);
            Ok(Json::obj()
                .set("gamma", m.kin.gamma)
                .set("offset_yr", m.offset_yr)
                .set("reach_back_yr", m.reach_back_yr)
                .set("time_machine", m.reach_back_yr > 0.0)
                .set("chronology_horizon_yr", m.chronology_horizon_yr)
                .set("t", arr(m.t))
                .set("x", arr(m.x))
                .set("tau", arr(m.tau))
                .set("embed_l", arr(l))
                .set("embed_r", arr(r))
                .set("embed_z", arr(z))
                .set("moving_mouth", rate_json(m.kin.rate))
                .set(
                    "model",
                    "Morris–Thorne–Yurtsever 1988, short throat, flat outside",
                )
                .set("kind", "exact")
                .build())
        }
        "hawking.evaporate" => {
            let mass = match (a.opt("mass_kg")?, a.opt("mass_solar")?) {
                (Some(m), _) => m,
                (_, Some(s)) => s * consts::M_SUN,
                _ => 1e12,
            };
            let h = frontiers::hawking(mass)?;
            let n = a.count("n", 160, MAX_POINTS)?;
            let ms = frontiers::mass_grid(n);
            let curve: Vec<_> = ms
                .iter()
                .filter_map(|&m| frontiers::hawking(m).ok())
                .collect();
            // Fraction of the lifetime still to run: uniform down to 10 %, then logarithmic,
            // so the last instants (where nearly all the change happens) are resolved down to
            // 10⁻⁵ M₀. Carried as time left, never as 1 − s, to keep the tail exact.
            let left: Vec<f64> = linspace(1.0, 0.1, 60)
                .chain((1..=60).map(|k| 0.1 * 10f64.powf(-14.0 * k as f64 / 60.0)))
                .chain(std::iter::once(0.0))
                .collect();
            Ok(Json::obj()
                .set("mass_kg", h.mass_kg)
                .set("temperature_k", h.temperature_k)
                .set("lifetime_s", h.lifetime_s)
                .set("lifetime_yr", h.lifetime_s / YEAR)
                .set("luminosity_w", h.luminosity_w)
                .set("surface_gravity", h.surface_gravity)
                .set("horizon_m", h.horizon_m)
                .set("unruh_check_k", frontiers::unruh(h.surface_gravity))
                .set("cmb_k", frontiers::T_CMB)
                .set("cmb_balance_kg", frontiers::cmb_balance_mass())
                .set("evaporating_now_kg", frontiers::evaporating_now_mass())
                .set("age_universe_s", frontiers::AGE_UNIVERSE)
                .set("curve_mass", arr(curve.iter().map(|c| c.mass_kg)))
                .set(
                    "curve_temperature",
                    arr(curve.iter().map(|c| c.temperature_k)),
                )
                .set("curve_lifetime", arr(curve.iter().map(|c| c.lifetime_s)))
                .set(
                    "history_t",
                    arr(left.iter().map(|&f| (1.0 - f) * h.lifetime_s)),
                )
                .set("history_left", arr(left.iter().map(|&f| f * h.lifetime_s)))
                .set("history_m", arr(left.iter().map(|&f| mass * f.cbrt())))
                .set(
                    "model",
                    "Semiclassical Hawking radiation, photons only (Page 1976 factor omitted)",
                )
                .set("kind", "exact")
                .build())
        }
        "unruh.temperature" => {
            let acc = a.num("accel")?;
            if !(acc > 0.0) {
                return Err(Error::domain("Acceleration must be positive"));
            }
            Ok(Json::obj()
                .set("accel", acc)
                .set("temperature_k", frontiers::unruh(acc))
                .set("model", "Unruh effect, uniformly accelerated detector")
                .set("kind", "exact")
                .build())
        }
        "gw.chirp" => {
            let c = frontiers::chirp(
                a.or("m1", 36.0)?,
                a.or("m2", 29.0)?,
                a.or("f_low", 20.0)?,
                a.or("distance_mpc", 410.0)?,
                a.count("cycles", 40, 256)?,
            )?;
            Ok(Json::obj()
                .set("chirp_mass_solar", c.chirp_mass_solar)
                .set("f_isco", c.f_isco)
                .set("time_in_band_s", c.time_in_band_s)
                .set("cycles_in_band", c.cycles_in_band)
                .set("peak_strain", c.peak_strain)
                .set("arm_change_m", c.arm_change_m)
                .set("t", arr(c.t))
                .set("h_plus", arr(c.h_plus))
                .set("freq", arr(c.freq))
                .set(
                    "model",
                    "Quadrupole inspiral, face-on, stopped at the Schwarzschild ISCO",
                )
                .set("kind", "leading")
                .build())
        }

        // ── Galaxy ──
        "motion.path" => {
            let n = a.count("n", 600, MAX_POINTS)?;
            let level = a.str("level").unwrap_or("planets");
            let p = match level {
                "planets" => motion::planets(
                    a.or("now_yr", 2026.9)?,
                    a.or("from", 0.0)?,
                    a.or("to", 30.0)?,
                    n,
                    a.flag("galactic"),
                )?,
                "sun" => motion::sun(a.or("from", 0.0)?, a.or("to", 250.0)?, n, a.flag("moving"))?,
                "local_group" => motion::local_group(a.or("from", 0.0)?, a.or("to", 10.0)?, n)?,
                "universe" => {
                    let zs: Vec<f64> = match a.0.get("z_marks") {
                        Some(Json::Arr(v)) => v.iter().filter_map(Json::as_f64).collect(),
                        _ => vec![0.1, 0.5, 1.0, 2.0, 5.0],
                    };
                    motion::universe(
                        model_arg(&a)?,
                        a.or("from", 0.2)?,
                        a.or("to", 30.0)?,
                        n,
                        &zs,
                    )?
                }
                _ => {
                    return Err(Error::invalid(
                        "`level` must be planets, sun, local_group or universe",
                    ));
                }
            };
            Ok(motion_json(level, &p))
        }
        "motion.zoom" => {
            let stages = zoom::all(
                a.or("now_yr", 2026.9)?,
                a.or("lat_deg", 45.0)?,
                model_arg(&a)?,
            )?;
            Ok(Json::obj()
                .set("stages", Json::Arr(stages.iter().map(stage_json).collect()))
                .set(
                    "model",
                    "Seven nested stages, each with its own model: Earth and Moon, planets, neighbouring stars, the Sun's galactic orbit, the Milky Way and Andromeda, the Hubble flow, the expansion",
                )
                .set("kind", "numerical")
                .build())
        }
        "galaxy.model" => {
            let m = model_of(&a)?;
            Ok(Json::obj()
                .set("seed", m.seed as f64)
                .set("cell_ly", galaxy::CELL_LY)
                .set("scale_length_ly", m.scale_length)
                .set("scale_height_ly", m.scale_height)
                .set("radius_ly", m.radius)
                .set("bulge_ly", m.bulge)
                .set("bulge_boost", m.bulge_boost)
                .set("arms", m.arms as usize)
                .set("pitch_deg", m.pitch_deg)
                .set("arm_contrast", m.arm_contrast)
                .set("r0_ly", m.r0)
                .set("n0_per_ly3", m.n0)
                .set("core_id", galaxy::CORE_ID)
                .set("core_mass_solar", m.core_mass)
                .set("core_spin", m.core_spin)
                .set("density_here", m.n0)
                .set(
                    "model",
                    format!(
                        "Exponential disk with {} logarithmic arms and a Gaussian bulge; Kroupa IMF; \
                         main-sequence and remnant scalings",
                        m.arms
                    ),
                )
                .set("kind", "leading")
                .build())
        }
        "galaxy.where" => {
            let m = model_of(&a)?;
            let (x, y, z) = (a.num("x_ly")?, a.num("y_ly")?, a.or("z_ly", 0.0)?);
            let w = galaxy::locate(&m, [x, y, z]);
            Ok(Json::obj()
                .set("r_core_ly", w.r_core)
                .set("radius_ly", w.radius)
                .set("z_ly", z)
                .set("per_ly3", w.density)
                .set("arm", w.arm)
                .set("region", w.region)
                .set("model", "Disk, arm and bulge density of the galaxy model")
                .set("kind", "leading")
                .build())
        }
        "galaxy.sector" => {
            let m = model_of(&a)?;
            let at = [a.num("x_ly")?, a.num("y_ly")?, a.or("z_ly", 0.0)?];
            let asked = a.or("radius_ly", 40.0)?;
            if !(asked > 0.0 && asked <= 250.0) {
                return Err(Error::budget("`radius_ly` must be in (0, 250]"));
            }
            let max = a.or("max", 4000.0)?;
            if !(1.0..=20_000.0).contains(&max) {
                return Err(Error::budget("`max` must be between 1 and 20000"));
            }
            // Where stars are dense, shrink the sphere so it holds about twice `max` on average.
            let n = galaxy::density(&m, at[0], at[1], at[2]);
            let fits = (2.0 * max / (4.0 / 3.0 * std::f64::consts::PI * n)).cbrt();
            let radius = asked.min(fits.max(1.0));
            let (stars, cut) = galaxy::sector(&m, at, radius, max as usize);
            let col = |f: &dyn Fn(&galaxy::Star) -> f64| arr(stars.iter().map(f));
            let code = |s: &galaxy::Star| match s.kind {
                galaxy::Kind::Star => 0.0,
                galaxy::Kind::WhiteDwarf => 1.0,
                galaxy::Kind::NeutronStar => 2.0,
                galaxy::Kind::BlackHole => 3.0,
            };
            Ok(Json::obj()
                .set("count", stars.len())
                .set("truncated", cut)
                .set("center", arr(at))
                .set("radius_ly", radius)
                .set("asked_radius_ly", asked)
                .set(
                    "id",
                    Json::Arr(stars.iter().map(|s| Json::from(s.id.clone())).collect()),
                )
                .set(
                    "name",
                    Json::Arr(stars.iter().map(|s| Json::from(s.name.clone())).collect()),
                )
                .set("x", col(&|s| s.pos[0]))
                .set("y", col(&|s| s.pos[1]))
                .set("z", col(&|s| s.pos[2]))
                .set("kind", col(&code))
                .set(
                    "flags",
                    col(&|s| (s.pulsar as u8 as f64) + 2.0 * (s.accreting as u8 as f64)),
                )
                .set("mass", col(&|s| s.mass))
                .set("temp", col(&|s| s.temperature))
                .set("lum", col(&|s| s.luminosity))
                .set("radius", col(&|s| s.radius))
                .set(
                    "kinds",
                    "0 star, 1 white dwarf, 2 neutron star, 3 black hole",
                )
                .set(
                    "model",
                    "Deterministic star field drawn from the galaxy model",
                )
                .set("kind", "leading")
                .build())
        }
        "sky.sights" => {
            let (centre, north) = sights::galactic_axes();
            let list = sights::SIGHTS
                .iter()
                .map(|k| {
                    let (l, b) = sights::place(k);
                    Json::obj()
                        .set("id", k.id)
                        .set("name", k.name)
                        .set("kind", k.kind)
                        .set("what", k.what)
                        .set("ra_deg", k.ra_deg)
                        .set("dec_deg", k.dec_deg)
                        .set("l_deg", l)
                        .set("b_deg", b)
                        .set("width_deg", k.width_deg)
                        .set("height_deg", k.height_deg)
                        .set("rotation_deg", k.rotation_deg)
                        .set("distance_ly", k.distance_ly)
                        .set("across_ly", sights::across_ly(k))
                        .set("by", k.by)
                        .set("credit", k.credit)
                        .set("width_px", k.width_px as f64)
                        .set("height_px", k.height_px as f64)
                        .set("of", k.of)
                        .build()
                })
                .collect::<Vec<_>>();
            Ok(Json::obj()
                .set("galaxy_centre", arr(centre))
                .set("galaxy_north", arr(north))
                .set("sights", list)
                .set("model", "Published picture positions and distances")
                .set("kind", "exact")
                .build())
        }
        "galaxy.landmarks" => {
            let m = galaxy::MILKY_WAY;
            let sun = landmarks::sun(&m);
            let list = landmarks::LANDMARKS
                .iter()
                .map(|k| {
                    let (l, b) = landmarks::galactic(k.ra_deg, k.dec_deg);
                    let p = landmarks::place(&m, l, b, k.distance_ly);
                    let w = galaxy::locate(&m, p);
                    Json::obj()
                        .set("id", k.id)
                        .set("name", k.name)
                        .set("kind", k.kind)
                        .set("what", k.what)
                        .set("l_deg", l)
                        .set("b_deg", b)
                        .set("distance_ly", k.distance_ly)
                        .set("x", p[0])
                        .set("y", p[1])
                        .set("z", p[2])
                        .set("r_core_ly", w.r_core)
                        .set("region", w.region)
                        .set("mass_solar", k.mass_solar)
                        .set("body", k.body)
                        .set("source", k.source)
                        .build()
                })
                .collect::<Vec<_>>();
            Ok(Json::obj()
                .set("sun", arr(sun))
                .set("landmarks", list)
                .set(
                    "model",
                    "Catalogued ICRS positions and distances, rotated to galactic axes (Hipparcos) \
                     and set in the galaxy model's frame with the Sun at r0",
                )
                .set("kind", "exact")
                .build())
        }
        "galaxy.system" => {
            let m = model_of(&a)?;
            let id = a.str("id").ok_or_else(|| Error::invalid("Missing `id`"))?;
            let s = galaxy::find_star(&m, id)?;
            let mut out = system_json(&m, &s)?;
            if let (Some(x), Some(y)) = (a.opt("from_x_ly")?, a.opt("from_y_ly")?) {
                let z = a.or("from_z_ly", 0.0)?;
                let d = ((s.pos[0] - x).powi(2) + (s.pos[1] - y).powi(2) + (s.pos[2] - z).powi(2))
                    .sqrt();
                out = with(out, Json::obj().set("distance_ly", d).build());
            }
            Ok(out)
        }
        "galaxy.find" => {
            let m = model_of(&a)?;
            let at = [a.num("x_ly")?, a.num("y_ly")?, a.or("z_ly", 0.0)?];
            let want = match a.str("kind").unwrap_or("any") {
                "any" => galaxy::Want::Any,
                "star" => galaxy::Want::Kind(galaxy::Kind::Star),
                "white_dwarf" => galaxy::Want::Kind(galaxy::Kind::WhiteDwarf),
                "neutron_star" => galaxy::Want::Kind(galaxy::Kind::NeutronStar),
                "black_hole" => galaxy::Want::Kind(galaxy::Kind::BlackHole),
                "pulsar" => galaxy::Want::Pulsar,
                "temperate" => galaxy::Want::Temperate,
                _ => {
                    return Err(Error::invalid(
                        "`kind` is any, star, white_dwarf, neutron_star, black_hole, pulsar or \
                         temperate",
                    ));
                }
            };
            let r = a.or("max_radius_ly", 500.0)?;
            if !(r > 0.0 && r <= 2000.0) {
                return Err(Error::budget("`max_radius_ly` must be in (0, 2000]"));
            }
            let hit = galaxy::find(&m, at, want, r, a.str("exclude"))?;
            Ok(match hit {
                None => Json::obj()
                    .set("found", false)
                    .set("model", "Nearest-first search of the galaxy model")
                    .set("kind", "exact")
                    .build(),
                Some((s, scanned)) => {
                    let d = ((s.pos[0] - at[0]).powi(2)
                        + (s.pos[1] - at[1]).powi(2)
                        + (s.pos[2] - at[2]).powi(2))
                    .sqrt();
                    Json::obj()
                        .set("found", true)
                        .set("id", s.id.clone())
                        .set("name", s.name.clone())
                        .set("star_kind", s.kind.as_str())
                        .set("x", s.pos[0])
                        .set("y", s.pos[1])
                        .set("z", s.pos[2])
                        .set("distance_ly", d)
                        .set("cubes_searched", scanned)
                        .set("model", "Nearest-first search of the galaxy model")
                        .set("kind", "exact")
                        .build()
                }
            })
        }

        "ship.step" => {
            let v3 =
                |k: [&str; 3]| -> Res<[f64; 3]> { Ok([a.num(k[0])?, a.num(k[1])?, a.num(k[2])?]) };
            let ship = ship::Ship {
                pos: v3(["x_ly", "y_ly", "z_ly"])?,
                vel: [a.or("vx", 0.0)?, a.or("vy", 0.0)?, a.or("vz", 0.0)?],
            };
            let st = ship::step(
                ship,
                v3(["fx", "fy", "fz"])?,
                a.or("throttle", 0.0)?,
                a.or("boost", 0.0)?,
                a.num("dt")?,
            )?;
            let s = st.ship;
            let sp = (s.vel[0].powi(2) + s.vel[1].powi(2) + s.vel[2].powi(2)).sqrt();
            let g = st.scale.galaxy.as_ref();
            Ok(Json::obj()
                .set("x_ly", s.pos[0])
                .set("y_ly", s.pos[1])
                .set("z_ly", s.pos[2])
                .set("vx", s.vel[0])
                .set("vy", s.vel[1])
                .set("vz", s.vel[2])
                .set("speed_ly_s", sp)
                .set("speed_c", sp * ship::YEAR_S)
                .set("cruise_ly_s", st.cruise)
                .set("scale_ly", st.scale.length_ly)
                .set("inside", st.scale.inside)
                .set("galaxy", g.map(|g| g.id.as_str()).unwrap_or(""))
                .set("galaxy_name", g.map(|g| g.name.as_str()).unwrap_or(""))
                .set("centre_ly", if st.scale.centre_ly.is_finite() { st.scale.centre_ly } else { -1.0 })
                .set(
                    "model",
                    "The explorer's warp, a rule and not a craft's physics: speed set by the distance to \
                     the nearest galaxy's edge, changed at bounded rates in log speed",
                )
                .set("kind", "numerical")
                .build())
        }
        "ship.trip" => {
            let tr = ship::trip(
                a.num("distance_ly")?,
                a.num("from_scale_ly")?,
                a.num("to_scale_ly")?,
                a.count("n", 240, 4000)?,
            )?;
            Ok(Json::obj()
                .set("distance_ly", tr.distance_ly)
                .set("duration_s", tr.duration_s)
                .set("path", tr.path)
                .set("t", arr(tr.t.iter().copied()))
                .set("x", arr(tr.x.iter().copied()))
                .set("w", arr(tr.w.iter().copied()))
                .set("v", arr(tr.v.iter().copied()))
                .set(
                    "model",
                    "The explorer's warp between two scales: van Wijk and Nuij's optimal zoom and pan, \
                     at a steady perceived speed",
                )
                .set("kind", "exact")
                .build())
        }
        "universe.near" => {
            let at = [a.num("x_ly")?, a.num("y_ly")?, a.or("z_ly", 0.0)?];
            let r = a.or("radius_ly", 2.0e7)?;
            if !(r > 0.0 && r <= 6.0e7) {
                return Err(Error::budget("`radius_ly` must be in (0, 6e7]"));
            }
            let max = a.or("max", 400.0)?;
            if !(1.0..=4000.0).contains(&max) {
                return Err(Error::budget("`max` must be between 1 and 4000"));
            }
            let (gs, cut) = universe::near(at, r, max as usize);
            Ok(Json::obj()
                .set("count", gs.len())
                .set("truncated", cut)
                .set("center", arr(at))
                .set("radius_ly", r)
                .set(
                    "galaxies",
                    gs.iter().map(|g| galaxy_json(g, at)).collect::<Vec<_>>(),
                )
                .set(
                    "model",
                    "Catalogued Local Group galaxies and M87, and a deterministic clustered field \
                     of drawn galaxies",
                )
                .set("kind", "leading")
                .build())
        }
        "universe.galaxy" => {
            let id = a.str("id").ok_or_else(|| Error::invalid("Missing `id`"))?;
            let g = universe::find(id)?;
            let from = [
                a.or("from_x_ly", 0.0)?,
                a.or("from_y_ly", 0.0)?,
                a.or("from_z_ly", 0.0)?,
            ];
            Ok(galaxy_json(&g, from))
        }
        "universe.exit" => {
            let from = universe::find(a.str("galaxy").unwrap_or("milky_way"))?;
            let hole = a.str("id").ok_or_else(|| Error::invalid("Missing `id`"))?;
            let s = galaxy::find_star(&from.model, hole)?;
            if s.kind != galaxy::Kind::BlackHole {
                return Err(Error::invalid(format!("`{hole}` is not a black hole")));
            }
            let e = universe::exit(&from, hole);
            let src = universe::to_world(&from, s.pos);
            let dst = universe::to_world(&e.galaxy, e.local);
            let jump =
                ((dst[0] - src[0]).powi(2) + (dst[1] - src[1]).powi(2) + (dst[2] - src[2]).powi(2))
                    .sqrt();
            Ok(Json::obj()
                .set("galaxy", galaxy_json(&e.galaxy, src))
                .set("x_ly", e.local[0])
                .set("y_ly", e.local[1])
                .set("z_ly", e.local[2])
                .set("jump_ly", jump)
                .set("invented", true)
                .set(
                    "model",
                    "Not physics. Nothing known says what lies past a horizon, or that anything \
                     comes out. The explorer's rule sends each hole to one fixed place.",
                )
                .set("kind", "exact")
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

fn model_of(a: &Args) -> Res<galaxy::Model> {
    match a.str("galaxy") {
        None | Some("milky_way") => Ok(galaxy::MILKY_WAY),
        Some(id) => Ok(universe::find(id)?.model),
    }
}

fn vec3(v: [f64; 3]) -> Json {
    arr(v)
}

fn galaxy_json(g: &universe::Galaxy, from: [f64; 3]) -> Json {
    let m = g.model;
    let d = ((g.pos[0] - from[0]).powi(2)
        + (g.pos[1] - from[1]).powi(2)
        + (g.pos[2] - from[2]).powi(2))
    .sqrt();
    Json::obj()
        .set("id", g.id.clone())
        .set("name", g.name.clone())
        .set("shape", g.shape.as_str())
        .set("real", g.real)
        .set("pos", vec3(g.pos))
        .set("e1", vec3(g.axes[0]))
        .set("e2", vec3(g.axes[1]))
        .set("normal", vec3(g.axes[2]))
        .set("distance_ly", d)
        .set("scale_length_ly", m.scale_length)
        .set("scale_height_ly", m.scale_height)
        .set("radius_ly", m.radius)
        .set("bulge_ly", m.bulge)
        .set("bulge_boost", m.bulge_boost)
        .set("arms", m.arms as usize)
        .set("pitch_deg", m.pitch_deg)
        .set("arm_contrast", m.arm_contrast)
        .set("r0_ly", m.r0)
        .set("n0_per_ly3", m.n0)
        .set("core_mass_solar", m.core_mass)
        .set("core_spin", m.core_spin)
        .set("core_known", g.core_known)
        .set("what", g.what)
        .set("source", g.source)
        .build()
}

fn system_json(m: &galaxy::Model, s: &galaxy::Star) -> Res<Json> {
    let gm = s.mass * consts::GM_SUN;
    let rs = 2.0 * gm / consts::C2;
    let r_m = s.radius * galaxy::R_SUN;
    // A black hole has no surface; its clocks are asked of the Kerr operations instead.
    let surface = if s.kind == galaxy::Kind::BlackHole {
        Json::Null
    } else {
        rate_json(gr::static_rate(rs, r_m)?)
    };
    let planets = galaxy::planets(m, s);
    let pl = |f: &dyn Fn(&galaxy::Planet) -> f64| arr(planets.iter().map(f));
    Ok(Json::obj()
        .set("id", s.id.clone())
        .set("name", s.name.clone())
        .set("star_kind", s.kind.as_str())
        .set("class", s.class)
        .set("x", s.pos[0])
        .set("y", s.pos[1])
        .set("z", s.pos[2])
        .set("mass_solar", s.mass)
        .set("initial_mass_solar", s.initial_mass)
        .set("age_gyr", s.age_gyr)
        .set("temperature_k", s.temperature)
        .set("luminosity_solar", s.luminosity)
        .set("radius_solar", s.radius)
        .set("radius_m", r_m)
        .set("rs_m", rs)
        .set("spin", s.spin)
        .set("accreting", s.accreting)
        .set("pulsar", s.pulsar)
        .set("period_s", s.period_s)
        .set("seed", (s.seed >> 11) as f64)
        .set("surface", surface)
        .set(
            "planets",
            Json::obj()
                .set(
                    "name",
                    Json::Arr(planets.iter().map(|p| Json::from(p.name.clone())).collect()),
                )
                .set(
                    "kind",
                    Json::Arr(
                        planets
                            .iter()
                            .map(|p| Json::from(p.kind.as_str()))
                            .collect(),
                    ),
                )
                .set("a_au", pl(&|p| p.a_au))
                .set("period_yr", pl(&|p| p.period_yr))
                .set("phase", pl(&|p| p.phase))
                .set("mass_earth", pl(&|p| p.mass_earth))
                .set("radius_earth", pl(&|p| p.radius_earth))
                .set("albedo", pl(&|p| p.albedo))
                .set("temperature_k", pl(&|p| p.temperature))
                .set(
                    "rings",
                    Json::Arr(planets.iter().map(|p| Json::from(p.rings)).collect()),
                )
                .set("tilt_deg", pl(&|p| p.tilt_deg))
                .set("day_h", pl(&|p| p.day_h))
                .set("seed", pl(&|p| (p.seed >> 11) as f64))
                .build(),
        )
        .set(
            "model",
            "Kroupa IMF, main-sequence scalings, Kalirai white dwarfs; Chen & Kipping planets on \
             circular Kepler orbits; surface clock from the Schwarzschild exterior",
        )
        .set("kind", "leading")
        .build())
}

fn horizons_json(s: kerr::Spin) -> (f64, f64) {
    kerr::horizons(s)
}

fn facts_json(fs: &[(&str, Option<f64>)]) -> Json {
    let mut b = Json::obj();
    for &(k, v) in fs {
        b = b.set(k, v.map(Json::Num).unwrap_or(Json::Null));
    }
    b.build()
}

fn motion_json(level: &str, p: &motion::Path) -> Json {
    let tracks = Json::Arr(
        p.tracks
            .iter()
            .map(|t| {
                let mut series = Json::obj();
                for (k, v) in &t.series {
                    series = series.set(k, arr(v.iter().copied()));
                }
                Json::obj()
                    .set("id", t.id)
                    .set("name", t.name.as_str())
                    .set("x", arr(t.x.iter().copied()))
                    .set("y", arr(t.y.iter().copied()))
                    .set("z", arr(t.z.iter().copied()))
                    .set("r", arr(t.r.iter().copied()))
                    .set("facts", facts_json(&t.facts))
                    .set("series", series.build())
                    .build()
            })
            .collect(),
    );
    let mut series = Json::obj();
    for (k, v) in &p.series {
        series = series.set(k, arr(v.iter().copied()));
    }
    let hubble = match p.hubble {
        Some([flow, orbit, ratio]) => Json::obj()
            .set("flow_kms", flow)
            .set("orbit_kms", orbit)
            .set("ratio", ratio)
            .build(),
        None => Json::Null,
    };
    Json::obj()
        .set("level", level)
        .set("t", arr(p.t.iter().copied()))
        .set("t_unit", p.t_unit)
        .set("len_unit", p.len_unit)
        .set("frame", p.frame)
        .set("tracks", tracks)
        .set("facts", facts_json(&p.facts))
        .set("series", series.build())
        .set("hubble", hubble)
        .set("model", p.model)
        .set("kind", p.kind)
        .build()
}

/// Six significant figures: the film draws these, so full precision is wasted bytes.
fn sig6(j: Json) -> Json {
    match j {
        Json::Num(x) if x.is_finite() && x != 0.0 => {
            let p = 10f64.powi(5 - x.abs().log10().floor() as i32);
            Json::Num((x * p).round() / p)
        }
        Json::Arr(v) => Json::Arr(v.into_iter().map(sig6).collect()),
        Json::Obj(v) => Json::Obj(v.into_iter().map(|(k, x)| (k, sig6(x))).collect()),
        x => x,
    }
}

fn stage_json(s: &zoom::Stage) -> Json {
    let id_or_null = |x: Option<&str>| x.map(|v| Json::Str(v.into())).unwrap_or(Json::Null);
    let spans = s
        .spans
        .iter()
        .map(|x| {
            Json::obj()
                .set("row", x.row)
                .set("id", x.id.as_str())
                .set("from", x.from)
                .set("to", x.to)
                .build()
        })
        .collect();
    let marks = s
        .marks
        .iter()
        .map(|x| {
            Json::obj()
                .set("row", x.row)
                .set("id", x.id.as_str())
                .set("t", x.t)
                .build()
        })
        .collect();
    let moons = s
        .moons
        .iter()
        .map(|m| {
            Json::obj()
                .set("id", m.id)
                .set("name", m.name)
                .set("parent", m.parent)
                .set("a", m.a)
                .set("radius", m.radius)
                .set("parent_radius", m.parent_radius)
                .set("period_d", m.period_d)
                .set("rate", m.rate)
                .set("phase", m.phase)
                .set(
                    "e1",
                    Json::Arr(m.e1.iter().map(|&x| Json::from(x)).collect()),
                )
                .set(
                    "e2",
                    Json::Arr(m.e2.iter().map(|&x| Json::from(x)).collect()),
                )
                .set(
                    "pole",
                    Json::Arr(m.pole.iter().map(|&x| Json::from(x)).collect()),
                )
                .build()
        })
        .collect();
    sig6(with(
        motion_json(s.id, &s.path),
        Json::obj()
            .set("id", s.id)
            .set("centre", id_or_null(s.centre))
            .set("focus", id_or_null(s.focus))
            .set("unit_m", s.unit_m)
            .set("unit_yr", s.unit_yr)
            .set("now", s.now)
            .set("spans", Json::Arr(spans))
            .set("marks", Json::Arr(marks))
            .set("moons", Json::Arr(moons))
            .build(),
    ))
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
    ("units", "The light-year, year, day and c in SI units"),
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
        "kerr.shadow",
        "Shadow outline (critical curve) at any spin and inclination, against EHT rings",
    ),
    (
        "kerr.disk",
        "Novikov–Thorne disk: flux, temperature, efficiency, peak photon energy",
    ),
    (
        "kerr.infall",
        "Proper and far-away time for a plunge from rest at infinity",
    ),
    (
        "kerr.rays",
        "Light or thrown bodies in the equatorial plane, followed through the horizon",
    ),
    (
        "horizon.fall",
        "Rain-frame fall through the Schwarzschild horizon to the singularity",
    ),
    (
        "horizon.beacon",
        "What a distant observer receives from a beacon falling to the horizon",
    ),
    (
        "horizon.flash",
        "Light flash emitted in the rain frame, inside or outside the horizon",
    ),
    (
        "horizon.lightcones",
        "Radial light rays and rain worldlines in Painlevé–Gullstrand coordinates",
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
    (
        "cosmo.lightcone",
        "Past light cone, Hubble sphere and horizons against cosmic time",
    ),
    (
        "ppn.tests",
        "Solar-system tests against PPN γ, β or Brans–Dicke ω, with bounds",
    ),
    (
        "warp.alcubierre",
        "Alcubierre bubble: York time, energy density, total energy",
    ),
    (
        "wormhole.timemachine",
        "Wormhole time machine from a moving mouth's clock lag",
    ),
    (
        "hawking.evaporate",
        "Hawking temperature, lifetime and evaporation curves",
    ),
    (
        "unruh.temperature",
        "Unruh temperature of an accelerated detector",
    ),
    (
        "gw.chirp",
        "Compact-binary inspiral waveform at quadrupole order",
    ),
    ("galaxy.model", "Parameters of the procedural galaxy"),
    (
        "galaxy.where",
        "Star density and arm strength at a point in the galaxy",
    ),
    ("galaxy.sector", "Every star near a point, nearest first"),
    (
        "galaxy.system",
        "One star with its planets and surface clock rate",
    ),
    ("galaxy.find", "Nearest star of a given sort"),
    (
        "sky.sights",
        "Real pictures of the sky: where each one is, how wide and how far",
    ),
    (
        "ship.step",
        "Advance the explorer's ship one frame under its warp rule",
    ),
    (
        "ship.trip",
        "The explorer's warp to a target: a smooth zoom and pan, sampled",
    ),
    (
        "universe.near",
        "Galaxies near a point, real and drawn, nearest first",
    ),
    (
        "universe.galaxy",
        "One galaxy's place, orientation and shape",
    ),
    (
        "universe.exit",
        "Where the explorer sends you after falling into a black hole (a rule, not physics)",
    ),
    (
        "galaxy.landmarks",
        "Real named objects placed in the galaxy model's frame",
    ),
    (
        "motion.path",
        "How the planets, the Sun, the Local Group and the universe move over time",
    ),
    (
        "motion.zoom",
        "One zoom from a point on the Earth to the expanding universe: seven stages with who is where, and for how long",
    ),
    ("scenarios", "Worked comparisons across the universe"),
];

#[cfg(test)]
mod tests {
    use super::handle;

    #[test]
    fn every_op_answers() {
        let reqs = [
            r#"{"op":"capabilities"}"#,
            r#"{"op":"units"}"#,
            r#"{"op":"batch","requests":[{"op":"units"}]}"#,
            r#"{"op":"constants"}"#,
            r#"{"op":"bodies"}"#,
            r#"{"op":"sr.kinematics","gamma":2}"#,
            r#"{"op":"sr.curve","n":10}"#,
            r#"{"op":"sr.doppler","beta":0.5,"n":5}"#,
            r#"{"op":"sr.compose","u":0.5,"v":0.5}"#,
            r#"{"op":"sr.boost","beta":0.5,"events":[[1,0],[0,1]]}"#,
            r#"{"op":"sr.rocket","distance_ly":4.2,"n":10}"#,
            r#"{"op":"ship.step","x_ly":0,"y_ly":0,"z_ly":0,"fx":1,"fy":0,"fz":0,"throttle":0.5,"dt":0.016}"#,
            r#"{"op":"sky.sights"}"#,
            r#"{"op":"ship.trip","distance_ly":1000,"from_scale_ly":50000,"to_scale_ly":0.05,"n":20}"#,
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
            r#"{"op":"kerr.shadow","spin":0.9,"inclination_deg":17,"n":20}"#,
            r#"{"op":"kerr.disk","spin":0.9,"r_out":40,"n":20}"#,
            r#"{"op":"kerr.infall","spin":0.5,"r_start":12,"n":20}"#,
            r#"{"op":"kerr.rays","spin":0.7,"rays":[[20,3,180],[20,-9,180]],"n":40}"#,
            r#"{"op":"kerr.rays","spin":0.7,"body":"matter","speed":0.3,"rays":[[10,0,90]],"n":40}"#,
            r#"{"op":"horizon.fall","r_start":20,"n":40}"#,
            r#"{"op":"horizon.beacon","r_start":10,"n":40}"#,
            r#"{"op":"horizon.flash","x":1.5,"y":0,"n_rays":16,"t_max":5,"n_t":10}"#,
            r#"{"op":"horizon.lightcones","n":4}"#,
            r#"{"op":"geodesic.schwarzschild","r":10,"beta_phi":0.4,"n":50,"max_tau":200}"#,
            r#"{"op":"lensing.deflection","n":10}"#,
            r#"{"op":"cosmo.at","z":2}"#,
            r#"{"op":"cosmo.curve","n":10}"#,
            r#"{"op":"cosmo.lightcone","n":20,"z_marks":[2]}"#,
            r#"{"op":"scenarios"}"#,
            r#"{"op":"ppn.tests","omega_bd":500}"#,
            r#"{"op":"warp.alcubierre","v":2,"n":16}"#,
            r#"{"op":"wormhole.timemachine","beta":0.9,"n":10}"#,
            r#"{"op":"hawking.evaporate","mass_kg":1e11,"n":10}"#,
            r#"{"op":"unruh.temperature","accel":9.8}"#,
            r#"{"op":"gw.chirp","m1":10,"m2":10,"cycles":10}"#,
            r#"{"op":"galaxy.model"}"#,
            r#"{"op":"galaxy.where","x_ly":26700,"y_ly":0}"#,
            r#"{"op":"galaxy.sector","x_ly":26700,"y_ly":0,"z_ly":0,"radius_ly":30}"#,
            r#"{"op":"galaxy.system","id":"core","from_x_ly":26700,"from_y_ly":0}"#,
            r#"{"op":"galaxy.find","x_ly":26700,"y_ly":0,"kind":"black_hole","max_radius_ly":800}"#,
            r#"{"op":"galaxy.landmarks"}"#,
            r#"{"op":"universe.near","x_ly":0,"y_ly":0,"radius_ly":10000000}"#,
            r#"{"op":"universe.galaxy","id":"m31"}"#,
            r#"{"op":"universe.exit","galaxy":"milky_way","id":"core"}"#,
            r#"{"op":"motion.path","level":"planets","galactic":true,"n":20}"#,
            r#"{"op":"motion.zoom"}"#,
        ];
        for r in reqs {
            let out = handle(r);
            assert!(out.starts_with(r#"{"ok":true"#), "{r} → {out}");
        }
        // The list `capabilities` gives and the operations tried here are the same, name for name.
        let tried: std::collections::BTreeSet<_> = reqs
            .iter()
            .map(|r| {
                let j = super::json::parse(r).unwrap();
                j.get("op").unwrap().as_str().unwrap().to_string()
            })
            .collect();
        let listed: std::collections::BTreeSet<_> =
            super::OPS.iter().map(|o| o.0.to_string()).collect();
        assert_eq!(tried, listed);
    }

    #[test]
    fn a_cosmology_with_no_answers_is_refused() {
        assert!(handle(r#"{"op":"cosmo.curve","h0":-5}"#).contains(r#""kind":"invalid""#));
        assert!(handle(r#"{"op":"cosmo.curve","z_max":-1}"#).contains(r#""kind":"invalid""#));
    }

    #[test]
    fn doppler_needs_a_speed_below_c() {
        assert!(handle(r#"{"op":"sr.doppler","beta":2,"n":5}"#).contains(r#""kind":"domain""#));
        assert!(handle(r#"{"op":"sr.doppler","beta":-1,"n":5}"#).contains(r#""kind":"domain""#));
        assert!(handle(r#"{"op":"sr.doppler","beta":-0.5,"n":5}"#).starts_with(r#"{"ok":true"#));
    }

    #[test]
    fn a_twin_who_stays_put_has_no_trip() {
        assert!(
            handle(r#"{"op":"sr.twin","beta":0,"distance_ly":4}"#).contains(r#""kind":"domain""#)
        );
        assert!(
            handle(r#"{"op":"sr.twin","beta":-0.8,"distance_ly":4}"#)
                .contains(r#""kind":"domain""#)
        );
    }

    #[test]
    fn a_bound_orbit_needs_both_turning_points() {
        let lone = r#"{"op":"geodesic.schwarzschild","r":10,"beta_phi":0.4,"periapsis":20}"#;
        assert!(handle(lone).contains(r#""kind":"invalid""#));
        let both = r#"{"op":"geodesic.schwarzschild","r":7,"periapsis":7,"apoapsis":40,"n":20}"#;
        assert!(handle(both).starts_with(r#"{"ok":true"#));
    }

    #[test]
    fn galaxy_ops_reach_other_galaxies_and_the_sun() {
        let sun = handle(r#"{"op":"galaxy.system","id":"sol"}"#);
        assert!(sun.contains(r#""Earth""#), "{sun}");
        let m31 =
            handle(r#"{"op":"galaxy.sector","galaxy":"m31","x_ly":54000,"y_ly":0,"radius_ly":20}"#);
        let mw = handle(r#"{"op":"galaxy.sector","x_ly":54000,"y_ly":0,"radius_ly":20}"#);
        assert!(m31.starts_with(r#"{"ok":true"#) && m31 != mw);
        let away = handle(r#"{"op":"galaxy.system","galaxy":"m31","id":"sol"}"#);
        assert!(away.starts_with(r#"{"ok":false"#));
        let star = handle(r#"{"op":"universe.exit","id":"sol"}"#);
        assert!(star.starts_with(r#"{"ok":false"#));
    }

    #[test]
    fn the_sun_level_can_carry_the_galaxy() {
        let still = handle(r#"{"op":"motion.path","level":"sun","n":20}"#);
        let moving = handle(r#"{"op":"motion.path","level":"sun","moving":true,"n":20}"#);
        assert!(moving.starts_with(r#"{"ok":true"#), "{moving}");
        assert!(moving.contains(r#""id":"centre""#));
        assert!(!still.contains(r#""id":"centre""#));
    }

    #[test]
    fn speed_curve_reaches_deep_toward_c() {
        // 1 − β down to 1e-24 must survive: forming β first would round it to exactly 1.
        let out = crate::json::parse(&handle(
            r#"{"op":"sr.curve","n":50,"min_one_minus_beta":1e-24}"#,
        ))
        .unwrap();
        let r = out.get("result").expect("sr.curve should answer");
        let e: Vec<f64> = match r.get("one_minus_beta").unwrap() {
            crate::json::Json::Arr(v) => v.iter().map(|x| x.as_f64().unwrap()).collect(),
            _ => panic!("one_minus_beta is not an array"),
        };
        assert_eq!(e.len(), 50);
        assert!((e[0] - 1.0).abs() < 1e-15);
        assert!((e[49] / 1e-24 - 1.0).abs() < 1e-9);
        let bad = handle(r#"{"op":"sr.curve","min_one_minus_beta":0}"#);
        assert!(bad.contains("\"ok\":false"));
    }

    #[test]
    fn evaporation_history_resolves_the_end() {
        let out =
            crate::json::parse(&handle(r#"{"op":"hawking.evaporate","mass_kg":1e12}"#)).unwrap();
        let r = out.get("result").unwrap();
        let col = |k: &str| -> Vec<f64> {
            match r.get(k).unwrap() {
                crate::json::Json::Arr(v) => v.iter().map(|x| x.as_f64().unwrap()).collect(),
                _ => panic!("{k} is not an array"),
            }
        };
        let (m, left, t) = (col("history_m"), col("history_left"), col("history_t"));
        let life = r.get("lifetime_s").unwrap().as_f64().unwrap();
        let n = m.len();
        assert_eq!(left.len(), n);
        assert!(
            m.windows(2).all(|w| w[1] < w[0]),
            "mass must fall monotonically"
        );
        assert!(
            t.windows(2).all(|w| w[1] >= w[0]),
            "time must not run backwards"
        );
        // The point before the end keeps 10⁻⁵ of the mass and about 10⁻¹⁵ of the lifetime.
        assert!((m[n - 2] / 1e12 - 1e-5).abs() < 1e-9);
        assert!((left[n - 2] / life - 1e-15).abs() < 1e-24);
        assert_eq!(m[n - 1], 0.0);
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

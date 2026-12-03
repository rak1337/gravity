//! How everything we sit on moves, one scale at a time: the planets round the Sun, the Sun round
//! the galaxy, the galaxy round its neighbour, and the expansion of the universe that carries the
//! rest apart while leaving every bound orbit alone.
//!
//! Each level returns sampled tracks on a shared time grid, plus the numbers a reader needs to
//! compare levels: periods, extremes, and how small the Hubble flow is across each system next to
//! its own orbital speed.

use crate::consts::{AU, C, GM_SUN, MPC, PC, YEAR};
use crate::cosmo::{self, Model};
use crate::error::{Error, Res};
use crate::num::linspace;
use std::f64::consts::{PI, TAU};

/// One moving thing, sampled on the level's time grid.
#[derive(Clone, Debug)]
pub struct Track {
    pub id: &'static str,
    pub name: String,
    pub x: Vec<f64>,
    pub y: Vec<f64>,
    pub z: Vec<f64>,
    /// Distance from the level's centre (Sun, galactic centre, the other galaxy, us).
    pub r: Vec<f64>,
    pub facts: Vec<(&'static str, Option<f64>)>,
    /// Extra per-sample series for this track.
    pub series: Vec<(&'static str, Vec<f64>)>,
}

#[derive(Clone, Debug)]
pub struct Path {
    pub t: Vec<f64>,
    pub t_unit: &'static str,
    pub len_unit: &'static str,
    pub frame: &'static str,
    pub tracks: Vec<Track>,
    pub facts: Vec<(&'static str, Option<f64>)>,
    /// Extra per-sample series (scale factor, Hubble rate and so on).
    pub series: Vec<(&'static str, Vec<f64>)>,
    /// H0 times the system's size, its orbital speed, and their ratio.
    pub hubble: Option<[f64; 3]>,
    pub model: &'static str,
    pub kind: &'static str,
}

pub(crate) fn track(id: &'static str, name: impl Into<String>, n: usize) -> Track {
    Track {
        id,
        name: name.into(),
        x: Vec::with_capacity(n),
        y: Vec::with_capacity(n),
        z: Vec::with_capacity(n),
        r: Vec::with_capacity(n),
        facts: vec![],
        series: vec![],
    }
}

impl Track {
    pub(crate) fn push(&mut self, p: [f64; 3]) {
        self.x.push(p[0]);
        self.y.push(p[1]);
        self.z.push(p[2]);
        self.r.push(norm(p));
    }
}

pub(crate) fn norm(p: [f64; 3]) -> f64 {
    (p[0] * p[0] + p[1] * p[1] + p[2] * p[2]).sqrt()
}

fn span(from: f64, to: f64, max: f64, unit: &str) -> Res<()> {
    if !(from < to) || from < -max || to > max {
        return Err(Error::invalid(format!(
            "Need {} ≤ from < to ≤ {max} {unit}",
            -max
        )));
    }
    Ok(())
}

/// H0 in km/s per metre.
pub(crate) fn h0_per_m(m: &Model) -> f64 {
    m.h0 / MPC
}

// ── Planets ──────────────────────────────────────────────────────────────────────────────────

/// J2000 mean elements and rates per Julian century (Standish, JPL, valid 1800–2050):
/// a (AU), e, I, L, long. perihelion ϖ, long. node Ω (degrees).
pub(crate) const PLANETS: [(&str, &str, [f64; 6], [f64; 6]); 8] = [
    (
        "mercury",
        "Mercury",
        [
            0.38709927,
            0.20563593,
            7.00497902,
            252.25032350,
            77.45779628,
            48.33076593,
        ],
        [
            0.00000037,
            0.00001906,
            -0.00594749,
            149472.67411175,
            0.16047689,
            -0.12534081,
        ],
    ),
    (
        "venus",
        "Venus",
        [
            0.72333566,
            0.00677672,
            3.39467605,
            181.97909950,
            131.60246718,
            76.67984255,
        ],
        [
            0.00000390,
            -0.00004107,
            -0.00078890,
            58517.81538729,
            0.00268329,
            -0.27769418,
        ],
    ),
    (
        "earth",
        "Earth",
        [
            1.00000261,
            0.01671123,
            -0.00001531,
            100.46457166,
            102.93768193,
            0.0,
        ],
        [
            0.00000562,
            -0.00004392,
            -0.01294668,
            35999.37244981,
            0.32327364,
            0.0,
        ],
    ),
    (
        "mars",
        "Mars",
        [
            1.52371034,
            0.09339410,
            1.84969142,
            -4.55343205,
            -23.94362959,
            49.55953891,
        ],
        [
            0.00001847,
            0.00007882,
            -0.00813131,
            19140.30268499,
            0.44441088,
            -0.29257343,
        ],
    ),
    (
        "jupiter",
        "Jupiter",
        [
            5.20288700,
            0.04838624,
            1.30439695,
            34.39644051,
            14.72847983,
            100.47390909,
        ],
        [
            -0.00011607,
            -0.00013253,
            -0.00183714,
            3034.74612775,
            0.21252668,
            0.20469106,
        ],
    ),
    (
        "saturn",
        "Saturn",
        [
            9.53667594,
            0.05386179,
            2.48599187,
            49.95424423,
            92.59887831,
            113.66242448,
        ],
        [
            -0.00125060,
            -0.00050991,
            0.00193609,
            1222.49362201,
            -0.41897216,
            -0.28867794,
        ],
    ),
    (
        "uranus",
        "Uranus",
        [
            19.18916464,
            0.04725744,
            0.77263783,
            313.23810451,
            170.95427630,
            74.01692503,
        ],
        [
            -0.00196176,
            -0.00004397,
            -0.00242939,
            428.48202785,
            0.40805281,
            0.04240589,
        ],
    ),
    (
        "neptune",
        "Neptune",
        [
            30.06992276,
            0.00859048,
            1.77004347,
            -55.12002969,
            44.96476227,
            131.78422574,
        ],
        [
            0.00026291,
            0.00005105,
            0.00035372,
            218.45945325,
            -0.32241464,
            -0.01508219,
        ],
    ),
];

/// Obliquity of the ecliptic at J2000, degrees (IAU 2006).
pub(crate) const OBLIQUITY_DEG: f64 = 23.439_279_4;

/// ICRS equatorial to galactic rotation (Hipparcos, ESA 1997).
pub(crate) const EQ_TO_GAL: [[f64; 3]; 3] = [
    [-0.054_875_560_4, -0.873_437_090_2, -0.483_835_015_5],
    [0.494_109_427_9, -0.444_829_630_0, 0.746_982_244_5],
    [-0.867_666_149_0, -0.198_076_373_4, 0.455_983_776_2],
];

pub(crate) fn ecl_to_gal(p: [f64; 3]) -> [f64; 3] {
    let (s, c) = OBLIQUITY_DEG.to_radians().sin_cos();
    let q = [p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c];
    let m = EQ_TO_GAL;
    [
        m[0][0] * q[0] + m[0][1] * q[1] + m[0][2] * q[2],
        m[1][0] * q[0] + m[1][1] * q[1] + m[1][2] * q[2],
        m[2][0] * q[0] + m[2][1] * q[1] + m[2][2] * q[2],
    ]
}

/// Solar motion relative to the local standard of rest (Schönrich, Binney & Dehnen 2010),
/// km/s: towards the galactic centre, along rotation, towards the north galactic pole.
pub const SOLAR_UVW: [f64; 3] = [11.1, 12.24, 7.25];
/// Circular speed at the Sun, km/s, and the Sun's distance from the centre, kpc
/// (GRAVITY Collaboration 2019; Reid & Brunthaler 2020 for the speed).
pub const V_CIRC: f64 = 233.0;
pub const R0_KPC: f64 = 8.178;
/// Height above the midplane, kpc (Bennett & Bovy 2019).
pub const Z0_KPC: f64 = 0.0208;

/// Heliocentric ecliptic position (AU) of a planet `t` Julian years after J2000.
pub(crate) fn planet_at(el: &[f64; 6], rate: &[f64; 6], t: f64) -> [f64; 3] {
    let c = t / 100.0;
    let a = el[0] + rate[0] * c;
    let e = el[1] + rate[1] * c;
    let i = (el[2] + rate[2] * c).to_radians();
    let l = el[3] + rate[3] * c;
    let wb = el[4] + rate[4] * c;
    let om = (el[5] + rate[5] * c).to_radians();
    let w = (wb.to_radians()) - om;
    kepler_point(a, e, i, om, w, (l - wb).to_radians())
}

/// Position on a Kepler ellipse: semi-major axis `a`, eccentricity `e`, inclination `i`, node
/// `om`, argument of pericentre `w` and mean anomaly `m` (radians), in the reference frame.
pub(crate) fn kepler_point(a: f64, e: f64, i: f64, om: f64, w: f64, m: f64) -> [f64; 3] {
    let mut m = m.rem_euclid(TAU);
    if m > PI {
        m -= TAU;
    }
    let mut ea = if e < 0.8 { m } else { PI };
    for _ in 0..30 {
        let d = (ea - e * ea.sin() - m) / (1.0 - e * ea.cos());
        ea -= d;
        if d.abs() < 1e-14 {
            break;
        }
    }
    let xp = a * (ea.cos() - e);
    let yp = a * (1.0 - e * e).sqrt() * ea.sin();
    let (sw, cw) = w.sin_cos();
    let (so, co) = om.sin_cos();
    let (si, ci) = i.sin_cos();
    [
        (cw * co - sw * so * ci) * xp + (-sw * co - cw * so * ci) * yp,
        (cw * so + sw * co * ci) * xp + (-sw * so + cw * co * ci) * yp,
        (sw * si) * xp + (cw * si) * yp,
    ]
}

/// The eight planets from `from` to `to` years after now (`now_yr` is the calendar year).
/// `galactic` adds the Sun's own motion through the galaxy, so each orbit draws a helix.
pub fn planets(now_yr: f64, from: f64, to: f64, n: usize, galactic: bool) -> Res<Path> {
    span(from, to, 2000.0, "yr")?;
    if !(1000.0..=3000.0).contains(&now_yr) {
        return Err(Error::invalid(
            "`now_yr` must be a calendar year in 1000–3000",
        ));
    }
    let t0 = now_yr - 2000.0;
    let ts: Vec<f64> = linspace(from, to, n).collect();
    // Solar velocity in the galactic rest frame, AU per year.
    let kms_au_yr = 1e3 * YEAR / AU;
    let vg = [
        SOLAR_UVW[0] * kms_au_yr,
        (V_CIRC + SOLAR_UVW[1]) * kms_au_yr,
        SOLAR_UVW[2] * kms_au_yr,
    ];
    let mut out = vec![];
    if galactic {
        let mut s = track("sun", "Sun", n);
        for &t in &ts {
            s.push([vg[0] * t, vg[1] * t, vg[2] * t]);
        }
        s.facts.push(("speed_kms", Some(norm(vg) / kms_au_yr)));
        out.push(s);
    }
    for (id, name, el, rate) in PLANETS.iter() {
        let mut tr = track(id, *name, n);
        for &t in &ts {
            let p = planet_at(el, rate, t0 + t);
            if galactic {
                let g = ecl_to_gal(p);
                tr.push([g[0] + vg[0] * t, g[1] + vg[1] * t, g[2] + vg[2] * t]);
            } else {
                tr.push(p);
            }
        }
        if galactic {
            // The distance that matters is still the one from the Sun.
            tr.r = ts
                .iter()
                .map(|&t| norm(planet_at(el, rate, t0 + t)))
                .collect();
        }
        let (a, e) = (el[0], el[1]);
        let a_m = a * AU;
        let period = 36000.0 / rate[3];
        tr.facts = vec![
            ("a_au", Some(a)),
            ("e", Some(e)),
            ("i_deg", Some(el[2])),
            ("period_yr", Some(period)),
            ("perihelion_au", Some(a * (1.0 - e))),
            ("aphelion_au", Some(a * (1.0 + e))),
            (
                "v_perihelion_kms",
                Some((GM_SUN * (1.0 + e) / (a_m * (1.0 - e))).sqrt() / 1e3),
            ),
            (
                "v_aphelion_kms",
                Some((GM_SUN * (1.0 - e) / (a_m * (1.0 + e))).sqrt() / 1e3),
            ),
            ("v_mean_kms", Some((GM_SUN / a_m).sqrt() / 1e3)),
        ];
        out.push(tr);
    }
    // Angle between the ecliptic pole and the galactic pole.
    let pole = ecl_to_gal([0.0, 0.0, 1.0]);
    let tilt = pole[2].clamp(-1.0, 1.0).acos().to_degrees();
    let m = Model::PLANCK18;
    let v_earth = (GM_SUN / AU).sqrt() / 1e3;
    let flow = h0_per_m(&m) * AU;
    Ok(Path {
        t: ts,
        t_unit: "yr",
        len_unit: "AU",
        frame: if galactic {
            "Galactic axes (x to the centre, y along rotation, z to the north pole), moving with the galaxy's rest frame"
        } else {
            "Heliocentric ecliptic J2000"
        },
        tracks: out,
        facts: vec![
            ("ecliptic_tilt_deg", Some(tilt)),
            ("sun_speed_kms", Some(norm(vg) / kms_au_yr)),
            ("sun_au_per_yr", Some(norm(vg))),
            ("now_yr", Some(now_yr)),
        ],
        series: vec![],
        hubble: Some([flow, v_earth, flow / v_earth]),
        model: if galactic {
            "Keplerian orbits from JPL J2000 mean elements, carried along the Sun's galactic velocity (LSR circular speed plus Schönrich 2010 solar motion)"
        } else {
            "Keplerian orbits from JPL J2000 mean elements and their secular rates; no mutual perturbations"
        },
        kind: "leading",
    })
}

// ── The Sun round the galaxy ─────────────────────────────────────────────────────────────────

/// G in kpc (km/s)² per solar mass.
fn g_kpc() -> f64 {
    GM_SUN / (1e3 * PC) / 1e6
}
/// Myr per kpc/(km/s).
fn myr_per_unit() -> f64 {
    PC / (1e6 * YEAR)
}

const BULGE_M: f64 = 1.0e10;
const BULGE_A: f64 = 0.6;
const DISK_M: f64 = 6.8e10;
const DISK_A: f64 = 3.0;
const DISK_B: f64 = 0.28;
const HALO_RS: f64 = 16.0;

struct Galaxy {
    gb: f64,
    gd: f64,
    gh: f64,
}

impl Galaxy {
    /// Bulge and disk as fixed, the halo scaled so the circular speed at R0 is V_CIRC.
    fn new() -> Galaxy {
        let g = g_kpc();
        let r = R0_KPC;
        let vb = g * BULGE_M * r / (r + BULGE_A).powi(2);
        let vd = g * DISK_M * r * r / (r * r + (DISK_A + DISK_B).powi(2)).powf(1.5);
        let x = r / HALO_RS;
        let gh = (V_CIRC * V_CIRC - vb - vd) * r / ((1.0 + x).ln() - x / (1.0 + x));
        Galaxy {
            gb: g * BULGE_M,
            gd: g * DISK_M,
            gh,
        }
    }
    fn phi(&self, p: [f64; 3]) -> f64 {
        let r = norm(p);
        let rr = p[0] * p[0] + p[1] * p[1];
        let s = (p[2] * p[2] + DISK_B * DISK_B).sqrt();
        -self.gb / (r + BULGE_A)
            - self.gd / (rr + (DISK_A + s).powi(2)).sqrt()
            - self.gh * (1.0 + r / HALO_RS).ln() / r
    }
    fn acc(&self, p: [f64; 3]) -> [f64; 3] {
        let r = norm(p);
        let rr = p[0] * p[0] + p[1] * p[1];
        let s = (p[2] * p[2] + DISK_B * DISK_B).sqrt();
        let d = (rr + (DISK_A + s).powi(2)).powf(1.5);
        let kb = self.gb / (r * (r + BULGE_A).powi(2));
        let x = r / HALO_RS;
        let kh = self.gh * ((1.0 + x).ln() - x / (1.0 + x)) / (r * r * r);
        let kd = self.gd / d;
        [
            -(kb + kh + kd) * p[0],
            -(kb + kh + kd) * p[1],
            -(kb + kh) * p[2] - kd * p[2] * (DISK_A + s) / s,
        ]
    }
    fn vcirc(&self, r: f64) -> f64 {
        let a = self.acc([r, 0.0, 0.0]);
        (-a[0] * r).sqrt()
    }
}

/// Kick-drift-kick leapfrog from (p, v) with step `dt` (may be negative) for `steps` steps.
/// Returns every state, starting with the first.
fn leapfrog(
    acc: &impl Fn([f64; 3]) -> [f64; 3],
    mut p: [f64; 3],
    mut v: [f64; 3],
    dt: f64,
    steps: usize,
) -> Vec<([f64; 3], [f64; 3])> {
    let mut out = Vec::with_capacity(steps + 1);
    out.push((p, v));
    let mut a = acc(p);
    for _ in 0..steps {
        for k in 0..3 {
            v[k] += 0.5 * dt * a[k];
            p[k] += dt * v[k];
        }
        a = acc(p);
        for k in 0..3 {
            v[k] += 0.5 * dt * a[k];
        }
        out.push((p, v));
    }
    out
}

/// States at times `ts` (same units as dt), from a forward and a backward run starting at t = 0.
fn sample(
    fwd: &[([f64; 3], [f64; 3])],
    back: &[([f64; 3], [f64; 3])],
    dt: f64,
    ts: &[f64],
) -> Vec<[f64; 3]> {
    ts.iter()
        .map(|&t| {
            let run = if t >= 0.0 { fwd } else { back };
            let f = t.abs() / dt;
            let i = (f.floor() as usize).min(run.len().saturating_sub(2));
            let u = (f - i as f64).clamp(0.0, 1.0);
            let (a, b) = (run[i].0, run[i + 1].0);
            [
                a[0] + (b[0] - a[0]) * u,
                a[1] + (b[1] - a[1]) * u,
                a[2] + (b[2] - a[2]) * u,
            ]
        })
        .collect()
}

/// Mean spacing of the times at which `f` turns from falling to rising (local minima) or,
/// with `cross`, at which it crosses zero upwards.
fn mean_period(xs: &[f64], dt: f64, cross: bool) -> Option<f64> {
    let mut hits = vec![];
    for i in 1..xs.len().saturating_sub(1) {
        let hit = if cross {
            xs[i - 1] < 0.0 && xs[i] >= 0.0
        } else {
            xs[i] < xs[i - 1] && xs[i] <= xs[i + 1]
        };
        if hit {
            // Refine with the neighbours.
            let t = if cross {
                (i - 1) as f64 + xs[i - 1] / (xs[i - 1] - xs[i])
            } else {
                let (a, b, c) = (xs[i - 1], xs[i], xs[i + 1]);
                let den = a - 2.0 * b + c;
                i as f64
                    + if den.abs() > 0.0 {
                        0.5 * (a - c) / den
                    } else {
                        0.0
                    }
            };
            hits.push(t * dt);
        }
    }
    if hits.len() < 2 {
        return None;
    }
    Some((hits[hits.len() - 1] - hits[0]) / (hits.len() - 1) as f64)
}

/// Andromeda's direction in galactic coordinates (l, b), degrees.
const M31_L_DEG: f64 = 121.17;
const M31_B_DEG: f64 = -21.57;

/// The Sun's orbit in a three-part Milky Way potential, `from`..`to` Myr from now.
/// `moving` carries the whole galaxy along its fall towards Andromeda (the Local Group orbit
/// below, along the line between the two), so the centre moves and the Sun's orbit is drawn out.
pub fn sun(from: f64, to: f64, n: usize, moving: bool) -> Res<Path> {
    span(from, to, 5000.0, "Myr")?;
    let gx = Galaxy::new();
    let unit = myr_per_unit();
    let dt = 0.05 / unit; // 0.05 Myr
    // Sun on +x; rotation is clockwise seen from the north galactic pole, so along −y.
    let p0 = [R0_KPC, 0.0, Z0_KPC];
    let v0 = [-SOLAR_UVW[0], -(V_CIRC + SOLAR_UVW[1]), SOLAR_UVW[2]];
    // Always run at least 1.5 Gyr each way so periods are measured over several cycles.
    let reach = |t: f64| ((t.abs().max(1500.0) / unit) / dt).ceil() as usize + 2;
    let acc = |p| gx.acc(p);
    let fwd = leapfrog(&acc, p0, v0, dt, reach(to));
    let back = leapfrog(&acc, p0, [-v0[0], -v0[1], -v0[2]], dt, reach(from));
    let ts: Vec<f64> = linspace(from, to, n).collect();
    let tu: Vec<f64> = ts.iter().map(|t| t / unit).collect();
    // Drift of the galaxy's centre, kpc, in the galactocentric frame (x through the Sun, y against
    // rotation): the Milky Way's displacement towards Andromeda in the pair's own orbit.
    let drift: Vec<[f64; 3]> = if moving {
        let lg = local_group(from / 1e3, to / 1e3, n)?;
        let mw = &lg.tracks[0];
        let x0 = -M31_M / (MW_M + M31_M) * M31_D_KPC;
        let (l, b) = (M31_L_DEG.to_radians(), M31_B_DEG.to_radians());
        // heliocentric galactic to galactocentric: x and y flip
        let u = [-b.cos() * l.cos(), -b.cos() * l.sin(), b.sin()];
        mw.x.iter()
            .map(|x| {
                let d = x - x0;
                [u[0] * d, u[1] * d, u[2] * d]
            })
            .collect()
    } else {
        vec![[0.0; 3]; n]
    };
    let mut s = track("sun", "Sun", n);
    let mut centre = track("centre", "Galactic centre", n);
    for (p, d) in sample(&fwd, &back, dt, &tu).into_iter().zip(&drift) {
        s.push([p[0] + d[0], p[1] + d[1], p[2] + d[2]]);
        // what matters is still the distance from the centre
        *s.r.last_mut().unwrap() = norm(p);
        centre.push(*d);
    }
    // Facts from the forward run.
    let rs: Vec<f64> = fwd
        .iter()
        .map(|(p, _)| (p[0] * p[0] + p[1] * p[1]).sqrt())
        .collect();
    let zs: Vec<f64> = fwd.iter().map(|(p, _)| p[2]).collect();
    let mut phi = 0.0;
    let mut last = fwd[0].0[1].atan2(fwd[0].0[0]);
    for (p, _) in &fwd[1..] {
        let a = p[1].atan2(p[0]);
        let mut d = a - last;
        if d > PI {
            d -= TAU;
        } else if d < -PI {
            d += TAU;
        }
        phi += d;
        last = a;
    }
    let t_run = (fwd.len() - 1) as f64 * dt * unit;
    let p_phi = TAU * t_run / phi.abs();
    let p_r = mean_period(&rs, dt * unit, false);
    let p_z = mean_period(&zs, dt * unit, true);
    let e = |(p, v): &([f64; 3], [f64; 3])| {
        0.5 * (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) + gx.phi(*p)
    };
    let e0 = e(&fwd[0]);
    let drift = fwd
        .iter()
        .chain(back.iter())
        .map(|s| ((e(s) - e0) / e0).abs())
        .fold(0.0, f64::max);
    let rmin = rs.iter().copied().fold(f64::INFINITY, f64::min);
    let rmax = rs.iter().copied().fold(0.0, f64::max);
    let zmax = zs.iter().map(|z| z.abs()).fold(0.0, f64::max);
    let speed = norm(v0);
    let m = Model::PLANCK18;
    let flow = h0_per_m(&m) * R0_KPC * 1e3 * PC;
    let age = 4567.0;
    s.facts = vec![
        ("speed_kms", Some(speed)),
        ("r0_kpc", Some(R0_KPC)),
        ("z0_pc", Some(Z0_KPC * 1e3)),
    ];
    let mut tracks = vec![s];
    if moving {
        let fa = M31_M / (MW_M + M31_M);
        centre.facts = vec![("towards_andromeda_kms", Some(-fa * M31_VRAD))];
        tracks.insert(0, centre);
    }
    Ok(Path {
        t: ts,
        t_unit: "Myr",
        len_unit: "kpc",
        frame: if moving {
            "Galactocentric axes (x from the centre through the Sun today, z to the north galactic pole) at rest with the Local Group's centre of mass; the galaxy falls towards Andromeda"
        } else {
            "Galactocentric: x from the centre through the Sun, z to the north galactic pole; rotation is clockwise seen from the north"
        },
        tracks,
        facts: vec![
            ("period_azimuthal_myr", Some(p_phi)),
            ("period_radial_myr", p_r),
            ("period_vertical_myr", p_z),
            ("r_min_kpc", Some(rmin)),
            ("r_max_kpc", Some(rmax)),
            ("z_max_pc", Some(zmax * 1e3)),
            ("v_circ_kms", Some(gx.vcirc(R0_KPC))),
            ("orbits_since_birth", Some(age / p_phi)),
            ("sun_age_myr", Some(age)),
            ("energy_error", Some(drift)),
        ],
        series: vec![(
            "r_cyl",
            sample(&fwd, &back, dt, &tu)
                .iter()
                .map(|p| (p[0] * p[0] + p[1] * p[1]).sqrt())
                .collect(),
        )],
        hubble: Some([flow, V_CIRC, flow / V_CIRC]),
        model: if moving {
            "Static Milky Way: Hernquist bulge, Miyamoto–Nagai disk and NFW halo scaled to a 233 km/s circular speed at 8.18 kpc; leapfrog integration, no spiral arms or bar. The galaxy is carried along its point-mass orbit with Andromeda, radial part only (the sideways part is left out)"
        } else {
            "Static Milky Way: Hernquist bulge, Miyamoto–Nagai disk and NFW halo scaled to a 233 km/s circular speed at 8.18 kpc; leapfrog integration, no spiral arms or bar"
        },
        kind: "numerical",
    })
}

// ── The Milky Way and Andromeda ──────────────────────────────────────────────────────────────

const MW_M: f64 = 1.5e12;
const M31_M: f64 = 2.5e12;
const M31_D_KPC: f64 = 770.0;
const M31_VRAD: f64 = -109.3;
const M31_VTAN: f64 = 57.0;

/// The two big galaxies of the Local Group as point masses, `from`..`to` Gyr from now.
pub fn local_group(from: f64, to: f64, n: usize) -> Res<Path> {
    span(from, to, 20.0, "Gyr")?;
    let g = g_kpc();
    let gm = g * (MW_M + M31_M);
    let unit = myr_per_unit() / 1e3; // Gyr per kpc/(km/s)
    let dt = 0.0002 / unit; // 0.2 Myr
    // Relative vector from the Milky Way to Andromeda, in the orbital plane.
    let p0 = [M31_D_KPC, 0.0, 0.0];
    let v0 = [M31_VRAD, M31_VTAN, 0.0];
    let acc = |p: [f64; 3]| {
        let r = norm(p);
        let k = -gm / (r * r * r);
        [k * p[0], k * p[1], k * p[2]]
    };
    let reach = |t: f64| ((t.abs().max(12.0) / unit) / dt).ceil() as usize + 2;
    let fwd = leapfrog(&acc, p0, v0, dt, reach(to));
    let back = leapfrog(&acc, p0, [-v0[0], -v0[1], -v0[2]], dt, reach(from));
    let ts: Vec<f64> = linspace(from, to, n).collect();
    let tu: Vec<f64> = ts.iter().map(|t| t / unit).collect();
    let rel = sample(&fwd, &back, dt, &tu);
    let fm = MW_M / (MW_M + M31_M);
    let fa = M31_M / (MW_M + M31_M);
    let mut mw = track("milky_way", "Milky Way", n);
    let mut and = track("andromeda", "Andromeda", n);
    for p in &rel {
        mw.push([-fa * p[0], -fa * p[1], -fa * p[2]]);
        and.push([fm * p[0], fm * p[1], fm * p[2]]);
    }
    let sep: Vec<f64> = rel.iter().map(|&p| norm(p)).collect();
    mw.r = sep.clone();
    and.r = sep.clone();
    // Analytic Kepler numbers for the relative orbit.
    let v2 = v0[0] * v0[0] + v0[1] * v0[1];
    let en = 0.5 * v2 - gm / M31_D_KPC;
    let h = M31_D_KPC * v0[1];
    let a = -gm / (2.0 * en);
    let e = (1.0 + 2.0 * en * h * h / (gm * gm)).max(0.0).sqrt();
    let period = TAU * (a * a * a / gm).sqrt() * unit;
    // First pericentre from the forward run.
    let fr: Vec<f64> = fwd.iter().map(|(p, _)| norm(*p)).collect();
    let i_peri = (1..fr.len() - 1).find(|&i| fr[i] < fr[i - 1] && fr[i] <= fr[i + 1]);
    let e_of = |(p, v): &([f64; 3], [f64; 3])| {
        0.5 * (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) - gm / norm(*p)
    };
    let e0 = e_of(&fwd[0]);
    let drift = fwd
        .iter()
        .chain(back.iter())
        .map(|s| ((e_of(s) - e0) / e0).abs())
        .fold(0.0, f64::max);
    let m = Model::PLANCK18;
    let flow = h0_per_m(&m) * M31_D_KPC * 1e3 * PC;
    let vrel = v2.sqrt();
    mw.facts = vec![("mass_solar", Some(MW_M))];
    and.facts = vec![
        ("mass_solar", Some(M31_M)),
        ("l_deg", Some(121.17)),
        ("b_deg", Some(-21.57)),
    ];
    Ok(Path {
        t: ts,
        t_unit: "Gyr",
        len_unit: "kpc",
        frame: "Barycentre of the pair, in their orbital plane; x from the Milky Way towards Andromeda today",
        tracks: vec![mw, and],
        facts: vec![
            ("separation_now_kpc", Some(M31_D_KPC)),
            ("radial_kms", Some(M31_VRAD)),
            ("tangential_kms", Some(M31_VTAN)),
            ("total_mass_solar", Some(MW_M + M31_M)),
            ("pericentre_kpc", Some(a * (1.0 - e))),
            ("apocentre_kpc", Some(a * (1.0 + e))),
            ("eccentricity", Some(e)),
            ("period_gyr", Some(period)),
            ("first_pericentre_gyr", i_peri.map(|i| i as f64 * dt * unit)),
            // Motion through the cosmic microwave background (Planck 2018; Kogut et al. 1993).
            ("sun_cmb_kms", Some(369.82)),
            ("sun_cmb_l_deg", Some(264.021)),
            ("sun_cmb_b_deg", Some(48.253)),
            ("lg_cmb_kms", Some(627.0)),
            ("lg_cmb_l_deg", Some(276.0)),
            ("lg_cmb_b_deg", Some(30.0)),
            ("energy_error", Some(drift)),
        ],
        series: vec![],
        hubble: Some([flow, vrel, flow / vrel]),
        model: "Milky Way and Andromeda as point masses (1.5 and 2.5 × 10¹² solar masses) on a Kepler orbit from van der Marel 2019 motions; no dynamical friction, so they do not merge",
        kind: "numerical",
    })
}

// ── The expanding universe ───────────────────────────────────────────────────────────────────

/// Scale factor, Hubble rate and the proper distance of comoving galaxies, from `from` to `to`
/// Gyr after the Big Bang. Galaxies are placed by the redshift at which we see them today.
pub fn universe(m: Model, from: f64, to: f64, n: usize, zs: &[f64]) -> Res<Path> {
    span(from, to, 100.0, "Gyr")?;
    if from < 0.0 {
        return Err(Error::invalid(
            "Cosmic time starts at the Big Bang: `from` ≥ 0",
        ));
    }
    if zs.len() > 12 || zs.iter().any(|z| !(0.0..=20.0).contains(z)) {
        return Err(Error::invalid(
            "At most 12 galaxies, each with z in [0, 20]",
        ));
    }
    // Enough future to reach `to`: the Λ era grows a ≈ e^{H_Λ t}.
    let mut a_max = 2.0;
    let lc = loop {
        let lc = cosmo::light_cone(m, a_max, 2400, zs)?;
        if lc.t_gyr.last().copied().unwrap_or(0.0) >= to || a_max >= 100.0 {
            break lc;
        }
        a_max = (a_max * 2.0).min(100.0);
    };
    let t_end = lc.t_gyr.last().copied().unwrap_or(0.0);
    if to > t_end + 1e-9 {
        return Err(Error::domain(format!(
            "This model only reaches {t_end:.1} Gyr"
        )));
    }
    let ts: Vec<f64> = linspace(from, to, n).collect();
    let la: Vec<f64> = lc.a.iter().map(|a| a.ln()).collect();
    let a_at = |t: f64| -> f64 {
        let k = lc.t_gyr.partition_point(|&x| x < t);
        if k == 0 {
            // Before the first grid point the radiation/matter power law a ∝ t^{2/3} is close.
            return lc.a[0] * (t / lc.t_gyr[0]).max(0.0).powf(2.0 / 3.0);
        }
        let k = k.min(lc.t_gyr.len() - 1);
        let (t0, t1) = (lc.t_gyr[k - 1], lc.t_gyr[k]);
        let u = if t1 > t0 { (t - t0) / (t1 - t0) } else { 0.0 };
        (la[k - 1] + (la[k] - la[k - 1]) * u).exp()
    };
    let th = m.hubble_time() / (1e9 * YEAR);
    let e_of = |a: f64| (m.or / a.powi(4) + m.om / a.powi(3) + m.ok() / (a * a) + m.ol).sqrt();
    let a_s: Vec<f64> = ts.iter().map(|&t| a_at(t)).collect();
    let h_s: Vec<f64> = a_s.iter().map(|&a| m.h0 * e_of(a)).collect();
    let rh: Vec<f64> = a_s.iter().map(|&a| th / e_of(a)).collect();
    // Deceleration q = (Ωr/a⁴·2 + Ωm/a³ − 2ΩΛ) / (2E²).
    let q_s: Vec<f64> = a_s
        .iter()
        .map(|&a| {
            (2.0 * m.or / a.powi(4) + m.om / a.powi(3) - 2.0 * m.ol) / (2.0 * e_of(a).powi(2))
        })
        .collect();
    let mut tracks = vec![];
    for g in &lc.galaxies {
        let chi = g.comoving_gly;
        let mut tr = track("galaxy", format!("z = {}", g.z), n);
        for &a in &a_s {
            tr.push([a * chi, 0.0, 0.0]);
        }
        // Recession speed in units of c at each sample: H d / c = d / (c/H).
        let v: Vec<f64> = tr.x.iter().zip(&rh).map(|(d, r)| d / r).collect();
        tr.facts = vec![
            ("z", Some(g.z)),
            ("comoving_gly", Some(chi)),
            ("emitted_gyr", Some(g.t_emit_gyr)),
            ("proper_then_gly", Some(g.proper_emit_gly)),
            ("speed_now_c", Some(chi / th)),
        ];
        tr.series.push(("speed_c", v));
        tracks.push(tr);
    }
    // When expansion began to accelerate: q = 0, matter and Λ only.
    let a_acc = (m.om / (2.0 * m.ol)).cbrt();
    let t_acc = if m.ol > 0.0 {
        cosmo::at(m, 1.0 / a_acc - 1.0).ok().map(|r| r.age_gyr)
    } else {
        None
    };
    let mut facts = vec![
        ("age_now_gyr", Some(lc.age_now_gyr)),
        ("hubble_time_gyr", Some(th)),
        ("h0", Some(m.h0)),
        ("a_accelerate", if m.ol > 0.0 { Some(a_acc) } else { None }),
        ("t_accelerate_gyr", t_acc),
        ("omega_m", Some(m.om)),
        ("omega_l", Some(m.ol)),
    ];
    facts.push(("c_kms", Some(C / 1e3)));
    Ok(Path {
        t: ts,
        t_unit: "Gyr",
        len_unit: "Gly",
        frame: "Proper distance from us along a line of sight; each galaxy keeps its comoving distance",
        tracks,
        facts,
        series: vec![
            ("a", a_s),
            ("hubble_kms_mpc", h_s),
            ("hubble_radius_gly", rh),
            ("q", q_s),
        ],
        hubble: None,
        model: "FLRW with Λ, matter and radiation (Planck 2018 by default); comoving galaxies with no peculiar motion",
        kind: "numerical",
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fact(p: &Path, k: &str) -> f64 {
        p.facts.iter().find(|f| f.0 == k).and_then(|f| f.1).unwrap()
    }

    #[test]
    fn earth_goes_round_once_a_year() {
        let p = planets(2000.0, 0.0, 1.0000174, 400, false).unwrap();
        let e = p.tracks.iter().find(|t| t.id == "earth").unwrap();
        let (x0, y0) = (e.x[0], e.y[0]);
        let (x1, y1) = (e.x[399], e.y[399]);
        assert!(((x1 - x0).powi(2) + (y1 - y0).powi(2)).sqrt() < 2e-3);
        let rmin = e.r.iter().copied().fold(9.0, f64::min);
        let rmax = e.r.iter().copied().fold(0.0, f64::max);
        assert!(
            (rmin - 0.9833).abs() < 2e-3 && (rmax - 1.0167).abs() < 2e-3,
            "{rmin} {rmax}"
        );
        // About 60° between the ecliptic and the galactic plane.
        assert!((fact(&p, "ecliptic_tilt_deg") - 60.19).abs() < 0.1);
        // The Hubble flow across 1 AU is about 1e-11 of Earth's speed.
        let h = p.hubble.unwrap();
        assert!(h[2] > 1e-12 && h[2] < 1e-10);
    }

    #[test]
    fn galactic_helix_moves_with_the_sun() {
        let p = planets(2026.0, 0.0, 1.0, 50, true).unwrap();
        assert!((fact(&p, "sun_speed_kms") - 245.6).abs() < 1.0);
        let s = &p.tracks[0];
        assert!((s.r[49] - 51.8).abs() < 0.5, "{}", s.r[49]);
        let e = p.tracks.iter().find(|t| t.id == "earth").unwrap();
        assert!(e.r.iter().all(|r| (r - 1.0).abs() < 0.02));
    }

    #[test]
    fn sun_circles_the_galaxy() {
        let p = sun(0.0, 250.0, 200, false).unwrap();
        let pa = fact(&p, "period_azimuthal_myr");
        assert!((200.0..260.0).contains(&pa), "azimuthal {pa}");
        let pz = fact(&p, "period_vertical_myr");
        assert!((40.0..120.0).contains(&pz), "vertical {pz}");
        let pr = fact(&p, "period_radial_myr");
        assert!(pr < pa && pr > 0.5 * pa, "radial {pr}");
        assert!((fact(&p, "v_circ_kms") - V_CIRC).abs() < 1e-6);
        assert!(fact(&p, "energy_error") < 1e-6);
        assert!(fact(&p, "z_max_pc") > 40.0 && fact(&p, "z_max_pc") < 200.0);
        // Backward and forward both start at the Sun.
        let q = sun(-100.0, 100.0, 201, false).unwrap();
        assert!((q.tracks[0].x[100] - R0_KPC).abs() < 1e-9);
    }

    #[test]
    fn the_galaxy_carries_the_sun_towards_andromeda() {
        let p = sun(0.0, 250.0, 251, true).unwrap();
        let c = &p.tracks[0];
        assert_eq!(c.id, "centre");
        assert!(c.r[0].abs() < 1e-9);
        // about 68 km/s for 250 Myr: some 17 kpc
        assert!((14.0..21.0).contains(&c.r[250]), "{}", c.r[250]);
        let v = fact_t(c, "towards_andromeda_kms");
        assert!((60.0..75.0).contains(&v), "{v}");
        // the Sun's distance from the moving centre is unchanged by the drift
        let still = sun(0.0, 250.0, 251, false).unwrap();
        for j in [0, 100, 250] {
            assert!((p.tracks[1].r[j] - still.tracks[0].r[j]).abs() < 1e-9);
        }
        // and it heads for Andromeda: galactic l = 121°, so +y in galactic is −y here
        assert!(c.y[250] < 0.0);
    }

    #[test]
    fn andromeda_falls_in() {
        let p = local_group(0.0, 10.0, 100).unwrap();
        let tp = fact(&p, "first_pericentre_gyr");
        assert!((2.0..7.0).contains(&tp), "pericentre at {tp} Gyr");
        let peri = fact(&p, "pericentre_kpc");
        let r = &p.tracks[0].r;
        let rmin = r.iter().copied().fold(1e9, f64::min);
        assert!((rmin - peri).abs() < 0.05 * peri + 2.0, "{rmin} vs {peri}");
        assert!(fact(&p, "energy_error") < 1e-5);
    }

    #[test]
    fn universe_expands_and_accelerates() {
        let p = universe(Model::PLANCK18, 0.1, 30.0, 300, &[1.0]).unwrap();
        let age = fact(&p, "age_now_gyr");
        assert!((age - 13.79).abs() < 0.05);
        let a = &p.series.iter().find(|s| s.0 == "a").unwrap().1;
        // a = 1 today.
        let k = p.t.partition_point(|&t| t < age);
        assert!((a[k] - 1.0).abs() < 0.02, "{}", a[k]);
        assert!(a.windows(2).all(|w| w[1] > w[0]));
        let ta = fact(&p, "t_accelerate_gyr");
        assert!((7.0..8.5).contains(&ta), "acceleration began at {ta} Gyr");
        // The z = 1 galaxy is about 11 Gly away (comoving) today.
        let g = &p.tracks[0];
        assert!((fact_t(g, "comoving_gly") - 11.1).abs() < 0.3);
    }

    fn fact_t(t: &Track, k: &str) -> f64 {
        t.facts.iter().find(|f| f.0 == k).and_then(|f| f.1).unwrap()
    }
}

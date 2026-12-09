//! One zoom out, from a point on the ground to the expanding universe, in seven nested stages.
//! Each stage is a `motion::Path` in its own frame and units, with the track the camera rides
//! (`centre`), the track that is the previous stage shrunk to a point (`focus`), and the answer
//! to "where, and for how long": spans (who is nearest, which side of a plane) and marks (closest
//! approaches, plane crossings, new and full moons).

use crate::consts::{AU, DAY, EARTH_F, GM_SUN, LY, MPC, OMEGA_EARTH, PC, R_EARTH_EQ, YEAR};
use crate::cosmo::Model;
use crate::error::{Error, Res};
use crate::motion::{
    self, EQ_TO_GAL, OBLIQUITY_DEG, PLANETS, Path, SOLAR_UVW, Track, kepler_point, norm, planet_at,
    track,
};
use crate::num::linspace;
use std::f64::consts::TAU;

/// One stretch of time on a row of the timeline: `id` says who or what holds it.
#[derive(Clone, Debug)]
pub struct Span {
    pub row: &'static str,
    pub id: String,
    pub from: f64,
    pub to: f64,
}

/// One moment on a row of the timeline.
#[derive(Clone, Debug)]
pub struct Mark {
    pub row: &'static str,
    pub id: String,
    pub t: f64,
}

#[derive(Clone, Debug)]
pub struct Stage {
    pub id: &'static str,
    pub path: Path,
    /// The track the camera rides with; `None` is the frame's origin.
    pub centre: Option<&'static str>,
    /// The track that stands for the stage before; `None` is the origin.
    pub focus: Option<&'static str>,
    /// Metres per length unit and years per time unit.
    pub unit_m: f64,
    pub unit_yr: f64,
    /// Today, in the stage's time.
    pub now: f64,
    pub spans: Vec<Span>,
    pub marks: Vec<Mark>,
    /// The major moons, for the stage that shows the planets.
    pub moons: Vec<Moon>,
}

/// A moon on a circular orbit round its planet. Its place at stage time `t` is the planet's plus
/// `a · (cos θ · e1 + sin θ · e2)`, with `θ = phase + rate · (t − now)`; `e2` already points the
/// way the moon goes, so a retrograde moon needs nothing more. Orbit sizes and periods are measured
/// mean values; the starting phases are spread out, not ephemeris positions.
#[derive(Clone, Debug)]
pub struct Moon {
    pub id: &'static str,
    pub name: &'static str,
    pub parent: &'static str,
    /// Orbit radius and the moon's own radius, in the stage's length unit.
    pub a: f64,
    pub radius: f64,
    /// The planet's radius, in the stage's length unit.
    pub parent_radius: f64,
    pub period_d: f64,
    /// Radians per stage time unit.
    pub rate: f64,
    pub phase: f64,
    pub e1: [f64; 3],
    pub e2: [f64; 3],
    /// The planet's spin pole, a unit vector in the stage's axes: it turns anticlockwise about it.
    pub pole: [f64; 3],
}

/// km/s in parsecs per thousand years.
const KMS_PC_KYR: f64 = 1e3 * 1e3 * YEAR / PC;
/// km/s in megaparsecs per billion years.
const KMS_MPC_GYR: f64 = 1e3 * 1e9 * YEAR / MPC;

fn sub(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn dot(a: [f64; 3], b: [f64; 3]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn at(t: &Track, i: usize) -> [f64; 3] {
    [t.x[i], t.y[i], t.z[i]]
}
fn mat(m: [[f64; 3]; 3], q: [f64; 3]) -> [f64; 3] {
    [dot(m[0], q), dot(m[1], q), dot(m[2], q)]
}
/// Unit vector toward galactic longitude `l` and latitude `b`, degrees.
fn sky(l: f64, b: f64) -> [f64; 3] {
    let (l, b) = (l.to_radians(), b.to_radians());
    [b.cos() * l.cos(), b.cos() * l.sin(), b.sin()]
}

/// Runs of equal labels, split halfway between samples.
fn spans(row: &'static str, ts: &[f64], label: impl Fn(usize) -> Option<String>) -> Vec<Span> {
    let mut out: Vec<Span> = vec![];
    for i in 0..ts.len() {
        let Some(id) = label(i) else { continue };
        let lo = if i == 0 {
            ts[0]
        } else {
            0.5 * (ts[i - 1] + ts[i])
        };
        let hi = if i + 1 == ts.len() {
            ts[i]
        } else {
            0.5 * (ts[i] + ts[i + 1])
        };
        match out.last_mut() {
            Some(s) if s.id == id && (s.to - lo).abs() < 1e-12 * (1.0 + lo.abs()) => s.to = hi,
            _ => out.push(Span {
                row,
                id,
                from: lo,
                to: hi,
            }),
        }
    }
    out
}

/// Where `xs` changes sign, interpolated.
fn crossings(row: &'static str, id: &str, ts: &[f64], xs: &[f64]) -> Vec<Mark> {
    (1..xs.len())
        .filter(|&i| (xs[i - 1] < 0.0) != (xs[i] < 0.0))
        .map(|i| {
            let u = xs[i - 1] / (xs[i - 1] - xs[i]);
            Mark {
                row,
                id: id.into(),
                t: ts[i - 1] + u * (ts[i] - ts[i - 1]),
            }
        })
        .collect()
}

/// Interior local minima (`low`) and maxima (`high`) of `xs`, refined by a parabola through
/// the three samples around each.
fn extrema(row: &'static str, low: &str, high: &str, ts: &[f64], xs: &[f64]) -> Vec<Mark> {
    let mut out = vec![];
    for i in 1..xs.len().saturating_sub(1) {
        let (a, b, c) = (xs[i - 1], xs[i], xs[i + 1]);
        let id = if b < a && b <= c {
            low
        } else if b > a && b >= c {
            high
        } else {
            continue;
        };
        let den = a - 2.0 * b + c;
        let off = if den != 0.0 {
            (0.5 * (a - c) / den).clamp(-1.0, 1.0)
        } else {
            0.0
        };
        let h = 0.5 * (ts[i + 1] - ts[i - 1]);
        out.push(Mark {
            row,
            id: id.into(),
            t: ts[i] + off * h,
        });
    }
    out
}

fn fact(p: &Path, k: &str) -> Option<f64> {
    p.facts.iter().find(|f| f.0 == k).and_then(|f| f.1)
}

// ── 1. You, the Earth and the Moon ───────────────────────────────────────────────────────────

/// Mean lunar elements at J2000 and their daily rates (Meeus, Astronomical Algorithms, ch. 47),
/// degrees: mean longitude, longitude of perigee, longitude of the ascending node.
const MOON_L: [f64; 2] = [218.316_447_7, 13.176_396_48];
const MOON_PERIGEE: [f64; 2] = [83.353_246_5, 0.111_403_52];
const MOON_NODE: [f64; 2] = [125.044_547_9, -0.052_953_77];
const MOON_A_KM: f64 = 384_748.0;
const MOON_E: f64 = 0.054_9;
const MOON_I_DEG: f64 = 5.145;
/// Earth to Moon mass ratio (DE430).
const EARTH_MOON: f64 = 81.300_569;

/// A point at latitude `lat_deg` on Greenwich's meridian, the Earth and the Moon, heliocentric
/// ecliptic J2000 in km, over `days` days from `now_yr`.
pub fn earth_moon(now_yr: f64, lat_deg: f64, days: f64, n: usize) -> Res<Stage> {
    if !(-90.0..=90.0).contains(&lat_deg) {
        return Err(Error::invalid("`lat_deg` must be in −90…90"));
    }
    if !(1.0..=400.0).contains(&days) {
        return Err(Error::invalid("`days` must be in 1…400"));
    }
    let d0 = (now_yr - 2000.0) * 365.25;
    let ts: Vec<f64> = linspace(0.0, days, n).collect();
    let (_, _, el, rate) = PLANETS[2];
    let km = AU / 1e3;
    let (se, ce) = OBLIQUITY_DEG.to_radians().sin_cos();
    let phi = lat_deg.to_radians();
    // Geocentric radius on the WGS84 ellipsoid, to first order in the flattening.
    let r_you = R_EARTH_EQ * (1.0 - EARTH_F * phi.sin().powi(2)) / 1e3;
    let mu = 1.0 / (1.0 + EARTH_MOON);
    let mut sun = track("sun", "Sun", n);
    let mut earth = track("earth", "Earth", n);
    let mut moon = track("moon", "Moon", n);
    let mut you = track("you", "You", n);
    for &t in &ts {
        let d = d0 + t;
        let b = planet_at(&el, &rate, d / 365.25);
        let b = [b[0] * km, b[1] * km, b[2] * km];
        let deg = |e: [f64; 2]| (e[0] + e[1] * d).to_radians();
        let (l, wb, om) = (deg(MOON_L), deg(MOON_PERIGEE), deg(MOON_NODE));
        let rel = kepler_point(
            MOON_A_KM,
            MOON_E,
            MOON_I_DEG.to_radians(),
            om,
            wb - om,
            l - wb,
        );
        let e = [b[0] - mu * rel[0], b[1] - mu * rel[1], b[2] - mu * rel[2]];
        let m = [e[0] + rel[0], e[1] + rel[1], e[2] + rel[2]];
        // Earth rotation angle (IAU 2000), UT1 taken as TT.
        let th = TAU * (0.779_057_273_264 + 1.002_737_811_911_354_5 * d);
        let q = [
            r_you * phi.cos() * th.cos(),
            r_you * phi.cos() * th.sin(),
            r_you * phi.sin(),
        ];
        // equatorial to ecliptic
        let q = [q[0], q[1] * ce + q[2] * se, -q[1] * se + q[2] * ce];
        sun.push([0.0; 3]);
        earth.push(e);
        moon.push(m);
        you.push([e[0] + q[0], e[1] + q[1], e[2] + q[2]]);
    }
    // Distances that matter are from the Earth's centre.
    moon.r = (0..n)
        .map(|i| norm(sub(at(&moon, i), at(&earth, i))))
        .collect();
    you.r = vec![r_you; n];
    // Elongation of the Moon from the Sun, seen from the Earth.
    let elong: Vec<f64> = (0..n)
        .map(|i| {
            let e = at(&earth, i);
            let to_moon = sub(at(&moon, i), e);
            let to_sun = [-e[0], -e[1], -e[2]];
            (dot(to_moon, to_sun) / (norm(to_moon) * norm(to_sun)))
                .clamp(-1.0, 1.0)
                .acos()
        })
        .collect();
    let mut marks = extrema("moon", "new_moon", "full_moon", &ts, &elong);
    marks.extend(extrema("moon", "perigee", "apogee", &ts, &moon.r));
    let mut sp = spans("you", &ts, |i| {
        let e = at(&earth, i);
        let up = sub(at(&you, i), e);
        Some(
            if dot(up, [-e[0], -e[1], -e[2]]) > 0.0 {
                "day"
            } else {
                "night"
            }
            .into(),
        )
    });
    sp.extend(spans("moon", &ts, |i| {
        Some(
            if elong[i] < TAU / 4.0 {
                "sunward"
            } else {
                "nightward"
            }
            .into(),
        )
    }));
    let spin = OMEGA_EARTH * r_you * 1e3 * phi.cos() / 1e3;
    let e0 = at(&earth, 0);
    let r_au = norm(e0) / km;
    let v_orbit = (GM_SUN * (2.0 / (r_au * AU) - 1.0 / (el[0] * AU))).sqrt() / 1e3;
    let p_moon = 360.0 / MOON_L[1];
    you.facts = vec![("speed_kms", Some(spin)), ("radius_km", Some(r_you))];
    moon.facts = vec![
        ("period_d", Some(p_moon)),
        ("speed_kms", Some(TAU * MOON_A_KM / (p_moon * DAY))),
        ("a_km", Some(MOON_A_KM)),
    ];
    earth.facts = vec![("speed_kms", Some(v_orbit)), ("sun_au", Some(r_au))];
    Ok(Stage {
        moons: Vec::new(),
        id: "earth",
        path: Path {
            t: ts,
            t_unit: "d",
            len_unit: "km",
            frame: "Heliocentric ecliptic J2000; the camera rides with the Earth",
            tracks: vec![sun, earth, moon, you],
            facts: vec![
                ("lat_deg", Some(lat_deg)),
                ("spin_kms", Some(spin)),
                ("equator_kms", Some(OMEGA_EARTH * R_EARTH_EQ / 1e3)),
                ("sidereal_day_h", Some(TAU / OMEGA_EARTH / 3600.0)),
                ("moon_period_d", Some(p_moon)),
                ("earth_orbit_kms", Some(v_orbit)),
                ("now_yr", Some(now_yr)),
            ],
            series: vec![(
                "elongation_deg",
                elong.iter().map(|x| x.to_degrees()).collect(),
            )],
            hubble: None,
            model: "Earth–Moon barycentre on its JPL mean Kepler orbit; the Moon on a Kepler ellipse with Meeus mean elements (precessing node and perigee, no solar perturbations); a point on the WGS84 ellipsoid turned by the IAU Earth rotation angle",
            kind: "leading",
        },
        centre: Some("earth"),
        focus: Some("you"),
        unit_m: 1e3,
        unit_yr: DAY / YEAR,
        now: 0.0,
        spans: sp,
        marks,
    })
}

// ── 2. The planets ───────────────────────────────────────────────────────────────────────────

/// Pluto from the same JPL table as the planets (Standish, valid 1800–2050): a (AU), e, I, L, ϖ, Ω
/// (degrees) at J2000, and their rates per Julian century.
const PLUTO: ([f64; 6], [f64; 6]) = (
    [
        39.482_116_75,
        0.248_827_30,
        17.140_012_06,
        238.929_038_33,
        224.068_916_29,
        110.303_936_84,
    ],
    [
        -0.000_315_96,
        0.000_051_70,
        0.000_048_18,
        145.207_805_15,
        -0.040_629_42,
        -0.011_834_82,
    ],
);

pub fn planets(now_yr: f64, years: f64, n: usize) -> Res<Stage> {
    let mut p = motion::planets(now_yr, 0.0, years, n, true)?;
    // Pluto rides with the planets, on its own Kepler orbit carried along with the Sun
    let pluto = {
        let sun = p
            .tracks
            .iter()
            .find(|t| t.id == "sun")
            .expect("galactic run has the Sun");
        let (el, rate) = (&PLUTO.0, &PLUTO.1);
        let t0 = now_yr - 2000.0;
        let mut tr = track("pluto", "Pluto", p.t.len());
        for (i, &t) in p.t.iter().enumerate() {
            let g = motion::ecl_to_gal(planet_at(el, rate, t0 + t));
            tr.push([g[0] + sun.x[i], g[1] + sun.y[i], g[2] + sun.z[i]]);
        }
        tr.r =
            p.t.iter()
                .map(|&t| norm(planet_at(el, rate, t0 + t)))
                .collect();
        let (a, e) = (el[0], el[1]);
        tr.facts = vec![
            ("a_au", Some(a)),
            ("e", Some(e)),
            ("i_deg", Some(el[2])),
            ("period_yr", Some(36000.0 / rate[3])),
            ("perihelion_au", Some(a * (1.0 - e))),
            ("aphelion_au", Some(a * (1.0 + e))),
        ];
        tr
    };
    p.tracks.push(pluto);
    let sun = p
        .tracks
        .iter()
        .find(|t| t.id == "sun")
        .expect("galactic run has the Sun");
    let earth = p
        .tracks
        .iter()
        .find(|t| t.id == "earth")
        .expect("Earth is a planet");
    let marks = extrema("earth", "perihelion", "aphelion", &p.t, &earth.r);
    let dz: Vec<f64> = (0..p.t.len()).map(|i| earth.z[i] - sun.z[i]).collect();
    let sp = spans("earth", &p.t, |i| {
        Some(if dz[i] > 0.0 { "north" } else { "south" }.into())
    });
    Ok(Stage {
        moons: Vec::new(),
        id: "planets",
        path: p,
        centre: Some("sun"),
        focus: Some("earth"),
        unit_m: AU,
        unit_yr: 1.0,
        now: 0.0,
        spans: sp,
        marks,
    })
    .map(|mut st| {
        st.moons = moons();
        st
    })
}

/// Planet: id, mean radius (km), spin pole as ICRS right ascension and declination (deg; IAU
/// WGCCRE 2015). This is the pole the planet turns anticlockwise about, the way its regular moons
/// go round. For Uranus that is the opposite of the IAU north pole (RA 257.311, Dec -15.175),
/// about which it turns retrograde. The Earth's Moon keeps close to the ecliptic, so its plane is
/// the ecliptic's.
const HOSTS: [(&str, f64, f64, f64); 6] = [
    ("earth", 6_371.0, f64::NAN, f64::NAN),
    ("mars", 3_389.5, 317.681, 52.887),
    ("jupiter", 69_911.0, 268.057, 64.495),
    ("saturn", 58_232.0, 40.589, 83.537),
    ("uranus", 25_362.0, 77.311, 15.175),
    ("neptune", 24_622.0, 299.36, 43.46),
];

/// Moon: id, name, planet, mean orbit radius (km), sidereal period (d, negative when retrograde),
/// mean radius (km), tilt of the orbit from the planet's equator (deg). JPL Solar System Dynamics
/// mean elements and physical parameters.
const MOONS: [(&str, &str, &str, f64, f64, f64, f64); 20] = [
    ("moon", "Moon", "earth", 384_400.0, 27.321_661, 1_737.4, 0.0),
    ("phobos", "Phobos", "mars", 9_376.0, 0.318_91, 11.1, 0.0),
    ("deimos", "Deimos", "mars", 23_463.2, 1.262_44, 6.2, 0.0),
    ("io", "Io", "jupiter", 421_800.0, 1.769_138, 1_821.6, 0.0),
    (
        "europa", "Europa", "jupiter", 671_100.0, 3.551_181, 1_560.8, 0.5,
    ),
    (
        "ganymede",
        "Ganymede",
        "jupiter",
        1_070_400.0,
        7.154_553,
        2_634.1,
        0.2,
    ),
    (
        "callisto",
        "Callisto",
        "jupiter",
        1_882_700.0,
        16.689_018,
        2_410.3,
        0.3,
    ),
    ("mimas", "Mimas", "saturn", 185_539.0, 0.942_422, 198.2, 1.6),
    (
        "enceladus",
        "Enceladus",
        "saturn",
        238_042.0,
        1.370_218,
        252.1,
        0.0,
    ),
    (
        "tethys", "Tethys", "saturn", 294_672.0, 1.887_802, 531.1, 1.1,
    ),
    ("dione", "Dione", "saturn", 377_415.0, 2.736_915, 561.4, 0.0),
    ("rhea", "Rhea", "saturn", 527_068.0, 4.518_212, 763.8, 0.3),
    (
        "titan",
        "Titan",
        "saturn",
        1_221_865.0,
        15.945_421,
        2_574.7,
        0.3,
    ),
    (
        "iapetus",
        "Iapetus",
        "saturn",
        3_560_854.0,
        79.321_5,
        734.5,
        15.5,
    ),
    (
        "miranda", "Miranda", "uranus", 129_900.0, 1.413_479, 235.8, 4.3,
    ),
    ("ariel", "Ariel", "uranus", 190_900.0, 2.520_379, 578.9, 0.0),
    (
        "umbriel", "Umbriel", "uranus", 266_000.0, 4.144_177, 584.7, 0.1,
    ),
    (
        "titania", "Titania", "uranus", 436_300.0, 8.705_872, 788.4, 0.1,
    ),
    (
        "oberon", "Oberon", "uranus", 583_500.0, 13.463_239, 761.4, 0.1,
    ),
    (
        "triton", "Triton", "neptune", 354_759.0, -5.876_854, 1_353.4, 23.1,
    ),
];

fn cross(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
fn unit(a: [f64; 3]) -> [f64; 3] {
    let n = norm(a);
    [a[0] / n, a[1] / n, a[2] / n]
}

/// The major moons in the planets stage's galactic axes, lengths in AU and time in years.
pub fn moons() -> Vec<Moon> {
    let km = 1e3 / AU;
    MOONS
        .iter()
        .enumerate()
        .map(|(i, &(id, name, parent, a_km, period_d, r_km, tilt))| {
            let &(_, pr, ra, dec) = HOSTS
                .iter()
                .find(|h| h.0 == parent)
                .expect("every moon has a host");
            // the published rotation is rounded, so renormalise
            let pole = unit(if ra.is_nan() {
                motion::ecl_to_gal([0.0, 0.0, 1.0])
            } else {
                let (ra, dec) = (ra.to_radians(), dec.to_radians());
                mat(
                    EQ_TO_GAL,
                    [dec.cos() * ra.cos(), dec.cos() * ra.sin(), dec.sin()],
                )
            });
            // the equator's ascending node on the galactic plane, then the orbit tipped about it
            let node = unit(cross([0.0, 0.0, 1.0], pole));
            let (s, c) = tilt.to_radians().sin_cos();
            let q = cross(pole, node);
            let n = [
                pole[0] * c - q[0] * s,
                pole[1] * c - q[1] * s,
                pole[2] * c - q[2] * s,
            ];
            let e1 = node;
            let dir = if period_d < 0.0 { -1.0 } else { 1.0 };
            let e2 = cross(n, e1).map(|x| x * dir);
            Moon {
                id,
                name,
                parent,
                a: a_km * km,
                radius: r_km * km,
                parent_radius: pr * km,
                period_d: period_d.abs(),
                rate: TAU * YEAR / (period_d.abs() * DAY),
                // spread round the orbit by the golden angle: not an ephemeris phase
                phase: (i as f64 * 2.399_963) % TAU,
                e1,
                e2,
                pole,
            }
        })
        .collect()
}

// ── 3. The neighbouring stars ────────────────────────────────────────────────────────────────

/// Id, name, ICRS right ascension and declination (deg), parallax (mas), proper motion in
/// RA·cos δ and in Dec (mas/yr), radial velocity (km/s). Gaia DR3 where it has the star,
/// Hipparcos (van Leeuwen 2007) for the brightest; α Cen is the A–B barycentre (Kervella 2016);
/// Gliese 710 as in Bailer-Jones et al. 2018.
const STARS: [(&str, &str, [f64; 6]); 13] = [
    (
        "proxima",
        "Proxima Centauri",
        [217.428_95, -62.679_49, 768.07, -3781.74, 769.47, -22.40],
    ),
    (
        "alpha_cen",
        "Alpha Centauri",
        [219.902_06, -60.833_99, 747.17, -3619.9, 693.8, -22.3],
    ),
    (
        "barnard",
        "Barnard's Star",
        [269.452_08, 4.693_39, 546.98, -801.55, 10362.39, -110.51],
    ),
    (
        "wolf_359",
        "Wolf 359",
        [164.120_27, 7.014_72, 415.18, -3866.34, -2699.21, 19.57],
    ),
    (
        "lalande_21185",
        "Lalande 21185",
        [165.834_14, 35.969_88, 392.75, -580.06, -4769.95, -84.69],
    ),
    (
        "sirius",
        "Sirius",
        [101.287_16, -16.716_12, 379.21, -546.01, -1223.07, -5.50],
    ),
    (
        "eps_eridani",
        "Epsilon Eridani",
        [53.232_69, -9.458_26, 310.58, -974.76, 20.88, 16.38],
    ),
    (
        "ross_248",
        "Ross 248",
        [355.479_79, 44.177_45, 316.48, 115.10, -1592.98, -77.7],
    ),
    (
        "procyon",
        "Procyon",
        [114.825_49, 5.224_99, 284.56, -714.59, -1036.80, -3.2],
    ),
    (
        "tau_ceti",
        "Tau Ceti",
        [26.017_01, -15.937_48, 273.81, -1729.73, 855.66, -16.68],
    ),
    (
        "gliese_445",
        "Gliese 445",
        [176.922_40, 78.691_17, 190.33, 743.61, 481.40, -111.65],
    ),
    (
        "altair",
        "Altair",
        [297.695_83, 8.868_32, 194.95, 536.23, 385.29, -26.1],
    ),
    (
        "gliese_710",
        "Gliese 710",
        [274.961_7, -1.938_7, 52.52, -0.414, -0.108, -14.53],
    ),
];

/// Heliocentric galactic position (pc) and velocity (km/s) of a catalogue star.
fn star_state(s: &[f64; 6]) -> ([f64; 3], [f64; 3]) {
    let (ra, de) = (s[0].to_radians(), s[1].to_radians());
    let (sa, ca) = ra.sin_cos();
    let (sd, cd) = de.sin_cos();
    let d = 1e3 / s[2];
    let r = [cd * ca, cd * sa, sd];
    let ea = [-sa, ca, 0.0];
    let ed = [-sd * ca, -sd * sa, cd];
    let k = 4.740_470_446 / s[2];
    let v: [f64; 3] = std::array::from_fn(|j| s[5] * r[j] + k * (s[3] * ea[j] + s[4] * ed[j]));
    (
        mat(EQ_TO_GAL, [d * r[0], d * r[1], d * r[2]]),
        mat(EQ_TO_GAL, v),
    )
}

/// The Sun and its neighbours on straight lines, in the local standard of rest (pc), from
/// `from` to `to` thousand years from now.
pub fn neighbours(from: f64, to: f64, n: usize) -> Res<Stage> {
    if !(from < to) || from < -5000.0 || to > 5000.0 {
        return Err(Error::invalid("Need −5000 ≤ from < to ≤ 5000 kyr"));
    }
    let ts: Vec<f64> = linspace(from, to, n).collect();
    let vs = SOLAR_UVW;
    let mut sun = track("sun", "Sun", n);
    for &t in &ts {
        sun.push([
            vs[0] * KMS_PC_KYR * t,
            vs[1] * KMS_PC_KYR * t,
            vs[2] * KMS_PC_KYR * t,
        ]);
    }
    sun.r = vec![0.0; n];
    let mut tracks = vec![sun];
    let mut marks = vec![];
    for (id, name, s) in STARS.iter() {
        let (p0, v) = star_state(s);
        let mut tr = track(id, *name, n);
        for &t in &ts {
            let k = KMS_PC_KYR * t;
            // heliocentric motion plus the Sun's own, so the frame is the LSR
            tr.push([
                p0[0] + (v[0] + vs[0]) * k,
                p0[1] + (v[1] + vs[1]) * k,
                p0[2] + (v[2] + vs[2]) * k,
            ]);
        }
        let rel: Vec<f64> = (0..n)
            .map(|i| norm(sub(at(&tr, i), at(&tracks[0], i))))
            .collect();
        tr.r = rel;
        // Closest approach on the straight line: t* = −r·v / v².
        let t_min = -dot(p0, v) / dot(v, v) / KMS_PC_KYR;
        let k = KMS_PC_KYR * t_min;
        let d_min = norm([p0[0] + v[0] * k, p0[1] + v[1] * k, p0[2] + v[2] * k]);
        tr.facts = vec![
            ("distance_now_pc", Some(norm(p0))),
            ("speed_kms", Some(norm(v))),
            ("radial_kms", Some(s[5])),
            ("closest_kyr", Some(t_min)),
            ("closest_pc", Some(d_min)),
        ];
        if (from..=to).contains(&t_min) {
            marks.push(Mark {
                row: "closest",
                id: (*id).into(),
                t: t_min,
            });
        }
        tracks.push(tr);
    }
    let sp = spans("nearest", &ts, |i| {
        tracks[1..]
            .iter()
            .min_by(|a, b| a.r[i].total_cmp(&b.r[i]))
            .map(|t| t.id.to_string())
    });
    let apex = [vs[0] / norm(vs), vs[1] / norm(vs), vs[2] / norm(vs)];
    Ok(Stage {
        moons: Vec::new(),
        id: "neighbours",
        path: Path {
            t: ts,
            t_unit: "kyr",
            len_unit: "pc",
            frame: "Local standard of rest, galactic axes (x to the galactic centre, y along rotation, z to the north pole); the Sun at the origin today",
            tracks,
            facts: vec![
                ("sun_lsr_kms", Some(norm(vs))),
                (
                    "apex_l_deg",
                    Some(apex[1].atan2(apex[0]).to_degrees().rem_euclid(360.0)),
                ),
                ("apex_b_deg", Some(apex[2].asin().to_degrees())),
                ("stars", Some(STARS.len() as f64)),
            ],
            series: vec![],
            hubble: None,
            model: "Straight-line motion from catalogue positions, parallaxes, proper motions and radial velocities; solar motion from Schönrich 2010. Galactic tides and the stars' mutual pulls are left out, fine for a few million years",
            kind: "leading",
        },
        centre: Some("sun"),
        focus: Some("sun"),
        unit_m: PC,
        unit_yr: 1e3,
        now: 0.0,
        spans: sp,
        marks,
    })
}

// ── 4. The Sun round the galaxy ──────────────────────────────────────────────────────────────

pub fn galaxy(myr: f64, n: usize) -> Res<Stage> {
    let p = motion::sun(0.0, myr, n, false)?;
    let s = p
        .tracks
        .iter()
        .find(|t| t.id == "sun")
        .expect("the Sun's orbit");
    let mut marks = crossings("sun", "midplane", &p.t, &s.z);
    if let Some((_, r)) = p.series.iter().find(|s| s.0 == "r_cyl") {
        marks.extend(extrema("orbit", "pericentre", "apocentre", &p.t, r));
    }
    let sp = spans("sun", &p.t, |i| {
        Some(if s.z[i] > 0.0 { "north" } else { "south" }.into())
    });
    Ok(Stage {
        moons: Vec::new(),
        id: "galaxy",
        path: p,
        centre: None,
        focus: Some("sun"),
        unit_m: 1e3 * PC,
        unit_yr: 1e6,
        now: 0.0,
        spans: sp,
        marks,
    })
}

// ── 5. The Milky Way and Andromeda ───────────────────────────────────────────────────────────

pub fn local_group(gyr: f64, n: usize) -> Res<Stage> {
    let p = motion::local_group(0.0, gyr, n)?;
    let r = &p.tracks[0].r;
    let marks = extrema("pair", "pericentre", "apocentre", &p.t, r);
    let k = r.len() - 1;
    let sp = spans("pair", &p.t, |i| {
        let dr = r[(i + 1).min(k)] - r[i.saturating_sub(1)];
        Some(if dr < 0.0 { "closing" } else { "separating" }.into())
    });
    Ok(Stage {
        moons: Vec::new(),
        id: "local_group",
        path: p,
        centre: None,
        focus: Some("milky_way"),
        unit_m: 1e3 * PC,
        unit_yr: 1e9,
        now: 0.0,
        spans: sp,
        marks,
    })
}

// ── 6. The flow towards the Great Attractor ──────────────────────────────────────────────────

/// Id, name, galactic l, b (deg), distance today (Mpc). Distances from the Cosmicflows-3 and
/// Extragalactic Distance Database group averages, rounded.
const CLUSTERS: [(&str, &str, [f64; 3]); 8] = [
    ("virgo", "Virgo Cluster", [283.8, 74.5, 16.5]),
    ("fornax", "Fornax Cluster", [236.7, -53.6, 19.0]),
    ("centaurus", "Centaurus Cluster", [302.4, 21.6, 52.0]),
    ("hydra", "Hydra Cluster", [269.6, 26.5, 54.0]),
    (
        "norma",
        "Norma Cluster (Great Attractor)",
        [325.3, -7.3, 68.0],
    ),
    ("perseus", "Perseus Cluster", [150.6, -13.3, 73.0]),
    ("coma", "Coma Cluster", [58.1, 88.0, 99.0]),
    ("shapley", "Shapley Supercluster", [306.4, 29.7, 200.0]),
];
/// The Local Group's motion through the cosmic microwave background (Kogut et al. 1993;
/// Tully et al. 2008): km/s towards galactic l, b.
const LG_CMB: [f64; 3] = [627.0, 276.0, 30.0];

/// The Local Group's drift through the Hubble flow over `gyr` billion years, proper Mpc.
pub fn flow(m: Model, gyr: f64, n: usize) -> Res<Stage> {
    if !(0.1..=40.0).contains(&gyr) {
        return Err(Error::invalid("`gyr` must be in 0.1…40"));
    }
    let probe = motion::universe(m, 1.0, 2.0, 2, &[])?;
    let age = fact(&probe, "age_now_gyr").ok_or_else(|| Error::domain("No age for this model"))?;
    let u = motion::universe(m, age, age + gyr, n, &[])?;
    let a: Vec<f64> = u
        .series
        .iter()
        .find(|s| s.0 == "a")
        .map(|s| s.1.clone())
        .unwrap();
    // normalise so a = 1 today exactly
    let a: Vec<f64> = a.iter().map(|x| x / a[0]).collect();
    let ts: Vec<f64> = u.t.iter().map(|t| t - age).collect();
    let dir = sky(LG_CMB[1], LG_CMB[2]);
    let v = LG_CMB[0] * KMS_MPC_GYR;
    // Comoving drift: dχ/dt = v / a, with the peculiar speed held at today's value.
    let mut chi = vec![0.0; n];
    for i in 1..n {
        let h = ts[i] - ts[i - 1];
        chi[i] = chi[i - 1] + 0.5 * h * (v / a[i - 1] + v / a[i]);
    }
    let mut lg = track("local_group", "Local Group", n);
    for i in 0..n {
        let d = a[i] * chi[i];
        lg.push([dir[0] * d, dir[1] * d, dir[2] * d]);
    }
    lg.facts = vec![
        ("speed_kms", Some(LG_CMB[0])),
        ("l_deg", Some(LG_CMB[1])),
        ("b_deg", Some(LG_CMB[2])),
    ];
    let lg_pos: Vec<[f64; 3]> = (0..n).map(|i| at(&lg, i)).collect();
    let mut tracks = vec![lg];
    let h0_gyr = m.h0 * KMS_MPC_GYR; // per Gyr
    let mut norma_end = None;
    for (id, name, c) in CLUSTERS.iter() {
        let p = sky(c[0], c[1]);
        let mut tr = track(id, *name, n);
        for &ai in &a {
            tr.push([ai * c[2] * p[0], ai * c[2] * p[1], ai * c[2] * p[2]]);
        }
        tr.r = (0..n).map(|i| norm(sub(at(&tr, i), lg_pos[i]))).collect();
        tr.facts = vec![
            ("distance_now_mpc", Some(c[2])),
            ("recession_kms", Some(m.h0 * c[2])),
            ("distance_end_mpc", tr.r.last().copied()),
        ];
        if *id == "norma" {
            norma_end = tr.r.last().copied();
        }
        tracks.push(tr);
    }
    let towards_norma = dot(dir, sky(CLUSTERS[4].2[0], CLUSTERS[4].2[1])) * LG_CMB[0];
    Ok(Stage {
        moons: Vec::new(),
        id: "flow",
        path: Path {
            t: ts.clone(),
            t_unit: "Gyr",
            len_unit: "Mpc",
            frame: "Proper distance, galactic axes, centred where the Local Group is today",
            tracks,
            facts: vec![
                ("lg_cmb_kms", Some(LG_CMB[0])),
                ("sun_cmb_kms", Some(369.82)),
                ("mpc_per_gyr", Some(v)),
                ("gyr_per_mpc", Some(1.0 / v)),
                ("towards_norma_kms", Some(towards_norma)),
                ("norma_recession_kms", Some(m.h0 * CLUSTERS[4].2[2])),
                ("norma_end_mpc", norma_end),
                ("end_gyr", Some(gyr)),
                ("h0", Some(m.h0)),
                ("hubble_per_gyr", Some(h0_gyr)),
                ("age_now_gyr", Some(age)),
            ],
            series: vec![("a", a)],
            hubble: None,
            model: "Clusters at rest in comoving coordinates on the FLRW expansion (Planck 2018); the Local Group keeps today's 627 km/s peculiar velocity through the CMB. Real peculiar velocities change as structure grows",
            kind: "leading",
        },
        centre: Some("local_group"),
        focus: Some("local_group"),
        unit_m: MPC,
        unit_yr: 1e9,
        now: 0.0,
        spans: vec![],
        marks: vec![],
    })
}

// ── 7. The expanding universe ────────────────────────────────────────────────────────────────

/// A comoving field of `count` galaxies within `radius_gly` (comoving, Gly) and us at the centre,
/// carried by the expansion from `from` to `to` Gyr after the Big Bang.
pub fn expansion(
    m: Model,
    from: f64,
    to: f64,
    n: usize,
    count: usize,
    radius_gly: f64,
) -> Res<Stage> {
    if !((1..=200).contains(&count) && radius_gly > 0.0 && radius_gly <= 50.0) {
        return Err(Error::invalid("Need 1–200 galaxies within 50 Gly"));
    }
    let p = motion::universe(m, from, to, n, &[])?;
    let a: Vec<f64> = p
        .series
        .iter()
        .find(|s| s.0 == "a")
        .map(|s| s.1.clone())
        .unwrap();
    let mut us = track("milky_way", "Milky Way", n);
    for _ in 0..n {
        us.push([0.0; 3]);
    }
    let mut tracks = vec![us];
    // A golden-angle spiral of directions, with distances filling the ball evenly.
    let golden = std::f64::consts::PI * (3.0 - 5f64.sqrt());
    for k in 0..count {
        let zc = 1.0 - 2.0 * (k as f64 + 0.5) / count as f64;
        let rho = (1.0 - zc * zc).sqrt();
        let ph = golden * k as f64;
        let u = ((k as f64 * 0.618_033_988_75 + 0.31).fract() * 0.94 + 0.06).cbrt();
        let chi = radius_gly * u;
        let dir = [rho * ph.cos(), rho * ph.sin(), zc];
        let mut tr = track("galaxy", format!("Galaxy {}", k + 1), n);
        for &ai in &a {
            tr.push([dir[0] * ai * chi, dir[1] * ai * chi, dir[2] * ai * chi]);
        }
        tr.facts = vec![("comoving_gly", Some(chi))];
        tracks.push(tr);
    }
    let age = fact(&p, "age_now_gyr").unwrap_or(13.8);
    let t_acc = fact(&p, "t_accelerate_gyr");
    let mut marks = vec![Mark {
        row: "expansion",
        id: "today".into(),
        t: age,
    }];
    if let Some(t) = t_acc {
        marks.push(Mark {
            row: "expansion",
            id: "accelerating".into(),
            t,
        });
    }
    let sp = spans("expansion", &p.t, |i| {
        let q = p
            .series
            .iter()
            .find(|s| s.0 == "q")
            .map(|s| s.1[i])
            .unwrap_or(0.5);
        Some(
            if q > 0.0 {
                "decelerating"
            } else {
                "accelerating"
            }
            .into(),
        )
    });
    let mut path = p;
    path.tracks = tracks;
    path.frame = "Proper distance from us, comoving galaxies on fixed directions";
    Ok(Stage {
        moons: Vec::new(),
        id: "universe",
        path,
        centre: None,
        focus: Some("milky_way"),
        unit_m: 1e9 * LY,
        unit_yr: 1e9,
        now: age,
        spans: sp,
        marks,
    })
}

/// Every stage, smallest first.
pub fn all(now_yr: f64, lat_deg: f64, m: Model) -> Res<Vec<Stage>> {
    Ok(vec![
        // long spans, so the film's wakes can keep growing for minutes before the data runs out
        earth_moon(now_yr, lat_deg, 120.0, 5600)?,
        planets(now_yr, 120.0, 12000)?,
        neighbours(-60.0, 5000.0, 3200)?,
        galaxy(5000.0, 6000)?,
        local_group(20.0, 1400)?,
        flow(m, 30.0, 1000)?,
        expansion(m, 0.4, 30.0, 360, 72, 6.0)?,
    ])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tr<'a>(s: &'a Stage, id: &str) -> &'a Track {
        s.path.tracks.iter().find(|t| t.id == id).unwrap()
    }
    fn f(t: &Track, k: &str) -> f64 {
        t.facts.iter().find(|x| x.0 == k).and_then(|x| x.1).unwrap()
    }

    #[test]
    fn the_moon_goes_round_in_a_sidereal_month_and_you_turn_once_a_day() {
        let s = earth_moon(2026.9, 45.0, 29.6, 1400).unwrap();
        let moon = tr(&s, "moon");
        assert!((f(moon, "period_d") - 27.3217).abs() < 1e-3);
        assert!(moon.r.iter().all(|r| (356_000.0..407_000.0).contains(r)));
        let spin = s
            .path
            .facts
            .iter()
            .find(|x| x.0 == "spin_kms")
            .unwrap()
            .1
            .unwrap();
        assert!((spin - 0.328).abs() < 0.003, "{spin}");
        // a synodic month: one new moon and one full moon, about 29.5 days apart from the next
        let news: Vec<f64> = s
            .marks
            .iter()
            .filter(|m| m.id == "new_moon")
            .map(|m| m.t)
            .collect();
        assert!(!news.is_empty());
        let days = s
            .spans
            .iter()
            .filter(|x| x.row == "you" && x.id == "day")
            .count();
        assert!((29..=31).contains(&days), "{days} days");
    }

    #[test]
    fn neighbours_match_published_close_approaches() {
        let s = neighbours(-60.0, 1500.0, 1600).unwrap();
        let b = tr(&s, "barnard");
        assert!(
            (f(b, "closest_kyr") - 9.8).abs() < 0.5,
            "{}",
            f(b, "closest_kyr")
        );
        assert!((f(b, "closest_pc") - 1.15).abs() < 0.05);
        let a = tr(&s, "alpha_cen");
        assert!(
            (f(a, "closest_kyr") - 28.0).abs() < 2.0,
            "{}",
            f(a, "closest_kyr")
        );
        assert!(
            (f(a, "closest_pc") - 0.97).abs() < 0.1,
            "{}",
            f(a, "closest_pc")
        );
        let g = tr(&s, "gliese_710");
        assert!(
            (f(g, "closest_kyr") - 1281.0).abs() < 20.0,
            "{}",
            f(g, "closest_kyr")
        );
        assert!(f(g, "closest_pc") < 0.07, "{}", f(g, "closest_pc"));
        // Proxima is the nearest star today
        let now = s
            .spans
            .iter()
            .find(|x| x.from <= 0.0 && x.to >= 0.0)
            .unwrap();
        assert_eq!(now.id, "proxima");
        assert!(s.spans.iter().any(|x| x.id == "gliese_710"));
    }

    #[test]
    fn the_sun_crosses_the_midplane_and_the_pair_meets() {
        let g = galaxy(500.0, 1000).unwrap();
        let n = g.marks.iter().filter(|m| m.id == "midplane").count();
        assert!((8..=14).contains(&n), "{n} crossings in 500 Myr");
        let lg = local_group(10.0, 700).unwrap();
        let p = lg.marks.iter().find(|m| m.id == "pericentre").unwrap();
        assert!((3.0..6.0).contains(&p.t), "{}", p.t);
        assert_eq!(lg.spans[0].id, "closing");
        assert!((lg.spans[0].to - p.t).abs() < 0.05);
    }

    #[test]
    fn pluto_rides_with_the_planets_on_its_own_orbit() {
        let s = planets(2026.9, 12.0, 200).unwrap();
        let pl = s
            .path
            .tracks
            .iter()
            .find(|t| t.id == "pluto")
            .expect("Pluto is in the planets stage");
        // between perihelion (29.7 AU) and aphelion (49.3 AU), and near 35 AU in the 2020s
        for &r in &pl.r {
            assert!((29.6..49.4).contains(&r), "r = {r}");
        }
        assert!((33.0..37.0).contains(&pl.r[0]), "r now = {}", pl.r[0]);
        // its period follows from the table's mean motion
        let period = pl
            .facts
            .iter()
            .find(|f| f.0 == "period_yr")
            .unwrap()
            .1
            .unwrap();
        assert!((period - 247.9).abs() < 0.5, "period = {period}");
    }

    #[test]
    fn moons_keep_their_orbits_and_go_the_right_way() {
        let s = planets(2026.9, 12.0, 200).unwrap();
        assert_eq!(s.moons.len(), 20);
        for m in &s.moons {
            // an orthonormal orbit basis, the orbit well outside the planet
            assert!((norm(m.e1) - 1.0).abs() < 1e-12 && (norm(m.e2) - 1.0).abs() < 1e-12);
            assert!(dot(m.e1, m.e2).abs() < 1e-12);
            assert!(m.a > 2.0 * m.parent_radius, "{}", m.id);
            // one sidereal period is one turn
            assert!(
                (m.rate * m.period_d / 365.25 - TAU).abs() < 1e-3,
                "{}",
                m.id
            );
        }
        let io = s.moons.iter().find(|m| m.id == "io").unwrap();
        assert!((io.a * AU / 1e3 - 421_800.0).abs() < 1.0);
        // Triton goes against Neptune's spin: its orbit normal points away from Neptune's pole
        let tr = s.moons.iter().find(|m| m.id == "triton").unwrap();
        let ga = s.moons.iter().find(|m| m.id == "titan").unwrap();
        let ntr = cross(tr.e1, tr.e2);
        let nga = cross(ga.e1, ga.e2);
        assert!(norm(ntr) > 0.99 && norm(nga) > 0.99);
        let (ra, dec) = (299.36_f64.to_radians(), 43.46_f64.to_radians());
        let pole = mat(
            EQ_TO_GAL,
            [dec.cos() * ra.cos(), dec.cos() * ra.sin(), dec.sin()],
        );
        assert!(dot(ntr, pole) < -0.8);
        assert!(dot(tr.pole, pole) > 0.999);
        // every regular moon goes round the way its planet spins; Uranus's turn retrograde about
        // the IAU north pole (RA 257.311, Dec -15.175), and so do its moons
        for m in s
            .moons
            .iter()
            .filter(|m| m.id != "triton" && m.parent != "earth")
        {
            assert!(dot(cross(m.e1, m.e2), m.pole) > 0.9, "{}", m.id);
        }
        let (ra, dec) = (257.311_f64.to_radians(), (-15.175_f64).to_radians());
        let iau_north = mat(
            EQ_TO_GAL,
            [dec.cos() * ra.cos(), dec.cos() * ra.sin(), dec.sin()],
        );
        for m in s.moons.iter().filter(|m| m.parent == "uranus") {
            assert!(dot(cross(m.e1, m.e2), iau_north) < -0.9, "{}", m.id);
        }
    }

    #[test]
    fn the_flow_never_reaches_the_great_attractor() {
        let s = flow(Model::PLANCK18, 10.0, 400).unwrap();
        let norma = tr(&s, "norma");
        assert!((norma.r[0] - 68.0).abs() < 1.0);
        assert!(norma.r.last().unwrap() > &norma.r[0]);
        let a = &s.path.series[0].1;
        assert!((a[0] - 1.0).abs() < 1e-12 && a.last().unwrap() > &1.5);
    }

    #[test]
    fn galaxies_spread_with_the_scale_factor() {
        let s = expansion(Model::PLANCK18, 0.4, 30.0, 300, 40, 6.0).unwrap();
        let g = &s.path.tracks[5];
        let (r0, r1) = (g.r[0], *g.r.last().unwrap());
        assert!(r1 > 10.0 * r0);
        assert!(s.marks.iter().any(|m| m.id == "accelerating"));
        assert!(s.spans.iter().any(|x| x.id == "accelerating"));
    }
}

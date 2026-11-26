//! Galaxies beyond the Milky Way: a few real ones fixed where they are, and an endless field of
//! procedural ones drawn from a hash of where they sit, so the same galaxy is always in the same
//! place with the same shape.
//!
//! Positions are light years in the Milky Way model's frame (the core at the origin, the disk in
//! z = 0, the Sun at +x). Each galaxy carries its own [`Model`], read in the galaxy's own frame:
//! `axes[0]` and `axes[1]` span its disk and `axes[2]` is its normal. The real galaxies are placed
//! from catalogued sky positions and distances; their disks are tilted by the catalogued
//! inclination and position angle. Their shapes are rough fits, not detailed models.
//!
//! The field is cut into cubes of `CELL_LY`. Each cube's count is a Poisson draw whose mean is
//! raised or lowered by the 20-cube supercell it sits in, so galaxies gather in groups and leave
//! voids. No procedural galaxy is drawn inside the Local Group, where the real ones are.

use crate::error::{Error, Res};
use crate::galaxy::{self, Draw, MILKY_WAY, Model, mix};
use crate::landmarks;
use crate::motion::EQ_TO_GAL;

/// Edge of one generation cube for galaxies, ly.
pub const CELL_LY: f64 = 2.0e6;
/// Cubes per supercell edge.
const SUPER: i64 = 10;
/// Mean galaxies per cube before clustering.
const MEAN: f64 = 0.35;
/// No procedural galaxy within this distance of the Milky Way.
const LOCAL_GROUP_LY: f64 = 5.0e6;
const SEED: u64 = 0x756e_6976_6572_7365;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Shape {
    Spiral,
    Elliptical,
    Irregular,
}

impl Shape {
    pub fn as_str(self) -> &'static str {
        match self {
            Shape::Spiral => "spiral",
            Shape::Elliptical => "elliptical",
            Shape::Irregular => "irregular",
        }
    }
}

#[derive(Clone, Debug)]
pub struct Galaxy {
    pub id: String,
    pub name: String,
    pub shape: Shape,
    pub pos: [f64; 3],
    /// The galaxy's own x, y and z (its disk normal) in the Milky Way frame, unit vectors.
    pub axes: [[f64; 3]; 3],
    pub model: Model,
    /// Catalogued (true) or drawn (false).
    pub real: bool,
    /// Whether a central black hole of that mass is measured. Where it is not, the model still
    /// gives the galaxy a core, and says so.
    pub core_known: bool,
    pub what: &'static str,
    pub source: &'static str,
}

/// Unit vector towards (ra, dec), equatorial.
fn sky(ra_deg: f64, dec_deg: f64) -> [f64; 3] {
    let (sa, ca) = ra_deg.to_radians().sin_cos();
    let (sd, cd) = dec_deg.to_radians().sin_cos();
    [cd * ca, cd * sa, sd]
}

/// An equatorial direction in the model's axes (x = −X_gal, y = −Y_gal, z = Z_gal).
fn to_model(q: [f64; 3]) -> [f64; 3] {
    let m = EQ_TO_GAL;
    let g = [0, 1, 2].map(|i| m[i][0] * q[0] + m[i][1] * q[1] + m[i][2] * q[2]);
    [-g[0], -g[1], g[2]]
}

fn cross(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

fn dot(a: [f64; 3], b: [f64; 3]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn unit(a: [f64; 3]) -> [f64; 3] {
    let l = dot(a, a).sqrt();
    [a[0] / l, a[1] / l, a[2] / l]
}

/// The axes of a disk seen at (ra, dec) with inclination `i` (0 face-on) and the major axis at
/// position angle `pa`, east of north: x along the major axis, z the normal.
fn tilted(ra: f64, dec: f64, i_deg: f64, pa_deg: f64) -> [[f64; 3]; 3] {
    let los = sky(ra, dec);
    let (sa, ca) = ra.to_radians().sin_cos();
    let (sd, cd) = dec.to_radians().sin_cos();
    let north = [-sd * ca, -sd * sa, cd];
    let east = [-sa, ca, 0.0];
    let (sp, cp) = pa_deg.to_radians().sin_cos();
    let major = [0, 1, 2].map(|k| cp * north[k] + sp * east[k]);
    let minor = [0, 1, 2].map(|k| -sp * north[k] + cp * east[k]);
    let (si, ci) = i_deg.to_radians().sin_cos();
    let normal = [0, 1, 2].map(|k| -ci * los[k] + si * minor[k]);
    let x = unit(to_model(major));
    let z = unit(to_model(normal));
    [x, cross(z, x), z]
}

/// A disk model with the Milky Way's proportions, scaled to a scale length.
fn scaled(seed: u64, scale_length: f64) -> Model {
    let k = scale_length / MILKY_WAY.scale_length;
    Model {
        seed,
        scale_length,
        scale_height: MILKY_WAY.scale_height * k,
        radius: MILKY_WAY.radius * k,
        bulge: MILKY_WAY.bulge * k,
        r0: MILKY_WAY.r0 * k,
        ..MILKY_WAY
    }
}

struct Real {
    id: &'static str,
    name: &'static str,
    shape: Shape,
    ra: f64,
    dec: f64,
    distance_ly: f64,
    incl: f64,
    pa: f64,
    core_known: bool,
    what: &'static str,
    source: &'static str,
}

const REAL: &[Real] = &[
    Real {
        id: "m31",
        name: "Andromeda",
        shape: Shape::Spiral,
        ra: 10.6847,
        dec: 41.2690,
        distance_ly: 2.54e6,
        incl: 77.0,
        pa: 38.0,
        core_known: true,
        what: "The nearest large spiral, about twice the Milky Way's size, falling towards us",
        source: "McConnachie 2012; Bender et al. 2005 for the central black hole",
    },
    Real {
        id: "m33",
        name: "Triangulum",
        shape: Shape::Spiral,
        ra: 23.4621,
        dec: 30.6602,
        distance_ly: 2.73e6,
        incl: 54.0,
        pa: 23.0,
        core_known: false,
        what: "A small loose spiral; no central black hole above about 1500 M☉ is seen",
        source: "McConnachie 2012; Gebhardt et al. 2001 for the black-hole limit",
    },
    Real {
        id: "lmc",
        name: "Large Magellanic Cloud",
        shape: Shape::Irregular,
        ra: 80.8938,
        dec: -69.7561,
        distance_ly: 1.63e5,
        incl: 34.7,
        pa: 170.0,
        core_known: false,
        what: "The Milky Way's largest satellite, a barred dwarf with one arm",
        source: "Pietrzyński et al. 2019; van der Marel & Kallivayalil 2014",
    },
    Real {
        id: "smc",
        name: "Small Magellanic Cloud",
        shape: Shape::Irregular,
        ra: 13.1867,
        dec: -72.8286,
        distance_ly: 2.03e5,
        incl: 60.0,
        pa: 45.0,
        core_known: false,
        what: "A torn dwarf companion of the Large Cloud, with no known central black hole",
        source: "Graczyk et al. 2020",
    },
    Real {
        id: "m87",
        name: "M87",
        shape: Shape::Elliptical,
        ra: 187.7059,
        dec: 12.3911,
        distance_ly: 5.35e7,
        incl: 17.0,
        pa: 288.0,
        core_known: true,
        what: "The giant elliptical at the heart of the Virgo Cluster; its black hole was the \
               first imaged",
        source: "Event Horizon Telescope Collaboration 2019",
    },
];

fn real_model(r: &Real) -> Model {
    let seed = mix(SEED ^ r.id.bytes().fold(0u64, |h, b| mix(h ^ b as u64)));
    match r.id {
        "m31" => Model {
            arms: 2,
            pitch_deg: 7.0,
            core_mass: 1.4e8,
            core_spin: 0.7,
            ..scaled(seed, 17_300.0)
        },
        "m33" => Model {
            arms: 2,
            pitch_deg: 20.0,
            arm_contrast: 0.45,
            bulge: 600.0,
            bulge_boost: 6.0,
            core_mass: 1.5e3,
            core_spin: 0.5,
            ..scaled(seed, 5_900.0)
        },
        "lmc" => Model {
            arms: 1,
            pitch_deg: 22.0,
            arm_contrast: 0.3,
            radius: 18_000.0,
            bulge: 1_800.0,
            bulge_boost: 8.0,
            core_mass: 6e5,
            core_spin: 0.5,
            ..scaled(seed, 4_900.0)
        },
        "smc" => Model {
            arms: 0,
            arm_contrast: 0.0,
            scale_height: 3_000.0,
            radius: 12_000.0,
            bulge: 1_500.0,
            bulge_boost: 4.0,
            core_mass: 1e4,
            core_spin: 0.3,
            ..scaled(seed, 3_300.0)
        },
        _ => Model {
            arms: 0,
            arm_contrast: 0.0,
            scale_length: 25_000.0,
            scale_height: 20_000.0,
            radius: 160_000.0,
            bulge: 8_000.0,
            bulge_boost: 30.0,
            r0: 60_000.0,
            core_mass: 6.5e9,
            core_spin: 0.9,
            ..scaled(seed, 25_000.0)
        },
    }
}

pub fn milky_way() -> Galaxy {
    Galaxy {
        id: "milky_way".into(),
        name: "The Milky Way".into(),
        shape: Shape::Spiral,
        pos: [0.0; 3],
        axes: [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]],
        model: MILKY_WAY,
        real: true,
        core_known: true,
        what: "Our galaxy, a barred spiral of a few hundred billion stars",
        source: "Bland-Hawthorn & Gerhard 2016; GRAVITY Collaboration 2019 for Sgr A*",
    }
}

fn real(r: &Real) -> Galaxy {
    let m = MILKY_WAY;
    let (l, b) = landmarks::galactic(r.ra, r.dec);
    Galaxy {
        id: r.id.into(),
        name: r.name.into(),
        shape: r.shape,
        pos: landmarks::place(&m, l, b, r.distance_ly),
        axes: tilted(r.ra, r.dec, r.incl, r.pa),
        model: real_model(r),
        real: true,
        core_known: r.core_known,
        what: r.what,
        source: r.source,
    }
}

/// Every catalogued galaxy, the Milky Way first.
pub fn fixed() -> Vec<Galaxy> {
    let mut out = vec![milky_way()];
    out.extend(REAL.iter().map(real));
    out
}

type Cell = (i64, i64, i64);

fn cell_of(p: f64) -> i64 {
    (p / CELL_LY).floor() as i64
}

/// How strongly a supercell gathers galaxies: 0 in a void, up to about 4 in a group.
fn clustering(c: Cell) -> f64 {
    let s = (
        c.0.div_euclid(SUPER),
        c.1.div_euclid(SUPER),
        c.2.div_euclid(SUPER),
    );
    let mut d = Draw::new(SEED, &[s.0, s.1, s.2, -2]);
    let u = d.u();
    if u < 0.3 { 0.05 } else { d.log_range(0.4, 4.0) }
}

fn count(c: Cell) -> u32 {
    Draw::new(SEED, &[c.0, c.1, c.2, -1])
        .poisson(MEAN * clustering(c))
        .min(8)
}

fn excluded(p: [f64; 3]) -> bool {
    dot(p, p) < LOCAL_GROUP_LY * LOCAL_GROUP_LY
}

/// Galaxy k of a cube, or None where the Local Group keeps it out.
fn drawn(c: Cell, k: i64) -> Option<Galaxy> {
    let mut d = Draw::new(SEED, &[c.0, c.1, c.2, k]);
    let pos = [
        (c.0 as f64 + d.u()) * CELL_LY,
        (c.1 as f64 + d.u()) * CELL_LY,
        (c.2 as f64 + d.u()) * CELL_LY,
    ];
    if excluded(pos) {
        return None;
    }
    // A random orientation, uniform on the sphere.
    let cz = d.range(-1.0, 1.0);
    let ph = d.range(0.0, std::f64::consts::TAU);
    let sz = (1.0 - cz * cz).sqrt();
    let z = [sz * ph.cos(), sz * ph.sin(), cz];
    let helper = if z[2].abs() < 0.9 {
        [0.0, 0.0, 1.0]
    } else {
        [1.0, 0.0, 0.0]
    };
    let x = unit(cross(helper, z));
    let axes = [x, cross(z, x), z];
    let seed = mix(d.0 ^ 0x6761_6c61);
    let u = d.u();
    let shape = if u < 0.6 {
        Shape::Spiral
    } else if u < 0.85 {
        Shape::Elliptical
    } else {
        Shape::Irregular
    };
    let model = match shape {
        Shape::Spiral => Model {
            arms: 2 + (d.u() * 3.0) as u32,
            pitch_deg: d.range(7.0, 26.0),
            arm_contrast: d.range(0.35, 0.7),
            bulge_boost: d.range(10.0, 60.0),
            core_mass: d.log_range(1e6, 3e8),
            core_spin: d.range(0.1, 0.99),
            ..scaled(seed, d.log_range(3_000.0, 16_000.0))
        },
        Shape::Elliptical => {
            let a = d.log_range(4_000.0, 30_000.0);
            Model {
                arms: 0,
                arm_contrast: 0.0,
                scale_length: a,
                scale_height: a * d.range(0.35, 0.95),
                radius: a * 6.0,
                bulge: a * 0.35,
                bulge_boost: d.range(15.0, 40.0),
                r0: a * 2.4,
                core_mass: d.log_range(5e7, 1e10),
                core_spin: d.range(0.3, 0.99),
                ..scaled(seed, a)
            }
        }
        Shape::Irregular => {
            let a = d.log_range(1_500.0, 5_000.0);
            Model {
                arms: 1,
                pitch_deg: d.range(15.0, 30.0),
                arm_contrast: d.range(0.1, 0.35),
                scale_height: a * 0.4,
                bulge_boost: d.range(2.0, 8.0),
                core_mass: d.log_range(1e4, 1e6),
                core_spin: d.range(0.1, 0.9),
                ..scaled(seed, a)
            }
        }
    };
    Some(Galaxy {
        id: format!("g_{}_{}_{}_{}", c.0, c.1, c.2, k),
        name: galaxy::name(&mut d),
        shape,
        pos,
        axes,
        model,
        real: false,
        core_known: false,
        what: "A drawn galaxy",
        source: "",
    })
}

fn d2(a: [f64; 3], b: [f64; 3]) -> f64 {
    (a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2) + (a[2] - b[2]).powi(2)
}

/// Every galaxy within `radius` ly of `at`, nearest first, at most `max`.
pub fn near(at: [f64; 3], radius: f64, max: usize) -> (Vec<Galaxy>, bool) {
    let r2 = radius * radius;
    let mut out: Vec<Galaxy> = fixed()
        .into_iter()
        .filter(|g| d2(g.pos, at) <= r2)
        .collect();
    let lo = |i: usize| cell_of(at[i] - radius);
    let hi = |i: usize| cell_of(at[i] + radius);
    for cx in lo(0)..=hi(0) {
        for cy in lo(1)..=hi(1) {
            for cz in lo(2)..=hi(2) {
                for k in 0..count((cx, cy, cz)) as i64 {
                    if let Some(g) = drawn((cx, cy, cz), k).filter(|g| d2(g.pos, at) <= r2) {
                        out.push(g);
                    }
                }
            }
        }
    }
    out.sort_by(|a, b| d2(a.pos, at).total_cmp(&d2(b.pos, at)));
    let cut = out.len() > max;
    out.truncate(max);
    (out, cut)
}

pub fn find(id: &str) -> Res<Galaxy> {
    if let Some(g) = fixed().into_iter().find(|g| g.id == id) {
        return Ok(g);
    }
    let bad = || Error::invalid(format!("`{id}` is not a galaxy id"));
    let rest = id.strip_prefix("g_").ok_or_else(bad)?;
    let mut it = rest.split('_').map(|s| s.parse::<i64>().ok());
    let (cx, cy, cz, k) = (
        it.next().flatten().ok_or_else(bad)?,
        it.next().flatten().ok_or_else(bad)?,
        it.next().flatten().ok_or_else(bad)?,
        it.next().flatten().ok_or_else(bad)?,
    );
    if it.next().is_some() || k < 0 || k >= count((cx, cy, cz)) as i64 {
        return Err(bad());
    }
    drawn((cx, cy, cz), k).ok_or_else(bad)
}

/// A point in a galaxy's own frame, in the Milky Way frame.
pub fn to_world(g: &Galaxy, p: [f64; 3]) -> [f64; 3] {
    [0, 1, 2].map(|k| g.pos[k] + g.axes[0][k] * p[0] + g.axes[1][k] * p[1] + g.axes[2][k] * p[2])
}

/// Where you come out after falling into a black hole. Nothing known says where, or whether,
/// anything comes out; this is a rule of the explorer, the same hole always leading to the same
/// place: most holes lead to another galaxy, some to elsewhere in their own.
pub struct Exit {
    pub galaxy: Galaxy,
    /// Landing point in the galaxy's own frame, ly.
    pub local: [f64; 3],
}

pub fn exit(from: &Galaxy, hole: &str) -> Exit {
    let mut d = Draw::new(SEED ^ 0xe817, &[]);
    for b in from.id.bytes().chain(hole.bytes()) {
        d = Draw::new(d.0, &[b as i64]);
    }
    let target = if d.u() < 0.25 {
        from.clone()
    } else {
        // Aim at a random point up to 150 Mly away and take the nearest galaxy to it.
        let reach = d.log_range(3e6, 1.5e8);
        let cz = d.range(-1.0, 1.0);
        let ph = d.range(0.0, std::f64::consts::TAU);
        let sz = (1.0 - cz * cz).sqrt();
        let aim = [0, 1, 2].map(|k| from.pos[k] + reach * [sz * ph.cos(), sz * ph.sin(), cz][k]);
        let mut r = CELL_LY * 2.0;
        loop {
            let (gs, _) = near(aim, r, 1);
            if let Some(g) = gs.into_iter().find(|g| g.id != from.id) {
                break g;
            }
            r *= 1.6;
        }
    };
    let m = target.model;
    let rr = d.range(0.6, 1.3) * m.r0;
    let ph = d.range(0.0, std::f64::consts::TAU);
    let local = [
        rr * ph.cos(),
        rr * ph.sin(),
        d.range(-0.3, 0.3) * m.scale_height,
    ];
    Exit {
        galaxy: target,
        local,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn real_galaxies_sit_where_they_are_seen() {
        let sun = landmarks::sun(&MILKY_WAY);
        let m31 = find("m31").unwrap();
        let d = d2(m31.pos, sun).sqrt();
        assert!((d / 2.54e6 - 1.0).abs() < 1e-9);
        // Andromeda is seen at 77° from face-on: its normal makes that angle with the sight line.
        let los = unit([0, 1, 2].map(|k| m31.pos[k] - sun[k]));
        let c = dot(los, m31.axes[2]).abs();
        assert!((c - 77f64.to_radians().cos()).abs() < 1e-9, "{c}");
        // Andromeda lies well below the Milky Way's plane, about 21° south in galactic latitude.
        let b = (los[2]).asin().to_degrees();
        assert!((b + 21.57).abs() < 0.1, "{b}");
        // Axes are orthonormal.
        for g in fixed() {
            for i in 0..3 {
                assert!((dot(g.axes[i], g.axes[i]) - 1.0).abs() < 1e-9);
                assert!(dot(g.axes[i], g.axes[(i + 1) % 3]).abs() < 1e-9);
            }
        }
    }

    #[test]
    fn the_field_is_reproducible_and_keeps_out_of_the_local_group() {
        let (a, _) = near([0.0; 3], 2.0e7, 5000);
        let (b, _) = near([0.0; 3], 2.0e7, 5000);
        assert_eq!(a.len(), b.len());
        assert!(a.len() > 20, "{}", a.len());
        assert_eq!(a[0].id, "milky_way");
        for (x, y) in a.iter().zip(&b) {
            assert_eq!(x.id, y.id);
            assert_eq!(x.pos, y.pos);
            if !x.real {
                assert!(dot(x.pos, x.pos).sqrt() >= LOCAL_GROUP_LY);
                let again = find(&x.id).unwrap();
                assert_eq!(again.name, x.name);
                assert_eq!(again.model.scale_length, x.model.scale_length);
            }
        }
        assert!(find("g_0_0_0_99").is_err() && find("nope").is_err());
    }

    #[test]
    fn falling_in_always_leads_to_the_same_place() {
        let mw = milky_way();
        let a = exit(&mw, "core");
        let b = exit(&mw, "core");
        assert_eq!(a.galaxy.id, b.galaxy.id);
        assert_eq!(a.local, b.local);
        let mut away = 0;
        for k in 0..20 {
            let e = exit(&mw, &format!("1_2_3_{k}"));
            if e.galaxy.id != mw.id {
                away += 1;
            }
            let r = e.local[0].hypot(e.local[1]);
            assert!(r > 0.5 * e.galaxy.model.r0 && r < 1.4 * e.galaxy.model.r0);
        }
        assert!(away > 8, "{away}");
    }
}

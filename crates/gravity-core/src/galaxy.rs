//! A procedural disk galaxy shaped like the Milky Way, generated star by star on demand.
//!
//! Space is cut into cubes of `CELL_LY` light years. Each cube's star count is a Poisson draw
//! from a density model (an exponential disk with four logarithmic spiral arms, a bulge and a
//! smooth outer edge), and each star is drawn from a hash of its cube and index, so the same
//! star is always at the same place with the same properties, whoever asks and in any order.
//!
//! Stars take a Kroupa (2001) initial mass and a birth time. A star whose main-sequence life
//! (≈ 10 Gyr · M^−2.5) has run out is a remnant: a white dwarf (initial–final mass relation of
//! Kalirai et al. 2008, Mestel cooling), a neutron star, or a black hole with a random spin.
//! Main-sequence luminosity and radius follow the usual broken power laws; the temperature
//! follows from them exactly by Stefan–Boltzmann. There is no giant phase.
//!
//! Planets are drawn per star. Their radii follow Chen & Kipping (2017); periods are Kepler's
//! third law for a circular orbit and equilibrium temperatures are
//! T = T☉ √(R☉ / 2a) (1 − A)^¼ L^¼, both exact for the stated assumptions.

use crate::consts::{AU, GM_SUN};
use crate::error::{Error, Res};

/// Edge of one generation cube, ly.
pub const CELL_LY: f64 = 10.0;
/// Solar radius, m (IAU 2015 nominal).
pub const R_SUN: f64 = 6.957e8;
/// Solar effective temperature, K (IAU 2015 nominal).
pub const T_SUN: f64 = 5772.0;
/// Earth radius in solar radii and Earth mass in solar masses.
pub const R_EARTH_SOLAR: f64 = 6.371e6 / R_SUN;
pub const M_EARTH_SOLAR: f64 = 3.986_004_418e14 / GM_SUN;

/// The galaxy's shape. Lengths in ly, densities in stars per ly³.
#[derive(Clone, Copy, Debug)]
pub struct Model {
    pub seed: u64,
    /// Exponential disk scale length and thin-disk scale height.
    pub scale_length: f64,
    pub scale_height: f64,
    /// Stellar radius of the disk; the density fades out over the last 15 %.
    pub radius: f64,
    /// Gaussian bulge radius and its central density relative to the disk at r0.
    pub bulge: f64,
    pub bulge_boost: f64,
    pub arms: u32,
    pub pitch_deg: f64,
    /// 0: no arms; 1: all the disk's stars in the arms.
    pub arm_contrast: f64,
    /// Where an observer like the Sun sits, and the star density there.
    pub r0: f64,
    pub n0: f64,
    /// Mass and spin of the central black hole.
    pub core_mass: f64,
    pub core_spin: f64,
}

pub const MILKY_WAY: Model = Model {
    seed: 0x6772_6176_6974_7921,
    scale_length: 8_500.0,
    scale_height: 1_000.0,
    radius: 52_000.0,
    bulge: 3_000.0,
    bulge_boost: 40.0,
    arms: 4,
    pitch_deg: 12.0,
    arm_contrast: 0.55,
    r0: 26_700.0,
    // About 0.12 stars per pc³ near the Sun, brown dwarfs excluded.
    n0: 0.0035,
    core_mass: 4.297e6,
    core_spin: 0.9,
};

/// The id of the central black hole.
pub const CORE_ID: &str = "core";
/// The id of the Sun, which exists only in the Milky Way.
pub const SOL_ID: &str = "sol";

// ── hashing ──

pub(crate) fn mix(mut z: u64) -> u64 {
    z = z.wrapping_add(0x9e37_79b9_7f4a_7c15);
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    z ^ (z >> 31)
}

/// A reproducible stream of uniform numbers in [0, 1).
pub(crate) struct Draw(pub(crate) u64);
impl Draw {
    pub(crate) fn new(seed: u64, parts: &[i64]) -> Draw {
        let mut h = mix(seed);
        for &p in parts {
            h = mix(h ^ (p as u64));
        }
        Draw(h)
    }
    pub(crate) fn u(&mut self) -> f64 {
        self.0 = mix(self.0);
        (self.0 >> 11) as f64 / (1u64 << 53) as f64
    }
    pub(crate) fn range(&mut self, a: f64, b: f64) -> f64 {
        a + (b - a) * self.u()
    }
    pub(crate) fn log_range(&mut self, a: f64, b: f64) -> f64 {
        (a.ln() + (b.ln() - a.ln()) * self.u()).exp()
    }
    pub(crate) fn poisson(&mut self, lambda: f64) -> u32 {
        if lambda <= 0.0 {
            return 0;
        }
        if lambda < 30.0 {
            let l = (-lambda).exp();
            let (mut k, mut p) = (0u32, 1.0);
            loop {
                p *= self.u();
                if p <= l {
                    return k;
                }
                k += 1;
            }
        }
        // Normal approximation, by Box–Muller.
        let z = (-2.0 * (1.0 - self.u()).ln()).sqrt() * (std::f64::consts::TAU * self.u()).cos();
        (lambda + z * lambda.sqrt()).round().max(0.0) as u32
    }
}

// ── the density model ──

/// Stars per ly³ at a galactic position (ly; the disk is the z = 0 plane).
pub fn density(m: &Model, x: f64, y: f64, z: f64) -> f64 {
    let rc = x.hypot(y);
    let disk = (-(rc - m.r0) / m.scale_length - z.abs() / m.scale_height).exp();
    let edge = 1.0 - smooth(m.radius * 0.85, m.radius, rc);
    let arm = arm_strength(m, rc, y.atan2(x));
    // Inside the bulge the arms give way to a bar-free spheroid.
    let inner = smooth(m.bulge * 0.8, m.bulge * 2.5, rc);
    let shaped = disk * (1.0 - m.arm_contrast * inner + m.arm_contrast * inner * arm * 2.2);
    let rr = (rc * rc + 4.0 * z * z) / (m.bulge * m.bulge);
    let bulge = m.bulge_boost * (-rr).exp();
    m.n0 * (shaped * edge + bulge)
}

/// Where a point lies in the galaxy.
pub struct Place {
    pub r_core: f64,
    pub radius: f64,
    pub density: f64,
    pub arm: f64,
    pub region: &'static str,
}

pub fn locate(m: &Model, p: [f64; 3]) -> Place {
    let radius = p[0].hypot(p[1]);
    let r_core = radius.hypot(p[2]);
    let arm = arm_strength(m, radius, p[1].atan2(p[0]));
    let region = if r_core < 30.0 {
        "the core"
    } else if r_core < m.bulge * 1.5 && p[2].abs() < m.bulge {
        "the bulge"
    } else if radius > m.radius * 1.4 || p[2].abs() > 30_000.0 {
        "intergalactic space"
    } else if p[2].abs() > 4.0 * m.scale_height {
        "the halo"
    } else if radius > m.radius {
        "beyond the disk's edge"
    } else if radius > m.radius * 0.8 {
        "the outer disk"
    } else if arm > 0.45 {
        "a spiral arm"
    } else {
        "between the arms"
    };
    Place {
        r_core,
        radius,
        density: density(m, p[0], p[1], p[2]),
        arm,
        region,
    }
}

/// 0 between arms, 1 on an arm's crest. Logarithmic spirals R = R₀ e^{(φ − φ_k) tan p}.
pub fn arm_strength(m: &Model, rc: f64, phi: f64) -> f64 {
    if rc < 1.0 {
        return 0.0;
    }
    let tp = m.pitch_deg.to_radians().tan();
    let phase = m.arms as f64 * (phi - (rc / m.r0).ln() / tp);
    let c = 0.5 + 0.5 * phase.cos();
    c * c * c
}

fn smooth(a: f64, b: f64, x: f64) -> f64 {
    let t = ((x - a) / (b - a)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

// ── stars ──

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Star,
    WhiteDwarf,
    NeutronStar,
    BlackHole,
}

impl Kind {
    pub fn as_str(self) -> &'static str {
        match self {
            Kind::Star => "star",
            Kind::WhiteDwarf => "white_dwarf",
            Kind::NeutronStar => "neutron_star",
            Kind::BlackHole => "black_hole",
        }
    }
}

#[derive(Clone, Debug)]
pub struct Star {
    pub id: String,
    pub name: String,
    pub pos: [f64; 3],
    pub kind: Kind,
    /// Current mass and the mass it was born with, M☉.
    pub mass: f64,
    pub initial_mass: f64,
    pub age_gyr: f64,
    /// Effective temperature (K), luminosity (L☉) and radius (R☉). A black hole's radius is
    /// its outer horizon and its temperature and luminosity are 0.
    pub temperature: f64,
    pub luminosity: f64,
    pub radius: f64,
    /// Spectral class for main-sequence stars, "DA" for white dwarfs, empty otherwise.
    pub class: &'static str,
    /// Black-hole spin a/M.
    pub spin: f64,
    /// A black hole fed by a companion, so it has a disk.
    pub accreting: bool,
    /// A neutron star seen as a pulsar, and its period, s.
    pub pulsar: bool,
    pub period_s: f64,
    /// Seed for the star's drawn detail (surface pattern, planets).
    pub seed: u64,
}

/// A star's index within its cube, as (cube x, y, z, k).
pub type Key = (i64, i64, i64, i64);

pub fn cell_of(p: f64) -> i64 {
    (p / CELL_LY).floor() as i64
}

pub fn star_id(k: Key) -> String {
    format!("{}_{}_{}_{}", k.0, k.1, k.2, k.3)
}

pub fn parse_id(id: &str) -> Option<Key> {
    let mut it = id.split('_').map(|s| s.parse::<i64>().ok());
    let k = (it.next()??, it.next()??, it.next()??, it.next()??);
    if it.next().is_some() || k.3 < 0 {
        return None;
    }
    Some(k)
}

const MAX_PER_CELL: u32 = 600;

/// How many stars a cube holds.
pub fn cell_count(m: &Model, c: (i64, i64, i64)) -> u32 {
    let ctr = |i: i64| (i as f64 + 0.5) * CELL_LY;
    let n = density(m, ctr(c.0), ctr(c.1), ctr(c.2)) * CELL_LY.powi(3);
    Draw::new(m.seed, &[c.0, c.1, c.2, -1])
        .poisson(n)
        .min(MAX_PER_CELL)
}

/// A Kroupa (2001) initial mass between 0.08 and 100 M☉: dN/dm ∝ m^−1.3 below 0.5, m^−2.3 above.
pub fn kroupa(u: f64, v: f64) -> f64 {
    let seg = |lo: f64, hi: f64, a: f64| (hi.powf(1.0 - a) - lo.powf(1.0 - a)) / (1.0 - a);
    let i1 = seg(0.08, 0.5, 1.3);
    let i2 = 0.5 * seg(0.5, 100.0, 2.3);
    let (lo, hi, a): (f64, f64, f64) = if u * (i1 + i2) < i1 {
        (0.08, 0.5, 1.3)
    } else {
        (0.5, 100.0, 2.3)
    };
    let e = 1.0 - a;
    (lo.powf(e) + v * (hi.powf(e) - lo.powf(e))).powf(1.0 / e)
}

/// Main-sequence luminosity (L☉) and radius (R☉) from mass, to leading order.
pub fn main_sequence(m: f64) -> (f64, f64) {
    let l = if m < 0.43 {
        0.23 * m.powf(2.3)
    } else if m < 2.0 {
        m.powi(4)
    } else if m < 55.0 {
        1.4 * m.powf(3.5)
    } else {
        32_000.0 * m
    };
    let r = if m < 1.0 { m.powf(0.8) } else { m.powf(0.57) };
    (l, r)
}

/// Effective temperature from luminosity and radius (Stefan–Boltzmann), K.
pub fn temperature(l: f64, r: f64) -> f64 {
    T_SUN * (l / (r * r)).powf(0.25)
}

fn class(t: f64) -> &'static str {
    match t {
        t if t >= 30_000.0 => "O",
        t if t >= 10_000.0 => "B",
        t if t >= 7_500.0 => "A",
        t if t >= 6_000.0 => "F",
        t if t >= 5_200.0 => "G",
        t if t >= 3_700.0 => "K",
        _ => "M",
    }
}

const SYL: &[&str] = &[
    "ka", "ve", "lo", "mi", "sar", "an", "tu", "rin", "os", "el", "dra", "ny", "qua", "ise", "tor",
    "va", "lun", "ce", "mor", "ash", "ori", "pe", "zan", "yl", "the", "ru", "sel", "ka", "ion",
    "bre", "ul", "ena",
];

pub(crate) fn name(d: &mut Draw) -> String {
    let word = |d: &mut Draw, n: usize| {
        let mut s = String::new();
        for _ in 0..n {
            s.push_str(SYL[(d.u() * SYL.len() as f64) as usize % SYL.len()]);
        }
        let mut c = s.chars();
        match c.next() {
            Some(f) => f.to_uppercase().chain(c).collect::<String>(),
            None => s,
        }
    };
    let n1 = 2 + (d.u() * 1.6) as usize;
    let first = word(d, n1);
    if d.u() < 0.55 {
        let n2 = 1 + (d.u() * 1.8) as usize;
        format!("{first} {}", word(d, n2))
    } else {
        first
    }
}

/// Star k of a cube. Does not check that the cube holds that many stars.
pub fn star(m: &Model, key: Key) -> Star {
    let (cx, cy, cz, k) = key;
    let mut d = Draw::new(m.seed, &[cx, cy, cz, k]);
    let pos = [
        (cx as f64 + d.u()) * CELL_LY,
        (cy as f64 + d.u()) * CELL_LY,
        (cz as f64 + d.u()) * CELL_LY,
    ];
    let m0 = kroupa(d.u(), d.u());
    let rc = pos[0].hypot(pos[1]);
    // Disk stars form at a steady rate over 10 Gyr; the bulge formed early.
    let old = smooth(m.bulge * 2.5, m.bulge * 0.8, rc);
    let age = if d.u() < old {
        d.range(8.0, 12.0)
    } else {
        d.range(0.0, 10.0)
    };
    let life = 10.0 * m0.powf(-2.5);
    let seed = mix(d.0 ^ 0x5eed);
    let mut s = Star {
        id: star_id(key),
        name: name(&mut d),
        pos,
        kind: Kind::Star,
        mass: m0,
        initial_mass: m0,
        age_gyr: age,
        temperature: 0.0,
        luminosity: 0.0,
        radius: 0.0,
        class: "",
        spin: 0.0,
        accreting: false,
        pulsar: false,
        period_s: 0.0,
        seed,
    };
    if age < life {
        let (l, r) = main_sequence(m0);
        s.luminosity = l;
        s.radius = r;
        s.temperature = temperature(l, r);
        s.class = class(s.temperature);
        return s;
    }
    let cooling = (age - life).max(1e-4);
    if m0 < 8.0 {
        let mw = (0.109 * m0 + 0.394).min(1.35);
        s.kind = Kind::WhiteDwarf;
        s.mass = mw;
        s.radius = 0.0126 * (mw / 0.6).powf(-1.0 / 3.0);
        // Mestel cooling: L ∝ M t^−7/5, about 10⁻³ L☉ for 0.6 M☉ after 1 Gyr.
        s.luminosity = 1e-3 * (mw / 0.6) * cooling.powf(-1.4);
        s.temperature = temperature(s.luminosity, s.radius);
        s.class = "DA";
    } else if m0 < 20.0 {
        s.kind = Kind::NeutronStar;
        s.mass = d.range(1.2, 2.0);
        s.radius = 12_000.0 / R_SUN;
        s.temperature = if cooling < 0.001 { 1e6 } else { 1e5 };
        s.luminosity = (s.radius * s.radius) * (s.temperature / T_SUN).powi(4);
        s.pulsar = d.u() < 0.4;
        // Young pulsars spin at tenths of a second; old ones seen at all are recycled to ms.
        s.period_s = if cooling < 0.05 {
            d.log_range(0.03, 1.5)
        } else {
            d.log_range(0.0016, 0.01)
        };
    } else {
        s.kind = Kind::BlackHole;
        s.mass = (0.4 * m0).max(5.0);
        s.spin = d.range(0.05, 0.98);
        s.accreting = d.u() < 0.3;
        s.radius = horizon_solar(s.mass, s.spin);
    }
    s
}

/// Outer Kerr horizon in solar radii: r₊ = (GM/c²)(1 + √(1 − a²)).
pub(crate) fn horizon_solar(mass: f64, spin: f64) -> f64 {
    let gm_c2 = mass * GM_SUN / (crate::consts::C2);
    gm_c2 * (1.0 + (1.0 - spin * spin).sqrt()) / R_SUN
}

/// The central black hole.
pub fn core(m: &Model) -> Star {
    Star {
        id: CORE_ID.into(),
        name: "The core".into(),
        pos: [0.0, 0.0, 0.0],
        kind: Kind::BlackHole,
        mass: m.core_mass,
        initial_mass: m.core_mass,
        age_gyr: 13.0,
        temperature: 0.0,
        luminosity: 0.0,
        radius: horizon_solar(m.core_mass, m.core_spin),
        class: "",
        spin: m.core_spin,
        accreting: true,
        pulsar: false,
        period_s: 0.0,
        seed: 1,
    }
}

/// The Sun, where the Milky Way's model puts it; no other galaxy has one.
pub fn sol(m: &Model) -> Option<Star> {
    if m.seed != MILKY_WAY.seed {
        return None;
    }
    Some(Star {
        id: SOL_ID.into(),
        name: "The Sun".into(),
        pos: crate::landmarks::sun(m),
        kind: Kind::Star,
        mass: 1.0,
        initial_mass: 1.0,
        age_gyr: 4.57,
        temperature: T_SUN,
        luminosity: 1.0,
        radius: 1.0,
        class: "G",
        spin: 0.0,
        accreting: false,
        pulsar: false,
        period_s: 0.0,
        seed: 0x501,
    })
}

pub fn find_star(m: &Model, id: &str) -> Res<Star> {
    if id == CORE_ID {
        return Ok(core(m));
    }
    if id == SOL_ID {
        return sol(m).ok_or_else(|| Error::invalid("The Sun is in the Milky Way"));
    }
    let k = parse_id(id).ok_or_else(|| Error::invalid(format!("`{id}` is not a star id")))?;
    if k.3 >= cell_count(m, (k.0, k.1, k.2)) as i64 {
        return Err(Error::invalid(format!("No star `{id}` in this galaxy")));
    }
    Ok(star(m, k))
}

fn dist2(a: [f64; 3], b: [f64; 3]) -> f64 {
    (a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2) + (a[2] - b[2]).powi(2)
}

/// Every star within `radius` ly of `at`, nearest first, at most `max` of them.
/// Returns the stars and whether the list was cut short.
pub fn sector(m: &Model, at: [f64; 3], radius: f64, max: usize) -> (Vec<Star>, bool) {
    let r2 = radius * radius;
    let lo = |i: usize| cell_of(at[i] - radius);
    let hi = |i: usize| cell_of(at[i] + radius);
    let mut out = Vec::new();
    for cx in lo(0)..=hi(0) {
        for cy in lo(1)..=hi(1) {
            for cz in lo(2)..=hi(2) {
                // Skip cubes entirely outside the sphere.
                let near = |c: i64, i: usize| {
                    let (a, b) = (c as f64 * CELL_LY, (c + 1) as f64 * CELL_LY);
                    (at[i].clamp(a, b) - at[i]).powi(2)
                };
                if near(cx, 0) + near(cy, 1) + near(cz, 2) > r2 {
                    continue;
                }
                for k in 0..cell_count(m, (cx, cy, cz)) as i64 {
                    let s = star(m, (cx, cy, cz, k));
                    if dist2(s.pos, at) <= r2 {
                        out.push(s);
                    }
                }
            }
        }
    }
    if dist2([0.0; 3], at) <= r2 {
        out.push(core(m));
    }
    if let Some(sun) = sol(m).filter(|s| dist2(s.pos, at) <= r2) {
        out.push(sun);
    }
    out.sort_by(|a, b| dist2(a.pos, at).total_cmp(&dist2(b.pos, at)));
    let cut = out.len() > max;
    out.truncate(max);
    (out, cut)
}

/// What `find` looks for.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Want {
    Any,
    Kind(Kind),
    Pulsar,
    /// A main-sequence star with at least one planet in liquid-water range.
    Temperate,
}

fn wanted(m: &Model, s: &Star, w: Want) -> bool {
    match w {
        Want::Any => true,
        Want::Kind(k) => s.kind == k,
        Want::Pulsar => s.pulsar,
        Want::Temperate => {
            s.kind == Kind::Star
                && planets(m, s)
                    .iter()
                    .any(|p| (240.0..=320.0).contains(&p.temperature) && p.mass_earth < 10.0)
        }
    }
}

/// The nearest star of a sort within `max_radius` ly, searching outward cube shell by shell.
/// `exclude` skips one id (the star you are at).
pub fn find(
    m: &Model,
    at: [f64; 3],
    w: Want,
    max_radius: f64,
    exclude: Option<&str>,
) -> Res<Option<(Star, usize)>> {
    let c0 = [cell_of(at[0]), cell_of(at[1]), cell_of(at[2])];
    let shells = (max_radius / CELL_LY).ceil() as i64 + 1;
    let mut best: Option<Star> = None;
    let mut scanned = 0usize;
    let ok = |s: &Star| exclude != Some(s.id.as_str()) && dist2(s.pos, at) <= max_radius.powi(2);
    let c = core(m);
    if matches!(w, Want::Any | Want::Kind(Kind::BlackHole)) && ok(&c) {
        best = Some(c);
    }
    if let Some(sun) = sol(m).filter(|s| ok(s) && wanted(m, s, w))
        && best
            .as_ref()
            .is_none_or(|b| dist2(sun.pos, at) < dist2(b.pos, at))
    {
        best = Some(sun);
    }
    for sh in 0..=shells {
        // Cubes in shell sh are at least (sh − 1) cubes away.
        if let Some(b) = &best
            && dist2(b.pos, at).sqrt() <= (sh - 1).max(0) as f64 * CELL_LY
        {
            break;
        }
        for dx in -sh..=sh {
            for dy in -sh..=sh {
                for dz in -sh..=sh {
                    if dx.abs().max(dy.abs()).max(dz.abs()) != sh {
                        continue;
                    }
                    scanned += 1;
                    if scanned > 3_000_000 {
                        return Err(Error::budget("Searched 3 million cubes without a match"));
                    }
                    let cell = (c0[0] + dx, c0[1] + dy, c0[2] + dz);
                    for k in 0..cell_count(m, cell) as i64 {
                        let s = star(m, (cell.0, cell.1, cell.2, k));
                        if !ok(&s) || !wanted(m, &s, w) {
                            continue;
                        }
                        let closer = match &best {
                            Some(b) => dist2(s.pos, at) < dist2(b.pos, at),
                            None => true,
                        };
                        if closer {
                            best = Some(s);
                        }
                    }
                }
            }
        }
    }
    Ok(best.map(|b| (b, scanned)))
}

// ── planets ──

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PlanetKind {
    Lava,
    Rocky,
    Ocean,
    Ice,
    IceGiant,
    GasGiant,
}

impl PlanetKind {
    pub fn as_str(self) -> &'static str {
        match self {
            PlanetKind::Lava => "lava",
            PlanetKind::Rocky => "rocky",
            PlanetKind::Ocean => "ocean",
            PlanetKind::Ice => "ice",
            PlanetKind::IceGiant => "ice_giant",
            PlanetKind::GasGiant => "gas_giant",
        }
    }
}

#[derive(Clone, Debug)]
pub struct Planet {
    pub name: String,
    pub kind: PlanetKind,
    /// Orbit radius (AU), period (years) and phase at t = 0 (radians).
    pub a_au: f64,
    pub period_yr: f64,
    pub phase: f64,
    pub mass_earth: f64,
    pub radius_earth: f64,
    pub albedo: f64,
    /// Equilibrium temperature, K.
    pub temperature: f64,
    pub rings: bool,
    pub tilt_deg: f64,
    pub day_h: f64,
    pub seed: u64,
}

/// Planet radius from mass, Earth units (Chen & Kipping 2017, mean relation).
pub fn planet_radius(m: f64) -> f64 {
    if m < 2.04 {
        1.008 * m.powf(0.279)
    } else if m < 131.6 {
        0.808 * m.powf(0.589)
    } else {
        17.74 * m.powf(-0.044)
    }
}

/// Equilibrium temperature of a fast-rotating planet, K.
pub fn equilibrium_temperature(l_solar: f64, a_au: f64, albedo: f64) -> f64 {
    let r_sun_au = R_SUN / AU;
    T_SUN * (r_sun_au / (2.0 * a_au)).sqrt() * (1.0 - albedo).powf(0.25) * l_solar.powf(0.25)
}

/// Circular-orbit period, years: P² = a³ / (M★ + m) with a in AU and masses in M☉.
pub fn kepler_period(a_au: f64, m_star: f64, m_planet_earth: f64) -> f64 {
    (a_au.powi(3) / (m_star + m_planet_earth * M_EARTH_SOLAR)).sqrt()
}

/// The eight planets: semi-major axis (AU), mass and radius (Earths), Bond albedo, axial tilt (°),
/// sidereal day (h), mean longitude at J2000 (°) and kind. NASA planetary fact sheets.
type Known = (
    &'static str,
    f64,
    f64,
    f64,
    f64,
    f64,
    f64,
    f64,
    PlanetKind,
    bool,
);
const SOLAR: [Known; 8] = [
    (
        "Mercury",
        0.387,
        0.0553,
        0.383,
        0.068,
        0.03,
        4222.6,
        252.25,
        PlanetKind::Rocky,
        false,
    ),
    (
        "Venus",
        0.723,
        0.815,
        0.949,
        0.77,
        177.4,
        2802.0,
        181.98,
        PlanetKind::Rocky,
        false,
    ),
    (
        "Earth",
        1.0,
        1.0,
        1.0,
        0.306,
        23.44,
        23.93,
        100.46,
        PlanetKind::Ocean,
        false,
    ),
    (
        "Mars",
        1.524,
        0.107,
        0.532,
        0.25,
        25.19,
        24.62,
        355.43,
        PlanetKind::Rocky,
        false,
    ),
    (
        "Jupiter",
        5.203,
        317.8,
        11.21,
        0.343,
        3.13,
        9.93,
        34.40,
        PlanetKind::GasGiant,
        false,
    ),
    (
        "Saturn",
        9.537,
        95.2,
        9.45,
        0.342,
        26.73,
        10.66,
        49.94,
        PlanetKind::GasGiant,
        true,
    ),
    (
        "Uranus",
        19.19,
        14.5,
        4.01,
        0.30,
        97.77,
        17.24,
        313.23,
        PlanetKind::IceGiant,
        true,
    ),
    (
        "Neptune",
        30.07,
        17.1,
        3.88,
        0.29,
        28.32,
        16.11,
        304.88,
        PlanetKind::IceGiant,
        false,
    ),
];

fn solar_planets() -> Vec<Planet> {
    SOLAR
        .iter()
        .enumerate()
        .map(
            |(i, &(name, a, mass, radius, albedo, tilt, day, lon, kind, rings))| Planet {
                name: name.into(),
                kind,
                a_au: a,
                period_yr: kepler_period(a, 1.0, mass),
                phase: lon.to_radians(),
                mass_earth: mass,
                radius_earth: radius,
                albedo,
                temperature: equilibrium_temperature(1.0, a, albedo),
                rings,
                tilt_deg: tilt,
                day_h: day,
                seed: mix(0x501 ^ i as u64),
            },
        )
        .collect()
}

pub fn planets(_m: &Model, s: &Star) -> Vec<Planet> {
    if s.id == SOL_ID {
        return solar_planets();
    }
    if s.kind != Kind::Star || s.mass > 8.0 {
        return Vec::new();
    }
    let mut d = Draw(s.seed);
    let mean = if s.mass < 1.6 { 3.2 } else { 1.4 };
    let n = d.poisson(mean).min(9) as usize;
    let mut orbits: Vec<f64> = (0..n)
        .map(|_| d.log_range(0.025, 35.0) * s.mass.sqrt())
        .collect();
    orbits.sort_by(f64::total_cmp);
    // Keep orbits apart by a factor of 1.35 at least, so neighbours stay stable.
    let mut kept: Vec<f64> = Vec::new();
    for a in orbits {
        if kept.last().is_none_or(|&b| a > b * 1.35) && a > s.radius * 4.0 * R_SUN / AU {
            kept.push(a);
        }
    }
    const LETTERS: &[&str] = &["b", "c", "d", "e", "f", "g", "h", "i", "j"];
    kept.iter()
        .enumerate()
        .map(|(i, &a)| {
            // Small planets are commoner; giants form more readily beyond the snow line.
            let snow = 2.7 * s.luminosity.sqrt();
            let u = d.u();
            let mass = if a > snow && d.u() < 0.45 {
                d.log_range(12.0, 4000.0)
            } else {
                10f64.powf(-1.0 + 2.6 * u * u)
            };
            let albedo = if mass > 10.0 {
                0.34
            } else {
                d.range(0.1, 0.45)
            };
            let t = equilibrium_temperature(s.luminosity, a, albedo);
            let kind = if mass >= 100.0 {
                PlanetKind::GasGiant
            } else if mass >= 10.0 {
                PlanetKind::IceGiant
            } else if t > 900.0 {
                PlanetKind::Lava
            } else if t < 190.0 {
                PlanetKind::Ice
            } else if (240.0..=360.0).contains(&t) && d.u() < 0.7 {
                PlanetKind::Ocean
            } else {
                PlanetKind::Rocky
            };
            let rings = mass >= 10.0 && d.u() < 0.4;
            Planet {
                name: format!("{} {}", s.name, LETTERS[i]),
                kind,
                a_au: a,
                period_yr: kepler_period(a, s.mass, mass),
                phase: d.range(0.0, std::f64::consts::TAU),
                mass_earth: mass,
                radius_earth: planet_radius(mass),
                albedo,
                temperature: t,
                rings,
                tilt_deg: d.range(0.0, 35.0),
                day_h: d.log_range(8.0, 60.0),
                seed: mix(d.0 ^ i as u64),
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stars_are_reproducible_and_listed_consistently() {
        let m = MILKY_WAY;
        let (a, _) = sector(&m, [m.r0, 0.0, 0.0], 40.0, 10_000);
        let (b, _) = sector(&m, [m.r0, 0.0, 0.0], 40.0, 10_000);
        assert!(!a.is_empty());
        assert_eq!(a.len(), b.len());
        for (x, y) in a.iter().zip(&b) {
            assert_eq!(x.id, y.id);
            assert_eq!(x.pos, y.pos);
        }
        // Looking a star up by id gives the same star.
        let s = find_star(&m, &a[3].id).unwrap();
        assert_eq!(s.name, a[3].name);
        assert_eq!(s.mass, a[3].mass);
        assert!(find_star(&m, "1_2_3_999").is_err());
    }

    #[test]
    fn local_density_matches_the_model() {
        let m = MILKY_WAY;
        let r = 120.0;
        let (s, cut) = sector(&m, [m.r0, 3_000.0, 0.0], r, 1_000_000);
        assert!(!cut);
        let vol = 4.0 / 3.0 * std::f64::consts::PI * r.powi(3);
        let n = s.len() as f64 / vol;
        let want = density(&m, m.r0, 3_000.0, 0.0);
        assert!((n / want - 1.0).abs() < 0.15, "{n} vs {want}");
    }

    #[test]
    fn mass_function_and_remnants_look_like_a_galaxy() {
        let m = MILKY_WAY;
        let (s, _) = sector(&m, [m.r0, 0.0, 0.0], 150.0, 1_000_000);
        let n = s.len() as f64;
        let frac = |k: Kind| s.iter().filter(|x| x.kind == k).count() as f64 / n;
        // Kroupa: most stars are M dwarfs; a few per cent are white dwarfs; black holes are rare.
        let dwarfs = s
            .iter()
            .filter(|x| x.kind == Kind::Star && x.class == "M")
            .count() as f64
            / n;
        assert!(dwarfs > 0.5, "{dwarfs}");
        assert!(frac(Kind::WhiteDwarf) > 0.02 && frac(Kind::WhiteDwarf) < 0.2);
        assert!(frac(Kind::BlackHole) < 0.01);
        // The Sun's mass gives the Sun.
        let (l, r) = main_sequence(1.0);
        assert_eq!((l, r), (1.0, 1.0));
        assert!((temperature(l, r) - T_SUN).abs() < 1e-9);
    }

    #[test]
    fn planets_obey_kepler_and_radiative_balance() {
        assert!((kepler_period(1.0, 1.0, 0.0) - 1.0).abs() < 1e-12);
        // Earth: about 255 K for a Bond albedo of 0.3.
        let t = equilibrium_temperature(1.0, 1.0, 0.3);
        assert!((t - 254.6).abs() < 1.0, "{t}");
        assert!((planet_radius(1.0) - 1.008).abs() < 1e-9);
    }

    #[test]
    fn finding_compact_objects() {
        let m = MILKY_WAY;
        let at = [m.r0, 0.0, 0.0];
        let (bh, _) = find(&m, at, Want::Kind(Kind::BlackHole), 600.0, None)
            .unwrap()
            .expect("a black hole within 600 ly");
        assert_eq!(bh.kind, Kind::BlackHole);
        assert!(bh.spin > 0.0 && bh.spin < 1.0);
        let (t, _) = find(&m, at, Want::Temperate, 300.0, None)
            .unwrap()
            .expect("a temperate planet within 300 ly");
        assert!(planets(&m, &t).iter().any(|p| p.temperature > 240.0));
        // Excluding a star finds a different one.
        let (a, _) = find(&m, at, Want::Any, 50.0, None).unwrap().unwrap();
        let (b, _) = find(&m, at, Want::Any, 50.0, Some(&a.id)).unwrap().unwrap();
        assert_ne!(a.id, b.id);
        // The core is found from near the centre.
        let (c, _) = find(&m, [5.0, 0.0, 0.0], Want::Kind(Kind::BlackHole), 50.0, None)
            .unwrap()
            .unwrap();
        assert_eq!(c.id, CORE_ID);
    }

    #[test]
    fn the_solar_system_is_where_it_belongs() {
        let m = MILKY_WAY;
        let sun = sol(&m).unwrap();
        let (near, _) = sector(&m, sun.pos, 5.0, 1000);
        assert!(near.iter().any(|s| s.id == SOL_ID));
        let p = planets(&m, &sun);
        assert_eq!(p.len(), 8);
        assert_eq!(p[2].name, "Earth");
        // Earth's year and its equilibrium temperature.
        assert!((p[2].period_yr - 1.0).abs() < 1e-5);
        assert!(
            (p[2].temperature - 254.0).abs() < 2.0,
            "{}",
            p[2].temperature
        );
        // Jupiter takes about 11.86 years.
        assert!((p[4].period_yr - 11.86).abs() < 0.02, "{}", p[4].period_yr);
        assert!(find_star(&m, SOL_ID).is_ok());
        let other = Model {
            seed: 7,
            ..MILKY_WAY
        };
        assert!(sol(&other).is_none() && find_star(&other, SOL_ID).is_err());
    }
}

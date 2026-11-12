//! Hypotheses and frontier physics, each in its standard textbook form:
//!
//! - PPN: how the classic solar-system tests depend on the parameters γ and β, and where the
//!   measurements put them (Brans–Dicke included).
//! - The Alcubierre warp drive: York time, Eulerian energy density, the ship's proper time,
//!   and the total negative energy.
//! - A Morris–Thorne–Yurtsever wormhole time machine built from twin-paradox clock offset.
//! - Hawking evaporation and the Unruh temperature.
//! - A compact-binary chirp at leading (quadrupole) order.

use crate::consts::{AU, C, C2, DAY, G, GM_SUN, YEAR};
use crate::error::{Error, Res};
use crate::num::{brent, gauss_panels, linspace, logspace};
use crate::sr::Kin;
use std::f64::consts::PI;

/// Reduced Planck constant, J s (exact, SI 2019).
pub const HBAR: f64 = 1.054_571_817e-34;
/// Boltzmann constant, J/K (exact, SI 2019).
pub const K_B: f64 = 1.380_649e-23;
/// CMB temperature today, K (Fixsen 2009).
pub const T_CMB: f64 = 2.7255;
/// Nominal solar radius, m (IAU 2015).
pub const R_SUN: f64 = 6.957e8;
/// Age of the universe, s (Planck 2018).
pub const AGE_UNIVERSE: f64 = 13.787e9 * YEAR;
const ARCSEC: f64 = 180.0 / PI * 3600.0;

// ── PPN ──────────────────────────────────────────────────────────────────────────────────

pub struct Ppn {
    pub gamma: f64,
    pub beta: f64,
    /// Light deflection at the solar limb, arcsec.
    pub deflection_arcsec: f64,
    /// Round-trip Shapiro delay Earth–Cassini at closest approach b = 1.6 R☉, µs.
    pub shapiro_us: f64,
    /// Mercury's relativistic perihelion advance, arcsec per century.
    pub perihelion_arcsec_cy: f64,
    /// Nordtvedt parameter η = 4β − γ − 3 (zero in GR).
    pub nordtvedt_eta: f64,
    /// Lunar-laser-ranging signature: amplitude of the Earth–Moon range oscillation, m.
    pub llr_range_m: f64,
}

/// A measurement of a·(γ − 1) + b·(β − 1) = value ± sigma.
pub struct Bound {
    pub name: &'static str,
    pub a: f64,
    pub b: f64,
    pub value: f64,
    pub sigma: f64,
    pub source: &'static str,
}

pub const BOUNDS: &[Bound] = &[
    Bound {
        name: "Cassini Shapiro delay",
        a: 1.0,
        b: 0.0,
        value: 2.1e-5,
        sigma: 2.3e-5,
        source: "Bertotti, Iess & Tortora 2003",
    },
    Bound {
        name: "Mercury perihelion (MESSENGER)",
        a: 0.0,
        b: 1.0,
        value: -2.7e-5,
        sigma: 3.9e-5,
        source: "Park et al. 2017",
    },
    Bound {
        name: "Lunar laser ranging (Nordtvedt η)",
        a: -1.0,
        b: 4.0,
        value: -0.2e-4,
        sigma: 1.1e-4,
        source: "Hofmann & Müller 2018",
    },
];

/// Brans–Dicke scalar-tensor theory: γ = (1 + ω)/(2 + ω), β = 1.
pub fn brans_dicke_gamma(omega: f64) -> Res<f64> {
    if !(omega > -1.5) {
        return Err(Error::domain("Brans–Dicke ω must exceed −3/2"));
    }
    Ok((1.0 + omega) / (2.0 + omega))
}

pub fn ppn(gamma: f64, beta: f64) -> Res<Ppn> {
    if !(gamma > -1.0 && gamma < 3.0 && beta > -1.0 && beta < 3.0) {
        return Err(Error::domain("Keep γ and β within (−1, 3)"));
    }
    let deflection = (1.0 + gamma) / 2.0 * 4.0 * GM_SUN / (C2 * R_SUN);
    // Cassini 2002 conjunction: Earth at 1 AU, Cassini at 8.43 AU, ray grazing at 1.6 R☉.
    let (r_e, r_c, b) = (AU, 8.43 * AU, 1.6 * R_SUN);
    let shapiro = 2.0 * (1.0 + gamma) * GM_SUN / (C2 * C) * (4.0 * r_e * r_c / (b * b)).ln();
    // Mercury: a = 0.387098 AU, e = 0.205630, period 87.9691 days.
    let (a, e, period) = (0.387_098 * AU, 0.205_630, 87.9691 * DAY);
    let per_orbit = 6.0 * PI * GM_SUN / (C2 * a * (1.0 - e * e)) * (2.0 + 2.0 * gamma - beta) / 3.0;
    let per_cy = per_orbit * (100.0 * YEAR / period) * ARCSEC;
    let eta = 4.0 * (beta - 1.0) - (gamma - 1.0);
    Ok(Ppn {
        gamma,
        beta,
        deflection_arcsec: deflection * ARCSEC,
        shapiro_us: shapiro * 1e6,
        perihelion_arcsec_cy: per_cy,
        nordtvedt_eta: eta,
        llr_range_m: 13.1 * eta,
    })
}

// ── Alcubierre ───────────────────────────────────────────────────────────────────────────

/// Alcubierre's top-hat shape function, in units of the bubble radius R = 1.
pub fn warp_shape(r: f64, sigma: f64) -> f64 {
    ((sigma * (r + 1.0)).tanh() - (sigma * (r - 1.0)).tanh()) / (2.0 * sigma.tanh())
}

/// df/dr of the shape function.
pub fn warp_shape_d(r: f64, sigma: f64) -> f64 {
    let sech2 = |x: f64| 1.0 / x.cosh().powi(2);
    sigma * (sech2(sigma * (r + 1.0)) - sech2(sigma * (r - 1.0))) / (2.0 * sigma.tanh())
}

pub struct Warp {
    /// Grid along the direction of travel, in bubble radii from the centre.
    pub x: Vec<f64>,
    /// Grid across it (cylindrical radius), in bubble radii.
    pub rho: Vec<f64>,
    /// York time θ = v (x/r) df/dr, row-major [rho][x], in units of c/R.
    pub york: Vec<f64>,
    /// Eulerian energy density, row-major, in units of c⁴/(G R²).
    pub energy: Vec<f64>,
    /// Total energy ∫ρ dV, in units of c⁴ R / G (negative).
    pub total_energy: f64,
    /// Its relative quadrature error (two resolutions compared).
    pub total_energy_error: f64,
    /// Where on the axis v f = 1, ahead and behind, when v > 1 (a horizon).
    pub horizon: Option<(f64, f64)>,
}

pub fn alcubierre(v: f64, sigma: f64, n: usize, extent: f64) -> Res<Warp> {
    if !(v > 0.0 && v <= 1e3) {
        return Err(Error::domain("Bubble speed must be in (0, 1000] c"));
    }
    if !(0.5..=200.0).contains(&sigma) {
        return Err(Error::domain("Wall sharpness σR must be in [0.5, 200]"));
    }
    if !(extent > 1.0 && extent <= 20.0) {
        return Err(Error::domain("Extent must be in (1, 20] bubble radii"));
    }
    let x: Vec<f64> = linspace(-extent, extent, n).collect();
    let rho: Vec<f64> = linspace(0.0, extent, n / 2 + 1).collect();
    let mut york = Vec::with_capacity(x.len() * rho.len());
    let mut energy = Vec::with_capacity(x.len() * rho.len());
    for &p in &rho {
        for &q in &x {
            let r = (q * q + p * p).sqrt();
            let df = warp_shape_d(r, sigma);
            if r < 1e-12 {
                york.push(0.0);
                energy.push(0.0);
                continue;
            }
            york.push(v * q / r * df);
            energy.push(-v * v * p * p / (32.0 * PI * r * r) * df * df);
        }
    }
    // E = −(v²/12) ∫ f′(r)² r² dr, from the angular integral ∫ sin²θ dΩ = 8π/3.
    let span = 1.0 + 40.0 / sigma;
    let lo = (1.0 - 40.0 / sigma).max(0.0);
    let f = |r: f64| warp_shape_d(r, sigma).powi(2) * r * r;
    let e1 = gauss_panels(f, lo, span, 64);
    let e2 = gauss_panels(f, lo, span, 128);
    let total = -v * v / 12.0 * e2;
    let err = ((e2 - e1) / e2).abs();
    let horizon = if v > 1.0 {
        let g = |r: f64| v * warp_shape(r, sigma) - 1.0;
        // f falls from ~1 at the centre to 0 outside; v f = 1 happens in the wall.
        brent(g, 0.0, 1.0 + 40.0 / sigma, 1e-12, 200).map(|r| (r, -r))
    } else {
        None
    };
    Ok(Warp {
        x,
        rho,
        york,
        energy,
        total_energy: total,
        total_energy_error: err,
        horizon,
    })
}

// ── Wormhole time machine ────────────────────────────────────────────────────────────────

pub struct TimeMachine {
    pub kin: Kin,
    /// Clock offset between the mouths after the trip, years: T (1 − 1/γ).
    pub offset_yr: f64,
    /// offset − separation: how far into the past a traveller can arrive (≤ 0: no time machine).
    pub reach_back_yr: f64,
    /// Lab time after which closed timelike curves exist, years (None if never).
    pub chronology_horizon_yr: Option<f64>,
    /// Worldline of the moving mouth: lab time, position (ly), its own clock (yr).
    pub t: Vec<f64>,
    pub x: Vec<f64>,
    pub tau: Vec<f64>,
}

/// Mouth A sits at x = 0. Mouth B starts at x = separation, flies out at β and returns,
/// taking `trip_yr` of lab time. Through the (short) throat the mouths' own clocks agree.
pub fn time_machine(beta: f64, trip_yr: f64, separation_ly: f64, n: usize) -> Res<TimeMachine> {
    let kin = Kin::from_beta(beta)?;
    if !(trip_yr > 0.0 && trip_yr <= 1e6) {
        return Err(Error::domain("Trip time must be in (0, 1e6] years"));
    }
    if !(0.0..=1e6).contains(&separation_ly) {
        return Err(Error::domain("Separation must be in [0, 1e6] light-years"));
    }
    let lag = -kin.rate.0.exp_m1(); // 1 − 1/γ without cancellation
    let offset = trip_yr * lag;
    let reach = offset - separation_ly;
    let mut t = Vec::with_capacity(n);
    let mut x = Vec::with_capacity(n);
    let mut tau = Vec::with_capacity(n);
    let end = trip_yr + 2.0 * separation_ly.max(trip_yr * 0.25);
    for s in linspace(0.0, end, n) {
        let (xs, ts) = if s <= trip_yr / 2.0 {
            (separation_ly + beta * s, s / kin.gamma)
        } else if s <= trip_yr {
            (separation_ly + beta * (trip_yr - s), s / kin.gamma)
        } else {
            (separation_ly, trip_yr / kin.gamma + (s - trip_yr))
        };
        t.push(s);
        x.push(xs);
        tau.push(ts);
    }
    // Once B is home, a signal sent from A at lab time t reaches B at t + D, passes through to
    // A's clock reading t + D − offset: a closed loop exists from the return on, if offset > D.
    let horizon = (reach > 0.0).then_some(trip_yr);
    Ok(TimeMachine {
        kin,
        offset_yr: offset,
        reach_back_yr: reach,
        chronology_horizon_yr: horizon,
        t,
        x,
        tau,
    })
}

/// Ellis wormhole embedding: areal radius r(l) = √(l² + b²) and height z = b·asinh(l/b).
pub fn ellis_embedding(n: usize, extent: f64) -> (Vec<f64>, Vec<f64>, Vec<f64>) {
    let l: Vec<f64> = linspace(-extent, extent, n).collect();
    let r = l.iter().map(|&l| (l * l + 1.0).sqrt()).collect();
    let z = l.iter().map(|&l| l.asinh()).collect();
    (l, r, z)
}

// ── Hawking and Unruh ────────────────────────────────────────────────────────────────────

pub struct Hawking {
    pub mass_kg: f64,
    pub temperature_k: f64,
    pub lifetime_s: f64,
    pub luminosity_w: f64,
    /// κ = c⁴/(4GM), m/s²; the Unruh temperature at this acceleration equals T_H.
    pub surface_gravity: f64,
    pub horizon_m: f64,
}

pub fn hawking(mass_kg: f64) -> Res<Hawking> {
    if !(mass_kg > 0.0 && mass_kg < 1e55) {
        return Err(Error::domain("Mass must be in (0, 1e55) kg"));
    }
    let gm = G * mass_kg;
    Ok(Hawking {
        mass_kg,
        temperature_k: HBAR * C2 * C / (8.0 * PI * gm * K_B),
        lifetime_s: 5120.0 * PI * gm * gm * mass_kg / (HBAR * C2 * C2),
        luminosity_w: HBAR * C2 * C2 * C2 / (15360.0 * PI * gm * gm),
        surface_gravity: C2 * C2 / (4.0 * gm),
        horizon_m: 2.0 * gm / C2,
    })
}

pub fn unruh(accel: f64) -> f64 {
    HBAR * accel / (2.0 * PI * C * K_B)
}

/// The mass whose Hawking temperature equals the CMB: lighter holes shrink today, heavier grow.
pub fn cmb_balance_mass() -> f64 {
    HBAR * C2 * C / (8.0 * PI * G * K_B * T_CMB)
}

/// The initial mass of a hole that finishes evaporating now (photons only).
pub fn evaporating_now_mass() -> f64 {
    (AGE_UNIVERSE * HBAR * C2 * C2 / (5120.0 * PI * G * G)).cbrt()
}

// ── Gravitational-wave chirp ─────────────────────────────────────────────────────────────

pub struct Chirp {
    pub chirp_mass_solar: f64,
    pub f_isco: f64,
    pub time_in_band_s: f64,
    pub cycles_in_band: f64,
    pub peak_strain: f64,
    /// Change of a 4 km detector arm at the peak strain, m.
    pub arm_change_m: f64,
    pub t: Vec<f64>,
    pub h_plus: Vec<f64>,
    pub freq: Vec<f64>,
}

pub fn chirp(m1: f64, m2: f64, f_low: f64, distance_mpc: f64, cycles: usize) -> Res<Chirp> {
    if !(m1 > 0.0 && m2 > 0.0 && m1 <= 1e10 && m2 <= 1e10) {
        return Err(Error::domain("Masses must be in (0, 1e10] M☉"));
    }
    if !(distance_mpc > 0.0) {
        return Err(Error::domain("Distance must be positive"));
    }
    let mt = m1 + m2;
    let mc = (m1 * m2).powf(0.6) / mt.powf(0.2);
    let ms = GM_SUN / (C2 * C); // one solar mass in seconds
    let mcs = mc * ms;
    let f_isco = 1.0 / (6f64.powf(1.5) * PI * mt * ms);
    if !(f_low > 0.0 && f_low < f_isco) {
        return Err(Error::domain(format!(
            "Lower frequency must be below the ISCO frequency, {f_isco:.4} Hz"
        )));
    }
    let tau_of = |f: f64| 5.0 / 256.0 * mcs.powf(-5.0 / 3.0) * (PI * f).powf(-8.0 / 3.0);
    let psi_of = |tau: f64| 2.0 * (tau / (5.0 * mcs)).powf(0.625);
    let f_of = |tau: f64| (5.0 / (256.0 * tau)).powf(0.375) * mcs.powf(-0.625) / PI;
    let d = distance_mpc * crate::consts::MPC;
    let h_of = |f: f64| 4.0 * C * mcs.powf(5.0 / 3.0) * (PI * f).powf(2.0 / 3.0) / d;
    let (tau_lo, tau_hi) = (tau_of(f_low), tau_of(f_isco));
    let (psi_lo, psi_hi) = (psi_of(tau_lo), psi_of(tau_hi));
    let total_cycles = (psi_lo - psi_hi) / (2.0 * PI);
    // Sample the last `cycles` cycles, 32 points per cycle, uniformly in phase.
    let shown = (cycles as f64).min(total_cycles);
    let n = ((shown * 32.0).ceil() as usize).clamp(16, 8192);
    let mut t = Vec::with_capacity(n);
    let mut h = Vec::with_capacity(n);
    let mut fr = Vec::with_capacity(n);
    for psi in linspace(psi_hi + shown * 2.0 * PI, psi_hi, n) {
        let tau = 5.0 * mcs * (psi / 2.0).powf(1.6);
        let f = f_of(tau);
        t.push(-(tau - tau_hi));
        h.push(h_of(f) * psi.cos());
        fr.push(f);
    }
    let peak = h_of(f_isco);
    Ok(Chirp {
        chirp_mass_solar: mc,
        f_isco,
        time_in_band_s: tau_lo - tau_hi,
        cycles_in_band: total_cycles,
        peak_strain: peak,
        arm_change_m: peak * 4000.0 / 2.0,
        t,
        h_plus: h,
        freq: fr,
    })
}

/// Mass grid for Hawking curves, kg.
pub fn mass_grid(n: usize) -> Vec<f64> {
    logspace(1e3, 1e42, n).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ppn_reproduces_gr_numbers() {
        let p = ppn(1.0, 1.0).unwrap();
        assert!(
            (p.deflection_arcsec - 1.7512).abs() < 2e-3,
            "{}",
            p.deflection_arcsec
        );
        assert!(
            (p.perihelion_arcsec_cy - 42.98).abs() < 0.02,
            "{}",
            p.perihelion_arcsec_cy
        );
        assert_eq!(p.nordtvedt_eta, 0.0);
        assert!(
            p.shapiro_us > 200.0 && p.shapiro_us < 300.0,
            "{}",
            p.shapiro_us
        );
        // Newtonian light (γ = 0) bends by half.
        let n = ppn(0.0, 1.0).unwrap();
        assert!((n.deflection_arcsec / p.deflection_arcsec - 0.5).abs() < 1e-12);
        // Brans–Dicke at ω = 40000 sits inside the Cassini bound.
        let g = brans_dicke_gamma(40_000.0).unwrap();
        assert!((g - 1.0).abs() < 2.5e-5);
    }

    #[test]
    fn warp_ship_is_inertial_and_energy_negative() {
        let w = alcubierre(2.0, 8.0, 64, 2.5).unwrap();
        // York time is odd in x: expansion behind, contraction ahead.
        let row = &w.york[(w.rho.len() / 3) * w.x.len()..][..w.x.len()];
        let n = row.len();
        for i in 0..n {
            assert!((row[i] + row[n - 1 - i]).abs() < 1e-9);
        }
        assert!(w.energy.iter().all(|&e| e <= 0.0));
        assert!(w.total_energy < 0.0 && w.total_energy_error < 1e-8);
        let (front, _) = w.horizon.unwrap();
        assert!((2.0 * warp_shape(front, 8.0) - 1.0).abs() < 1e-9);
        assert!(alcubierre(0.5, 8.0, 32, 2.5).unwrap().horizon.is_none());
        // E ∝ v².
        let w1 = alcubierre(1.0, 8.0, 16, 2.5).unwrap();
        assert!((w.total_energy / w1.total_energy - 4.0).abs() < 1e-9);
    }

    #[test]
    fn time_machine_offset_is_twin_lag() {
        let m = time_machine(0.8, 10.0, 1.0, 100).unwrap();
        assert!((m.offset_yr - 4.0).abs() < 1e-12);
        assert!((m.reach_back_yr - 3.0).abs() < 1e-12);
        assert_eq!(m.chronology_horizon_yr, Some(10.0));
        assert!(
            time_machine(0.1, 1.0, 1.0, 10)
                .unwrap()
                .chronology_horizon_yr
                .is_none()
        );
        // Tiny speeds keep their digits: lag ≈ β²/2.
        let s = time_machine(1e-6, 1.0, 0.0, 10).unwrap();
        assert!((s.offset_yr / 5e-13 - 1.0).abs() < 1e-6);
    }

    #[test]
    fn hawking_known_values() {
        let sun = hawking(GM_SUN / G).unwrap();
        assert!(
            (sun.temperature_k / 6.17e-8 - 1.0).abs() < 2e-3,
            "{}",
            sun.temperature_k
        );
        let kg = hawking(1.0).unwrap();
        assert!(
            (kg.lifetime_s / 8.41e-17 - 1.0).abs() < 2e-3,
            "{}",
            kg.lifetime_s
        );
        // The Unruh temperature at the surface gravity is the Hawking temperature.
        assert!((unruh(sun.surface_gravity) / sun.temperature_k - 1.0).abs() < 1e-12);
        let m = cmb_balance_mass();
        assert!((hawking(m).unwrap().temperature_k / T_CMB - 1.0).abs() < 1e-12);
        let now = evaporating_now_mass();
        assert!((hawking(now).unwrap().lifetime_s / AGE_UNIVERSE - 1.0).abs() < 1e-9);
    }

    #[test]
    fn chirp_gw150914_scale() {
        let c = chirp(36.0, 29.0, 20.0, 410.0, 30).unwrap();
        assert!(
            (c.chirp_mass_solar - 28.1).abs() < 0.2,
            "{}",
            c.chirp_mass_solar
        );
        assert!(c.f_isco > 60.0 && c.f_isco < 75.0, "{}", c.f_isco);
        assert!(
            c.peak_strain > 5e-22 && c.peak_strain < 5e-21,
            "{}",
            c.peak_strain
        );
        assert!(c.t.last().unwrap().abs() < 1e-12);
        assert!(c.freq.windows(2).all(|w| w[1] >= w[0]));
        assert!(chirp(1.4, 1.4, 1e4, 40.0, 30).is_err());
    }
}

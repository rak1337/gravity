//! Rotating black holes (Kerr), in units G = c = M = 1. Spin is passed both as a and as
//! ε = 1 - a so that near-extremal holes (ε ~ 1e-14, as for Interstellar's Gargantua) keep
//! their digits: every expression that cancels near a = 1 is rewritten to avoid it.

use crate::error::{Error, Res};
use crate::num::{Rate, brent};

#[derive(Clone, Copy, Debug)]
pub struct Spin {
    pub a: f64,
    /// 1 - |a|
    pub eps: f64,
}

impl Spin {
    pub fn new(a: f64) -> Res<Spin> {
        Spin::with_eps(a.signum() * 1.0f64.min(a.abs()), 1.0 - a.abs())
    }
    /// For near-extremal spins: |a| = 1 - eps, with the sign of `sign`.
    pub fn with_eps(sign: f64, eps: f64) -> Res<Spin> {
        if !(eps > 0.0 && eps <= 1.0) {
            return Err(Error::domain(
                "Spin must satisfy |a| < M (naked singularities are not modelled)",
            ));
        }
        let a = if sign < 0.0 { -(1.0 - eps) } else { 1.0 - eps };
        Ok(Spin { a, eps })
    }
    /// 1 - a², exact for tiny ε.
    pub fn one_minus_a2(self) -> f64 {
        self.eps * (2.0 - self.eps)
    }
}

/// Outer and inner horizons r± = 1 ± sqrt(1 - a²).
pub fn horizons(s: Spin) -> (f64, f64) {
    let q = s.one_minus_a2().sqrt();
    (1.0 + q, 1.0 - q)
}

/// Outer boundary of the ergoregion at polar angle θ.
pub fn ergosphere(s: Spin, theta: f64) -> f64 {
    1.0 + (1.0 - s.a * s.a * theta.cos().powi(2)).sqrt()
}

/// Innermost stable circular orbit in the equatorial plane.
/// Prograde orbits are solved from s⁴ - 6s² + 8as - 3a² = 0 (s = √r) written around s = 1,
/// which is exact near a = 1; retrograde orbits use Bardeen–Press–Teukolsky directly.
pub fn isco(s: Spin, prograde: bool) -> f64 {
    let a = s.a.abs();
    let pro = if s.a >= 0.0 { prograde } else { !prograde };
    if pro {
        let e = s.eps;
        // With s = 1 + σ, a = 1 - ε: σ³(4 + σ) - 2ε - 8εσ - 3ε² = 0.
        // Solved in units of σ0 = (ε/2)^{1/3}, the small-ε root, so tolerance is relative.
        let s0 = (0.5 * e).cbrt();
        let g = |x: f64| {
            let sig = s0 * x;
            (sig.powi(3) * (4.0 + sig) - 2.0 * e - 8.0 * e * sig - 3.0 * e * e) / (s0 * s0 * s0)
        };
        let x =
            brent(g, 0.25, (2.0 / s0).min(4.0), 1e-16, 400).unwrap_or(1.449_489_742_783_178 / s0);
        let sig = s0 * x;
        (1.0 + sig) * (1.0 + sig)
    } else {
        let z1 = 1.0 + s.one_minus_a2().cbrt() * ((1.0 + a).cbrt() + (1.0 - a).cbrt());
        let z2 = (3.0 * a * a + z1 * z1).sqrt();
        3.0 + z2 + ((3.0 - z1) * (3.0 + z1 + 2.0 * z2)).sqrt()
    }
}

/// Radius of the equatorial circular photon orbit.
pub fn photon_orbit(s: Spin, prograde: bool) -> f64 {
    let a = if prograde { s.a } else { -s.a };
    2.0 * (1.0 + ((2.0 / 3.0) * (-a).acos()).cos())
}

/// ln(dτ/dt) for an equatorial circular geodesic at radius r.
/// dτ/dt = r^{3/4} sqrt(r^{3/2} - 3 r^{1/2} + 2a) / (r^{3/2} + a), with a signed by direction.
pub fn circular_rate(s: Spin, r: f64, prograde: bool) -> Res<Rate> {
    let a = if prograde { s.a } else { -s.a };
    let sq = r.sqrt();
    // r^{3/2} - 3 r^{1/2} + 2a = (s-1)²(s+2) - 2(1-a), with s = √r; exact near s = 1, a = 1.
    let sm1 = (r - 1.0) / (1.0 + sq);
    let one_minus_a = if a >= 0.0 { s.eps } else { 1.0 - a };
    let f = sm1 * sm1 * (sq + 2.0) - 2.0 * one_minus_a;
    if !(f > 0.0) {
        return Err(Error::domain("No circular timelike orbit at this radius"));
    }
    Ok(Rate(0.75 * r.ln() + 0.5 * f.ln() - (r * sq + a).ln()))
}

fn sigma(r: f64, a: f64, th: f64) -> f64 {
    r * r + a * a * th.cos().powi(2)
}
fn delta(r: f64, s: Spin) -> f64 {
    // r² - 2r + a² = (r - 1)² - (1 - a²)
    (r - 1.0) * (r - 1.0) - s.one_minus_a2()
}
fn big_a(r: f64, s: Spin, th: f64) -> f64 {
    let a2 = s.a * s.a;
    (r * r + a2).powi(2) - a2 * delta(r, s) * th.sin().powi(2)
}

/// Zero-angular-momentum observer (locally non-rotating frame): lapse α = sqrt(ΣΔ/A).
pub fn zamo_rate(s: Spin, r: f64, theta: f64) -> Res<Rate> {
    let d = delta(r, s);
    if !(d > 0.0) {
        return Err(Error::domain("ZAMOs exist only outside the outer horizon"));
    }
    Ok(Rate(
        0.5 * (sigma(r, s.a, theta) * d / big_a(r, s, theta)).ln(),
    ))
}

/// Static observer (not rotating relative to the distant stars): sqrt(1 - 2r/Σ).
/// Impossible inside the ergosphere, where frame dragging forbids standing still.
pub fn static_rate(s: Spin, r: f64, theta: f64) -> Res<Rate> {
    let x = 2.0 * r / sigma(r, s.a, theta);
    if !(x < 1.0) {
        return Err(Error::domain(
            "Static observers cannot exist inside the ergosphere",
        ));
    }
    Ok(Rate::sqrt_one_minus(x))
}

/// Frame-dragging angular velocity ω = 2ar / A (in units of c³/GM).
pub fn frame_dragging(s: Spin, r: f64, theta: f64) -> f64 {
    2.0 * s.a * r / big_a(r, s, theta)
}

/// Keplerian angular velocity of an equatorial circular orbit, Ω = ±1/(r^{3/2} ± a).
pub fn orbital_omega(s: Spin, r: f64, prograde: bool) -> f64 {
    let a = if prograde { s.a } else { -s.a };
    let w = 1.0 / (r.powf(1.5) + a);
    if prograde { w } else { -w }
}

/// Finds 1 - a for which a prograde ISCO clock runs at `target` (dτ/dt).
/// This is how one reproduces Miller's planet: 1 hour there for 7 years far away.
pub fn spin_for_isco_rate(target: f64) -> Res<f64> {
    if !(target > 0.0 && target < 0.5f64.sqrt()) {
        return Err(Error::domain(
            "An ISCO clock runs between 0 and 1/√2 of a distant clock",
        ));
    }
    let f = |le: f64| {
        let s = Spin::with_eps(1.0, le.exp()).unwrap();
        circular_rate(s, isco(s, true), true)
            .map(|r| r.0 - target.ln())
            .unwrap_or(f64::NAN)
    };
    let le = // Below ε ≈ 1e-40 the ISCO radius 1 + 2(ε/2)^{1/3} rounds to 1 in f64.
    brent(f, (1e-40f64).ln(), -1e-12, 1e-14, 500)
        .ok_or_else(|| Error::domain("No spin reaches that rate"))?;
    Ok(le.exp())
}

/// Finds the prograde circular-orbit radius at which the clock runs at `target`.
pub fn radius_for_rate(s: Spin, target: f64) -> Res<f64> {
    let r_in = photon_orbit(s, true) * (1.0 + 1e-12);
    let f = |r: f64| {
        circular_rate(s, r, true)
            .map(|x| x.0 - target.ln())
            .unwrap_or(-1e300)
    };
    brent(f, r_in, 1e12, 1e-15, 500)
        .ok_or_else(|| Error::domain("No circular orbit runs at that rate"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn schwarzschild_limit() {
        let s = Spin::new(0.0).unwrap();
        assert!((isco(s, true) - 6.0).abs() < 1e-12);
        assert!((isco(s, false) - 6.0).abs() < 1e-12);
        assert!((photon_orbit(s, true) - 3.0).abs() < 1e-12);
        assert_eq!(horizons(s).0, 2.0);
        let r = circular_rate(s, 6.0, true).unwrap();
        assert!((r.value() - 0.5f64.sqrt()).abs() < 1e-14);
    }

    #[test]
    fn extremal_limits() {
        let s = Spin::with_eps(1.0, 1e-15).unwrap();
        assert!((isco(s, true) - 1.0).abs() < 1e-3);
        assert!((isco(s, false) - 9.0).abs() < 1e-6);
        assert!((photon_orbit(s, false) - 4.0).abs() < 1e-6);
    }

    #[test]
    fn isco_matches_bardeen_at_moderate_spin() {
        let s = Spin::new(0.7).unwrap();
        let a: f64 = 0.7;
        let z1 = 1.0 + (1.0 - a * a).cbrt() * ((1.0 + a).cbrt() + (1.0 - a).cbrt());
        let z2 = (3.0 * a * a + z1 * z1).sqrt();
        let bpt = 3.0 + z2 - ((3.0 - z1) * (3.0 + z1 + 2.0 * z2)).sqrt();
        assert!((isco(s, true) - bpt).abs() < 1e-12);
    }

    #[test]
    fn zamo_and_static_agree_without_spin() {
        let s = Spin::new(0.0).unwrap();
        let a = zamo_rate(s, 10.0, 1.0).unwrap();
        let b = static_rate(s, 10.0, 1.0).unwrap();
        assert!((a.0 - b.0).abs() < 1e-15);
        assert!(static_rate(Spin::new(0.9).unwrap(), 1.9, std::f64::consts::FRAC_PI_2).is_err());
    }

    #[test]
    fn millers_planet() {
        // One hour on Miller's planet is seven years on Earth: dτ/dt = 1/61362.
        let target = 3600.0 / (7.0 * 365.25 * 86400.0);
        let eps = spin_for_isco_rate(target).unwrap();
        assert!(eps > 1e-18 && eps < 1e-10, "{eps}");
        let s = Spin::with_eps(1.0, eps).unwrap();
        let rate = circular_rate(s, isco(s, true), true).unwrap().value();
        assert!((rate / target - 1.0).abs() < 1e-8);
    }
}

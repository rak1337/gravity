//! Rotating black holes (Kerr), in units G = c = M = 1. Spin is passed both as a and as
//! ε = 1 - a so that near-extremal holes (ε ~ 1e-14, as for Interstellar's Gargantua) keep
//! their digits: every expression that cancels near a = 1 is rewritten to avoid it.

use crate::error::{Error, Res};
use crate::num::{Rate, brent, gauss16};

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

/// The boundary of the shadow (the critical curve) seen by a distant observer at inclination
/// `inc` (radians from the spin axis), from Bardeen's spherical photon orbits. Points are in
/// units of M on the observer's sky: α across, β along the projected spin axis.
pub struct Shadow {
    pub alpha: Vec<f64>,
    pub beta: Vec<f64>,
    /// Horizontal extent (max α - min α).
    pub width: f64,
    /// Vertical extent (2 max β).
    pub height: f64,
    /// Horizontal displacement of the curve's centre from the line of sight.
    pub shift: f64,
    /// Diameter of the circle with the same area.
    pub area_diameter: f64,
}

fn critical(a: f64, r: f64, inc: f64) -> (f64, f64) {
    let xi = (r * r * (3.0 - r) - a * a * (r + 1.0)) / (a * (r - 1.0));
    let eta = r.powi(3) * (4.0 * a * a - r * (r - 3.0).powi(2)) / (a * a * (r - 1.0).powi(2));
    let (si, ci) = inc.sin_cos();
    (
        -xi / si,
        eta + a * a * ci * ci - xi * xi * ci * ci / (si * si),
    )
}

pub fn shadow(s: Spin, inc: f64, n: usize) -> Res<Shadow> {
    // Sizes come from a dense outline so they do not depend on how many points were asked for.
    let dense = shadow_points(s, inc, 1500)?;
    let pts = shadow_points(s, inc, n)?;
    Ok(Shadow {
        alpha: pts.alpha,
        beta: pts.beta,
        ..dense
    })
}

fn shadow_points(s: Spin, inc: f64, n: usize) -> Res<Shadow> {
    if !(inc > 0.0 && inc < std::f64::consts::PI) {
        return Err(Error::domain(
            "Inclination must lie strictly between 0° and 180°",
        ));
    }
    let n = n.max(8);
    let mut alpha = Vec::with_capacity(2 * n);
    let mut beta = Vec::with_capacity(2 * n);
    if s.a.abs() < 1e-5 {
        // The Bardeen form divides by a; below 1e-5 the curve is the Schwarzschild circle to
        // better than 1e-9.
        let rc = 27f64.sqrt();
        for k in 0..2 * n {
            let t = std::f64::consts::TAU * k as f64 / (2 * n) as f64;
            alpha.push(rc * t.cos());
            beta.push(rc * t.sin());
        }
    } else {
        let (p1, p2) = (photon_orbit(s, true), photon_orbit(s, false));
        let (lo, hi) = (p1.min(p2), p1.max(p2));
        let b2 = |r: f64| critical(s.a, r, inc).1;
        // The visible orbits form one interval of r where β² ≥ 0; find its ends.
        let m = 20_000;
        let grid: Vec<f64> = (0..=m)
            .map(|i| lo + (hi - lo) * i as f64 / m as f64)
            .collect();
        let first = grid.iter().position(|&r| b2(r) >= 0.0);
        let last = grid.iter().rposition(|&r| b2(r) >= 0.0);
        let (Some(i0), Some(i1)) = (first, last) else {
            return Err(Error::domain(
                "No photon orbit is visible at this inclination",
            ));
        };
        let refine = |inside: f64, outside: f64| {
            if b2(outside) >= 0.0 {
                outside
            } else {
                brent(b2, inside, outside, 1e-15, 200).unwrap_or(inside)
            }
        };
        let r0 = if i0 == 0 {
            lo
        } else {
            refine(grid[i0], grid[i0 - 1])
        };
        let r1 = if i1 == m {
            hi
        } else {
            refine(grid[i1], grid[i1 + 1])
        };
        let mut upper = Vec::with_capacity(n);
        for k in 0..n {
            // Cosine spacing crowds samples at the ends, where β turns fastest.
            let u = 0.5 * (1.0 - (std::f64::consts::PI * k as f64 / (n - 1) as f64).cos());
            let (al, bb) = critical(s.a, r0 + (r1 - r0) * u, inc);
            upper.push((al, bb.max(0.0).sqrt()));
        }
        for &(al, bb) in &upper {
            alpha.push(al);
            beta.push(bb);
        }
        for &(al, bb) in upper.iter().rev() {
            alpha.push(al);
            beta.push(-bb);
        }
    }
    let amin = alpha.iter().copied().fold(f64::INFINITY, f64::min);
    let amax = alpha.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    let height = 2.0 * beta.iter().copied().fold(0.0, f64::max);
    // Shoelace area of the closed polygon.
    let k = alpha.len();
    let area = 0.5
        * (0..k)
            .map(|i| alpha[i] * beta[(i + 1) % k] - alpha[(i + 1) % k] * beta[i])
            .sum::<f64>()
            .abs();
    Ok(Shadow {
        width: amax - amin,
        height,
        shift: 0.5 * (amax + amin),
        area_diameter: 2.0 * (area / std::f64::consts::PI).sqrt(),
        alpha,
        beta,
    })
}

/// One sample of a plunge from rest at infinity (E = 1, L = 0) in the equatorial plane.
pub struct FallPoint {
    pub r: f64,
    /// Proper time since leaving `r_start`.
    pub tau: f64,
    /// Boyer–Lindquist coordinate time since leaving `r_start` (diverges at the horizon).
    pub t: f64,
    /// Azimuth swept by frame dragging, radians.
    pub phi: f64,
    /// dτ/dt along the fall.
    pub rate: f64,
    /// Speed relative to the local ZAMO, as a fraction of c: v = sqrt(1 - α²).
    pub v_zamo: f64,
}

/// r² dr/dτ = -sqrt(R), with R = 2r(r² + a²) for E = 1, L = 0, Q = 0.
fn fall_sqrt_r(a: f64, r: f64) -> f64 {
    (2.0 * r * (r * r + a * a)).sqrt()
}

/// Proper time to fall from `r1` to `r0` (r1 > r0 ≥ 0). Finite through both horizons.
pub fn fall_tau(s: Spin, r1: f64, r0: f64) -> f64 {
    // With r = x², dτ = 2x⁵ dx / sqrt(2x²(x⁴ + a²)) = sqrt(2) x⁴ / sqrt(x⁴ + a²) dx: smooth to 0.
    let a2 = s.a * s.a;
    let f = |x: f64| {
        let x4 = x.powi(4);
        2f64.sqrt() * x4 / (x4 + a2).sqrt()
    };
    let (x0, x1) = (r0.max(0.0).sqrt(), r1.sqrt());
    let n = 64;
    let h = (x1 - x0) / n as f64;
    (0..n)
        .map(|i| gauss16(f, x0 + i as f64 * h, x0 + (i + 1) as f64 * h))
        .sum()
}

pub fn infall(s: Spin, r_start: f64, n: usize) -> Res<Vec<FallPoint>> {
    let (rp, _) = horizons(s);
    if !(r_start > rp * 1.001) {
        return Err(Error::domain("Start the fall outside the horizon"));
    }
    let a = s.a;
    let a2 = a * a;
    // Sample in u = ln(r - r₊), down to r - r₊ = 1e-9 r₊, where t has grown by ~ 20 M.
    let (u1, u0) = ((r_start - rp).ln(), (1e-9 * rp).ln());
    let r_of = |u: f64| rp + u.exp();
    // d/du of (t, φ, τ), with dr/du = e^u.
    let dt = |u: f64| {
        let r = r_of(u);
        let d = delta(r, s);
        ((r * r + a2).powi(2) / d - a2) / fall_sqrt_r(a, r) * u.exp()
    };
    let dphi = |u: f64| {
        let r = r_of(u);
        2.0 * a * r / delta(r, s) / fall_sqrt_r(a, r) * u.exp()
    };
    let mut out = Vec::with_capacity(n);
    let (mut t, mut phi) = (0.0, 0.0);
    let mut prev = u1;
    for k in 0..n {
        let u = u1 + (u0 - u1) * k as f64 / (n - 1) as f64;
        if k > 0 {
            t += gauss16(dt, u, prev);
            phi += gauss16(dphi, u, prev);
        }
        prev = u;
        let r = r_of(u);
        let d = delta(r, s);
        let rate = r * r / ((r * r + a2).powi(2) / d - a2);
        let alpha2 = (r * r * d / big_a(r, s, std::f64::consts::FRAC_PI_2)).clamp(0.0, 1.0);
        out.push(FallPoint {
            r,
            tau: fall_tau(s, r_start, r),
            t,
            phi,
            rate,
            v_zamo: (1.0 - alpha2).sqrt(),
        });
    }
    Ok(out)
}

/// Specific energy E, angular momentum L and angular velocity Ω of a prograde equatorial
/// circular geodesic (Bardeen, Press & Teukolsky 1972). None inside the photon orbit.
pub fn circular_orbit(s: Spin, r: f64) -> Option<(f64, f64, f64)> {
    let a = s.a;
    let sq = r.sqrt();
    let sm1 = (r - 1.0) / (1.0 + sq);
    let f = sm1 * sm1 * (sq + 2.0) - 2.0 * s.eps;
    if !(f > 0.0) {
        return None;
    }
    let den = r.powf(0.75) * f.sqrt();
    let e = (r * sq - 2.0 * sq + a) / den;
    let l = (r * r - 2.0 * a * sq + a * a) / den;
    Some((e, l, 1.0 / (r * sq + a)))
}

/// A Novikov–Thorne thin disk: flux radiated from each face, per unit area in the gas frame,
/// in units of Ṁ/M² (G = c = 1), from the inner edge at the prograde ISCO.
pub struct Disk {
    pub r_in: f64,
    /// 1 - E(ISCO): the fraction of rest mass radiated to infinity.
    pub efficiency: f64,
    pub r: Vec<f64>,
    pub flux: Vec<f64>,
    pub r_peak: f64,
    pub flux_peak: f64,
    /// Radius inside which half the light reaching infinity is emitted.
    pub r_half: f64,
}

/// Page & Thorne (1974): F(r) = -Ṁ/(4π√-g) · Ω'/(E - ΩL)² · ∫_{r_in}^{r} (E - ΩL) L' dr,
/// with √-g = r in the equatorial plane. The integral runs in ln r with Gauss–Legendre panels
/// and L' is taken by central differences, which is smooth everywhere outside the ISCO.
pub fn disk(s: Spin, r_out: f64, n: usize) -> Res<Disk> {
    if s.a < 0.0 {
        return Err(Error::domain(
            "The disk model assumes gas orbiting with the spin (a ≥ 0)",
        ));
    }
    let r_in = isco(s, true);
    if !(r_out > r_in * 1.01) {
        return Err(Error::domain("`r_out` must lie outside the ISCO"));
    }
    let orbit = |r: f64| circular_orbit(s, r).unwrap_or((f64::NAN, f64::NAN, f64::NAN));
    let l_of = |r: f64| orbit(r).1;
    let dl = |r: f64| {
        let h = 1e-5 * r;
        (l_of(r + h) - l_of(r - h)) / (2.0 * h)
    };
    // integrand in u = ln r
    let inner = |u: f64| {
        let r = u.exp();
        let (e, l, w) = orbit(r);
        (e - w * l) * dl(r) * r
    };
    let flux_at = |r: f64, integral: f64| {
        let (e, l, w) = orbit(r);
        let dw = -1.5 * r.sqrt() / (r * r.sqrt() + s.a).powi(2);
        -dw / (e - w * l).powi(2) * integral / (4.0 * std::f64::consts::PI * r)
    };
    let e_in = orbit(r_in).0;
    let efficiency = 1.0 - e_in;

    // Fine grid out to far beyond r_out for the luminosity, then sample the asked range.
    let far = (r_out * 50.0).max(1e5);
    let m = 4000;
    let us: Vec<f64> = linspace_ln(r_in, far, m);
    let mut cum = vec![0.0; m];
    let mut lum = vec![0.0; m];
    for i in 1..m {
        cum[i] = cum[i - 1] + gauss16(inner, us[i - 1], us[i]);
    }
    // dL∞/dr = 4π r F E (both faces, energy at infinity); integrate with the trapezoid rule in u.
    let dlum = |i: usize| {
        let r = us[i].exp();
        4.0 * std::f64::consts::PI * r * flux_at(r, cum[i]) * orbit(r).0 * r
    };
    let mut prev = 0.0;
    for i in 1..m {
        let cur = dlum(i);
        lum[i] = lum[i - 1] + 0.5 * (prev + cur) * (us[i] - us[i - 1]);
        prev = cur;
    }
    let total = efficiency; // the tail beyond `far` is a few parts in 10⁵
    let half = lum.iter().position(|&x| x >= 0.5 * total).unwrap_or(m - 1);
    let r_half = us[half].exp();

    let (mut r_peak, mut flux_peak) = (r_in, 0.0);
    for i in 1..m {
        let r = us[i].exp();
        let f = flux_at(r, cum[i]);
        if f > flux_peak {
            flux_peak = f;
            r_peak = r;
        }
    }
    let mut r = Vec::with_capacity(n);
    let mut flux = Vec::with_capacity(n);
    for x in linspace_ln(r_in, r_out, n.max(2)) {
        let rr = x.exp();
        // cumulative integral by interpolation on the fine grid, then corrected by one panel
        let k = us.partition_point(|&u| u <= x).clamp(1, m - 1) - 1;
        let integral = cum[k] + gauss16(inner, us[k], x);
        r.push(rr);
        flux.push(if rr <= r_in {
            0.0
        } else {
            flux_at(rr, integral)
        });
    }
    Ok(Disk {
        r_in,
        efficiency,
        r,
        flux,
        r_peak,
        flux_peak,
        r_half,
    })
}

/// `n` points evenly spaced in ln r, returned as ln r.
fn linspace_ln(a: f64, b: f64, n: usize) -> Vec<f64> {
    let (la, lb) = (a.ln(), b.ln());
    (0..n)
        .map(|i| la + (lb - la) * i as f64 / (n - 1) as f64)
        .collect()
}

/// Total luminosity at infinity per unit Ṁ, integrated directly; must equal the efficiency.
#[cfg(test)]
fn disk_luminosity(s: Spin) -> f64 {
    let d = disk(s, 1e7, 60_000).unwrap();
    let mut sum = 0.0;
    for i in 1..d.r.len() {
        let f = |k: usize| {
            let r = d.r[k];
            4.0 * std::f64::consts::PI * r * d.flux[k] * circular_orbit(s, r).unwrap().0 * r
        };
        sum += 0.5 * (f(i - 1) + f(i)) * (d.r[i].ln() - d.r[i - 1].ln());
    }
    sum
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

    #[test]
    fn schwarzschild_shadow_is_a_circle() {
        let sh = shadow(Spin::new(0.0).unwrap(), 1.0, 64).unwrap();
        let d = 2.0 * 27f64.sqrt();
        assert!((sh.width - d).abs() < 1e-12 && (sh.height - d).abs() < 1e-12);
        // Small but non-zero spin goes through the Bardeen branch and must agree.
        let sh = shadow(Spin::new(1e-3).unwrap(), 1.2, 400).unwrap();
        assert!(
            (sh.area_diameter / d - 1.0).abs() < 1e-4,
            "{}",
            sh.area_diameter
        );
        assert!((sh.height / d - 1.0).abs() < 1e-4);
    }

    #[test]
    fn spinning_shadow_shifts_and_flattens() {
        let i = std::f64::consts::FRAC_PI_2;
        let p = shadow(Spin::new(0.9).unwrap(), i, 300).unwrap();
        let m = shadow(Spin::new(-0.9).unwrap(), i, 300).unwrap();
        assert!(p.shift.abs() > 0.5, "{}", p.shift);
        assert!((p.shift + m.shift).abs() < 1e-9);
        assert!(p.width < p.height);
        // Edge-on, the equatorial photon orbits sit on β = 0 with α = -ξ(r_ph).
        let r = photon_orbit(Spin::new(0.9).unwrap(), true);
        let xi = (r * r * (3.0 - r) - 0.81 * (r + 1.0)) / (0.9 * (r - 1.0));
        let amin = p.alpha.iter().copied().fold(f64::INFINITY, f64::min);
        let amax = p.alpha.iter().copied().fold(f64::NEG_INFINITY, f64::max);
        assert!((amin + xi).abs() < 1e-9 || (amax + xi).abs() < 1e-9);
    }

    #[test]
    fn schwarzschild_plunge_proper_time() {
        // dr/dτ = -sqrt(2/r): τ = (√2/3)(r₁^{3/2} - r₀^{3/2}).
        let s = Spin::new(0.0).unwrap();
        let exact = |r1: f64, r0: f64| 2f64.sqrt() / 3.0 * (r1.powf(1.5) - r0.powf(1.5));
        assert!((fall_tau(s, 10.0, 2.0) - exact(10.0, 2.0)).abs() < 1e-12);
        assert!((fall_tau(s, 10.0, 0.0) - exact(10.0, 0.0)).abs() < 1e-12);
        let pts = infall(s, 10.0, 200).unwrap();
        let last = pts.last().unwrap();
        assert!((last.tau - exact(10.0, last.r)).abs() < 1e-10);
        // The coordinate time diverges logarithmically: t ≈ -2 ln(r - 2) + const.
        assert!(last.t > 40.0, "{}", last.t);
        // At rest at infinity, the local speed is the Newtonian escape speed sqrt(2/r).
        assert!((pts[0].v_zamo - 0.2f64.sqrt()).abs() < 1e-12);
        assert!(last.v_zamo > 0.9999);
    }

    #[test]
    fn plunge_is_dragged_by_spin() {
        let pts = infall(Spin::new(0.9).unwrap(), 20.0, 120).unwrap();
        assert!(pts.last().unwrap().phi > 1.0);
        assert!(
            pts.windows(2)
                .all(|w| w[1].tau > w[0].tau && w[1].t > w[0].t)
        );
    }
    #[test]
    fn novikov_thorne_efficiency_and_energy_balance() {
        // η = 1 - √(8/9) for Schwarzschild; ≈ 0.321 at Thorne's limit a = 0.998.
        let d0 = disk(Spin::new(0.0).unwrap(), 100.0, 50).unwrap();
        assert!((d0.efficiency - (1.0 - (8.0f64 / 9.0).sqrt())).abs() < 1e-12);
        let d1 = disk(Spin::new(0.998).unwrap(), 100.0, 50).unwrap();
        assert!((d1.efficiency - 0.3209).abs() < 5e-4, "{}", d1.efficiency);
        // The light the disk sends to infinity adds up to η Ṁ.
        for a in [0.0, 0.5, 0.9] {
            let s = Spin::new(a).unwrap();
            let l = disk_luminosity(s);
            let e = disk(s, 100.0, 10).unwrap().efficiency;
            assert!((l / e - 1.0).abs() < 2e-3, "a = {a}: {l} vs {e}");
        }
        // Schwarzschild peak flux sits near r ≈ 9.55 M; flux vanishes at the ISCO.
        assert!((d0.r_peak - 9.55).abs() < 0.1, "{}", d0.r_peak);
        assert_eq!(d0.flux[0], 0.0);
        assert!(d1.r_peak < d0.r_peak && d1.flux_peak > 10.0 * d0.flux_peak);
        // Schwarzschild has a closed form (Page & Thorne 1974):
        // F = 3/(8π) · [√r − √6 + (√3/2) ln((√r+√3)(√6−√3) / ((√r−√3)(√6+√3)))] / ((r − 3) r^{5/2}).
        let d = disk(Spin::new(0.0).unwrap(), 1e4, 40).unwrap();
        let (r3, r6) = (3f64.sqrt(), 6f64.sqrt());
        for (r, f) in d.r.iter().zip(&d.flux).skip(1) {
            let x = r.sqrt();
            let exact = 3.0 / (8.0 * std::f64::consts::PI)
                * (x - r6 + 0.5 * r3 * ((x + r3) * (r6 - r3) / ((x - r3) * (r6 + r3))).ln())
                / ((r - 3.0) * r.powf(2.5));
            assert!((f / exact - 1.0).abs() < 1e-6, "r = {r}: {f} vs {exact}");
        }
    }
}

//! Equatorial geodesics of the Schwarzschild metric, integrated with an adaptive
//! Dormand–Prince 5(4) scheme. Units: G = c = M = 1 (lengths and times in GM/c² and GM/c³).
//!
//! The state is (t, r, φ, ṙ) with proper time τ (or an affine parameter for light) as the
//! independent variable; E and L are conserved, so the radial equation is second order:
//!   r̈ = -κ/r² + L²/r³ - 3L²/r⁴   (κ = 1 timelike, 0 null)
//!   φ̇ = L/r²,  ṫ = E/(1 - 2/r).
//! The first integral ṙ² = E² - (1 - 2/r)(κ + L²/r²) is reported as a drift check.

use crate::error::{Error, Res};

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    Timelike,
    Null,
}

#[derive(Clone, Copy, Debug)]
pub struct Start {
    pub r: f64,
    /// Local velocity components measured by the static observer at r (fractions of c).
    /// For light only the direction matters.
    pub beta_r: f64,
    pub beta_phi: f64,
}

#[derive(Clone, Copy, Debug)]
pub struct Sample {
    pub tau: f64,
    pub t: f64,
    pub r: f64,
    pub phi: f64,
}

#[derive(Clone, Debug)]
pub struct Path {
    pub energy: f64,
    pub ang_mom: f64,
    pub fate: &'static str,
    pub samples: Vec<Sample>,
    /// Azimuths of successive periapses, for measuring precession.
    pub periapses: Vec<(f64, f64)>,
    pub steps: usize,
    pub max_constraint_error: f64,
}

/// Conserved E, L from a local launch. Returns an error inside the horizon or for v ≥ c.
pub fn constants(kind: Kind, s: Start) -> Res<(f64, f64, f64)> {
    if !(s.r > 2.0) {
        return Err(Error::domain(
            "Launch radius must be outside the horizon (r > 2M)",
        ));
    }
    let lapse = (1.0 - 2.0 / s.r).sqrt();
    match kind {
        Kind::Timelike => {
            let b2 = s.beta_r * s.beta_r + s.beta_phi * s.beta_phi;
            if !(b2 < 1.0) {
                return Err(Error::domain("A massive particle must launch below c"));
            }
            let g = 1.0 / (1.0 - b2).sqrt();
            // u^t = γ / lapse, so E = (1-2/r) u^t = γ lapse; L = r γ β_φ; ṙ = γ β_r lapse.
            Ok((g * lapse, s.r * g * s.beta_phi, g * s.beta_r * lapse))
        }
        Kind::Null => {
            let n = (s.beta_r * s.beta_r + s.beta_phi * s.beta_phi).sqrt();
            if !(n > 0.0) {
                return Err(Error::invalid("Light needs a direction"));
            }
            let (br, bp) = (s.beta_r / n, s.beta_phi / n);
            // Normalise E = 1: photon frequency seen locally is 1/lapse.
            let e = 1.0;
            let local = e / lapse;
            Ok((e, s.r * local * bp, local * br * lapse))
        }
    }
}

/// E and L of the bound orbit with the given periapsis and apoapsis (in M).
pub fn bound_orbit(r_peri: f64, r_apo: f64) -> Res<(f64, f64)> {
    if !(r_peri > 4.0 && r_apo >= r_peri) {
        return Err(Error::domain("Bound orbits need 4M < periapsis ≤ apoapsis"));
    }
    let (r1, r2) = (r_peri, r_apo);
    let l2 = if (r2 - r1).abs() < 1e-12 * r1 {
        r1 * r1 / (r1 - 3.0)
    } else {
        (2.0 / r1 - 2.0 / r2) / ((1.0 - 2.0 / r1) / (r1 * r1) - (1.0 - 2.0 / r2) / (r2 * r2))
    };
    if !(l2 > 0.0) {
        return Err(Error::domain("No bound orbit with these turning points"));
    }
    let e2 = (1.0 - 2.0 / r1) * (1.0 + l2 / (r1 * r1));
    if r1 < 6.0 * (1.0 - 1e-9) && r1 == r2 {
        return Err(Error::domain("Circular orbits inside 6M are unstable"));
    }
    Ok((e2.sqrt(), l2.sqrt()))
}

#[derive(Clone, Copy)]
struct St([f64; 4]); // t, r, phi, rdot

fn deriv(kind: Kind, e: f64, l: f64, s: &St) -> St {
    let [_, r, _, rd] = s.0;
    let k = if kind == Kind::Timelike { 1.0 } else { 0.0 };
    let l2 = l * l;
    St([
        e / (1.0 - 2.0 / r),
        rd,
        l / (r * r),
        -k / (r * r) + l2 / (r * r * r) - 3.0 * l2 / (r * r * r * r),
    ])
}

fn axpy(s: &St, h: f64, ks: &[(f64, &St)]) -> St {
    let mut o = s.0;
    for (c, k) in ks {
        for (oi, ki) in o.iter_mut().zip(k.0) {
            *oi += h * c * ki;
        }
    }
    St(o)
}

pub struct Limits {
    pub max_tau: f64,
    pub r_max: f64,
    pub max_samples: usize,
    pub max_steps: usize,
    pub tol: f64,
}

/// Integrates a geodesic. `rdot0` and the sign of the initial radial motion come from
/// `constants` or the caller.
pub fn integrate(kind: Kind, e: f64, l: f64, r0: f64, rdot0: f64, lim: &Limits) -> Res<Path> {
    if !(lim.max_steps <= 2_000_000 && lim.max_samples <= 20_000) {
        return Err(Error::budget("Step or sample budget too large"));
    }
    let kappa = if kind == Kind::Timelike { 1.0 } else { 0.0 };
    let constraint =
        |r: f64, rd: f64| rd * rd - (e * e - (1.0 - 2.0 / r) * (kappa + l * l / (r * r)));
    let mut s = St([0.0, r0, 0.0, rdot0]);
    let mut tau = 0.0;
    let mut h = 1e-3 * r0.powf(1.5).clamp(1e-3, 1.0);
    let mut all = vec![Sample {
        tau,
        t: 0.0,
        r: r0,
        phi: 0.0,
    }];
    let mut periapses = Vec::new();
    let mut steps = 0;
    let mut fate = "bound";
    let mut maxerr: f64 = 0.0;
    // Dormand–Prince coefficients.
    const A: [[f64; 6]; 6] = [
        [1.0 / 5.0, 0.0, 0.0, 0.0, 0.0, 0.0],
        [3.0 / 40.0, 9.0 / 40.0, 0.0, 0.0, 0.0, 0.0],
        [44.0 / 45.0, -56.0 / 15.0, 32.0 / 9.0, 0.0, 0.0, 0.0],
        [
            19372.0 / 6561.0,
            -25360.0 / 2187.0,
            64448.0 / 6561.0,
            -212.0 / 729.0,
            0.0,
            0.0,
        ],
        [
            9017.0 / 3168.0,
            -355.0 / 33.0,
            46732.0 / 5247.0,
            49.0 / 176.0,
            -5103.0 / 18656.0,
            0.0,
        ],
        [
            35.0 / 384.0,
            0.0,
            500.0 / 1113.0,
            125.0 / 192.0,
            -2187.0 / 6784.0,
            11.0 / 84.0,
        ],
    ];
    const B4: [f64; 7] = [
        5179.0 / 57600.0,
        0.0,
        7571.0 / 16695.0,
        393.0 / 640.0,
        -92097.0 / 339200.0,
        187.0 / 2100.0,
        1.0 / 40.0,
    ];
    while tau < lim.max_tau {
        if steps >= lim.max_steps {
            fate = "budget";
            break;
        }
        steps += 1;
        let r = s.0[1];
        // Keep steps small near the hole and allow large ones far out.
        let hmax = 0.05 * r.powf(1.5).max(0.02 * (r - 2.0).max(1e-9));
        h = h.min(hmax).min(lim.max_tau - tau);
        let k1 = deriv(kind, e, l, &s);
        let k2 = deriv(kind, e, l, &axpy(&s, h, &[(A[0][0], &k1)]));
        let k3 = deriv(kind, e, l, &axpy(&s, h, &[(A[1][0], &k1), (A[1][1], &k2)]));
        let k4 = deriv(
            kind,
            e,
            l,
            &axpy(&s, h, &[(A[2][0], &k1), (A[2][1], &k2), (A[2][2], &k3)]),
        );
        let k5 = deriv(
            kind,
            e,
            l,
            &axpy(
                &s,
                h,
                &[
                    (A[3][0], &k1),
                    (A[3][1], &k2),
                    (A[3][2], &k3),
                    (A[3][3], &k4),
                ],
            ),
        );
        let k6 = deriv(
            kind,
            e,
            l,
            &axpy(
                &s,
                h,
                &[
                    (A[4][0], &k1),
                    (A[4][1], &k2),
                    (A[4][2], &k3),
                    (A[4][3], &k4),
                    (A[4][4], &k5),
                ],
            ),
        );
        let y5 = axpy(
            &s,
            h,
            &[
                (A[5][0], &k1),
                (A[5][2], &k3),
                (A[5][3], &k4),
                (A[5][4], &k5),
                (A[5][5], &k6),
            ],
        );
        if !(y5.0[1] > 2.0) || !y5.0.iter().all(|v| v.is_finite()) {
            if h < 1e-12 {
                fate = "captured";
                break;
            }
            h *= 0.25;
            continue;
        }
        let k7 = deriv(kind, e, l, &y5);
        let y4 = axpy(
            &s,
            h,
            &[
                (B4[0], &k1),
                (B4[2], &k3),
                (B4[3], &k4),
                (B4[4], &k5),
                (B4[5], &k6),
                (B4[6], &k7),
            ],
        );
        let mut err: f64 = 0.0;
        for i in 1..4 {
            let sc = lim.tol * (1.0 + y5.0[i].abs().max(s.0[i].abs()));
            err = err.max((y5.0[i] - y4.0[i]).abs() / sc);
        }
        if err > 1.0 {
            h *= (0.9 * err.powf(-0.2)).max(0.2);
            continue;
        }
        let (prev_rd, prev_phi, h_used) = (s.0[3], s.0[2], h);
        s = y5;
        tau += h;
        h *= (0.9 * err.max(1e-10).powf(-0.2)).min(5.0);
        if prev_rd < 0.0 && s.0[3] >= 0.0 {
            // ṙ is close to linear through a turning point, so interpolate the crossing.
            let f = prev_rd / (prev_rd - s.0[3]);
            periapses.push((tau - h_used * (1.0 - f), prev_phi + f * (s.0[2] - prev_phi)));
        }
        maxerr = maxerr.max(constraint(s.0[1], s.0[3]).abs() / (e * e).max(1e-300));
        all.push(Sample {
            tau,
            t: s.0[0],
            r: s.0[1],
            phi: s.0[2],
        });
        if s.0[1] < 2.0 + 1e-6 {
            fate = "captured";
            break;
        }
        if s.0[1] > lim.r_max {
            fate = "escaped";
            break;
        }
    }
    // Decimate to the sample budget, keeping the last point.
    let n = lim.max_samples.max(2);
    let samples = if all.len() > n {
        let stride = all.len() as f64 / (n - 1) as f64;
        let mut v: Vec<Sample> = (0..n - 1)
            .map(|i| all[(i as f64 * stride) as usize])
            .collect();
        v.push(*all.last().unwrap());
        v
    } else {
        all
    };
    Ok(Path {
        energy: e,
        ang_mom: l,
        fate,
        samples,
        periapses,
        steps,
        max_constraint_error: maxerr,
    })
}

/// Light-bending angle for a ray with impact parameter b > 3√3 M:
/// α = 2∫₀^{u₀} du / sqrt(1/b² - u² + 2u³) - π, with u = u₀(1 - t²) to remove the
/// endpoint singularity.
pub fn deflection(b: f64) -> Res<f64> {
    let bc = 27f64.sqrt();
    if !(b > bc) {
        return Err(Error::domain("Rays with b ≤ 3√3 M are captured"));
    }
    let f = |u: f64| 1.0 / (b * b) - u * u + 2.0 * u * u * u;
    let u0 = crate::num::brent(f, 0.0, 1.0 / 3.0, 1e-16, 300)
        .ok_or_else(|| Error::domain("No turning point"))?;
    // With 1/b² = u₀² - 2u₀³ and u = u₀(1 - t²) the integrand factors exactly to
    // 2 / sqrt((2 - t²) - 2u₀(3 - 3t² + t⁴)), free of cancellation and of the endpoint pole.
    let g = |t: f64| {
        let t2 = t * t;
        let q = (2.0 - t2) - 2.0 * u0 * (3.0 - 3.0 * t2 + t2 * t2);
        if q <= 0.0 { 0.0 } else { 2.0 / q.sqrt() }
    };
    // Near-critical rays wind many times; more panels near t = 0 keep accuracy.
    let n = if b - bc < 1e-2 { 256 } else { 48 };
    let mut s = 0.0;
    let split = [0.0, 0.01, 0.1, 1.0];
    for w in split.windows(2) {
        s += crate::num::gauss_panels(g, w[0], w[1], n / 3 + 1);
    }
    Ok(2.0 * s - std::f64::consts::PI)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lim(max_tau: f64) -> Limits {
        Limits {
            max_tau,
            r_max: 1e9,
            max_samples: 2000,
            max_steps: 2_000_000,
            tol: 1e-12,
        }
    }

    #[test]
    fn circular_orbit_stays_circular() {
        let r = 10.0;
        let (e, l) = bound_orbit(r, r).unwrap();
        let p = integrate(Kind::Timelike, e, l, r, 0.0, &lim(2000.0)).unwrap();
        for s in &p.samples {
            assert!((s.r - r).abs() < 1e-7, "{}", s.r);
        }
        // dτ/dt = sqrt(1 - 3/r).
        let last = p.samples.last().unwrap();
        assert!((last.tau / last.t - (1.0 - 3.0 / r).sqrt()).abs() < 1e-9);
    }

    #[test]
    fn perihelion_precession_weak_field() {
        // Δφ = 6πM / (a (1 - e²)) per orbit to leading order.
        let (rp, ra) = (400.0, 600.0);
        let (e, l) = bound_orbit(rp, ra).unwrap();
        // Start at periapsis moving outward.
        let p = integrate(
            Kind::Timelike,
            e,
            l,
            rp,
            0.0,
            &Limits {
                max_tau: 3.0e5,
                ..lim(0.0)
            },
        )
        .unwrap();
        assert!(p.periapses.len() >= 2);
        let (a, ecc) = ((rp + ra) / 2.0, (ra - rp) / (ra + rp));
        let expect = 6.0 * std::f64::consts::PI / (a * (1.0 - ecc * ecc));
        let d = p.periapses[1].1 - p.periapses[0].1 - 2.0 * std::f64::consts::PI;
        assert!((d / expect - 1.0).abs() < 0.02, "{d} vs {expect}");
        assert!(p.max_constraint_error < 1e-8, "{}", p.max_constraint_error);
    }

    #[test]
    fn radial_plunge_is_captured() {
        let (e, l, rd) = constants(
            Kind::Timelike,
            Start {
                r: 10.0,
                beta_r: -0.1,
                beta_phi: 0.0,
            },
        )
        .unwrap();
        let p = integrate(Kind::Timelike, e, l, 10.0, rd, &lim(1e4)).unwrap();
        assert_eq!(p.fate, "captured");
        // Proper time to fall stays finite (≈ 26 M) while coordinate time grows like
        // -2 ln(r - 2) and only diverges at the horizon itself.
        let last = p.samples.last().unwrap();
        assert!(last.tau < 60.0 && last.t > last.tau * 2.0);
    }

    #[test]
    fn light_bending_matches_einstein() {
        // Weak field: α ≈ 4M/b + (15π/4 - 4) M²/b² ... first term dominates.
        let b = 1e5;
        let a = deflection(b).unwrap();
        let expect = 4.0 / b + 15.0 * std::f64::consts::PI / 4.0 / (b * b);
        assert!((a / expect - 1.0).abs() < 1e-6, "{a} vs {expect}");
        // Strong field grows without bound towards the critical parameter.
        assert!(deflection(27f64.sqrt() + 1e-3).unwrap() > 2.0 * std::f64::consts::PI);
    }
}

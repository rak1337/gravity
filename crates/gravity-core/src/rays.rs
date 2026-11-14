//! Light rays and thrown bodies in the equatorial plane of a Kerr hole, followed through the
//! outer horizon to the inner one. Units G = c = M = 1.
//!
//! Coordinates are ingoing Kerr (v, r, φ̃), which stay regular across both horizons for
//! anything falling in. The motion is integrated in Hamiltonian form,
//!   H = ½ g^{μν} p_μ p_ν,   ẋ^μ = ∂H/∂p_μ,   ṗ_μ = −∂H/∂x^μ,
//! with p_v = −E and p_φ = L conserved, so the state is (v, r, φ̃, p_r). On the equator
//! (Σ = r²) the inverse metric is
//!   r² g^{vv} = a²,  r² g^{vr} = r² + a²,  r² g^{vφ} = a,
//!   r² g^{rr} = Δ,   r² g^{rφ} = a,        r² g^{φφ} = 1.
//! H stays at 0 for light and −½ for a body; its drift is reported as an error check.
//!
//! Positions are drawn in Kerr–Schild x + iy = (r + ia) e^{iφ̃}, so the horizon r₊ is a
//! circle of radius √(r₊² + a²).
//!
//! The integration stops at the inner horizon r₋. Exact Kerr continues past it, but there
//! the solution is unstable to the smallest perturbation (mass inflation), so what lies
//! beyond is not a prediction this model can make. At a = 0 the inner horizon is the
//! singularity r = 0 itself.

use crate::error::{Error, Res};
use crate::kerr::{self, Spin};

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Body {
    Light,
    /// A massive body launched at this speed (fraction of c) in the local ZAMO frame.
    Matter(f64),
}

#[derive(Clone, Copy, Debug)]
pub struct Launch {
    /// Kerr–Schild position in the equatorial plane.
    pub x: f64,
    pub y: f64,
    /// Direction as drawn in the (x, y) picture, radians from +x.
    pub dir: f64,
}

#[derive(Clone, Debug)]
pub struct Ray {
    pub energy: f64,
    pub ang_mom: f64,
    /// escaped | inner_horizon | singularity | orbiting
    pub fate: &'static str,
    pub x: Vec<f64>,
    pub y: Vec<f64>,
    pub r: Vec<f64>,
    /// Affine parameter for light; proper time (in M) for a body.
    pub lambda: Vec<f64>,
    /// Energy measured by the local ZAMO, per unit launch energy (light) or per unit mass
    /// (a body, so it is the Lorentz factor against the ZAMO). None inside the horizon,
    /// where no observer can stay at fixed r.
    pub zamo_energy: Vec<Option<f64>>,
    /// First sample at or inside the outer horizon.
    pub horizon_index: Option<usize>,
    pub lambda_horizon: Option<f64>,
    /// Total angle swept around the hole, in turns.
    pub turns: f64,
    pub steps: usize,
    pub max_constraint_error: f64,
}

pub struct Limits {
    pub r_escape: f64,
    pub max_lambda: f64,
    pub max_steps: usize,
    pub samples: usize,
}

fn delta(r: f64, a: f64) -> f64 {
    r * r - 2.0 * r + a * a
}

/// Picture position → (r, φ̃). Errors inside the outer horizon.
pub fn locate(s: Spin, x: f64, y: f64) -> Res<(f64, f64)> {
    let a = s.a;
    let q = x * x + y * y - a * a;
    let (rp, _) = kerr::horizons(s);
    if !(q > 0.0) || !(q.sqrt() > rp) {
        return Err(Error::domain("Launch point must be outside the horizon"));
    }
    let r = q.sqrt();
    Ok((r, y.atan2(x) - a.atan2(r)))
}

fn picture(a: f64, r: f64, ph: f64) -> (f64, f64) {
    let (sn, cs) = ph.sin_cos();
    (r * cs - a * sn, r * sn + a * cs)
}

/// (E, L, p_r in ingoing coordinates, H) for a launch measured by the local ZAMO.
pub fn constants(s: Spin, body: Body, l: &Launch) -> Res<(f64, f64, f64, f64)> {
    let a = s.a;
    let (r, ph) = locate(s, l.x, l.y)?;
    // Split the drawn direction into its radial and around parts as drawn.
    let (sn, cs) = ph.sin_cos();
    let (dx, dy) = (l.dir.cos(), l.dir.sin());
    let nr0 = dx * cs + dy * sn;
    let (tx, ty) = (-l.y, l.x);
    let tn = (tx * tx + ty * ty).sqrt();
    let np0 = (dx * tx + dy * ty) / tn;
    let nn = (nr0 * nr0 + np0 * np0).sqrt();
    if !(nn > 0.0) {
        return Err(Error::invalid("Direction is undefined"));
    }
    let (nr, np) = (nr0 / nn, np0 / nn);
    let (eps, mom, h) = match body {
        Body::Light => (1.0, 1.0, 0.0),
        Body::Matter(b) => {
            if !(0.0..1.0).contains(&b) {
                return Err(Error::domain("A body must launch below c"));
            }
            let g = 1.0 / ((1.0 - b) * (1.0 + b)).sqrt();
            (g, g * b, -0.5)
        }
    };
    let d = delta(r, a);
    let big_a = (r * r + a * a).powi(2) - a * a * d;
    let alpha = r * (d / big_a).sqrt();
    let omega = 2.0 * a * r / big_a;
    let ang = mom * np * big_a.sqrt() / r;
    let e = alpha * eps + omega * ang;
    let pr_bl = mom * nr * r / d.sqrt();
    let pr = pr_bl + (e * (r * r + a * a) - a * ang) / d;
    Ok((e, ang, pr, h))
}

#[derive(Clone, Copy)]
struct P {
    a: f64,
    pv: f64,
    pf: f64,
}

/// Derivatives of (v, r, φ̃, p_r).
fn deriv(p: &P, y: &[f64; 4]) -> [f64; 4] {
    let (a, pv, pf) = (p.a, p.pv, p.pf);
    let (r, pr) = (y[1], y[3]);
    let r2 = r * r;
    let d = delta(r, a);
    let n = a * a * pv * pv
        + 2.0 * (r2 + a * a) * pv * pr
        + 2.0 * a * pv * pf
        + d * pr * pr
        + 2.0 * a * pr * pf
        + pf * pf;
    let dn = 4.0 * r * pv * pr + (2.0 * r - 2.0) * pr * pr;
    [
        (a * a * pv + (r2 + a * a) * pr + a * pf) / r2,
        ((r2 + a * a) * pv + d * pr + a * pf) / r2,
        (a * pv + a * pr + pf) / r2,
        -(dn / (2.0 * r2) - n / (r2 * r)),
    ]
}

fn hamiltonian(p: &P, y: &[f64; 4]) -> f64 {
    let (a, pv, pf) = (p.a, p.pv, p.pf);
    let (r, pr) = (y[1], y[3]);
    let d = delta(r, a);
    (a * a * pv * pv
        + 2.0 * (r * r + a * a) * pv * pr
        + 2.0 * a * pv * pf
        + d * pr * pr
        + 2.0 * a * pr * pf
        + pf * pf)
        / (2.0 * r * r)
}

fn step(p: &P, y: &[f64; 4], h: f64) -> ([f64; 4], f64) {
    // Dormand–Prince 5(4).
    const C: [[f64; 6]; 6] = [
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
    let mut k = [[0.0; 4]; 7];
    k[0] = deriv(p, y);
    for i in 0..6 {
        let mut z = *y;
        for (j, kj) in k.iter().enumerate().take(i + 1) {
            for c in 0..4 {
                z[c] += h * C[i][j] * kj[c];
            }
        }
        k[i + 1] = deriv(p, &z);
        if i == 5 {
            // z is the fifth-order solution; k[6] is its derivative (FSAL).
            let mut y4 = *y;
            for (j, kj) in k.iter().enumerate() {
                for c in 0..4 {
                    y4[c] += h * B4[j] * kj[c];
                }
            }
            let mut err: f64 = 0.0;
            for c in 1..4 {
                let sc = 1e-10 * (1.0 + z[c].abs().max(y[c].abs()));
                err = err.max((z[c] - y4[c]).abs() / sc);
            }
            return (z, err);
        }
    }
    unreachable!()
}

/// Steps from y onto r = target with Newton iterations on the integrator itself.
fn land(p: &P, y: &[f64; 4], target: f64) -> (f64, [f64; 4]) {
    let (mut z, mut dl) = (*y, 0.0);
    for _ in 0..6 {
        let dr = deriv(p, &z)[1];
        if !(dr.abs() > 1e-300) {
            break;
        }
        let d = (target - z[1]) / dr;
        if !d.is_finite() || d.abs() < 1e-15 {
            break;
        }
        z = step(p, &z, d).0;
        dl += d;
    }
    (dl, z)
}

pub fn trace(s: Spin, body: Body, l: &Launch, lim: &Limits) -> Res<Ray> {
    if !(lim.max_steps <= 400_000 && lim.samples >= 2 && lim.samples <= 4096) {
        return Err(Error::budget("Step or sample budget out of range"));
    }
    let a = s.a;
    let (rp, rm) = kerr::horizons(s);
    let (e, ang, pr, h0) = constants(s, body, l)?;
    let (r0, ph0) = locate(s, l.x, l.y)?;
    let p = P { a, pv: -e, pf: ang };
    let mut y = [0.0, r0, ph0, pr];
    let mut lam = 0.0;
    let mut h = 1e-3 * r0;
    let mut all: Vec<(f64, [f64; 4])> = vec![(0.0, y)];
    let mut fate = "orbiting";
    let mut steps = 0;
    let mut maxerr: f64 = 0.0;
    // Below this the hole has no inner horizon to stop at, only the singularity.
    let r_stop = if rm > 1e-6 { rm } else { 1e-3 };
    while lam < lim.max_lambda && steps < lim.max_steps {
        steps += 1;
        let r = y[1];
        h = h
            .min(0.05 * r.max(0.02) * (1.0 + 0.02 * r))
            .min(lim.max_lambda - lam);
        let (z, err) = step(&p, &y, h);
        let end = if rm > 1e-6 {
            "inner_horizon"
        } else {
            "singularity"
        };
        if !z.iter().all(|v| v.is_finite()) || z[1] <= 0.0 || err > 1.0 {
            h *= if err.is_finite() {
                (0.9 * err.powf(-0.2)).max(0.1)
            } else {
                0.1
            };
            if h < 1e-13 {
                // Rays with enough angular momentum meet r₋ on its other branch, where the
                // ingoing chart ends (v → ∞, p_r → ∞): r creeps onto r₋ as the steps vanish.
                if y[1] < rp && y[1] - r_stop < 1e-2 {
                    fate = end;
                }
                break;
            }
            continue;
        }
        if z[1] - r_stop < 1e-9 && z[1] > r_stop {
            // The other branch of r₋ (see above), reached asymptotically.
            all.push((lam + h, z));
            fate = end;
            break;
        }
        if z[1] <= r_stop {
            // Land the last sample on r₋ (or r = 0).
            let (dl, w) = land(&p, &y, r_stop);
            let ok = w.iter().all(|v| v.is_finite()) && dl >= 0.0 && dl <= h;
            let (dl, mut w) = if ok { (dl, w) } else { (h, z) };
            w[1] = r_stop;
            all.push((lam + dl, w));
            fate = end;
            break;
        }
        y = z;
        lam += h;
        h *= (0.9 * err.max(1e-12).powf(-0.2)).min(4.0);
        // Relative to the largest term in H, which grows without bound on the far branch of r₋.
        let (r, pr) = (y[1], y[3]);
        let scale = e * e
            + (delta(r, a) * pr * pr).abs() / (r * r)
            + (2.0 * (r * r + a * a) * e * pr).abs() / (r * r);
        maxerr = maxerr.max((hamiltonian(&p, &y) - h0).abs() / scale);
        all.push((lam, y));
        if y[1] > lim.r_escape && deriv(&p, &y)[1] > 0.0 {
            fate = "escaped";
            break;
        }
    }
    // Resample evenly along the drawn path.
    let pts: Vec<(f64, f64)> = all.iter().map(|(_, w)| picture(a, w[1], w[2])).collect();
    let mut cum = vec![0.0];
    for i in 1..pts.len() {
        let (dx, dy) = (pts[i].0 - pts[i - 1].0, pts[i].1 - pts[i - 1].1);
        cum.push(cum[i - 1] + (dx * dx + dy * dy).sqrt());
    }
    let total = *cum.last().unwrap();
    let n = lim.samples.min(all.len().max(2));
    let mut idx = Vec::with_capacity(n);
    let mut j = 0;
    for i in 0..n {
        let target = total * i as f64 / (n - 1) as f64;
        while j + 1 < cum.len() - 1 && cum[j + 1] < target {
            j += 1;
        }
        idx.push(j);
    }
    *idx.last_mut().unwrap() = all.len() - 1;
    idx.dedup();
    let mut ray = Ray {
        energy: e,
        ang_mom: ang,
        fate,
        x: vec![],
        y: vec![],
        r: vec![],
        lambda: vec![],
        zamo_energy: vec![],
        horizon_index: None,
        lambda_horizon: None,
        turns: (all.last().unwrap().1[2] - ph0).abs() / std::f64::consts::TAU,
        steps,
        max_constraint_error: maxerr,
    };
    for (k, &i) in idx.iter().enumerate() {
        let (lm, w) = all[i];
        let r = w[1];
        ray.x.push(pts[i].0);
        ray.y.push(pts[i].1);
        ray.r.push(r);
        ray.lambda.push(lm);
        let d = delta(r, a);
        ray.zamo_energy.push(if r > rp && d > 0.0 {
            let big_a = (r * r + a * a).powi(2) - a * a * d;
            let alpha = r * (d / big_a).sqrt();
            let omega = 2.0 * a * r / big_a;
            Some((e - omega * ang) / alpha)
        } else {
            None
        });
        if ray.horizon_index.is_none() && r <= rp {
            ray.horizon_index = Some(k);
        }
    }
    // Exact λ at the outer horizon from the full-resolution path.
    for w in all.windows(2) {
        let (r1, r2) = (w[0].1[1], w[1].1[1]);
        if r1 > rp && r2 <= rp {
            let (dl, _) = land(&p, &w[0].1, rp);
            let span = w[1].0 - w[0].0;
            let dl = if dl.is_finite() && dl >= 0.0 && dl <= span {
                dl
            } else {
                span * (r1 - rp) / (r1 - r2)
            };
            ray.lambda_horizon = Some(w[0].0 + dl);
            break;
        }
    }
    Ok(ray)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lim() -> Limits {
        Limits {
            r_escape: 60.0,
            max_lambda: 5000.0,
            max_steps: 200_000,
            samples: 400,
        }
    }

    /// A ray from far away along −x with impact parameter b (above the axis: y = b).
    fn shoot(a: f64, b: f64) -> Ray {
        let s = Spin::new(a).unwrap();
        let l = Launch {
            x: 50.0,
            y: b,
            dir: std::f64::consts::PI,
        };
        trace(s, Body::Light, &l, &lim()).unwrap()
    }

    #[test]
    fn inverse_metric_inverts_the_metric() {
        for &(a, r) in &[(0.0, 3.0), (0.7, 2.5), (0.95, 1.2), (0.95, 0.5)] {
            let d = delta(r, a);
            let g = [
                [-(1.0 - 2.0 / r), 1.0, -2.0 * a / r],
                [1.0, 0.0, -a],
                [
                    -2.0 * a / r,
                    -a,
                    ((r * r + a * a).powi(2) - d * a * a) / (r * r),
                ],
            ];
            let r2 = r * r;
            let gi = [
                [a * a / r2, (r2 + a * a) / r2, a / r2],
                [(r2 + a * a) / r2, d / r2, a / r2],
                [a / r2, a / r2, 1.0 / r2],
            ];
            for (i, row) in g.iter().enumerate() {
                for (j, col) in (0..3).map(|j| [gi[0][j], gi[1][j], gi[2][j]]).enumerate() {
                    let m: f64 = row.iter().zip(col).map(|(x, y)| x * y).sum();
                    let want = if i == j { 1.0 } else { 0.0 };
                    assert!((m - want).abs() < 1e-12, "a={a} r={r} [{i}{j}]={m}");
                }
            }
        }
    }

    #[test]
    fn capture_edge_matches_the_photon_orbit() {
        // Equatorial critical impact parameters b = L/E: −a + 6 cos(⅓ arccos(−a)) for rays
        // moving with the spin and a + 6 cos(⅓ arccos(a)) against it. A ray at height y
        // heading to −x has L > 0 (with a positive spin) when y > 0.
        for &a in &[0.0f64, 0.6, 0.9] {
            let with = -a + 6.0 * ((-a).acos() / 3.0).cos();
            let against = a + 6.0 * (a.acos() / 3.0).cos();
            let s = Spin::new(a).unwrap();
            let mut seen = (0, 0);
            for i in 0..80 {
                let y = -8.0 + 16.0 * i as f64 / 79.0;
                let l = Launch {
                    x: 50.0,
                    y,
                    dir: std::f64::consts::PI,
                };
                let (e, ang, _, _) = constants(s, Body::Light, &l).unwrap();
                let b = ang / e;
                let crit = if b > 0.0 { with } else { against };
                let fate = shoot(a, y).fate;
                if b.abs() > 1.01 * crit {
                    assert_eq!(fate, "escaped", "a={a} b={b} crit={crit}");
                    seen.0 += 1;
                } else if b.abs() < 0.99 * crit {
                    assert_ne!(fate, "escaped", "a={a} b={b} crit={crit}");
                    seen.1 += 1;
                }
            }
            assert!(seen.0 > 5 && seen.1 > 5);
        }
    }

    #[test]
    fn rays_cross_the_horizon_and_stop_at_the_inner_one() {
        // Both branches of r₋: low and high angular momentum.
        for &y in &[0.0, 0.3, 2.0, -2.0] {
            let r = shoot(0.6, y);
            assert_eq!(r.fate, "inner_horizon", "y={y}");
            assert!(r.horizon_index.is_some() && r.lambda_horizon.is_some());
            assert!(
                (r.r.last().unwrap() - 0.2).abs() < 1e-2,
                "y={y} r={}",
                r.r.last().unwrap()
            );
            assert!(
                r.max_constraint_error < 1e-6,
                "y={y} {}",
                r.max_constraint_error
            );
        }
        let s = shoot(0.0, 1.0);
        assert_eq!(s.fate, "singularity");
    }

    #[test]
    fn infalling_light_is_blueshifted() {
        // A radial ray: the ZAMO-measured energy grows as 1/lapse.
        let r = shoot(0.0, 0.0);
        let h = r.horizon_index.unwrap();
        let e: Vec<f64> = r.zamo_energy[..h].iter().map(|x| x.unwrap()).collect();
        assert!(e.windows(2).all(|w| w[1] >= w[0] - 1e-12));
        let k = h / 2;
        let want = (1.0 - 2.0 / 50.0f64).sqrt() / (1.0 - 2.0 / r.r[k]).sqrt();
        assert!((e[k] - want).abs() < 1e-8, "{} vs {want}", e[k]);
    }

    #[test]
    fn a_dropped_body_reaches_the_horizon_in_finite_proper_time() {
        // From rest (Schwarzschild, ZAMO = static observer) at r0: τ to r = 2 is
        // the cycloid result τ = √(r0³/8) (η + sin η) with cos η = 2r/r0 − 1, η from 0.
        let r0: f64 = 10.0;
        let s = Spin::new(0.0).unwrap();
        let l = Launch {
            x: r0,
            y: 0.0,
            dir: std::f64::consts::PI,
        };
        let ray = trace(s, Body::Matter(0.0), &l, &lim()).unwrap();
        let eta = (2.0 * 2.0 / r0 - 1.0f64).acos();
        let want = (r0.powi(3) / 8.0).sqrt() * (eta + eta.sin());
        let got = ray.lambda_horizon.unwrap();
        assert!((got - want).abs() < 1e-6, "{got} vs {want}");
    }
}

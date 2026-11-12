//! Through the Schwarzschild horizon, in the rain frame of Painlevé–Gullstrand coordinates.
//!
//! Units G = c = M = 1. The metric
//!
//!   ds² = −dT² + (dr + β dT)² + r² dΩ²,   β(r) = √(2/r),
//!
//! is Schwarzschild in coordinates that stay regular at r = 2. Slices of constant T are flat,
//! and space can be pictured as a river flowing inward at speed β past each point; light moves
//! at c relative to the river. At r = 2 the river reaches c, so outgoing light stands still; inside
//! it is carried to r = 0. T is the proper time of "rain" observers who fall from rest at infinity
//! (E = 1), and the camera of the horizon lab is one of them.
//!
//! Null rays are integrated from the Hamiltonian H = ½ g^{μν} p_μ p_ν with
//! g^{TT} = −1, g^{Tr} = β, g^{rr} = 1 − β²: every equation is regular at the horizon.

use crate::consts::{C2, G0, GM_SUN};
use crate::error::{Error, Res};

/// The river speed √(2/r): the inward speed of rain observers past static ones.
pub fn beta(r: f64) -> f64 {
    (2.0 / r).sqrt()
}

/// 1 − β, formed as (r − 2)/(r + √(2r)) so it keeps its digits at the horizon.
/// It is the coordinate speed dr/dT of outgoing radial light.
pub fn one_minus_beta(r: f64) -> f64 {
    (r - 2.0) / (r + (2.0 * r).sqrt())
}

/// Rain-frame proper time from r down to the singularity, (√2/3) r^{3/2}.
pub fn tau_left(r: f64) -> f64 {
    std::f64::consts::SQRT_2 / 3.0 * r * r.sqrt()
}

/// Schwarzschild time along the rain worldline, up to a constant, written with x = r − 2 > 0
/// so the logarithm keeps its digits at the horizon: t = T − 4u − 2 ln(x/2) + 4 ln(u + 1),
/// u = √(r/2), with T = −tau_left(r).
fn rain_t(x: f64) -> f64 {
    let r = 2.0 + x;
    let u = (r / 2.0).sqrt();
    -tau_left(r) - 4.0 * u - 2.0 * (x / 2.0).ln() + 4.0 * (u + 1.0).ln()
}

/// Tortoise coordinate r* = r + 2 ln(x/2), x = r − 2.
fn tortoise(x: f64) -> f64 {
    2.0 + x + 2.0 * (x / 2.0).ln()
}

/// Seconds per unit of time (GM/c³) for a hole of `m` solar masses.
pub fn time_unit(m: f64) -> f64 {
    m * GM_SUN / (C2 * crate::consts::C)
}

/// Head-to-foot tidal stretch, in g, on a body of length `len_m` falling radially at r.
pub fn tidal_g(m: f64, r: f64, len_m: f64) -> f64 {
    let gm = m * GM_SUN;
    let rm = r * gm / C2;
    2.0 * gm * len_m / (rm * rm * rm) / G0
}

/// Radius (in M) at which the tidal stretch on `len_m` reaches `g` standard gravities.
pub fn tidal_radius(m: f64, g: f64, len_m: f64) -> f64 {
    let gm = m * GM_SUN;
    (2.0 * gm * len_m / (g * G0)).cbrt() * C2 / gm
}

pub struct FallPoint {
    pub r: f64,
    pub tau: f64,
    pub tau_left: f64,
    pub beta: f64,
    /// Coordinate speed dr/dT of outgoing radial light, 1 − β.
    pub out_light: f64,
    /// Frequency of starlight straight overhead, relative to its frequency far away: 1/(1 + β).
    pub sky_up: f64,
    /// Schwarzschild time since the start (NaN inside the horizon, where t is not time).
    pub t: f64,
}

/// A rain fall from `r_start` to `r_end`, sampled evenly in ln r.
pub fn fall(r_start: f64, r_end: f64, n: usize) -> Res<Vec<FallPoint>> {
    if !(r_start > 2.05 && r_start <= 1e4) {
        return Err(Error::domain(
            "Start the fall outside the horizon, between 2.05 M and 10⁴ M",
        ));
    }
    if !(r_end > 0.0 && r_end < 2.0) {
        return Err(Error::domain(
            "`r_end` must lie inside the horizon, 0 < r_end < 2",
        ));
    }
    let t0 = rain_t(r_start - 2.0);
    let total = tau_left(r_start);
    Ok(crate::num::logspace(r_start, r_end, n)
        .map(|r| {
            let b = beta(r);
            FallPoint {
                r,
                tau: total - tau_left(r),
                tau_left: tau_left(r),
                beta: b,
                out_light: one_minus_beta(r),
                sky_up: 1.0 / (1.0 + b),
                t: if r > 2.0 {
                    rain_t(r - 2.0) - t0
                } else {
                    f64::NAN
                },
            }
        })
        .collect())
}

pub struct BeaconPoint {
    /// Faller's proper time at emission, from the start.
    pub tau: f64,
    pub r: f64,
    /// Proper time of the distant static observer at reception, from the first signal.
    pub t_obs: f64,
    /// ln of received over emitted frequency.
    pub ln_g: f64,
}

/// What a static observer at `r_obs` receives from a rain beacon that falls from `r_start`
/// and sends light radially outward. Samples run evenly in ln(r − 2) down to r − 2 = 10⁻¹⁴.
/// The received frequency is g = (1 − β)/√(1 − 2/r_obs), and near the horizon it falls as
/// exp(−t/4M), the inverse of the surface gravity.
pub fn beacon(r_start: f64, r_obs: f64, n: usize) -> Res<Vec<BeaconPoint>> {
    if !(r_start > 2.05 && r_start <= 1e4) {
        return Err(Error::domain("Start the beacon between 2.05 M and 10⁴ M"));
    }
    if !(r_obs >= r_start) {
        return Err(Error::domain(
            "The observer must be at or beyond the start of the fall",
        ));
    }
    let (x0, x1) = ((r_start - 2.0).ln(), (1e-14f64).ln());
    let ln_lapse = 0.5 * (1.0 - 2.0 / r_obs).ln();
    let rec = |x: f64| rain_t(x) - tortoise(x);
    let rec0 = rec(r_start - 2.0);
    let total = tau_left(r_start);
    Ok((0..n)
        .map(|k| {
            let x = (x0 + (x1 - x0) * k as f64 / (n - 1) as f64).exp();
            let r = 2.0 + x;
            let omb = x / (r + (2.0 * r).sqrt());
            BeaconPoint {
                tau: total - tau_left(r),
                r,
                t_obs: (rec(x) - rec0) * ln_lapse.exp(),
                ln_g: omb.ln() - ln_lapse,
            }
        })
        .collect())
}

/// Time on the observer's clock at which ln g first drops to `ln_g`, by linear interpolation.
pub fn beacon_time_at(pts: &[BeaconPoint], ln_g: f64) -> Option<f64> {
    pts.windows(2).find_map(|w| {
        let (a, b) = (&w[0], &w[1]);
        (a.ln_g >= ln_g && b.ln_g < ln_g)
            .then(|| a.t_obs + (ln_g - a.ln_g) / (b.ln_g - a.ln_g) * (b.t_obs - a.t_obs))
    })
}

/// State of a null ray in the equatorial plane: (r, φ, p_r) with conserved E and L.
#[derive(Clone, Copy)]
struct Ray {
    r: f64,
    phi: f64,
    pr: f64,
}

/// d/dT of (r, φ, p_r) for a null ray, and dT/dλ (the energy seen by a local rain observer).
fn ray_rhs(s: Ray, e: f64, l: f64) -> ([f64; 3], f64) {
    let r = s.r;
    let b = beta(r);
    let db = -b / (2.0 * r);
    let elocal = e + b * s.pr;
    let dr = (1.0 - b * b) * s.pr - b * e;
    let dphi = l / (r * r);
    let dpr = db * (e * s.pr + b * s.pr * s.pr) + l * l / (r * r * r);
    ([dr / elocal, dphi / elocal, dpr / elocal], elocal)
}

fn ray_step(s: Ray, e: f64, l: f64, h: f64) -> Ray {
    let add = |s: Ray, k: [f64; 3], f: f64| Ray {
        r: s.r + f * k[0],
        phi: s.phi + f * k[1],
        pr: s.pr + f * k[2],
    };
    let (k1, _) = ray_rhs(s, e, l);
    let (k2, _) = ray_rhs(add(s, k1, h / 2.0), e, l);
    let (k3, _) = ray_rhs(add(s, k2, h / 2.0), e, l);
    let (k4, _) = ray_rhs(add(s, k3, h), e, l);
    Ray {
        r: s.r + h / 6.0 * (k1[0] + 2.0 * k2[0] + 2.0 * k3[0] + k4[0]),
        phi: s.phi + h / 6.0 * (k1[1] + 2.0 * k2[1] + 2.0 * k3[1] + k4[1]),
        pr: s.pr + h / 6.0 * (k1[2] + 2.0 * k2[2] + 2.0 * k3[2] + k4[2]),
    }
}

/// Rays absorbed closer than this to the singularity are dropped.
pub const R_SING: f64 = 0.04;

pub struct Flash {
    pub t: Vec<f64>,
    /// Per frame, x and y of every ray interleaved; NaN once a ray has reached the singularity.
    pub xy: Vec<Vec<f64>>,
    /// Per frame, the frequency a local rain observer measures, over the emitted frequency.
    pub shift: Vec<Vec<f64>>,
    /// Largest |H|/E² met along any ray (null condition check).
    pub null_error: f64,
}

/// A flash emitted isotropically in the rain frame at (x, y) in the equatorial plane,
/// followed for coordinate time `t_max` and sampled at `n_t` frames.
pub fn flash(x: f64, y: f64, n_rays: usize, t_max: f64, n_t: usize) -> Res<Flash> {
    let r0 = x.hypot(y);
    if !(r0 > 0.1 && r0 < 1e3) {
        return Err(Error::domain(
            "The flash must be between 0.1 M and 1000 M from the centre",
        ));
    }
    if !(t_max > 0.0 && t_max <= 400.0) {
        return Err(Error::domain("`t_max` must be in (0, 400]"));
    }
    let phi0 = y.atan2(x);
    let b0 = beta(r0);
    let frames: Vec<f64> = (0..n_t)
        .map(|k| t_max * k as f64 / (n_t - 1) as f64)
        .collect();
    let mut xy = vec![vec![f64::NAN; 2 * n_rays]; n_t];
    let mut shift = vec![vec![f64::NAN; n_rays]; n_t];
    let mut worst = 0.0f64;
    for i in 0..n_rays {
        // Direction of travel in the rain frame, measured from the outward radial.
        let a = 2.0 * std::f64::consts::PI * (i as f64 + 0.5) / n_rays as f64;
        let (nr, nt) = (a.cos(), a.sin());
        let e = 1.0 - b0 * nr;
        let l = r0 * nt;
        let mut s = Ray {
            r: r0,
            phi: phi0,
            pr: nr,
        };
        let mut t = 0.0;
        for (k, &tk) in frames.iter().enumerate() {
            while t < tk {
                let b = beta(s.r);
                let h = (0.01 * s.r / (1.0 + b)).clamp(1e-6, 0.05).min(tk - t);
                s = ray_step(s, e, l, h);
                t += h;
                if !(s.r > R_SING) {
                    break;
                }
            }
            if !(s.r > R_SING) {
                break;
            }
            let b = beta(s.r);
            let ham =
                -e * e - 2.0 * b * e * s.pr + (1.0 - b * b) * s.pr * s.pr + l * l / (s.r * s.r);
            worst = worst.max((ham / (e * e).max(1e-12)).abs());
            xy[k][2 * i] = s.r * s.phi.cos();
            xy[k][2 * i + 1] = s.r * s.phi.sin();
            shift[k][i] = e + b * s.pr;
        }
    }
    Ok(Flash {
        t: frames,
        xy,
        shift,
        null_error: worst,
    })
}

/// A radial null ray or rain worldline in the (r, T) plane.
pub struct Track {
    pub r: Vec<f64>,
    pub t: Vec<f64>,
}

/// Radial paths in the (r, T) plane from r0 at T = 0: `dir` = +1 outgoing light (dr/dT = 1 − β),
/// −1 ingoing light (−1 − β), 0 a rain observer (−β). Stops at the singularity or beyond r_max.
pub fn radial(r0: f64, dir: i32, t_max: f64, r_max: f64) -> Track {
    let v = |r: f64| match dir {
        1 => one_minus_beta(r),
        -1 => -1.0 - beta(r),
        _ => -beta(r),
    };
    let (mut r, mut t) = (r0, 0.0);
    let mut out = Track {
        r: vec![r],
        t: vec![t],
    };
    let mut since = 0.0;
    while t < t_max && r > R_SING && r < r_max {
        let h = (0.004 * r / (1.0 + beta(r)))
            .clamp(1e-6, 0.02)
            .min(t_max - t);
        let k1 = v(r);
        let k2 = v((r + 0.5 * h * k1).max(1e-9));
        let k3 = v((r + 0.5 * h * k2).max(1e-9));
        let k4 = v((r + h * k3).max(1e-9));
        r += h / 6.0 * (k1 + 2.0 * k2 + 2.0 * k3 + k4);
        t += h;
        since += h;
        if since >= t_max / 400.0 || r <= R_SING || r >= r_max || t >= t_max {
            out.r.push(r.max(0.0));
            out.t.push(t);
            since = 0.0;
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn horizon_to_singularity_takes_four_thirds_m() {
        assert!((tau_left(2.0) - 4.0 / 3.0).abs() < 1e-15);
        let p = fall(30.0, 0.05, 400).unwrap();
        assert!(p.windows(2).all(|w| w[1].tau > w[0].tau));
        // Schwarzschild t grows without bound as the horizon nears.
        let out: Vec<_> = p.iter().filter(|q| q.r > 2.0).collect();
        assert!(out.windows(2).all(|w| w[1].t > w[0].t));
        assert!(p.iter().filter(|q| q.r < 2.0).all(|q| q.t.is_nan()));
        assert!((one_minus_beta(2.0)).abs() < 1e-16);
        assert!((one_minus_beta(8.0) - 0.5).abs() < 1e-15);
    }

    #[test]
    fn light_at_the_horizon_stands_still() {
        // Straight-out light emitted at r = 2 never moves.
        let tr = radial(2.0, 1, 50.0, 50.0);
        assert!(tr.r.iter().all(|&r| r == 2.0));
        // No direction of a flash on the horizon gets out.
        let f = flash(2.0, 0.0, 64, 20.0, 11).unwrap();
        for frame in &f.xy {
            for p in frame.chunks(2).filter(|p| p[0].is_finite()) {
                assert!(p[0].hypot(p[1]) <= 2.0 + 1e-6);
            }
        }
        assert!(
            f.null_error < 1e-5,
            "null condition violated: {}",
            f.null_error
        );
    }

    #[test]
    fn every_ray_from_inside_ends_at_the_singularity() {
        let f = flash(1.5, 0.0, 48, 6.0, 30).unwrap();
        assert!(f.xy.last().unwrap().iter().all(|v| v.is_nan()));
        // From outside, the outward ray escapes.
        let g = flash(6.0, 0.0, 48, 40.0, 10).unwrap();
        let last = g.xy.last().unwrap();
        assert!(last[0].hypot(last[1]) > 30.0);
    }

    #[test]
    fn outgoing_radial_light_inside_falls_in() {
        let tr = radial(1.8, 1, 10.0, 50.0);
        assert!(*tr.r.last().unwrap() <= R_SING);
        let esc = radial(2.5, 1, 200.0, 50.0);
        assert!(*esc.r.last().unwrap() >= 50.0);
        // A rain observer from 2 reaches r = 0 after 4/3 M: compare with the closed form.
        let rain = radial(2.0, 0, 2.0, 50.0);
        let t_end = *rain.t.last().unwrap();
        assert!((t_end - (tau_left(2.0) - tau_left(R_SING))).abs() < 1e-3);
    }

    #[test]
    fn the_image_fades_with_e_folding_time_4m() {
        let p = beacon(10.0, 1e9, 2000).unwrap();
        assert!(
            p.windows(2)
                .all(|w| w[1].t_obs > w[0].t_obs && w[1].ln_g < w[0].ln_g)
        );
        let n = p.len();
        let slope = (p[n - 1].ln_g - p[n - 101].ln_g) / (p[n - 1].t_obs - p[n - 101].t_obs);
        assert!((slope * 4.0 + 1.0).abs() < 1e-6, "slope {slope}");
        // The proper time to the horizon is finite and matches the closed form.
        assert!((p[n - 1].tau - (tau_left(10.0) - tau_left(2.0))).abs() < 1e-9);
        assert!(beacon_time_at(&p, (1e-3f64).ln()).unwrap() > 0.0);
    }

    #[test]
    fn tides_scale_as_inverse_mass_squared_at_the_horizon() {
        let a = tidal_g(10.0, 2.0, 2.0);
        let b = tidal_g(4.297e6, 2.0, 2.0);
        assert!((a / b - (4.297e6f64 / 10.0).powi(2)).abs() / (a / b) < 1e-12);
        let r = tidal_radius(10.0, 10.0, 2.0);
        assert!((tidal_g(10.0, r, 2.0) - 10.0).abs() < 1e-9);
    }
}

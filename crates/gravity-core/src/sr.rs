//! Special relativity: kinematics carried at full precision near c, Doppler and aberration,
//! Lorentz boosts, velocity composition and constant-proper-acceleration journeys.

use crate::consts::{C, LY, YEAR};
use crate::error::{Error, Res};
use crate::num::Rate;

/// Kinematic state of a body moving at speed βc, carrying 1 - β separately so that
/// ultra-relativistic values (γ ~ 1e11) keep all their digits.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Kin {
    pub beta: f64,
    pub one_minus_beta: f64,
    pub gamma: f64,
    /// γ - 1, exact for small β.
    pub gamma_minus_one: f64,
    pub rapidity: f64,
    /// ln(dτ/dt) = -ln γ.
    pub rate: Rate,
}

impl Kin {
    pub fn from_beta(beta: f64) -> Res<Kin> {
        if !(0.0..1.0).contains(&beta.abs()) {
            return Err(Error::domain("Speed must be below c (|β| < 1)"));
        }
        let b = beta.abs();
        Ok(Kin::build(beta, 1.0 - b))
    }
    /// From 1 - β, for speeds so close to c that β itself rounds to 1.
    pub fn from_one_minus_beta(e: f64) -> Res<Kin> {
        if !(e > 0.0 && e <= 1.0) {
            return Err(Error::domain("1 − β must lie in (0, 1]"));
        }
        Ok(Kin::build(1.0 - e, e))
    }
    pub fn from_gamma(g: f64) -> Res<Kin> {
        if !(g >= 1.0) || !g.is_finite() {
            return Err(Error::domain("γ must be at least 1"));
        }
        // 1 - β = 1 / (γ² (1 + β)), stable for any γ.
        let beta = (1.0 - 1.0 / (g * g)).max(0.0).sqrt();
        let e = 1.0 / (g * g * (1.0 + beta));
        Ok(Kin::build(beta, e))
    }
    pub fn from_rapidity(w: f64) -> Res<Kin> {
        if !w.is_finite() {
            return Err(Error::domain("Rapidity must be finite"));
        }
        let beta = w.tanh();
        // 1 - tanh|w| = 2 / (e^{2|w|} + 1)
        let e = 2.0 / ((2.0 * w.abs()).exp() + 1.0);
        Ok(Kin::build(beta, e))
    }
    /// From γ - 1 (kinetic energy over rest energy).
    pub fn from_gamma_minus_one(k: f64) -> Res<Kin> {
        if !(k >= 0.0) || !k.is_finite() {
            return Err(Error::domain("Kinetic energy must be non-negative"));
        }
        let g = 1.0 + k;
        // β² = (γ² - 1)/γ² = k (k + 2) / γ²
        let beta = (k * (k + 2.0)).sqrt() / g;
        let e = 1.0 / (g * g * (1.0 + beta));
        Ok(Kin::build(beta, e))
    }
    fn build(beta: f64, e: f64) -> Kin {
        let b = beta.abs();
        // 1 - β² = e (2 - e)
        let omb2 = e * (2.0 - e);
        // For slow speeds 1 - β has already lost β's low digits, so use β² directly.
        let rate = if b < 0.5 {
            Rate(0.5 * (-b * b).ln_1p())
        } else {
            Rate(0.5 * omb2.ln())
        };
        let gamma = (-rate.0).exp();
        // γ - 1 = β² / (sqrt(1-β²) (1 + sqrt(1-β²)))
        let s = rate.value();
        let gm1 = if b < 0.5 {
            b * b / (s * (1.0 + s))
        } else {
            gamma - 1.0
        };
        // atanh β = ½ ln((1+β)/(1-β)) = ½ (ln(2 - e) - ln e)
        let rapidity = 0.5 * ((2.0 - e).ln() - e.ln()) * beta.signum();
        Kin {
            beta,
            one_minus_beta: e,
            gamma,
            gamma_minus_one: gm1,
            rapidity,
            rate,
        }
    }
}

/// Relativistic Doppler factor f_obs / f_emit for a source moving at β, where θ is the angle
/// in the observer's frame between the source velocity and the direction from source to observer.
pub fn doppler(beta: f64, theta: f64) -> Res<f64> {
    let k = Kin::from_beta(beta)?;
    Ok(1.0 / (k.gamma * (1.0 - beta * theta.cos())))
}

/// Aberration: direction θ' in the moving frame of a ray seen at θ in the rest frame
/// (both measured from the direction of motion).
pub fn aberrate(beta: f64, theta: f64) -> f64 {
    let c = (theta.cos() + beta) / (1.0 + beta * theta.cos());
    c.clamp(-1.0, 1.0).acos()
}

/// Relativistic velocity composition along a line.
pub fn compose(u: f64, v: f64) -> Res<f64> {
    Kin::from_beta(u)?;
    Kin::from_beta(v)?;
    Ok((u + v) / (1.0 + u * v))
}

/// Boosts an event (ct, x) into a frame moving at β along +x.
pub fn boost(beta: f64, ct: f64, x: f64) -> Res<(f64, f64)> {
    let g = Kin::from_beta(beta)?.gamma;
    Ok((g * (ct - beta * x), g * (x - beta * ct)))
}

/// One sample of a worldline, in SI units of years and light years.
#[derive(Clone, Copy, Debug)]
pub struct WorldPoint {
    pub t_yr: f64,
    pub x_ly: f64,
    pub tau_yr: f64,
    pub beta: f64,
    pub gamma: f64,
}

#[derive(Clone, Debug)]
pub struct Journey {
    pub coordinate_time_yr: f64,
    pub proper_time_yr: f64,
    pub peak_beta: f64,
    pub peak_gamma: f64,
    pub one_minus_peak_beta: f64,
    pub coast_time_yr: f64,
    pub points: Vec<WorldPoint>,
    pub phases: Vec<(&'static str, f64, f64)>,
}

/// A constant-proper-acceleration trip: accelerate at `accel` (m/s²), coast if `max_beta` is
/// reached, then flip and decelerate to rest at `distance_ly`. With `round_trip` the ship
/// repeats the profile home.
pub fn rocket(
    accel: f64,
    distance_ly: f64,
    max_beta: Option<f64>,
    round_trip: bool,
    samples: usize,
) -> Res<Journey> {
    if !(accel > 0.0 && accel.is_finite()) {
        return Err(Error::invalid("Acceleration must be positive"));
    }
    if !(distance_ly > 0.0 && distance_ly.is_finite()) {
        return Err(Error::invalid("Distance must be positive"));
    }
    let cap = match max_beta {
        Some(b) if !(b > 0.0 && b < 1.0) => {
            return Err(Error::domain("Speed cap must be between 0 and c"));
        }
        Some(b) => Some(b),
        None => None,
    };
    let d = distance_ly * LY;
    let half = d / 2.0;
    let c2a = C * C / accel;
    let ca = C / accel;
    // Rapidity reached after accelerating over half the distance.
    let w_half = (1.0 + half / c2a).acosh();
    let (w_peak, x_acc) = match cap {
        Some(b) if b.atanh() < w_half => {
            let w = b.atanh();
            (w, c2a * (w.cosh() - 1.0))
        }
        _ => (w_half, half),
    };
    let tau_acc = ca * w_peak;
    let t_acc = ca * w_peak.sinh();
    let coast_x = d - 2.0 * x_acc;
    let vpeak = w_peak.tanh();
    let t_coast = coast_x / (vpeak * C);
    let tau_coast = t_coast / w_peak.cosh();
    let leg_t = 2.0 * t_acc + t_coast;
    let leg_tau = 2.0 * tau_acc + tau_coast;
    let legs = if round_trip { 2.0 } else { 1.0 };
    let total_t = leg_t * legs;
    let total_tau = leg_tau * legs;

    // State at coordinate time t on one outbound leg, as (x, τ, β).
    let leg_state = |t: f64| -> (f64, f64, f64) {
        if t <= t_acc {
            let w = (t / ca).asinh();
            (c2a * (w.cosh() - 1.0), ca * w, w.tanh())
        } else if t <= t_acc + t_coast {
            let dt = t - t_acc;
            (x_acc + vpeak * C * dt, tau_acc + dt / w_peak.cosh(), vpeak)
        } else {
            let tr = (leg_t - t).max(0.0);
            let w = (tr / ca).asinh();
            (d - c2a * (w.cosh() - 1.0), leg_tau - ca * w, w.tanh())
        }
    };
    let n = samples.clamp(2, 4096);
    let mut points = Vec::with_capacity(n);
    for i in 0..n {
        let t = total_t * i as f64 / (n - 1) as f64;
        let (x, tau, b) = if t <= leg_t {
            leg_state(t)
        } else {
            let (x, tau, b) = leg_state(t - leg_t);
            (d - x, leg_tau + tau, -b)
        };
        let g = 1.0 / (1.0 - b * b).sqrt();
        points.push(WorldPoint {
            t_yr: t / YEAR,
            x_ly: x / LY,
            tau_yr: tau / YEAR,
            beta: b,
            gamma: g,
        });
    }
    let mut phases = vec![("accelerate", tau_acc / YEAR, t_acc / YEAR)];
    if t_coast > 0.0 {
        phases.push(("coast", tau_coast / YEAR, t_coast / YEAR));
    }
    phases.push(("decelerate", tau_acc / YEAR, t_acc / YEAR));
    if round_trip {
        let out = phases.clone();
        phases.extend(out);
    }
    Ok(Journey {
        coordinate_time_yr: total_t / YEAR,
        proper_time_yr: total_tau / YEAR,
        peak_beta: vpeak,
        peak_gamma: w_peak.cosh(),
        one_minus_peak_beta: 2.0 / ((2.0 * w_peak).exp() + 1.0),
        coast_time_yr: t_coast * legs / YEAR,
        points,
        phases,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::consts::G0;

    #[test]
    fn kinematic_forms_agree() {
        let a = Kin::from_beta(0.6).unwrap();
        assert!((a.gamma - 1.25).abs() < 1e-15);
        let b = Kin::from_gamma(1.25).unwrap();
        assert!((b.beta - 0.6).abs() < 1e-15);
        let c = Kin::from_rapidity(a.rapidity).unwrap();
        assert!((c.gamma - 1.25).abs() < 1e-14);
        let d = Kin::from_gamma_minus_one(0.25).unwrap();
        assert!((d.beta - 0.6).abs() < 1e-15);
    }

    #[test]
    fn ultra_relativistic_precision() {
        // Oh-My-God particle: γ ≈ 3.4e11; 1 - β ≈ 1/(2γ²) ≈ 4.3e-24, far below f64 epsilon.
        let k = Kin::from_gamma(3.4e11).unwrap();
        let expect = 1.0 / (2.0 * 3.4e11f64.powi(2));
        assert!((k.one_minus_beta / expect - 1.0).abs() < 1e-9);
        let back = Kin::from_one_minus_beta(k.one_minus_beta).unwrap();
        assert!((back.gamma / 3.4e11 - 1.0).abs() < 1e-9);
    }

    #[test]
    fn slow_speeds_keep_digits() {
        // A walker at 1.4 m/s: γ - 1 ≈ β²/2 ≈ 1.09e-17.
        let k = Kin::from_beta(1.4 / C).unwrap();
        let expect = 0.5 * (1.4 / C).powi(2);
        assert!((k.gamma_minus_one / expect - 1.0).abs() < 1e-9);
        assert!((k.rate.offset() / expect - 1.0).abs() < 1e-9);
    }

    #[test]
    fn doppler_limits() {
        let b = 0.5;
        // Receding head-on: sqrt((1-β)/(1+β)).
        let r = doppler(b, std::f64::consts::PI).unwrap();
        assert!((r - ((1.0 - b) / (1.0 + b)).sqrt()).abs() < 1e-15);
        // Transverse in the observer frame: 1/γ.
        let t = doppler(b, std::f64::consts::FRAC_PI_2).unwrap();
        assert!((t - (1.0 - b * b).sqrt()).abs() < 1e-15);
    }

    #[test]
    fn composition_stays_subluminal() {
        let w = compose(0.9, 0.9).unwrap();
        assert!((w - 1.8 / 1.81).abs() < 1e-15);
    }

    #[test]
    fn boost_preserves_interval() {
        let (ct, x) = boost(0.8, 5.0, 3.0).unwrap();
        assert!(((ct * ct - x * x) - (25.0 - 9.0)).abs() < 1e-12);
    }

    #[test]
    fn rocket_to_proxima_at_one_g() {
        let j = rocket(G0, 4.2465, None, false, 100).unwrap();
        // 2(c/a) acosh(1 + a d / 2c²): 3.54 ship years, 5.87 Earth years.
        assert!(
            (j.proper_time_yr - 3.543).abs() < 0.005,
            "{}",
            j.proper_time_yr
        );
        assert!(
            (j.coordinate_time_yr - 5.873).abs() < 0.005,
            "{}",
            j.coordinate_time_yr
        );
        let last = j.points.last().unwrap();
        assert!((last.x_ly - 4.2465).abs() < 1e-9 && last.beta.abs() < 1e-9);
    }

    #[test]
    fn rocket_with_cap_coasts() {
        let j = rocket(G0, 100.0, Some(0.5), true, 50).unwrap();
        assert!((j.peak_beta - 0.5).abs() < 1e-12);
        assert!(j.coast_time_yr > 300.0);
        assert!(j.points.last().unwrap().x_ly.abs() < 1e-9);
    }
}

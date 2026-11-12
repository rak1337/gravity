//! Gravitational time dilation around non-rotating masses: exact Schwarzschild clocks,
//! orbits and redshifts, and a weak-field (1PN) model that stacks nested potentials.

use crate::bodies::{self, Body};
use crate::consts::C2;
use crate::error::{Error, Res};
use crate::num::Rate;
use crate::sr::Kin;

/// Clock rate dτ/dt of a static observer at areal radius r around mass with Schwarzschild
/// radius rs, relative to a static observer at infinity. Exact.
pub fn static_rate(rs: f64, r: f64) -> Res<Rate> {
    if !(r > rs) {
        return Err(Error::domain(
            "No static observers exist at or inside the horizon",
        ));
    }
    Ok(Rate::sqrt_one_minus(rs / r))
}

/// Clock moving at speed β measured by the local static observer at r. Exact.
pub fn moving_rate(rs: f64, r: f64, beta: f64) -> Res<Rate> {
    Ok(static_rate(rs, r)?.times(Kin::from_beta(beta)?.rate))
}

/// Circular geodesic orbit: dτ/dt = sqrt(1 - 3rs/2r). Exists for r > 1.5 rs. Exact.
pub fn circular_rate(rs: f64, r: f64) -> Res<Rate> {
    if !(r > 1.5 * rs) {
        return Err(Error::domain(
            "Circular orbits need r > 1.5 rs (outside the photon sphere)",
        ));
    }
    Ok(Rate::sqrt_one_minus(1.5 * rs / r))
}

/// Speed of a circular orbit measured by the local static observer: β = sqrt(rs / 2(r - rs)).
pub fn circular_local_beta(rs: f64, r: f64) -> f64 {
    (rs / (2.0 * (r - rs))).sqrt()
}

/// Gravitational redshift z of light climbing from r_emit to r_obs (both static).
pub fn redshift(rs: f64, r_emit: f64, r_obs: f64) -> Res<f64> {
    let a = static_rate(rs, r_emit)?;
    let b = if r_obs.is_infinite() {
        Rate::ONE
    } else {
        static_rate(rs, r_obs)?
    };
    // 1 + z = rate_obs / rate_emit
    Ok(b.over(a).0.exp_m1())
}

/// One contribution to the weak-field budget, as a dimensionless term in ln(dτ/dt).
#[derive(Clone, Debug)]
pub struct Term {
    pub label: String,
    /// -U/c² or -v²/2c² (the first-order contribution to dτ/dt - 1).
    pub value: f64,
}

/// A clock located in a hierarchy of bodies, e.g. on Earth, which orbits the Sun.
/// Returns the 1PN rate relative to a distant observer at rest in the root frame and the
/// itemised terms. Host orbits are treated as circular; speeds of different levels are
/// combined in quadrature, which is the time average for uncorrelated directions.
pub fn nested(
    body: &Body,
    r: f64,
    local_speed: f64,
    include_hosts: bool,
) -> Res<(Rate, Vec<Term>)> {
    if !(r > 0.0) {
        return Err(Error::invalid("Radius must be positive"));
    }
    let mut terms = vec![
        Term {
            label: format!("{} potential", body.name),
            value: -body.gm / (r * C2),
        },
        Term {
            label: "Local motion".into(),
            value: -0.5 * local_speed * local_speed / C2,
        },
    ];
    let mut u_over_c2 = body.gm / (r * C2);
    let mut v2 = local_speed * local_speed;
    if include_hosts {
        let mut cur = body;
        while let Some((host_id, a)) = cur.host {
            let host = bodies::find(host_id).ok_or_else(|| Error::invalid("Unknown host body"))?;
            let u = host.gm / (a * C2);
            let vo2 = (host.gm + cur.gm) / a;
            terms.push(Term {
                label: format!("{} potential", host.name),
                value: -u,
            });
            terms.push(Term {
                label: format!("{} orbital motion", cur.name),
                value: -0.5 * vo2 / C2,
            });
            u_over_c2 += u;
            v2 += vo2;
            cur = host;
        }
    }
    let x = 2.0 * u_over_c2 + v2 / C2;
    if !(x < 1.0) {
        return Err(Error::domain(
            "Weak-field model breaks down here; use the exact Schwarzschild model",
        ));
    }
    Ok((Rate::sqrt_one_minus(x), terms))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::consts::YEAR;

    #[test]
    fn isco_clock_rate() {
        // At r = 3 rs (ISCO) the orbiting clock runs at sqrt(1/2).
        let r = circular_rate(1.0, 3.0).unwrap();
        assert!((r.value() - 0.5f64.sqrt()).abs() < 1e-15);
        assert!((circular_local_beta(1.0, 3.0) - 0.5).abs() < 1e-15);
    }

    #[test]
    fn circular_equals_moving_static() {
        let (rs, r) = (1.0, 7.3);
        let a = circular_rate(rs, r).unwrap();
        let b = moving_rate(rs, r, circular_local_beta(rs, r)).unwrap();
        assert!((a.0 - b.0).abs() < 1e-15);
    }

    #[test]
    fn sirius_b_redshift() {
        // Sirius B gravitational redshift ≈ 80 km/s (Joyce et al. 2018: 80.65 ± 0.77).
        let b = bodies::find("sirius-b").unwrap();
        let z = redshift(b.schwarzschild_radius(), b.radius, f64::INFINITY).unwrap();
        let v = z * crate::consts::C / 1e3;
        assert!((v - 80.0).abs() < 3.0, "{v}");
    }

    #[test]
    fn earth_clock_relative_to_barycentre() {
        // IAU L_B = 1.550519768e-8: TCB - TDB rate. Sun + Earth orbit + Earth surface dominate;
        // other planets add about 1e-11.
        let e = bodies::find("earth").unwrap();
        let (rate, _) = nested(e, e.radius, 465.1, true).unwrap();
        assert!(
            (rate.offset() / 1.5505e-8 - 1.0).abs() < 2e-3,
            "{}",
            rate.offset()
        );
        // About 0.49 s per year.
        assert!((rate.offset() * YEAR - 0.489).abs() < 0.005);
    }
}

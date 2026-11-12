//! FLRW cosmology: cosmic time, lookback time, distances and the (1 + z) stretching of
//! every clock seen across the expanding universe.

use crate::consts::{C, MPC, YEAR};
use crate::error::{Error, Res};
use crate::num::gauss_panels;

#[derive(Clone, Copy, Debug)]
pub struct Model {
    pub h0: f64,
    pub om: f64,
    pub ol: f64,
    pub or: f64,
}

impl Model {
    /// Planck 2018 (TT,TE,EE+lowE+lensing+BAO).
    pub const PLANCK18: Model = Model {
        h0: 67.66,
        om: 0.3111,
        ol: 0.6889,
        or: 9.14e-5,
    };

    pub fn ok(&self) -> f64 {
        1.0 - self.om - self.ol - self.or
    }
    fn check(&self) -> Res<()> {
        if !(self.h0 > 0.0 && self.h0 < 1000.0) || self.om < 0.0 || self.or < 0.0 {
            return Err(Error::invalid(
                "Need 0 < H0 < 1000 and non-negative densities",
            ));
        }
        Ok(())
    }
    /// Hubble time 1/H0 in seconds.
    pub fn hubble_time(&self) -> f64 {
        MPC / (self.h0 * 1e3)
    }
    /// E(a)² · a⁴ = Ωr + Ωm a + Ωk a² + ΩΛ a⁴.
    fn a4e2(&self, a: f64) -> f64 {
        self.or + self.om * a + self.ok() * a * a + self.ol * a.powi(4)
    }
    /// Cosmic time at scale factor a, in units of 1/H0: ∫₀^a a' da' / sqrt(a'⁴E²).
    /// With a = x², the integrand 2x³/sqrt(...) is smooth at the Big Bang.
    fn time(&self, a: f64) -> Res<f64> {
        let x1 = a.sqrt();
        let bad = std::cell::Cell::new(false);
        let v = gauss_panels(
            |x| {
                let q = self.a4e2(x * x);
                if q <= 0.0 {
                    bad.set(true);
                    0.0
                } else {
                    2.0 * x * x * x / q.sqrt()
                }
            },
            0.0,
            x1,
            64,
        );
        if bad.get() {
            return Err(Error::domain(
                "This universe recollapses or bounces before that time",
            ));
        }
        Ok(v)
    }
    /// Comoving distance in units of c/H0: ∫ da / sqrt(a⁴E²).
    fn comoving(&self, z: f64) -> f64 {
        let a1 = 1.0 / (1.0 + z);
        gauss_panels(|a| 1.0 / self.a4e2(a).sqrt(), a1, 1.0, 64)
    }
}

#[derive(Clone, Debug)]
pub struct AtZ {
    pub z: f64,
    pub dilation: f64,
    pub age_gyr: f64,
    pub lookback_gyr: f64,
    pub age_now_gyr: f64,
    pub comoving_mpc: f64,
    pub luminosity_mpc: f64,
    pub angular_mpc: f64,
    pub hubble_rate: f64,
}

pub fn at(m: Model, z: f64) -> Res<AtZ> {
    m.check()?;
    if !(0.0..=1e5).contains(&z) {
        return Err(Error::invalid("Redshift must be in [0, 100000]"));
    }
    let th = m.hubble_time() / (1e9 * YEAR);
    let now = m.time(1.0)? * th;
    let then = m.time(1.0 / (1.0 + z))? * th;
    let dc = m.comoving(z);
    let ok = m.ok();
    let dm = if ok.abs() < 1e-9 {
        dc
    } else if ok > 0.0 {
        (ok.sqrt() * dc).sinh() / ok.sqrt()
    } else {
        ((-ok).sqrt() * dc).sin() / (-ok).sqrt()
    };
    let dh = C / 1e3 / m.h0;
    let zp = 1.0 + z;
    Ok(AtZ {
        z,
        dilation: zp,
        age_gyr: then,
        lookback_gyr: now - then,
        age_now_gyr: now,
        comoving_mpc: dc * dh,
        luminosity_mpc: dm * dh * zp,
        angular_mpc: dm * dh / zp,
        hubble_rate: m.h0 * (m.a4e2(1.0 / zp)).sqrt() * zp * zp,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn planck_age() {
        let r = at(Model::PLANCK18, 0.0).unwrap();
        assert!((r.age_now_gyr - 13.79).abs() < 0.03, "{}", r.age_now_gyr);
    }

    #[test]
    fn einstein_de_sitter_is_analytic() {
        let m = Model {
            h0: 70.0,
            om: 1.0,
            ol: 0.0,
            or: 0.0,
        };
        let r = at(m, 3.0).unwrap();
        let th = m.hubble_time() / (1e9 * YEAR);
        assert!((r.age_now_gyr - 2.0 / 3.0 * th).abs() < 1e-9);
        assert!((r.age_gyr - 2.0 / 3.0 * th / 8.0).abs() < 1e-9);
        // D_C = 2 c/H0 (1 - 1/sqrt(1+z)).
        let dh = C / 1e3 / 70.0;
        assert!((r.comoving_mpc - 2.0 * dh * 0.5).abs() < 1e-6);
        assert_eq!(r.dilation, 4.0);
    }
}

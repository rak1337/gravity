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
    /// Conformal time since the Big Bang at scale factor a, in units of 1/H0:
    /// η = ∫₀^a da' / sqrt(a'⁴E²). With a = x², the integrand stays finite at a = 0
    /// even without radiation. This is also the comoving particle horizon in c/H0.
    fn conformal(&self, a: f64) -> f64 {
        gauss_panels(
            |x| {
                let q = self.a4e2(x * x);
                if q <= 0.0 {
                    f64::NAN
                } else {
                    2.0 * x / q.sqrt()
                }
            },
            0.0,
            a.sqrt(),
            64,
        )
    }
    /// Conformal time still to come after scale factor a, ∫_a^∞ da'/sqrt(a'⁴E²), in 1/H0.
    /// With u = 1/a' it is ∫₀^{1/a} du / sqrt(Ωr u⁴ + Ωm u³ + Ωk u² + ΩΛ), finite only when
    /// ΩΛ > 0. That is the comoving event horizon; `None` means there is none.
    fn conformal_left(&self, a: f64) -> Option<f64> {
        if self.ol <= 0.0 {
            return None;
        }
        let v = gauss_panels(
            |u| {
                let q = self.or * u.powi(4) + self.om * u.powi(3) + self.ok() * u * u + self.ol;
                if q <= 0.0 { f64::NAN } else { 1.0 / q.sqrt() }
            },
            0.0,
            1.0 / a,
            64,
        );
        v.is_finite().then_some(v)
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

/// The Davis–Lineweaver picture: our past light cone, the Hubble sphere and both horizons,
/// against cosmic time. Every distance is in Gly (c = 1), so conformal time in Gyr equals
/// the comoving particle horizon in Gly.
#[derive(Clone, Debug)]
pub struct LightCone {
    pub a: Vec<f64>,
    pub t_gyr: Vec<f64>,
    /// Conformal time since the Big Bang, Gyr (= comoving particle horizon, Gly).
    pub eta_gyr: Vec<f64>,
    pub hubble_proper_gly: Vec<f64>,
    pub hubble_comoving_gly: Vec<f64>,
    pub particle_proper_gly: Vec<f64>,
    /// Empty when the model has no event horizon.
    pub event_comoving_gly: Vec<f64>,
    pub event_proper_gly: Vec<f64>,
    /// Our past light cone, up to now (last entry is a = 1).
    pub cone_n: usize,
    pub cone_comoving_gly: Vec<f64>,
    pub cone_proper_gly: Vec<f64>,
    pub age_now_gyr: f64,
    pub eta_now_gyr: f64,
    /// Conformal time at the end of time, if finite.
    pub eta_end_gyr: Option<f64>,
    pub galaxies: Vec<Galaxy>,
}

#[derive(Clone, Debug)]
pub struct Galaxy {
    pub z: f64,
    pub comoving_gly: f64,
    pub t_emit_gyr: f64,
    pub eta_emit_gyr: f64,
    pub proper_emit_gly: f64,
    /// Proper distance on the shared `a` grid.
    pub proper_gly: Vec<f64>,
}

pub fn light_cone(m: Model, a_max: f64, n: usize, zs: &[f64]) -> Res<LightCone> {
    m.check()?;
    if !(1.0..=100.0).contains(&a_max) {
        return Err(Error::invalid("a_max must be in [1, 100]"));
    }
    let th = m.hubble_time() / (1e9 * YEAR);
    let past = n / 2;
    let mut grid: Vec<f64> = crate::num::logspace(1e-4, 1.0, past).collect();
    grid.extend(crate::num::linspace(1.0, a_max, n - past + 1).skip(1));
    let eta0 = m.conformal(1.0);
    let end = m.conformal_left(1.0).map(|l| eta0 + l);
    let mut out = LightCone {
        a: vec![],
        t_gyr: vec![],
        eta_gyr: vec![],
        hubble_proper_gly: vec![],
        hubble_comoving_gly: vec![],
        particle_proper_gly: vec![],
        event_comoving_gly: vec![],
        event_proper_gly: vec![],
        cone_n: 0,
        cone_comoving_gly: vec![],
        cone_proper_gly: vec![],
        age_now_gyr: m.time(1.0)? * th,
        eta_now_gyr: eta0 * th,
        eta_end_gyr: end.map(|e| e * th),
        galaxies: vec![],
    };
    for &a in &grid {
        // Stop where a closed universe turns around.
        let Ok(t) = m.time(a) else { break };
        let q = m.a4e2(a);
        if q <= 0.0 {
            break;
        }
        let eta = m.conformal(a);
        // c/H = (c/H0) · a² / sqrt(a⁴E²).
        let rh = a * a / q.sqrt();
        out.a.push(a);
        out.t_gyr.push(t * th);
        out.eta_gyr.push(eta * th);
        out.hubble_proper_gly.push(rh * th);
        out.hubble_comoving_gly.push(rh / a * th);
        out.particle_proper_gly.push(a * eta * th);
        if let Some(left) = m.conformal_left(a) {
            out.event_comoving_gly.push(left * th);
            out.event_proper_gly.push(a * left * th);
        }
        if a <= 1.0 {
            out.cone_comoving_gly.push((eta0 - eta) * th);
            out.cone_proper_gly.push(a * (eta0 - eta) * th);
        }
    }
    if out.event_comoving_gly.len() != out.a.len() {
        out.event_comoving_gly.clear();
        out.event_proper_gly.clear();
    }
    out.cone_n = out.cone_comoving_gly.len();
    for &z in zs {
        if !(0.0..=1e5).contains(&z) {
            return Err(Error::invalid("Each redshift must be in [0, 100000]"));
        }
        let ae = 1.0 / (1.0 + z);
        let chi = eta0 - m.conformal(ae);
        out.galaxies.push(Galaxy {
            z,
            comoving_gly: chi * th,
            t_emit_gyr: m.time(ae)? * th,
            eta_emit_gyr: m.conformal(ae) * th,
            proper_emit_gly: ae * chi * th,
            proper_gly: out.a.iter().map(|&a| a * chi * th).collect(),
        });
    }
    Ok(out)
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

    #[test]
    fn light_cone_matches_comoving_distance_and_eds() {
        let p = Model::PLANCK18;
        let lc = light_cone(p, 4.0, 200, &[1.0, 1089.9]).unwrap();
        let th = p.hubble_time() / (1e9 * YEAR);
        // Galaxy comoving distance agrees with the D_C integral.
        let g = &lc.galaxies[0];
        assert!((g.comoving_gly - p.comoving(1.0) * th).abs() < 1e-6 * g.comoving_gly);
        // The cone ends at us, now.
        assert!(lc.cone_comoving_gly.last().unwrap().abs() < 1e-9);
        assert_eq!(lc.a[lc.cone_n - 1], 1.0);
        // Planck: particle horizon ≈ 46 Gly, event horizon ≈ 16-17 Gly comoving today.
        let i = lc.cone_n - 1;
        assert!((lc.eta_gyr[i] - 46.0).abs() < 1.5, "{}", lc.eta_gyr[i]);
        assert!(
            (lc.event_comoving_gly[i] - 16.5).abs() < 1.0,
            "{}",
            lc.event_comoving_gly[i]
        );
        // Past light cone: the proper distance peaks (the teardrop) near z ≈ 1.6 at ~5.8 Gly.
        let peak = lc.cone_proper_gly.iter().cloned().fold(0.0, f64::max);
        assert!((peak - 5.8).abs() < 0.4, "{peak}");
        // Einstein–de Sitter: η = 2 sqrt(a)/H0 exactly, no event horizon.
        let e = Model {
            h0: 70.0,
            om: 1.0,
            ol: 0.0,
            or: 0.0,
        };
        let l = light_cone(e, 2.0, 40, &[]).unwrap();
        let th = e.hubble_time() / (1e9 * YEAR);
        for (a, eta) in l.a.iter().zip(&l.eta_gyr) {
            assert!((eta - 2.0 * a.sqrt() * th).abs() < 1e-9 * th);
        }
        assert!(l.event_comoving_gly.is_empty() && l.eta_end_gyr.is_none());
    }
}

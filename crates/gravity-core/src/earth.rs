//! Clocks on and around the Earth, relative to Terrestrial Time (TT, a clock on the geoid).
//!
//! Two surface models:
//! - `Geoid`: height above the geoid (orthometric). Potential W = W0 - ∫ g dh with GRS80
//!   normal gravity and its second-order free-air gradient. This is chronometric geodesy:
//!   Δf/f = ΔW/c², good to ~1e-18 for heights of a few km.
//! - `Ellipsoid`: geometric height above WGS84, potential from zonal harmonics J2..J4 plus
//!   rotation. Ignores geoid undulations (±100 m, ≈ ±1e-14), but works at any altitude.
//!
//! Orbits use the Keplerian 1PN model including the periodic eccentricity term.

use crate::consts::{C, C2, EARTH_F, EARTH_J2, GM_EARTH, L_G, OMEGA_EARTH, R_EARTH_EQ, W0};
use crate::error::{Error, Res};
use crate::num::Rate;

const J3: f64 = -2.532_65e-6;
const J4: f64 = -1.619_62e-6;
/// GRS80 normal gravity constants.
const GAMMA_E: f64 = 9.780_326_771_5;
const K_SOM: f64 = 0.001_931_851_353;
const E2: f64 = 0.006_694_380_022_90;
const M_GRS: f64 = 0.003_449_786_003_08;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Surface {
    Geoid,
    Ellipsoid,
}

/// GRS80 normal gravity on the ellipsoid at geodetic latitude φ (Somigliana).
pub fn normal_gravity(lat: f64) -> f64 {
    let s2 = lat.sin().powi(2);
    GAMMA_E * (1.0 + K_SOM * s2) / (1.0 - E2 * s2).sqrt()
}

/// Geocentric position (distance from centre, geocentric latitude, distance from axis)
/// of a point at geodetic latitude φ and ellipsoidal height h.
pub fn geocentric(lat: f64, h: f64) -> (f64, f64, f64) {
    let e2 = EARTH_F * (2.0 - EARTH_F);
    let n = R_EARTH_EQ / (1.0 - e2 * lat.sin().powi(2)).sqrt();
    let rho = (n + h) * lat.cos();
    let z = (n * (1.0 - e2) + h) * lat.sin();
    ((rho * rho + z * z).sqrt(), z.atan2(rho), rho)
}

/// Gravitational potential (positive, m²/s²) from GM and zonal harmonics J2–J4.
pub fn zonal_potential(r: f64, geolat: f64) -> f64 {
    let x = geolat.sin();
    let q = R_EARTH_EQ / r;
    let p2 = 0.5 * (3.0 * x * x - 1.0);
    let p3 = 0.5 * (5.0 * x * x * x - 3.0 * x);
    let p4 = (35.0 * x.powi(4) - 30.0 * x * x + 3.0) / 8.0;
    GM_EARTH / r * (1.0 - EARTH_J2 * q * q * p2 - J3 * q.powi(3) * p3 - J4 * q.powi(4) * p4)
}

#[derive(Clone, Debug)]
pub struct SurfaceClock {
    /// ln(dτ/dTT).
    pub rate: Rate,
    /// Contributions to dτ/dTT - 1, each to first order.
    pub gravity: f64,
    pub motion: f64,
    pub potential: f64,
    pub speed_inertial: f64,
}

/// A clock at geodetic latitude `lat` (rad), height `h` (m), moving over the ground at
/// `east`/`north` m/s, relative to TT.
pub fn surface_clock(
    surface: Surface,
    lat: f64,
    h: f64,
    east: f64,
    north: f64,
) -> Res<SurfaceClock> {
    if !(lat.abs() <= std::f64::consts::FRAC_PI_2 + 1e-12) {
        return Err(Error::invalid("Latitude must be within ±90°"));
    }
    if !(h > -11_000.0) {
        return Err(Error::domain("Height is below the deepest ocean trench"));
    }
    let (_, _, rho) = geocentric(lat, h);
    let v_rot = OMEGA_EARTH * rho;
    // In the rotating frame, the effective potential W already contains the co-rotation
    // term; ground motion adds (2 v_rot u_east + u²)/2 relative to standing still.
    let u2 = east * east + north * north;
    let motion = -(2.0 * v_rot * east + u2) / (2.0 * C2);
    let w = match surface {
        Surface::Geoid => {
            let g = normal_gravity(lat);
            let s2 = lat.sin().powi(2);
            let k = 1.0 + EARTH_F + M_GRS - 2.0 * EARTH_F * s2;
            W0 - g * (h - k * h * h / R_EARTH_EQ + h * h * h / (R_EARTH_EQ * R_EARTH_EQ))
        }
        Surface::Ellipsoid => {
            let (r, gl, rho) = geocentric(lat, h);
            zonal_potential(r, gl) + 0.5 * OMEGA_EARTH * OMEGA_EARTH * rho * rho
        }
    };
    let gravity = -((w - W0) / C2);
    // dτ/dTCG = sqrt(1 - 2W/c² - (2 v_rot u + u²)/c²); dTT/dTCG = 1 - L_G.
    let x = 2.0 * w / C2 + (2.0 * v_rot * east + u2) / C2;
    let rate = Rate::sqrt_one_minus(x).over(Rate((-L_G).ln_1p()));
    let vi = ((v_rot + east).powi(2) + north * north).sqrt();
    Ok(SurfaceClock {
        rate,
        gravity,
        motion,
        potential: w,
        speed_inertial: vi,
    })
}

#[derive(Clone, Debug)]
pub struct OrbitClock {
    /// Mean ln(dτ/dTT) over an orbit.
    pub rate: Rate,
    pub gravity: f64,
    pub motion: f64,
    /// Amplitude of the periodic eccentricity correction, s: Δt = -(2/c²) √(GM a) e sin E.
    pub periodic_amplitude: f64,
    pub period: f64,
    pub speed_mean: f64,
}

/// Mean clock rate of a satellite on a Keplerian orbit of semi-major axis `a` (m) and
/// eccentricity `e`, relative to TT. Uses ⟨GM/r⟩ = GM/a and ⟨v²⟩ = GM/a.
pub fn orbit_clock(a: f64, e: f64) -> Res<OrbitClock> {
    if !(a > R_EARTH_EQ * 0.99) {
        return Err(Error::domain("The orbit passes through the Earth"));
    }
    if !(0.0..1.0).contains(&e) {
        return Err(Error::domain("Eccentricity must be in [0, 1)"));
    }
    if a * (1.0 - e) < R_EARTH_EQ * 0.99 {
        return Err(Error::domain("Perigee is inside the Earth"));
    }
    let u = GM_EARTH / a;
    let gravity = -(u - W0) / C2;
    let motion = -0.5 * u / C2;
    let x = (2.0 * u + u) / C2;
    let rate = Rate::sqrt_one_minus(x).over(Rate((-L_G).ln_1p()));
    Ok(OrbitClock {
        rate,
        gravity,
        motion,
        periodic_amplitude: 2.0 * (GM_EARTH * a).sqrt() * e / C2,
        period: 2.0 * std::f64::consts::PI * (a * a * a / GM_EARTH).sqrt(),
        speed_mean: u.sqrt(),
    })
}

/// Altitude of a circular orbit whose clock keeps pace with TT: the crossover between
/// "gravity makes it fast" and "speed makes it slow". 3GM/2a = W0 ⇒ a = 3GM / 2W0.
pub fn crossover_radius() -> f64 {
    1.5 * GM_EARTH / W0
}

#[derive(Clone, Copy, Debug)]
pub struct Leg {
    pub hours: f64,
    pub height: f64,
    pub lat: f64,
    pub speed: f64,
    /// Heading in radians, 0 = north, π/2 = east.
    pub heading: f64,
}

#[derive(Clone, Debug)]
pub struct Trip {
    /// Accumulated travelling-clock minus ground-clock time, s.
    pub total: f64,
    pub gravity: f64,
    pub motion: f64,
    pub legs: Vec<(f64, f64, f64)>,
}

/// Hafele–Keating-style trip: legs at constant height, latitude and ground velocity,
/// compared with a clock standing at `home_lat`, `home_h`.
pub fn trip(legs: &[Leg], home_lat: f64, home_h: f64) -> Res<Trip> {
    if legs.is_empty() || legs.len() > 1000 {
        return Err(Error::invalid("A trip needs between 1 and 1000 legs"));
    }
    let home = surface_clock(Surface::Ellipsoid, home_lat, home_h, 0.0, 0.0)?;
    let (mut total, mut grav, mut mot) = (0.0, 0.0, 0.0);
    let mut out = Vec::with_capacity(legs.len());
    for l in legs {
        if !(l.hours >= 0.0 && l.speed >= 0.0 && l.speed < 3000.0) {
            return Err(Error::invalid(
                "Legs need non-negative hours and a ground speed below 3 km/s",
            ));
        }
        let c = surface_clock(
            Surface::Ellipsoid,
            l.lat,
            l.height,
            l.speed * l.heading.sin(),
            l.speed * l.heading.cos(),
        )?;
        let dt = l.hours * 3600.0;
        let d = (home.rate.offset() - c.rate.offset()) * dt;
        let g = (c.gravity - home.gravity) * dt;
        let m = (c.motion - home.motion) * dt;
        total += d;
        grav += g;
        mot += m;
        out.push((d, g, m));
    }
    Ok(Trip {
        total,
        gravity: grav,
        motion: mot,
        legs: out,
    })
}

/// Sagnac correction for a light signal sent around the rotating Earth (s): 2ωA/c², where A
/// is the equatorial-plane projection of the area swept. Exposed for completeness.
pub fn sagnac(area_equatorial: f64) -> f64 {
    2.0 * OMEGA_EARTH * area_equatorial / (C * C)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::consts::DAY;

    #[test]
    fn sea_level_runs_at_tt() {
        for lat in [0.0f64, 30.0, 60.0, 90.0] {
            let c = surface_clock(Surface::Geoid, lat.to_radians(), 0.0, 0.0, 0.0).unwrap();
            assert!(c.rate.offset().abs() < 1e-18, "{lat}: {}", c.rate.offset());
            // The zonal ellipsoid model agrees to its stated geoid-undulation accuracy.
            let e = surface_clock(Surface::Ellipsoid, lat.to_radians(), 0.0, 0.0, 0.0).unwrap();
            assert!(
                e.rate.offset().abs() < 1.5e-14,
                "{lat}: {}",
                e.rate.offset()
            );
        }
    }

    #[test]
    fn pound_rebka_and_optical_clocks() {
        // 22.5 m tower: 2.46e-15.
        let top = surface_clock(Surface::Geoid, 42.37f64.to_radians(), 22.5, 0.0, 0.0).unwrap();
        assert!((-top.rate.offset() / 2.46e-15 - 1.0).abs() < 0.01);
        // 33 cm (Chou et al. 2010): (4.1 ± 1.6) × 10⁻¹⁷ measured; predicted 3.6e-17.
        let h = surface_clock(Surface::Geoid, 40.0f64.to_radians(), 0.33, 0.0, 0.0).unwrap();
        assert!((-h.rate.offset() / 3.6e-17 - 1.0).abs() < 0.02);
    }

    #[test]
    fn gps_factory_offset() {
        // GPS clocks are set 4.4647e-10 slow on the ground: 38.6 µs/day fast in orbit.
        let o = orbit_clock(26_561_750.0, 0.0).unwrap();
        assert!(
            (o.rate.offset() + 4.4647e-10).abs() < 1e-13,
            "{}",
            o.rate.offset()
        );
        assert!((-o.rate.offset() * DAY * 1e6 - 38.58).abs() < 0.05);
    }

    #[test]
    fn crossover_altitude() {
        let h = crossover_radius() - R_EARTH_EQ;
        assert!((h / 1e3 - 3165.0).abs() < 20.0, "{h}");
        let at = orbit_clock(crossover_radius(), 0.0).unwrap();
        assert!(at.rate.offset().abs() < 1e-18);
    }

    #[test]
    fn hafele_keating_order_of_magnitude() {
        // Eastward flight: 41.2 h at ~8.9 km, ~200 m/s, ~34°N. Published prediction: -40 ± 23 ns,
        // with gravity +144 ns. Westward: +275 ns.
        let lat = 34f64.to_radians();
        let east = trip(
            &[Leg {
                hours: 41.2,
                height: 8_900.0,
                lat,
                speed: 198.0,
                heading: std::f64::consts::FRAC_PI_2,
            }],
            lat,
            0.0,
        )
        .unwrap();
        assert!(
            (east.gravity * 1e9 - 144.0).abs() < 10.0,
            "{}",
            east.gravity * 1e9
        );
        assert!(
            east.total * 1e9 < 0.0 && east.total * 1e9 > -63.0,
            "{}",
            east.total * 1e9
        );
        let west = trip(
            &[Leg {
                hours: 48.6,
                height: 9_400.0,
                lat,
                speed: 218.0,
                heading: -std::f64::consts::FRAC_PI_2,
            }],
            lat,
            0.0,
        )
        .unwrap();
        assert!(
            west.total * 1e9 > 230.0 && west.total * 1e9 < 320.0,
            "{}",
            west.total * 1e9
        );
    }
}

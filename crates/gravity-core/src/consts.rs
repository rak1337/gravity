//! Physical constants (SI). Exact values are defined by the 2019 SI; the rest are CODATA 2022
//! or IAU 2015 nominal values. Gravitational parameters GM are used directly wherever
//! possible because they are known far more precisely than G or M alone.

/// Speed of light in vacuum, m/s (exact).
pub const C: f64 = 299_792_458.0;
pub const C2: f64 = C * C;
/// Newtonian constant of gravitation, m^3 kg^-1 s^-2 (CODATA 2022).
pub const G: f64 = 6.674_30e-11;
/// Heliocentric gravitational constant, m^3/s^2 (IAU 2015 nominal, TDB-compatible).
pub const GM_SUN: f64 = 1.327_124_4e20;
/// Geocentric gravitational constant, m^3/s^2 (IERS/WGS84, includes atmosphere).
pub const GM_EARTH: f64 = 3.986_004_418e14;
/// Solar mass, kg (derived from GM_SUN / G).
pub const M_SUN: f64 = GM_SUN / G;
/// Earth equatorial radius, m (WGS84).
pub const R_EARTH_EQ: f64 = 6_378_137.0;
/// WGS84 flattening.
pub const EARTH_F: f64 = 1.0 / 298.257_223_563;
/// Earth's second zonal harmonic (unnormalised).
pub const EARTH_J2: f64 = 1.082_626_68e-3;
/// Earth's mean angular velocity, rad/s.
pub const OMEGA_EARTH: f64 = 7.292_115e-5;
/// IAU 2000 defining constant: rate of TT relative to TCG, L_G = W0 / c^2 (exact by definition).
pub const L_G: f64 = 6.969_290_134e-10;
/// Geoid potential W0 implied by L_G, m^2/s^2.
pub const W0: f64 = L_G * C2;
/// Astronomical unit, m (exact, IAU 2012).
pub const AU: f64 = 149_597_870_700.0;
/// Julian year, s.
pub const YEAR: f64 = 365.25 * 86_400.0;
pub const DAY: f64 = 86_400.0;
/// Light year, m.
pub const LY: f64 = C * YEAR;
/// Parsec, m.
pub const PC: f64 = AU * 648_000.0 / std::f64::consts::PI;
/// Standard gravity, m/s^2 (exact).
pub const G0: f64 = 9.806_65;
/// Megaparsec, m.
pub const MPC: f64 = PC * 1e6;

/// Constants as (key, value, unit, note) for display and export.
pub const TABLE: &[(&str, f64, &str, &str)] = &[
    ("c", C, "m/s", "exact (SI 2019)"),
    ("G", G, "m³ kg⁻¹ s⁻²", "CODATA 2022"),
    ("GM_sun", GM_SUN, "m³/s²", "IAU 2015 nominal"),
    ("GM_earth", GM_EARTH, "m³/s²", "IERS 2010"),
    ("M_sun", M_SUN, "kg", "GM_sun / G"),
    ("R_earth", R_EARTH_EQ, "m", "WGS84 equatorial"),
    ("J2_earth", EARTH_J2, "", "EGM2008"),
    ("omega_earth", OMEGA_EARTH, "rad/s", "IERS mean"),
    ("L_G", L_G, "", "IAU 2000 B1.9, exact by definition"),
    ("W0", W0, "m²/s²", "geoid potential, L_G c²"),
    ("AU", AU, "m", "exact (IAU 2012)"),
    ("ly", LY, "m", "Julian year"),
    ("pc", PC, "m", "exact via AU"),
    ("g0", G0, "m/s²", "exact"),
];

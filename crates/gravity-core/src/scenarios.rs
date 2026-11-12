//! Worked comparisons, each computed from the engine's models rather than quoted.
//! Every entry states what is compared with what and which model produced the number.

use crate::bodies::find;
use crate::consts::{AU, C, DAY, G0, GM_SUN, YEAR};
use crate::earth::{self, Leg, Surface};
use crate::error::Res;
use crate::num::Rate;
use crate::{cosmo, gr, kerr, sr};

#[derive(Clone, Debug)]
pub struct Scenario {
    pub id: &'static str,
    pub name: &'static str,
    pub group: &'static str,
    pub clock: &'static str,
    pub reference: &'static str,
    /// ln(dτ_clock / dτ_reference)
    pub rate: Rate,
    /// Accumulated difference over `span_s` of reference time, s (clock minus reference).
    pub span_s: f64,
    pub model: &'static str,
    pub kind: &'static str,
    pub measured: &'static str,
    pub cause: &'static str,
}

fn s(
    id: &'static str,
    name: &'static str,
    group: &'static str,
    clock: &'static str,
    reference: &'static str,
    rate: Rate,
    span_s: f64,
    model: &'static str,
    kind: &'static str,
    measured: &'static str,
    cause: &'static str,
) -> Scenario {
    Scenario {
        id,
        name,
        group,
        clock,
        reference,
        rate,
        span_s,
        model,
        kind,
        measured,
        cause,
    }
}

pub fn all() -> Res<Vec<Scenario>> {
    let deg = |d: f64| d.to_radians();
    let sea = |lat: f64| earth::surface_clock(Surface::Geoid, deg(lat), 0.0, 0.0, 0.0);
    let height = |lat: f64, h: f64| {
        earth::surface_clock(Surface::Geoid, deg(lat), h, 0.0, 0.0)
            .map(|c| c.rate.over(sea(lat).unwrap().rate))
    };
    let sun = find("sun").unwrap();
    let mut v = Vec::new();

    // Everyday speeds.
    let walk = sr::Kin::from_beta(1.4 / C)?.rate;
    v.push(s(
        "walk",
        "Walking for a lifetime",
        "speed",
        "A walker at 1.4 m/s",
        "Someone standing still",
        walk,
        80.0 * YEAR,
        "Special relativity, exact",
        "exact",
        "",
        "speed",
    ));
    let jet = sr::Kin::from_beta(250.0 / C)?.rate;
    v.push(s(
        "airliner",
        "Airliner cruise",
        "speed",
        "Clock moving at 250 m/s",
        "Clock at rest",
        jet,
        DAY,
        "Special relativity only (no gravity)",
        "exact",
        "",
        "speed",
    ));

    // Heights on Earth.
    v.push(s(
        "optical-33cm",
        "Lifting a clock 33 cm",
        "height",
        "Optical clock 33 cm higher",
        "Identical clock below",
        height(40.0, 0.33)?,
        YEAR,
        "Chronometric geodesy, GRS80 normal gravity",
        "1PN",
        "(4.1 ± 1.6) × 10⁻¹⁷ (Chou et al. 2010)",
        "gravity",
    ));
    v.push(s(
        "pound-rebka",
        "Pound–Rebka tower",
        "height",
        "Top of the 22.5 m Jefferson tower",
        "Bottom of the tower",
        height(42.37, 22.5)?,
        DAY,
        "Chronometric geodesy",
        "1PN",
        "(2.57 ± 0.26) × 10⁻¹⁵ (Pound & Rebka 1960)",
        "gravity",
    ));
    v.push(s(
        "skytree",
        "Tokyo Skytree",
        "height",
        "Clock 450 m up the tower",
        "Clock at ground level",
        height(35.71, 450.0)?,
        DAY,
        "Chronometric geodesy",
        "1PN",
        "4.9 × 10⁻¹⁴ (Takamoto et al. 2020)",
        "gravity",
    ));
    v.push(s(
        "everest",
        "Summit of Everest",
        "height",
        "Clock at 8 848.86 m",
        "Clock at sea level",
        height(27.99, 8848.86)?,
        YEAR,
        "Chronometric geodesy",
        "1PN",
        "",
        "gravity",
    ));

    // Flights and orbits.
    let lat = deg(34.0);
    let east = earth::trip(
        &[Leg {
            hours: 41.2,
            height: 8900.0,
            lat,
            speed: 198.0,
            heading: std::f64::consts::FRAC_PI_2,
        }],
        lat,
        0.0,
    )?;
    let west = earth::trip(
        &[Leg {
            hours: 48.6,
            height: 9400.0,
            lat,
            speed: 218.0,
            heading: -std::f64::consts::FRAC_PI_2,
        }],
        lat,
        0.0,
    )?;
    v.push(s(
        "hk-east",
        "Hafele–Keating, eastward",
        "flight",
        "Clocks flown east around the world",
        "Clocks at the US Naval Observatory",
        Rate((east.total / (41.2 * 3600.0)).ln_1p()),
        41.2 * 3600.0,
        "Earth ellipsoid with J2–J4, ECI frame, idealised flight",
        "1PN",
        "−59 ± 10 ns (1971)",
        "speed + gravity",
    ));
    v.push(s(
        "hk-west",
        "Hafele–Keating, westward",
        "flight",
        "Clocks flown west around the world",
        "Clocks at the US Naval Observatory",
        Rate((west.total / (48.6 * 3600.0)).ln_1p()),
        48.6 * 3600.0,
        "Earth ellipsoid with J2–J4, ECI frame, idealised flight",
        "1PN",
        "+273 ± 7 ns (1971)",
        "speed + gravity",
    ));
    let iss = earth::orbit_clock(6_371_000.0 + 415_000.0, 0.0)?.rate;
    v.push(s(
        "iss",
        "Six months on the ISS",
        "orbit",
        "Clock on the ISS (415 km)",
        "Clock on the ground (TT)",
        iss,
        182.6 * DAY,
        "Keplerian orbit, 1PN, relative to TT",
        "1PN",
        "",
        "speed + gravity",
    ));
    let gps = earth::orbit_clock(26_561_750.0, 0.0)?.rate;
    v.push(s(
        "gps",
        "GPS satellite",
        "orbit",
        "GPS satellite clock",
        "Clock on the ground (TT)",
        gps,
        DAY,
        "Keplerian orbit, 1PN, relative to TT",
        "1PN",
        "Satellite oscillators set to 10.22999999543 MHz",
        "speed + gravity",
    ));
    let geo = earth::orbit_clock(42_164_000.0, 0.0)?.rate;
    v.push(s(
        "geo",
        "Geostationary satellite",
        "orbit",
        "Clock in geostationary orbit",
        "Clock on the ground (TT)",
        geo,
        DAY,
        "Keplerian orbit, 1PN, relative to TT",
        "1PN",
        "",
        "speed + gravity",
    ));
    let gpa = earth::surface_clock(Surface::Ellipsoid, 0.0, 10_000_000.0, -465.0, 0.0)?.rate;
    v.push(s(
        "gp-a",
        "Gravity Probe A apogee",
        "orbit",
        "Hydrogen maser at 10 000 km, momentarily at rest",
        "Maser on the ground",
        gpa,
        3600.0,
        "Earth zonal potential, momentarily inertial",
        "1PN",
        "Agreed to 1.4 × 10⁻⁴ (Vessot 1980)",
        "gravity",
    ));

    // Solar System.
    let earth_b = find("earth").unwrap();
    let (earth_far, _) = gr::nested(earth_b, earth_b.radius, 465.1, true)?;
    v.push(s(
        "earth-vs-far",
        "Earth against deep space",
        "solar",
        "Clock on Earth's equator",
        "Clock at rest far from the Sun",
        earth_far,
        YEAR,
        "Nested 1PN potentials: Earth, Sun, orbital motion",
        "1PN",
        "IAU L_B = 1.550519768 × 10⁻⁸",
        "speed + gravity",
    ));
    let rs_sun = sun.schwarzschild_radius();
    let parker = gr::moving_rate(rs_sun, 6.9e9, 191_700.0 / C)?;
    v.push(s(
        "parker",
        "Parker Solar Probe perihelion",
        "solar",
        "Probe at 6.9 million km, 192 km/s",
        "Clock at rest far from the Sun",
        parker,
        DAY,
        "Schwarzschild, exact",
        "exact",
        "",
        "speed + gravity",
    ));
    let sun_surface = gr::static_rate(rs_sun, sun.radius)?;
    v.push(s(
        "sun-surface",
        "Surface of the Sun",
        "solar",
        "Clock on the photosphere",
        "Clock far from the Sun",
        sun_surface,
        YEAR,
        "Schwarzschild, exact",
        "exact",
        "Solar redshift 633 m/s (González Hernández 2020)",
        "gravity",
    ));
    let voyager = gr::moving_rate(rs_sun, 163.0 * AU, 17_000.0 / C)?.over(gr::moving_rate(
        rs_sun,
        AU,
        (GM_SUN / AU).sqrt() / C,
    )?);
    v.push(s(
        "voyager",
        "Voyager 1 against Earth",
        "solar",
        "Voyager 1 at 163 AU, 17 km/s",
        "Earth-orbit clock (Sun only)",
        voyager,
        YEAR,
        "Schwarzschild for the Sun only",
        "exact",
        "",
        "speed + gravity",
    ));

    // Compact objects.
    let sb = find("sirius-b").unwrap();
    v.push(s(
        "sirius-b",
        "Surface of Sirius B",
        "compact",
        "Clock on the white dwarf",
        "Clock far away",
        gr::static_rate(sb.schwarzschild_radius(), sb.radius)?,
        YEAR,
        "Schwarzschild, exact",
        "exact",
        "Redshift 80.65 ± 0.77 km/s (Joyce et al. 2018)",
        "gravity",
    ));
    let ns = find("ns-canonical").unwrap();
    v.push(s(
        "neutron-star",
        "Surface of a neutron star",
        "compact",
        "Clock on a 1.4 M☉, 12 km star",
        "Clock far away",
        gr::static_rate(ns.schwarzschild_radius(), ns.radius)?,
        YEAR,
        "Schwarzschild, exact (exterior)",
        "exact",
        "",
        "gravity",
    ));
    let sgr = find("sgr-a").unwrap();
    let s2 = gr::moving_rate(sgr.schwarzschild_radius(), 120.0 * AU, 7_650_000.0 / C)?;
    v.push(s(
        "s2",
        "Star S2 at closest approach",
        "compact",
        "S2 at 120 AU from Sgr A*, 7 650 km/s",
        "Clock far away",
        s2,
        YEAR,
        "Schwarzschild, exact",
        "exact",
        "Redshift ≈ 200 km/s (GRAVITY 2018)",
        "speed + gravity",
    ));
    let m87 = find("m87").unwrap();
    v.push(s(
        "hover-m87",
        "Hovering above M87*",
        "compact",
        "Rocket hovering at 1.1 × horizon radius",
        "Clock far away",
        gr::static_rate(1.0, 1.1)?,
        YEAR,
        "Schwarzschild, exact (spin neglected)",
        "exact",
        "",
        "gravity",
    ));
    let _ = m87;
    // Spin solved so that the ISCO clock gives the film's one hour per seven years.
    let eps = kerr::spin_for_isco_rate(3600.0 / (7.0 * YEAR))?;
    let gs = kerr::Spin::with_eps(1.0, eps)?;
    let miller = kerr::circular_rate(gs, kerr::isco(gs, true), true)?;
    v.push(s(
        "miller",
        "Miller's planet",
        "compact",
        "Planet on Gargantua's innermost stable orbit",
        "Clock far away",
        miller,
        3600.0,
        "Kerr, prograde ISCO, spin solved from 1 h = 7 yr",
        "exact",
        "Film: one hour equals seven years",
        "speed + gravity",
    ));
    let isco_s = gr::circular_rate(1.0, 3.0)?;
    v.push(s(
        "isco",
        "Innermost stable orbit",
        "compact",
        "Clock on the ISCO of a non-spinning hole",
        "Clock far away",
        isco_s,
        YEAR,
        "Schwarzschild, exact",
        "exact",
        "",
        "speed + gravity",
    ));

    // Particles.
    let muon = sr::Kin::from_gamma(29.327)?.rate;
    v.push(s(
        "muon-g2",
        "Muons in a storage ring",
        "particle",
        "Muon at γ = 29.3 (CERN, 1977)",
        "Lab clock",
        muon,
        2.197e-6,
        "Special relativity, exact",
        "exact",
        "Lifetime 64.4 µs vs 2.197 µs at rest (Bailey et al. 1977)",
        "speed",
    ));
    let lhc = sr::Kin::from_gamma(6800.0 / 0.938_272_088 + 1.0)?.rate;
    v.push(s(
        "lhc",
        "Proton in the LHC",
        "particle",
        "Proton at 6.8 TeV",
        "Lab clock",
        lhc,
        YEAR,
        "Special relativity, exact",
        "exact",
        "",
        "speed",
    ));
    let omg = sr::Kin::from_gamma(3.2e20 / 938.272_088e6)?.rate;
    v.push(s(
        "omg",
        "Oh-My-God particle",
        "particle",
        "Cosmic-ray proton, 3.2 × 10²⁰ eV (1991)",
        "Clock at rest in the Galaxy",
        omg,
        YEAR,
        "Special relativity, exact",
        "exact",
        "",
        "speed",
    ));

    // Journeys.
    let px = sr::rocket(G0, 4.2465, None, false, 2)?;
    v.push(s(
        "proxima",
        "To Proxima Centauri at 1 g",
        "journey",
        "Ship accelerating then braking at 1 g",
        "Earth",
        Rate((px.proper_time_yr / px.coordinate_time_yr).ln()),
        px.coordinate_time_yr * YEAR,
        "Constant proper acceleration, flip at midpoint",
        "exact",
        "",
        "speed",
    ));
    let gc = sr::rocket(G0, 26_670.0, None, false, 2)?;
    v.push(s(
        "galactic-centre",
        "To the galactic centre at 1 g",
        "journey",
        "Ship accelerating then braking at 1 g",
        "Earth",
        Rate((gc.proper_time_yr / gc.coordinate_time_yr).ln()),
        gc.coordinate_time_yr * YEAR,
        "Constant proper acceleration, flip at midpoint",
        "exact",
        "",
        "speed",
    ));

    // Cosmology.
    for (id, name, z, measured) in [
        (
            "sn-z1",
            "Supernova at z = 1",
            1.0,
            "Light curves stretch by 1 + z (Blondin et al. 2008)",
        ),
        ("quasar-z6", "Quasar at z = 6", 6.0, ""),
        ("cmb", "Last scattering", 1089.8, ""),
    ] {
        let r = cosmo::at(cosmo::Model::PLANCK18, z)?;
        v.push(s(
            id,
            name,
            "cosmic",
            "A clock as we see it there",
            "The same clock here",
            Rate(-(r.dilation).ln()),
            DAY,
            "FLRW, Planck 2018",
            "exact",
            measured,
            "expansion",
        ));
    }
    Ok(v)
}

#[cfg(test)]
mod tests {
    #[test]
    fn catalogue_builds_and_matches_known_values() {
        let all = super::all().unwrap();
        let get = |id: &str| all.iter().find(|s| s.id == id).unwrap();
        // GPS gains 38.6 µs/day.
        assert!((-get("gps").rate.offset() * 86400e6 - 38.6).abs() < 0.1);
        // Miller: about 1 / 61 000.
        let m = get("miller").rate.value();
        assert!(m > 1.0 / 80_000.0 && m < 1.0 / 40_000.0, "{}", 1.0 / m);
        // S2 combined redshift ≈ 200 km/s.
        let z = get("s2").rate.offset() * 299_792.458;
        assert!((z - 200.0).abs() < 15.0, "{z}");
    }
}

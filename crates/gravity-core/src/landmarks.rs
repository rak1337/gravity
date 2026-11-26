//! Real places in the Milky Way, set into the galaxy model's frame.
//!
//! Each landmark carries its catalogued sky position (ICRS, J2000) and distance. The engine turns
//! these into galactic longitude and latitude with the Hipparcos rotation, then into the model's
//! galactocentric frame: the Sun on +x at the model's `r0`, rotation clockwise seen from the north
//! galactic pole (along −y at the Sun), z towards the north pole. Positions are exact for the
//! stated sky position and distance; the distances themselves carry the catalogues' uncertainties.

use crate::consts::LY;
use crate::galaxy::Model;
use crate::motion::{EQ_TO_GAL, Z0_KPC};

/// One parsec in light years.
const PC_LY: f64 = 3.085_677_581_491_367e16 / LY;

#[derive(Clone, Copy, Debug)]
pub struct Landmark {
    pub id: &'static str,
    pub name: &'static str,
    /// star, white_dwarf, neutron_star, black_hole, cluster, nebula
    pub kind: &'static str,
    /// What it is, in a few words.
    pub what: &'static str,
    pub ra_deg: f64,
    pub dec_deg: f64,
    pub distance_ly: f64,
    /// Mass in solar masses where it is measured.
    pub mass_solar: Option<f64>,
    /// The entry in the bodies catalogue, where there is one.
    pub body: Option<&'static str>,
    pub source: &'static str,
}

const fn hms(h: f64, m: f64, s: f64) -> f64 {
    (h + m / 60.0 + s / 3600.0) * 15.0
}
const fn dms(sign: f64, d: f64, m: f64, s: f64) -> f64 {
    sign * (d + m / 60.0 + s / 3600.0)
}

pub const LANDMARKS: &[Landmark] = &[
    Landmark {
        id: "proxima",
        name: "Proxima Centauri",
        kind: "star",
        what: "The nearest star to the Sun, a red dwarf with a planet in its temperate zone",
        ra_deg: hms(14.0, 29.0, 42.95),
        dec_deg: dms(-1.0, 62.0, 40.0, 46.1),
        distance_ly: 4.2465,
        mass_solar: Some(0.1221),
        body: None,
        source: "Gaia DR3",
    },
    Landmark {
        id: "sirius-b",
        name: "Sirius B",
        kind: "white_dwarf",
        what: "A white dwarf in orbit round the brightest star in the night sky",
        ra_deg: hms(6.0, 45.0, 8.92),
        dec_deg: dms(-1.0, 16.0, 42.0, 58.0),
        distance_ly: 8.60,
        mass_solar: Some(1.018),
        body: Some("sirius-b"),
        source: "Hipparcos; Bond et al. 2017",
    },
    Landmark {
        id: "trappist-1",
        name: "TRAPPIST-1",
        kind: "star",
        what: "A cool dwarf with seven rocky planets, three in its temperate zone",
        ra_deg: hms(23.0, 6.0, 29.28),
        dec_deg: dms(-1.0, 5.0, 2.0, 28.6),
        distance_ly: 40.66,
        mass_solar: Some(0.0898),
        body: None,
        source: "Gaia DR3; Agol et al. 2021",
    },
    Landmark {
        id: "pleiades",
        name: "The Pleiades",
        kind: "cluster",
        what: "A young open cluster of hot blue stars",
        ra_deg: hms(3.0, 47.0, 24.0),
        dec_deg: dms(1.0, 24.0, 7.0, 0.0),
        distance_ly: 444.0,
        mass_solar: None,
        body: None,
        source: "Gaia DR2 cluster parallax",
    },
    Landmark {
        id: "betelgeuse",
        name: "Betelgeuse",
        kind: "star",
        what: "A red supergiant near the end of its life",
        ra_deg: hms(5.0, 55.0, 10.31),
        dec_deg: dms(1.0, 7.0, 24.0, 25.4),
        distance_ly: 548.0,
        mass_solar: None,
        body: None,
        source: "Joyce et al. 2020",
    },
    Landmark {
        id: "vela-pulsar",
        name: "Vela pulsar",
        kind: "neutron_star",
        what: "A neutron star turning eleven times a second inside its own supernova remnant",
        ra_deg: hms(8.0, 35.0, 20.61),
        dec_deg: dms(-1.0, 45.0, 10.0, 34.9),
        distance_ly: 959.0,
        mass_solar: None,
        body: None,
        source: "Dodson et al. 2003, VLBI parallax",
    },
    Landmark {
        id: "orion-nebula",
        name: "Orion Nebula",
        kind: "nebula",
        what: "The nearest large nursery of new stars",
        ra_deg: hms(5.0, 35.0, 17.3),
        dec_deg: dms(-1.0, 5.0, 23.0, 28.0),
        distance_ly: 1344.0,
        mass_solar: None,
        body: None,
        source: "Menten et al. 2007, VLBA parallax",
    },
    Landmark {
        id: "gaia-bh1",
        name: "Gaia BH1",
        kind: "black_hole",
        what: "The nearest known black hole, found by the wobble of the Sun-like star it holds",
        ra_deg: hms(17.0, 28.0, 41.09),
        dec_deg: dms(-1.0, 0.0, 34.0, 51.9),
        distance_ly: 1560.0,
        mass_solar: Some(9.62),
        body: None,
        source: "El-Badry et al. 2023",
    },
    Landmark {
        id: "gaia-bh3",
        name: "Gaia BH3",
        kind: "black_hole",
        what: "The heaviest stellar black hole known in the galaxy, dormant, with an old companion star",
        ra_deg: hms(19.0, 39.0, 18.72),
        dec_deg: dms(1.0, 14.0, 55.0, 54.1),
        distance_ly: 1926.0,
        mass_solar: Some(32.7),
        body: None,
        source: "Gaia Collaboration 2024",
    },
    Landmark {
        id: "double-pulsar",
        name: "The double pulsar",
        kind: "neutron_star",
        what: "Two pulsars in a 2.4 hour orbit, the sharpest test of general relativity's radiation",
        ra_deg: hms(7.0, 37.0, 51.25),
        dec_deg: dms(-1.0, 30.0, 39.0, 40.7),
        distance_ly: 735.0 * PC_LY,
        mass_solar: Some(1.338),
        body: None,
        source: "Kramer et al. 2021",
    },
    Landmark {
        id: "psr-j0740",
        name: "PSR J0740+6620",
        kind: "neutron_star",
        what: "One of the heaviest neutron stars weighed, by the delay its companion puts on its pulses",
        ra_deg: hms(7.0, 40.0, 45.79),
        dec_deg: dms(1.0, 66.0, 20.0, 33.6),
        distance_ly: 1140.0 * PC_LY,
        mass_solar: Some(2.08),
        body: Some("psr-j0740"),
        source: "Fonseca et al. 2021",
    },
    Landmark {
        id: "crab-pulsar",
        name: "Crab pulsar",
        kind: "neutron_star",
        what: "The neutron star left by the supernova seen in 1054",
        ra_deg: hms(5.0, 34.0, 31.94),
        dec_deg: dms(1.0, 22.0, 0.0, 52.2),
        distance_ly: 2000.0 * PC_LY,
        mass_solar: None,
        body: None,
        source: "Trimble 1973",
    },
    Landmark {
        id: "cyg-x1",
        name: "Cygnus X-1",
        kind: "black_hole",
        what: "The first black hole found, feeding on a blue supergiant",
        ra_deg: hms(19.0, 58.0, 21.68),
        dec_deg: dms(1.0, 35.0, 12.0, 5.8),
        distance_ly: 2220.0 * PC_LY,
        mass_solar: Some(21.2),
        body: Some("cyg-x1"),
        source: "Miller-Jones et al. 2021",
    },
    Landmark {
        id: "v404-cyg",
        name: "V404 Cygni",
        kind: "black_hole",
        what: "A black hole that flares when it swallows gas from its companion",
        ra_deg: hms(20.0, 24.0, 3.82),
        dec_deg: dms(1.0, 33.0, 52.0, 1.9),
        distance_ly: 2390.0 * PC_LY,
        mass_solar: Some(9.0),
        body: None,
        source: "Miller-Jones et al. 2009, VLBI parallax",
    },
    Landmark {
        id: "eta-carinae",
        name: "Eta Carinae",
        kind: "star",
        what: "A pair of huge stars that threw off a nebula in the 1840s",
        ra_deg: hms(10.0, 45.0, 3.59),
        dec_deg: dms(-1.0, 59.0, 41.0, 4.3),
        distance_ly: 2300.0 * PC_LY,
        mass_solar: None,
        body: None,
        source: "Smith 2006",
    },
    Landmark {
        id: "omega-cen",
        name: "Omega Centauri",
        kind: "cluster",
        what: "The largest globular cluster, perhaps the core of a swallowed galaxy",
        ra_deg: hms(13.0, 26.0, 47.24),
        dec_deg: dms(-1.0, 47.0, 28.0, 46.5),
        distance_ly: 5240.0 * PC_LY,
        mass_solar: None,
        body: None,
        source: "Baumgardt & Vasiliev 2021",
    },
];

/// Galactic longitude and latitude (degrees) of an ICRS sky position.
pub fn galactic(ra_deg: f64, dec_deg: f64) -> (f64, f64) {
    let (sa, ca) = ra_deg.to_radians().sin_cos();
    let (sd, cd) = dec_deg.to_radians().sin_cos();
    let q = [cd * ca, cd * sa, sd];
    let m = EQ_TO_GAL;
    let g = [0, 1, 2].map(|i| m[i][0] * q[0] + m[i][1] * q[1] + m[i][2] * q[2]);
    let l = g[1].atan2(g[0]).to_degrees().rem_euclid(360.0);
    (l, g[2].clamp(-1.0, 1.0).asin().to_degrees())
}

/// Where the Sun sits in the model's frame, ly.
pub fn sun(m: &Model) -> [f64; 3] {
    [m.r0, 0.0, Z0_KPC * 1000.0 * PC_LY]
}

/// A point `d` ly from the Sun towards galactic (l, b), in the model's frame.
pub fn place(m: &Model, l_deg: f64, b_deg: f64, d: f64) -> [f64; 3] {
    let s = sun(m);
    let (sl, cl) = l_deg.to_radians().sin_cos();
    let (sb, cb) = b_deg.to_radians().sin_cos();
    // heliocentric: X to the centre, Y along rotation, Z to the north pole
    [s[0] - d * cb * cl, s[1] - d * cb * sl, s[2] + d * sb]
}

pub fn find(id: &str) -> Option<&'static Landmark> {
    LANDMARKS.iter().find(|l| l.id == id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::galaxy::MILKY_WAY;

    #[test]
    fn sagittarius_a_star_is_at_the_galactic_centre() {
        let (l, b) = galactic(hms(17.0, 45.0, 40.04), dms(-1.0, 29.0, 0.0, 28.1));
        let l = if l > 180.0 { l - 360.0 } else { l };
        assert!(l.abs() < 0.1 && b.abs() < 0.1, "l {l} b {b}");
    }

    #[test]
    fn known_galactic_positions() {
        // Cygnus X-1 at l 71.33°, b +3.07°; Proxima at l 313.94°, b −1.93°
        let (l, b) = galactic(LANDMARKS[12].ra_deg, LANDMARKS[12].dec_deg);
        assert!(
            (l - 71.33).abs() < 0.05 && (b - 3.07).abs() < 0.05,
            "cyg x-1 {l} {b}"
        );
        let (l, b) = galactic(LANDMARKS[0].ra_deg, LANDMARKS[0].dec_deg);
        assert!(
            (l - 313.94).abs() < 0.05 && (b + 1.93).abs() < 0.05,
            "proxima {l} {b}"
        );
    }

    #[test]
    fn placing_keeps_the_distance_and_points_the_right_way() {
        let m = MILKY_WAY;
        let s = sun(&m);
        for k in LANDMARKS {
            let (l, b) = galactic(k.ra_deg, k.dec_deg);
            let p = place(&m, l, b, k.distance_ly);
            let d = ((p[0] - s[0]).powi(2) + (p[1] - s[1]).powi(2) + (p[2] - s[2]).powi(2)).sqrt();
            assert!(
                (d - k.distance_ly).abs() < 1e-9 * k.distance_ly.max(1.0),
                "{}",
                k.id
            );
            if let Some(b) = k.body {
                assert!(
                    crate::bodies::find(b).is_some(),
                    "{} names a missing body",
                    k.id
                );
            }
        }
        // l = 0 is towards the centre, l = 90° along rotation (−y at the Sun)
        let c = place(&m, 0.0, 0.0, 1000.0);
        assert!((c[0] - (s[0] - 1000.0)).abs() < 1e-9);
        let r = place(&m, 90.0, 0.0, 1000.0);
        assert!((r[1] + 1000.0).abs() < 1e-9);
    }
}

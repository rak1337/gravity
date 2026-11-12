//! A catalogue of gravitating bodies with the parameters the clock models need.
//! GM values are JPL DE440 / IAU nominal; compact-object masses are recent measurements,
//! with spins where they have been estimated.

use crate::consts::{AU, GM_EARTH, GM_SUN};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Star,
    Planet,
    Moon,
    DwarfPlanet,
    WhiteDwarf,
    NeutronStar,
    BlackHole,
}

impl Kind {
    pub fn as_str(self) -> &'static str {
        match self {
            Kind::Star => "star",
            Kind::Planet => "planet",
            Kind::Moon => "moon",
            Kind::DwarfPlanet => "dwarf planet",
            Kind::WhiteDwarf => "white dwarf",
            Kind::NeutronStar => "neutron star",
            Kind::BlackHole => "black hole",
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Body {
    pub id: &'static str,
    pub name: &'static str,
    pub kind: Kind,
    /// Gravitational parameter, m³/s².
    pub gm: f64,
    /// Mean or equatorial radius, m. For black holes, 0 (the horizon follows from GM and spin).
    pub radius: f64,
    /// Sidereal rotation period, s (negative = retrograde). 0 when unknown or irrelevant.
    pub rotation: f64,
    /// Dimensionless spin a* = Jc/(GM²) for black holes.
    pub spin: f64,
    /// Host body id and orbital semi-major axis (m) for nested potentials.
    pub host: Option<(&'static str, f64)>,
    pub note: &'static str,
}

const H: f64 = 3600.0;
const KM: f64 = 1e3;
const MS: f64 = GM_SUN;

pub const BODIES: &[Body] = &[
    Body {
        id: "sun",
        name: "Sun",
        kind: Kind::Star,
        gm: GM_SUN,
        radius: 695_700.0 * KM,
        rotation: 609.12 * H,
        spin: 0.0,
        host: None,
        note: "IAU 2015 nominal radius",
    },
    Body {
        id: "mercury",
        name: "Mercury",
        kind: Kind::Planet,
        gm: 2.203_186_8e13,
        radius: 2_440.53 * KM,
        rotation: 1407.6 * H,
        spin: 0.0,
        host: Some(("sun", 0.387_098 * AU)),
        note: "",
    },
    Body {
        id: "venus",
        name: "Venus",
        kind: Kind::Planet,
        gm: 3.248_585_92e14,
        radius: 6_051.8 * KM,
        rotation: -5832.5 * H,
        spin: 0.0,
        host: Some(("sun", 0.723_332 * AU)),
        note: "",
    },
    Body {
        id: "earth",
        name: "Earth",
        kind: Kind::Planet,
        gm: GM_EARTH,
        radius: 6_378_137.0,
        rotation: 23.934_47 * H,
        spin: 0.0,
        host: Some(("sun", 1.000_001 * AU)),
        note: "WGS84 equatorial radius",
    },
    Body {
        id: "moon",
        name: "Moon",
        kind: Kind::Moon,
        gm: 4.902_800_1e12,
        radius: 1_737.4 * KM,
        rotation: 655.72 * H,
        spin: 0.0,
        host: Some(("earth", 384_399.0 * KM)),
        note: "",
    },
    Body {
        id: "mars",
        name: "Mars",
        kind: Kind::Planet,
        gm: 4.282_837_5e13,
        radius: 3_396.19 * KM,
        rotation: 24.622_9 * H,
        spin: 0.0,
        host: Some(("sun", 1.523_679 * AU)),
        note: "",
    },
    Body {
        id: "jupiter",
        name: "Jupiter",
        kind: Kind::Planet,
        gm: 1.266_865_319e17,
        radius: 71_492.0 * KM,
        rotation: 9.925 * H,
        spin: 0.0,
        host: Some(("sun", 5.2044 * AU)),
        note: "1 bar level",
    },
    Body {
        id: "saturn",
        name: "Saturn",
        kind: Kind::Planet,
        gm: 3.793_120_62e16,
        radius: 60_268.0 * KM,
        rotation: 10.656 * H,
        spin: 0.0,
        host: Some(("sun", 9.5826 * AU)),
        note: "1 bar level",
    },
    Body {
        id: "uranus",
        name: "Uranus",
        kind: Kind::Planet,
        gm: 5.793_951_3e15,
        radius: 25_559.0 * KM,
        rotation: -17.24 * H,
        spin: 0.0,
        host: Some(("sun", 19.2184 * AU)),
        note: "1 bar level",
    },
    Body {
        id: "neptune",
        name: "Neptune",
        kind: Kind::Planet,
        gm: 6.835_099_5e15,
        radius: 24_764.0 * KM,
        rotation: 16.11 * H,
        spin: 0.0,
        host: Some(("sun", 30.11 * AU)),
        note: "1 bar level",
    },
    Body {
        id: "pluto",
        name: "Pluto",
        kind: Kind::DwarfPlanet,
        gm: 8.696e11,
        radius: 1_188.3 * KM,
        rotation: -153.29 * H,
        spin: 0.0,
        host: Some(("sun", 39.482 * AU)),
        note: "",
    },
    Body {
        id: "sirius-b",
        name: "Sirius B",
        kind: Kind::WhiteDwarf,
        gm: 1.018 * MS,
        radius: 5_840.0 * KM,
        rotation: 0.0,
        spin: 0.0,
        host: None,
        note: "Bond et al. 2017; measured redshift ≈ 80 km/s",
    },
    Body {
        id: "ns-canonical",
        name: "Neutron star (1.4 M☉)",
        kind: Kind::NeutronStar,
        gm: 1.4 * MS,
        radius: 12.0 * KM,
        rotation: 0.0,
        spin: 0.0,
        host: None,
        note: "Canonical model",
    },
    Body {
        id: "psr-j0740",
        name: "PSR J0740+6620",
        kind: Kind::NeutronStar,
        gm: 2.08 * MS,
        radius: 12.39 * KM,
        rotation: 2.886e-3,
        spin: 0.0,
        host: None,
        note: "NICER, Riley et al. 2021",
    },
    Body {
        id: "cyg-x1",
        name: "Cygnus X-1",
        kind: Kind::BlackHole,
        gm: 21.2 * MS,
        radius: 0.0,
        rotation: 0.0,
        spin: 0.9985,
        host: None,
        note: "Miller-Jones et al. 2021; spin > 0.9985",
    },
    Body {
        id: "gw150914",
        name: "GW150914 remnant",
        kind: Kind::BlackHole,
        gm: 62.0 * MS,
        radius: 0.0,
        rotation: 0.0,
        spin: 0.67,
        host: None,
        note: "LIGO/Virgo final mass and spin",
    },
    Body {
        id: "sgr-a",
        name: "Sagittarius A*",
        kind: Kind::BlackHole,
        gm: 4.297e6 * MS,
        radius: 0.0,
        rotation: 0.0,
        spin: 0.9,
        host: None,
        note: "GRAVITY 2022 mass; spin uncertain",
    },
    Body {
        id: "m87",
        name: "M87*",
        kind: Kind::BlackHole,
        gm: 6.5e9 * MS,
        radius: 0.0,
        rotation: 0.0,
        spin: 0.9,
        host: None,
        note: "EHT 2019 mass; spin uncertain",
    },
    Body {
        id: "gargantua",
        name: "Gargantua (Interstellar)",
        kind: Kind::BlackHole,
        gm: 1e8 * MS,
        radius: 0.0,
        rotation: 0.0,
        spin: 1.0 - 1.3e-14,
        host: None,
        note: "Fictional; Thorne, The Science of Interstellar",
    },
];

pub fn find(id: &str) -> Option<&'static Body> {
    BODIES.iter().find(|b| b.id == id)
}

impl Body {
    /// Gravitational radius GM/c², m.
    pub fn m_geo(&self) -> f64 {
        self.gm / crate::consts::C2
    }
    pub fn schwarzschild_radius(&self) -> f64 {
        2.0 * self.m_geo()
    }
    /// Equatorial surface speed from rotation, m/s.
    pub fn surface_speed(&self) -> f64 {
        if self.rotation == 0.0 {
            0.0
        } else {
            2.0 * std::f64::consts::PI * self.radius / self.rotation.abs()
        }
    }
}

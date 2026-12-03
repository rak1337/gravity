//! Flight through the explorer's universe.
//!
//! The explorer's warp is a rule, not the physics of a real craft: speed is set by the size of the
//! space round the ship, so crossing a galaxy and crossing the void between galaxies both take
//! seconds. The rule is the distance to the nearest galaxy's edge (or, inside one, its radius), so
//! a ship slows by itself as it closes on a galaxy and cannot run away into the void. Speed and
//! heading change at bounded rates in log speed, so the motion is continuous at every scale.
//!
//! A trip to a target is one smooth zoom and pan (van Wijk and Nuij's optimal path): the ship's
//! scale shrinks and grows along the way as a camera's view would, at a steady perceived speed.

use crate::error::{Error, Res};
use crate::universe::{self, Galaxy};

/// Seconds in a Julian year: a speed in ly/s is this many times c.
pub const YEAR_S: f64 = 365.25 * 86_400.0;
/// Full throttle covers this share of the local scale a second.
pub const TOP: f64 = 0.12;
/// Throttle 0 to 1 sweeps this many decades of speed.
pub const DECADES: f64 = 4.0;
/// Speed rises this many e-folds a second toward the throttle's, and falls faster.
const RISE: f64 = 1.8;
const FALL: f64 = 3.0;
/// The heading of the motion turns toward the nose at this rate, per second.
const TURN: f64 = 4.0;
/// The longest step integrated at once, seconds.
const SUB: f64 = 1.0 / 60.0;
/// The curvature of the trip's zoom and pan.
const RHO: f64 = 1.3;

/// The size of the space round a point, and the galaxy that sets it.
#[derive(Clone, Debug)]
pub struct Scale {
    pub length_ly: f64,
    pub galaxy: Option<Galaxy>,
    /// Distance from the galaxy's centre, ly.
    pub centre_ly: f64,
    pub inside: bool,
}

fn d3(a: [f64; 3], b: [f64; 3]) -> f64 {
    ((a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2) + (a[2] - b[2]).powi(2)).sqrt()
}

/// The scale at a point: inside a galaxy its radius, outside the distance to the nearest edge.
pub fn scale(at: [f64; 3]) -> Scale {
    let mut r = 3.0e6;
    loop {
        let (gs, _) = universe::near(at, r, 4000);
        let best = gs
            .into_iter()
            .map(|g| {
                let c = d3(g.pos, at);
                (c - g.model.radius, c, g)
            })
            .min_by(|a, b| a.0.total_cmp(&b.0));
        // the nearest edge could still lie just beyond the search, for a galaxy wider than the margin
        if let Some((edge, c, g)) = best.filter(|b| b.0 < r * 0.5 || r >= 6.0e7) {
            let inside = edge < 0.0;
            return Scale {
                length_ly: if inside {
                    g.model.radius
                } else {
                    edge.max(g.model.radius)
                },
                centre_ly: c,
                inside,
                galaxy: Some(g),
            };
        }
        if r >= 6.0e7 {
            return Scale {
                length_ly: 3.0e6,
                galaxy: None,
                centre_ly: f64::INFINITY,
                inside: false,
            };
        }
        r = (r * 4.0).min(6.0e7);
    }
}

/// The speed the throttle asks for at a scale, ly/s.
pub fn cruise(length_ly: f64, throttle: f64, boost: f64) -> f64 {
    if throttle <= 0.002 {
        return 0.0;
    }
    TOP * length_ly
        * 10f64.powf(-DECADES * (1.0 - throttle.min(1.0)))
        * (1.0 + 5.0 * boost.clamp(0.0, 1.0))
}

#[derive(Clone, Copy, Debug)]
pub struct Ship {
    pub pos: [f64; 3],
    pub vel: [f64; 3],
}

pub struct Step {
    pub ship: Ship,
    pub scale: Scale,
    pub cruise: f64,
}

fn unit(v: [f64; 3]) -> Option<[f64; 3]> {
    let l = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
    (l > 0.0 && l.is_finite()).then(|| [v[0] / l, v[1] / l, v[2] / l])
}

/// Advance the ship by `dt` seconds with the nose along `fwd`.
pub fn step(ship: Ship, fwd: [f64; 3], throttle: f64, boost: f64, dt: f64) -> Res<Step> {
    if !(0.0..=1.0).contains(&dt) {
        return Err(Error::invalid("`dt` must be between 0 and 1 s"));
    }
    if !(0.0..=1.0).contains(&throttle) || !(0.0..=1.0).contains(&boost) {
        return Err(Error::invalid(
            "`throttle` and `boost` must be between 0 and 1",
        ));
    }
    let nose = unit(fwd).ok_or_else(|| Error::invalid("`fwd` must be a direction"))?;
    if ship
        .pos
        .iter()
        .chain(ship.vel.iter())
        .any(|x| !x.is_finite())
    {
        return Err(Error::invalid(
            "The ship's place and velocity must be finite",
        ));
    }
    let mut s = ship;
    let mut sc = scale(s.pos);
    let n = (dt / SUB).ceil().max(1.0) as usize;
    let h = dt / n as f64;
    let mut want = 0.0;
    for i in 0..n {
        // the scale changes slowly against a sixtieth of a second; refresh it each eighth of a second
        if i > 0 && i % 8 == 0 {
            sc = scale(s.pos);
        }
        want = cruise(sc.length_ly, throttle, boost);
        let sp = (s.vel[0].powi(2) + s.vel[1].powi(2) + s.vel[2].powi(2)).sqrt();
        let dir = unit(s.vel).unwrap_or(nose);
        // speed: in log, so a decade takes the same time at any scale; from rest it starts at a
        // thousandth of the cruise, too slow to see
        let next = if want > 0.0 {
            let from = sp.max(want * 1e-3);
            let k = if want > from { RISE } else { FALL };
            (from.ln() + (want.ln() - from.ln()) * (1.0 - (-k * h).exp())).exp()
        } else {
            let v = sp * (-FALL * h).exp();
            if v < sc.length_ly * 1e-7 { 0.0 } else { v }
        };
        // heading: the motion swings round to the nose, so a turn carries a little drift
        let f = 1.0 - (-TURN * h).exp();
        let nd = unit([0, 1, 2].map(|k| dir[k] + (nose[k] - dir[k]) * f)).unwrap_or(nose);
        let v_new = nd.map(|x| x * next);
        s.pos = [0, 1, 2].map(|k| s.pos[k] + 0.5 * (s.vel[k] + v_new[k]) * h);
        s.vel = v_new;
    }
    Ok(Step {
        ship: s,
        scale: sc,
        cruise: want,
    })
}

/// One trip, sampled: the time, the distance covered, and the scale the ship flies at.
pub struct Trip {
    pub distance_ly: f64,
    pub duration_s: f64,
    pub path: f64,
    pub t: Vec<f64>,
    pub x: Vec<f64>,
    pub w: Vec<f64>,
    pub v: Vec<f64>,
}

/// A flight of `d` ly from a scale `w0` to a scale `w1`: the optimal zoom and pan, at a steady
/// perceived speed, easing in and out. Duration grows with the log of the zoom and the distance.
pub fn trip(d: f64, w0: f64, w1: f64, n: usize) -> Res<Trip> {
    if !(d >= 0.0 && d.is_finite()) {
        return Err(Error::invalid(
            "The distance must be finite and not negative",
        ));
    }
    if !(w0 > 0.0 && w1 > 0.0 && w0.is_finite() && w1.is_finite()) {
        return Err(Error::invalid("The start and end scales must be positive"));
    }
    if !(2..=4000).contains(&n) {
        return Err(Error::budget("`n` must be between 2 and 4000"));
    }
    let r2 = RHO * RHO;
    let lw = (w1 / w0).ln();
    // (scale, share of the distance) at a share s of the path
    type At = Box<dyn Fn(f64) -> (f64, f64)>;
    let (path, at): (f64, At) = if d < 1e-9 * w0.min(w1) {
        (
            (lw.abs() / RHO).max(1e-9),
            Box::new(move |s| (w0 * (lw * s).exp(), s)),
        )
    } else {
        let b0 = (w1 * w1 - w0 * w0 + r2 * r2 * d * d) / (2.0 * w0 * r2 * d);
        let b1 = (w1 * w1 - w0 * w0 - r2 * r2 * d * d) / (2.0 * w1 * r2 * d);
        let r0 = -b0.asinh();
        let r1 = -b1.asinh();
        let path = (r1 - r0) / RHO;
        let (ch, sh) = (r0.cosh(), r0.sinh());
        (
            path,
            Box::new(move |s| {
                let x = RHO * path * s + r0;
                let u = (w0 / r2) * (ch * x.tanh() - sh) / d;
                (w0 * ch / x.cosh(), u.clamp(0.0, 1.0))
            }),
        )
    };
    let duration = (1.6 + 0.42 * path).clamp(2.4, 9.0);
    let mut t = Vec::with_capacity(n);
    let mut x = Vec::with_capacity(n);
    let mut w = Vec::with_capacity(n);
    for i in 0..n {
        let tt = duration * i as f64 / (n - 1) as f64;
        // a soft start and stop
        let s = 0.5 - 0.5 * (std::f64::consts::PI * tt / duration).cos();
        let (wi, ui) = at(s);
        t.push(tt);
        x.push(ui * d);
        w.push(wi);
    }
    let v = (0..n)
        .map(|i| {
            let (a, b) = (i.saturating_sub(1), (i + 1).min(n - 1));
            (x[b] - x[a]) / (t[b] - t[a])
        })
        .collect();
    Ok(Trip {
        distance_ly: d,
        duration_s: duration,
        path,
        t,
        x,
        w,
        v,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_scale_is_the_galaxy_inside_and_the_gap_outside() {
        let mw = universe::milky_way();
        let inside = scale(universe::to_world(&mw, [26_700.0, 0.0, 0.0]));
        assert!(inside.inside);
        assert_eq!(inside.galaxy.as_ref().unwrap().id, "milky_way");
        assert!((inside.length_ly - mw.model.radius).abs() < 1e-6);
        // far out, the scale is the distance to some galaxy's edge, and it shrinks toward one
        let far = scale([4.0e6, 3.0e6, -2.0e6]);
        let g = far.galaxy.clone().unwrap();
        assert!(!far.inside && far.length_ly >= g.model.radius);
        let closer = scale(
            [0, 1, 2]
                .map(|k| (far.galaxy.as_ref().unwrap().pos[k] + [4.0e6, 3.0e6, -2.0e6][k]) / 2.0),
        );
        assert!(closer.length_ly < far.length_ly);
    }

    #[test]
    fn the_ship_runs_up_to_cruise_and_coasts_to_rest() {
        let mw = universe::milky_way();
        let mut s = Ship {
            pos: universe::to_world(&mw, [26_700.0, 0.0, 0.0]),
            vel: [0.0; 3],
        };
        let fwd = [1.0, 0.0, 0.0];
        let mut last = 0.0;
        for _ in 0..240 {
            let st = step(s, fwd, 0.8, 0.0, 1.0 / 60.0).unwrap();
            let sp = st.ship.vel[0];
            assert!(sp >= last, "speed only rises toward the cruise");
            last = sp;
            s = st.ship;
        }
        let want = cruise(mw.model.radius, 0.8, 0.0);
        assert!((last / want - 1.0).abs() < 0.05, "{last} vs {want}");
        // the motion follows the nose round, without a jump
        let turned = step(s, [0.0, 1.0, 0.0], 0.8, 0.0, 0.05).unwrap().ship;
        assert!(turned.vel[1] > 0.0 && turned.vel[0] > 0.0);
        let mut c = s;
        for _ in 0..600 {
            c = step(c, fwd, 0.0, 0.0, 1.0 / 30.0).unwrap().ship;
        }
        assert_eq!(c.vel, [0.0; 3]);
        // one long step is the same as many short ones
        let a = step(s, fwd, 0.5, 0.0, 0.5).unwrap().ship;
        let mut b = s;
        for _ in 0..30 {
            b = step(b, fwd, 0.5, 0.0, 0.5 / 30.0).unwrap().ship;
        }
        assert!(d3(a.pos, b.pos) / d3(a.pos, s.pos) < 1e-6);
    }

    #[test]
    fn a_trip_covers_the_distance_smoothly_and_lands_at_its_scale() {
        let tr = trip(2.5e6, 5.0e4, 7.0e4, 400).unwrap();
        assert!((tr.x[0]).abs() < 1e-6 && (tr.x[399] - 2.5e6).abs() < 1.0);
        assert!((tr.w[0] / 5.0e4 - 1.0).abs() < 1e-9 && (tr.w[399] / 7.0e4 - 1.0).abs() < 1e-6);
        assert!(tr.x.windows(2).all(|p| p[1] >= p[0]));
        assert!((2.4..=9.0).contains(&tr.duration_s));
        // the zoom rises above both ends in between, to see the way
        assert!(tr.w.iter().cloned().fold(0.0, f64::max) > 1.0e6);
        // a trip from deep in a galaxy to a star a few ly away still lands
        let near = trip(4.2, 5.0e4, 0.05, 200).unwrap();
        assert!((near.x[199] - 4.2).abs() < 1e-6);
        assert!(trip(1.0, 0.0, 1.0, 10).is_err());
    }
}

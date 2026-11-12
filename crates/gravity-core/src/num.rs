//! Numerics that keep tiny clock-rate offsets exact to the last bit.
//!
//! Clock rates near 1 lose all their information if they are formed as `1 - x` and then
//! subtracted from 1 again. Rates are therefore carried as natural logarithms and every
//! offset is recovered with `expm1`, which keeps full relative precision down to 1e-300.

/// A clock rate dτ/dt stored as its logarithm.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rate(pub f64);

impl Rate {
    pub const ONE: Rate = Rate(0.0);
    /// Rate from sqrt(1 - x), accurate for tiny x.
    pub fn sqrt_one_minus(x: f64) -> Rate {
        Rate(0.5 * (-x).ln_1p())
    }
    pub fn from_value(v: f64) -> Rate {
        Rate(v.ln())
    }
    pub fn value(self) -> f64 {
        self.0.exp()
    }
    /// 1 - dτ/dt: how much slower than the reference the clock runs (positive = slower).
    pub fn offset(self) -> f64 {
        -self.0.exp_m1()
    }
    pub fn times(self, o: Rate) -> Rate {
        Rate(self.0 + o.0)
    }
    pub fn over(self, o: Rate) -> Rate {
        Rate(self.0 - o.0)
    }
    /// Seconds lost per day relative to the reference.
    pub fn lost_per_day(self) -> f64 {
        self.offset() * crate::consts::DAY
    }
}

/// Brent's method on [a, b]; requires a sign change.
pub fn brent(f: impl Fn(f64) -> f64, mut a: f64, mut b: f64, tol: f64, max: usize) -> Option<f64> {
    let (mut fa, mut fb) = (f(a), f(b));
    if !(fa.is_finite() && fb.is_finite()) || fa * fb > 0.0 {
        return None;
    }
    if fa.abs() < fb.abs() {
        std::mem::swap(&mut a, &mut b);
        std::mem::swap(&mut fa, &mut fb);
    }
    let (mut c, mut fc, mut d) = (a, fa, a);
    let mut bisect = true;
    for _ in 0..max {
        if fb == 0.0 || (b - a).abs() < tol * (1.0 + b.abs()) {
            return Some(b);
        }
        let mut s = if fa != fc && fb != fc {
            a * fb * fc / ((fa - fb) * (fa - fc))
                + b * fa * fc / ((fb - fa) * (fb - fc))
                + c * fa * fb / ((fc - fa) * (fc - fb))
        } else {
            b - fb * (b - a) / (fb - fa)
        };
        let lo = (3.0 * a + b) / 4.0;
        let cond = !((s > lo.min(b)) && (s < lo.max(b)))
            || (bisect && (s - b).abs() >= (b - c).abs() / 2.0)
            || (!bisect && (s - b).abs() >= (c - d).abs() / 2.0);
        if cond {
            s = (a + b) / 2.0;
            bisect = true;
        } else {
            bisect = false;
        }
        let fs = f(s);
        d = c;
        c = b;
        fc = fb;
        if fa * fs < 0.0 {
            b = s;
            fb = fs;
        } else {
            a = s;
            fa = fs;
        }
        if fa.abs() < fb.abs() {
            std::mem::swap(&mut a, &mut b);
            std::mem::swap(&mut fa, &mut fb);
        }
    }
    Some(b)
}

/// Adaptive Simpson integration with an evaluation budget.
pub fn integrate(f: &impl Fn(f64) -> f64, a: f64, b: f64, tol: f64) -> f64 {
    fn rec(
        f: &impl Fn(f64) -> f64,
        a: f64,
        b: f64,
        fa: f64,
        fm: f64,
        fb: f64,
        whole: f64,
        tol: f64,
        depth: u32,
    ) -> f64 {
        let m = 0.5 * (a + b);
        let (lm, rm) = (0.5 * (a + m), 0.5 * (m + b));
        let (flm, frm) = (f(lm), f(rm));
        let left = (m - a) / 6.0 * (fa + 4.0 * flm + fm);
        let right = (b - m) / 6.0 * (fm + 4.0 * frm + fb);
        let delta = left + right - whole;
        if depth == 0 || delta.abs() <= 15.0 * tol {
            left + right + delta / 15.0
        } else {
            rec(f, a, m, fa, flm, fm, left, tol / 2.0, depth - 1)
                + rec(f, m, b, fm, frm, fb, right, tol / 2.0, depth - 1)
        }
    }
    if a == b {
        return 0.0;
    }
    let (fa, fb, fm) = (f(a), f(b), f(0.5 * (a + b)));
    let whole = (b - a) / 6.0 * (fa + 4.0 * fm + fb);
    rec(f, a, b, fa, fm, fb, whole, tol, 40)
}

/// Gauss–Legendre 16-point rule on [a, b], used where the integrand is smooth.
pub fn gauss16(f: impl Fn(f64) -> f64, a: f64, b: f64) -> f64 {
    const X: [f64; 8] = [
        0.095_012_509_837_637_44,
        0.281_603_550_779_258_9,
        0.458_016_777_657_227_4,
        0.617_876_244_402_643_8,
        0.755_404_408_355_003,
        0.865_631_202_387_831_8,
        0.944_575_023_073_232_6,
        0.989_400_934_991_649_9,
    ];
    const W: [f64; 8] = [
        0.189_450_610_455_068_5,
        0.182_603_415_044_923_6,
        0.169_156_519_395_002_5,
        0.149_595_988_816_576_7,
        0.124_628_971_255_533_9,
        0.095_158_511_682_492_8,
        0.062_253_523_938_647_9,
        0.027_152_459_411_754_1,
    ];
    let (h, m) = (0.5 * (b - a), 0.5 * (a + b));
    let mut s = 0.0;
    for i in 0..8 {
        s += W[i] * (f(m - h * X[i]) + f(m + h * X[i]));
    }
    s * h
}

/// Composite Gauss–Legendre over `n` panels.
pub fn gauss_panels(f: impl Fn(f64) -> f64, a: f64, b: f64, n: usize) -> f64 {
    let h = (b - a) / n as f64;
    (0..n)
        .map(|i| gauss16(&f, a + i as f64 * h, a + (i + 1) as f64 * h))
        .sum()
}

pub fn linspace(a: f64, b: f64, n: usize) -> impl Iterator<Item = f64> {
    let n = n.max(2);
    (0..n).map(move |i| a + (b - a) * i as f64 / (n - 1) as f64)
}

pub fn logspace(a: f64, b: f64, n: usize) -> impl Iterator<Item = f64> {
    linspace(a.ln(), b.ln(), n).map(f64::exp)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn offsets_keep_precision() {
        // 1 - sqrt(1 - 1e-20) = 5e-21 exactly to leading order; naive arithmetic gives 0.
        let r = Rate::sqrt_one_minus(1e-20);
        assert!((r.offset() / 5e-21 - 1.0).abs() < 1e-12);
    }

    #[test]
    fn brent_finds_sqrt2() {
        let x = brent(|x| x * x - 2.0, 0.0, 2.0, 1e-15, 200).unwrap();
        assert!((x - 2f64.sqrt()).abs() < 1e-13);
    }

    #[test]
    fn quadrature() {
        let v = integrate(&|x: f64| x.sin(), 0.0, std::f64::consts::PI, 1e-12);
        assert!((v - 2.0).abs() < 1e-10);
        let g = gauss_panels(|x: f64| (-x * x).exp(), -6.0, 6.0, 8);
        assert!((g - std::f64::consts::PI.sqrt()).abs() < 1e-12);
    }
}

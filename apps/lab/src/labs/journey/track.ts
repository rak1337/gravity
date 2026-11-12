import type { ResultOf } from '@gravity/engine'

export type Rocket = ResultOf<'sr.rocket'>

/** Linear interpolation of `ys` at `x` on ascending `xs`. */
export function lerp(xs: number[], ys: number[], x: number) {
  let lo = 0
  let hi = xs.length - 1
  if (x <= xs[0]!) return ys[0]!
  if (x >= xs[hi]!) return ys[hi]!
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1
    if (xs[m]! <= x) lo = m
    else hi = m
  }
  const f = (x - xs[lo]!) / (xs[hi]! - xs[lo]!)
  return ys[lo]! + f * (ys[hi]! - ys[lo]!)
}

/** The engine's worldline read at Earth time t (years). */
export function sample(R: Rocket, t: number) {
  const x = lerp(R.t, R.x, t)
  const tau = lerp(R.t, R.tau, t)
  const b = lerp(R.t, R.beta, t)
  return { t, x, tau, b, beta: Math.abs(b), gamma: lerp(R.t, R.gamma, t) }
}

export type Sample = ReturnType<typeof sample>

export function niceStep(span: number, n: number) {
  const raw = span / n
  const p = 10 ** Math.floor(Math.log10(raw))
  const m = raw / p
  return (m < 1.5 ? 1 : m < 3 ? 2 : m < 7 ? 5 : 10) * p
}

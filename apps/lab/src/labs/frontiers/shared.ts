// Drawing helpers shared by the Frontiers scenes. Geometry only: no physics lives here.
import { useRef } from 'react'

export interface Orbit {
  yaw: number
  pitch: number
}

/**
 * A perspective projector for world coordinates with z up. Returns screen x, y and a depth
 * (larger is farther) for painter's ordering.
 */
export function projector(o: Orbit, cx: number, cy: number, scale: number, dist = 6) {
  const cyw = Math.cos(o.yaw)
  const syw = Math.sin(o.yaw)
  const cp = Math.cos(o.pitch)
  const sp = Math.sin(o.pitch)
  return (x: number, y: number, z: number): [number, number, number] => {
    const xr = x * cyw - y * syw
    const yr = x * syw + y * cyw
    // Tilt: the camera looks down at the scene from `pitch` above the horizon.
    const depth = yr * cp + z * sp
    const up = z * cp - yr * sp
    const f = dist / (dist + depth)
    return [cx + xr * scale * f, cy - up * scale * f, depth]
  }
}

/** Pointer-drag orbit control for a canvas stage. */
export function useOrbit(initial: Orbit, onChange?: () => void) {
  const orbit = useRef<Orbit>({ ...initial })
  const drag = useRef<[number, number] | null>(null)
  const idle = useRef(0)
  const handlers = {
    onPointerDown: (e: React.PointerEvent) => {
      drag.current = [e.clientX, e.clientY]
      ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (!drag.current) return
      orbit.current.yaw += (e.clientX - drag.current[0]) * 0.008
      orbit.current.pitch = Math.max(-0.2, Math.min(1.45, orbit.current.pitch + (e.clientY - drag.current[1]) * 0.006))
      drag.current = [e.clientX, e.clientY]
      idle.current = performance.now()
      onChange?.()
    },
    onPointerUp: () => (drag.current = null),
    onPointerCancel: () => (drag.current = null),
  }
  /** True for a few seconds after the user last dragged, so auto-rotation waits. */
  const touched = () => drag.current !== null || performance.now() - idle.current < 4000
  return { orbit, handlers, touched }
}

/** Linear interpolation of y(x) on a sorted grid, in log–log space. */
export function interpLogLog(xs: ArrayLike<number>, ys: ArrayLike<number>, x: number): number {
  const n = xs.length
  if (!n) return NaN
  if (x <= xs[0]!) return ys[0]!
  if (x >= xs[n - 1]!) return ys[n - 1]!
  let lo = 0
  let hi = n - 1
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1
    if (xs[m]! <= x) lo = m
    else hi = m
  }
  const u = (Math.log(x) - Math.log(xs[lo]!)) / (Math.log(xs[hi]!) - Math.log(xs[lo]!))
  return Math.exp(Math.log(ys[lo]!) + u * (Math.log(ys[hi]!) - Math.log(ys[lo]!)))
}

/** Linear interpolation of y(x) on an increasing grid. */
export function interp(xs: ArrayLike<number>, ys: ArrayLike<number>, x: number): number {
  const n = xs.length
  if (!n) return NaN
  if (x <= xs[0]!) return ys[0]!
  if (x >= xs[n - 1]!) return ys[n - 1]!
  let lo = 0
  let hi = n - 1
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1
    if (xs[m]! <= x) lo = m
    else hi = m
  }
  const u = (x - xs[lo]!) / (xs[hi]! - xs[lo]!)
  return ys[lo]! + u * (ys[hi]! - ys[lo]!)
}

export const MONO = '"JetBrains Mono Variable", ui-monospace, monospace'
export const SANS = '"Instrument Sans Variable", system-ui, sans-serif'

/** Mix two #rrggbb colours. */
export function mix(a: string, b: string, u: number, alpha = 1) {
  const p = (s: string, i: number) => parseInt(s.slice(1 + 2 * i, 3 + 2 * i), 16)
  const c = [0, 1, 2].map((i) => Math.round(p(a, i) + (p(b, i) - p(a, i)) * u))
  return `rgba(${c[0]},${c[1]},${c[2]},${alpha})`
}

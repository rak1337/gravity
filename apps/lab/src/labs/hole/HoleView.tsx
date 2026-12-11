// The full-window Kerr hole. The camera glides between the poses each step asks for; dragging
// orbits it (or turns your head while falling). The picture is the shader's; the disk's
// temperature profile and the fall come from the engine.

import { useEffect, useRef, useState } from 'react'
import { reducedMotion, useFrame, useLatest, useSize } from '../../lib/hooks.ts'
import { SpacetimeRenderer, kerrGeometry, type ColourMode } from '../../lib/spacetime.ts'
import type { ResultOf } from '@gravity/engine'
import { dprCap } from '../../lib/quality.ts'

export interface Pose {
  spin: number
  incl: number
  dist: number
  fov: number
  mode: ColourMode
}

type Fall = ResultOf<'kerr.infall'>

/** Linear interpolation in a table whose `xs` increase. */
function interp(xs: number[], ys: number[], x: number) {
  if (x <= xs[0]!) return ys[0]!
  const n = xs.length - 1
  if (x >= xs[n]!) return ys[n]!
  let lo = 0
  let hi = n
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1
    if (xs[m]! <= x) lo = m
    else hi = m
  }
  const u = (x - xs[lo]!) / (xs[hi]! - xs[lo]!)
  return ys[lo]! + u * (ys[hi]! - ys[lo]!)
}

const R_OUT = 26

export function HoleView(p: {
  pose: Pose
  /** Engine disk profile (F/F_peak)^¼, 48 samples from the ISCO to R_OUT, for `pose.spin`. */
  profile: number[] | null
  /** When set, the camera falls along this engine trajectory. */
  fall: Fall | null
  falling: boolean
  onLanded: () => void
  /** Called every frame while falling with engine-interpolated values. */
  onFallFrame?: (f: { r: number; tau: number; t: number; rate: number; v: number; unit: number }) => void
  resetKey: string
  /** Where the hole sits, as a shift of the lens in units of the screen height: [right, up]. */
  lens: [number, number]
}) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const rt = useRef<SpacetimeRenderer | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [dragged, setDragged] = useState(false)
  const still = reducedMotion()

  const cur = useRef<Pose & { phi: number; yaw: number; pitch: number; lx: number; ly: number }>({
    ...p.pose,
    phi: 0.9,
    yaw: 0,
    pitch: 0,
    lx: 0,
    ly: 0,
  })
  const offset = useRef({ incl: 0 })
  // Zoom multiplies the step's camera distance; eased in log like everything else.
  const zoom = useRef({ goal: 1, now: 1 })
  const pointers = useRef(new Map<number, [number, number]>())
  const pinch = useRef<number | null>(null)
  const fallTau = useRef(0)
  const clock = useRef(0)
  const profile = useRef<Float32Array | null>(null)
  const st = useLatest({ ...p, size })

  useEffect(() => {
    profile.current = p.profile ? Float32Array.from(p.profile) : null
  }, [p.profile])

  // A new step: forget the drag offset and the head turn, restart any fall.
  useEffect(() => {
    offset.current.incl = 0
    zoom.current.goal = 1
    cur.current.yaw = 0
    cur.current.pitch = 0
    fallTau.current = 0
  }, [p.resetKey])
  useEffect(() => {
    if (p.falling) fallTau.current = 0
  }, [p.falling])

  useEffect(() => {
    if (!canvas.current) return
    try {
      rt.current = new SpacetimeRenderer(canvas.current)
    } catch (e) {
      setErr(String((e as Error).message))
    }
    return () => rt.current?.dispose()
  }, [])

  useFrame((_t, dt) => {
    const s = st.current
    const r = rt.current
    if (!r || !s.size.w) return
    clock.current += still ? 0 : dt
    const c = cur.current
    const goal = s.pose
    // Ease every camera parameter towards the step's pose; distance and field of view in log.
    const k = still ? 1 : 1 - Math.exp(-dt * 3.2)
    const incl = Math.max(2, Math.min(178, goal.incl + offset.current.incl))
    c.spin += (goal.spin - c.spin) * k
    c.incl += (incl - c.incl) * k
    c.dist = Math.exp(Math.log(c.dist) + (Math.log(goal.dist) - Math.log(c.dist)) * k)
    c.fov = Math.exp(Math.log(c.fov) + (Math.log(goal.fov) - Math.log(c.fov)) * k)
    c.mode = goal.mode
    const [lx, ly] = s.lens
    c.lx += (lx - c.lx) * k
    c.ly += (ly - c.ly) * k

    const { rh } = kerrGeometry(c.spin)
    const z = zoom.current
    z.now = Math.exp(Math.log(z.now) + (Math.log(z.goal) - Math.log(z.now)) * (still ? 1 : 1 - Math.exp(-dt * 6)))
    let radius = Math.max(rh * 1.6 + 0.4, c.dist * z.now)
    let phi = c.phi
    let beta: [number, number, number] = [0, 0, 0]
    let adapt = 0
    const F = s.fall
    if (F) {
      if (s.falling) fallTau.current += dt * (F.tau_to_horizon / 14)
      const tau = Math.min(fallTau.current, F.tau_to_horizon)
      radius = interp(F.tau, F.r, tau)
      phi = c.phi + interp(F.tau, F.phi, tau)
      const v = interp(F.tau, F.v_zamo, tau)
      beta = [-v, 0, 0]
      adapt = 1
      s.onFallFrame?.({ r: radius, tau, t: interp(F.tau, F.t, tau), rate: interp(F.tau, F.rate, tau), v, unit: F.time_unit_s })
      if (s.falling && radius < rh * 1.04) s.onLanded()
    }

    const dpr = dprCap(2)
    const t0 = performance.now()
    try {
      r.render(
        {
          metric: 'kerr',
          spin: c.spin,
          r: radius,
          theta: (c.incl * Math.PI) / 180,
          phi,
          yaw: F ? c.yaw : 0,
          pitch: F ? c.pitch : 0,
          fov: (c.fov * Math.PI) / 180,
          beta,
          lens: [c.lx, c.ly],
          disk: true,
          rOut: R_OUT,
          tMax: 9000,
          doppler: true,
          beaming: true,
          mode: c.mode,
          sky: 'stars',
          hotspot: false,
          hotspotR: 8,
          throat: 1,
          exposure: 1.0,
          bloom: 0.5,
          adapt,
          dt,
          step: 0.06,
          profile: profile.current ?? undefined,
        },
        clock.current,
        Math.round(s.size.w * dpr),
        Math.round(s.size.h * dpr),
        r.governor.scale,
      )
    } catch (e) {
      setErr(String((e as Error).message))
      rt.current = null
      return
    }
    r.governor.tick(Math.max(dt * 1000, performance.now() - t0))
  })

  const last = useRef<[number, number] | null>(null)
  const zoomBy = (f: number) => {
    const z = zoom.current
    const { rh } = kerrGeometry(cur.current.spin)
    const lo = (rh * 1.6 + 0.4) / cur.current.dist
    z.goal = Math.max(lo, Math.min(5, z.goal * f))
    if (!dragged) setDragged(true)
  }
  return (
    <div
      className="gx-hole"
      ref={ref}
      role="img"
      aria-label="A ray-traced spinning black hole with its accretion disk. Drag to move around it."
      tabIndex={0}
      onWheel={(e) => {
        if (p.fall) return
        zoomBy(Math.exp(e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015)))
      }}
      onDoubleClick={() => {
        zoom.current.goal = 1
        offset.current.incl = 0
      }}
      onKeyDown={(e) => {
        if (p.fall) return
        if (e.key === '+' || e.key === '=') zoomBy(1 / 1.25)
        else if (e.key === '-' || e.key === '_') zoomBy(1.25)
        else if (e.key === '0') zoom.current.goal = 1
      }}
      onPointerDown={(e) => {
        pointers.current.set(e.pointerId, [e.clientX, e.clientY])
        last.current = [e.clientX, e.clientY]
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        const pts = pointers.current
        if (pts.has(e.pointerId)) pts.set(e.pointerId, [e.clientX, e.clientY])
        if (pts.size >= 2) {
          // Two fingers: pinch to zoom.
          const [a, b] = [...pts.values()] as [[number, number], [number, number]]
          const d = Math.hypot(a[0] - b[0], a[1] - b[1])
          if (pinch.current && !p.fall) zoomBy(pinch.current / d)
          pinch.current = d
          last.current = null
          return
        }
        if (!last.current) return
        const dx = e.clientX - last.current[0]
        const dy = e.clientY - last.current[1]
        last.current = [e.clientX, e.clientY]
        if (p.fall) {
          cur.current.yaw += dx * 0.005
          cur.current.pitch = Math.max(-1.5, Math.min(1.5, cur.current.pitch - dy * 0.005))
        } else {
          cur.current.phi -= dx * 0.006
          offset.current.incl = Math.max(-80, Math.min(80, offset.current.incl + dy * 0.25))
        }
        if (!dragged && Math.abs(dx) + Math.abs(dy) > 2) setDragged(true)
      }}
      onPointerUp={(e) => {
        pointers.current.delete(e.pointerId)
        pinch.current = null
        last.current = null
      }}
      onPointerCancel={(e) => {
        pointers.current.delete(e.pointerId)
        pinch.current = null
        last.current = null
      }}
    >
      <canvas ref={canvas} />
      {err && <p className="gx-hole-err">This needs WebGL 2 with float render targets: {err}</p>}
      <p className="gx-hole-hint" data-gone={dragged}>
        {p.fall ? 'Drag to look around' : 'Drag to orbit, scroll or pinch to zoom'}
      </p>
    </div>
  )
}

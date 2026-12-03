// Gravity wells. Lower a clock into the field of a moon, a star, a neutron star or a black hole, and see
// how its depth slows it; then see every well a clock on a planet sits inside at once. The well's shape
// and colour are the engine's clock-rate profile drawn in 3D; every number is the engine's.

import { useEffect, useRef } from 'react'
import type { ResultOf } from '@gravity/engine'
import { css, type Rgb } from '../glyphs.ts'
import { duration, fix, length, sci, speed } from '../lib/format.ts'
import { fit, hashParam, reducedMotion, useEngine, useFrame, useLatest, usePersist, useSize } from '../lib/hooks.ts'
import { Tex } from '../lib/ui.tsx'
import { Chart } from '../shell/Chart.tsx'
import { INKS } from '../shell/inks.ts'
import { PRINT, inkHalo, inkOrb, inkSpark } from '../lib/ink2d.ts'
import { Chip, Evidence, Guide, Line, Modes, Now, Problem, Segmented, Slider, Stage, Tools } from '../shell/kit.tsx'

type Scene = 'well' | 'nested'
const SCENES = [
  ['well', 'Into the well'],
  ['nested', 'Wells inside wells'],
] as const

type Motion = 'static' | 'circular' | 'freefall'
const MOTIONS = [
  ['static', 'Hovering'],
  ['circular', 'Orbiting'],
  ['freefall', 'Falling in'],
] as const

const C = 299792458
const SPAN = 300 // the well is drawn out to this many times its inner edge

const WELL_BODIES = ['moon', 'earth', 'jupiter', 'sun', 'sirius-b', 'ns-canonical', 'sgr-a'] as const
const NESTED_BODIES = ['moon', 'earth', 'mars', 'jupiter'] as const

// Places worth a click, as distances from the centre in metres. These are inputs, not results.
const PLACES: Record<string, [string, number][]> = {
  earth: [
    ['ISS', 6371e3 + 408e3],
    ['GPS', 6371e3 + 20200e3],
    ['Geostationary', 6371e3 + 35786e3],
    ['The Moon', 384400e3],
  ],
  sun: [
    ['Parker Probe, closest', 6.9e9],
    ['Mercury', 5.79e10],
    ['Earth', 1.496e11],
  ],
  jupiter: [
    ['Io', 4.217e8],
    ['Europa', 6.709e8],
  ],
}

type Body = ResultOf<'bodies'>[number]
type Rate = ResultOf<'clock.rate'>
type Profile = ResultOf<'clock.profile'>

export default function Gravity() {
  const [scene, setScene] = usePersist<Scene>('grav.scene', 'well')
  const [id, setId] = usePersist('grav.body', 'ns-canonical')
  const [x, setX] = usePersist('grav.x', 3) // distance as a multiple of the inner edge
  const [motion, setMotion] = usePersist<Motion>('grav.motion', 'static')
  const [nid, setNid] = usePersist('grav.nested.body', 'earth')
  const [alt, setAlt] = usePersist('grav.nested.alt', 1)
  // a body named in the address (from the galaxy, say) takes the well
  useEffect(() => {
    const b = hashParam('body')
    if (!b) return
    setId(b)
    setScene('well')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const bodies = useEngine('bodies', {})
  const body = bodies.data?.find((b) => b.id === id) ?? null
  // The inner edge: the surface, or just outside the horizon.
  const lo = body ? (body.radius_m > body.rs_m ? body.radius_m / body.rs_m : 1.0001) : null
  const xx = Math.min(SPAN, Math.max(1, x))
  const well = scene === 'well' && body && lo
  const profile = useEngine('clock.profile', well ? { body: id, n: 160, from_r_over_rs: lo, to_r_over_rs: lo * SPAN } : null)
  const rate = useEngine('clock.rate', well ? { body: id, r_over_rs: lo * xx, motion } : null)
  const nested = useEngine('clock.nested', scene === 'nested' ? { body: nid, altitude_m: alt } : null)
  const nb = bodies.data?.find((b) => b.id === nid) ?? null
  const error = [bodies, profile, rate, nested].map((q) => q.error).find(Boolean)
  const R = rate.data

  const hole = !!body?.horizon_m
  const places: [string, number][] = []
  if (body && lo) {
    places.push([hole ? 'Just outside the horizon' : 'The surface', 1])
    if (lo < 1.5) places.push(['Photon sphere', 1.5 / lo])
    if (lo < 3) places.push(['Innermost stable orbit', 3 / lo])
    for (const [n, r] of PLACES[id] ?? []) places.push([n, r / body.rs_m / lo])
  }

  const tools =
    scene === 'well' ? (
      <Tools>
        {WELL_BODIES.map((b) => {
          const d = bodies.data?.find((q) => q.id === b)
          return d ? (
            <Chip key={b} on={id === b} onClick={() => setId(b)}>
              {d.name.replace(' (1.4 M☉)', '')}
            </Chip>
          ) : null
        })}
        <Slider
          name="Distance from the centre"
          wide
          log
          value={xx}
          min={1}
          max={SPAN}
          onChange={setX}
          format={(v) => (body && lo ? length(v * lo * body.rs_m) : '')}
        />
        {places.map(([n, v]) => (
          <Chip key={n} on={Math.abs(Math.log(v / xx)) < 2e-3} onClick={() => setX(v)}>
            {n}
          </Chip>
        ))}
        <Segmented label="How the clock moves" value={motion} options={MOTIONS} onChange={setMotion} />
      </Tools>
    ) : (
      <Tools>
        {NESTED_BODIES.map((b) => {
          const d = bodies.data?.find((q) => q.id === b)
          return d ? (
            <Chip key={b} on={nid === b} onClick={() => setNid(b)}>
              {d.name}
            </Chip>
          ) : null
        })}
        <Slider name="Height above the ground" wide log value={alt} min={1} max={1e9} onChange={setAlt} format={(v) => length(v)} />
      </Tools>
    )

  let readout: React.ReactNode = null
  if (scene === 'well' && R) {
    const g = R.gravity_only
    readout = (
      <>
        <Line k="dτ/dt" ink="warm">
          <span className="gx-m">
            <b>{R.offset < 1e-4 ? `1 − ${sci(R.offset, 4)}` : fix(R.rate, 6)}</b> <span className="gx-dim">seconds here per second far away</span>
          </span>
          <Evidence kind={R.kind} title={R.model} />
        </Line>
        <Line k="Δτ" ink="hot">
          <span className="gx-m">
            <b>{duration(-R.per_day_s)}</b> <span className="gx-dim">lost a day against a clock far away</span>
          </span>
        </Line>
        {motion !== 'static' && (
          <Line k="v" ink="cool">
            <span className="gx-m">
              <b>{R.local_beta < 0.01 ? speed(R.local_beta * C) : `${fix(R.local_beta, 4)} c`}</b>{' '}
              <span className="gx-dim">{motion === 'circular' ? 'orbital speed, measured here' : 'falling speed, measured here'}</span>
            </span>
          </Line>
        )}
        {motion !== 'static' && (
          <Line k="depth" ink="mid">
            <span className="gx-m">
              <b>{g.offset < 1e-4 ? `1 − ${sci(g.offset, 4)}` : fix(g.rate, 6)}</b> <span className="gx-dim">from depth alone, the rest is motion</span>
            </span>
          </Line>
        )}
        <Line k="z" ink="hot">
          <span className="gx-m">
            <b>{sci(g.redshift, 4)}</b> <span className="gx-dim">how much light from here is stretched on the way out</span>
          </span>
        </Line>
        <Line k="g" ink="mid">
          <span className="gx-m">
            <b>{sci(R.g_local, 3)} m/s²</b> <span className="gx-dim">felt holding still here</span>
          </span>
        </Line>
        <Line k="escape" ink="cool">
          <span className="gx-m">
            <b>{R.escape_beta < 0.01 ? speed(R.escape_beta * C) : `${fix(R.escape_beta, 4)} c`}</b> <span className="gx-dim">needed to leave for good</span>
          </span>
        </Line>
        <Line k="weak" ink="none">
          <span className="gx-m">
            <b>{sci(R.weak_field_estimate, 4)}</b> <span className="gx-dim">the weak-field estimate of the slowing</span>
          </span>
        </Line>
      </>
    )
  } else if (scene === 'nested' && nested.data) {
    const N = nested.data
    readout = (
      <>
        <Line k="dτ/dt" ink="warm">
          <span className="gx-m">
            <b>1 − {sci(N.offset, 4)}</b> <span className="gx-dim">against a clock far from everything</span>
          </span>
          <Evidence kind={N.kind} title={N.model} />
        </Line>
        <Line k="Δτ" ink="hot">
          <span className="gx-m">
            <b>{duration(-N.per_day_s)}</b> <span className="gx-dim">lost a day, every well and motion together</span>
          </span>
        </Line>
        <Line k="year" ink="cool">
          <span className="gx-m">
            <b>{duration(-N.per_year_s)}</b> <span className="gx-dim">lost a year</span>
          </span>
        </Line>
      </>
    )
  }

  const P = profile.data
  const inset =
    scene === 'well' && P && lo ? (
      <Chart
        label="How much slower a clock runs, against distance"
        height={180}
        xLog
        xLabel="distance, in Schwarzschild radii"
        yLabel="1 − dτ/dt"
        series={[
          { x: P.r_over_rs, y: P.circular_offset.map((v) => v ?? NaN), ink: INKS.cool, width: 1.5, dash: [4, 3] },
          { x: P.r_over_rs, y: P.static_offset, ink: INKS.warm, width: 2 },
        ]}
        points={R ? [{ x: R.r_over_rs, y: R.offset, ink: INKS.mid }] : []}
      />
    ) : null

  return (
    <>
      <Modes label="What to look at" value={scene} options={SCENES} onChange={setScene} />
      {tools}
      <Stage
        readout={
          <>
            {readout}
            <Problem error={error} />
          </>
        }
        inset={inset}
      >
        {scene === 'well' ? (
          <Well body={body} profile={P} R={R} frac={Math.log(xx) / Math.log(SPAN)} motion={motion} />
        ) : (
          <Nested N={nested.data} body={nb} />
        )}
      </Stage>
      <GravityGuide scene={scene} R={R} N={nested.data} body={body} nb={nb} motion={motion} />
    </>
  )
}

// ── the well ──

const mix = (a: readonly number[], b: readonly number[], t: number): Rgb => [
  Math.round(a[0]! + (b[0]! - a[0]!) * t),
  Math.round(a[1]! + (b[1]! - a[1]!) * t),
  Math.round(a[2]! + (b[2]! - a[2]!) * t),
]
/** Fast clocks are cool blue-white, slow ones warm, the slowest hydrogen red. */
/** The print's inks in order of a clock slowing: azure, teal, gold, vermilion, magenta. */
const RAMP: readonly Rgb[] = [PRINT.azure, PRINT.teal, PRINT.gold, PRINT.vermilion, PRINT.magenta]
const ramp = (u: number): Rgb => {
  const x = Math.min(0.9999, Math.max(0, u)) * (RAMP.length - 1)
  const i = Math.floor(x)
  return mix(RAMP[i]!, RAMP[i + 1]!, x - i)
}

const BODY_INK: Record<string, Rgb> = {
  moon: [178, 206, 214],
  earth: [52, 150, 232],
  jupiter: [238, 146, 84],
  sun: PRINT.gold,
  'sirius-b': PRINT.foam,
  'ns-canonical': [128, 184, 255],
}

type Pulse = { born: number; angle: number }

/** The well in 3D. Its depth at each distance is how much slower a clock sits there (the engine's
 * profile), against the deepest point shown, and its colour runs from fast to slow on a log scale.
 * A clock sits on the surface and ticks at the engine's rate; each tick sends a pulse of light up and
 * out, and the pulse reddens by the engine's redshift on the way. */
function Well({ body, profile, R, frac, motion }: { body: Body | null; profile: Profile | null; R: Rate | null; frac: number; motion: Motion }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const st = useLatest({ body, profile, R, frac, motion, size })
  const still = reducedMotion()
  const s = useRef({
    yaw: 0.5,
    tilt: 0.42,
    spin: 0,
    here: 0,
    far: 0,
    t: 0,
    angle: -0.9,
    fall: 0,
    frac: frac,
    rate: 1,
    pulses: [] as Pulse[],
    drag: null as null | { x: number; y: number; yaw: number; tilt: number },
    depth: [] as number[],
  })

  useFrame((_, dtRaw) => {
    const c = canvas.current
    const { body, profile, R, frac, motion, size } = st.current
    if (!c || !size.w) return
    const W = size.w
    const H = size.h
    const g = fit(c, W, H)
    g.clearRect(0, 0, W, H)
    const S = s.current
    const dt = still ? 0 : Math.min(0.05, dtRaw)
    S.t += dt
    if (!S.drag) S.yaw += dt * 0.05
    const ez = still ? 1 : Math.min(1, dtRaw * 3)
    S.frac += (frac - S.frac) * ez
    const target = R?.rate ?? 1
    S.rate += (target - S.rate) * ez

    const off = profile?.static_offset
    if (!off || off.length < 2) return
    const n = off.length
    // Depth of each ring, eased toward the profile so changing body reshapes the well smoothly.
    const top = off[0]!
    if (S.depth.length !== n) S.depth = off.map((v) => v / top)
    for (let i = 0; i < n; i++) S.depth[i]! += (off[i]! / top - S.depth[i]!) * ez
    const lmin = Math.log(off[n - 1]!)
    const lmax = Math.log(top)
    const shade = (i: number) => (Math.log(off[i]!) - lmin) / (lmax - lmin || 1)

    const narrow = W < 560
    const cx = W * 0.5
    const cy = H * (narrow ? 0.3 : 0.28)
    const R1 = Math.min(W * (narrow ? 0.48 : 0.42), H * 0.95)
    const R0 = R1 * 0.06
    const D = H * (narrow ? 0.5 : 0.56)
    const cosT = Math.cos(S.tilt)
    const sinT = Math.sin(S.tilt)
    const rho = (u: number) => R0 + (R1 - R0) * u
    const depthAt = (u: number) => {
      const f = u * (n - 1)
      const i = Math.min(n - 2, Math.floor(f))
      return S.depth[i]! + (S.depth[i + 1]! - S.depth[i]!) * (f - i)
    }
    const P = (u: number, a: number): [number, number] => {
      const r = rho(u)
      const x = r * Math.cos(a + S.yaw)
      const y = r * Math.sin(a + S.yaw)
      const z = -D * depthAt(u)
      return [cx + x, cy + y * cosT - z * sinT]
    }

    // The throat's glow, under everything.
    const bx = cx
    const by = cy + D * depthAt(0) * sinT
    const ink = body ? (body.horizon_m ? INKS.hot : BODY_INK[body.id] ?? INKS.mid) : INKS.mid
    inkHalo(g, bx, by, R0 * 0.9, R0 * 6, ink, body?.horizon_m ? 0.16 : 0.3, 6)

    // Rings, from the rim inward, each brighter and warmer as clocks slow.
    const RINGS = 26
    const SEG = 96
    g.lineWidth = 1
    for (let k = RINGS; k >= 0; k--) {
      const u = k / RINGS
      const col = ramp(shade(Math.round(u * (n - 1))))
      g.strokeStyle = css(col, 0.16 + 0.5 * (1 - u) ** 2)
      g.beginPath()
      for (let j = 0; j <= SEG; j++) {
        const [px, py] = P(u, (j / SEG) * Math.PI * 2)
        if (j) g.lineTo(px, py)
        else g.moveTo(px, py)
      }
      g.stroke()
    }
    // Spokes, running down the wall.
    const SPOKES = 36
    for (let j = 0; j < SPOKES; j++) {
      const a = (j / SPOKES) * Math.PI * 2
      for (let k = 0; k < RINGS; k++) {
        const u0 = k / RINGS
        const u1 = (k + 1) / RINGS
        const [x0, y0] = P(u0, a)
        const [x1, y1] = P(u1, a)
        g.strokeStyle = css(ramp(shade(Math.round(u0 * (n - 1)))), 0.08 + 0.3 * (1 - u0) ** 2)
        g.beginPath()
        g.moveTo(x0, y0)
        g.lineTo(x1, y1)
        g.stroke()
      }
    }

    // The body at the bottom.
    const br = R0 * 0.9
    if (body?.horizon_m) {
      g.fillStyle = '#000'
      g.beginPath()
      g.ellipse(bx, by, br, br * Math.max(0.35, cosT), 0, 0, Math.PI * 2)
      g.fill()
      g.strokeStyle = css(INKS.warm, 0.8)
      g.lineWidth = 1.5
      g.stroke()
    } else {
      inkOrb(g, bx, by, br, [mix(ink, PRINT.night, 0.55), mix(ink, PRINT.night, 0.25), ink, mix(ink, PRINT.foam, 0.55)], -0.55, -0.6)
    }

    // Where the clock is, and how it moves.
    const u = S.frac
    if (motion === 'circular' && R) S.angle += dt * (0.25 + 1.4 * (1 - u) ** 2)
    if (motion === 'freefall') S.fall = (S.fall + dt * 0.35) % 1
    // Ticks: the clock here at the engine's rate, the clock far away at one.
    const T0 = 1.1
    const before = S.here
    S.here += (dt * S.rate) / T0
    S.far += dt / T0
    if (Math.floor(S.here) > Math.floor(before)) S.pulses.push({ born: S.t, angle: S.angle })
    const [qx, qy] = P(u, S.angle)

    // The orbit, or the path it fell along.
    if (motion === 'circular') {
      g.strokeStyle = css(INKS.mid, 0.35)
      g.setLineDash([2, 5])
      g.beginPath()
      for (let j = 0; j <= SEG; j++) {
        const [px, py] = P(u, (j / SEG) * Math.PI * 2)
        if (j) g.lineTo(px, py)
        else g.moveTo(px, py)
      }
      g.stroke()
      g.setLineDash([])
    } else if (motion === 'freefall') {
      g.strokeStyle = css(INKS.mid, 0.3)
      g.setLineDash([2, 5])
      g.beginPath()
      for (let k = 0; k <= 40; k++) {
        const [px, py] = P(u + (1 - u) * (k / 40), S.angle)
        if (k) g.lineTo(px, py)
        else g.moveTo(px, py)
      }
      g.stroke()
      g.setLineDash([])
      // A mote sliding down the same path, again and again.
      const [mx, my] = P(1 - (1 - u) * S.fall ** 2, S.angle)
      g.fillStyle = css(INKS.mid, 0.6 * (1 - S.fall))
      g.beginPath()
      g.arc(mx, my, 2, 0, Math.PI * 2)
      g.fill()
    }

    // Pulses climbing out, reddening by the engine's redshift as they go.
    const red = R?.gravity_only.offset ?? 0
    const LIFE = 2.2
    S.pulses = S.pulses.filter((p) => S.t - p.born < LIFE)
    for (const p of S.pulses) {
      const f = (S.t - p.born) / LIFE
      const pu = u + (1 - u) * f
      const [px, py] = P(pu, p.angle)
      const col = mix(INKS.cool, INKS.hot, Math.min(1, red * f))
      const rad = 3 + f * 6
      inkSpark(g, px, py, rad * 0.55, col, 1 - f)
    }

    // The clock on the surface, with a dial above it.
    g.fillStyle = css(INKS.mid, 1)
    g.beginPath()
    g.arc(qx, qy, 3.5, 0, Math.PI * 2)
    g.fill()
    const dr = narrow ? 15 : 19
    const dx = qx
    const dy = qy - dr - 16
    g.strokeStyle = css(INKS.mid, 0.25)
    g.beginPath()
    g.moveTo(qx, qy - 5)
    g.lineTo(dx, dy + dr)
    g.stroke()
    dial(g, dx, dy, dr, S.here, ramp(shade(Math.round(u * (n - 1)))))
    // The far clock, in the corner, above the rim.
    const fr = narrow ? 17 : 22
    const fx = narrow ? W - fr - 18 : W - fr - 36
    const fy = narrow ? fr + 24 : fr + 34
    dial(g, fx, fy, fr, S.far, INKS.cool)

    g.font = `italic 500 ${narrow ? 13 : 15}px "Literata Variable", Georgia, serif`
    g.textBaseline = 'alphabetic'
    g.textAlign = 'center'
    label(g, 'your clock', dx, dy - dr - 8)
    g.textAlign = 'right'
    label(g, 'a clock far away', fx - fr - 10, fy + 5)
  })

  const down = (e: React.PointerEvent) => {
    ;(e.target as HTMLElement).setPointerCapture?.(e.pointerId)
    const S = s.current
    S.drag = { x: e.clientX, y: e.clientY, yaw: S.yaw, tilt: S.tilt }
  }
  const move = (e: React.PointerEvent) => {
    const S = s.current
    if (!S.drag) return
    S.yaw = S.drag.yaw + (e.clientX - S.drag.x) * 0.008
    S.tilt = Math.min(1.25, Math.max(0.15, S.drag.tilt + (e.clientY - S.drag.y) * 0.004))
  }
  const up = () => (s.current.drag = null)
  const key = (e: React.KeyboardEvent) => {
    const S = s.current
    if (e.key === 'ArrowLeft') S.yaw -= 0.15
    else if (e.key === 'ArrowRight') S.yaw += 0.15
    else if (e.key === 'ArrowUp') S.tilt = Math.max(0.15, S.tilt - 0.08)
    else if (e.key === 'ArrowDown') S.tilt = Math.min(1.25, S.tilt + 0.08)
    else return
    e.preventDefault()
  }

  return (
    <div
      className="gx-earth"
      ref={ref}
      role="img"
      tabIndex={0}
      aria-label={`The gravity well of ${body?.name ?? 'a body'}, drawn so its depth is how much slower clocks run. Drag or use the arrow keys to turn it.`}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onKeyDown={key}
    >
      <canvas ref={canvas} />
    </div>
  )
}

function dial(g: CanvasRenderingContext2D, x: number, y: number, r: number, phase: number, ink: Rgb) {
  g.fillStyle = 'rgba(0,0,0,0.75)'
  g.beginPath()
  g.arc(x, y, r, 0, Math.PI * 2)
  g.fill()
  g.strokeStyle = css(ink, 0.7)
  g.lineWidth = 1.2
  g.stroke()
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2
    g.strokeStyle = css(ink, 0.4)
    g.beginPath()
    g.moveTo(x + Math.cos(a) * r * 0.78, y + Math.sin(a) * r * 0.78)
    g.lineTo(x + Math.cos(a) * r * 0.9, y + Math.sin(a) * r * 0.9)
    g.stroke()
  }
  // One revolution is twelve ticks; the hand steps once a tick.
  const a = (Math.floor(phase) / 12) * Math.PI * 2 - Math.PI / 2
  g.strokeStyle = css(ink, 1)
  g.lineWidth = 1.6
  g.beginPath()
  g.moveTo(x, y)
  g.lineTo(x + Math.cos(a) * r * 0.72, y + Math.sin(a) * r * 0.72)
  g.stroke()
}

function label(g: CanvasRenderingContext2D, text: string, x: number, y: number) {
  g.lineWidth = 4
  g.strokeStyle = 'rgba(0,0,0,0.85)'
  g.strokeText(text, x, y)
  g.fillStyle = css(INKS.mid, 0.85)
  g.fillText(text, x, y)
}

// ── wells inside wells ──

/** A depth gauge: the clock's total slowing as a shaft, cut into the share each well and each motion adds. */
function Nested({ N, body }: { N: ResultOf<'clock.nested'> | null; body: Body | null }) {
  if (!N) return null
  const terms = N.terms.map((t) => ({ ...t, size: Math.abs(t.value) }))
  const total = terms.reduce((a, t) => a + t.size, 0) || 1
  const motionTerm = (l: string) => /motion/i.test(l)
  // Lay the shaft out, then push labels apart so thin slices never overlap.
  let y = 0
  let last = -Infinity
  const rows = terms.map((t) => {
    const h = Math.max(2, (t.size / total) * 420)
    const top = 40 + y
    y += h
    const ly = Math.max(top + h / 2, last + 50)
    last = ly
    return { ...t, h, top, ly }
  })
  return (
    <div className="gx-fill gx-nested">
      <svg viewBox="0 0 600 520" preserveAspectRatio="xMidYMid meet" role="img" aria-label={`How each well and motion adds to the slowing of a clock on ${body?.name ?? 'this body'}`}>
        <defs>
          <linearGradient id="nest-warm" x1="0" x2="1">
            <stop offset="0" stopColor={css(INKS.warm, 0.25)} />
            <stop offset="0.5" stopColor={css(INKS.warm, 0.75)} />
            <stop offset="1" stopColor={css(INKS.warm, 0.25)} />
          </linearGradient>
          <linearGradient id="nest-cool" x1="0" x2="1">
            <stop offset="0" stopColor={css(INKS.cool, 0.2)} />
            <stop offset="0.5" stopColor={css(INKS.cool, 0.6)} />
            <stop offset="1" stopColor={css(INKS.cool, 0.2)} />
          </linearGradient>
        </defs>
        <line x1="40" x2="560" y1="40" y2="40" stroke={css(INKS.mid, 0.35)} />
        <text x="40" y="28" className="gx-nested-cap">
          a clock far from everything
        </text>
        {rows.map((t) => {
          const m = motionTerm(t.label)
          return (
            <g key={t.label}>
              <rect x="140" width="120" y={t.top} height={t.h} fill={`url(#nest-${m ? 'cool' : 'warm'})`} />
              <line x1="140" x2="260" y1={t.top + t.h} y2={t.top + t.h} stroke="#000" strokeWidth="1.5" />
              <path d={`M264 ${t.top + t.h / 2} L284 ${t.top + t.h / 2} L300 ${t.ly}`} fill="none" stroke={css(INKS.mid, 0.3)} />
              <text x="308" y={t.ly - 3} className="gx-nested-name">
                {t.label}
              </text>
              <text x="308" y={t.ly + 17} className="gx-nested-val">
                {sci(t.size, 3)}
              </text>
            </g>
          )
        })}
        <line x1="40" x2="560" y1={40 + y} y2={40 + y} stroke={css(INKS.hot, 0.6)} strokeDasharray="3 4" />
        <text x="40" y={40 + y + 24} className="gx-nested-cap">
          your clock, slower by {sci(N.offset, 3)} in all
        </text>
      </svg>
    </div>
  )
}

// ── guide ──

function GravityGuide({ scene, R, N, body, nb, motion }: { scene: Scene; R: Rate | null; N: ResultOf<'clock.nested'> | null; body: Body | null; nb: Body | null; motion: Motion }) {
  if (scene === 'well')
    return (
      <Guide title="Deeper means slower">
        <Now title={R ? `Here a clock loses ${duration(-R.per_day_s)} a day` : 'Asking the engine'} kind={R?.kind}>
          {R ? R.model : null}
        </Now>
        <p>
          The funnel is the field of {body?.name ?? 'the body'}, drawn so that its depth at each distance is how much
          slower a clock runs there. Its colour runs from blue-white where clocks keep near-perfect time to red where
          they lag most. Its shape is the same story the chart tells: the slowing falls off roughly as one over distance.
        </p>
        <p>
          Your clock sits on the wall. Each tick sends a pulse of light up and out to a clock far away. The pulses
          leave at the slow rate they are made and arrive no faster, so the far clock sees yours run slow. The light
          reddens by the same factor on the way, which is the gravitational redshift.
        </p>
        <p>
          {motion === 'static'
            ? 'Hovering costs nothing in speed but needs a rocket, or a floor, pushing up.'
            : motion === 'circular'
              ? 'An orbiting clock adds its speed to its depth. Close in, the speed of a low orbit costs more than the height gains; far enough out, height wins. Slide outward around Earth to find where they cross.'
              : 'A clock falling from far away arrives at escape speed, so motion and depth slow it by the same amount.'}{' '}
          Around a planet the effect is a few parts in a billion. Around a neutron star it is tens of percent; at a black
          hole&rsquo;s horizon a hovering clock stops altogether.
        </p>
        <p>
          The weak-field estimate in the readout is the first term of the full answer. Compare it with the exact rate
          near a neutron star to see where that estimate gives out.
        </p>
        <Tex block>{String.raw`\frac{d\tau}{dt}=\sqrt{1-\frac{r_s}{r}}\;\approx\;1-\frac{GM}{rc^2}`}</Tex>
      </Guide>
    )
  return (
    <Guide title="Every well at once">
      <Now title={N ? `On ${nb?.name ?? 'this body'}, slower by ${sci(N.offset, 3)}` : 'Asking the engine'} kind={N?.kind}>
        {N ? N.model : null}
      </Now>
      <p>
        A clock on {nb?.name ?? 'a planet'} sits in the planet&rsquo;s well, which sits in the Sun&rsquo;s, and it
        is carried around by the planet&rsquo;s spin and orbit. In the weak field these simply add. The shaft shows the
        total, cut into the share each piece contributes.
      </p>
      <p>
        On Earth the Sun&rsquo;s well is the deepest part by far, many times Earth&rsquo;s own. You never notice
        because every clock nearby shares it. What GPS and laboratory clocks measure is only the small difference between
        two places in Earth&rsquo;s own well.
      </p>
      <p>Raise the height to see the planet&rsquo;s share shrink while the Sun&rsquo;s stays put.</p>
      <Tex block>{String.raw`\frac{d\tau}{dt}\approx1-\sum_i\frac{GM_i}{r_ic^2}-\frac{v^2}{2c^2}`}</Tex>
    </Guide>
  )
}

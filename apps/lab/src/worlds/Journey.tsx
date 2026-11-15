// Journeys. A ship accelerates out, flips, brakes, and comes home; the crew has aged less. Seen as the
// voyage itself with light pulses passing between ship and Earth, as a map of spacetime, and as the
// textbook twin paradox. Every number is the engine's; the drawings read the engine's worldline.

import { useRef, useState } from 'react'
import type { ResultOf } from '@gravity/engine'
import { css, type Rgb } from '../glyphs.ts'
import { fix, nines, sci } from '../lib/format.ts'
import { fit, reducedMotion, useEngine, useFrame, useLatest, usePersist, useSize } from '../lib/hooks.ts'
import { Tex } from '../lib/ui.tsx'
import { lerp, niceStep, sample, type Rocket } from '../labs/journey/track.ts'
import { Chart } from '../shell/Chart.tsx'
import { INKS } from '../shell/inks.ts'
import { Chip, Evidence, Guide, Line, Modes, Now, Play, Problem, Slider, Stage, Tools } from '../shell/kit.tsx'

type Scene = 'voyage' | 'map' | 'twin'
const SCENES = [
  ['voyage', 'The voyage'],
  ['map', 'Spacetime map'],
  ['twin', 'The twin paradox'],
] as const

const TRIPS: [string, number][] = [
  ['Proxima b', 4.2465],
  ['Vega', 25],
  ['Pleiades', 444],
  ['Galactic centre', 26670],
  ['Andromeda', 2.5e6],
]

const years = (y: number) => (Math.abs(y) >= 1e4 ? `${sci(y, 3)} yr` : `${fix(y, Math.abs(y) < 10 ? 2 : 1)} yr`)
const ly = (v: number) => `${v < 1e4 ? fix(v, v < 10 ? 2 : 1) : sci(v, 3)} ly`
const FONT = '"Literata Variable", Georgia, serif'

export default function Journey() {
  const [scene, setScene] = usePersist<Scene>('journey.scene', 'voyage')
  const [dist, setDist] = usePersist('journey.d', 4.2465)
  const [accel, setAccel] = usePersist('journey.g', 1)
  const [capOn, setCapOn] = usePersist('journey.capOn', false)
  const [cap, setCap] = usePersist('journey.cap', 0.5)
  const [round, setRound] = usePersist('journey.round', true)
  const [tb, setTb] = usePersist('twin.b', 0.8)
  const [td, setTd] = usePersist('twin.d', 4)
  const [p, setP] = useState(0.62)
  const [playing, setPlaying] = usePersist('journey.playing', true)
  const still = reducedMotion()

  const rocket = useEngine('sr.rocket', scene === 'twin' ? null : { distance_ly: dist, accel_g: accel, max_beta: capOn ? cap : null, round_trip: round, n: 800 })
  const twin = useEngine('sr.twin', scene === 'twin' ? { beta: tb, distance_ly: td } : null)
  const R = rocket.data
  useFrame((_, dt) => setP((q) => (q + dt / 16) % 1), playing && !still && scene !== 'twin')
  const at = R ? sample(R, p * R.earth_time_yr) : null
  const place = TRIPS.find(([, d]) => Math.abs(d / dist - 1) < 1e-3)?.[0] ?? `${ly(dist)} out`
  const error = [rocket, twin].map((q) => q.error).find(Boolean)

  const phase = (() => {
    if (!R || !at) return ''
    let acc = 0
    for (const ph of R.phases) {
      acc += ph.earth_yr
      if (at.t <= acc + 1e-12) return ph.phase
    }
    return 'home'
  })()

  const tools =
    scene === 'twin' ? (
      <Tools>
        <Slider name="Cruise speed" wide value={tb} min={0.01} max={0.9999} onChange={setTb} format={(v) => `${fix(v, 4)} c`} />
        <Slider name="Distance to the turnaround" wide log value={td} min={0.1} max={1000} onChange={setTd} format={ly} />
      </Tools>
    ) : (
      <Tools>
        <Play playing={playing} onClick={() => setPlaying(!playing)} label={playing ? 'Pause' : 'Play'} />
        <Slider
          name="Along the trip, by Earth's clock"
          wide
          value={p}
          min={0}
          max={1}
          onChange={(v) => (setPlaying(false), setP(v))}
          format={(v) => (R ? years(v * R.earth_time_yr) : '')}
        />
        <Slider name="Distance" wide log value={dist} min={0.1} max={3e6} onChange={setDist} format={ly} />
        {TRIPS.map(([n, d]) => (
          <Chip key={n} on={Math.abs(d / dist - 1) < 1e-3} onClick={() => setDist(d)}>
            {n}
          </Chip>
        ))}
        <Slider name="Thrust, felt aboard" wide log value={accel} min={0.05} max={20} onChange={setAccel} format={(v) => `${fix(v, 2)} g`} />
        <Chip on={round} onClick={() => setRound(!round)}>
          Come home again
        </Chip>
        <Chip on={capOn} onClick={() => setCapOn(!capOn)}>
          Coast at a top speed
        </Chip>
        {capOn && <Slider name="Top speed" wide value={cap} min={0.01} max={0.9999} onChange={setCap} format={(v) => `${fix(v, 4)} c`} />}
      </Tools>
    )

  let readout: React.ReactNode = null
  if (scene !== 'twin' && R) {
    readout = (
      <>
        <Line k="τ" ink="warm">
          <span className="gx-m">
            <b>{years(R.ship_time_yr)}</b> <span className="gx-dim">the crew ages, start to finish</span>
          </span>
          <Evidence kind={R.kind} title={R.model} />
        </Line>
        <Line k="t" ink="mid">
          <span className="gx-m">
            <b>{years(R.earth_time_yr)}</b> <span className="gx-dim">Earth ages</span>
          </span>
        </Line>
        <Line k="Δ" ink="hot">
          <span className="gx-m">
            <b>{years(R.difference_yr)}</b> <span className="gx-dim">the gap when they meet again</span>
          </span>
        </Line>
        <Line k="β max" ink="cool">
          <span className="gx-m">
            <b>{R.one_minus_peak_beta < 1e-3 ? `1 − ${sci(R.one_minus_peak_beta, 3)}` : `${fix(R.peak_beta, 4)} c`}</b>{' '}
            <span className="gx-dim">top speed, γ {sci(R.peak_gamma, 4)}</span>
          </span>
        </Line>
        {at && (
          <Line k="now" ink="warm">
            <span className="gx-m">
              <b>{years(at.tau)}</b> <span className="gx-dim">aboard, {years(at.t)} on Earth, {phase}</span>
            </span>
          </Line>
        )}
        {at && (
          <Line k="β" ink="cool">
            <span className="gx-m">
              <b>{at.beta > 0.999 ? nines(1 - at.beta) : `${fix(at.beta, 4)} c`}</b> <span className="gx-dim">speed right now</span>
            </span>
          </Line>
        )}
      </>
    )
  } else if (scene === 'twin' && twin.data) {
    const T = twin.data
    readout = (
      <>
        <Line k="τ" ink="warm">
          <span className="gx-m">
            <b>{years(T.ship_time_yr)}</b> <span className="gx-dim">the travelling twin ages</span>
          </span>
          <Evidence kind={T.kind} title={T.model} />
        </Line>
        <Line k="t" ink="mid">
          <span className="gx-m">
            <b>{years(T.earth_time_yr)}</b> <span className="gx-dim">the twin at home ages</span>
          </span>
        </Line>
        <Line k="Δ" ink="hot">
          <span className="gx-m">
            <b>{years(T.difference_yr)}</b> <span className="gx-dim">the gap</span>
          </span>
        </Line>
        <Line k="jump" ink="cool">
          <span className="gx-m">
            <b>{years(T.simultaneity_jump_yr)}</b> <span className="gx-dim">Earth&rsquo;s &ldquo;now&rdquo; leaps at the turnaround</span>
          </span>
        </Line>
        <Line k="seen" ink="mid">
          <span className="gx-m">
            <b>{years(T.signals_out)}</b> <span className="gx-dim">of Earth seen on the way out, {years(T.signals_back)} on the way back</span>
          </span>
        </Line>
      </>
    )
  }

  const inset =
    scene === 'voyage' && R ? (
      <Chart
        label="Ship clock against Earth clock"
        height={180}
        xLabel="Earth time, years"
        yLabel="elapsed, years"
        series={[
          { x: [0, R.earth_time_yr], y: [0, R.earth_time_yr], ink: INKS.mid, width: 1, dash: [3, 4] },
          { x: R.t, y: R.tau, ink: INKS.warm, width: 2 },
        ]}
        points={at ? [{ x: at.t, y: at.tau, ink: INKS.warm }] : []}
      />
    ) : scene === 'map' && R ? (
      <Chart
        label="Lorentz factor along the way"
        height={180}
        xLabel="ship time, years"
        yLabel="γ"
        series={[{ x: R.tau, y: R.gamma, ink: INKS.cool, width: 2 }]}
        points={at ? [{ x: at.tau, y: at.gamma, ink: INKS.mid }] : []}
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
        {scene === 'voyage' ? (
          <VoyageView R={R} p={p} place={place} />
        ) : scene === 'map' ? (
          <MapView R={R} p={p} />
        ) : (
          <TwinView T={twin.data} d={td} />
        )}
      </Stage>
      <JourneyGuide scene={scene} R={R} T={twin.data} />
    </>
  )
}

// ── shared drawing ──

function glow(g: CanvasRenderingContext2D, x: number, y: number, rad: number, c: Rgb, a: number) {
  const gr = g.createRadialGradient(x, y, 0, x, y, rad)
  gr.addColorStop(0, css(c, a))
  gr.addColorStop(1, css(c, 0))
  g.fillStyle = gr
  g.fillRect(x - rad, y - rad, rad * 2, rad * 2)
}

function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, ink: Rgb = INKS.mid, a = 0.85) {
  g.lineWidth = 4
  g.strokeStyle = 'rgba(0,0,0,0.85)'
  g.strokeText(text, x, y)
  g.fillStyle = css(ink, a)
  g.fillText(text, x, y)
}

// ── the voyage ──

/** Earth on the left, the destination on the right, the ship between them on the engine's worldline.
 * Pulses leave Earth once per Earth interval and the ship once per the same interval of its own clock,
 * all at c; their bunching and stretching is the Doppler effect. */
function VoyageView({ R, p, place }: { R: Rocket | null; p: number; place: string }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const live = useLatest({ R, p, size, place })
  const still = reducedMotion()

  useFrame((time) => {
    const c = canvas.current
    const { R, p, size, place } = live.current
    if (!c || !size.w) return
    const W = size.w
    const H = size.h
    const g = fit(c, W, H)
    g.clearRect(0, 0, W, H)
    const narrow = W < 560
    const xL = W * (narrow ? 0.1 : 0.08)
    const xR = W * (narrow ? 0.9 : 0.92)
    const y0 = H * 0.5
    g.font = `italic 500 ${narrow ? 13 : 15}px ${FONT}`
    g.textAlign = 'center'
    g.textBaseline = 'alphabetic'

    // The lane between the worlds.
    const lane = g.createLinearGradient(xL, 0, xR, 0)
    lane.addColorStop(0, css(INKS.cool, 0.35))
    lane.addColorStop(1, css(INKS.warm, 0.35))
    g.strokeStyle = lane
    g.setLineDash([2, 6])
    g.beginPath()
    g.moveTo(xL, y0)
    g.lineTo(xR, y0)
    g.stroke()
    g.setLineDash([])

    const tw = still ? 1 : 1 + 0.06 * Math.sin(time * 2.1)
    glow(g, xR, y0, 52 * tw, INKS.warm, 0.45)
    glow(g, xR, y0, 10, [255, 250, 240], 1)
    glow(g, xL, y0, 38, INKS.cool, 0.35)
    const eg = g.createRadialGradient(xL - 4, y0 - 4, 1, xL, y0, 11)
    eg.addColorStop(0, '#cfe4ff')
    eg.addColorStop(0.5, '#4d86d8')
    eg.addColorStop(1, '#0c1d3b')
    g.fillStyle = eg
    g.beginPath()
    g.arc(xL, y0, 11, 0, Math.PI * 2)
    g.fill()
    label(g, 'Earth', xL, y0 + 40)
    label(g, place, xR - (narrow ? 10 : 0), y0 + 40)
    if (!R) return

    const now = sample(R, p * R.earth_time_yr)
    const T = R.earth_time_yr
    const X = Math.max(...R.x) || 1
    const s = (xR - xL) / X
    const sx = (x: number) => xL + x * s
    const step = niceStep(T, 18)
    const reach = Math.min(H * 0.3, 140)
    const ripple = (cx: number, rad: number, dir: 1 | -1, ink: Rgb, a: number) => {
      if (rad <= 0) return
      const ang = Math.asin(Math.min(1, reach / rad))
      const base = dir > 0 ? 0 : Math.PI
      g.strokeStyle = css(ink, a)
      g.lineWidth = 1.6
      g.beginPath()
      g.arc(cx, y0, rad, base - ang, base + ang)
      g.stroke()
    }
    // Earth's pulses heading out; the ones already past the ship fade.
    let seen = 0
    for (let k = 0; k * step <= now.t; k++) {
      const age = now.t - k * step
      const caught = age >= now.x
      if (caught) seen = k + 1
      if (age > X * 1.3) continue
      ripple(xL, age * s, 1, INKS.cool, caught ? 0.22 : 0.8)
    }
    // The ship's pulses heading home.
    for (let k = 1; k * step <= now.tau; k++) {
      const te = lerp(R.tau, R.t, k * step)
      const xe = lerp(R.t, R.x, te)
      const rad = (now.t - te) * s
      if (rad > xe * s + 2) continue
      ripple(sx(xe), rad, -1, INKS.warm, 0.7)
    }
    // The track so far.
    g.strokeStyle = css(INKS.warm, 0.5)
    g.lineWidth = 2
    g.beginPath()
    g.moveTo(sx(0), y0)
    g.lineTo(sx(Math.max(0, ...R.x.filter((_, i) => R.t[i]! <= now.t))), y0)
    g.stroke()
    g.lineWidth = 1
    // The ship points along its thrust; the flame runs the other way.
    const e = T * 2e-3
    const db = lerp(R.t, R.beta, Math.min(T, now.t + e)) - lerp(R.t, R.beta, Math.max(0, now.t - e))
    const firing = Math.abs(db) > 1e-9 && now.t > 0 && now.t < T
    const face = firing ? Math.sign(db) : Math.sign(now.b || 1)
    const px = sx(now.x)
    glow(g, px, y0, 28, INKS.warm, 0.4)
    if (firing) {
      const len = 26 + (still ? 0 : 5 * Math.sin(time * 31))
      const fl = g.createLinearGradient(px, y0, px - face * len, y0)
      fl.addColorStop(0, 'rgba(255,240,210,0.95)')
      fl.addColorStop(0.35, css(INKS.warm, 0.7))
      fl.addColorStop(1, css(INKS.hot, 0))
      g.fillStyle = fl
      g.beginPath()
      g.moveTo(px - face * 5, y0 - 3.5)
      g.quadraticCurveTo(px - face * len * 0.6, y0, px - face * len, y0)
      g.quadraticCurveTo(px - face * len * 0.6, y0, px - face * 5, y0 + 3.5)
      g.fill()
    }
    g.fillStyle = '#fff6e6'
    g.beginPath()
    g.moveTo(px + face * 9, y0)
    g.lineTo(px - face * 6, y0 - 5)
    g.lineTo(px - face * 3, y0)
    g.lineTo(px - face * 6, y0 + 5)
    g.closePath()
    g.fill()
    label(g, `${seen} pulse${seen === 1 ? '' : 's'} from Earth caught`, Math.max(100, Math.min(W - 100, px)), y0 - 30, INKS.cool)

    // Two clocks as bars along the bottom: how much each has aged.
    const bw = Math.min(W - 48, 560)
    const bx = (W - bw) / 2
    const by = H - (narrow ? 70 : 84)
    g.textAlign = 'left'
    for (const [i, name, v, ink] of [
      [0, 'Earth has aged', now.t, INKS.mid],
      [1, 'the crew has aged', now.tau, INKS.warm],
    ] as const) {
      const y = by + i * 34
      g.fillStyle = css(ink, 0.12)
      g.fillRect(bx, y, bw, 3)
      g.fillStyle = css(ink, 0.9)
      g.fillRect(bx, y, (bw * v) / T, 3)
      label(g, `${name}  ${years(v)}`, bx, y - 7, ink)
    }
  })

  return (
    <div className="gx-fill" ref={ref} role="img" aria-label={`A ship flying from Earth to ${place}, trading light pulses with home`}>
      <canvas ref={canvas} />
    </div>
  )
}

// ── spacetime map ──

/** Earth time up, distance across, same scale so light runs at 45°. The ship's worldline is the
 * engine's; dots are its own clock, one per grid step. */
function MapView({ R, p }: { R: Rocket | null; p: number }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const live = useLatest({ R, p, size })
  useFrame(() => {
    const c = canvas.current
    const { R, p, size } = live.current
    if (!c || !size.w || !R) return
    const W = size.w
    const H = size.h
    const g = fit(c, W, H)
    g.clearRect(0, 0, W, H)
    const narrow = W < 560
    const T = R.earth_time_yr
    const X = Math.max(...R.x)
    const pad = { l: narrow ? 44 : 72, r: 24, t: 28, b: 52 }
    const s = Math.min((W - pad.l - pad.r) / Math.max(X * 1.25, T * 0.35), (H - pad.t - pad.b) / T)
    const ox = pad.l
    const oy = H - pad.b
    const px = (x: number) => ox + x * s
    const py = (t: number) => oy - t * s
    const xMax = (W - pad.l - pad.r) / s
    // Grid.
    const step = niceStep(T, 8)
    const tick = (v: number) => (Math.abs(v) >= 1e5 ? sci(v, 2) : String(Number(v.toPrecision(4))))
    g.font = `13px ${FONT}`
    g.textAlign = 'right'
    g.textBaseline = 'middle'
    g.lineWidth = 1
    for (let k = 0; k * step <= T * 1.0001; k++) {
      const y = py(k * step)
      g.strokeStyle = css(INKS.mid, 0.06)
      g.beginPath()
      g.moveTo(ox, y)
      g.lineTo(W - pad.r, y)
      g.stroke()
      g.fillStyle = css(INKS.mid, 0.5)
      g.fillText(tick(k * step), ox - 10, y)
    }
    const xs = niceStep(xMax, 6)
    g.textAlign = 'center'
    g.textBaseline = 'top'
    for (let k = 1; k * xs <= xMax; k++) {
      const x = px(k * xs)
      g.strokeStyle = css(INKS.mid, 0.06)
      g.beginPath()
      g.moveTo(x, pad.t)
      g.lineTo(x, oy)
      g.stroke()
      g.fillStyle = css(INKS.mid, 0.5)
      g.fillText(tick(k * xs), x, oy + 8)
    }
    g.font = `italic 14px ${FONT}`
    g.fillText('distance from Earth, light years', ox + (W - pad.l - pad.r) / 2, oy + 28)
    g.save()
    g.translate(16, pad.t + (oy - pad.t) / 2)
    g.rotate(-Math.PI / 2)
    g.textBaseline = 'middle'
    g.fillText('Earth time, years', 0, 0)
    g.restore()
    // Light from launch.
    g.strokeStyle = css(INKS.mid, 0.3)
    g.setLineDash([4, 5])
    g.beginPath()
    g.moveTo(px(0), py(0))
    g.lineTo(px(Math.min(xMax, T)), py(Math.min(xMax, T)))
    g.stroke()
    g.setLineDash([])
    // Earth, and the ship.
    g.strokeStyle = css(INKS.cool, 0.8)
    g.lineWidth = 2
    g.beginPath()
    g.moveTo(px(0), py(0))
    g.lineTo(px(0), py(T))
    g.stroke()
    g.strokeStyle = css(INKS.warm, 0.9)
    g.beginPath()
    for (let i = 0; i < R.t.length; i++) {
      if (i) g.lineTo(px(R.x[i]!), py(R.t[i]!))
      else g.moveTo(px(R.x[i]!), py(R.t[i]!))
    }
    g.stroke()
    g.fillStyle = css(INKS.warm, 1)
    const tauEnd = R.tau[R.tau.length - 1]!
    for (let k = 1; k * step < tauEnd; k++) {
      const t = lerp(R.tau, R.t, k * step)
      const x = lerp(R.t, R.x, t)
      g.beginPath()
      g.arc(px(x), py(t), 3, 0, Math.PI * 2)
      g.fill()
    }
    // Now: what the crew sees (the light reaching them) and what they call "now" on Earth.
    const now = sample(R, p * T)
    const ex = px(now.x)
    const ey = py(now.t)
    g.lineWidth = 1.5
    g.strokeStyle = css(INKS.mid, 0.8)
    g.beginPath()
    g.moveTo(ex, ey)
    g.lineTo(px(0), py(now.t - now.x))
    g.stroke()
    const tE = now.t - now.b * now.x
    g.strokeStyle = css(INKS.cool, 0.9)
    g.setLineDash([6, 4])
    g.beginPath()
    g.moveTo(px(0), py(tE))
    g.lineTo(ex + (ex - px(0)) * 0.25, ey - (py(tE) - ey) * 0.25)
    g.stroke()
    g.setLineDash([])
    for (const [y, ink] of [
      [py(now.t - now.x), INKS.mid],
      [py(tE), INKS.cool],
    ] as const) {
      g.fillStyle = css(ink, 1)
      g.beginPath()
      g.arc(px(0), y, 4, 0, Math.PI * 2)
      g.fill()
    }
    glow(g, ex, ey, 18, INKS.warm, 0.7)
    g.fillStyle = '#fff'
    g.beginPath()
    g.arc(ex, ey, 3.5, 0, Math.PI * 2)
    g.fill()
    g.font = `italic 500 ${narrow ? 13 : 15}px ${FONT}`
    g.textAlign = 'left'
    g.textBaseline = 'alphabetic'
    label(g, 'Earth', px(0) + 10, py(0) - 8, INKS.cool)
    const lx = narrow ? pad.l + 8 : W - pad.r - 300
    label(g, 'the ship, a dot per grid step of its own clock', lx, pad.t + 4, INKS.warm)
    label(g, 'light reaching the ship now', lx, pad.t + 26, INKS.mid)
    label(g, 'what the crew calls “now” on Earth', lx, pad.t + 48, INKS.cool)
  })
  return (
    <div className="gx-fill" ref={ref} role="img" aria-label="Spacetime map of the journey: Earth time up, distance across">
      <canvas ref={canvas} />
    </div>
  )
}

// ── twin paradox ──

/** The textbook version: straight out, instant turnaround, straight back, on a spacetime map drawn from
 * the engine's times. The crew's lines of "now" swing at the turnaround and skip a stretch of Earth's
 * history; that stretch is the age gap. */
function TwinView({ T, d }: { T: ResultOf<'sr.twin'> | null; d: number }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const live = useLatest({ T, d, size })
  const still = reducedMotion()
  useFrame((time) => {
    const c = canvas.current
    const { T, d, size } = live.current
    if (!c || !size.w || !T) return
    const W = size.w
    const H = size.h
    const g = fit(c, W, H)
    g.clearRect(0, 0, W, H)
    const narrow = W < 560
    const tot = T.earth_time_yr
    const half = tot / 2
    const pad = { l: narrow ? 40 : 90, r: 24, t: 30, b: 40 }
    const s = Math.min((W - pad.l - pad.r) / Math.max(d * 1.4, tot * 0.3), (H - pad.t - pad.b) / tot)
    const ox = Math.max(pad.l, (W - d * s) / 2 - (narrow ? 0 : 60))
    const oy = H - pad.b
    const px = (x: number) => ox + x * s
    const py = (t: number) => oy - t * s
    // Earth twin.
    g.lineWidth = 2
    g.strokeStyle = css(INKS.cool, 0.85)
    g.beginPath()
    g.moveTo(px(0), py(0))
    g.lineTo(px(0), py(tot))
    g.stroke()
    // Travelling twin.
    g.strokeStyle = css(INKS.warm, 0.9)
    g.beginPath()
    g.moveTo(px(0), py(0))
    g.lineTo(px(d), py(half))
    g.lineTo(px(0), py(tot))
    g.stroke()
    // Lines of "now" just before and just after the turnaround.
    const jump = T.simultaneity_jump_yr
    const before = half - jump / 2
    const after = half + jump / 2
    g.lineWidth = 1.2
    for (const [t0, a] of [
      [before, 0.9],
      [after, 0.9],
    ] as const) {
      g.strokeStyle = css(INKS.cool, a)
      g.setLineDash([6, 4])
      g.beginPath()
      g.moveTo(px(0), py(t0))
      g.lineTo(px(d), py(half))
      g.stroke()
    }
    g.setLineDash([])
    // The skipped stretch of Earth's history, pulsing gently.
    const pulse = still ? 0.5 : 0.35 + 0.25 * Math.sin(time * 2)
    g.strokeStyle = css(INKS.hot, pulse + 0.3)
    g.lineWidth = 6
    g.beginPath()
    g.moveTo(px(0), py(before))
    g.lineTo(px(0), py(after))
    g.stroke()
    glow(g, px(d), py(half), 20, INKS.warm, 0.6)
    g.font = `italic 500 ${narrow ? 13 : 15}px ${FONT}`
    g.textBaseline = 'middle'
    g.textAlign = 'right'
    label(g, 'skipped', px(0) - 12, py(half), INKS.hot)
    g.textAlign = 'left'
    label(g, 'turnaround', px(d) + 16, py(half), INKS.warm)
    label(g, 'the twin at home', px(0) + 10, py(tot) + 2, INKS.cool)
    label(g, 'the crew’s “now”, before and after', px(d * 0.5) + 14, py((before + half) / 2) + 26, INKS.cool)
  })
  return (
    <div className="gx-fill" ref={ref} role="img" aria-label="Spacetime map of the twin paradox, with the crew's lines of now swinging at the turnaround">
      <canvas ref={canvas} />
    </div>
  )
}

// ── guide ──

function JourneyGuide({ scene, R, T }: { scene: Scene; R: Rocket | null; T: ResultOf<'sr.twin'> | null }) {
  if (scene === 'twin')
    return (
      <Guide title="The twin paradox">
        <Now title={T ? `The traveller comes home ${years(T.difference_yr)} younger` : 'Asking the engine'} kind={T?.kind}>
          {T ? T.model : null}
        </Now>
        <p>
          Each twin sees the other&rsquo;s clock run slow while they move apart. That looks symmetric, but it is not:
          only one twin turns around. At the turnaround the traveller&rsquo;s idea of what is happening on Earth
          &ldquo;now&rdquo; swings from one dashed line to the other, and a stretch of Earth&rsquo;s history, the red
          bar, is never &ldquo;now&rdquo; for them at all.
        </p>
        <p>
          What each twin actually sees is different again. On the way out Earth&rsquo;s broadcasts arrive stretched and
          slow; on the way back they arrive squeezed and fast. Both twins agree on how many broadcasts arrive in all.
        </p>
        <Tex block>{String.raw`\tau=\frac{t}{\gamma},\qquad \Delta t_{\text{jump}}=\frac{2\beta d}{c}`}</Tex>
      </Guide>
    )
  return (
    <Guide title="The traveller comes home younger">
      <Now title={R ? `The crew ages ${years(R.ship_time_yr)}, Earth ${years(R.earth_time_yr)}` : 'Asking the engine'} kind={R?.kind}>
        {R ? R.model : null}
      </Now>
      {scene === 'voyage' ? (
        <>
          <p>
            The ship pushes at a steady thrust, flips halfway and brakes, then does it again to come home. Blue arcs are
            pulses of light Earth sends at a steady beat of its own clock; gold arcs are the ship&rsquo;s, at the same
            beat of the ship&rsquo;s clock. Both run at the speed of light.
          </p>
          <p>
            Flying away, the ship catches Earth&rsquo;s pulses slowly and they arrive stretched. Flying home it runs into
            them and they come thick and fast. The two bars at the bottom count each clock&rsquo;s time.
          </p>
        </>
      ) : (
        <>
          <p>
            Time runs up the page and distance across, at a scale where light moves at 45 degrees. Earth sits on the
            vertical line; the gold curve is the ship. Gold dots mark the ship&rsquo;s own clock at the same spacing as
            the grid, and they spread out where the ship is fastest.
          </p>
          <p>
            The grey line is the light that reaches the ship now: what the crew sees of Earth. The dashed blue line is
            what the crew would call &ldquo;now&rdquo; on Earth, and it swings forward by years while the ship turns.
          </p>
        </>
      )}
      <p>At a steady 1 g a crew could cross the galaxy within a working life, while tens of thousands of years pass at home.</p>
      <Tex block>{String.raw`t=\frac{c}{a}\sinh\frac{a\tau}{c},\qquad x=\frac{c^2}{a}\left(\cosh\frac{a\tau}{c}-1\right)`}</Tex>
    </Guide>
  )
}

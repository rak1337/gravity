// Speed. Special relativity three ways: a light clock flown beside one at rest, the sky as seen from a
// fast ship, and two speeds added together. Every number is the engine's; the drawings are geometry
// driven by the engine's γ, β and its aberration and Doppler tables.

import { useRef } from 'react'
import type { ResultOf } from '@gravity/engine'
import { css, type Rgb } from '../glyphs.ts'
import { blackbody, rgb } from '../lib/color.ts'
import { duration, fix, nines, sci, speed } from '../lib/format.ts'
import { fit, reducedMotion, useEngine, useFrame, useLatest, usePersist, useSize } from '../lib/hooks.ts'
import { stars } from '../lib/sky.ts'
import { Tex } from '../lib/ui.tsx'
import { Chart } from '../shell/Chart.tsx'
import { INKS } from '../shell/inks.ts'
import { Chip, Evidence, Guide, Line, Modes, Now, Play, Problem, Slider, Stage, Tools } from '../shell/kit.tsx'

type Scene = 'clock' | 'sky' | 'add'
const SCENES = [
  ['clock', 'Light clock'],
  ['sky', 'The sky ahead'],
  ['add', 'Adding speeds'],
] as const

const C = 299792458
const DAY = 86400
const YEAR = 365.25 * DAY

// Presets are inputs, in kinetic energy over rest energy (γ − 1), which stays precise at every speed.
const fromBeta = (b: number) => (b * b) / (Math.sqrt(1 - b * b) * (1 + Math.sqrt(1 - b * b)))
const PRESETS: [string, number][] = [
  ['Walking', fromBeta(1.4 / C)],
  ['Airliner', fromBeta(250 / C)],
  ['ISS', fromBeta(7660 / C)],
  ['Parker Probe', fromBeta(191700 / C)],
  ['Half light speed', fromBeta(0.5)],
  ['0.9 c', fromBeta(0.9)],
  ['0.99 c', fromBeta(0.99)],
  ['Muon ring', 28.3],
  ['LHC proton', 7246],
  ['Oh-My-God particle', 3.4e11],
]

type K = ResultOf<'sr.kinematics'>

export default function Speed() {
  const [scene, setScene] = usePersist<Scene>('speed.scene', 'clock')
  const [k, setK] = usePersist('speed.k', 1.294)
  const [u, setU] = usePersist('speed.u', 0.6)
  const [v, setV] = usePersist('speed.v', 0.7)
  const [running, setRunning] = usePersist('speed.running', true)

  const kin = useEngine('sr.kinematics', scene === 'add' ? null : { kinetic_over_rest: k })
  const curve = useEngine('sr.curve', scene === 'clock' ? { n: 400, min_one_minus_beta: 1e-24 } : null)
  const K = kin.data
  const beta = K ? Math.min(K.beta, 1 - 1e-15) : null
  const ahead = useEngine('sr.doppler', scene === 'sky' && beta !== null ? { beta, n: 721 } : null)
  // The same table seen from the stars' side: 1/D(−β, θ) is the Doppler factor of a star at rest angle θ.
  const behind = useEngine('sr.doppler', scene === 'sky' && beta !== null ? { beta: -beta, n: 721 } : null)
  const comp = useEngine('sr.compose', scene === 'add' ? { u, v } : null)
  const ku = useEngine('sr.kinematics', scene === 'add' ? { beta: u } : null)
  const kv = useEngine('sr.kinematics', scene === 'add' ? { beta: v } : null)
  const error = [kin, curve, ahead, behind, comp, ku, kv].map((x) => x.error).find(Boolean)

  const preset = PRESETS.find(([, p]) => Math.abs(Math.log(p / k)) < 1e-3)

  const tools = (
    <Tools>
      {scene === 'add' ? (
        <>
          <Slider name="Ship, from the station" wide value={u} min={0} max={0.999} onChange={(x) => setU(Math.round(x * 1000) / 1000)} format={(x) => `${fix(x, 3)} c`} />
          <Slider name="Probe, from the ship" wide value={v} min={0} max={0.999} onChange={(x) => setV(Math.round(x * 1000) / 1000)} format={(x) => `${fix(x, 3)} c`} />
          {(
            [
              ['Two halves', 0.5, 0.5],
              ['Ninety and ninety', 0.9, 0.9],
              ['Light from a ship', 0.6, 0.999],
            ] as const
          ).map(([n, a, b]) => (
            <Chip key={n} on={u === a && v === b} onClick={() => (setU(a), setV(b))}>
              {n}
            </Chip>
          ))}
        </>
      ) : (
        <>
          {scene === 'clock' && <Play playing={running} onClick={() => setRunning(!running)} label={running ? 'Pause' : 'Play'} />}
          <Slider
            name="Energy of motion"
            wide
            log
            value={k}
            min={1e-18}
            max={1e12}
            onChange={setK}
            format={(x) => `${sci(x, 3)} mc²`}
            title="Kinetic energy over rest energy, γ − 1"
          />
          {PRESETS.map(([n, p]) => (
            <Chip key={n} on={preset?.[0] === n} onClick={() => setK(p)}>
              {n}
            </Chip>
          ))}
        </>
      )}
    </Tools>
  )

  let readout: React.ReactNode = null
  if (scene !== 'add' && K) {
    readout = (
      <>
        <Line k="γ" ink="warm">
          <span className="gx-m">
            <b>{K.gamma < 1e6 ? fix(K.gamma, 6) : sci(K.gamma, 4)}</b> <span className="gx-dim">moving clocks tick this many times slower</span>
          </span>
          <Evidence kind={K.kind} />
        </Line>
        <Line k="β" ink="mid">
          <span className="gx-m">
            <b>{K.beta < 1e-3 ? sci(K.beta, 4) : nines(K.one_minus_beta)}</b> <span className="gx-dim">{speed(K.speed_mps)}</span>
          </span>
        </Line>
        <Line k="Δτ" ink="hot">
          <span className="gx-m">
            <b>{duration(-K.per_day_s)}</b> <span className="gx-dim">lost a day against a clock at rest</span>
          </span>
        </Line>
        <Line k="year" ink="cool">
          <span className="gx-m">
            <b>{duration(K.gamma * YEAR)}</b> <span className="gx-dim">pass at home while a year passes aboard</span>
          </span>
        </Line>
        <Line k="D" ink="cool">
          <span className="gx-m">
            <b>×{sci(K.doppler_approach, 4)}</b> <span className="gx-dim">light ahead, ×{sci(K.doppler_recede, 4)} behind</span>
          </span>
        </Line>
        <Line k="L" ink="mid">
          <span className="gx-m">
            <b>×{sci(K.length_contraction, 4)}</b> <span className="gx-dim">lengths along the motion, seen from rest</span>
          </span>
        </Line>
      </>
    )
  } else if (scene === 'add' && comp.data) {
    const R = comp.data
    readout = (
      <>
        <Line k="w" ink="warm">
          <span className="gx-m">
            <b>{fix(R.result, 6)} c</b> <span className="gx-dim">the probe, seen from the station</span>
          </span>
          <Evidence kind={R.kind} />
        </Line>
        <Line k="u+v" ink={R.galilean >= 1 ? 'hot' : 'mid'}>
          <span className="gx-m">
            <b>{fix(R.galilean, 3)} c</b> <span className="gx-dim">{R.galilean >= 1 ? 'what simple addition says, at or past light speed' : 'what simple addition says'}</span>
          </span>
        </Line>
        <Line k="φ" ink="cool">
          <span className="gx-m">
            <b>{fix(R.rapidity_sum, 4)}</b> <span className="gx-dim">rapidity, which does simply add</span>
          </span>
        </Line>
      </>
    )
  }

  const inset =
    scene === 'clock' && curve.data ? (
      <Chart
        label="Clock rate against how close to light speed"
        height={180}
        xLog
        xLabel="1 − β"
        yLabel="dτ/dt"
        series={[{ x: curve.data.one_minus_beta, y: curve.data.rate, ink: INKS.warm, width: 2 }]}
        points={K ? [{ x: K.one_minus_beta, y: 1 / K.gamma, ink: INKS.mid }] : []}
      />
    ) : scene === 'sky' && ahead.data ? (
      <Chart
        label="Doppler factor against where a star appears"
        height={180}
        xLabel="angle from ahead, degrees"
        yLabel="D"
        series={[
          { x: [0, 180], y: [1, 1], ink: INKS.mid, width: 1, dash: [3, 4] },
          { x: ahead.data.theta.map((t) => (t * 180) / Math.PI), y: ahead.data.doppler, ink: INKS.cool, width: 2 },
        ]}
      />
    ) : null

  let stage: React.ReactNode = null
  if (scene === 'clock') stage = <LightClocks K={K} running={running} />
  else if (scene === 'sky') stage = <Porthole ahead={ahead.data} behind={behind.data} />
  else stage = <Addition R={comp.data} ru={ku.data?.rapidity ?? null} rv={kv.data?.rapidity ?? null} u={u} v={v} />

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
        {stage}
      </Stage>
      <SpeedGuide scene={scene} K={K} R={comp.data} />
    </>
  )
}

// ── light clocks ──

/** Two light clocks. The camera rides with the moving one, so the clock stays put and the beacons of space
 * stream past; its photon leaves a zig-zag trail where the clock at rest leaves a straight line. Phases are
 * integrated frame by frame, so changing speed never makes anything jump. */
function LightClocks({ K, running }: { K: K | null; running: boolean }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const st = useLatest({ K, size, running })
  const still = reducedMotion()
  const s = useRef({ rest: 0.25, move: 0.25, x: 0, trail: [] as [number, number][], ticksRest: 0, ticksMove: 0, gamma: 1, beta: 0 })
  useFrame((_, dtRaw) => {
    const c = canvas.current
    const { K, size, running } = st.current
    if (!c || !size.w) return
    const W = size.w
    const H = size.h
    const g = fit(c, W, H)
    g.clearRect(0, 0, W, H)
    const S = s.current
    // Ease γ and β toward the engine's values so a new speed glides in.
    const tg = K?.gamma ?? 1
    const tb = K?.beta ?? 0
    const e = still ? 1 : Math.min(1, dtRaw * 3)
    S.gamma = Math.exp(Math.log(S.gamma) + (Math.log(tg) - Math.log(S.gamma)) * e)
    S.beta += (tb - S.beta) * e
    const dt = running && !still ? Math.min(0.05, dtRaw) : 0

    const narrow = W < 560
    const lane = Math.min(H * 0.32, 220)
    const hc = lane * 0.62
    const T0 = 1.6
    const cpx = (2 * hc) / T0
    const prevRest = S.rest
    const prevMove = S.move
    S.rest += dt / T0
    S.move += dt / (T0 * S.gamma)
    S.x += S.beta * cpx * dt
    if (Math.floor(S.rest) > Math.floor(prevRest)) S.ticksRest++
    if (Math.floor(S.move) > Math.floor(prevMove)) S.ticksMove++
    if (S.ticksRest > 60) {
      S.ticksRest -= 60
      S.ticksMove = Math.max(0, S.ticksMove - 60)
    }

    const cx = narrow ? W * 0.5 : W * 0.42
    const yTop = H * 0.5 - lane - 14
    const yBot = H * 0.5 + 14
    const bounce = (p: number) => {
      const f = p - Math.floor(p)
      return f < 0.5 ? f * 2 : 2 - f * 2
    }
    g.font = 'italic 500 15px "Literata Variable", Georgia, serif'
    g.textAlign = 'left'
    g.textBaseline = 'alphabetic'

    // Lane captions, quiet.

    // Beacons of space: a lattice that streams left at the ship's speed in the lower lane.
    const gap = 46
    const off = ((S.x % gap) + gap) % gap
    for (let row = 0; row < 3; row++) {
      const y = yBot + (lane / 4) * (row + 1) + (lane - hc) / 2 - lane * 0.12
      for (let x = -off + (row % 2) * (gap / 2); x < W + gap; x += gap) {
        g.fillStyle = css(INKS.cool, 0.16)
        g.fillRect(x - 0.75, y - 0.75, 1.5, 1.5)
      }
    }
    // Speed streaks once the beacons blur.
    const blur = Math.min(gap * 0.9, S.beta * cpx * 0.12)
    if (blur > 2) {
      g.strokeStyle = css(INKS.cool, 0.08)
      g.lineWidth = 1
      for (let row = 0; row < 3; row++) {
        const y = yBot + (lane / 4) * (row + 1) + (lane - hc) / 2 - lane * 0.12
        g.beginPath()
        for (let x = -off + (row % 2) * (gap / 2); x < W + gap; x += gap) {
          g.moveTo(x, y)
          g.lineTo(x + blur, y)
        }
        g.stroke()
      }
    }

    const mirror = (x: number, y: number) => {
      const w = 54
      const grd = g.createLinearGradient(x - w / 2, 0, x + w / 2, 0)
      grd.addColorStop(0, css(INKS.mid, 0))
      grd.addColorStop(0.5, css(INKS.mid, 0.9))
      grd.addColorStop(1, css(INKS.mid, 0))
      g.fillStyle = grd
      g.fillRect(x - w / 2, y - 1, w, 2)
    }
    const photon = (x: number, y: number, ink: Rgb) => {
      const halo = g.createRadialGradient(x, y, 0, x, y, 16)
      halo.addColorStop(0, css(ink, 0.55))
      halo.addColorStop(1, css(ink, 0))
      g.fillStyle = halo
      g.fillRect(x - 16, y - 16, 32, 32)
      g.fillStyle = css([255, 250, 240], 1)
      g.beginPath()
      g.arc(x, y, 2.6, 0, Math.PI * 2)
      g.fill()
    }

    // Captions above each clock.
    g.fillStyle = css(INKS.mid, 0.62)
    g.textAlign = 'center'
    g.fillText('a clock at rest', cx, yTop + (lane - hc) / 2 - 8)
    g.fillText('a clock flying past, the camera riding along', cx, yBot + (lane - hc) / 2 - 8)
    g.textAlign = 'left'

    // Clock at rest.
    const top0 = yTop + (lane - hc) / 2 + 10
    mirror(cx, top0)
    mirror(cx, top0 + hc)
    const yr = top0 + hc - bounce(S.rest) * hc
    g.strokeStyle = css(INKS.warm, 0.22)
    g.lineWidth = 1
    g.beginPath()
    g.moveTo(cx, top0)
    g.lineTo(cx, top0 + hc)
    g.stroke()
    photon(cx, yr, INKS.warm)

    // Moving clock: the trail lives in space coordinates and slides back as the clock flies on.
    const top1 = yBot + (lane - hc) / 2 + 10
    mirror(cx, top1)
    mirror(cx, top1 + hc)
    const ym = top1 + hc - bounce(S.move) * hc
    if (dt > 0 || S.trail.length === 0) {
      S.trail.push([S.x, ym])
      if (S.trail.length > 900) S.trail.shift()
    }
    g.lineWidth = 1.4
    for (let i = 1; i < S.trail.length; i++) {
      const [x0, y0] = S.trail[i - 1]!
      const [x1, y1] = S.trail[i]!
      const sx = cx - (S.x - x1)
      if (sx < -20) continue
      g.strokeStyle = css(INKS.cool, 0.05 + 0.5 * (i / S.trail.length) ** 2)
      g.beginPath()
      g.moveTo(cx - (S.x - x0), y0)
      g.lineTo(sx, y1)
      g.stroke()
    }
    photon(cx, ym, INKS.cool)

    // Ticks as marks: one notch per round trip, the moving clock's row falling behind.
    const tx = narrow ? 20 : cx + 90
    const step = Math.min(10, (narrow ? W - 40 : W - tx - 24) / 60)
    const notch = (n: number, y: number, ink: Rgb) => {
      for (let i = 0; i < n; i++) {
        g.fillStyle = css(ink, 0.25 + 0.6 * ((i + 1) / Math.max(1, n)))
        g.fillRect(tx + i * step, y, 2, 10)
      }
    }
    const tyRest = narrow ? yTop + lane - 4 : top0 + hc / 2 - 5
    const tyMove = narrow ? yBot + lane - 4 : top1 + hc / 2 - 5
    notch(Math.min(60, S.ticksRest), tyRest, INKS.warm)
    notch(Math.min(60, S.ticksMove), tyMove, INKS.cool)
  }, true)
  return (
    <div className="gx-fill" ref={ref} role="img" aria-label="A light clock at rest above one moving with the camera; the moving photon traces a longer zig-zag and ticks fewer times">
      <canvas ref={canvas} />
    </div>
  )
}

// ── the sky ──

const CATALOGUE = stars(3200)
const REST = CATALOGUE.map((s) => ({ theta: Math.acos(Math.max(-1, Math.min(1, s.z))), phi: Math.atan2(s.y, s.x), T: s.T, b: s.b }))

/** Look up a table at angle θ, with θ spaced evenly over 0..π. */
function at(table: number[], theta: number) {
  const n = table.length - 1
  const f = (theta / Math.PI) * n
  const i = Math.max(0, Math.min(n - 1, Math.floor(f)))
  const w = f - i
  return table[i]! * (1 - w) + table[i + 1]! * w
}

/** The whole sky in one circle: dead ahead at the centre, dead behind at the rim. Each star moves to where
 * the engine's aberration table puts it and takes the colour of its Doppler-shifted temperature. */
function Porthole({ ahead, behind }: { ahead: ResultOf<'sr.doppler'> | null; behind: ResultOf<'sr.doppler'> | null }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const st = useLatest({ ahead, behind, size })
  const still = reducedMotion()
  const shown = useRef(REST.map((s) => ({ th: s.theta, d: 1 })))
  const rings = useRef([30, 60, 90, 120, 150].map((deg) => ({ deg, th: (deg * Math.PI) / 180 })))
  useFrame((t, dt) => {
    const c = canvas.current
    const { ahead, behind, size } = st.current
    if (!c || !size.w) return
    const W = size.w
    const H = size.h
    const g = fit(c, W, H)
    g.clearRect(0, 0, W, H)
    const cx = W / 2
    const cy = H / 2
    const R = Math.min(W, H) * 0.44
    const e = still ? 1 : Math.min(1, dt * 2.4)
    const turn = still ? 0 : t * 0.01

    // The porthole: a dark disc with a faint rim.
    const bg = g.createRadialGradient(cx, cy, 0, cx, cy, R)
    bg.addColorStop(0, 'rgba(10, 12, 24, 0.9)')
    bg.addColorStop(1, 'rgba(0, 0, 0, 0.95)')
    g.fillStyle = bg
    g.beginPath()
    g.arc(cx, cy, R, 0, Math.PI * 2)
    g.fill()
    g.strokeStyle = css(INKS.mid, 0.25)
    g.lineWidth = 1
    g.stroke()

    // Rest-frame circles of the sky, carried forward by aberration: the half of the sky that was beside
    // you crowds toward the centre.
    g.font = 'italic 13px "Literata Variable", Georgia, serif'
    g.textAlign = 'center'
    let beside = 0
    for (const ring of rings.current) {
      const target = ahead ? at(ahead.aberrated, (ring.deg * Math.PI) / 180) : (ring.deg * Math.PI) / 180
      ring.th += (target - ring.th) * e
      const r = (ring.th / Math.PI) * R
      g.strokeStyle = css(ring.deg === 90 ? INKS.warm : INKS.mid, ring.deg === 90 ? 0.35 : 0.1)
      g.setLineDash(ring.deg === 90 ? [] : [2, 5])
      g.beginPath()
      g.arc(cx, cy, Math.max(0.5, r), 0, Math.PI * 2)
      g.stroke()
      if (ring.deg === 90) beside = r
    }
    g.setLineDash([])

    g.globalCompositeOperation = 'lighter'
    const sh = shown.current
    for (let i = 0; i < REST.length; i++) {
      const s = REST[i]!
      const th = ahead ? at(ahead.aberrated, s.theta) : s.theta
      const back = behind ? at(behind.doppler, s.theta) : 1
      const d = back > 0 ? 1 / back : 1
      const p = sh[i]!
      p.th += (th - p.th) * e
      p.d = Math.exp(Math.log(p.d) + (Math.log(d) - Math.log(p.d)) * e)
      const r = (p.th / Math.PI) * R
      const a = s.phi + turn
      const x = cx + Math.cos(a) * r
      const y = cy + Math.sin(a) * r
      // Light pushed far out of the visible band fades; the colour follows the shifted temperature.
      const T = s.T * p.d
      const vis = T < 900 ? (T / 900) ** 2 : T > 60000 ? 60000 / T : 1
      const glow = Math.min(3, Math.sqrt(p.d)) * (0.3 + s.b) * vis
      if (glow < 0.02) continue
      const size = 0.6 + 1.2 * Math.min(1.8, glow * s.b * 2 + 0.1)
      g.fillStyle = rgb(blackbody(T), Math.min(1, 0.15 + 0.7 * glow))
      g.beginPath()
      g.arc(x, y, size, 0, Math.PI * 2)
      g.fill()
    }
    g.globalCompositeOperation = 'source-over'

    // Ahead and behind, marked once.
    g.font = 'italic 500 14px "Literata Variable", Georgia, serif'
    label(g, 'ahead', cx, cy + 4, css(INKS.mid, 0.85))
    if (beside > 26) label(g, 'what was beside you', cx, cy - beside - 7, css(INKS.warm, 0.9))
    label(g, 'behind, all round the rim', cx, cy + R + 22, css(INKS.mid, 0.7))
  })
  return (
    <div className="gx-fill" ref={ref} role="img" aria-label="The whole sky from a moving ship, ahead at the centre; at high speed the stars crowd forward and turn blue">
      <canvas ref={canvas} />
    </div>
  )
}

/** Text with a dark halo, so it reads over a field of stars. */
function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, fill: string) {
  g.lineJoin = 'round'
  g.lineWidth = 4
  g.strokeStyle = 'rgba(0, 0, 0, 0.85)'
  g.strokeText(text, x, y)
  g.fillStyle = fill
  g.fillText(text, x, y)
  g.lineWidth = 1
}

// ── adding speeds ──

/** Two scales. Above, speed, which can never reach the wall at c. Below, rapidity, where the two pushes lie
 * end to end; threads show how each rapidity folds back onto the speed scale. */
function Addition({ R, ru, rv, u, v }: { R: ResultOf<'sr.compose'> | null; ru: number | null; rv: number | null; u: number; v: number }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const st = useLatest({ R, ru, rv, u, v, size })
  const still = reducedMotion()
  const shown = useRef({ w: 0, g: 0, ru: 0, rv: 0 })
  useFrame((t, dt) => {
    const c = canvas.current
    const { R, ru, rv, u, v, size } = st.current
    if (!c || !size.w) return
    const W = size.w
    const H = size.h
    const g = fit(c, W, H)
    g.clearRect(0, 0, W, H)
    const S = shown.current
    const e = still ? 1 : Math.min(1, dt * 4)
    S.w += ((R?.result ?? 0) - S.w) * e
    S.g += ((R?.galilean ?? u + v) - S.g) * e
    S.ru += ((ru ?? 0) - S.ru) * e
    S.rv += ((rv ?? 0) - S.rv) * e

    const x0 = 28
    const x1 = W - 40
    const L = (x1 - x0) / 2
    const vx = (b: number) => x0 + Math.min(2, b) * L
    const phiMax = 5
    const px = (f: number) => x0 + (f / phiMax) * (x1 - x0)
    const yV = H * 0.34
    const yP = H * 0.72
    g.font = 'italic 500 15px "Literata Variable", Georgia, serif'
    g.textBaseline = 'alphabetic'

    // The wall at c.
    const wall = g.createLinearGradient(vx(1) - 30, 0, vx(1) + 6, 0)
    wall.addColorStop(0, css(INKS.warm, 0))
    wall.addColorStop(1, css(INKS.warm, 0.22))
    g.fillStyle = wall
    g.fillRect(vx(1) - 30, yV - 60, 36, 90)
    g.fillStyle = css(INKS.warm, 0.9)
    g.fillRect(vx(1), yV - 60, 1.5, 90)
    g.textAlign = 'center'
    g.fillText('c', vx(1), yV - 68)

    // Speed scale, 0 to 2c, so simple addition has room to overshoot.
    g.strokeStyle = css(INKS.mid, 0.3)
    g.lineWidth = 1
    g.beginPath()
    g.moveTo(x0, yV)
    g.lineTo(x1, yV)
    g.stroke()
    g.fillStyle = css(INKS.mid, 0.55)
    g.textAlign = 'left'
    g.fillText('speed, seen from the station', x0, yV + 44)
    for (const b of [0.25, 0.5, 0.75, 1.25, 1.5, 1.75, 2]) {
      g.fillStyle = css(INKS.mid, 0.25)
      g.fillRect(vx(b) - 0.5, yV - 3, 1, 6)
    }

    // Simple addition, dashed, hot where it crosses the wall.
    g.setLineDash([3, 4])
    g.strokeStyle = css(S.g >= 1 ? INKS.hot : INKS.mid, 0.7)
    g.lineWidth = 2
    g.beginPath()
    g.moveTo(x0, yV - 22)
    g.lineTo(vx(S.g), yV - 22)
    g.stroke()
    g.setLineDash([])
    g.fillStyle = css(S.g >= 1 ? INKS.hot : INKS.mid, 0.8)
    g.textAlign = 'left'
    g.fillText('u + v', vx(S.g) + 6, yV - 18)

    // The ship's own speed, then the true sum.
    g.strokeStyle = css(INKS.cool, 0.8)
    g.lineWidth = 3
    g.beginPath()
    g.moveTo(x0, yV - 8)
    g.lineTo(vx(u), yV - 8)
    g.stroke()
    g.strokeStyle = css(INKS.warm, 1)
    g.beginPath()
    g.moveTo(x0, yV + 8)
    g.lineTo(vx(S.w), yV + 8)
    g.stroke()
    // A pulse rides the true sum toward the wall and never reaches it.
    const f = still ? 1 : (t * 0.35) % 1
    const halo = g.createRadialGradient(vx(S.w * f), yV + 8, 0, vx(S.w * f), yV + 8, 12)
    halo.addColorStop(0, css(INKS.warm, 0.8))
    halo.addColorStop(1, css(INKS.warm, 0))
    g.fillStyle = halo
    g.fillRect(vx(S.w * f) - 12, yV - 4, 24, 24)

    // Rapidity scale: the pushes lie end to end.
    g.strokeStyle = css(INKS.mid, 0.3)
    g.lineWidth = 1
    g.beginPath()
    g.moveTo(x0, yP)
    g.lineTo(x1, yP)
    g.stroke()
    g.fillStyle = css(INKS.mid, 0.55)
    g.textAlign = 'left'
    g.fillText('rapidity, where pushes simply add', x0, yP + 30)
    g.lineWidth = 4
    g.strokeStyle = css(INKS.cool, 0.85)
    g.beginPath()
    g.moveTo(px(0), yP - 10)
    g.lineTo(px(S.ru), yP - 10)
    g.stroke()
    g.strokeStyle = css(INKS.warm, 0.85)
    g.beginPath()
    g.moveTo(px(S.ru), yP - 10)
    g.lineTo(px(S.ru + S.rv), yP - 10)
    g.stroke()

    // Threads: speed marks on the scale above, joined to where they sit in rapidity, so the squeeze toward c
    // is visible. Placement only; the readout carries the numbers.
    g.lineWidth = 1
    for (const b of [0.2, 0.4, 0.6, 0.8, 0.9, 0.95, 0.99, 0.999]) {
      const a = Math.atanh(b)
      g.strokeStyle = css(INKS.mid, 0.08)
      g.beginPath()
      g.moveTo(vx(b), yV + 14)
      g.bezierCurveTo(vx(b), (yV + yP) / 2, px(a), (yV + yP) / 2, px(a), yP - 16)
      g.stroke()
    }
    g.strokeStyle = css(INKS.warm, 0.45)
    g.beginPath()
    g.moveTo(vx(S.w), yV + 14)
    g.bezierCurveTo(vx(S.w), (yV + yP) / 2, px(S.ru + S.rv), (yV + yP) / 2, px(S.ru + S.rv), yP - 16)
    g.stroke()
    void v
  })
  return (
    <div className="gx-fill" ref={ref} role="img" aria-label="Two speeds added: simple addition overshoots light speed, the true sum stops short, and in rapidity the two simply add">
      <canvas ref={canvas} />
    </div>
  )
}

// ── the guide ──

function SpeedGuide({ scene, K, R }: { scene: Scene; K: K | null; R: ResultOf<'sr.compose'> | null }) {
  if (scene === 'clock')
    return (
      <Guide title="A moving clock ticks slow">
        <Now title={K ? `γ = ${K.gamma < 1e6 ? fix(K.gamma, 6) : sci(K.gamma, 4)}` : 'Asking the engine'} kind={K?.kind}>
          {K ? `This clock loses ${duration(-K.per_day_s)} a day against one at rest.` : null}
        </Now>
        <p>
          A light clock is a photon bouncing between two mirrors; one round trip is one tick. Light goes at the same
          speed for everyone, so the clock that is flying has to carry its photon along a longer, slanted path. Each
          tick takes longer, by the factor γ.
        </p>
        <p>
          The camera flies with the lower clock, so it stays put while the beacons of space stream past. Its photon
          looks to you as if it zig-zags, and its row of ticks falls behind the clock at rest. Every clock aboard,
          including the crew&rsquo;s hearts, slows the same way.
        </p>
        <p>
          At everyday speeds γ differs from 1 in the fifteenth decimal place and the two clocks look identical. Try a
          muon in a storage ring or a proton in the LHC.
        </p>
        <Tex block>{String.raw`\gamma=\frac{1}{\sqrt{1-\beta^2}},\qquad \frac{d\tau}{dt}=\frac1\gamma`}</Tex>
      </Guide>
    )
  if (scene === 'sky')
    return (
      <Guide title="The sky crowds forward">
        <Now title={K ? `Light ahead arrives ×${sci(K.doppler_approach, 3)} bluer` : 'Asking the engine'} kind={K?.kind} />
        <p>
          The circle is the whole sky: dead ahead at the centre, dead behind smeared around the rim. As you speed up,
          light from every star seems to come from further forward, the way rain slants toward you when you run.
        </p>
        <p>
          The gold circle is what was beside you at rest. Watch it shrink toward the centre: at high speed nearly the
          whole sky sits in a small cone ahead, shifted blue, while the sky behind dims and reddens.
        </p>
        <p>Star colours follow each star&rsquo;s temperature times its Doppler factor. Light pushed beyond what eyes can see fades out.</p>
        <Tex block>{String.raw`\cos\theta'=\frac{\cos\theta+\beta}{1+\beta\cos\theta},\qquad D=\gamma(1+\beta\cos\theta)`}</Tex>
      </Guide>
    )
  return (
    <Guide title="Speeds don't simply add">
      <Now title={R ? `${fix(R.result, 6)} c, not ${fix(R.galilean, 3)} c` : 'Asking the engine'} kind={R?.kind} />
      <p>
        A ship passes a station at speed u and launches a probe ahead at v. Simple addition says the station sees u +
        v, which can reach past light speed. The true sum always stops short of c.
      </p>
      <p>
        Rapidity is the quantity that does add. It grows without limit while speed creeps toward c; the threads show
        how equal steps of rapidity fold into ever smaller steps of speed near the wall.
      </p>
      <Tex block>{String.raw`w=\frac{u+v}{1+uv/c^2},\qquad \operatorname{artanh} w=\operatorname{artanh} u+\operatorname{artanh} v`}</Tex>
    </Guide>
  )
}

// How everything we ride on moves, from the planets to the universe, seen in one to five
// dimensions: a line (distance alone), a plane, space, spacetime (time as an axis) and spacetime
// with the scale of space added. Every number is the engine's (`motion.path`); the drawing only
// places those samples on screen.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { MotionLevel, MotionTrack, ResultOf } from '@gravity/engine'

type MotionPath = ResultOf<'motion.path'>
import { reducedMotion, useEngine, useFrame, useLatest, useSize } from '../lib/hooks.ts'
import { sci } from '../lib/format.ts'
import { cross, dot, norm, type V3 } from '../lib/gl.ts'
import type { Shape } from './render.ts'
import { DSK_FLOATS, KIND, MODE, MotionScene, Ribbons, SPR_FLOATS, linear, type Cam } from './motionGL.ts'
import './motion.css'
import { dprCap } from '../lib/quality.ts'

type Dim = 1 | 2 | 3 | 4 | 5

interface Level {
  id: MotionLevel
  label: string
  title: string
  lede: string
}
const LEVELS: Level[] = [
  {
    id: 'planets',
    label: 'Planets',
    title: 'The planets round the Sun',
    lede: 'Eight ellipses, nearly in one plane, each keeping its own year.',
  },
  {
    id: 'sun',
    label: 'The Sun',
    title: 'The Sun round the galaxy',
    lede: 'One lap of the Milky Way is a galactic year. On the way the Sun swings in and out, and bobs up and down through the disk.',
  },
  {
    id: 'local_group',
    label: 'Local Group',
    title: 'The Milky Way and Andromeda',
    lede: 'The two great galaxies of the Local Group are falling towards each other, against the expansion of the universe.',
  },
  {
    id: 'universe',
    label: 'The universe',
    title: 'The expanding universe',
    lede: 'Galaxies keep their comoving places; the space between them grows.',
  },
]

const DIMS: { d: Dim; label: string; sub: string; what: Record<'bound' | 'universe', string> }[] = [
  {
    d: 1,
    label: '1D',
    sub: 'a line',
    what: {
      bound: 'One number in time: distance from the centre. The bar shows the whole range.',
      universe: 'Distance from us along one line of sight. Every galaxy recedes.',
    },
  },
  {
    d: 2,
    label: '2D',
    sub: 'a plane',
    what: {
      bound: 'The path seen from above, flattened onto a sheet.',
      universe: 'A slice of space. The grid is comoving: it stretches with the universe.',
    },
  },
  {
    d: 3,
    label: '3D',
    sub: 'space',
    what: {
      bound: 'The path in space. Drag to turn it, scroll to come closer.',
      universe: 'Galaxies in every direction, all receding from every other.',
    },
  },
  {
    d: 4,
    label: '4D',
    sub: 'spacetime',
    what: {
      bound: 'Time becomes the upward axis. Each orbit becomes a worldline that winds upward.',
      universe: 'Comoving coordinates: with the expansion divided out, every worldline stands straight.',
    },
  },
  {
    d: 5,
    label: '5D',
    sub: 'expansion',
    what: {
      bound: 'Cosmic time runs upward and the scale of space is added: the grid grows with the universe, the orbit does not.',
      universe: 'Proper distance: the same worldlines flare apart as the scale of space grows.',
    },
  },
]

interface Win {
  id: string
  label: string
  from: number
  to: number
  n: number
  show?: string[]
}
const WINDOWS: Record<MotionLevel, Win[]> = {
  planets: [
    { id: 'inner', label: 'Inner planets, 2 years', from: 0, to: 2, n: 900, show: ['mercury', 'venus', 'earth', 'mars'] },
    { id: 'outer', label: 'Giant planets, 165 years', from: 0, to: 165, n: 1800, show: ['jupiter', 'saturn', 'uranus', 'neptune'] },
  ],
  sun: [
    { id: 'one', label: 'One galactic year', from: 0, to: 250, n: 1200 },
    { id: 'many', label: 'Two billion years', from: 0, to: 2000, n: 3200 },
  ],
  local_group: [
    { id: 'next', label: 'The next 10 billion years', from: 0, to: 10, n: 1200 },
    { id: 'both', label: 'Ten billion years each way', from: -10, to: 10, n: 2000 },
  ],
  universe: [
    { id: 'all', label: 'To 40 billion years', from: 0.05, to: 40, n: 900 },
    { id: 'now', label: 'Up to today', from: 0.05, to: 13.8, n: 700 },
  ],
}

const COLOR: Record<string, string> = {
  mercury: '#c9c1b6',
  venus: '#f3dcaa',
  earth: '#86bcff',
  mars: '#f2926a',
  jupiter: '#eec597',
  saturn: '#f2dea6',
  uranus: '#a5e6e8',
  neptune: '#7b95ff',
  sun: '#ffc76b',
  centre: '#ffe6b8',
  milky_way: '#cdd6ff',
  andromeda: '#ffb48c',
}
const GALAXY_TINTS = ['#a8dcff', '#c6d0ff', '#e6c9ff', '#ffc9b0', '#ffd98a', '#ffe9b8', '#b5f0d8', '#ffb7c8']

const SPEEDS = [
  { label: 'Slow', v: 0.25 },
  { label: 'Steady', v: 1 },
  { label: 'Fast', v: 4 },
]
/** Seconds to play the whole window at the steady speed. */
const LOOP_S = 26

const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2)
const mix = (a: number, b: number, t: number) => a + (b - a) * t

type P3 = [number, number, number]

/** Linear sample of a series at fractional index f. */
function at(xs: number[], f: number) {
  const i = Math.max(0, Math.min(xs.length - 2, Math.floor(f)))
  const u = Math.max(0, Math.min(1, f - i))
  return xs[i]! + (xs[i + 1]! - xs[i]!) * u
}

/** Round tick values covering [0, max]. */
function ticks(max: number, want = 5): number[] {
  if (!(max > 0)) return [0]
  const raw = max / want
  const p = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? p * 10
  const out: number[] = []
  for (let v = 0; v <= max * 1.0001; v += step) out.push(Number(v.toPrecision(6)))
  return out
}

function tickText(v: number) {
  if (v === 0) return '0'
  return Math.abs(v) >= 1e4 || Math.abs(v) < 1e-2 ? sci(v, 2) : String(Number(v.toPrecision(4)))
}

function when(level: MotionLevel, t: number, unit: string, now: number | null | undefined): string {
  if (level === 'planets') return now != null ? `the year ${(now + t).toFixed(1)}` : `${t.toFixed(2)} years on`
  if (level === 'universe') return `${sci(t, 3)} billion years after the Big Bang`
  const big = unit === 'Gyr' ? 'billion years' : 'million years'
  if (Math.abs(t) < (unit === 'Gyr' ? 0.005 : 0.5)) return 'today'
  const v = sci(Math.abs(t), 3)
  return t > 0 ? `${v} ${big} from now` : `${v} ${big} ago`
}

const UNIT_WORD: Record<string, string> = { AU: 'AU', kpc: 'kpc', Gly: 'billion light years' }

function num(x: number | null | undefined, d = 3) {
  return x == null ? '—' : sci(x, d)
}

// ── the scene ──
const KPC_LY = 3261.56
const D2R = Math.PI / 180
type M3 = number[]
const mul3 = (a: M3, b: M3): M3 => {
  const o = [0, 0, 0, 0, 0, 0, 0, 0, 0]
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) o[i * 3 + j]! += a[i * 3 + k]! * b[k * 3 + j]!
  return o
}
// Directions only, for the backdrop: ecliptic to equatorial (obliquity), equatorial to galactic
// (IAU), heliocentric galactic to the renderer's galactocentric frame (the centre lies at -x).
const EPS = 23.4393 * D2R
const ECL_EQ: M3 = [1, 0, 0, 0, Math.cos(EPS), -Math.sin(EPS), 0, Math.sin(EPS), Math.cos(EPS)]
const EQ_GAL: M3 = [-0.0548755604, -0.8734370902, -0.4838350155, 0.4941094279, -0.44482963, 0.7469822445, -0.867666149, -0.1980763734, 0.4559837762]
const GAL_GC: M3 = [-1, 0, 0, 0, -1, 0, 0, 0, 1]
const B_ECL = mul3(GAL_GC, mul3(EQ_GAL, ECL_EQ))
const B_ID: M3 = [1, 0, 0, 0, 1, 0, 0, 0, 1]
const ORDER: Record<MotionLevel, number> = { planets: 0, sun: 1, local_group: 2, universe: 3 }
const H = 1.25

const mix3 = (a: P3, b: P3, t: number): P3 => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)]
const scl = (c: number[], k: number, a = 1) => [c[0]! * k, c[1]! * k, c[2]! * k, a]

interface Morph {
  flat: number
  time: number
  grid: number
  line: number
}
interface Orbit {
  yaw: number
  pitch: number
  dist: number
  goalYaw: number
  goalPitch: number
  goalDist: number
  /** Transition multiplier on the distance, eased to 1 after a level change. */
  fly: number
  /** Overall light, eased to 1 once a level's answer is in. */
  env: number
}

function orbitCam(o: Orbit, E: number, fov: number, aspect: number, at: P3 = [0, 0, 0]): Cam {
  const D = (E / (Math.tan(fov / 2) * Math.min(1, aspect))) * 1.2 * o.dist * o.fly
  const cp = Math.cos(o.pitch)
  const off: V3 = [D * cp * Math.sin(o.yaw), -D * cp * Math.cos(o.yaw), D * Math.sin(o.pitch)]
  const eye: V3 = [at[0] + off[0], at[1] + off[1], at[2] + off[2]]
  const fwd = norm([-off[0], -off[1], -off[2]])
  const right = norm(cross(fwd, [0, 0, 1]))
  const up = cross(right, fwd)
  return { eye, right, up, fwd, fov }
}

/** CSS pixels of a scene point, or null behind the camera. */
function screen(c: Cam, p: P3, w: number, h: number): [number, number] | null {
  const d: V3 = [p[0] - c.eye[0], p[1] - c.eye[1], p[2] - c.eye[2]]
  const z = dot(c.fwd, d)
  if (z < 1e-3) return null
  const t = Math.tan(c.fov / 2)
  return [w / 2 + (dot(c.right, d) / (z * t * (w / h))) * (w / 2), h / 2 - (dot(c.up, d) / (z * t)) * (h / 2)]
}

function trailFrac(P: MotionPath, t: MotionTrack) {
  const per = t.facts.period_yr ?? (P.level === 'sun' ? P.facts.period_azimuthal_myr : P.facts.period_gyr)
  const span = P.t[P.t.length - 1]! - P.t[0]!
  if (!per || !(span > 0)) return 0.25
  return Math.min(1, (per * 0.85) / span)
}

/** Where each sample sits in the scene for the current blend of views. */
function layout(P: MotionPath, tracks: MotionTrack[], m: Morph, fi: number, lift: boolean) {
  const N = P.t.length
  const universe = P.level === 'universe'
  const signed = P.level === 'local_group'
  // A body that is itself moving (the Sun through the galaxy, the galaxy towards Andromeda): the
  // scene keeps its motion and the camera rides along.
  const sun = tracks.find((t) => t.id === (P.level === 'planets' ? 'sun' : P.level === 'sun' ? 'centre' : ''))
  let R = 0
  for (const t of tracks) {
    if (sun) {
      if (t !== sun) for (let j = 0; j < t.r.length; j += 3) R = Math.max(R, t.r[j]!)
      continue
    }
    if (universe) {
      R = Math.max(R, t.facts.comoving_gly ?? Math.max(...t.x))
      continue
    }
    for (let j = 0; j < t.x.length; j += 3) R = Math.max(R, Math.abs(t.x[j]!), Math.abs(t.y[j]!))
  }
  if (!(R > 0)) R = 1
  const t0 = P.t[0]!
  const t1 = P.t[N - 1]!
  const aNow = universe && P.series.a ? at(P.series.a, fi) : 1
  const lz = P.level === 'sun' && lift ? 20 : 1
  const dirs = tracks.map((_, i) => {
    const n = tracks.length
    const yv = 1 - ((i + 0.5) / n) * 2
    const rr = Math.sqrt(1 - yv * yv)
    const th = i * 2.399963 + 0.6
    return [Math.cos(th) * rr, Math.sin(th) * rr, yv] as P3
  })
  // the line: one number per body
  const val = (t: MotionTrack, j: number) => {
    if (signed) {
      const d = Math.hypot(t.x[j]!, t.y[j]!, t.z[j]!)
      return t.id === 'milky_way' ? -d : d
    }
    if (P.level === 'sun') return t.id === 'centre' ? 0 : (P.series.r_cyl?.[j] ?? t.r[j]!)
    if (P.level === 'planets' && t.id === 'sun') return 0
    return t.r[j]!
  }
  let max = 0
  for (const t of tracks) for (let j = 0; j < N; j += 2) max = Math.max(max, Math.abs(val(t, j)))
  if (universe && P.series.hubble_radius_gly) max = Math.max(max, ...P.series.hubble_radius_gly.slice(0, Math.ceil(fi) + 1))
  max = (max || 1) * 1.08
  const X = (v: number) => (signed ? (v / max) * 1.25 : -1.25 + (v / max) * 2.5)
  const lane = (i: number) => (universe || signed ? 0 : ((i % 2) * 2 - 1) * 0.035)
  const space = (t: MotionTrack, i: number, j: number): P3 => {
    const time = ((P.t[j]! - t0) / (t1 - t0) - 0.5) * 2 * H
    if (universe) {
      const a = P.series.a?.[j] ?? 1
      const chi = t.facts.comoving_gly ?? t.x[j]! / a
      const d = mix(t.x[j]!, chi * aNow, m.time * (1 - m.grid)) / R
      const dr = dirs[i]!
      return [dr[0] * d, dr[1] * d, dr[2] * d * (1 - m.flat) * (1 - m.time) + time * m.time]
    }
    // in spacetime the anchor's own drift is taken out, so time alone runs up the axis; the height
    // lift stretches only what is measured from the anchor, never the drift itself
    const k = sun ? 1 - m.time : 0
    const ax = sun ? sun.x[j]! : 0
    const ay = sun ? sun.y[j]! : 0
    const az = sun ? sun.z[j]! : 0
    const x = ax * k + t.x[j]! - ax
    const y = ay * k + t.y[j]! - ay
    const z = az * k + (t.z[j]! - az) * lz
    return [x / R, y / R, mix((z / R) * (1 - m.flat), time, m.time)]
  }
  const pos = (t: MotionTrack, i: number, j: number): P3 => {
    if (m.line < 1e-3) return space(t, i, j)
    const l: P3 = [X(val(t, j)), 0, lane(i)]
    return m.line > 0.999 ? l : mix3(space(t, i, j), l, m.line)
  }
  const head = (t: MotionTrack, i: number): P3 => {
    const j0 = Math.max(0, Math.min(N - 2, Math.floor(fi)))
    return mix3(pos(t, i, j0), pos(t, i, j0 + 1), Math.max(0, Math.min(1, fi - j0)))
  }
  const centre: P3 = [mix(0, X(0), m.line), 0, 0]
  // where the camera looks: the moving Sun, or the centre
  let focus: P3 = centre
  if (sun) {
    const j0 = Math.max(0, Math.min(N - 2, Math.floor(fi)))
    const f = Math.max(0, Math.min(1, fi - j0))
    const g = (a: number[]) => mix(a[j0]!, a[j0 + 1]!, f) / R
    const k = 1 - m.time
    focus = mix3([g(sun.x) * k, g(sun.y) * k, g(sun.z) * k * (1 - m.flat)], centre, m.line)
  }
  // how far out the scene reaches, for the camera
  let ext = 1
  if (universe) {
    let now = 0
    let end = 0
    const j = Math.min(N - 1, Math.round(fi))
    for (const t of tracks) {
      now = Math.max(now, t.x[j]! / R)
      end = Math.max(end, t.x[N - 1]! / R)
    }
    const sp = 1.1 * Math.sqrt(Math.max(now, 0.03))
    ext = mix(mix(sp, Math.max(1.6, 1.05 * aNow), m.time), Math.max(1.6, 0.75 * end), m.grid)
  } else ext = mix(1.08, 1.6, m.time)
  ext = mix(ext, 1.4, m.line)
  return { N, R, universe, signed, max, X, val, pos, head, centre, focus, moving: !!sun, ext, aNow }
}
type Layout = ReturnType<typeof layout>

/** A pictorial cosmic web in comoving billions of light years: clusters, filaments between them, a few loners. */
function cosmicWeb(R: number) {
  let s = 99
  const rnd = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd())
  const inBall = (r: number): P3 => {
    for (;;) {
      const p: P3 = [rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1]
      if (p[0] ** 2 + p[1] ** 2 + p[2] ** 2 <= 1) return [p[0] * r, p[1] * r, p[2] * r]
    }
  }
  const K = 110
  const C = Array.from({ length: K }, () => inBall(R * 1.15))
  const nn = C.map((c, i) => {
    let b = 0
    let bd = Infinity
    C.forEach((d, k) => {
      if (k === i) return
      const q = (c[0] - d[0]) ** 2 + (c[1] - d[1]) ** 2 + (c[2] - d[2]) ** 2 + rnd() * R * R * 0.02
      if (q < bd) {
        bd = q
        b = k
      }
    })
    return b
  })
  const n = 3200
  const out = new Float32Array(n * DSK_FLOATS)
  for (let g = 0; g < n; g++) {
    const r = rnd()
    const ci = Math.floor(rnd() * K)
    const c = C[ci]!
    let p: P3
    let cluster = false
    if (r < 0.42) {
      const sg = R * 0.022
      p = [c[0] + gauss() * sg, c[1] + gauss() * sg, c[2] + gauss() * sg]
      cluster = true
    } else if (r < 0.9) {
      const d = C[nn[ci]!]!
      const u = rnd()
      const sg = R * 0.01
      p = [mix(c[0], d[0], u) + gauss() * sg, mix(c[1], d[1], u) + gauss() * sg, mix(c[2], d[2], u) + gauss() * sg]
    } else p = inBall(R * 1.15)
    const ell = rnd() < (cluster ? 0.55 : 0.14)
    const nrm = norm([rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1])
    const rad = R * (0.0007 + 0.0016 * rnd() ** 3)
    const uu = norm(cross(nrm, Math.abs(nrm[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]))
    const vv = cross(nrm, uu)
    const sq = ell ? 0.55 + 0.45 * rnd() : 1
    const tint = ell ? [1, 0.84, 0.66] : [0.78, 0.86, 1]
    const br = 0.25 + 0.9 * rnd() ** 2
    out.set([...p, uu[0] * rad, uu[1] * rad, uu[2] * rad, vv[0] * rad * sq, vv[1] * rad * sq, vv[2] * rad * sq, tint[0]!, tint[1]!, tint[2]!, br, rnd(), ell ? 1 : 0], g * DSK_FLOATS)
  }
  return { data: out, n }
}

const DRAWN: Record<MotionLevel, string> = {
  planets: 'Planets and the Sun are drawn far larger than their true size; the paths are to scale.',
  sun: 'The paths are to scale; the galaxy behind is the explorer’s model, seen from where the Sun is.',
  local_group: 'The two galaxies are drawn about two and a half times their size, so their disks read at this distance.',
  universe: 'The galaxies scattered through space are pictorial; only the marked distances and the Hubble distance are computed.',
}

const PLANET_PX: Record<string, number> = { mercury: 30, venus: 40, earth: 42, mars: 34, jupiter: 64, saturn: 58, uranus: 48, neptune: 48 }

interface Label {
  p: P3
  text: string
  color: string
  a: number
  dx?: number
  dy?: number
  centre?: boolean
  strong?: boolean
}

export default function Motion({ onBack, shape }: { onBack: () => void; shape: Shape | null | undefined }) {
  const [level, setLevel] = useState<MotionLevel>('planets')
  const [dim, setDim] = useState<Dim>(3)
  const [winId, setWinId] = useState<Record<MotionLevel, string>>({ planets: 'inner', sun: 'one', local_group: 'next', universe: 'all' })
  const [galactic, setGalactic] = useState(true)
  const [carried, setCarried] = useState(true)
  const [lift, setLift] = useState(true)
  const [playing, setPlaying] = useState(!reducedMotion())
  const [speed, setSpeed] = useState(1)
  const [pick, setPick] = useState<Record<MotionLevel, string>>({ planets: 'earth', sun: 'sun', local_group: 'andromeda', universe: 'z = 1' })
  const [u, setU] = useState(0)
  const [bare, setBare] = useState(false)
  const [glErr, setGlErr] = useState<string | null>(null)
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const labelBox = useRef<HTMLDivElement>(null)

  const win = WINDOWS[level].find((w) => w.id === winId[level]) ?? WINDOWS[level][0]!
  const args = {
    level,
    from: win.from,
    to: win.to,
    n: win.n,
    ...(level === 'planets' ? { galactic } : {}),
    ...(level === 'sun' ? { moving: carried } : {}),
    ...(level === 'universe' ? { z_marks: [0.1, 0.3, 0.5, 1, 2, 3, 5, 8] } : {}),
  }
  const live = useEngine('motion.path', args)
  const cosmos = useEngine('motion.path', dim === 5 && level !== 'universe' ? { level: 'universe', from: 1, to: 32, n: 320 } : null)

  // Only draw an answer that matches what is asked for, so a level never shows another's data.
  const P: MotionPath | null =
    live.data &&
    live.data.level === level &&
    live.data.t.length === win.n &&
    live.data.t[0] === win.from &&
    (level !== 'planets' || live.data.tracks.some((t) => t.id === 'sun') === galactic) &&
    (level !== 'sun' || live.data.tracks.some((t) => t.id === 'centre') === carried)
      ? live.data
      : null
  const C = cosmos.data && cosmos.data.level === 'universe' ? cosmos.data : null

  const shown: MotionTrack[] = useMemo(() => {
    if (!P) return []
    const keep = win.show
    return P.tracks.filter((t) => !keep || keep.includes(t.id) || t.id === 'sun' || t.id === 'centre')
  }, [P, win.show])

  const tint = (t: MotionTrack, i: number) => COLOR[t.id] ?? GALAXY_TINTS[i % GALAXY_TINTS.length]!

  // ── animation state kept outside React ──
  const orbit = useRef<Orbit>({ yaw: -0.55, pitch: 0.5, dist: 1, goalYaw: -0.55, goalPitch: 0.5, goalDist: 1, fly: 1, env: 0 })
  const morph = useRef<Morph>({ flat: 0, time: 0, grid: 0, line: 0 })
  const cursor = useRef(0)
  const scene = useRef<MotionScene | null>(null)
  const built = useRef({ key: '', P: null as MotionPath | null, C: null as MotionPath | null, web: null as MotionPath | null, level: null as MotionLevel | null })
  const rib = useRef(new Ribbons())
  const lastCam = useRef<number[]>([])
  const drag = useRef<{ x: number; y: number } | null>(null)
  const lastUi = useRef(0)
  const S = useLatest({ P, C, shown, dim, level, playing, speed, lift, size, pick: pick[level], galactic, shape })

  const hasShape = !!shape
  useEffect(() => {
    if (!canvas.current || !shape) return
    let s: MotionScene
    try {
      s = new MotionScene(canvas.current, shape)
    } catch (e) {
      setGlErr((e as Error).message)
      return
    }
    scene.current = s
    built.current = { key: '', P: null, C: null, web: null, level: null }
    return () => {
      s.dispose()
      if (scene.current === s) scene.current = null
    }
  }, [hasShape])

  // New window or level: start at the beginning, or at today for the universe.
  useEffect(() => {
    if (!P) return
    let start = 0
    if (P.level === 'universe') {
      const age = P.facts.age_now_gyr ?? 13.8
      start = Math.max(0, Math.min(1, (age - P.t[0]!) / (P.t[P.t.length - 1]! - P.t[0]!)))
      if (start > 0.98) start = 0
    } else if (P.t[0]! < 0) start = -P.t[0]! / (P.t[P.t.length - 1]! - P.t[0]!)
    cursor.current = start
    setU(start)
  }, [P?.level, P?.t.length, P?.t[0], galactic, carried])

  // Camera goals per dimension.
  useEffect(() => {
    const c = orbit.current
    if (dim === 1) {
      c.goalPitch = 0.0
      c.goalYaw = 0
    } else if (dim === 2) {
      c.goalPitch = Math.PI / 2 - 1e-3
      c.goalYaw = 0
    } else if (dim === 3) {
      c.goalPitch = 0.48
      c.goalYaw = -0.55
    } else {
      c.goalPitch = 0.2
      c.goalYaw = -0.6
    }
    c.goalDist = 1
    if (reducedMotion()) {
      c.pitch = c.goalPitch
      c.yaw = c.goalYaw
    }
  }, [dim, level])

  useFrame((_t, rawDt) => {
    const st = S.current
    const el = canvas.current
    const sc = scene.current
    if (!el || !sc || !st.size.w) return
    const t0 = performance.now()
    const dt = Math.min(rawDt, 0.1)
    const { w, h } = st.size
    const rm = reducedMotion()

    // morphs and camera
    const m = morph.current
    const k = rm ? 1 : 1 - Math.exp(-dt * 3.2)
    const goals = { flat: st.dim <= 2 ? 1 : 0, time: st.dim >= 4 ? 1 : 0, grid: st.dim === 5 ? 1 : 0, line: st.dim === 1 ? 1 : 0 }
    for (const key of ['flat', 'time', 'grid', 'line'] as const) {
      m[key] += (goals[key] - m[key]) * k
      if (Math.abs(goals[key] - m[key]) < 1e-4) m[key] = goals[key]
    }
    const o = orbit.current
    if (!drag.current) {
      o.yaw += (o.goalYaw - o.yaw) * k
      o.pitch += (o.goalPitch - o.pitch) * k
      if (st.dim >= 3 && st.playing && !rm) o.goalYaw += dt * 0.03
    }
    o.dist += (o.goalDist - o.dist) * k
    const P = st.P
    if (P && built.current.level !== P.level) {
      const from = built.current.level
      built.current.level = P.level
      if (from && !rm) {
        o.fly = ORDER[P.level] > ORDER[from] ? 0.08 : 9
        o.env = 0
      }
    }
    const kf = rm ? 1 : 1 - Math.exp(-dt * 1.5)
    o.fly = Math.exp(Math.log(o.fly) * (1 - kf))
    o.env += ((P ? 1 : 0) - o.env) * (rm ? 1 : 1 - Math.exp(-dt * (P ? 2.2 : 9)))

    // time
    if (st.playing && P) {
      cursor.current += (dt * st.speed) / LOOP_S
      if (cursor.current > 1) cursor.current -= 1
      const now = performance.now()
      if (now - lastUi.current > 120) {
        lastUi.current = now
        setU(cursor.current)
      }
    }

    const dpr = dprCap(2)
    const cw = Math.round(w * dpr)
    const ch = Math.round(h * dpr)
    sc.gr.governor.setMax(Math.min(1, 1.25 / dpr))
    const fov = mix(mix(46, 13, m.flat), 30, m.line) * D2R

    const labels: Label[] = []
    let L: Layout | null = null
    let E = 1.1
    if (P) {
      const fi = cursor.current * (P.t.length - 1)
      L = layout(P, st.shown, m, fi, st.lift)
      E = L.ext
    }
    const cam = orbitCam(o, E, fov, w / h, L?.focus)

    // geometry: paths are rebuilt only when what they depend on changes
    const cursorU = cursor.current
    if (P && L) {
      const fi = cursorU * (P.t.length - 1)
      const key = [m.flat, m.time, m.grid, m.line].map((v) => v.toFixed(4)).join() + `|${st.lift}|${L.universe ? fi.toFixed(1) : ''}|${st.C ? 1 : 0}|${st.shown.length}`
      if (key !== built.current.key || built.current.P !== P || built.current.C !== st.C) {
        built.current.key = key
        built.current.P = P
        built.current.C = st.C
        buildPaths(rib.current, P, st.C, L, m, fi, st.shown)
        sc.setRibbons(rib.current.data(), rib.current.n)
      }
      if (L.universe && built.current.web !== P) {
        built.current.web = P
        const web = cosmicWeb(L.R)
        sc.setDisks(web.data, web.n)
      }
      buildBodies(sc, P, L, m, st, cam, w, h, labels)
      frameLabels(P, L, m, st, fi, labels)
    } else {
      sc.setSprites(new Float32Array(0), 0)
    }

    // the backdrop
    let galaxy: { pos: V3; B: number[]; gain: number } | null = null
    const lvl = P?.level ?? st.level
    const shapeR = st.shape?.r0_ly ?? 26000
    if (lvl === 'planets') galaxy = { pos: [shapeR, 0, 45], B: st.galactic ? GAL_GC : B_ECL, gain: 1 - 0.5 * m.time }
    else if (lvl === 'sun' && L) {
      // the backdrop galaxy sits on its centre, wherever that has moved to
      const s = L.R * KPC_LY
      const c = L.moving ? L.focus : [0, 0, 0]
      galaxy = { pos: [(cam.eye[0] - c[0]!) * s, (cam.eye[1] - c[1]!) * s, (cam.eye[2] - c[2]!) * s], B: B_ID, gain: (1 - m.time) * (1 - 0.8 * m.line) }
    }
    const universe = lvl === 'universe'
    const camKey = [...cam.eye, ...cam.fwd, fov]
    const still = camKey.every((v, i) => Math.abs(v - (lastCam.current[i] ?? NaN)) < 1e-6)
    lastCam.current = camKey
    sc.render({
      cw,
      ch,
      cssH: h,
      cam,
      galaxy,
      neb: universe ? 0.5 : 0.8,
      nebTint: universe ? [0.5, 0.42, 0.75] : [0.35, 0.45, 0.9],
      exposure: o.env * o.env,
      cursor: cursorU,
      ghost: L?.universe ? 0.08 : 0.11,
      scaleA: L ? L.aNow / L.R : 1,
      scaleH: L && P?.series.hubble_radius_gly ? at(P.series.hubble_radius_gly, cursorU * (P.t.length - 1)) / L.R : 1,
      nowZ: (cursorU - 0.5) * 2 * H,
      ribbons: 1,
      sprites: 1,
      stars: lvl === 'sun' ? 0.25 : lvl === 'planets' ? 0.55 : 1,
      disks: {
        scale: L?.universe ? L.aNow / L.R : 1,
        flat: L?.universe ? m.flat : 0,
        alpha: L?.universe ? 0.9 * (1 - m.time) * (1 - m.line) : lvl === 'local_group' ? 1 - 0.85 * m.grid : 0,
        minPx: L?.universe ? 2.6 : 30,
      },
      time: performance.now() / 1000,
      dt,
      still,
    })
    sc.gr.governor.tick(Math.max(dt * 1000, performance.now() - t0))
    placeLabels(labels, cam, w, h)
  })

  // ── paths, grids and axes, as glowing ribbons ──
  function buildPaths(rb: Ribbons, P: MotionPath, Cz: MotionPath | null, L: Layout, m: Morph, fi: number, tracks: MotionTrack[]) {
    rb.clear()
    const { N, R, universe } = L
    const fade5 = universe ? 1 : 1 - m.grid
    const open = (1 - m.time) * (1 - m.line)
    // reference rings in the plane
    if (!universe && !L.moving && open > 0.01) {
      for (const r of ticks(R, 4).map((v) => v / R).filter((v) => v > 0 && v <= 1.05)) rb.circle(r, 0, [0.5, 0.6, 1, 0.05 * open], 2.4)
    }
    // the comoving lattice and the Hubble sphere
    if (universe && P.series.a && open > 0.01) {
      const sp = 1.6
      const n = Math.ceil((R * 1.2) / sp)
      for (let i = -n; i <= n; i++) {
        const c = [0.45, 0.58, 1, (i === 0 ? 0.07 : 0.035) * open]
        rb.line([[i * sp, -n * sp, 0], [i * sp, 0, 0], [i * sp, n * sp, 0]], c, 2.2, MODE.comoving)
        rb.line([[-n * sp, i * sp, 0], [0, i * sp, 0], [n * sp, i * sp, 0]], c, 2.2, MODE.comoving)
      }
      if (P.series.hubble_radius_gly) rb.circle(1, 0, [1, 0.62, 0.26, 0.9 * open], 3.2, MODE.hubble, 90, 240)
    }
    // the time axis and the slice of now
    if (m.time > 0.01 && (universe || m.grid < 0.5)) {
      const a = m.time * (universe ? 1 : 1 - 2 * m.grid)
      rb.line([[0, 0, -H], [0, 0, H]], [0.8, 0.86, 1, 0.22 * a], 2.2)
      rb.circle(universe ? 1.05 * L.aNow : 1.04, 0, [0.55, 0.68, 1, 0.5 * a], 3, MODE.now)
      rb.circle(universe ? 0.6 * L.aNow : 0.6, 0, [0.55, 0.68, 1, 0.16 * a], 2, MODE.now)
    }
    // the line
    if (m.line > 0.01) {
      const a = m.line
      const lo = L.signed ? -L.max : 0
      rb.line([[L.X(lo), 0, 0], [L.X(0), 0, 0], [L.X(L.max), 0, 0]], [0.8, 0.86, 1, 0.3 * a], 2.4)
      for (const v of ticks(L.max / 1.08)) for (const s of L.signed && v > 0 ? [-1, 1] : [1]) rb.line([[L.X(s * v), 0, -0.022], [L.X(s * v), 0, 0.022]], [0.8, 0.86, 1, 0.4 * a], 2)
      if (universe && P.series.hubble_radius_gly) {
        const x = L.X(at(P.series.hubble_radius_gly, fi))
        rb.line([[x, 0, -0.06], [x, 0, 0.12]], [1, 0.62, 0.26, 1.1 * a], 2.6)
      }
    }
    // 5D for bound systems: cosmic time upward, the comoving lattice flaring, the orbit keeping its size
    if (m.grid > 0.01 && !universe && Cz?.series.a) buildExpansion(rb, P, Cz, m, tracks)
    // the paths
    const step = Math.max(1, Math.floor(N / 1100))
    tracks.forEach((t, i) => {
      const sunHere = P.level === 'planets' && t.id === 'sun'
      const a = fade5 * (sunHere ? 1 - m.line : 1)
      if (a < 0.02) return
      const pts: number[][] = []
      const s: number[] = []
      for (let j = 0; ; j = Math.min(N - 1, j + step)) {
        pts.push(L.pos(t, i, j))
        s.push(j / (N - 1))
        if (j === N - 1) break
      }
      const trail = mix(trailFrac(P, t), 1, Math.max(m.time, universe ? 1 : 0, m.line))
      rb.line(pts, [...scl(linear(tint(t, i)), 1.7), a], sunHere ? 5 : 6.5, MODE.trail, s, trail)
    })
  }

  function buildExpansion(rb: Ribbons, P: MotionPath, Cz: MotionPath, m: Morph, tracks: MotionTrack[]) {
    const a = Cz.series.a!
    const T = Cz.t
    const n = T.length
    const age = Cz.facts.age_now_gyr ?? 13.8
    const Z = (t: number) => ((t - T[0]!) / (T[n - 1]! - T[0]!) - 0.5) * 2 * H
    const k0 = Math.max(0, T.findIndex((t) => t >= age))
    const aNow = a[k0] ?? 1
    const sys = 0.5
    const A = m.grid
    const G = 4
    for (let i = -G; i <= G; i++) {
      for (let j = -G; j <= G; j++) {
        if ((i + j) % 2 !== 0 && Math.abs(i) + Math.abs(j) > 3) continue
        const pts: number[][] = []
        for (let q = 0; q < n; q += 3) pts.push([i * (a[q]! / aNow) * sys, j * (a[q]! / aNow) * sys, Z(T[q]!)])
        rb.line(pts, i === 0 && j === 0 ? [1, 1, 1, 0.25 * A] : [0.5, 0.65, 1, 0.07 * A], 2.2)
      }
    }
    const slices = [2, 5, 9, age, 20, 28]
    for (const tt of slices) {
      const q = T.findIndex((t) => t >= tt)
      if (q < 0) continue
      const s = (a[q]! / aNow) * sys
      const now = tt === age
      const c = now ? [1, 0.72, 0.38, 0.4 * A] : [0.5, 0.65, 1, 0.06 * A]
      for (let i = -G; i <= G; i++) {
        rb.line([[i * s, -G * s, Z(tt)], [i * s, G * s, Z(tt)]], c, 2)
        rb.line([[-G * s, i * s, Z(tt)], [G * s, i * s, Z(tt)]], c, 2)
      }
    }
    const anchor = P.level === 'planets' ? 'sun' : 'centre'
    const tr = tracks.filter((t) => t.id !== anchor)
    const sunT = tracks.find((t) => t.id === anchor)
    const outer = tr.reduce((mx, t) => Math.max(mx, ...t.r.filter((_, i) => i % 7 === 0)), 0) || 1
    for (const tt of slices) {
      const zz = Z(tt)
      const now = tt === age
      tr.forEach((t) => {
        const col = linear(tint(t, tracks.indexOf(t)))
        const pts: number[][] = []
        const step = Math.max(1, Math.floor(t.x.length / 360))
        for (let j = 0; j < t.x.length; j += step) {
          const px = t.x[j]! - (sunT ? sunT.x[j]! : 0)
          const py = t.y[j]! - (sunT ? sunT.y[j]! : 0)
          pts.push([(px / outer) * sys, (py / outer) * sys, zz])
        }
        rb.line(pts, scl(col, now ? 1.8 : 0.6, A), now ? 5 : 3)
      })
    }
    for (const s of [-1, 1]) rb.line([[s * sys, 0, Z(T[0]!)], [s * sys, 0, Z(T[n - 1]!)]], [1, 0.8, 0.5, 0.3 * A], 2.2)
  }

  // ── bodies: sprites, galaxy disks and their names ──
  function buildBodies(sc: MotionScene, P: MotionPath, L: Layout, m: Morph, st: typeof S.current, cam: Cam, w: number, h: number, labels: Label[]) {
    const tracks = st.shown
    const universe = L.universe
    const fade5 = universe ? 1 : 1 - m.grid
    const spr: number[] = []
    const add = (p: P3, col: number[], size: number, kind: number, lx = 0, ly = 0) => spr.push(p[0], p[1], p[2], col[0]!, col[1]!, col[2]!, 1, size, kind, lx, ly)
    const sunTrack = P.level === 'planets' ? tracks.findIndex((t) => t.id === 'sun') : -1
    const sunAt: P3 = sunTrack >= 0 ? L.head(tracks[sunTrack]!, sunTrack) : L.centre
    const sunS = screen(cam, sunAt, w, h)
    const disks: number[] = []
    tracks.forEach((t, i) => {
      const p = L.head(t, i)
      const hex = tint(t, i)
      const col = linear(hex)
      const picked = st.pick === t.id || st.pick === t.name
      if (fade5 < 0.02) return
      let size = 16
      if (P.level === 'planets' && t.id !== 'sun') {
        size = PLANET_PX[t.id] ?? 26
        const q = screen(cam, p, w, h)
        let lx = 0.6
        let ly = 0.4
        if (q && sunS) {
          const dx = sunS[0] - q[0]
          const dy = -(sunS[1] - q[1])
          const l = Math.hypot(dx, dy) || 1
          lx = dx / l
          ly = dy / l
        }
        add(p, scl(col, 1.5 * fade5), size, KIND.planet, lx, ly)
      } else if (t.id === 'sun') {
        size = P.level === 'sun' ? 74 : 64
        add(p, scl([1, 0.82, 0.56], 1.3 * fade5 * (P.level === 'planets' ? 1 - m.line : 1)), size, KIND.sun)
      } else if (t.id === 'centre') {
        size = 70
        add(p, scl(col, 0.8 * fade5), size, KIND.core)
      } else if (t.id === 'milky_way' || t.id === 'andromeda') {
        size = 46
        add(p, scl(col, 1.6 * fade5), size, KIND.core)
        const rad = ((st.shape?.radius_ly ?? 50000) / KPC_LY / L.R) * 2.6 * (t.id === 'andromeda' ? 1.45 : 1)
        const nrm = norm(t.id === 'milky_way' ? [0.35, -0.55, 0.76] : [-0.62, 0.25, 0.74])
        const uu = norm(cross(nrm, [0, 0, 1]))
        const vv = cross(nrm, uu)
        disks.push(...p, uu[0] * rad, uu[1] * rad, uu[2] * rad, vv[0] * rad, vv[1] * rad, vv[2] * rad, ...(t.id === 'milky_way' ? [0.95, 0.97, 1] : [1, 0.93, 0.85]), 2.2, t.id === 'milky_way' ? 0.31 : 0.77, 0)
      } else {
        size = picked ? 24 : 18
        add(p, scl(col, 2.2), size, KIND.core)
      }
      if (picked && !(P.level === 'planets' && t.id === 'sun')) add(p, [0.9, 0.9, 1], size + 16, KIND.ring)
      const showName = !(universe && !picked && tracks.length > 5 && m.time < 0.5)
      if (showName && !(P.level === 'planets' && t.id === 'sun' && m.line > 0.5)) labels.push({ p, text: t.name, color: picked ? '#ffffff' : hex, a: fade5, dx: size * 0.32 + 6, dy: -size * 0.22 - 6, strong: picked })
    })
    // the centre
    if (fade5 > 0.02 && (!universe || m.time < 0.5)) {
      const ca = fade5 * (universe ? 1 - 2 * m.time : 1)
      if (P.level === 'planets' && !st.galactic) {
        add(L.centre, scl([1, 0.82, 0.56], 1.3 * ca), 72, KIND.sun)
        labels.push({ p: L.centre, text: 'Sun', color: '#ffd58f', a: ca, dx: 14, dy: -14 })
      } else if (P.level === 'sun' && !L.moving) {
        add(L.centre, scl([1, 0.85, 0.6], 0.7 * ca), 70, KIND.core)
        labels.push({ p: L.centre, text: 'galactic centre', color: '#ffe6b8', a: ca, dx: 14, dy: -14 })
      } else if (universe) {
        add(L.centre, scl([0.9, 0.94, 1], 2 * ca), 22, KIND.core)
        labels.push({ p: L.centre, text: 'us', color: '#e8eeff', a: ca, dx: 10, dy: -10 })
      } else if (P.level === 'local_group') add(L.centre, [0.4, 0.42, 0.5], 14, KIND.ring)
    }
    sc.setSprites(new Float32Array(spr), spr.length / SPR_FLOATS)
    if (P.level === 'local_group') sc.setDisks(new Float32Array(disks), disks.length / DSK_FLOATS)
  }

  // ── words placed in the scene ──
  function frameLabels(P: MotionPath, L: Layout, m: Morph, st: typeof S.current, fi: number, labels: Label[]) {
    const { R, universe, N } = L
    const open = (1 - m.time) * (1 - m.line)
    const dim = '#c9d2ee'
    if (!universe && !L.moving && open > 0.05) {
      for (const r of ticks(R, 4).map((v) => v / R).filter((v) => v > 0 && v <= 1.05)) labels.push({ p: [r * 0.7071, -r * 0.7071, 0], text: `${tickText(r * R)} ${P.len_unit}`, color: dim, a: open * 0.7, dx: 6, dy: -8 })
    }
    if (universe && open > 0.05 && P.series.hubble_radius_gly) {
      const rh = at(P.series.hubble_radius_gly, fi) / R
      labels.push({ p: [0, -rh, 0], text: 'Hubble distance: receding at the speed of light', color: '#ffc76b', a: open, dy: 18, centre: true })
    }
    if (m.time > 0.05 && (universe || m.grid < 0.5)) {
      const a = m.time * (universe ? 1 : 1 - 2 * m.grid)
      labels.push({ p: [0, 0, -H], text: when(P.level, P.t[0]!, P.t_unit, P.facts.now_yr), color: dim, a, dy: 20, centre: true })
      labels.push({ p: [0, 0, H], text: when(P.level, P.t[N - 1]!, P.t_unit, P.facts.now_yr), color: dim, a, dy: -14, centre: true })
      labels.push({ p: [0, 0, H], text: 'time', color: '#eef0f7', a, dy: -32, centre: true })
    }
    if (m.line > 0.05) {
      const a = m.line
      for (const v of ticks(L.max / 1.08)) for (const s of L.signed && v > 0 ? [-1, 1] : [1]) labels.push({ p: [L.X(s * v), 0, -0.022], text: tickText(v), color: dim, a: a * 0.8, dy: 16, centre: true })
      const cap = universe ? `proper distance from us, ${UNIT_WORD[P.len_unit]}` : L.signed ? `distance from the pair’s centre of mass, ${P.len_unit}` : P.level === 'sun' ? `distance from the galactic centre, ${P.len_unit}` : `distance from the Sun, ${P.len_unit}`
      labels.push({ p: [0, 0, -0.022], text: cap, color: '#eef0f7', a, dy: 42, centre: true })
      if (universe && P.series.hubble_radius_gly) labels.push({ p: [L.X(at(P.series.hubble_radius_gly, fi)), 0, 0.12], text: 'Hubble distance', color: '#ffc76b', a, dy: -12, centre: true })
    }
    const Cz = st.C
    if (m.grid > 0.05 && !universe && Cz) {
      const T = Cz.t
      const n = T.length
      const age = Cz.facts.age_now_gyr ?? 13.8
      const Z = (t: number) => ((t - T[0]!) / (T[n - 1]! - T[0]!) - 0.5) * 2 * H
      const A = m.grid
      labels.push({ p: [0, 0, Z(T[0]!)], text: `${sci(T[0]!, 2)} billion years after the Big Bang`, color: dim, a: A, dy: 22, centre: true })
      labels.push({ p: [0, 0, Z(T[n - 1]!)], text: `${sci(T[n - 1]!, 3)} billion years`, color: dim, a: A, dy: -14, centre: true })
      labels.push({ p: [0, 0, Z(T[n - 1]!)], text: 'cosmic time', color: '#eef0f7', a: A, dy: -32, centre: true })
      labels.push({ p: [0.55, 0, Z(age)], text: 'today', color: '#ffd58f', a: A, dx: 8 })
    }
  }

  const pool = useRef<HTMLSpanElement[]>([])
  function placeLabels(labels: Label[], cam: Cam, w: number, h: number) {
    const box = labelBox.current
    if (!box) return
    const env = orbit.current.env
    let used = 0
    for (const l of labels) {
      if (l.a * env < 0.02 || used >= 64) continue
      const q = screen(cam, l.p, w, h)
      if (!q || q[0] < -200 || q[0] > w + 200 || q[1] < -50 || q[1] > h + 50) continue
      let el = pool.current[used]
      if (!el) {
        el = document.createElement('span')
        el.className = 'mo-lab'
        box.appendChild(el)
        pool.current[used] = el
      }
      if (el.textContent !== l.text) el.textContent = l.text
      el.style.opacity = String(Math.min(1, l.a * env))
      el.style.color = l.color
      el.dataset.strong = l.strong ? 'yes' : 'no'
      el.style.transform = `translate3d(${(q[0] + (l.dx ?? 0)).toFixed(1)}px, ${(q[1] + (l.dy ?? 0)).toFixed(1)}px, 0) translate(${l.centre ? '-50%' : '0'}, -50%)`
      el.style.display = ''
      used++
    }
    for (let i = used; i < pool.current.length; i++) pool.current[i]!.style.display = 'none'
  }

  // ── pointer ──
  const onDown = (e: React.PointerEvent) => {
    if (dim < 3) return
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, y: e.clientY }
  }
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const c = orbit.current
    c.yaw -= (e.clientX - d.x) * 0.006
    c.pitch = Math.max(-0.25, Math.min(Math.PI / 2 - 1e-3, c.pitch + (e.clientY - d.y) * 0.005))
    c.goalYaw = c.yaw
    c.goalPitch = c.pitch
    d.x = e.clientX
    d.y = e.clientY
  }
  const onUp = () => (drag.current = null)
  const onWheel = (e: React.WheelEvent) => {
    const c = orbit.current
    c.goalDist = Math.max(0.15, Math.min(6, c.goalDist * Math.exp(e.deltaY * 0.0015)))
  }

  // keys: 1 to 5 choose the view, space plays, arrows scrub, H clears the view, Esc goes back (handled by the explorer)
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.('input,textarea,select,[contenteditable]')) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const k = e.key
      if (k >= '1' && k <= '5') setDim(Number(k) as Dim)
      else if (k === 'h' || k === 'H') setBare((b) => !b)
      else if (k === ' ') {
        if ((e.target as HTMLElement).closest?.('button')) return
        e.preventDefault()
        setPlaying((p) => !p)
      } else if (k === 'ArrowRight' || k === 'ArrowLeft') {
        e.preventDefault()
        cursor.current = Math.max(0, Math.min(1, cursor.current + (k === 'ArrowRight' ? 1 : -1) * 0.01))
        setU(cursor.current)
      }
    }
    addEventListener('keydown', down)
    return () => removeEventListener('keydown', down)
  }, [])

  // ── readouts, all from the engine's samples ──
  const L = LEVELS.find((l) => l.id === level)!
  const D = DIMS.find((x) => x.d === dim)!
  const N = P?.t.length ?? 0
  const j = P ? Math.round(u * (N - 1)) : 0
  const sel = shown.find((t) => t.id === pick[level] || t.name === pick[level]) ?? shown.find((t) => t.id !== 'sun') ?? shown[0]
  const F = P?.facts ?? {}

  return (
    <div className="mo" data-dim={dim} data-bare={bare ? 'yes' : 'no'}>
      <div
        className="mo-view"
        ref={ref}
        role="img"
        aria-label={`${L.title}, shown in ${D.label}: ${D.sub}.`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onWheel={onWheel}
        data-drag={dim >= 3 ? 'yes' : 'no'}
      >
        <canvas ref={canvas} />
        <div className="mo-labels" ref={labelBox} aria-hidden="true" />
        {glErr && <p className="mo-wait">This view needs WebGL 2: {glErr}</p>}
        {!P && !live.error && !glErr && <p className="mo-wait">Asking the engine…</p>}
        {live.error && !P && <p className="mo-wait">{live.error.message}</p>}
      </div>

      <header className="mo-head">
        <div className="mo-seg" role="group" aria-label="What moves">
          {LEVELS.map((l) => (
            <button type="button" key={l.id} className="mo-b" aria-pressed={level === l.id} onClick={() => setLevel(l.id)}>
              {l.label}
            </button>
          ))}
        </div>
        <div className="mo-dims" role="group" aria-label="Dimensions">
          {DIMS.map((x) => (
            <button type="button" key={x.d} className="mo-dim" aria-pressed={dim === x.d} onClick={() => setDim(x.d)} aria-keyshortcuts={String(x.d)}>
              <span className="mo-dim-n">{x.label}</span>
              <span className="mo-dim-s">{x.sub}</span>
            </button>
          ))}
        </div>
        <button type="button" className="mo-b mo-back mo-hide" onClick={() => setBare(true)} aria-keyshortcuts="h">
          Hide panels
        </button>
        <button type="button" className="mo-b mo-back" onClick={onBack}>
          Back to the galaxy
        </button>
      </header>

      <aside className="mo-read" aria-live="polite">
        <h2 className="mo-title">{L.title}</h2>
        <p className="mo-lede">{L.lede}</p>
        <p className="mo-what">
          <span className="mo-what-d">{D.label}</span> {D.what[level === 'universe' ? 'universe' : 'bound']}
        </p>
        {P && (
          <div className="mo-now">
            <div className="mo-when">{when(level, P.t[j]!, P.t_unit, F.now_yr)}</div>
            <NowLine P={P} j={j} sel={sel} />
          </div>
        )}
        {dim === 5 && P?.hubble && (
          <p className="mo-flow">
            Spread across this system, the expansion of space would open it at <b>{sci(P.hubble.flow_kms, 3)} km/s</b>. Its own orbital speed is <b>{sci(P.hubble.orbit_kms, 3)} km/s</b>, so expansion is
            <b> {sci(P.hubble.ratio, 2)}</b> of it. {P.hubble.ratio < 0.1 ? 'Gravity holds; the orbit keeps its size while the grid grows.' : 'This is close enough that the pair only came together against the expansion; once bound, it no longer grows.'}
          </p>
        )}
        {P && (
          <p className="mo-prov">
            {P.model}. <span className="mo-kind">{P.kind === 'numerical' ? 'Integrated numerically' : P.kind === 'leading' ? 'Leading order' : P.kind}.</span>
            {F.energy_error != null && <> Energy is kept to {sci(F.energy_error, 2)}.</>} {P.frame}. {DRAWN[level]}
          </p>
        )}
      </aside>

      {P && <Facts P={P} sel={sel} j={j} onPick={(id) => setPick((p) => ({ ...p, [level]: id }))} shown={shown} tint={tint} />}

      {bare && (
        <button type="button" className="mo-b mo-show" onClick={() => setBare(false)} aria-keyshortcuts="h">
          Show panels
        </button>
      )}
      <footer className="mo-dock">
        <div className="mo-time">
          <button type="button" className="mo-b mo-play" onClick={() => setPlaying((p) => !p)} aria-label={playing ? 'Pause' : 'Play'}>
            {playing ? <PauseIcon /> : <PlayIcon />}
          </button>
          <input
            type="range"
            className="mo-scrub"
            min={0}
            max={1000}
            value={Math.round(u * 1000)}
            aria-label="Time"
            aria-valuetext={P ? when(level, P.t[j]!, P.t_unit, F.now_yr) : ''}
            onChange={(e) => {
              cursor.current = Number(e.target.value) / 1000
              setU(cursor.current)
            }}
            style={{ '--u': `${u * 100}%` } as React.CSSProperties}
          />
        </div>
        <div className="mo-row">
          <div className="mo-seg" role="group" aria-label="Time span">
            {WINDOWS[level].map((wi) => (
              <button type="button" key={wi.id} className="mo-b" aria-pressed={win.id === wi.id} onClick={() => setWinId((p) => ({ ...p, [level]: wi.id }))}>
                {wi.label}
              </button>
            ))}
          </div>
          {level === 'planets' && (
            <div className="mo-seg" role="group" aria-label="Frame">
              <button type="button" className="mo-b" aria-pressed={galactic} onClick={() => setGalactic(true)}>
                Sun moving through the galaxy
              </button>
              <button type="button" className="mo-b" aria-pressed={!galactic} onClick={() => setGalactic(false)}>
                Hold the Sun still
              </button>
            </div>
          )}
          {level === 'sun' && (
            <div className="mo-seg" role="group" aria-label="Frame">
              <button type="button" className="mo-b" aria-pressed={carried} onClick={() => setCarried(true)}>
                Galaxy falling towards Andromeda
              </button>
              <button type="button" className="mo-b" aria-pressed={!carried} onClick={() => setCarried(false)}>
                Hold the galactic centre still
              </button>
            </div>
          )}
          {level === 'sun' && dim >= 3 && (
            <div className="mo-seg" role="group" aria-label="Height">
              <button type="button" className="mo-b" aria-pressed={lift} onClick={() => setLift((v) => !v)}>
                Height drawn 20 times larger
              </button>
            </div>
          )}
          <div className="mo-seg" role="group" aria-label="Playback speed">
            {SPEEDS.map((s) => (
              <button type="button" key={s.label} className="mo-b" aria-pressed={speed === s.v} onClick={() => setSpeed(s.v)}>
                {s.label}
              </button>
            ))}
          </div>
        </div>
      </footer>
    </div>
  )
}

function PlayIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d="M4 2.5v11l9-5.5z" fill="currentColor" />
    </svg>
  )
}
function PauseIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <rect x="3.5" y="2.5" width="3" height="11" rx="1" fill="currentColor" />
      <rect x="9.5" y="2.5" width="3" height="11" rx="1" fill="currentColor" />
    </svg>
  )
}

/** The picked body's numbers at the sample nearest the cursor. */
function NowLine({ P, j, sel }: { P: MotionPath; j: number; sel: MotionTrack | undefined }) {
  if (!sel) return null
  const S = P.series
  if (P.level === 'universe') {
    const a = S.a?.[j]
    const q = S.q?.[j]
    return (
      <div className="mo-nums">
        <div>
          Space is <b>{num(a, 3)}</b> times its size today; it grows at <b>{num(S.hubble_kms_mpc?.[j], 3)} km/s per megaparsec</b>, and the expansion is {q == null ? '' : q < 0 ? 'speeding up' : 'slowing down'}.
        </div>
        <div>
          The galaxy we see at {sel.name} is <b>{num(sel.x[j], 3)} billion light years</b> away, receding at <b>{num(sel.series.speed_c?.[j], 3)}</b> times the speed of light.
        </div>
      </div>
    )
  }
  if (P.level === 'sun') {
    return (
      <div className="mo-nums">
        <div>
          <b>{num(S.r_cyl?.[j], 4)} kpc</b> from the galactic centre, <b>{num(sel.z[j]! * 1000, 3)} pc</b> {sel.z[j]! >= 0 ? 'north' : 'south'} of the midplane.
        </div>
      </div>
    )
  }
  if (P.level === 'local_group') {
    return (
      <div className="mo-nums">
        <div>
          The two galaxies are <b>{num(sel.r[j], 3)} kpc</b> apart.
        </div>
      </div>
    )
  }
  return (
    <div className="mo-nums">
      <div>
        {sel.name} is <b>{num(sel.r[j], 4)} AU</b> from the Sun.
      </div>
    </div>
  )
}

const LABELS: Record<string, [string, (v: number) => string]> = {
  period_yr: ['Year', (v) => `${sci(v, 4)} years`],
  a_au: ['Average distance', (v) => `${sci(v, 4)} AU`],
  e: ['Eccentricity', (v) => sci(v, 3)],
  i_deg: ['Tilt to the ecliptic', (v) => `${sci(v, 3)}°`],
  perihelion_au: ['Closest to the Sun', (v) => `${sci(v, 4)} AU`],
  aphelion_au: ['Farthest from the Sun', (v) => `${sci(v, 4)} AU`],
  v_perihelion_kms: ['Fastest', (v) => `${sci(v, 3)} km/s`],
  v_aphelion_kms: ['Slowest', (v) => `${sci(v, 3)} km/s`],
  ecliptic_tilt_deg: ['Planets’ plane against the galaxy’s', (v) => `${sci(v, 3)}°`],
  sun_speed_kms: ['The Sun’s speed round the galaxy', (v) => `${sci(v, 4)} km/s`],
  sun_au_per_yr: ['Distance the Sun covers each year', (v) => `${sci(v, 3)} AU`],
  period_azimuthal_myr: ['One lap, the galactic year', (v) => `${sci(v, 4)} million years`],
  period_radial_myr: ['In and out once', (v) => `${sci(v, 4)} million years`],
  period_vertical_myr: ['Up and down through the disk', (v) => `${sci(v, 3)} million years`],
  r_min_kpc: ['Closest to the centre', (v) => `${sci(v, 4)} kpc`],
  r_max_kpc: ['Farthest from the centre', (v) => `${sci(v, 4)} kpc`],
  z_max_pc: ['Farthest from the midplane', (v) => `${sci(v, 3)} pc`],
  v_circ_kms: ['Circular speed here', (v) => `${sci(v, 3)} km/s`],
  towards_andromeda_kms: ['Falling towards Andromeda at', (v) => `${sci(v, 3)} km/s`],
  orbits_since_birth: ['Laps since the Sun formed', (v) => sci(v, 3)],
  separation_now_kpc: ['Apart today', (v) => `${sci(v, 3)} kpc`],
  radial_kms: ['Closing speed', (v) => `${sci(Math.abs(v), 4)} km/s`],
  tangential_kms: ['Sideways speed', (v) => `${sci(v, 3)} km/s`],
  total_mass_solar: ['Mass of the pair', (v) => `${sci(v, 2)} suns`],
  first_pericentre_gyr: ['First close pass', (v) => `in ${sci(v, 3)} billion years`],
  pericentre_kpc: ['Closest approach', (v) => `${sci(v, 3)} kpc`],
  apocentre_kpc: ['Farthest apart after', (v) => `${sci(v, 4)} kpc`],
  period_gyr: ['One full orbit', (v) => `${sci(v, 3)} billion years`],
  age_now_gyr: ['Age today', (v) => `${sci(v, 4)} billion years`],
  hubble_time_gyr: ['Hubble time', (v) => `${sci(v, 4)} billion years`],
  h0: ['Expansion rate today', (v) => `${sci(v, 4)} km/s per megaparsec`],
  t_accelerate_gyr: ['Expansion began to speed up', (v) => `${sci(v, 3)} billion years after the Big Bang`],
  a_accelerate: ['Size of space then, against today', (v) => sci(v, 3)],
}

const LEVEL_FACTS: Record<MotionLevel, string[]> = {
  planets: ['ecliptic_tilt_deg', 'sun_speed_kms', 'sun_au_per_yr'],
  sun: ['period_azimuthal_myr', 'period_radial_myr', 'period_vertical_myr', 'r_min_kpc', 'r_max_kpc', 'z_max_pc', 'v_circ_kms', 'orbits_since_birth'],
  local_group: ['separation_now_kpc', 'radial_kms', 'tangential_kms', 'total_mass_solar', 'first_pericentre_gyr', 'pericentre_kpc', 'apocentre_kpc', 'period_gyr'],
  universe: ['age_now_gyr', 'h0', 'hubble_time_gyr', 't_accelerate_gyr', 'a_accelerate'],
}
const TRACK_FACTS = ['towards_andromeda_kms', 'period_yr', 'a_au', 'e', 'i_deg', 'perihelion_au', 'aphelion_au', 'v_perihelion_kms', 'v_aphelion_kms']

function Facts({
  P,
  sel,
  shown,
  onPick,
  tint,
}: {
  P: MotionPath
  sel: MotionTrack | undefined
  j: number
  shown: MotionTrack[]
  onPick: (id: string) => void
  tint: (t: MotionTrack, i: number) => string
}) {
  const rows = LEVEL_FACTS[P.level].filter((k) => P.facts[k] != null)
  const pickable = shown.filter((t) => !(P.level === 'planets' && t.id === 'sun'))
  const F = P.facts
  return (
    <section className="mo-facts" aria-label="Numbers">
      {pickable.length > 1 && (
        <div className="mo-picks" role="group" aria-label="Look at">
          {pickable.map((t, i) => (
            <button
              type="button"
              key={t.name}
              className="mo-pick"
              aria-pressed={sel?.name === t.name}
              onClick={() => onPick(P.level === 'universe' ? t.name : t.id)}
              style={{ '--c': tint(t, shown.indexOf(t) >= 0 ? shown.indexOf(t) : i) } as React.CSSProperties}
            >
              {t.name}
            </button>
          ))}
        </div>
      )}
      {(P.level === 'planets' || sel?.id === 'centre') && sel && (
        <dl className="mo-dl">
          {TRACK_FACTS.filter((k) => sel.facts[k] != null).map((k) => (
            <div key={k}>
              <dt>{LABELS[k]![0]}</dt>
              <dd>{LABELS[k]![1](sel.facts[k]!)}</dd>
            </div>
          ))}
        </dl>
      )}
      {P.level === 'universe' && sel && (
        <dl className="mo-dl">
          <div>
            <dt>Light we see left it</dt>
            <dd>{sci(sel.facts.emitted_gyr ?? NaN, 3)} billion years after the Big Bang</dd>
          </div>
          <div>
            <dt>Distance then</dt>
            <dd>{sci(sel.facts.proper_then_gly ?? NaN, 3)} billion light years</dd>
          </div>
          <div>
            <dt>Distance today</dt>
            <dd>{sci(sel.facts.comoving_gly ?? NaN, 3)} billion light years</dd>
          </div>
          <div>
            <dt>Receding today</dt>
            <dd>{sci(sel.facts.speed_now_c ?? NaN, 3)} times light</dd>
          </div>
        </dl>
      )}
      <dl className="mo-dl">
        {rows.map((k) => (
          <div key={k}>
            <dt>{LABELS[k]?.[0] ?? k}</dt>
            <dd>{LABELS[k] ? LABELS[k]![1](P.facts[k]!) : sci(P.facts[k]!, 3)}</dd>
          </div>
        ))}
      </dl>
      {P.level === 'local_group' && F.sun_cmb_kms != null && (
        <p className="mo-cmb">
          Against the cosmic microwave background the Sun moves at <b>{sci(F.sun_cmb_kms, 4)} km/s</b> towards galactic longitude {sci(F.sun_cmb_l_deg!, 3)}° and latitude {sci(F.sun_cmb_b_deg!, 3)}°; the
          Local Group as a whole at <b>{sci(F.lg_cmb_kms!, 3)} km/s</b> towards {sci(F.lg_cmb_l_deg!, 3)}°, {sci(F.lg_cmb_b_deg!, 2)}°.
        </p>
      )}
    </section>
  )
}

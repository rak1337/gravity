// How we move: one unbroken zoom from a point on the turning Earth out to the expanding universe.
// The engine's `motion.zoom` gives seven stages of tracks, with who holds each stretch of time;
// this view flies a camera through them and shows each in one of four ways.

import { memo, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import type { ZoomStage, ZoomStageId } from '@gravity/engine'
import { fit, hashParam, reducedMotion, useEngine, useFrame, useSize } from '../lib/hooks.ts'
import { sci } from '../lib/format.ts'
import { placeLabels, prepare, smooth, type Prepared } from './draw.ts'
import { basisOf, blendBasis, film, frameOf, setPairFrame, type FilmLayer, type Pick, type V3 } from './film.ts'
import { MotionScene } from '../galaxy/motionGL.ts'
import type { Shape } from '../galaxy/render.ts'
import type { GalaxyInfo } from '@gravity/engine'
import { DIMS, ROWS, SHOTS, long, when, word, type Dim, type Facts } from './shots.ts'
import './move.css'

const ARGS = {}
const MW = { id: 'milky_way' }
const M31 = { id: 'm31' }
const LY = 9.4607e15
const B_ID = [1, 0, 0, 0, 1, 0, 0, 0, 1]
const dirLocal = (g: GalaxyInfo, v: readonly number[]): V3 => {
  const d = (a: readonly number[]) => v[0]! * a[0]! + v[1]! * a[1]! + v[2]! * a[2]!
  return [d(g.e1), d(g.e2), d(g.normal)]
}
function seedOf(id: string) {
  if (id === 'milky_way') return 0
  let h = 2166136261
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  return ((h >>> 0) % 999983) + 1
}
const shapeOf = (g: GalaxyInfo): Shape => ({
  scale_length_ly: g.scale_length_ly,
  scale_height_ly: g.scale_height_ly,
  radius_ly: g.radius_ly,
  bulge_ly: g.bulge_ly,
  bulge_boost: g.bulge_boost,
  arms: g.arms,
  pitch_deg: g.pitch_deg,
  arm_contrast: g.arm_contrast,
  r0_ly: g.r0_ly,
  shape: g.shape,
  seed: seedOf(g.id),
})
/** How far the camera pulls back to cross a gap: van Wijk and Nuij's ρ. Higher climbs more. */
const RHO = 1.3
interface Flight {
  /** The path's length: zoom and pan in one measure, so equal lengths feel like equal effort. */
  S: number
  /** A fraction of the way along: the view radius and the share of the pan done. */
  at: (s: number) => { w: number; pan: number }
}
/** The smoothest move from view radius w0 to w1 across a gap d (van Wijk & Nuij 2003): climb out
 * while crossing, then settle in, at a speed that looks the same at every scale. */
function flight(w0: number, w1: number, d: number): Flight {
  const r2 = RHO * RHO
  const lw = Math.log(w1 / w0)
  if (d < 1e-6 * Math.min(w0, w1)) return { S: Math.abs(lw) / RHO, at: (s) => ({ w: w0 * Math.exp(lw * s), pan: s }) }
  const b0 = (w1 * w1 - w0 * w0 + r2 * r2 * d * d) / (2 * w0 * r2 * d)
  const b1 = (w1 * w1 - w0 * w0 - r2 * r2 * d * d) / (2 * w1 * r2 * d)
  const r0 = -Math.asinh(b0)
  const r1 = -Math.asinh(b1)
  const S = (r1 - r0) / RHO
  const ch = Math.cosh(r0)
  const sh = Math.sinh(r0)
  return {
    S,
    at: (s) => {
      const x = RHO * S * s + r0
      return { w: (w0 * ch) / Math.cosh(x), pan: Math.min(1, Math.max(0, (w0 / r2) * (ch * Math.tanh(x) - sh) / d)) }
    },
  }
}
/** Where the depth view looks from: for a shot framed on a planet, from the sunward side three quarters
 * round, so its face is lit; otherwise back down the centre's wake. Basis coordinates. */
function lookOf(P: Prepared, shot: { aim?: string }, t: number): V3 {
  const k = aimOf(P, shot)
  // the Earth and Moon are lit the same way as the planets: from a Sun off to one side
  const si = P.s.id === 'earth' ? P.tracks.findIndex((x) => x.id === 'sun') : -1
  if (k < 0 && si < 0) return P.look
  const p = atStage(P, k >= 0 ? k : P.centre, t)
  const c = atStage(P, k >= 0 ? P.centre : si, t)
  const sun = [c[0] - p[0], c[1] - p[1], c[2] - p[2]]
  // the planet's pole from its first prograde moon's orbit, else the basis pole
  const m0 = shot.aim ? P.s.moons?.find((m) => m.parent === shot.aim && m.period_d > 0) : undefined
  const B2 = P.basis[2]
  const pole = m0
    ? [m0.e1[1]! * m0.e2[2]! - m0.e1[2]! * m0.e2[1]!, m0.e1[2]! * m0.e2[0]! - m0.e1[0]! * m0.e2[2]!, m0.e1[0]! * m0.e2[1]! - m0.e1[1]! * m0.e2[0]!]
    : [B2[0]!, B2[1]!, B2[2]!]
  // keep the pole on the side the camera's up already points to
  if (pole[0]! * B2[0]! + pole[1]! * B2[1]! + pole[2]! * B2[2]! < 0) for (let i = 0; i < 3; i++) pole[i] = -pole[i]!
  const sd = sun[0]! * pole[0]! + sun[1]! * pole[1]! + sun[2]! * pole[2]!
  const h = sun.map((x, i) => x - sd * pole[i]!)
  const hl = Math.hypot(h[0]!, h[1]!, h[2]!) || 1
  const sx = h.map((x) => x / hl)
  const sy = [pole[1]! * sx[2]! - pole[2]! * sx[1]!, pole[2]! * sx[0]! - pole[0]! * sx[2]!, pole[0]! * sx[1]! - pole[1]! * sx[0]!]
  // the eye 74° round from the Sun and 24° above the planet's equator: a gibbous face, its terminator
  // giving the disc its roundness, and its moons' orbits still open out
  const e = [0, 1, 2].map((i) => Math.cos(0.42) * (Math.cos(1.29) * sx[i]! + Math.sin(1.29) * sy[i]!) + Math.sin(0.42) * pole[i]!)
  const q = P.basis.map((b) => b[0]! * e[0]! + b[1]! * e[1]! + b[2]! * e[2]!)
  return [-q[0]!, -q[1]!, -q[2]!]
}
/** The track a shot is framed on, or -1 for the stage's centre. */
const aimOf = (P: Prepared, shot: { aim?: string }) => (shot.aim ? P.tracks.findIndex((t) => t.id === shot.aim) : -1)
const ease = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2)
/** A soft start and stop: the flight's own path already carries the drama. */
const glide = (u: number) => 0.5 - 0.5 * Math.cos(Math.PI * u)
/** Where a shot's camera is aimed in its stage: its planet, or the centre. Stage coordinates. */
const aimAt = (P: Prepared, shot: { aim?: string }, t: number) => {
  const k = aimOf(P, shot)
  return atStage(P, k >= 0 ? k : P.centre, t)
}
/** The flight between each shot and the next, for the stage times now. */
function flights(prepared: Record<string, Prepared>, tau: Record<string, number>): Flight[] {
  const out: Flight[] = []
  for (let k = 0; k + 1 < SHOTS.length; k++) {
    const A = SHOTS[k]!
    const B = SHOTS[k + 1]!
    const PA = prepared[A.stage]!
    const PB = prepared[B.stage]!
    const tb = tau[PB.s.id] ?? PB.s.now
    // within a stage, from one aim to the other; across, from the stand-in for A to B's aim
    const a = A.stage === B.stage ? aimAt(PA, A, tau[PA.s.id] ?? PA.s.now) : atStage(PB, PB.focus, tb)
    const b = aimAt(PB, B, tb)
    const d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * PB.um
    const f = flight(A.view * PA.um, B.view * PB.um, d)
    out.push(f.S < 0.3 ? { S: 0.3, at: f.at } : f)
  }
  return out
}
/** A place along the whole film, measured in flight length, from a shot index and back. */
const lenOf = (segs: Flight[], p: number) => {
  const k = Math.min(segs.length - 1, Math.floor(p))
  let L = 0
  for (let j = 0; j < k; j++) L += segs[j]!.S
  return L + (p - k) * segs[k]!.S
}
const shotAt = (segs: Flight[], L: number) => {
  let k = 0
  while (k < segs.length - 1 && L > segs[k]!.S) L -= segs[k++]!.S
  return k + Math.min(1, Math.max(0, L / segs[k]!.S))
}
const lerpLog = (a: number, b: number, u: number) => Math.exp(Math.log(a) + (Math.log(b) - Math.log(a)) * u)

interface Clock {
  p: number
  /** A glide along the film, in flight length, ending on shot `p`. */
  anim: { from: number; to: number; start: number; dur: number; p: number } | null
  /** Where the wheel is steering, in flight length, and the flights it is measured on. */
  wheel: number | null
  segs: Flight[]
  held: number
  playing: boolean
  tau: Record<string, number>
  dim: Dim
  dimFrom: Dim
  dimMix: number
  yaw: number
  pitch: number
  wheelAt: number
  time: number
  /** How fast the bodies go round, as a share of the shot's own pace. */
  speed: number
}

/** A body the camera has flown to and keeps centred, and how far along that flight it is. */
interface Follow {
  stage: ZoomStageId
  id: string
  k: number
  /** The view radius it is framed at, metres, and the pace, wake and window there. */
  view: number
  rate: number
  trail: number
  window: number
  /** 0 at the shot, 1 on the body. */
  u: number
  on: boolean
  dur: number
}

/** Words and units for the engine's fact keys; any other key is read from its own name. */
const FACT_WORDS: Record<string, [string, string]> = {
  speed_kms: ['Speed', 'km/s'],
  sun_au: ['From the Sun', 'AU'],
  a_au: ['Average distance from the Sun', 'AU'],
  e: ['Eccentricity', ''],
  i_deg: ['Orbit tilted to the ecliptic by', '°'],
  period_yr: ['Once round the Sun every', 'years'],
  perihelion_au: ['Nearest the Sun', 'AU'],
  aphelion_au: ['Farthest from the Sun', 'AU'],
  v_perihelion_kms: ['Fastest, at perihelion', 'km/s'],
  v_aphelion_kms: ['Slowest, at aphelion', 'km/s'],
  v_mean_kms: ['Mean orbital speed', 'km/s'],
  a_km: ['Orbit radius', 'km'],
  radius_km: ['Radius', 'km'],
  period_d: ['Once round every', 'days'],
  distance_now_pc: ['Distance now', 'pc'],
  distance_now_mpc: ['Distance now', 'Mpc'],
  distance_end_mpc: ['Distance at the end', 'Mpc'],
  radial_kms: ['Coming toward us (−) or going (+) at', 'km/s'],
  closest_pc: ['Nearest pass', 'pc'],
  closest_kyr: ['Nearest pass, in', 'thousand years'],
  l_deg: ['Galactic longitude', '°'],
  b_deg: ['Galactic latitude', '°'],
  recession_kms: ['Moving away at', 'km/s'],
  comoving_gly: ['Distance today, comoving', 'billion light years'],
  stars: ['Stars', ''],
  end_gyr: ['Until', 'billion years'],
}
const UNIT_SUFFIX: Record<string, string> = { kms: 'km/s', au: 'AU', deg: '°', yr: 'years', d: 'days', h: 'hours', ly: 'light years', kly: 'thousand light years', mpc: 'Mpc', kpc: 'kpc', myr: 'million years', gyr: 'billion years', pc: 'pc', km: 'km' }
function factLine(key: string, v: number): { k: string; v: string } {
  const known = FACT_WORDS[key]
  if (known) return { k: known[0], v: `${sci(v, 3)}${known[1] === '°' ? '°' : known[1] ? ` ${known[1]}` : ''}` }
  const parts = key.split('_')
  const unit = parts.length > 1 ? UNIT_SUFFIX[parts[parts.length - 1]!] : undefined
  const words = (unit ? parts.slice(0, -1) : parts).join(' ')
  return { k: words.charAt(0).toUpperCase() + words.slice(1), v: `${sci(v, 3)}${unit === '°' ? '°' : unit ? ` ${unit}` : ''}` }
}

/** Paces for the orbits, slowest first. */
const SPEEDS = [
  { k: 1 / 64, label: '1/64' },
  { k: 1 / 16, label: '1/16' },
  { k: 0.25, label: '¼' },
  { k: 0.5, label: '½' },
  { k: 1, label: '1×' },
  { k: 2, label: '2×' },
]
const savedSpeed = () => {
  try {
    const v = Number(localStorage.getItem('move.speed'))
    return SPEEDS.some((s) => s.k === v) ? v : 1
  } catch {
    return 1
  }
}

/** Default camera angles for the depth views: ahead of the motion, looking back down the wake. */
const YAW: Record<number, number> = { 3: 0.2, 4: 0.5 }
const PITCH: Record<number, number> = { 3: 0.16, 4: 0.3 }

export default function Move({ onLeave }: { onLeave: () => void }) {
  const zoom = useEngine('motion.zoom', ARGS)
  const mw = useEngine('universe.galaxy', MW)
  const m31 = useEngine('universe.galaxy', M31)
  const stages = zoom.data?.stages ?? null
  const prepared = useMemo(() => {
    if (!stages) return null
    const m: Record<string, Prepared> = {}
    for (const s of stages) m[s.id] = prepare(s)
    return m
  }, [stages])

  const [boxRef, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const still = useMemo(reducedMotion, [])
  const start = useMemo(() => {
    const i = SHOTS.findIndex((s) => s.key === hashParam('shot'))
    const d = Number(hashParam('dim'))
    return { p: Math.max(0, i), dim: (d >= 1 && d <= 4 ? d : 3) as Dim }
  }, [])
  const clock = useRef<Clock>({
    p: start.p,
    anim: null,
    held: 0,
    playing: !still,
    tau: {},
    dim: start.dim,
    dimFrom: start.dim,
    dimMix: 1,
    yaw: YAW[start.dim] ?? 0,
    pitch: PITCH[start.dim] ?? 0,
    wheelAt: 0,
    wheel: null,
    segs: [],
    time: 0,
    speed: savedSpeed(),
  })
  // What the words show, refreshed a few times a second rather than every frame.
  const [ui, setUi] = useState({ shot: start.p, tau: 0, playing: !still, dim: start.dim, speed: clock.current.speed })
  const [how, setHow] = useState(false)
  /** The body the viewer clicked, and what the film last said could be clicked. */
  const [picked, setPicked] = useState<Pick | null>(null)
  const pickedRef = useRef<Pick | null>(null)
  pickedRef.current = picked
  const picks = useRef<Pick[]>([])
  const follow = useRef<Follow | null>(null)
  /** A body to fly to once the camera is back from the last, and a shot to go to after that. */
  const nextFollow = useRef<Follow | null>(null)
  const afterFollow = useRef<number | null>(null)
  const [following, setFollowing] = useState<string | null>(null)
  const cursor = useRef<HTMLDivElement>(null)
  const lastUi = useRef(0)

  useEffect(() => {
    if (!stages) return
    // start each stage one wake in, so there is a past to trail behind even where its span begins today
    for (const s of stages) {
      const t0 = s.t[0]!
      const t1 = s.t[s.t.length - 1]!
      // a span that begins today has no past at all, so it starts further in, wake already long
      const share = s.now <= t0 + 1e-9 ? 0.4 : 0.12
      const wake = Math.min(share * (t1 - t0), Math.max(0, ...SHOTS.filter((h) => h.stage === s.id).map((h) => h.trail)))
      clock.current.tau[s.id] ??= Math.min(t1, Math.max(s.now, t0 + wake))
    }
  }, [stages])

  const goTo = (to: number) => {
    const c = clock.current
    const t = Math.max(0, Math.min(SHOTS.length - 1, to))
    // come back from a followed body first, then go on
    if (follow.current) {
      letGo()
      afterFollow.current = t
      return
    }
    c.held = 0
    if (still) {
      c.p = t
      c.anim = null
      return
    }
    glideTo(t)
  }
  /** Fly to shot t, taking longer for a longer flight but never dawdling. */
  const glideTo = (t: number, quick = false) => {
    const c = clock.current
    c.wheel = null
    if (!c.segs.length) {
      c.p = t
      return
    }
    const from = lenOf(c.segs, c.p)
    const to = lenOf(c.segs, t)
    const L = Math.abs(to - from)
    const dur = quick ? Math.min(1.6, 0.5 + 0.18 * L) : Math.min(7, Math.max(2.6, 1.5 + 0.36 * L))
    c.anim = { from, to, start: c.time, dur, p: t }
  }
  const setDim = (d: Dim) => {
    const c = clock.current
    if (d === c.dim) return
    c.dimFrom = c.dim
    c.dim = d
    c.dimMix = still ? 1 : 0
    if (d >= 3) {
      c.pitch = PITCH[d]!
      c.yaw = YAW[d]!
    }
    setUi((u) => ({ ...u, dim: d }))
  }
  const setSpeed = (k: number) => {
    clock.current.speed = k
    try {
      localStorage.setItem('move.speed', String(k))
    } catch {
      /* a private window keeps it for this visit only */
    }
    setUi((u) => ({ ...u, speed: k }))
  }
  const stepSpeed = (d: number) => {
    const i = SPEEDS.findIndex((s) => s.k === clock.current.speed)
    setSpeed(SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, (i < 0 ? SPEEDS.findIndex((s) => s.k === 1) : i) + d))]!.k)
  }
  /** The flight to a picked body: its planet for a moon, framed as a close-up would frame it. */
  const followOf = (pk: Pick): Follow | null => {
    const P = prepared?.[pk.stage]
    if (!P) return null
    const id = pk.moon ? (P.s.moons?.find((m) => m.id === pk.id)?.parent ?? '') : pk.id
    const k = P.tracks.findIndex((t) => t.id === id)
    if (k < 0) return null
    const base = SHOTS[Math.round(clock.current.p)]!
    const own = SHOTS.find((s) => s.stage === pk.stage && s.aim === id)
    const close = SHOTS.find((s) => s.stage === pk.stage && s.aim)
    const like = own ?? (pk.stage === 'planets' && id !== 'sun' ? close : undefined)
    let view: number
    if (like) view = like.view
    else {
      // close enough that its nearest neighbour sits at the edge of the frame
      const t = clock.current.tau[P.s.id] ?? P.s.now
      const p = atStage(P, k, t)
      let nn = Infinity
      for (let j = 0; j < P.tracks.length; j++) {
        if (j === k) continue
        const q = atStage(P, j, t)
        nn = Math.min(nn, Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]))
      }
      view = Math.min(base.view * 0.6, Math.max(base.view * 0.02, nn * 0.9))
    }
    const pace = like ?? base
    return { stage: pk.stage, id, k, view: view * P.um, rate: pace.rate, trail: pace.trail, window: pace.window, u: 0, on: true, dur: 0 }
  }
  const followPick = (pk: Pick) => {
    const f = followOf(pk)
    if (!f) return
    const c = clock.current
    // from where the film is resting: a flight in progress lands first
    if (c.anim) {
      c.p = c.anim.p
      c.anim = null
    }
    c.wheel = null
    afterFollow.current = null
    if (follow.current) {
      letGo()
      nextFollow.current = f
    } else follow.current = f
    setFollowing(f.id)
  }
  function letGo() {
    if (follow.current) follow.current.on = false
    nextFollow.current = null
    setFollowing(null)
  }
  const choose = (pk: Pick | null) => {
    setPicked(pk)
    if (!pk) letGo()
  }
  const toggle = () => {
    const c = clock.current
    c.playing = !c.playing
    c.held = 0
    setUi((u) => ({ ...u, playing: c.playing }))
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const c = clock.current
      if (e.code === 'Escape') {
        if (pickedRef.current) choose(null)
        else onLeave()
      }
      else if (e.code === 'Space') {
        e.preventDefault()
        toggle()
      } else if (e.key >= '1' && e.key <= '4') setDim(Number(e.key) as Dim)
      else if ((e.key === 'f' || e.key === 'F') && pickedRef.current) {
        if (follow.current?.on) letGo()
        else followPick(pickedRef.current)
      } else if (e.key === '[' || e.key === ',') stepSpeed(-1)
      else if (e.key === ']' || e.key === '.') stepSpeed(1)
      else if (e.code === 'ArrowRight' || e.code === 'ArrowUp' || e.key === '+' || e.key === '=') {
        e.preventDefault()
        goTo(Math.floor(c.anim?.p ?? c.p) + 1)
      } else if (e.code === 'ArrowLeft' || e.code === 'ArrowDown' || e.key === '-') {
        e.preventDefault()
        goTo(Math.ceil(c.anim?.p ?? c.p) - 1)
      }
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  })

  // the wheel and a pinch both move along the zoom
  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const c = clock.current
      if (!c.segs.length) return
      // the wheel first brings the camera back from a followed body
      if (follow.current) {
        if (follow.current.on) letGo()
        return
      }
      c.anim = null
      // a line's worth of wheel is a small, steady step along the flight; the camera eases after it
      const px = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 600 : e.deltaY
      const total = lenOf(c.segs, SHOTS.length - 1)
      c.wheel = Math.max(0, Math.min(total, (c.wheel ?? lenOf(c.segs, c.p)) + Math.max(-240, Math.min(240, px)) * 0.009))
      c.wheelAt = c.time
      c.held = 0
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [boxRef])

  const drag = useRef<{ x: number; y: number; x0: number; y0: number; id: number } | null>(null)
  /** The pick under a point of the view, CSS px from its corner: the nearest disc or dot within reach. */
  const pickAt = (x: number, y: number) => {
    let best: Pick | null = null
    let bd = Infinity
    for (const p of picks.current) {
      const d = Math.hypot(p.x - x, p.y - y) - Math.max(p.r, 2)
      if (d < 14 && d < bd) {
        bd = d
        best = p
      }
    }
    return best
  }
  const local = (e: RPointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top] as const
  }
  const down = (e: RPointerEvent) => {
    drag.current = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, id: e.pointerId }
    ;(e.target as HTMLElement).setPointerCapture?.(e.pointerId)
  }
  const move = (e: RPointerEvent) => {
    const d = drag.current
    if (!d) {
      // a hand over anything that can be picked
      const [x, y] = local(e)
      ;(e.currentTarget as HTMLElement).style.cursor = pickAt(x, y) ? 'pointer' : ''
      return
    }
    if (d.id !== e.pointerId) return
    const c = clock.current
    if (c.dim >= 3) {
      c.yaw += (e.clientX - d.x) * 0.006
      c.pitch = Math.max(-1.3, Math.min(1.45, c.pitch + (e.clientY - d.y) * 0.005))
    }
    d.x = e.clientX
    d.y = e.clientY
  }
  const up = (e: RPointerEvent) => {
    const d = drag.current
    drag.current = null
    // a click, not a drag: pick what is under it, or let go of the pick on empty sky
    if (d && d.id === e.pointerId && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 5) {
      const [x, y] = local(e)
      choose(pickAt(x, y))
    }
  }
  const cancel = () => (drag.current = null)

  // the WebGL scene, made once the engine has given the Milky Way's shape
  const glCanvas = useRef<HTMLCanvasElement>(null)
  const scene = useRef<MotionScene | null>(null)
  const [glErr, setGlErr] = useState<string | null>(null)
  const mwShape = useMemo(() => (mw.data ? shapeOf(mw.data) : null), [mw.data])
  useEffect(() => {
    if (!glCanvas.current || !mwShape) return
    let s: MotionScene
    try {
      s = new MotionScene(glCanvas.current, mwShape)
    } catch (e) {
      setGlErr((e as Error).message)
      return
    }
    scene.current = s
    return () => {
      s.dispose()
      if (scene.current === s) scene.current = null
    }
  }, [mwShape])
  const shapes = useMemo(() => {
    const h = mw.data
    const g = m31.data
    if (!h || !g) return null
    setPairFrame(dirLocal(h, [g.pos[0] - h.pos[0], g.pos[1] - h.pos[1], g.pos[2] - h.pos[2]]))
    return { milky_way: shapeOf(h), andromeda: shapeOf(g), m31Normal: dirLocal(h, g.normal), m31E1: dirLocal(h, g.e1) }
  }, [mw.data, m31.data])
  const sunGal = useMemo(() => {
    const P = prepared?.galaxy
    if (!P) return null
    const k = P.tracks.findIndex((t) => t.id === 'sun')
    const p = atStage(P, k, P.s.now)
    return [(p[0] * P.um) / LY, (p[1] * P.um) / LY, (p[2] * P.um) / LY] as V3
  }, [prepared])
  // The galactic axes as scene directions, from the engine's Sun: toward the centre, along the Sun's
  // motion (longitude 90°), and the north pole, which the orbit's turning points away from.
  const galAxes = useMemo(() => {
    const P = prepared?.galaxy
    if (!P) return null
    const k = P.tracks.findIndex((t) => t.id === 'sun')
    if (k < 0) return null
    const a = atStage(P, k, P.s.now)
    const b = atStage(P, k, P.s.now + (P.t1 - P.t0) * 1e-3)
    const v: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const L = [a[1] * v[2] - a[2] * v[1], a[2] * v[0] - a[0] * v[2], a[0] * v[1] - a[1] * v[0]]
    const n = (q: readonly number[]): V3 => {
      const l = Math.hypot(q[0]!, q[1]!, q[2]!) || 1
      return [q[0]! / l, q[1]! / l, q[2]! / l]
    }
    const gz = n(L.map((x) => -x))
    const toC = [-a[0], -a[1], -a[2]]
    const dz = toC[0]! * gz[0] + toC[1]! * gz[1] + toC[2]! * gz[2]
    const gx = n(toC.map((x, i) => x - dz * gz[i]!))
    const gy: V3 = [gz[1] * gx[2] - gz[2] * gx[1], gz[2] * gx[0] - gz[0] * gx[2], gz[0] * gx[1] - gz[1] * gx[0]]
    return { gx, gy, gz }
  }, [prepared])
  const env = useRef(0)
  const lastCam = useRef<number[]>([])
  const lastV = useRef(0)
  const keepOut = useRef<{ at: number; rects: [number, number, number, number][] }>({ at: -1, rects: [] })
  /** Nothing moves until the maps and shaders are on the GPU; then the film eases in from rest. */
  const boot = useRef({ ready: false, frames: 0, run: 0, dt: 1 / 60 })
  const loaded = !!(shapes && sunGal)

  useFrame((_, rawDt) => {
    const cv = canvas.current
    const sc = scene.current
    if (!cv || !prepared || size.w === 0) return
    const t0 = performance.now()
    const c = clock.current
    const bt = boot.current
    if (!bt.ready) {
      bt.frames++
      // draw a few dark frames first so every shader is compiled, and every map uploaded, before anything moves
      const warm = sc ? sc.warm() : false
      if ((warm && loaded && bt.frames > 8) || bt.frames > 600) bt.ready = true
    }
    // A hitch must slow the film for a moment, never make it jump: the step is capped and smoothed.
    bt.dt += (Math.min(rawDt, 1 / 30) - bt.dt) * 0.2
    bt.run = bt.ready ? Math.min(1, bt.run + bt.dt / 3.2) : 0
    const dt = bt.ready ? bt.dt * (still ? 1 : bt.run * bt.run * (3 - 2 * bt.run)) : 0
    c.time += dt
    // move along the zoom
    const segs = flights(prepared, c.tau)
    c.segs = segs
    if (c.anim) {
      const u = Math.min(1, (c.time - c.anim.start) / c.anim.dur)
      c.p = shotAt(segs, c.anim.from + (c.anim.to - c.anim.from) * glide(u))
      if (u >= 1) {
        c.p = c.anim.p
        c.anim = null
        c.held = 0
      }
    } else if (c.wheel !== null) {
      // follow the wheel with a little lag, so a flick reads as a glide, not a jump
      const L = lenOf(segs, c.p)
      c.p = shotAt(segs, L + (c.wheel - L) * (1 - Math.exp(-dt * 7)))
      // once the wheel rests, settle on the nearest shot, leaning the way it was going
      if (c.time - c.wheelAt > 0.6) {
        const dir = Math.sign(c.wheel - lenOf(segs, Math.round(c.p)))
        const fr = c.p - Math.floor(c.p)
        const t = fr < 1e-3 ? Math.round(c.p) : fr > 0.3 && dir > 0 ? Math.ceil(c.p) : fr < 0.7 && dir < 0 ? Math.floor(c.p) : Math.round(c.p)
        if (Math.abs(c.p - t) > 1e-3) glideTo(t, true)
        else c.wheel = null
      }
    } else if (c.playing && c.p < SHOTS.length - 1 && !follow.current) {
      c.held += dt
      if (c.held > SHOTS[Math.round(c.p)]!.hold) glideTo(Math.round(c.p) + 1)
    }
    c.dimMix = Math.min(1, c.dimMix + dt / 0.9)
    // the carried view drifts round slowly while it plays
    if (c.playing && !drag.current && !still && c.dim >= 3) c.yaw += dt * 0.045

    // the flight to a followed body, out from the shot the film rests on, and back
    let fo = follow.current
    let ff: { w: number; pan: number } | null = null
    let fRate = 1
    if (fo) {
      const P = prepared[fo.stage]
      const bs = SHOTS[Math.round(c.p)]!
      if (P && bs.stage === fo.stage && !c.anim && c.wheel === null) {
        const t = c.tau[P.s.id] ?? P.s.now
        const a = aimAt(P, bs, t)
        const b = atStage(P, fo.k, t)
        const f = flight(bs.view * P.um, fo.view, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * P.um)
        if (!fo.dur) fo.dur = still ? 1e-3 : Math.min(6, Math.max(2.6, 1.6 + 0.45 * f.S))
        const step = dt / (fo.on ? fo.dur : Math.min(2.4, fo.dur * 0.6))
        fo.u = Math.min(1, Math.max(0, fo.u + (fo.on ? step : -step)))
        ff = f.at(glide(fo.u))
        fRate = (fo.rate / bs.rate) ** ff.pan
      } else {
        fo.on = false
        fo.u = 0
      }
      if (!fo.on && fo.u <= 0) {
        follow.current = nextFollow.current
        nextFollow.current = null
        fo = follow.current
        c.held = 0
        if (!fo && afterFollow.current !== null) {
          const to = afterFollow.current
          afterFollow.current = null
          goTo(to)
        }
      }
    }

    const k = Math.min(SHOTS.length - 2, Math.floor(c.p))
    const u = c.p - k
    const A = SHOTS[k]!
    const B = SHOTS[k + 1]!
    const PA = prepared[A.stage]!
    const PB = prepared[B.stage]!
    // the flight: how wide the view is and how much of the way across, at this point of the move
    const fl = segs[k]!.at(u)
    const V = ff ? ff.w : fl.w
    const zu = fl.pan
    // a slight turn of the camera through the move, so the depth reads; it returns as the move lands
    const swoop = Math.sin(Math.PI * u)
    const same = A.stage === B.stage

    // advance each visible stage's own clock, wrapping round its span
    const tick = (P: Prepared, rate: number, trail: number) => {
      if (!c.playing) return
      let t = (c.tau[P.s.id] ?? P.s.now) + rate * c.speed * dt * (fo && P.s.id === fo.stage ? fRate : 1)
      if (t > P.t1) t = P.t0 + Math.min(trail, (P.t1 - P.t0) * 0.3)
      c.tau[P.s.id] = t
    }
    const layers: FilmLayer[] = []
    if (same) {
      const rate = lerpLog(A.rate, B.rate, zu)
      const trail = lerpLog(A.trail, B.trail, zu)
      tick(PA, rate, trail)
      const aim: { k: number; w: number; v: number }[] = []
      if (aimOf(PA, A) >= 0) aim.push({ k: aimOf(PA, A), w: 1 - zu, v: A.view * PA.um })
      if (aimOf(PA, B) >= 0) aim.push({ k: aimOf(PA, B), w: zu, v: B.view * PA.um })
      layers.push({ P: PA, t: c.tau[PA.s.id]!, alpha: 1, pan: 1, aim, off: [0, 0, 0], trail, window: lerpLog(A.window, B.window, zu), grow: 1, rate, view: lerpLog(A.view, B.view, zu) * PA.um })
    } else {
      // hand over between stages by scale: A fades as the view outgrows it, B as it grows into it,
      // with a long overlap so neither pops
      const lw = Math.log(V / (A.view * PA.um)) / Math.log((B.view * PB.um) / (A.view * PA.um))
      const q = Math.min(1, Math.max(0, Number.isFinite(lw) ? lw : u))
      const aIn = 1 - smooth(0.25, 0.85, q)
      const bIn = smooth(0.08, 0.7, q)
      if (aIn > 0.01) tick(PA, A.rate, A.trail)
      if (bIn > 0.01) tick(PB, B.rate, B.trail)
      const pan = zu
      const tb = c.tau[PB.s.id]!
      // where B's focus, the stand-in for A, sits relative to B's anchor, in the renderer's frame
      const f = atStage(PB, PB.focus, tb)
      const cc = atStage(PB, PB.centre, tb)
      const kB = aimOf(PB, B)
      const ap = kB >= 0 ? atStage(PB, kB, tb) : null
      const base = [f[0] + (cc[0] - f[0]) * pan, f[1] + (cc[1] - f[1]) * pan, f[2] + (cc[2] - f[2]) * pan]
      const anchorB = ap ? base.map((x, i) => x * (1 - pan) + ap[i]! * pan) : base
      const G = frameOf(PB.s.id)
      const d = [(f[0] - anchorB[0]!) * PB.um, (f[1] - anchorB[1]!) * PB.um, (f[2] - anchorB[2]!) * PB.um]
      const off: V3 = [G[0]! * d[0]! + G[1]! * d[1]! + G[2]! * d[2]!, G[3]! * d[0]! + G[4]! * d[1]! + G[5]! * d[2]!, G[6]! * d[0]! + G[7]! * d[1]! + G[8]! * d[2]!]
      layers.push({ P: PB, t: tb, alpha: bIn, pan, aim: kB >= 0 ? [{ k: kB, w: pan, v: B.view * PB.um }] : [], off: [0, 0, 0], trail: B.trail, window: B.window, grow: bIn, rate: B.rate, view: B.view * PB.um })
      layers.push({ P: PA, t: c.tau[PA.s.id]!, alpha: aIn, pan: 1, aim: aimOf(PA, A) >= 0 ? [{ k: aimOf(PA, A), w: 1, v: A.view * PA.um }] : [], off, trail: A.trail, window: A.window, grow: 1, rate: A.rate, view: A.view * PA.um })
    }

    // the followed body takes over the aim, and the wake and window shrink to its close-up's
    const fp = fo && ff ? ff.pan : 0
    const fL = fo && fp > 0 ? layers.find((L) => L.P.s.id === fo!.stage) : undefined
    if (fo && fL) {
      fL.aim = [...(fL.aim ?? []).map((a) => ({ ...a, w: a.w * (1 - fp) })), { k: fo.k, w: fp, v: fo.view }]
      fL.trail = lerpLog(fL.trail, fo.trail, fp)
      fL.window = lerpLog(fL.window, fo.window, fp)
      fL.rate *= fRate
      if (fL.view) fL.view = lerpLog(fL.view, fo.view, fp)
    }
    const la = lookOf(PA, A, c.tau[PA.s.id] ?? PA.s.now)
    const lb = lookOf(PB, B, c.tau[PB.s.id] ?? PB.s.now)
    const lk = [la[0] + (lb[0] - la[0]) * zu, la[1] + (lb[1] - la[1]) * zu, la[2] + (lb[2] - la[2]) * zu]
    // a followed planet is seen from its sunlit side, as its close-up would be
    if (fo && fL && fo.stage === 'planets') {
      const lf = lookOf(fL.P, { aim: fo.id }, fL.t)
      for (let i = 0; i < 3; i++) lk[i] = lk[i]! + (lf[i]! - lk[i]!) * fp
    }
    const ll = Math.hypot(lk[0]!, lk[1]!, lk[2]!) || 1
    const F = blendBasis(basisOf(PA), basisOf(PB), zu)
    const out = film({
      w: size.w,
      h: size.h,
      layers,
      V,
      F,
      dimFrom: c.dimMix < 1 ? c.dimFrom : c.dim,
      dim: c.dim,
      mix: ease(c.dimMix),
      yaw: c.yaw,
      pitch: c.pitch,
      look: [lk[0]! / ll, lk[1]! / ll, lk[2]! / ll],
      swoop,
      time: c.time,
      zoomRate: lastV.current > 0 && dt > 0 ? Math.log(V / lastV.current) / dt : 0,
      calm: still || !c.playing,
      sunGal,
      shapes,
      picked: pickedRef.current,
    })
    picks.current = out.picks
    // a pick that has left the screen stays named, but its ring goes with it

    lastV.current = V
    if (sc) {
      env.current = bt.ready ? env.current + (1 - env.current) * (still ? 1 : 1 - Math.exp(-bt.dt * 1.1)) : 0
      const dpr = Math.min(devicePixelRatio || 1, 2)
      const cw = Math.round(size.w * dpr)
      const ch = Math.round(size.h * dpr)
      const gc = glCanvas.current!
      if (gc.width !== cw || gc.height !== ch) {
        gc.width = cw
        gc.height = ch
      }
      sc.gr.governor.setMax(Math.min(1, 1.25 / dpr))
      sc.setRibbons(out.rb.data(), out.rb.n)
      sc.setSprites(out.spr, out.nSpr)
      sc.setDisks(out.dsk, out.nDsk)
      const camKey = [...out.cam.eye, ...out.cam.fwd, out.cam.fov]
      const isStill = !c.playing && camKey.every((v, i) => Math.abs(v - (lastCam.current[i] ?? NaN)) < 1e-9)
      lastCam.current = camKey
      sc.render({
        cw,
        ch,
        cssH: size.h,
        cam: out.cam,
        galaxy: { ...out.galaxy, B: B_ID },
        neb: 0.5,
        nebTint: [0.4, 0.42, 0.85],
        photo: galAxes && out.photo > 0 ? { a: out.photo, gain: 0.9, ...galAxes } : undefined,
        exposure: env.current * env.current,
        cursor: 1,
        ghost: 0,
        scaleA: 1,
        scaleH: 1,
        nowZ: 0,
        ribbons: 1,
        sprites: 1,
        stars: out.stars,
        disks: { scale: 1, flat: 0, alpha: 1, minPx: 2.6 },
        time: c.time,
        dt,
        still: isStill,
      })
      // the resolution follows the frame time only once loading is over, so start-up hitches cannot blur it
      if (bt.run > 0.3) sc.gr.governor.tick(Math.max(rawDt * 1000, performance.now() - t0))
    }

    // the words over the light
    const g = fit(cv, size.w, size.h)
    g.clearRect(0, 0, size.w, size.h)
    g.save()
    g.font = 'italic 12px "Literata Variable", Georgia, serif'
    g.textBaseline = 'middle'
    for (const n of out.notes) {
      g.globalAlpha = Math.min(1, n.a)
      g.textAlign = n.align
      g.fillStyle = 'rgba(204, 244, 236, 0.85)'
      g.fillText(n.text, n.x, n.y)
    }
    g.restore()
    // keep labels off the words and controls laid over the scene; their boxes change rarely
    if (c.time - keepOut.current.at > 0.3) {
      const box = cv.getBoundingClientRect()
      const root = cv.closest('.mv-view')?.parentElement
      keepOut.current = {
        at: c.time,
        rects: root
          ? [...root.querySelectorAll('.mv-head > *, .mv-dims, .mv-ladder')].map((el) => {
              const r = el.getBoundingClientRect()
              return [r.left - box.left, r.top - box.top, r.right - box.left, r.bottom - box.top] as [number, number, number, number]
            })
          : [],
      }
    }
    placeLabels(g, out.labels, size.w, size.h, keepOut.current.rects)

    const shot = u < 0.5 ? k : k + 1
    const ps = prepared[SHOTS[shot]!.stage]!
    const tau = c.tau[ps.s.id] ?? ps.s.now
    if (cursor.current) cursor.current.style.left = `${((tau - ps.t0) / (ps.t1 - ps.t0)) * 100}%`
    if (c.time - lastUi.current > 0.22 || shot !== ui.shot) {
      lastUi.current = c.time
      setUi((o) => (o.shot === shot && Math.abs(o.tau - tau) < 1e-12 && o.playing === c.playing ? o : { ...o, shot, tau, playing: c.playing, dim: c.dim }))
    }
  }, !!prepared)

  const shot = SHOTS[ui.shot]!
  const stage = stages?.find((s) => s.id === shot.stage) ?? null
  const facts: Facts = (id, key, digits = 3) => {
    if (!stage) return '…'
    const src = id ? stage.tracks.find((t) => t.id === id)?.facts : stage.facts
    const v = src?.[key]
    return typeof v === 'number' ? sci(v, digits) : '…'
  }
  /** What a fly-to of the pick would follow: the body, or a moon's planet. */
  const pickTarget = picked ? (picked.moon ? (stages?.find((s) => s.id === picked.stage)?.moons?.find((m) => m.id === picked.id)?.parent ?? null) : picked.id) : null
  const scrub = (e: RPointerEvent<HTMLDivElement>) => {
    if (!stage) return
    const r = e.currentTarget.getBoundingClientRect()
    const f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))
    clock.current.tau[stage.id] = stage.t[0]! + f * (stage.t[stage.t.length - 1]! - stage.t[0]!)
  }

  return (
    <div className="mv" data-dim={ui.dim}>
      <div ref={boxRef} className="mv-view" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}>
        <canvas ref={glCanvas} aria-hidden="true" />
        <canvas ref={canvas} aria-label={`${shot.title}, shown as ${DIMS[ui.dim - 1]!.name.toLowerCase()}`} role="img" />
      </div>

      <header className="mv-head">
        <button type="button" className="mv-back" onClick={onLeave} aria-label="Back to the map">
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
            <path d="M12.5 4.5 7 10l5.5 5.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          The map
        </button>
        <p className="mv-kicker">How we move</p>
        <h1 key={shot.key} className="mv-title">
          {shot.title}
        </h1>
        <p key={`${shot.key}-l`} className="mv-line">
          {stage ? shot.line(stage, facts) : zoom.error ? 'The engine could not work this out.' : 'Working out where everything is…'}
        </p>
        {stage && (
          <button type="button" className="mv-how" aria-expanded={how} onClick={() => setHow((h) => !h)}>
            How this is worked out
          </button>
        )}
        {how && stage && (
          <p className="mv-model">
            {stage.model} <span>{stage.kind === 'numerical' ? 'Integrated numerically.' : stage.kind === 'exact' ? 'Exact.' : `${stage.kind}.`}</span>
          </p>
        )}
        {how && stage && (stage.id === 'earth' || stage.id === 'planets' || stage.id === 'neighbours') && (
          <p className="mv-model">
            Positions are the engine's; the faces and the sky are pictures. Planet, Moon and Milky Way maps:{' '}
            <a href="https://www.solarsystemscope.com/textures/" target="_blank" rel="noreferrer">
              Solar System Scope
            </a>
            , CC BY 4.0. Moons drawn larger than life so they can be seen.
            {stage.id === 'planets' && ' The asteroid belt, the Trojans and the Kuiper belt are drawn, not computed: made-up grains that keep to Kepler’s law round the engine’s Sun.'}
          </p>
        )}
      </header>

      {picked && (
        <PickCard
          pick={picked}
          stages={stages}
          prepared={prepared}
          onClose={() => choose(null)}
          follow={shot.stage === picked.stage ? (following === pickTarget ? 'on' : 'off') : null}
          onFollow={() => (following === pickTarget ? letGo() : followPick(picked))}
        />
      )}

      <div className="mv-dims" role="radiogroup" aria-label="How to show it">
        {DIMS.map((d) => (
          <button
            key={d.key}
            type="button"
            role="radio"
            aria-checked={ui.dim === d.key}
            className="mv-dim"
            title={d.hint}
            onClick={() => setDim(d.key)}
          >
            <span className="mv-dim-n">{d.key}D</span>
            <span className="mv-dim-name">{d.name}</span>
          </button>
        ))}
        <p className="mv-hint">{DIMS[ui.dim - 1]!.hint}</p>
      </div>

      <nav className="mv-ladder" aria-label="Scale">
        {SHOTS.map((s, i) => (
          <button key={s.key} type="button" className="mv-rung" aria-current={i === ui.shot ? 'step' : undefined} onClick={() => goTo(i)}>
            <i aria-hidden="true" />
            <span>{s.name}</span>
          </button>
        ))}
      </nav>

      {stage && <Timeline stage={stage} tau={ui.tau} cursor={cursor} scrub={scrub} playing={ui.playing} toggle={toggle} speed={ui.speed} setSpeed={setSpeed} />}
    </div>
  )
}

function atStage(P: Prepared, k: number, t: number): [number, number, number] {
  if (k < 0) return [0, 0, 0]
  const tr = P.tracks[k]!
  const f = Math.min(P.n - 1, Math.max(0, ((t - P.t0) / (P.t1 - P.t0)) * (P.n - 1)))
  const i = Math.min(P.n - 2, Math.floor(f))
  const u = f - i
  return [tr.x[i]! + (tr.x[i + 1]! - tr.x[i]!) * u, tr.y[i]! + (tr.y[i + 1]! - tr.y[i]!) * u, tr.z[i]! + (tr.z[i + 1]! - tr.z[i]!) * u]
}

/** One row's spans and marks. They change only with the stage, so they are drawn once, not on
 * every refresh of the words. */
const Spans = memo(function Spans({ stage, row }: { stage: ZoomStage; row: string }) {
  const t0 = stage.t[0]!
  const t1 = stage.t[stage.t.length - 1]!
  const x = (t: number) => `${((Math.max(t0, Math.min(t1, t)) - t0) / (t1 - t0)) * 100}%`
  const spans = stage.spans.filter((s) => s.row === row)
  // a row that flips faster than the eye can follow is left as a plain track: a barcode says nothing
  if (spans.length > 24) return null
  return (
    <>
      {spans.map((s, i) => (
          <span
            key={i}
            className="mv-span"
            data-alt={i % 2 ? '' : undefined}
            style={{ left: x(s.from), width: `calc(${x(s.to)} - ${x(s.from)})` }}
            title={`${word(s.id, stage)}: ${long(stage, s.to - s.from)}`}
          >
            {(s.to - s.from) / (t1 - t0) > 0.14 && <em>{word(s.id, stage)}</em>}
          </span>
        ))}
      {stage.marks
        .filter((m) => m.row === row)
        .map((m, i) => (
          <span key={`m${i}`} className="mv-mark" style={{ left: x(m.t) }} title={`${word(m.id, stage)}, ${when(stage, m.t).toLowerCase()}`} />
        ))}
    </>
  )
})

function Timeline({
  stage,
  tau,
  cursor,
  scrub,
  playing,
  toggle,
  speed,
  setSpeed,
}: {
  stage: ZoomStage
  tau: number
  cursor: React.RefObject<HTMLDivElement | null>
  scrub: (e: RPointerEvent<HTMLDivElement>) => void
  playing: boolean
  toggle: () => void
  speed: number
  setSpeed: (k: number) => void
}) {
  const t0 = stage.t[0]!
  const t1 = stage.t[stage.t.length - 1]!
  const x = (t: number) => `${((Math.max(t0, Math.min(t1, t)) - t0) / (t1 - t0)) * 100}%`
  const rows = useMemo(() => {
    const names: string[] = []
    for (const s of stage.spans) if (!names.includes(s.row)) names.push(s.row)
    for (const m of stage.marks) if (!names.includes(m.row)) names.push(m.row)
    return names.filter((r) => r !== 'you').slice(0, 3)
  }, [stage])
  const holding = stage.spans.filter((s) => s.from <= tau && tau < s.to && rows.includes(s.row))
  const scrubbing = useRef(false)
  const nowAt = stage.now >= t0 && stage.now <= t1 ? x(stage.now) : null

  return (
    <section className="mv-time" aria-label="Who is where, and for how long">
      <div className="mv-time-top">
        <button type="button" className="mv-play" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}>
          {playing ? (
            <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true">
              <rect x="5" y="4" width="3.2" height="12" rx="1" fill="currentColor" />
              <rect x="11.8" y="4" width="3.2" height="12" rx="1" fill="currentColor" />
            </svg>
          ) : (
            <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true">
              <path d="M6 4.2v11.6a.6.6 0 0 0 .9.5l9.3-5.8a.6.6 0 0 0 0-1L6.9 3.7a.6.6 0 0 0-.9.5Z" fill="currentColor" />
            </svg>
          )}
        </button>
        <p className="mv-when">{when(stage, tau)}</p>
        <p className="mv-holds">
          {holding.map((s, i) => (
            <span key={s.row + s.id}>
              {i > 0 && ' '}
              <b>{word(s.id, stage)}</b> for {long(stage, s.to - tau)} more{i < holding.length - 1 ? ';' : '.'}
            </span>
          ))}
        </p>
        <div className="mv-speed" role="radiogroup" aria-label="Orbit speed">
          {SPEEDS.map((s) => (
            <button key={s.k} type="button" role="radio" aria-checked={speed === s.k} aria-label={`Orbits at ${s.label.replace('×', '')} speed`} title="Orbit speed ( [ and ] )" onClick={() => setSpeed(s.k)}>
              {s.label}
            </button>
          ))}
        </div>
      </div>
      <div
        className="mv-rows"
        onPointerDown={(e) => {
          scrubbing.current = true
          e.currentTarget.setPointerCapture(e.pointerId)
          scrub(e)
        }}
        onPointerMove={(e) => scrubbing.current && scrub(e)}
        onPointerUp={() => (scrubbing.current = false)}
        onPointerCancel={() => (scrubbing.current = false)}
      >
        {rows.map((r) => (
          <div key={r} className="mv-row">
            <span className="mv-row-name">{ROWS[r] ?? r}</span>
            <div className="mv-track">
              <Spans stage={stage} row={r} />
              {holding
                .filter((s) => s.row === r)
                .map((s) => (
                  <span key={`on${s.id}${s.from}`} className="mv-span mv-span-on" data-on="" style={{ left: x(s.from), width: `calc(${x(s.to)} - ${x(s.from)})` }} aria-hidden="true" />
                ))}
            </div>
          </div>
        ))}
        <div className="mv-track mv-track-cursor" aria-hidden="true">
          {nowAt && <span className="mv-today" style={{ left: nowAt }} />}
          <div ref={cursor} className="mv-cursor" />
        </div>
      </div>
    </section>
  )
}

/** What the engine says about a picked body: its own facts, or a moon's orbit and size. */
function PickCard({
  pick,
  stages,
  prepared,
  onClose,
  follow,
  onFollow,
}: {
  pick: Pick
  stages: ZoomStage[] | null
  prepared: Record<string, Prepared> | null
  onClose: () => void
  /** Whether the camera is on it, or null where it cannot fly from this shot. */
  follow: 'on' | 'off' | null
  onFollow: () => void
}) {
  const stage = stages?.find((s) => s.id === pick.stage)
  const P = prepared?.[pick.stage]
  const lines: { k: string; v: string }[] = []
  let sub = ''
  let host = ''
  if (stage && P) {
    if (pick.moon) {
      const m = stage.moons?.find((x) => x.id === pick.id)
      if (m) {
        host = stage.tracks.find((t) => t.id === m.parent)?.name ?? m.parent
        sub = `A moon of ${host}`
        lines.push({ k: `Once round ${host} every`, v: `${sci(m.period_d, 3)} days` })
        lines.push({ k: 'Orbit radius', v: `${sci((m.a * P.um) / 1e3, 3)} km` })
        lines.push({ k: 'Radius', v: `${sci((m.radius * P.um) / 1e3, 3)} km` })
      }
    } else {
      const tr = stage.tracks.find((t) => t.id === pick.id)
      for (const [k, v] of Object.entries(tr?.facts ?? {})) if (typeof v === 'number' && Number.isFinite(v)) lines.push(factLine(k, v))
    }
  }
  return (
    <aside className="mv-pick" aria-live="polite">
      <button type="button" className="mv-pick-x" onClick={onClose} aria-label={`Close ${pick.name}`}>
        <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true">
          <path d="M5.5 5.5l9 9m0-9l-9 9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      </button>
      <h2>{pick.name}</h2>
      {sub && <p className="mv-pick-sub">{sub}</p>}
      {lines.length ? (
        <dl>
          {lines.map((l) => (
            <div key={l.k}>
              <dt>{l.k}</dt>
              <dd>{l.v}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="mv-pick-sub">The engine tracks where it is; it gives no other figures for it.</p>
      )}
      {follow && (
        <button type="button" className="mv-pick-go" aria-pressed={follow === 'on'} onClick={onFollow}>
          {follow === 'on' ? 'Let go' : host ? `Fly to ${host}` : 'Fly to it'}
          <kbd>F</kbd>
        </button>
      )}
    </aside>
  )
}

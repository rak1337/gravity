// The film in light. Each frame turns the engine's stages into one scene in the galaxy renderer's
// frame (galactocentric axes, the view radius as the unit length, the anchor at the origin): glowing
// wakes, bodies ray-traced as spheres, the Milky Way as a volume around us or seen from outside,
// galaxies as disks. Positions are the engine's; every size, glow and colour here is decoration.

import type { ZoomStageId } from '@gravity/engine'
import { DSK_FLOATS, KIND, Ribbons, SPR_FLOATS, kelvin, type Cam } from '../galaxy/motionGL.ts'
import type { Body, Other, Shape, SystemScene } from '../galaxy/render.ts'
import { TEX, faceSpin } from '../galaxy/worlds.ts'
import { sci } from '../lib/format.ts'
import { PRINT, mixInk, type Rgb } from '../lib/ink2d.ts'
import { at, camera, smooth, ticks, type Label, type Prepared } from './draw.ts'
import { STAR_T, type Dim } from './shots.ts'

export type V3 = [number, number, number]
type M3 = number[]

const LY = 9.4607e15
const AU = 1.495978707e11
const R_EARTH = 6.371e6
const R_MOON = 1.737e6
const R_SUN = 6.957e8
const EPS = (23.4393 * Math.PI) / 180

// ── frames

const mul3 = (a: M3, b: M3): M3 => {
  const o: number[] = []
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o.push(a[i * 3]! * b[j]! + a[i * 3 + 1]! * b[3 + j]! + a[i * 3 + 2]! * b[6 + j]!)
  return o
}
const app = (m: M3, v: readonly number[]): V3 => [
  m[0]! * v[0]! + m[1]! * v[1]! + m[2]! * v[2]!,
  m[3]! * v[0]! + m[4]! * v[1]! + m[5]! * v[2]!,
  m[6]! * v[0]! + m[7]! * v[1]! + m[8]! * v[2]!,
]
const dot = (a: readonly number[], b: readonly number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!
const cross = (a: readonly number[], b: readonly number[]): V3 => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!]
const unit = (a: readonly number[]): V3 => {
  const l = Math.hypot(a[0]!, a[1]!, a[2]!) || 1
  return [a[0]! / l, a[1]! / l, a[2]! / l]
}
const add = (a: readonly number[], b: readonly number[], k = 1): V3 => [a[0]! + b[0]! * k, a[1]! + b[1]! * k, a[2]! + b[2]! * k]
const scl = (a: readonly number[], k: number): V3 => [a[0]! * k, a[1]! * k, a[2]! * k]
const mix3 = (a: readonly number[], b: readonly number[], u: number): V3 => [a[0]! + (b[0]! - a[0]!) * u, a[1]! + (b[1]! - a[1]!) * u, a[2]! + (b[2]! - a[2]!) * u]

const ECL_EQ = [1, 0, 0, 0, Math.cos(EPS), -Math.sin(EPS), 0, Math.sin(EPS), Math.cos(EPS)]
const EQ_GAL = [-0.0548755604, -0.8734370902, -0.4838350155, 0.4941094279, -0.44482963, 0.7469822445, -0.867666149, -0.1980763734, 0.4559837762]
const GAL_GC = [-1, 0, 0, 0, -1, 0, 0, 0, 1]
const ID = [1, 0, 0, 0, 1, 0, 0, 0, 1]
const B_ECL = mul3(GAL_GC, mul3(EQ_GAL, ECL_EQ))

/** Each stage's axes turned into the renderer's frame (galactocentric: x through the Sun, z north). */
const FRAMES: Record<string, M3> = { earth: B_ECL, planets: B_ECL, neighbours: GAL_GC, flow: GAL_GC, galaxy: ID, universe: ID, local_group: ID }

/** The pair frame of the Local Group: x from the Milky Way towards Andromeda, z near the galaxy's pole. */
export function setPairFrame(towardM31: V3) {
  const x = unit(towardM31)
  const z = unit(add([0, 0, 1], x, -x[2]))
  const y = cross(z, x)
  FRAMES.local_group = [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]]
}
export const frameOf = (id: string) => FRAMES[id] ?? ID

/** A stage's basis (e1, e2, n) in the renderer's frame. */
export function basisOf(P: Prepared): [V3, V3, V3] {
  const G = frameOf(P.s.id)
  return [app(G, P.basis[0]), app(G, P.basis[1]), app(G, P.basis[2])]
}
/** Blends two bases and squares them up again. */
export function blendBasis(a: [V3, V3, V3], b: [V3, V3, V3], u: number): [V3, V3, V3] {
  const n = unit(mix3(a[2], b[2], u))
  let e1 = mix3(a[0], b[0], u)
  e1 = unit(add(e1, n, -dot(e1, n)))
  return [e1, cross(n, e1), n]
}

// ── what Move hands over

export interface FilmLayer {
  P: Prepared
  t: number
  alpha: number
  pan: number
  /** Planets the camera is drawn toward, by track index, with weights summing to at most 1. */
  aim?: { k: number; w: number; v?: number }[]
  /** Added to every position, metres, in the renderer's frame: puts a shrinking stage on its stand-in. */
  off: V3
  trail: number
  window: number
  /** The view radius its shot is framed at, metres: drawn sizes scale with the zoom away from it. */
  view?: number
  /** How much this layer's bodies have grown to their drawn sizes, 0 to 1. */
  grow: number
  /** Stage time per second of film. */
  rate: number
}

export interface FilmInput {
  w: number
  h: number
  layers: FilmLayer[]
  /** View radius, metres. */
  V: number
  F: [V3, V3, V3]
  dimFrom: Dim
  dim: Dim
  /** Eased progress from dimFrom to dim. */
  mix: number
  yaw: number
  pitch: number
  /** Default line of sight for the carried view, in basis coordinates. */
  look: V3
  /** 0 to 1 and back over a move between shots. */
  swoop: number
  time: number
  /** Where the Sun sits in the galaxy stage today, light years, renderer frame. */
  sunGal: V3 | null
  /** d ln V / dt over the last frame: how fast the zoom is moving, per second of film. */
  zoomRate: number
  /** Reduced motion: no streaks. */
  calm: boolean
  /** Galaxies to draw from outside, by track id. */
  shapes: { milky_way: Shape; andromeda: Shape; m31Normal: V3; m31E1: V3 } | null
  /** The body the viewer has picked, ringed wherever it is. */
  picked?: { stage: string; id: string } | null
}

/** Something on screen that a click can pick: a track or a moon, where it is drawn, CSS px. */
export interface Pick {
  x: number
  y: number
  r: number
  stage: ZoomStageId
  id: string
  name: string
  moon: boolean
}

export interface FilmOut {
  cam: Cam
  rb: Ribbons
  spr: Float32Array
  nSpr: number
  dsk: Float32Array
  nDsk: number
  galaxy: { pos: V3; gain: number; volume: boolean; inside: number; others: Other[]; system: SystemScene | null; near: number; post: { bloom: number; threshold: number; vignette: number } }
  stars: number
  /** How much of the photographed sky shows, 0 to 1. */
  photo: number
  labels: Label[]
  picks: Pick[]
  /** Words placed at fixed points: ruler ticks and the spacetime axis. */
  notes: { x: number; y: number; text: string; a: number; align: CanvasTextAlign }[]
}

const lin = (c: Rgb): V3 => [(c[0] / 255) ** 2.2, (c[1] / 255) ** 2.2, (c[2] / 255) ** 2.2]
const FOAM = lin(PRINT.foam)
const GOLD = lin(PRINT.gold)

/** Drawn sizes of the planets, CSS px: big enough to show a disc and a lit side. */
/** Each moon's look: the Moon's maria, Io's sulphur, Titan's haze, and ice for the rest. Decoration. */
const MOON_KIND: Record<string, number> = { moon: 8, phobos: 8, deimos: 8, io: 12, ganymede: 8, callisto: 8, titan: 13 }
const MOON_SEED: Record<string, number> = { phobos: 0.05, deimos: 0.1, ganymede: 0.55, callisto: 0.2, triton: 0.35, iapetus: 0.6 }
/** Each world's baked face (worlds.ts) and tint. Decoration. */
const FACE: Record<string, number> = {
  mercury: TEX.mercury, venus: TEX.venus, earth: TEX.earth, moon: TEX.moon, mars: TEX.mars, jupiter: TEX.jupiter, saturn: TEX.saturn,
  uranus: TEX.uranus, neptune: TEX.neptune, io: TEX.io, europa: TEX.europa, ganymede: TEX.ganymede, callisto: TEX.callisto,
  titan: TEX.titan, phobos: TEX.rock, deimos: TEX.rock, iapetus: TEX.iapetus, pluto: TEX.icy,
}
const TINT: Record<string, V3> = {
  mimas: [0.85, 0.85, 0.85], enceladus: [1.08, 1.08, 1.08], tethys: [0.95, 0.95, 0.95], dione: [0.85, 0.85, 0.85], rhea: [0.8, 0.8, 0.8],
  miranda: [0.75, 0.75, 0.75], ariel: [0.8, 0.8, 0.8], umbriel: [0.45, 0.45, 0.45], titania: [0.63, 0.62, 0.6], oberon: [0.52, 0.5, 0.48],
  triton: [0.95, 0.82, 0.78], pluto: [1.0, 0.84, 0.68],
}
// Sidereal rotation periods, days, each about the planet's own spin pole (the way it turns
// anticlockwise), so all positive: Venus, Uranus and Pluto's retrograde turn is in their poles,
// which point below the ecliptic. NASA planetary fact sheets.
const DAY: Record<string, number> = { mercury: 58.646, venus: 243.018, earth: 0.99727, mars: 1.02596, jupiter: 0.41354, saturn: 0.44401, uranus: 0.71833, neptune: 0.67125, pluto: 6.38723 }
const PLANET: Record<string, { px: number; kind: number; seed: number; rings?: boolean; tilt?: number }> = {
  mercury: { px: 8, kind: 15, seed: 0.12 },
  venus: { px: 12, kind: 7, seed: 0.62, tilt: 3.096 },
  earth: { px: 13, kind: 2, seed: 0.37 },
  mars: { px: 10, kind: 6, seed: 0.83 },
  jupiter: { px: 36, kind: 14, seed: 0.21 },
  saturn: { px: 30, kind: 9, seed: 0.55, rings: true, tilt: 0.47 },
  uranus: { px: 18, kind: 4, seed: 0.3, tilt: 1.71 },
  neptune: { px: 18, kind: 10, seed: 0.74 },
  pluto: { px: 6, kind: 11, seed: 0.44, tilt: 2.14 },
}

const rnd = (i: number, k: number) => {
  const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453
  return x - Math.floor(x)
}

/** Made-up comoving places for the cosmic web within radius R, stage units: knots of old, warm
 * galaxies joined by filaments of young, blue ones, and a thin field between. Made once per R. */
const webs = new Map<number, { n: number; p: V3[]; a: number[]; s: number[]; knot: boolean[] }>()
function webOf(R: number) {
  const hit = webs.get(R)
  if (hit) return hit
  const NODES = 64
  const nodes: V3[] = []
  for (let j = 0; j < NODES; j++) {
    const u = rnd(j, 41) * 2 - 1
    const ph = 2 * Math.PI * rnd(j, 42)
    const r = R * rnd(j, 43) ** (1 / 3)
    const w = Math.sqrt(1 - u * u)
    nodes.push([r * w * Math.cos(ph), r * w * Math.sin(ph), r * u])
  }
  // each knot joins its three nearest
  const near = nodes.map((a, j) =>
    nodes
      .map((b, k) => ({ k, d: k === j ? Infinity : Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) }))
      .sort((x, y) => x.d - y.d)
      .slice(0, 3)
      .map((x) => x.k),
  )
  const gauss = (i: number, k: number) => Math.sqrt(-2 * Math.log(1 - rnd(i, k) * 0.999)) * Math.cos(2 * Math.PI * rnd(i, k + 1))
  const out = { n: 0, p: [] as V3[], a: [] as number[], s: [] as number[], knot: [] as boolean[] }
  const N = 7000
  for (let i = 0; i < N; i++) {
    const kind = rnd(i, 50)
    const j = Math.floor(rnd(i, 51) * NODES)
    const A = nodes[j]!
    let p: V3
    let knot = false
    if (kind < 0.3) {
      const sg = R * 0.035
      p = [A[0] + gauss(i, 52) * sg, A[1] + gauss(i, 54) * sg, A[2] + gauss(i, 56) * sg]
      knot = true
    } else if (kind < 0.9) {
      const B = nodes[near[j]![Math.floor(rnd(i, 58) * 3)]!]!
      const u = rnd(i, 59)
      const sg = R * 0.012 * (1 + 2 * Math.min(u, 1 - u))
      p = [A[0] + (B[0] - A[0]) * u + gauss(i, 60) * sg, A[1] + (B[1] - A[1]) * u + gauss(i, 62) * sg, A[2] + (B[2] - A[2]) * u + gauss(i, 64) * sg]
    } else {
      const u = rnd(i, 66) * 2 - 1
      const ph = 2 * Math.PI * rnd(i, 67)
      const r = R * rnd(i, 68) ** (1 / 3)
      const w = Math.sqrt(1 - u * u)
      p = [r * w * Math.cos(ph), r * w * Math.sin(ph), r * u]
    }
    out.p.push(p)
    out.knot.push(knot)
    out.a.push((knot ? 0.16 : 0.1) + 0.32 * rnd(i, 70) ** 4)
    out.s.push((knot ? 1.8 : 1.4) + 1.4 * rnd(i, 71) ** 3)
  }
  out.n = N
  webs.set(R, out)
  return out
}

// Reused buffers.
const rb = new Ribbons()
let spr = new Float32Array(SPR_FLOATS * 512)
let dsk = new Float32Array(DSK_FLOATS * 512)

export function film(I: FilmInput): FilmOut {
  const { w, h, V, F } = I
  const phone = w < 720
  const S = Math.min(w, h) * (phone ? 0.44 : 0.4)
  const u = I.mix
  const wt = (d: Dim) => (I.dimFrom === I.dim ? (d === I.dim ? 1 : 0) : (d === I.dim ? u : 0) + (d === I.dimFrom ? 1 - u : 0))
  // a wide lens in depth, so near things loom and far things fall away; pulled back through a move
  // A planet's close-up is shot on a long lens: the camera stands well back so its moons, whose true
  // orbits reach past the frame, do not swing past the lens and loom larger than the planet.
  const focus = Math.min(1, I.layers.reduce((s, L) => s + L.alpha * (L.aim ?? []).reduce((q, a) => q + a.w, 0), 0))
  const D = (2.7 - 1.05 * wt(3) - 0.5 * wt(4)) * (1 + 0.12 * I.swoop) * (1 + 2.2 * focus * (1 - 0.6 * wt(4)))
  const tanHalf = h / 2 / (S * D)
  // basis coordinates to the renderer's frame
  const toR = (q: readonly number[]): V3 => add(add(scl(F[0], q[0]!), F[1], q[1]!), F[2], q[2]!)
  const toF = (r: readonly number[]): V3 => [dot(r, F[0]), dot(r, F[1]), dot(r, F[2])]

  // ── the camera, built in basis coordinates for each view and blended
  const camFor = (d: Dim): { e: V3; up: V3; tgt: V3 } => {
    const orbit = (psi: number, phi: number, tgt: V3) => {
      const e: V3 = [Math.cos(phi) * Math.sin(psi), -Math.cos(phi) * Math.cos(psi), Math.sin(phi)]
      const right: V3 = [Math.cos(psi), Math.sin(psi), 0]
      return { e, up: cross(right, scl(e, -1)), tgt }
    }
    if (d === 1) return orbit(0.04 * Math.sin(I.time * 0.07), 0.36, [0, 0, 0])
    if (d === 2) return orbit(0.1 * Math.sin(I.time * 0.05), 1.22 - 0.03 * I.swoop, [0, 0, 0])
    const breathe = 0.035 * Math.sin(I.time * 0.21) + 0.02 * Math.sin(I.time * 0.53 + 1.3)
    if (d === 4) return orbit(I.yaw + 0.22 * I.swoop, I.pitch + 0.06 * I.swoop + breathe, [0, 0, -0.19])
    const [fw, , up] = camera(I.look, I.yaw + 0.28 * I.swoop + 0.6 * breathe, I.pitch + 0.08 * I.swoop + breathe)
    return { e: scl(fw, -1), up, tgt: [0, 0, 0] }
  }
  const ca = camFor(I.dimFrom)
  const cb = camFor(I.dim)
  const k = I.dimFrom === I.dim ? 1 : u
  const eF = unit(mix3(ca.e, cb.e, k))
  const upF0 = mix3(ca.up, cb.up, k)
  const tgtF = mix3(ca.tgt, cb.tgt, k)
  const fwdF = scl(eF, -1)
  const rightF = unit(cross(fwdF, upF0))
  const upF = cross(rightF, fwdF)
  const cx = phone ? w / 2 : w * 0.47
  const cy = phone ? h * 0.42 : h * 0.5
  const lookAt = add(add(tgtF, rightF, (w / 2 - cx) / S), upF, (cy - h / 2) / S)
  const eyeF = add(lookAt, eF, D)
  const cam: Cam = { eye: toR(eyeF), right: toR(rightF), up: toR(upF), fwd: toR(fwdF), fov: 2 * Math.atan(tanHalf) }
  const eye = cam.eye

  const project = (p: V3): [number, number, number] | null => {
    const v = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]]
    const z = dot(v, cam.fwd)
    if (z < 1e-4) return null
    const q = h / 2 / (z * tanHalf)
    return [w / 2 + dot(v, cam.right) * q, h / 2 - dot(v, cam.up) * q, z]
  }

  // ── where everything is: one position per view, blended
  const dims: Dim[] = I.dimFrom === I.dim ? [I.dim] : [I.dimFrom, I.dim]
  interface LayerGeo {
    L: FilmLayer
    G: M3
    anchor: (tt: number) => V3
    pos: (k: number, tt: number) => V3
    /** Any point in the stage's own units, placed as the tracks are. */
    place: (p: V3, tt: number) => V3
  }
  const geo: LayerGeo[] = I.layers.map((L) => {
    const { P } = L
    const G = frameOf(P.s.id)
    const um = P.um
    const anchor = (tt: number): V3 => {
      const f = at(P, P.focus, tt)
      const c = at(P, P.centre, tt)
      let a = mix3(f, c, L.pan)
      if (L.aim?.length) {
        let sw = 0
        let acc: V3 = [0, 0, 0]
        for (const { k, w } of L.aim) {
          acc = add(acc, at(P, k, tt), w)
          sw += w
        }
        a = add(scl(a, 1 - sw), acc)
      }
      return a
    }
    const now = anchor(L.t)
    const offF = toF(L.off)
    const one = (d: Dim, p: V3, tt: number): V3 => {
      const ref = d === 3 ? now : anchor(tt)
      const r = app(G, [(p[0] - ref[0]) * um, (p[1] - ref[1]) * um, (p[2] - ref[2]) * um])
      if (d === 3) return scl(add(r, L.off), 1 / V)
      const q = add(toF(r), offF)
      if (d === 2) return toR([q[0] / V, q[1] / V, 0])
      if (d === 4) return toR([q[0] / V, q[1] / V, (1.9 * (tt - L.t)) / L.window])
      return toR([-1.1 + (2.2 * Math.hypot(q[0], q[1], q[2])) / V, 0, 0])
    }
    const place = (p: V3, tt: number): V3 => (dims.length === 1 ? one(dims[0]!, p, tt) : mix3(one(I.dimFrom, p, tt), one(I.dim, p, tt), u))
    const pos = (k: number, tt: number): V3 => place(at(P, k, tt), tt)
    return { L, G, anchor, pos, place }
  })

  // ── bodies the renderer ray-traces, and the spheres that hide what passes behind them
  const spheres: { c: V3; r: number }[] = []
  const bodies: Body[] = []
  let system: SystemScene | null = null
  let sysA = 0
  const tanPx = (2 * tanHalf) / h // radians per CSS px at the centre
  const drawnPx: Record<string, number> = {}
  // each planet's place and drawn radius (scene units), for its moons; rings and labels wait for the ribbons
  const hosts: Record<string, { c: V3; r: number; cap: number }> = {}
  const moonRings: { pts: V3[]; ink: V3; a: number }[] = []
  // in spacetime each moon winds round its planet's worldline
  const moonLines: { pts: V3[]; ink: V3; a: number; f: number[] }[] = []
  const moonLabels: { p: V3; id: string; text: string; a: number; ink: Rgb }[] = []
  const moonPicks: { p: V3; id: string; name: string; stage: ZoomStageId }[] = []
  for (const g of geo) {
    const { P, t, alpha } = g.L
    if (P.s.id !== 'earth' && P.s.id !== 'planets') continue
    if (alpha < 0.02) continue
    const un = P.s.id === 'earth' ? R_EARTH : AU
    const toU = (p: V3): V3 => scl([p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]], V / un)
    const si = P.tracks.findIndex((x) => x.id === 'sun')
    const sunS = si >= 0 ? g.pos(si, t) : null
    const sunU = sunS ? toU(sunS) : null
    const tDays = P.s.id === 'earth' ? t : t * 365.25
    // the turn so far, kept small so the float stays exact
    const spinOf = (id: string) => {
      const d = DAY[id] ?? 1
      const turns = tDays / d
      return 2 * Math.PI * (turns - Math.floor(turns))
    }
    const axisE = app(g.G, [0, -Math.sin(EPS), Math.cos(EPS)])
    let lightAt = 0
    for (let k = 0; k < P.tracks.length; k++) {
      const tr = P.tracks[k]!
      const sp = g.pos(k, t)
      const dist = Math.hypot(sp[0] - eye[0], sp[1] - eye[1], sp[2] - eye[2]) * V
      if (P.s.id === 'earth') {
        if (tr.id !== 'earth' && tr.id !== 'moon') continue
        // never smaller than a few pixels, so the pair reads from far out
        const ei = P.tracks.findIndex((x) => x.id === 'earth')
        const mi = P.tracks.findIndex((x) => x.id === 'moon')
        const sep = ei >= 0 && mi >= 0 ? Math.hypot(...g.pos(ei, t).map((x, i) => x - g.pos(mi, t)[i]!)) * V : Infinity
        // drawn for the Moon shot, and shrinking with the camera as it pulls away, never below a few pixels
        const zf = g.L.view ? Math.min(1.6, Math.max(0.06, g.L.view / V)) : 1
        const want = Math.min(Math.max(tr.id === 'earth' ? 5 : 2.5, (tr.id === 'earth' ? 105 : 34) * zf) * tanPx * dist * g.L.grow, sep * (tr.id === 'earth' ? 0.3 : 0.1))
        const R = Math.max(tr.id === 'earth' ? R_EARTH : R_MOON, want)
        drawnPx[tr.id] = R / (tanPx * Math.max(dist, 1))
        let axis = axisE
        let sp0 = spinOf('earth')
        if (tr.id === 'moon' && ei >= 0 && mi >= 0) {
          // locked: the near side always toward the Earth, the pole that of its orbit
          const toE = g.pos(ei, t).map((x, i) => x - sp[i]!) as V3
          const vM = g.pos(mi, t + 0.01).map((x, i) => x - g.pos(mi, t - 0.01)[i]!) as V3
          const pole = cross(toE, vM)
          const pl = Math.hypot(...pole) || 1
          axis = scl(pole, -1 / pl)
          if (dot(axis, axisE) < 0) axis = scl(axis, -1)
          sp0 = faceSpin(axis, scl(toE, 1 / (Math.hypot(...toE) || 1)))
        }
        bodies.push({ c: toU(sp), r: R / un, kind: tr.id === 'earth' ? 2 : 8, seed: tr.id === 'earth' ? 0.37 : 0.9, rings: false, axis, spin: sp0, temp: 0, tex: FACE[tr.id] })
        spheres.push({ c: sp, r: R / V })
        if (tr.id === 'earth' && sunU) lightAt = Math.hypot(...toU(sp).map((x, i) => x - sunU[i]!))
      } else {
        const pl = PLANET[tr.id]
        if (!pl) continue
        // as large as it is, or the drawn size once this stage has grown in
        // never so big it swallows its own orbit
        const fromSun = sunS ? Math.hypot(sp[0] - sunS[0], sp[1] - sunS[1], sp[2] - sunS[2]) * V : Infinity
        // the planet a shot is framed on is drawn larger, to fill its close-up
        const aimE = g.L.aim?.find((a) => a.k === k)
        const ownW = aimE?.w ?? 0
        const basePx = pl.px * (1 + 0.3 * ownW - 0.5 * ((g.L.aim ?? []).reduce((s, a) => s + a.w, 0) - ownW))
        // in its own close-up the planet fills a fifth of the frame's height, ringed worlds a little
        // less, and it shrinks as the camera pulls back from that shot, as a real thing would
        const closePx = aimE?.v ? h * (pl.rings ? 0.15 : 0.2) * Math.min(1.6, aimE.v / V) : 0
        const px = Math.max(basePx, closePx * Math.min(1, ownW * 3))
        const want = Math.min(px * tanPx * dist * g.L.grow, fromSun * 0.22) / un
        const R = Math.max(tr.id === 'earth' ? R_EARTH / un : 0, want)
        drawnPx[tr.id] = (R * un) / (tanPx * Math.max(dist, 1))
        hosts[tr.id] = { c: sp, r: (R * un) / V, cap: (fromSun * 0.3) / V }
        // the spin pole from the engine where the planet has moons, so rings and moons share its
        // equator and its regular moons go round the way it turns; else its obliquity from the ecliptic
        const m0 = P.s.moons?.find((m) => m.parent === tr.id)
        const axis = m0 ? app(g.G, m0.pole) : pl.tilt ? app(g.G, [Math.sin(pl.tilt), 0, Math.cos(pl.tilt)]) : app(g.G, [0, 0, 1])
        bodies.push({ c: toU(sp), r: R, kind: pl.kind, seed: pl.seed, rings: !!pl.rings, axis: tr.id === 'earth' ? axisE : axis, spin: spinOf(tr.id), temp: 0, tex: FACE[tr.id], tint: TINT[tr.id] })
        spheres.push({ c: sp, r: (R * un) / V })
      }
    }
    // the major moons, each on its orbit round its planet. The planets are drawn larger than life, so
    // the orbits grow with them, by the log of their true size so the order and spacing still read:
    // decoration, like the planets' size.
    const mw = (wt(3) + wt(2) + 0.6 * wt(4)) * alpha
    if (P.s.id === 'planets' && mw > 0.02) {
      for (const m of P.s.moons ?? []) {
        const H = hosts[m.parent]
        if (!H) continue
        const pi = P.tracks.findIndex((x) => x.id === m.parent)
        // in a planet's close-up, the other planets' moons stand back
        const aimed = g.L.aim ?? []
        const focusW = aimed.reduce((s, a) => s + a.w, 0)
        const own = aimed.find((a) => a.k === pi)?.w ?? 0
        const mwi = mw * (1 - focusW + own)
        if (mwi < 0.02) continue
        const ink = lin(mixInk(P.tracks[pi]?.ink ?? PRINT.foam, PRINT.foam, 0.55))
        // true to scale once the planet is drawn at its true size, as in the close shots
        // a planet in close-up is drawn huge, so its moons' orbits spread less, to stay in the frame
        const sys = Math.min(Math.max((m.a * AU) / V, H.r * (1.5 - 0.25 * own + (0.9 - 0.5 * own) * Math.log(m.a / m.parent_radius))), H.cap)
        const e1 = app(g.G, m.e1)
        const e2 = app(g.G, m.e2)
        const th = m.phase + m.rate * (t - P.s.now)
        const o0 = add(scl(e1, sys * Math.cos(th)), e2, sys * Math.sin(th))
        const q0 = toF(o0)
        const mp = add(H.c, mix3(o0, toR([q0[0], q0[1], 0]), wt(4)))
        const ringPts: V3[] = []
        for (let j = 0; j <= 96; j++) {
          const a = (j / 96) * 2 * Math.PI
          ringPts.push(add(add(H.c, e1, sys * Math.cos(a)), e2, sys * Math.sin(a)))
        }
        moonRings.push({ pts: ringPts, ink, a: 0.4 * mwi * (1 - 0.6 * wt(4)) })
        const w4m = wt(4) * alpha * (1 - focusW + own)
        if (w4m > 0.02) {
          const lo = Math.max(P.t0, t - g.L.window * 0.6)
          const hi = Math.min(P.t1, t + g.L.window * 0.4)
          const turns = (Math.abs(m.rate) * (hi - lo)) / (2 * Math.PI)
          const n = Math.min(900, Math.max(48, Math.round(turns * 40)))
          const pts: V3[] = []
          const f: number[] = []
          for (let j = 0; j <= n; j++) {
            const tt = lo + ((hi - lo) * j) / n
            const a = m.phase + m.rate * (tt - P.s.now)
            const o = add(scl(e1, sys * Math.cos(a)), e2, sys * Math.sin(a))
            const q = toF(o)
            pts.push(add(g.pos(pi, tt), mix3(o, toR([q[0], q[1], 0]), wt(4))))
            f.push(tt <= t ? 1 - (t - tt) / Math.max(1e-12, t - lo) : 0.25)
          }
          moonLines.push({ pts, ink, a: 0.55 * w4m * Math.min(1, Math.sqrt(3 / Math.max(turns, 1e-9))), f })
        }
        const dist = Math.hypot(mp[0] - eye[0], mp[1] - eye[1], mp[2] - eye[2]) * V
        const Rm = Math.max(H.r * Math.min(0.11, Math.max(0.04, 0.07 * Math.sqrt((m.radius * AU) / 1e6))), (1.7 * tanPx * dist * g.L.grow) / V)
        // locked to its planet: the orbit's pole for an axis, longitude 0 facing in
        const mPole = app(g.G, cross(m.e1, m.e2))
        const mPl = Math.hypot(...mPole) || 1
        const mAxis = scl(mPole, (m.rate < 0 ? -1 : 1) / mPl)
        const inward = H.c.map((x, i) => x - mp[i]!) as V3
        const mSpin = faceSpin(mAxis, scl(inward, 1 / (Math.hypot(...inward) || 1)))
        bodies.push({ c: toU(mp), r: (Rm * V) / un, kind: MOON_KIND[m.id] ?? 11, seed: MOON_SEED[m.id] ?? (m.phase * 0.618) % 1, rings: false, axis: mAxis, spin: mSpin, temp: 0, tex: FACE[m.id] ?? TEX.icy, tint: TINT[m.id], shade: Math.min(1, Math.max(0.3, (m.radius * AU) / (Rm * V) * (H.r * V) / Math.max(1, (m.parent_radius * AU)))) })
        drawnPx[m.id] = (Rm * V) / (tanPx * Math.max(dist, 1e-30))
        spheres.push({ c: mp, r: Rm })
        if (m.radius * AU > 4e5) moonLabels.push({ p: mp, id: m.id, text: m.name, a: (0.4 + 0.4 * own) * mwi, ink: P.tracks[pi]?.ink ?? PRINT.foam })
        if (alpha > 0.3 && mwi > 0.25) moonPicks.push({ p: mp, id: m.id, name: m.name, stage: P.s.id as ZoomStageId })
      }
    }
    if (sunU && alpha > sysA) {
      sysA = alpha
      const sunDist = Math.hypot(sunS![0] - eye[0], sunS![1] - eye[1], sunS![2] - eye[2]) * V
      const sR = Math.max(R_SUN, (P.s.id === 'planets' ? 7 : 0) * tanPx * sunDist * g.L.grow) / un
      const L0 = P.s.id === 'earth' ? Math.max(lightAt, 1) : Math.max(1, (0.2 * V) / AU)
      const lightK = 1.5 * L0 * L0
      // the outer worlds keep a readable face: the light falls off far slower than the inverse square
      const FALL = 0.35
      system = { star: sunU, starR: sR, starT: 5772, starKind: 0, pulsar: false, beam: 0, light: 1.5 * L0 ** FALL, falloff: FALL, fill: 0.07, glow: Math.min(lightK / (sR * sR), 3e4), bodies }
      spheres.push({ c: sunS!, r: (sR * un) / V })
    }
  }
  if (system) system.bodies = bodies.slice(0, 32)
  const hidden = (p: V3) => {
    if (!spheres.length) return false
    const d = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]]
    const L = Math.hypot(d[0]!, d[1]!, d[2]!)
    for (const s of spheres) {
      // a point inside a sphere belongs to that body
      if (Math.hypot(p[0] - s.c[0], p[1] - s.c[1], p[2] - s.c[2]) < s.r * 0.99) continue
      const oc = [eye[0] - s.c[0], eye[1] - s.c[1], eye[2] - s.c[2]]
      const b = dot(oc, d) / L
      const hh = b * b - (dot(oc, oc) - s.r * s.r)
      if (hh <= 0) continue
      const t0 = -b - Math.sqrt(hh)
      if (t0 > 0 && t0 < L - s.r * 0.04) return true
    }
    return false
  }

  // ── wakes and worldlines
  rb.clear()
  for (const R of moonRings) {
    const cols = R.pts.map((p) => [...R.ink, hidden(p) ? 0 : R.a] as number[])
    rb.strip(R.pts, cols, R.pts.map(() => 1.3))
  }
  for (const M of moonLines) {
    const cols = M.pts.map((p, j) => [...M.ink, hidden(p) ? 0 : M.a * (0.25 + 0.75 * M.f[j]! ** 1.5)] as number[])
    rb.strip(M.pts, cols, M.f.map((f) => 0.9 + 0.8 * f))
  }
  let ns = 0
  let nd = 0
  const sprite = (p: V3, col: V3, a: number, size: number, kind: number) => {
    if (a < 0.004) return
    if ((ns + 1) * SPR_FLOATS > spr.length) {
      const g = new Float32Array(spr.length * 2)
      g.set(spr)
      spr = g
    }
    spr.set([p[0], p[1], p[2], col[0], col[1], col[2], a, size, kind, 0, 0], ns * SPR_FLOATS)
    ns++
  }
  const disk = (c: V3, n: V3, r: number, tint: V3, b: number, seed: number, type: number) => {
    if (b < 0.002) return
    if ((nd + 1) * DSK_FLOATS > dsk.length) {
      const g = new Float32Array(dsk.length * 2)
      g.set(dsk)
      dsk = g
    }
    const e1 = unit(cross(n, Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]))
    const e2 = cross(n, e1)
    dsk.set([c[0], c[1], c[2], e1[0] * r, e1[1] * r, e1[2] * r, e2[0] * r, e2[1] * r, e2[2] * r, tint[0], tint[1], tint[2], b, seed, type], nd * DSK_FLOATS)
    nd++
  }
  const w1 = wt(1)
  const w4 = wt(4)
  const labels: Label[] = []
  const picks: Pick[] = []
  const ringAt = (p: V3, id: string, stage: string) => {
    if (!I.picked || I.picked.id !== id || I.picked.stage !== stage) return
    const r = Math.min(h * 0.3, drawnPx[id] ?? 4)
    sprite(p, lin(PRINT.gold), 0.9, 2 * (r + 9) / 0.82, KIND.ring)
  }
  for (const m of moonPicks) {
    if (hidden(m.p)) continue
    const sc = project(m.p)
    if (!sc) continue
    picks.push({ x: sc[0], y: sc[1], r: drawnPx[m.id] ?? 3, stage: m.stage, id: m.id, name: m.name, moon: true })
    ringAt(m.p, m.id, m.stage)
  }
  for (const m of moonLabels) {
    const sc = hidden(m.p) ? null : project(m.p)
    if (sc) labels.push({ x: sc[0] + Math.min(drawnPx[m.id] ?? 2, h * 0.2) + 6, y: sc[1], text: m.text, rank: m.a, ink: m.ink })
  }
  const notes: FilmOut['notes'] = []

  for (const g of geo) {
    const { P, t, alpha } = g.L
    if (alpha < 0.004) continue
    const many = P.tracks.length > 30
    // the time each view shows. The carried wake runs back to the start of the stage's data, so it
    // keeps growing while the film plays; held views show a window, spacetime past and future.
    const range = (d: Dim): [number, number] =>
      d === 4 ? [t - g.L.window * 0.6, t + g.L.window * 0.4] : d === 3 ? [P.t0, t] : [t - (d === 1 ? g.L.trail * 0.5 : g.L.window * 0.5), t]
    let lo = Infinity
    let hi = -Infinity
    for (const d of dims) {
      const [a, b] = range(d)
      lo = Math.min(lo, a)
      hi = Math.max(hi, b)
    }
    lo = Math.max(P.t0, lo)
    hi = Math.min(P.t1, hi)
    // sample times, head first: fine over the last trail, then a step that grows with age. In the
    // carried view an old stretch of wake is far behind the camera, so it needs fewer points.
    const near = dims.includes(4) || !dims.includes(3) ? Math.min(g.L.trail, g.L.window * 0.5) : g.L.trail
    // a power of two, so the grid only changes at whole octaves while a zoom changes the trail
    const dense = 2 ** Math.floor(Math.log2(Math.max((P.t1 - P.t0) / P.n / 1.5, near / (many ? 40 : 160))))
    const grow = many ? 0.06 : 0.02
    // The points sit on a fixed grid in time, coarsening by doubling, so they do not slide along
    // the curve from frame to frame and the wake holds still while it grows.
    const times: number[] = [t]
    {
      let i = Math.floor((Math.min(t, hi) - P.t0) / dense)
      let k = 1
      while (P.t0 + i * dense > lo && times.length < 1400) {
        const tt = P.t0 + i * dense
        if (tt < t) times.push(tt)
        const want = ((t - tt - near) * grow) / dense
        while (k * 2 <= want && i % (k * 2) === 0) k *= 2
        i -= k
      }
    }
    times.push(lo)
    times.reverse()
    if (hi > t) {
      const n = many ? 12 : 48
      for (let j = 1; j <= n; j++) times.push(t + ((hi - t) * j) / n)
    }
    // how bright a moment of the wake is in each view: a hot head over the last trail, then a long
    // glow that never quite goes out
    // the nearby stars' straight wakes would cross the whole sky, so theirs fade right out
    const floor = P.s.id === 'flow' ? 0.12 : P.s.id === 'universe' ? 0.22 : P.s.id === 'neighbours' ? 0 : 0.07
    const longK = P.s.id === 'neighbours' ? 0 : 0.08
    const glow = (tt: number) => {
      let s = 0
      for (const d of dims) {
        const [a, b] = range(d)
        const wd = wt(d) * (d === 1 ? 0.35 : 1)
        if (tt > t) {
          if (d === 4 && tt <= b) s += wd * 0.16
          continue
        }
        if (tt < a) continue
        if (d === 3) {
          const u = (t - tt) / Math.max(1e-12, g.L.trail)
          s += wd * (floor + longK / (1 + 0.15 * u) + 0.5 * Math.exp(-1.6 * u) + 1.6 * Math.exp(-7 * u))
          continue
        }
        const f = 1 - (t - tt) / Math.max(1e-12, t - a)
        s += wd * (0.05 + 0.5 * f ** 1.6 + 1.6 * f ** 7)
      }
      return s
    }
    const centreHeld = P.centre
    for (let k = 0; k < P.tracks.length; k++) {
      const tr = P.tracks[k]!
      // the film starts at the Moon: the spot on the ground is not shown
      if (tr.id === 'you') continue
      const isGalaxyField = P.s.id === 'universe' && tr.id === 'galaxy'
      const big = tr.rank >= 2
      // a star's wake in its own colour, a cluster's in its tint; the rest in the body's ink
      const wink: V3 =
        P.s.id === 'neighbours'
          ? (mix3(kelvin(tr.id === 'sun' ? 5772 : (STAR_T[tr.id] ?? 5000)), lin(PRINT.foam), 0.25) as V3)
          : P.s.id === 'flow' && tr.id !== 'local_group'
            ? lin(mixInk(tr.ink, PRINT.foam, 0.2))
            : lin(tr.ink)
      const paths = P.s.id === 'neighbours' || P.s.id === 'flow'
      if (hi > lo) {
        // the anchor's own wake is a point in the held views; draw it only where it moves
        const skip = k === centreHeld && wt(3) < 0.01 && w4 < 0.01
        if (!skip) {
          const pts: number[][] = []
          const cols: number[][] = []
          const wid: number[] = []
          const ink = wink
          // a planet's own close-up rides with it: its wake would only cross the frame, so it fades
          const aimFade = 1 - Math.min(1, 1.6 * (g.L.aim?.find((a) => a.k === k)?.w ?? 0)) * wt(3)
          // the held centre's wake shrinks to a point as the view turns to a held one; it fades out
          // first, so its collapsing joints never show as a row of beads
          const heldFade = k === centreHeld ? Math.min(1, (wt(3) + w4) * 1.4) ** 3 : 1
          const base = (isGalaxyField ? 0.55 : many ? 0.6 : paths ? 0.85 : big ? 1.5 : 1.15) * alpha * aimFade * heldFade * (P.s.id === 'earth' ? 0.2 : 1)
          const wbase = isGalaxyField ? 1.8 : many ? 2.4 : paths ? (big ? 4.5 : 3.4) : big ? 3.6 : 2.8
          // Round the Earth a wake is a few days of a nearly straight orbit, many frames long: it is
          // kept to a short tail behind each body, so it shows the motion without ruling a line
          // across the sky.
          // Carried along at the Sun's pace, a planet's wake is a straight line thousands of AU long: it
          // fades within about a frame of the body, a comet's tail rather than a beam through the camera.
          const tailW = P.s.id === 'earth' ? 1 : P.s.id === 'planets' ? wt(3) : 0
          const head = tailW > 0 ? g.pos(k, t) : null
          const tailR = P.s.id === 'earth' ? 0.42 : 0.9
          for (const tt of times) {
            const p = g.pos(k, tt)
            const gI = glow(tt) * (head ? 1 - tailW + tailW * Math.exp(-((Math.hypot(p[0] - head[0], p[1] - head[1], p[2] - head[2]) / tailR) ** 2)) : 1)
            const f = tt <= t ? Math.exp(-(t - tt) / Math.max(1e-12, g.L.trail)) : 0
            // far wake melts into the dark, so long wakes read as depth, not as laser lines
            const ew = Math.hypot(p[0] - eye[0], p[1] - eye[1], p[2] - eye[2])
            // and a wake passing close by the lens would cut the frame in two, so it thins out there too
            const vis = hidden(p) ? 0 : (1 - 0.92 * smooth(D * 0.9, D * 2.2, ew)) * smooth(D * 0.3, D * 0.75, ew)
            pts.push(p)
            const I0 = base * gI * vis
            // the head runs hot, toward white
            const hot = f ** 10 * (paths ? 0.25 : 0.2)
            cols.push([ink[0] + (1 - ink[0]) * hot, ink[1] + (1 - ink[1]) * hot, ink[2] + (1 - ink[2]) * hot, I0])
            // tapering to a thread with age, so a wake reads as a path, not a beam
            wid.push(wbase * (paths ? 0.18 + 0.95 * f ** 1.5 : 0.45 + 0.75 * f ** 2))
          }
          rb.strip(pts, cols, wid)
          if (!many && !isGalaxyField) {
            rb.strip(
              pts,
              cols.map((c) => [c[0]!, c[1]!, c[2]!, c[3]! * 0.07]),
              wid.map((x) => x * 3.2),
            )
          }
        }
      }
      // the nearby stars and the clusters: ticks along the path behind at whole steps of time, so the
      // spacing shows the speed, and a dotted run ahead showing where each is going. Both sit on a
      // fixed grid in time, so the body runs along its own dots.
      const wPath = (wt(3) + 0.7 * wt(2)) * alpha
      if (paths && wPath > 0.01 && tr.id !== 'sun' && !(k === P.centre && wt(3) < 0.01)) {
        const step = 2 ** Math.round(Math.log2(g.L.trail / 6))
        const j0 = Math.floor((t - P.t0) / step)
        for (let j = j0; j >= 0 && j0 - j < 16; j--) {
          const tt = P.t0 + j * step
          const age = (t - tt) / g.L.trail
          const p = g.pos(k, tt)
          if (hidden(p)) continue
          sprite(p, wink, 0.9 * wPath * Math.exp(-1.3 * age), 7, KIND.core)
        }
        const half = step / 2
        const a0 = Math.floor((t - P.t0) / half) + 1
        for (let j = 0; j < 14; j++) {
          const tt = P.t0 + (a0 + j) * half
          if (tt > P.t1) break
          const p = g.pos(k, tt)
          if (hidden(p)) continue
          // the next dot fades in as the body nears the one before it
          const lead = (tt - t) / half
          sprite(p, wink, 0.55 * wPath * Math.min(1, lead) * (1 - j / 14) ** 1.6, 5, KIND.core)
        }
      }
      // in one dimension, the wake also shows as beads along the line
      if (w1 > 0.01 && hi > lo && !many) {
        const [a] = range(1)
        for (let j = 0; j < 14; j++) {
          const tt = Math.max(P.t0, a + ((t - a) * j) / 14)
          sprite(g.pos(k, tt), lin(tr.ink), 0.5 * w1 * alpha * (j / 14) ** 2, 5, KIND.core)
        }
      }

      // the body now
      const p = g.pos(k, t)
      const occluded = hidden(p)
      const s = P.s.id
      const ink = lin(tr.ink)
      if (s === 'earth') {
        if (tr.id === 'you' && !occluded) {
          sprite(p, ink, 2.2 * alpha, 16, KIND.star)
          sprite(p, ink, 0.8 * alpha, 22, KIND.ring)
        }
      } else if (s === 'planets') {
        if (tr.id === 'sun') {
          sprite(p, [1, 0.86, 0.62], 2 * alpha * g.L.grow, 170, KIND.sun)
          sprite(p, [1, 0.7, 0.42], 0.25 * alpha * g.L.grow, 360, KIND.core)
        } else if (!occluded && (drawnPx[tr.id] ?? 0) < 3) sprite(p, ink, 0.12 * alpha * g.L.grow, 18, KIND.core)
      } else if (s === 'neighbours') {
        const T = tr.id === 'sun' ? 5772 : (STAR_T[tr.id] ?? 5000)
        const c = kelvin(T)
        const bright = tr.id === 'sun' ? 3 : tr.id === 'sirius' || tr.id === 'procyon' || tr.id === 'altair' ? 4 : tr.id === 'alpha_cen' ? 3 : 1.6
        sprite(p, c, bright * alpha, tr.id === 'sun' ? 46 : 18 + bright * 7, tr.id === 'sun' ? KIND.sun : KIND.star)
      } else if (s === 'galaxy') {
        if (tr.id === 'sun') {
          sprite(p, GOLD, 3 * alpha, 22, KIND.star)
          sprite(p, GOLD, 0.9 * alpha, 30, KIND.ring)
        }
      } else if (s === 'local_group') {
        if (tr.id !== 'milky_way' && tr.id !== 'andromeda') disk(p, unit([rnd(k, 1) - 0.5, rnd(k, 2) - 0.5, rnd(k, 3) - 0.5]), 8e19 / V, lin(mixInk(tr.ink, PRINT.foam, 0.5)), 2 * alpha, rnd(k, 4), 0)
        else sprite(p, ink, 0.5 * alpha, 30, KIND.core)
      } else if (s === 'flow') {
        if (tr.id === 'local_group') {
          sprite(p, GOLD, 2.4 * alpha, 24, KIND.star)
          sprite(p, GOLD, 0.8 * alpha, 32, KIND.ring)
        } else {
          // a cluster: a big elliptical among a swarm of smaller galaxies
          const n = unit([rnd(k, 1) - 0.5, rnd(k, 2) - 0.5, rnd(k, 3) - 0.5])
          const tint = lin(mixInk(tr.ink, PRINT.foam, 0.35))
          disk(p, n, 2.5e22 / V, tint, 6 * alpha, rnd(k, 4), 1)
          sprite(p, tint, 2.2 * alpha, 64, KIND.core)
          // a cluster's members spread several megaparsecs, thinning outward
          for (let i = 0; i < 140; i++) {
            const r = 3e22 * (0.25 + 9 * rnd(k * 31 + i, 5) ** 2.2)
            const th = rnd(k * 31 + i, 6) * Math.PI * 2
            const z = rnd(k * 31 + i, 7) * 2 - 1
            const q = add(p, [Math.cos(th) * Math.sqrt(1 - z * z) * r / V, Math.sin(th) * Math.sqrt(1 - z * z) * r / V, (z * r) / V])
            disk(q, unit([rnd(i, 8) - 0.5, rnd(i, 9) - 0.5, rnd(i, 10) - 0.5]), 3e21 / V, lin(PRINT.foam), 1.4 * alpha, rnd(k * 31 + i, 11), rnd(i, 12) < 0.4 ? 1 : 0)
            sprite(q, tint, (0.35 + 0.6 * rnd(k * 31 + i, 13)) * alpha, 10, KIND.core)
          }
        }
      } else if (s === 'universe') {
        if (tr.id === 'milky_way') {
          sprite(p, GOLD, 2.6 * alpha, 22, KIND.star)
          sprite(p, GOLD, 0.8 * alpha, 30, KIND.ring)
        } else {
          const n = unit([rnd(k, 1) - 0.5, rnd(k, 2) - 0.5, rnd(k, 3) - 0.5])
          const ell = rnd(k, 5) < 0.3
          const tint = lin(mixInk(PRINT.foam, k % 3 ? PRINT.azure : PRINT.gold, 0.3))
          disk(p, n, (1.2e21 + 2e21 * rnd(k, 6)) / V, tint, 3.2 * alpha, rnd(k, 4), ell ? 1 : 0)
          sprite(p, tint, (0.35 + 0.5 * rnd(k, 7)) * alpha, 11, KIND.core)
        }
      }
      // labels for the bodies that matter
      // in a planet's close-up the other planets' names step back with their moons
      const aimAll = (g.L.aim ?? []).reduce((q, a) => q + a.w, 0)
      const aimOwn = g.L.aim?.find((a) => a.k === k)?.w ?? 0
      const nameK = Math.max(0, 1 - 1.5 * (aimAll - aimOwn))
      if (!occluded && !isGalaxyField && alpha > 0.3 && tr.id !== 'you') {
        const sc = project(p)
        if (sc && sc[0] > -40 && sc[0] < w + 40 && sc[1] > -40 && sc[1] < h + 40) {
          picks.push({ x: sc[0], y: sc[1], r: drawnPx[tr.id] ?? 6, stage: s as ZoomStageId, id: tr.id, name: tr.name, moon: false })
          ringAt(p, tr.id, s)
        }
      }
      if (tr.rank > 0 && !occluded && !isGalaxyField && nameK > 0.02) {
        const sc = project(p)
        if (sc) {
          const r = drawnPx[tr.id] ?? 6
          // a disc filling the frame takes its name at its lower right shoulder, clear of the face
          const big = Math.min(1, Math.max(0, (r - 40) / 60))
          const rr = Math.min(r, h * 0.45)
          // a disc of any size takes its name off its lower right shoulder, clear of the face and its glow
          const sh = r > 14 ? 1 : big
          labels.push({ x: sc[0] + rr * (1 - 0.28 * sh) + 9 + 5 * sh, y: sc[1] + rr * 0.72 * sh + 8 * sh, text: tr.name, rank: tr.rank * alpha * nameK, ink: tr.ink })
        }
      }
    }

    // the cosmic web: faint threads of galaxies joining each cluster to its nearest neighbours. They
    // hang between the engine's positions, so they stretch and swing as the clusters move.
    if (P.s.id === 'flow') {
      const now = P.tracks.map((_, k) => g.pos(k, t))
      const webInk = lin(mixInk(PRINT.violet, PRINT.foam, 0.45))
      const seen = new Set<string>()
      for (let a = 0; a < now.length; a++) {
        const near = now
          .map((q, b) => ({ b, d: Math.hypot(q[0] - now[a]![0], q[1] - now[a]![1], q[2] - now[a]![2]) }))
          .filter((x) => x.b !== a)
          .sort((x, y) => x.d - y.d)
          .slice(0, 2)
        for (const { b, d } of near) {
          const key = a < b ? `${a}-${b}` : `${b}-${a}`
          if (seen.has(key)) continue
          seen.add(key)
          const A = now[a]!
          const B = now[b]!
          const seed = (a + 1) * 53 + (b + 1) * 7
          // a thread sags off the straight line, as filaments do
          const bend: V3 = [rnd(seed, 1) - 0.5, rnd(seed, 2) - 0.5, rnd(seed, 3) - 0.5]
          for (let i = 0; i < 150; i++) {
            const u = rnd(seed + i, 4)
            const sag = Math.sin(Math.PI * u) * 0.22 * d
            const j = 0.05 * d * (0.3 + rnd(seed + i, 8))
            const q: V3 = [
              A[0] + (B[0] - A[0]) * u + bend[0] * sag + (rnd(seed + i, 5) - 0.5) * j,
              A[1] + (B[1] - A[1]) * u + bend[1] * sag + (rnd(seed + i, 6) - 0.5) * j,
              A[2] + (B[2] - A[2]) * u + bend[2] * sag + (rnd(seed + i, 7) - 0.5) * j,
            ]
            if (hidden(q)) continue
            sprite(q, webInk, (0.18 + 0.4 * rnd(seed + i, 9) ** 2) * alpha, 7, KIND.core)
          }
        }
      }
    }

    // guides: the line of distances, the axis of time
    if (w1 > 0.01) {
      const a = 0.28 * w1 * alpha
      rb.line([toR([-1.1, 0, 0]), toR([0, 0, 0]), toR([1.2, 0, 0])], [...FOAM, a], 1.6)
      const maxU = (V * 1.05) / P.um
      for (const tv of ticks(maxU, w < 600 ? 3 : 5)) {
        const x = -1.1 + (2.2 * tv * P.um) / V
        if (x > 1.15) continue
        rb.line([toR([x, 0, -0.025]), toR([x, 0, 0.025])], [...FOAM, a * 1.6], 1.6)
        const sc = project(toR([x, 0, -0.06]))
        if (sc) notes.push({ x: sc[0], y: sc[1] + 12, text: `${sci(tv, 2)} ${P.s.len_unit}`, a: w1 * alpha * 0.7, align: 'center' })
      }
    }
    if (w4 > 0.01) {
      const a = 0.22 * w4 * alpha
      const z0 = -1.14
      const z1 = 0.76
      const pts: number[][] = []
      const ss: number[] = []
      for (let i = 0; i <= 40; i++) {
        pts.push(toR([0, 0, z0 + ((z1 - z0) * i) / 40]))
        ss.push(i * 0.9)
      }
      rb.line(pts, [...FOAM, a], 1.4, 2, ss)
      const ring: number[][] = []
      for (let i = 0; i <= 128; i++) {
        const th = (i / 128) * Math.PI * 2
        ring.push(toR([Math.cos(th) * 0.95, Math.sin(th) * 0.95, 0]))
      }
      rb.line(ring, [...GOLD, a * 1.2], 1.6)
      const unitName = P.s.t_unit === 'd' ? 'days' : P.s.t_unit === 'yr' ? 'years' : P.s.t_unit
      const top = project(toR([0, 0, z1]))
      const bot = project(toR([0, 0, z0]))
      if (top) notes.push({ x: top[0] + 10, y: top[1], text: `${sci(g.L.window * 0.4, 2)} ${unitName} ahead`, a: w4 * alpha * 0.75, align: 'left' })
      if (bot) notes.push({ x: bot[0] + 10, y: bot[1], text: `${sci(g.L.window * 0.6, 2)} ${unitName} back`, a: w4 * alpha * 0.75, align: 'left' })
      const nowAt = project(toR([0.95, 0, 0]))
      if (nowAt) notes.push({ x: nowAt[0] + 10, y: nowAt[1], text: 'Now', a: w4 * alpha * 0.8, align: 'left' })
    }
  }

  // ── the asteroid belt, Jupiter's Trojans and the Kuiper belt. Drawn, not computed: each grain is a
  // made-up circular orbit, but it keeps Kepler's third law round the engine's Sun, in the plane of
  // the engine's Earth, and the Trojans hold 60° either side of the engine's Jupiter.
  for (const g of geo) {
    const { P, t, alpha } = g.L
    if (P.s.id !== 'planets' || alpha < 0.02) continue
    const si = P.tracks.findIndex((x) => x.id === 'sun')
    const ei = P.tracks.findIndex((x) => x.id === 'earth')
    const ji = P.tracks.findIndex((x) => x.id === 'jupiter')
    if (si < 0 || ei < 0) continue
    const S = at(P, si, t)
    const rel = (k: number, tt: number) => {
      const a = at(P, k, tt)
      const b = at(P, si, tt)
      return [a[0] - b[0], a[1] - b[1], a[2] - b[2]] as V3
    }
    const ex = unit(rel(ei, t))
    const nrm = unit(cross(ex, rel(ei, t + 0.02)))
    const ey = cross(nrm, ex)
    const jr = ji >= 0 ? rel(ji, t) : null
    const jAng = jr ? Math.atan2(dot(jr, ey), dot(jr, ex)) : 0
    const jA = jr ? Math.hypot(jr[0], jr[1], jr[2]) : 5.2
    const grain = (r: number, ph: number, z: number, col: V3, a: number, size: number) => {
      const p: V3 = [S[0] + ex[0] * r * Math.cos(ph) + ey[0] * r * Math.sin(ph) + nrm[0] * z, S[1] + ex[1] * r * Math.cos(ph) + ey[1] * r * Math.sin(ph) + nrm[1] * z, S[2] + ex[2] * r * Math.cos(ph) + ey[2] * r * Math.sin(ph) + nrm[2] * z]
      const q = g.place(p, t)
      if (!hidden(q)) sprite(q, col, a, size, KIND.grain)
    }
    const rock = lin([196, 178, 156])
    const ice = lin([150, 176, 220])
    const fade = 2.2 * alpha * g.L.grow * (0.35 + 0.65 * (1 - w1))
    // the main belt, with the Kirkwood gaps Jupiter clears at its 3:1, 5:2 and 7:3 resonances
    for (let i = 0; i < 1500; i++) {
      let r = 2.15 + 1.2 * rnd(i, 1) ** 0.9
      if (Math.abs(r - 2.5) < 0.03 || Math.abs(r - 2.82) < 0.025 || Math.abs(r - 2.95) < 0.02) r += 0.06
      const ph = 2 * Math.PI * rnd(i, 2) + (2 * Math.PI * t) / r ** 1.5
      const z = r * 0.18 * (rnd(i, 3) - 0.5) * Math.sin(ph - 6.3 * rnd(i, 4))
      grain(r, ph, z, rock, fade * (0.12 + 0.3 * rnd(i, 5) ** 3), 1.6 + 1.2 * rnd(i, 6), )
    }
    // the Trojans, leading and trailing Jupiter
    for (let i = 0; i < 500; i++) {
      const side = i % 2 ? 1 : -1
      const r = jA * (1 + 0.07 * (rnd(i, 7) - 0.5))
      const ph = jAng + side * (Math.PI / 3) + 0.5 * (rnd(i, 8) - 0.5) * (0.6 + rnd(i, 9))
      const z = r * 0.2 * (rnd(i, 10) - 0.5)
      grain(r, ph, z, rock, fade * (0.1 + 0.25 * rnd(i, 11) ** 3), 1.5 + rnd(i, 12))
    }
    // the Kuiper belt past Neptune: thick, faint and icy
    for (let i = 0; i < 2400; i++) {
      const r = 30 + 20 * rnd(i, 13) ** 1.4
      const ph = 2 * Math.PI * rnd(i, 14) + (2 * Math.PI * t) / r ** 1.5
      const z = r * 0.32 * (rnd(i, 15) - 0.5) * Math.sin(ph - 6.3 * rnd(i, 16))
      grain(r, ph, z, ice, fade * (0.1 + 0.28 * rnd(i, 17) ** 3), 1.6 + 1.4 * rnd(i, 18))
    }
  }

  // ── the cosmic web: faint galaxies in knots and along filaments, filling the depth round the
  // engine's few. Drawn, not computed: made-up comoving places, but each is carried out with the
  // engine's own expansion, the ratio of its galaxies' distances now to their distances today.
  for (const g of geo) {
    const { P, t, alpha } = g.L
    if (P.s.id !== 'universe' || alpha < 0.02) continue
    const c0 = at(P, P.centre, t)
    const cN = at(P, P.centre, P.s.now)
    let dT = 0
    let dN = 0
    let far = 0
    for (let k = 0; k < P.tracks.length; k++) {
      if (k === P.centre) continue
      const a = at(P, k, t)
      const b = at(P, k, P.s.now)
      dT += Math.hypot(a[0] - c0[0], a[1] - c0[1], a[2] - c0[2])
      const dn = Math.hypot(b[0] - cN[0], b[1] - cN[1], b[2] - cN[2])
      dN += dn
      far = Math.max(far, dn)
    }
    if (!(dN > 0)) continue
    const sf = dT / dN
    // a fixed size for the stage, so the web is made once
    const R = 2.4 * far
    const web = webOf(R)
    const fade = 1.6 * alpha * g.L.grow * (0.4 + 0.6 * (1 - w1))
    const old = lin([255, 214, 172])
    const young = lin([168, 190, 255])
    for (let i = 0; i < web.n; i++) {
      const q = web.p[i]!
      const p: V3 = [c0[0] + sf * q[0], c0[1] + sf * q[1], c0[2] + sf * q[2]]
      const r = g.place(p, t)
      if (hidden(r)) continue
      sprite(r, web.knot[i] ? old : young, fade * web.a[i]!, web.s[i]!, KIND.grain)
    }
  }

  // ── dust at rest in the stage's frame: being carried through it is what streams past. It repeats
  // in octaves of four, so a zoom flies through it too. Decoration only.
  const dustW = wt(3) + 0.55 * wt(2) + 0.7 * wt(4)
  const gTop = geo.reduce<LayerGeo | null>((a, b) => (!a || b.L.alpha > a.L.alpha ? b : a), null)
  if (gTop && dustW > 0.01) {
    const { P, t, rate } = gTop.L
    const DT = 0.07
    const disp = (tt: number): V3 => {
      const a = gTop.anchor(tt)
      const b = gTop.anchor(P.s.now)
      return scl(app(gTop.G, [(a[0] - b[0]) * P.um, (a[1] - b[1]) * P.um, (a[2] - b[2]) * P.um]), 1 / V)
    }
    const d0 = disp(t)
    let vel = I.calm ? ([0, 0, 0] as V3) : add(disp(Math.max(P.t0, t - rate * DT)), d0, -1)
    const vl = Math.hypot(...vel)
    // short dashes only: long streaks across the frame read as rain on the lens, not as motion
    if (vl > 0.035) vel = scl(vel, 0.035 / vl)
    const zr = I.calm ? 0 : Math.max(-6, Math.min(6, I.zoomRate))
    const zk = Math.exp(zr * DT)
    const c0 = eye
    const lz = Math.log(V) / Math.log(4)
    const base = Math.floor(lz)
    const f = lz - base
    const dustInk = lin(mixInk(PRINT.foam, PRINT.azure, 0.35))
    const wrap = (x: number) => x - 2 * Math.floor((x + 1) / 2)
    for (let j = 0; j < 3; j++) {
      const oct = j + base
      const sc = 4 ** (j - 1 - f) * 1.6
      const wj = Math.sin((Math.PI * (j + 1 - f)) / 3) ** 2
      if (wj < 0.01) continue
      for (let i = 0; i < 110; i++) {
        const id = oct * 977 + i
        const X: V3 = [rnd(id, 21) * 2 - 1, rnd(id, 22) * 2 - 1, rnd(id, 23) * 2 - 1]
        const q: V3 = [wrap(X[0] - d0[0] / sc), wrap(X[1] - d0[1] / sc), wrap(X[2] - d0[2] / sc)]
        const p = add(c0, q, sc)
        const tail = add(c0, add(q, vel, 1 / sc), sc * zk)
        const e = Math.hypot(p[0] - eye[0], p[1] - eye[1], p[2] - eye[2])
        const fog = smooth(0.06, 0.3, e) * (1 - smooth(D * 0.9, D * 1.9, e))
        const a = 0.42 * wj * dustW * fog * (0.4 + 0.6 * rnd(id, 24))
        if (a < 0.01) continue
        const len = Math.hypot(tail[0] - p[0], tail[1] - p[1], tail[2] - p[2]) / (e * tanPx)
        // nearer motes are drawn larger, so depth reads as you fly through them
        const near = Math.max(1.6, Math.min(5, (0.9 * D) / e))
        if (len > 1.5) rb.strip([p, tail], [[...dustInk, a * Math.min(1, 10 / len) * 1.3], [...dustInk, 0]], [1.3 * near, 0.6 * near])
        else sprite(p, dustInk, a * 1.1, 3 * near, KIND.core)
      }
    }
  }

  // ── the Milky Way around us, or seen from outside
  let volGain = 0
  let volPos: V3 = [0, 0, 0]
  let volA = 0
  const others: Other[] = []
  const toLy = (p: V3): V3 => scl([p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]], V / LY)
  const dimGain = wt(1) * 0.3 + wt(2) * 0.85 + wt(3) + wt(4) * 0.55
  let inside = 0
  for (const g of geo) {
    const { P, t, alpha } = g.L
    const s = P.s.id as ZoomStageId
    let gc: V3 | null = null
    if (s === 'galaxy') {
      const a = g.anchor(t)
      gc = add(scl(app(g.G, a), -P.um / V), g.L.off, 1 / V)
    } else if ((s === 'earth' || s === 'planets' || s === 'neighbours') && I.sunGal) {
      const si = P.tracks.findIndex((x) => x.id === 'sun')
      const a = g.anchor(t)
      const sun = si >= 0 ? at(P, si, t) : a
      const sunScene = add(scl(app(g.G, [sun[0] - a[0], sun[1] - a[1], sun[2] - a[2]]), P.um / V), g.L.off, 1 / V)
      gc = add(sunScene, I.sunGal, -LY / V)
    } else if (s === 'local_group' && I.shapes) {
      const ex = 1 + 6 * smooth(0, 1, Math.log(V / 9.26e20) / Math.log(27))
      for (const id of ['milky_way', 'andromeda'] as const) {
        const k = P.tracks.findIndex((x) => x.id === id)
        if (k < 0) continue
        const sh = I.shapes[id]
        const big: Shape = { ...sh, radius_ly: sh.radius_ly * ex, scale_length_ly: sh.scale_length_ly * ex, scale_height_ly: sh.scale_height_ly * ex, bulge_ly: sh.bulge_ly * ex }
        const c = toLy(g.pos(k, t))
        const mw = id === 'milky_way'
        others.push({ c, normal: mw ? [0, 0, 1] : I.shapes.m31Normal, e1: mw ? [1, 0, 0] : I.shapes.m31E1, shape: big, bright: alpha * g.L.grow * (mw ? 2 : 2.4) })
      }
    }
    if (gc && alpha > volA) {
      volA = alpha
      volPos = scl([eye[0] - gc[0], eye[1] - gc[1], eye[2] - gc[2]], V / LY)
      inside = s === 'galaxy' ? 0.12 : 1
    }
    if (gc) volGain += alpha
  }
  // Seen from inside, the Milky Way is a band behind the subject, not a fog over it: dimmer, with
  // less bloom, so the planets and their orbits stay crisp against a deep sky.
  const within = inside > 0.5 ? 1 : 0
  // Near home the sky is the photographed one, which the ray-marched disk only fogs; it hands over
  // to the disk as we climb out into the galaxy.
  const near = new Set(['earth', 'planets', 'neighbours'])
  const photo = Math.min(1, I.layers.reduce((a, L) => a + (near.has(L.P.s.id) ? L.alpha : 0), 0)) * (I.sunGal ? 1 : 0)
  const galaxy = {
    pos: volPos,
    gain: Math.min(1, volGain) * dimGain * (1 - 0.55 * within) * (1 - photo),
    volume: volGain > 0.01 && photo < 0.999,
    inside: inside * Math.min(1, volGain) * (0.4 + 0.6 * dimGain) * (1 - photo),
    others,
    system,
    near: 2,
    post: { bloom: 0.75 - 0.35 * within, threshold: 0.92 + 0.4 * within, vignette: 0.6 },
  }

  // the fixed stars fade as we leave the galaxy
  const top = I.layers.reduce((a, b) => (b.alpha > a.alpha ? b : a))
  const st = ({ earth: 0.5, planets: 0.5, neighbours: 0.35, galaxy: 0.18, local_group: 0.1, flow: 0.06, universe: 0.04 } as Record<string, number>)[top.P.s.id] ?? 0.2

  return { cam, rb, spr, nSpr: ns, dsk, nDsk: nd, galaxy, stars: st * (1 - 0.9 * photo), photo, labels, picks, notes }
}

/** The ink a label takes, mixed toward foam so it reads on the dark. */
export const labelInk = (c: Rgb) => mixInk(c, PRINT.foam, 0.55)

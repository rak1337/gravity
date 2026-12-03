// Drawing the zoom. Every position comes from the engine's stages; this file only projects them to
// the screen in one of four ways and inks them. The spiral discs, glows, body sizes and starfield
// are decoration, not results.
//
// Coordinates: each stage is drawn in its own basis (e1, e2 across its natural plane, n out of it),
// in metres, relative to an anchor track. Neighbouring stages share the camera, so a stage that is
// zooming away sits on the point of the next stage that stands for it.

import type { ZoomStage } from '@gravity/engine'
import { blackbody } from '../lib/color.ts'
import { COLD, FIRE, PRINT, type Rgb, inkHalo, inkOrb, inkSpark, mixInk } from '../lib/ink2d.ts'
import { sci } from '../lib/format.ts'
import { STAR_T, inkOf, type Dim } from './shots.ts'

type V3 = [number, number, number]
const TAU = Math.PI * 2
const css = (c: Rgb, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}
const sky = (l: number, b: number): V3 => {
  const [L, B] = [(l * Math.PI) / 180, (b * Math.PI) / 180]
  return [Math.cos(B) * Math.cos(L), Math.cos(B) * Math.sin(L), Math.sin(B)]
}
export const smooth = (a: number, b: number, x: number) => {
  const u = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return u * u * (3 - 2 * u)
}

/** Drawn radii of the bodies big enough to show as discs, metres. */
const RADIUS: Record<string, number> = { earth: 6.371e6, moon: 1.737e6, sun: 6.957e8 }
/** Ambient ink for each stage. */
export const AMBIENT: Record<string, Rgb> = {
  earth: PRINT.azure,
  planets: PRINT.gold,
  neighbours: PRINT.teal,
  galaxy: PRINT.violet,
  local_group: PRINT.magenta,
  flow: PRINT.cobalt,
  universe: PRINT.foam,
}

export interface Track {
  id: string
  name: string
  x: Float64Array
  y: Float64Array
  z: Float64Array
  ink: Rgb
  /** Larger is more important for labels and dot size. */
  rank: number
}

export interface Prepared {
  s: ZoomStage
  n: number
  t0: number
  t1: number
  tracks: Track[]
  centre: number
  focus: number
  basis: [V3, V3, V3]
  um: number
  /** Decoration in basis coordinates, metres: a, b, brightness. */
  decor: Float32Array | null
  /** Where the depth view's camera looks by default, in basis coordinates: back down the centre's wake. */
  look: V3
}

export function prepare(s: ZoomStage): Prepared {
  const n = s.t.length
  const tracks: Track[] = s.tracks.map((t) => {
    let ink = inkOf(t.id, s.id)
    if (s.id === 'neighbours' && STAR_T[t.id]) {
      const [r, g, b] = blackbody(STAR_T[t.id]!)
      ink = mixInk([Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)], PRINT.foam, 0.15)
    }
    const rank =
      t.id === 'galaxy' ? 0 : ['sun', 'earth', 'you', 'milky_way', 'local_group', 'andromeda', 'norma'].includes(t.id) ? 3 : t.id === 'moon' ? 2 : 1
    return { id: t.id, name: t.name, x: Float64Array.from(t.x), y: Float64Array.from(t.y), z: Float64Array.from(t.z), ink, rank }
  })
  const idx = (id: string | null) => (id ? tracks.findIndex((t) => t.id === id) : -1)
  const centre = idx(s.centre)
  const focus = idx(s.focus)
  // the natural plane: the orbit of the main body round the centre, or the frame's own axes
  let nrm: V3 = [0, 0, 1]
  const orbit = (a: Track, b: Track | null) => {
    const L: V3 = [0, 0, 0]
    for (let i = 1; i < n; i++) {
      const r: V3 = [a.x[i]! - (b?.x[i] ?? 0), a.y[i]! - (b?.y[i] ?? 0), a.z[i]! - (b?.z[i] ?? 0)]
      const q: V3 = [a.x[i - 1]! - (b?.x[i - 1] ?? 0), a.y[i - 1]! - (b?.y[i - 1] ?? 0), a.z[i - 1]! - (b?.z[i - 1] ?? 0)]
      const c = cross(q, r)
      L[0] += c[0]
      L[1] += c[1]
      L[2] += c[2]
    }
    return unit(L)
  }
  const by = (id: string) => tracks.find((t) => t.id === id) ?? null
  if (s.id === 'planets') nrm = orbit(by('earth')!, by('sun'))
  else if (s.id === 'local_group') nrm = orbit(by('andromeda') ?? tracks[1]!, by('milky_way'))
  else if (s.id === 'flow') nrm = sky(47.37, 6.32) // the supergalactic pole, where the clusters lie flattest
  else if (s.id === 'galaxy') nrm = orbit(by('sun')!, null)
  // the first axis along the centre's motion, so the carried view can look back down its wake
  let e1: V3 = [1, 0, 0]
  const c = centre >= 0 ? tracks[centre]! : null
  if (c) {
    const v: V3 = [c.x[n - 1]! - c.x[0]!, c.y[n - 1]! - c.y[0]!, c.z[n - 1]! - c.z[0]!]
    if (Math.hypot(...v) > 0) e1 = v
  }
  if (s.id === 'galaxy') e1 = [-1, 0, 0]
  const k = dot(e1, nrm)
  e1 = unit([e1[0] - k * nrm[0], e1[1] - k * nrm[1], e1[2] - k * nrm[2]])
  if (!Number.isFinite(e1[0]) || Math.hypot(...e1) < 0.5) e1 = unit(cross(nrm, [0, 1, 0]))
  const e2 = cross(nrm, e1)
  // the camera rides ahead of whatever carries the stage and looks back along its path
  let look: V3 = unit([0, 0.62, -0.78])
  const mover = c ?? (focus >= 0 && s.id !== 'galaxy' && s.id !== 'universe' ? tracks[focus]! : null)
  if (mover) {
    const v: V3 = [mover.x[n - 1]! - mover.x[0]!, mover.y[n - 1]! - mover.y[0]!, mover.z[n - 1]! - mover.z[0]!]
    if (Math.hypot(...v) > 0) look = unit([-dot(v, e1), -dot(v, e2), -dot(v, nrm)])
  }
  const P: Prepared = { s, n, t0: s.t[0]!, t1: s.t[n - 1]!, tracks, centre, focus, basis: [e1, e2, nrm], um: s.unit_m, decor: null, look }
  if (s.id === 'galaxy') P.decor = spiral(P)
  return P
}

/** A two-armed disc of ink, its arms trailing the Sun's own sense of rotation. Decoration. */
function spiral(P: Prepared): Float32Array {
  const sun = P.tracks.find((t) => t.id === 'sun')!
  const [e1, e2] = P.basis
  const a0 = dot([sun.x[0]!, sun.y[0]!, sun.z[0]!], e1)
  const b0 = dot([sun.x[0]!, sun.y[0]!, sun.z[0]!], e2)
  const a1 = dot([sun.x[4]!, sun.y[4]!, sun.z[4]!], e1)
  const b1 = dot([sun.x[4]!, sun.y[4]!, sun.z[4]!], e2)
  const spin = Math.sign(a0 * b1 - b0 * a1) || 1
  const N = 2600
  const out = new Float32Array(N * 3)
  let seed = 7
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
  const kpc = 3.0857e19
  for (let i = 0; i < N; i++) {
    const arm = i % 2
    const core = i < 420
    const r = core ? 0.15 + rnd() ** 1.6 * 2.4 : 1.6 + rnd() ** 0.8 * 13.5
    const wind = arm * Math.PI + -spin * Math.log(r / 1.2) * 2.6
    const spread = core ? TAU * rnd() : wind + (rnd() - 0.5) * (0.5 + 0.25 * rnd()) + (rnd() < 0.25 ? (rnd() - 0.5) * 2.5 : 0)
    const ell = core ? 0.55 : 1
    out[i * 3] = Math.cos(spread) * r * kpc
    out[i * 3 + 1] = Math.sin(spread) * r * kpc * ell
    out[i * 3 + 2] = core ? 0.55 + rnd() * 0.45 : (0.25 + rnd() * 0.55) * Math.exp(-r / 14)
  }
  return out
}

/** Position of track `k` at stage time `t`, in stage units. */
export function at(P: Prepared, k: number, t: number): V3 {
  if (k < 0) return [0, 0, 0]
  const tr = P.tracks[k]!
  const f = Math.min(P.n - 1, Math.max(0, ((t - P.t0) / (P.t1 - P.t0)) * (P.n - 1)))
  const i = Math.min(P.n - 2, Math.floor(f))
  const u = f - i
  // a cubic through the neighbouring samples, so the motion has no kink at each sample and a
  // sparsely sampled orbit is a curve, not a polygon
  const a = Math.max(0, i - 1)
  const d = Math.min(P.n - 1, i + 2)
  const u2 = u * u
  const u3 = u2 * u
  const h00 = 2 * u3 - 3 * u2 + 1
  const h10 = u3 - 2 * u2 + u
  const h01 = -2 * u3 + 3 * u2
  const h11 = u3 - u2
  const c = (q: ArrayLike<number>) => {
    const p0 = q[i]!
    const p1 = q[i + 1]!
    const m0 = (p1 - q[a]!) / (i + 1 - a)
    const m1 = (q[d]! - p0) / (d - i)
    return h00 * p0 + h10 * m0 + h01 * p1 + h11 * m1
  }
  return [c(tr.x), c(tr.y), c(tr.z)]
}

export interface View {
  w: number
  h: number
  cx: number
  cy: number
  /** Screen radius the view radius maps to, px. */
  S: number
  /** View radius, metres. */
  V: number
  dim: Dim
  yaw: number
  pitch: number
  /** The depth view's default line of sight, basis coordinates; yaw and pitch turn away from it. */
  look: V3
}

/** The depth camera's forward, right and up, turned from `look` by yaw and pitch. */
export function camera(look: V3, yaw: number, pitch: number): [V3, V3, V3] {
  const hint: V3 = Math.abs(look[2]) > 0.96 ? [0, 1, 0] : [0, 0, 1]
  const r0 = unit(cross(look, hint))
  const u0 = cross(r0, look)
  const [cy, sy] = [Math.cos(yaw), Math.sin(yaw)]
  const f1: V3 = [look[0] * cy + r0[0] * sy, look[1] * cy + r0[1] * sy, look[2] * cy + r0[2] * sy]
  const [cp, sp] = [Math.cos(pitch), Math.sin(pitch)]
  const fw = unit([f1[0] * cp + u0[0] * sp, f1[1] * cp + u0[1] * sp, f1[2] * cp + u0[2] * sp])
  const right = unit(cross(fw, hint))
  return [fw, right, cross(right, fw)]
}

/** Basis coordinates (metres) to the screen; null when behind the camera. Returns x, y, size factor. */
export function projector(v: View) {
  const k = v.S / v.V
  if (v.dim === 2) return (a: number, b: number): [number, number, number] | null => [v.cx + a * k, v.cy - b * k, 1]
  if (v.dim === 1) {
    const x0 = v.w * 0.1
    const k1 = (v.w * 0.82) / v.V
    return (a: number, b: number, c: number): [number, number, number] | null => [x0 + Math.hypot(a, b, c) * k1, v.cy, 1]
  }
  const D = 2.7 * v.V
  const f = (v.S * D) / v.V
  if (v.dim === 3) {
    const [fw, rt, up] = camera(v.look, v.yaw, v.pitch)
    return (a: number, b: number, c: number): [number, number, number] | null => {
      const zs = a * fw[0] + b * fw[1] + c * fw[2] + D
      if (zs < D * 0.06) return null
      const q = f / zs
      return [v.cx + (a * rt[0] + b * rt[1] + c * rt[2]) * q, v.cy - (a * up[0] + b * up[1] + c * up[2]) * q, D / zs]
    }
  }
  const [cy, sy] = [Math.cos(v.yaw), Math.sin(v.yaw)]
  const [cp, sp] = [Math.cos(v.pitch), Math.sin(v.pitch)]
  return (a: number, b: number, c: number): [number, number, number] | null => {
    const ax = a * cy + b * sy
    const bx = -a * sy + b * cy
    const ys = bx * sp + c * cp
    const zs = bx * cp - c * sp + D
    if (zs < D * 0.06) return null
    const q = f / zs
    return [v.cx + ax * q, v.cy - ys * q, D / zs]
  }
}
type Project = ReturnType<typeof projector>

export interface Layer {
  P: Prepared
  t: number
  alpha: number
  /** Where the anchor sits: 0 on the focus track, 1 on the centre track. */
  pan: number
  /** Added to every basis coordinate, metres: puts a shrinking stage on its stand-in. */
  offset: V3
  trail: number
  window: number
  /** The shot's own view radius, metres, which sets the spacetime view's time scale. */
  span: number
}

export interface Label {
  x: number
  y: number
  text: string
  rank: number
  ink: Rgb
}

/** Draws one stage. Returns labels to place, and the screen position of each track. */
export function drawStage(g: CanvasRenderingContext2D, v: View, L: Layer, labels: Label[]) {
  const { P, t, alpha } = L
  if (alpha <= 0.002) return
  const pr = projector(v)
  const [e1, e2, nn] = P.basis
  const um = P.um
  const anchor = (tt: number): V3 => {
    const f = at(P, P.focus, tt)
    const c = at(P, P.centre, tt)
    return [f[0] + (c[0] - f[0]) * L.pan, f[1] + (c[1] - f[1]) * L.pan, f[2] + (c[2] - f[2]) * L.pan]
  }
  const now = anchor(t)
  const kt = (1.9 * L.span) / L.window
  // basis coordinates of a stage point at stage time tt
  const coords = (p: V3, tt: number, ref: V3): V3 => {
    const d: V3 = [(p[0] - ref[0]) * um, (p[1] - ref[1]) * um, (p[2] - ref[2]) * um]
    if (v.dim === 4) return [dot(d, e1) + L.offset[0], dot(d, e2) + L.offset[1], (tt - t) * kt + L.offset[2]]
    return [dot(d, e1) + L.offset[0], dot(d, e2) + L.offset[1], dot(d, nn) + L.offset[2]]
  }
  const held = v.dim !== 3
  g.save()
  g.globalAlpha = alpha
  g.globalCompositeOperation = 'lighter'

  if (P.decor && v.dim !== 1) decor(g, P, pr, L, v)
  if (v.dim === 4) spacetimeAxis(g, P, pr, L, v, kt)
  if (v.dim === 1) ruler(g, P, v, L)

  // trails and worldlines
  const from = v.dim === 4 ? t - L.window * 0.6 : t - (v.dim === 3 ? L.trail : v.dim === 1 ? L.trail * 0.5 : L.window * 0.5)
  const to = v.dim === 4 ? t + L.window * 0.4 : t
  const lo = Math.max(P.t0, from)
  const hi = Math.min(P.t1, to)
  const many = P.tracks.length > 30
  const steps = Math.min(many ? 90 : 260, Math.max(8, Math.round(((hi - lo) / (P.t1 - P.t0)) * P.n)))
  for (let k = 0; k < P.tracks.length; k++) {
    if (k === P.centre && held && v.dim !== 4) continue
    const tr = P.tracks[k]!
    if (hi <= lo) break
    const pts: ([number, number, number] | null)[] = []
    const ts: number[] = []
    for (let j = 0; j <= steps; j++) {
      const tt = lo + ((hi - lo) * j) / steps
      pts.push(pr(...coords(at(P, k, tt), tt, held ? anchor(tt) : now)))
      ts.push(tt)
    }
    const base = many ? 0.18 : tr.rank >= 2 ? 0.75 : 0.5
    g.lineWidth = many ? 0.8 : tr.rank >= 2 ? 1.5 : 1.1
    g.lineCap = 'round'
    const CH = 10
    for (let c = 0; c < CH; c++) {
      const a = Math.floor((c / CH) * steps)
      const b = Math.floor(((c + 1) / CH) * steps)
      const tm = ts[Math.floor((a + b) / 2)]!
      // older is fainter; in spacetime the future is faint and the past full
      const age = tm <= t ? (t - tm) / Math.max(1e-12, t - lo || 1) : 0
      const fade = tm <= t ? (1 - age) ** 1.4 : 0.28
      if (fade < 0.02) continue
      g.strokeStyle = css(tr.ink, base * fade)
      g.beginPath()
      let pen = false
      for (let j = a; j <= b; j++) {
        const p = pts[j]
        if (!p) {
          pen = false
          continue
        }
        if (v.dim === 1) {
          // in one dimension the wake is a row of dots along the line
          g.moveTo(p[0] + 0.8, p[1])
          g.arc(p[0], p[1], 0.8, 0, TAU)
          continue
        }
        if (pen) g.lineTo(p[0], p[1])
        else g.moveTo(p[0], p[1])
        pen = true
      }
      g.stroke()
    }
  }

  // bodies
  const sunNow = (() => {
    const s = P.tracks.findIndex((x) => x.id === 'sun')
    return s >= 0 ? pr(...coords(at(P, s, t), t, now)) : null
  })()
  for (let k = 0; k < P.tracks.length; k++) {
    const tr = P.tracks[k]!
    const p = pr(...coords(at(P, k, t), t, now))
    if (!p) continue
    const [x, y, q] = p
    if (x < -60 || y < -60 || x > v.w + 60 || y > v.h + 60) continue
    const R = RADIUS[tr.id]
    const pxR = R && v.dim !== 1 ? R * (v.S / v.V) * q : 0
    if (tr.id === 'sun' && P.s.id !== 'neighbours' && P.s.id !== 'galaxy') {
      const r = Math.max(pxR, 6 * Math.min(1.4, q))
      inkHalo(g, x, y, r * 1.1, r * 4.2, PRINT.gold, 0.22)
      inkOrb(g, x, y, r, FIRE, -0.4, -0.5, 1, false)
    } else if (tr.id === 'earth' && pxR > 3) {
      const [lx, ly] = sunNow ? light(sunNow, x, y) : [-0.6, -0.6]
      inkHalo(g, x, y, pxR * 1.02, pxR * 1.5, PRINT.azure, 0.2)
      g.globalCompositeOperation = 'source-over'
      inkOrb(g, x, y, pxR, COLD, lx, ly, 1, false)
      g.globalCompositeOperation = 'lighter'
    } else if (tr.id === 'moon' && pxR > 2) {
      const [lx, ly] = sunNow ? light(sunNow, x, y) : [-0.6, -0.6]
      g.globalCompositeOperation = 'source-over'
      inkOrb(g, x, y, pxR, [[16, 20, 40], [54, 60, 84], [120, 128, 150], [196, 204, 216]], lx, ly, 1, false)
      g.globalCompositeOperation = 'lighter'
    } else if ((tr.id === 'milky_way' || tr.id === 'andromeda') && P.s.id === 'local_group') {
      galaxyGlyph(g, x, y, Math.max(5, 30 * 3.0857e19 * (v.S / v.V) * q), tr.ink, tr.id === 'andromeda' ? 0.6 : -0.3)
    } else if (P.s.id === 'flow' && tr.id !== 'local_group') {
      cluster(g, x, y, Math.max(3, 3 * 3.0857e22 * (v.S / v.V) * q), tr.ink, k)
    } else if (P.s.id === 'universe') {
      if (tr.id === 'milky_way') inkSpark(g, x, y, 2.4, PRINT.gold)
      else {
        const r = Math.max(0.8, Math.min(3, 1.6 * q))
        inkSpark(g, x, y, r, mixInk(tr.ink, k % 3 ? PRINT.azure : PRINT.gold, 0.25), 0.8)
      }
    } else {
      const r = (tr.rank >= 2 ? 2.6 : 2) * Math.min(1.6, Math.max(0.6, q))
      inkSpark(g, x, y, r, tr.ink)
    }
    if (tr.rank > 0 && !(P.s.id === 'universe' && tr.id !== 'milky_way')) {
      labels.push({ x: x + Math.max(pxR, 6) + 5, y: y - (v.dim === 1 ? 14 : 0), text: tr.name, rank: tr.rank * alpha, ink: tr.ink })
    }
  }
  g.restore()
}

/** Light direction for an inked orb, toward the Sun on screen. */
function light(sun: [number, number, number], x: number, y: number): [number, number] {
  const dx = sun[0] - x
  const dy = sun[1] - y
  const l = Math.hypot(dx, dy) || 1
  return [(dx / l) * 0.8, (dy / l) * 0.8]
}

function decor(g: CanvasRenderingContext2D, P: Prepared, pr: Project, L: Layer, v: View) {
  const d = P.decor!
  // the disc sits at the frame's origin; in basis coordinates relative to the anchor
  const o = at(P, P.focus, L.t)
  const c = at(P, P.centre, L.t)
  const an: V3 = [o[0] + (c[0] - o[0]) * L.pan, o[1] + (c[1] - o[1]) * L.pan, o[2] + (c[2] - o[2]) * L.pan]
  const [e1, e2, nn] = P.basis
  const um = P.um
  const oa = -dot(an, e1) * um + L.offset[0]
  const ob = -dot(an, e2) * um + L.offset[1]
  const oc = v.dim === 4 ? L.offset[2] : -dot(an, nn) * um + L.offset[2]
  const core = pr(oa, ob, oc)
  if (core) {
    const kp = (v.S / v.V) * core[2] * 3.0857e19
    inkHalo(g, core[0], core[1], kp * 0.4, kp * 4.5, PRINT.gold, 0.18, 6)
    inkHalo(g, core[0], core[1], kp * 2, kp * 9, PRINT.violet, 0.08, 5)
  }
  for (let i = 0; i < d.length; i += 3) {
    const p = pr(oa + d[i]!, ob + d[i + 1]!, oc)
    if (!p) continue
    const b = d[i + 2]!
    g.fillStyle = css(i < 1260 ? PRINT.gold : i % 9 ? PRINT.foam : PRINT.magenta, 0.5 * b)
    g.fillRect(p[0] - 0.9, p[1] - 0.9, 1.8, 1.8)
  }
}

function galaxyGlyph(g: CanvasRenderingContext2D, x: number, y: number, r: number, ink: Rgb, tilt: number) {
  inkHalo(g, x, y, r * 0.2, r * 1.3, ink, 0.22, 5)
  g.save()
  g.translate(x, y)
  g.rotate(tilt)
  g.scale(1, 0.45)
  g.strokeStyle = css(ink, 0.55)
  g.lineWidth = 1
  for (let arm = 0; arm < 2; arm++) {
    g.beginPath()
    for (let s = 0; s < 40; s++) {
      const u = s / 39
      const a = arm * Math.PI + u * 4.2
      const rr = r * (0.12 + 0.88 * u)
      if (s) g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr)
      else g.moveTo(Math.cos(a) * rr, Math.sin(a) * rr)
    }
    g.stroke()
  }
  g.restore()
  inkSpark(g, x, y, Math.max(1.6, r * 0.12), mixInk(ink, PRINT.gold, 0.4))
}

function cluster(g: CanvasRenderingContext2D, x: number, y: number, r: number, ink: Rgb, seed: number) {
  inkHalo(g, x, y, r * 0.3, r * 1.6, ink, 0.18, 4)
  for (let i = 0; i < 9; i++) {
    const a = seed * 2.3 + i * 2.39996
    const rr = r * Math.sqrt((i + 0.5) / 9)
    inkSpark(g, x + Math.cos(a) * rr, y + Math.sin(a) * rr, 0.9, mixInk(ink, PRINT.foam, 0.4), 0.8)
  }
}

/** Round tick values covering 0..max. */
export function ticks(max: number, count = 4): number[] {
  const raw = max / count
  const p = 10 ** Math.floor(Math.log10(raw))
  const m = raw / p
  const step = (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p
  const out: number[] = []
  for (let x = step; x <= max * 1.0001; x += step) out.push(x)
  return out
}

function ruler(g: CanvasRenderingContext2D, P: Prepared, v: View, L: Layer) {
  const x0 = v.w * 0.1
  const k1 = (v.w * 0.82) / v.V
  const maxU = (v.V * 1.02) / P.um
  g.strokeStyle = css(PRINT.foam, 0.22)
  g.lineWidth = 1
  g.beginPath()
  g.moveTo(x0 + L.offset[0] * 0, v.cy)
  g.lineTo(v.w - 16, v.cy)
  g.stroke()
  g.fillStyle = css(PRINT.foam, 0.5)
  g.font = '12px "Literata Variable", Georgia, serif'
  g.textAlign = 'center'
  for (const tv of ticks(maxU, v.w < 600 ? 3 : 5)) {
    const x = x0 + tv * P.um * k1
    if (x > v.w - 20) continue
    g.fillRect(x - 0.5, v.cy - 4, 1, 8)
    g.fillText(`${sci(tv, 2)} ${P.s.len_unit}`, x, v.cy + 22)
  }
  g.textAlign = 'left'
}

function spacetimeAxis(g: CanvasRenderingContext2D, P: Prepared, pr: Project, L: Layer, v: View, kt: number) {
  const o = L.offset
  const a = pr(o[0], o[1], o[2] - L.window * 0.6 * kt)
  const b = pr(o[0], o[1], o[2] + L.window * 0.4 * kt)
  if (!a || !b) return
  g.strokeStyle = css(PRINT.foam, 0.16)
  g.lineWidth = 1
  g.setLineDash([3, 5])
  g.beginPath()
  g.moveTo(a[0], a[1])
  g.lineTo(b[0], b[1])
  g.stroke()
  g.setLineDash([])
  // the present: a ring in the plane, moving up the worldlines
  g.strokeStyle = css(PRINT.gold, 0.22)
  g.beginPath()
  for (let i = 0; i <= 64; i++) {
    const th = (i / 64) * TAU
    const p = pr(o[0] + Math.cos(th) * L.span * 0.95, o[1] + Math.sin(th) * L.span * 0.95, o[2])
    if (!p) continue
    if (i) g.lineTo(p[0], p[1])
    else g.moveTo(p[0], p[1])
  }
  g.stroke()
  g.fillStyle = css(PRINT.foam, 0.45)
  g.font = '12px "Literata Variable", Georgia, serif'
  const unitName = P.s.t_unit === 'd' ? 'days' : P.s.t_unit
  g.fillText(`${sci(L.window * 0.4, 2)} ${unitName} ahead`, b[0] + 8, b[1])
  g.fillText(`${sci(L.window * 0.6, 2)} ${unitName} back`, a[0] + 8, a[1])
}

/** Places labels greedily, most important first, skipping any that would overlap. */
/** Places labels without overlap, and never under `keepOut` (the words and controls laid over the scene). */
/** Each label's shown strength, eased toward placed or not, so a label that loses its place to a
 * neighbour fades out rather than blinking. */
const labelFade = new Map<string, { a: number; x: number; y: number; ink: Label['ink']; seen: number }>()
let labelClock = 0

export function placeLabels(g: CanvasRenderingContext2D, labels: Label[], w: number, h: number, keepOut: [number, number, number, number][] = []) {
  const now = performance.now()
  const dt = labelClock ? Math.min(0.1, (now - labelClock) / 1000) : 0.016
  labelClock = now
  labels.sort((a, b) => b.rank - a.rank)
  const boxes: [number, number, number, number][] = keepOut.map((r) => [r[0] - 6, r[1] - 6, r[2] + 6, r[3] + 6])
  g.save()
  g.font = '13px "Literata Variable", Georgia, serif'
  g.textBaseline = 'middle'
  const placed = new Set<string>()
  const draw = (text: string, x: number, y: number, ink: Label['ink'], a: number) => {
    if (a < 0.01) return
    g.globalAlpha = a
    g.fillStyle = 'rgba(4,7,26,0.7)'
    g.fillText(text, x + 1, y + 1)
    g.fillStyle = css(mixInk(ink, PRINT.foam, 0.55), 0.92)
    g.fillText(text, x, y)
  }
  for (const l of labels) {
    if (l.rank < 0.05) continue
    const tw = g.measureText(l.text).width
    const box: [number, number, number, number] = [l.x - 2, l.y - 9, l.x + tw + 2, l.y + 9]
    if (box[2] > w - 8 || box[0] < 4 || box[1] < 4 || box[3] > h - 4) continue
    if (boxes.some((b) => !(box[2] < b[0] || box[0] > b[2] || box[3] < b[1] || box[1] > b[3]))) continue
    boxes.push(box)
    placed.add(l.text)
    const f = labelFade.get(l.text) ?? { a: 0, x: l.x, y: l.y, ink: l.ink, seen: now }
    f.a = Math.min(1, f.a + dt * 5)
    Object.assign(f, { x: l.x, y: l.y, ink: l.ink, seen: now })
    labelFade.set(l.text, f)
    draw(l.text, l.x, l.y, l.ink, Math.min(1, l.rank) * f.a * f.a * (3 - 2 * f.a))
  }
  // labels that lost their place fade where they last stood
  for (const [text, f] of labelFade) {
    if (placed.has(text)) continue
    f.a -= dt * 3.5
    if (f.a <= 0 || now - f.seen > 1500) {
      labelFade.delete(text)
      continue
    }
    draw(text, f.x, f.y, f.ink, f.a * f.a * (3 - 2 * f.a) * 0.9)
  }
  g.restore()
}

// ── The starfield behind everything: it keeps falling inward as the view grows, a decade at a time.

const FIELD = (() => {
  let seed = 11
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
  return Array.from({ length: 340 }, () => ({ a: rnd() * TAU, s: rnd() * 2, b: 0.3 + rnd() * 0.7, warm: rnd() < 0.2 }))
})()

export function backdrop(g: CanvasRenderingContext2D, v: View, ink: Rgb, spin: number) {
  g.fillStyle = '#03051a'
  g.fillRect(0, 0, v.w, v.h)
  const R = Math.hypot(v.w, v.h) * 0.62
  const grd = g.createRadialGradient(v.cx, v.cy, 0, v.cx, v.cy, R)
  grd.addColorStop(0, css(mixInk(ink, PRINT.navy, 0.72), 0.55))
  grd.addColorStop(0.55, css(PRINT.navy, 0.22))
  grd.addColorStop(1, 'rgba(3,5,26,0)')
  g.fillStyle = grd
  g.fillRect(0, 0, v.w, v.h)
  const z = Math.log10(v.V)
  g.save()
  g.globalCompositeOperation = 'lighter'
  for (const st of FIELD) {
    const s = (((st.s - z * 0.5) % 2) + 2) % 2 // 0..2, shrinking as the view grows
    const r = R * 1.25 * 10 ** (s - 2)
    const fade = Math.sin((s / 2) * Math.PI) ** 1.2
    const x = v.cx + Math.cos(st.a + spin) * r
    const y = v.cy + Math.sin(st.a + spin) * r
    if (x < 0 || y < 0 || x > v.w || y > v.h) continue
    g.fillStyle = css(st.warm ? PRINT.gold : PRINT.foam, 0.55 * st.b * fade)
    const size = 0.6 + st.b * 1.1 * fade
    g.fillRect(x - size / 2, y - size / 2, size, size)
  }
  g.restore()
}

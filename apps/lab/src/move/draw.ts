// Prepares the zoom's stages for film.ts: every position comes from the engine, resampled here at
// any stage time, plus where the labels go. Colours and label sizes are decoration, not results.
//
// Coordinates: each stage has its own basis (e1, e2 across its natural plane, n out of it), in
// metres, relative to an anchor track.

import type { ZoomStage } from '@gravity/engine'
import { blackbody } from '../lib/color.ts'
import { PRINT, type Rgb, mixInk } from '../lib/ink2d.ts'
import { STAR_T, inkOf } from './shots.ts'

type V3 = [number, number, number]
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
  return { s, n, t0: s.t[0]!, t1: s.t[n - 1]!, tracks, centre, focus, basis: [e1, e2, nrm], um: s.unit_m, look }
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

export interface Label {
  x: number
  y: number
  text: string
  rank: number
  ink: Rgb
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

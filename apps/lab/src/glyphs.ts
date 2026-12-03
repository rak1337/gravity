// One small living picture per lab, drawn inside its node on the landing, in the ink of the night
// prints: flat stepped bands, pen lines, hatching. Each draws centred on the origin, already clipped
// to its circle, at radius r. They are pictures of the idea only: no number here is a result, so none
// is shown.
import { COLD, FIRE, PRINT, hatch, inkOrb, inkSpark } from './lib/ink2d.ts'

export type Rgb = readonly [number, number, number]
export interface Inks {
  base: Rgb
  mid: Rgb
  cool: Rgb
  warm: Rgb
}
export const css = (c: Rgb, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`

type Glyph = (g: CanvasRenderingContext2D, t: number, r: number, k: Inks) => void

const TAU = Math.PI * 2
const frac = (x: number) => x - Math.floor(x)
/** A clock hand's motion: it holds, then steps. */
const tick = (s: number) => Math.floor(s) + Math.min(1, frac(s) * 5) ** 0.5

function dot(g: CanvasRenderingContext2D, x: number, y: number, rad: number, fill: string | CanvasGradient) {
  g.fillStyle = fill
  g.beginPath()
  g.arc(x, y, rad, 0, TAU)
  g.fill()
}

function hand(g: CanvasRenderingContext2D, a: number, len: number, stroke: string, w: number) {
  g.strokeStyle = stroke
  g.lineWidth = w
  g.lineCap = 'round'
  g.beginPath()
  g.moveTo(0, 0)
  g.lineTo(Math.cos(a - Math.PI / 2) * len, Math.sin(a - Math.PI / 2) * len)
  g.stroke()
}

// Seeded points in the unit disc, for the cosmos.
const GALAXIES = Array.from({ length: 22 }, (_, i) => {
  const a = frac(Math.sin(i * 78.233) * 43758.5453) * TAU
  const d = Math.sqrt(frac(Math.sin(i * 12.9898) * 24634.6345))
  return [Math.cos(a) * d, Math.sin(a) * d] as const
})

const P = PRINT
const PEN = 'rgba(4,7,22,0.85)'

/** A line drawn as ink: a dark pen stroke under a coloured one, so it sits on the print. */
function inked(g: CanvasRenderingContext2D, path: () => void, ink: string, w: number) {
  g.lineCap = 'round'
  g.lineJoin = 'round'
  g.strokeStyle = PEN
  g.lineWidth = w + 2
  g.beginPath()
  path()
  g.stroke()
  g.strokeStyle = ink
  g.lineWidth = w
  g.beginPath()
  path()
  g.stroke()
}

export const GLYPHS: Record<string, Glyph> = {
  // Two hands on one dial: the far-away clock, and one deeper in a well that falls behind it.
  atlas(g, t, r) {
    inkOrb(g, 0, 0, r * 0.92, [P.navy, P.indigo, [30, 52, 150], P.cobalt], -0.5, -0.6, 0.9)
    // the slow arc a deep clock loses, inked in fire bands
    for (let i = 0; i < 3; i++) {
      g.strokeStyle = css(FIRE[2 + i] ?? P.gold, 0.85)
      g.lineWidth = r * 0.06
      g.beginPath()
      g.arc(0, 0, r * (0.84 - i * 0.08), Math.PI * 0.15, Math.PI * (0.55 + i * 0.12))
      g.stroke()
    }
    g.lineWidth = 1.2
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU
      const r0 = i % 3 ? r * 0.72 : r * 0.6
      g.strokeStyle = css(P.foam, i % 3 ? 0.5 : 0.95)
      g.beginPath()
      g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0)
      g.lineTo(Math.cos(a) * r * 0.8, Math.sin(a) * r * 0.8)
      g.stroke()
    }
    hand(g, (tick(t * 1.4) / 12) * TAU, r * 0.7, css(P.foam), 1.6)
    hand(g, (tick(t * 1.4 * 0.72) / 12) * TAU, r * 0.5, css(P.gold), 2.4)
    dot(g, 0, 0, 2.6, css(P.gold))
  },

  // A light clock carried to the right: the photon's track, seen from outside, is a zigzag.
  speed(g, t, r) {
    // speed lines behind, as the prints draw motion
    for (let i = 0; i < 6; i++) {
      const y = (i / 5 - 0.5) * r * 1.5
      const len = r * (0.5 + frac(i * 0.618) * 0.6)
      const x = -r + frac(t * 0.6 + i * 0.37) * r * 0.4
      g.strokeStyle = css(COLD[2 + (i % 3)]!, 0.35)
      g.lineWidth = 1
      g.beginPath()
      g.moveTo(x, y)
      g.lineTo(x + len, y)
      g.stroke()
    }
    const h = r * 0.5
    const p = t * 0.9
    const tri = (q: number) => h * (1 - 4 * Math.abs(frac(q) - 0.5))
    const steps = [P.violet, P.magenta, P.vermilion, P.gold] as const
    for (let k = 0; k < 4; k++) {
      inked(
        g,
        () => {
          for (let s = 0; s <= 10; s++) {
            const u = ((k + s / 10) / 4) * 1.6
            const x = r * 0.15 - (1.6 - u) * r * 0.8
            const y = tri(p - (1.6 - u))
            if (s === 0) g.moveTo(x, y)
            else g.lineTo(x, y)
          }
        },
        css(steps[k]!, 0.4 + k * 0.2),
        1.6,
      )
    }
    for (const y of [-h - 4, h + 4]) inked(g, () => (g.moveTo(-r * 0.08, y), g.lineTo(r * 0.38, y)), css(P.azure), 2.4)
    inkSpark(g, r * 0.15, tri(p), 2.4, P.gold)
  },

  // A spacetime diagram: one twin stays home, the other goes out and back, and arrives younger.
  journey(g, t, r) {
    const x0 = -r * 0.25
    const y0 = r * 0.75
    // the light cone, hatched
    g.save()
    g.beginPath()
    g.moveTo(x0 - r * 1.2, y0 - r * 1.2)
    g.lineTo(x0, y0)
    g.lineTo(x0 + r * 1.2, y0 - r * 1.2)
    g.closePath()
    g.fillStyle = css(P.indigo, 0.55)
    g.fill()
    g.clip()
    hatch(g, x0, 0, r * 2, -0.8, 4, P.azure, 0.28)
    g.restore()
    g.strokeStyle = css(P.azure, 0.7)
    g.lineWidth = 1
    g.beginPath()
    g.moveTo(x0 - r, y0 - r)
    g.lineTo(x0, y0)
    g.lineTo(x0 + r, y0 - r)
    g.stroke()
    inked(g, () => (g.moveTo(x0, y0), g.lineTo(x0, -y0)), css(P.foam, 0.85), 1.4)
    const u = frac(t * 0.16)
    const at = (v: number): [number, number] => [x0 + r * 0.62 * Math.sin(Math.PI * v), y0 - 2 * y0 * v]
    const path = (end: number) => () => {
      for (let s = 0; s <= 30; s++) {
        const [x, y] = at((s / 30) * end)
        if (s === 0) g.moveTo(x, y)
        else g.lineTo(x, y)
      }
    }
    g.strokeStyle = css(P.magenta, 0.35)
    g.lineWidth = 1.4
    g.beginPath()
    path(1)()
    g.stroke()
    inked(g, path(u), css(P.gold), 2)
    const [hx, hy] = at(u)
    inkSpark(g, x0, hy, 2, P.teal)
    inkSpark(g, hx, hy, 2.4, P.gold)
  },

  // An embedding of the well: space sags around a mass, and a clock at the bottom runs slow.
  gravity(g, t, r) {
    // contour bands deepening toward the mass, cold at the rim and violet in the throat
    const bands = [P.navy, P.indigo, [58, 44, 150], P.violet, P.magenta] as const
    for (let i = 0; i < bands.length; i++) {
      const q = i / bands.length
      g.fillStyle = css(bands[i]!)
      g.beginPath()
      g.ellipse(0, r * 0.3 * q, r * (1.05 - q * 0.85), r * (0.55 - q * 0.42), 0, 0, TAU)
      g.fill()
      g.strokeStyle = PEN
      g.lineWidth = 1
      g.stroke()
    }
    g.lineWidth = 1
    for (let j = -3; j <= 3; j++) {
      const y0 = j * r * 0.24 - r * 0.12
      const depth = r * 0.42 * (1 - Math.abs(j) / 4.2)
      g.strokeStyle = css(P.foam, 0.18 + 0.4 * (1 - Math.abs(j) / 3))
      g.beginPath()
      for (let s = 0; s <= 32; s++) {
        const x = -r + (2 * r * s) / 32
        const y = y0 + depth * Math.exp(-((x / (r * 0.38)) ** 2))
        if (s === 0) g.moveTo(x, y)
        else g.lineTo(x, y)
      }
      g.stroke()
    }
    const beat = 0.5 + 0.5 * Math.cos(t * 1.6)
    inkSpark(g, 0, r * 0.3, 2.2 + beat * 1.2, P.gold, 0.6 + 0.4 * beat)
  },

  // A spinning hole: a dark shadow, a bright ring, and a tilted disk inked in fire bands.
  hole(g, t, r) {
    const rx = r * 0.95
    const ry = r * 0.26
    const disk = (front: boolean) => {
      for (let i = 0; i < 5; i++) {
        const q = i / 5
        g.strokeStyle = css(FIRE[4 - i] ?? P.plum, front ? 0.95 : 0.6)
        g.lineWidth = r * 0.09
        g.beginPath()
        g.ellipse(0, 0, rx * (1 - q * 0.38), ry * (1 - q * 0.38), 0, front ? 0 : Math.PI, front ? Math.PI : TAU)
        g.stroke()
      }
      // clumps riding the disk, brighter on the side coming at us
      for (let i = 0; i < 10; i++) {
        const a = t * 0.7 + (i / 10) * TAU
        const s = Math.sin(a)
        if (front !== s > 0) continue
        const beam = 0.3 + 0.7 * (0.5 - 0.5 * Math.cos(a))
        dot(g, Math.cos(a) * rx * (0.66 + 0.3 * frac(i * 0.618)), s * ry * 0.8, 1.3, css(P.foam, beam * 0.8))
      }
    }
    disk(false)
    dot(g, 0, 0, r * 0.44, css(P.gold, 0.9))
    dot(g, 0, 0, r * 0.4, css(k0))
    disk(true)
  },

  // Falling in: space flows inward, and whatever rides it crosses the horizon and does not come back.
  horizon(g, t, r) {
    const h = r * 0.3
    for (let i = 0; i < 5; i++) {
      const s = frac(t * 0.22 + i / 5)
      const rad = h + (r - h) * (1 - s)
      g.strokeStyle = css(COLD[1 + (i % 4)]!, 0.7 * Math.sin(Math.PI * s))
      g.lineWidth = 2
      g.beginPath()
      g.arc(0, 0, rad, 0, TAU)
      g.stroke()
    }
    dot(g, 0, 0, h + 3, css(P.teal, 0.85))
    dot(g, 0, 0, h, css(k0))
    const s = frac(t * 0.3)
    const rad = h + (r * 0.92 - h) * (1 - s * s)
    const a = -0.7
    inkSpark(g, Math.cos(a) * rad, Math.sin(a) * rad, 2.3, P.gold, 1 - s * 0.7)
  },

  // A satellite on its orbit around the Earth.
  earth(g, t, r) {
    const tilt = -0.35
    const rx = r * 0.82
    const ry = r * 0.3
    const a = t * 0.8
    const back = Math.sin(a) < 0
    const sat = () => {
      const x = Math.cos(a) * rx
      const y = Math.sin(a) * ry
      inkSpark(g, x * Math.cos(tilt) - y * Math.sin(tilt), x * Math.sin(tilt) + y * Math.cos(tilt), 2.2, P.gold)
    }
    const ring = (from: number, to: number) => {
      g.save()
      g.rotate(tilt)
      g.strokeStyle = css(P.foam, 0.6)
      g.lineWidth = 1.2
      g.beginPath()
      g.ellipse(0, 0, rx, ry, 0, from, to)
      g.stroke()
      g.restore()
    }
    ring(Math.PI, TAU)
    if (back) sat()
    inkOrb(g, 0, 0, r * 0.36, [P.navy, P.cobalt, P.azure, P.teal, P.foam], -0.6, -0.6)
    ring(0, Math.PI)
    if (!back) sat()
  },

  // Galaxies carried apart by expanding space, reddening with distance.
  cosmos(g, t, r) {
    for (let c = 0; c < 2; c++) {
      const p = frac(t * 0.1 + c / 2)
      const scale = 0.2 + 1.1 * p
      const life = Math.sin(Math.PI * p)
      for (const [x, y] of GALAXIES) {
        const d = Math.min(1, Math.hypot(x, y) * scale)
        const ink = d > 0.7 ? P.magenta : d > 0.5 ? P.vermilion : d > 0.3 ? P.teal : P.azure
        const px = x * scale * r
        const py = y * scale * r
        const sz = 1.2 + 0.9 * (1 - d)
        g.fillStyle = css(ink, life * 0.35)
        g.beginPath()
        g.ellipse(px, py, sz * 2.4, sz * 1.1, x * 3, 0, TAU)
        g.fill()
        dot(g, px, py, sz * 0.8, css(P.foam, life * 0.9))
      }
    }
  },

  // The chirp of two holes spiralling together: faster and louder, then quiet.
  frontiers(g, t, r) {
    const p = frac(t * 0.12)
    const wave = (amp: number) => () => {
      for (let s = 0; s <= 90; s++) {
        const u = s / 90
        const v = Math.min(1, u + p * 0.25)
        const env = v < 0.82 ? 0.25 + (v / 0.82) ** 3 : Math.exp(-(v - 0.82) * 24) * 1.25
        const phase = TAU * (2.2 * v + 9 * v ** 4) - t * 2
        const x = -r + 2 * r * u
        const y = r * 0.42 * amp * Math.min(1, env) * Math.sin(phase)
        if (s === 0) g.moveTo(x, y)
        else g.lineTo(x, y)
      }
    }
    // the wave echoed in stepped inks, as the prints double their lines
    g.lineWidth = 1
    for (const [amp, ink] of [[1.5, P.violet], [1.25, P.magenta]] as const) {
      g.strokeStyle = css(ink, 0.45)
      g.beginPath()
      wave(amp)()
      g.stroke()
    }
    inked(g, wave(1), css(P.vermilion), 1.8)
    g.strokeStyle = css(P.gold, 0.9)
    g.lineWidth = 0.8
    g.beginPath()
    wave(1)()
    g.stroke()
  },

  // A sweep being drawn on its axes: the workbench's own picture.
  bench(g, t, r) {
    const L = -r * 0.6
    const B = r * 0.5
    const u = Math.min(1, frac(t * 0.2) * 1.3)
    const f = (x: number) => B - r * 1.0 * (1 - Math.exp(-3 * x))
    // the area under the sweep, hatched
    g.save()
    g.beginPath()
    g.moveTo(L, B)
    for (let s = 0; s <= 30; s++) {
      const x = (s / 30) * u
      g.lineTo(L + x * r * 1.25, f(x))
    }
    g.lineTo(L + u * r * 1.25, B)
    g.closePath()
    g.fillStyle = css(P.indigo, 0.6)
    g.fill()
    g.clip()
    hatch(g, 0, 0, r * 1.5, 0.9, 3.5, P.teal, 0.45)
    g.restore()
    g.strokeStyle = css(P.foam, 0.7)
    g.lineWidth = 1.2
    g.beginPath()
    g.moveTo(L, -r * 0.6)
    g.lineTo(L, B)
    g.lineTo(r * 0.7, B)
    g.stroke()
    for (let i = 1; i < 4; i++) dot(g, L + i * r * 0.33, B + 4, 1, css(P.foam, 0.7))
    inked(
      g,
      () => {
        for (let s = 0; s <= 30; s++) {
          const x = (s / 30) * u
          const px = L + x * r * 1.25
          if (s === 0) g.moveTo(px, f(x))
          else g.lineTo(px, f(x))
        }
      },
      css(P.gold),
      1.8,
    )
    inkSpark(g, L + u * r * 1.25, f(u), 2.2, P.gold)
  },
}

const k0: Rgb = [0, 0, 0]

// One small living picture per lab, drawn inside its node on the landing. Each draws centred on the
// origin, already clipped to its circle, at radius r. They are pictures of the idea only: no number
// here is a result, so none is shown.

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

export const GLYPHS: Record<string, Glyph> = {
  // Two hands on one dial: the far-away clock, and one deeper in a well that falls behind it.
  atlas(g, t, r, k) {
    g.lineWidth = 1
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU
      const r0 = i % 3 ? r * 0.8 : r * 0.68
      g.strokeStyle = css(k.mid, i % 3 ? 0.35 : 0.7)
      g.beginPath()
      g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0)
      g.lineTo(Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9)
      g.stroke()
    }
    hand(g, (tick(t * 1.4) / 12) * TAU, r * 0.74, css(k.cool, 0.9), 1.4)
    hand(g, (tick(t * 1.4 * 0.72) / 12) * TAU, r * 0.52, css(k.warm), 2)
    dot(g, 0, 0, 2, css(k.warm))
  },

  // A light clock carried to the right: the photon's track, seen from outside, is a zigzag.
  speed(g, t, r, k) {
    const h = r * 0.5
    const p = t * 0.9
    const tri = (q: number) => h * (1 - 4 * Math.abs(frac(q) - 0.5))
    g.lineWidth = 1.2
    g.beginPath()
    for (let s = 0; s <= 40; s++) {
      const u = (s / 40) * 1.6
      const x = r * 0.15 - u * r * 0.8
      const y = tri(p - u)
      if (s === 0) g.moveTo(x, y)
      else g.lineTo(x, y)
    }
    const fade = g.createLinearGradient(r * 0.15, 0, -r, 0)
    fade.addColorStop(0, css(k.warm, 0.8))
    fade.addColorStop(1, css(k.warm, 0))
    g.strokeStyle = fade
    g.stroke()
    g.strokeStyle = css(k.cool, 0.85)
    g.lineWidth = 2
    g.lineCap = 'round'
    for (const y of [-h - 3, h + 3]) {
      g.beginPath()
      g.moveTo(-r * 0.05, y)
      g.lineTo(r * 0.35, y)
      g.stroke()
    }
    dot(g, r * 0.15, tri(p), 2.4, css(k.warm))
  },

  // A spacetime diagram: one twin stays home, the other goes out and back, and arrives younger.
  journey(g, t, r, k) {
    const x0 = -r * 0.25
    const y0 = r * 0.75
    g.lineWidth = 1
    g.setLineDash([2, 3])
    g.strokeStyle = css(k.mid, 0.35)
    g.beginPath()
    g.moveTo(x0 - r, y0 - r)
    g.lineTo(x0, y0)
    g.lineTo(x0 + r, y0 - r)
    g.stroke()
    g.setLineDash([])
    g.strokeStyle = css(k.mid, 0.6)
    g.beginPath()
    g.moveTo(x0, y0)
    g.lineTo(x0, -y0)
    g.stroke()
    const u = frac(t * 0.16)
    const at = (v: number): [number, number] => [x0 + r * 0.62 * Math.sin(Math.PI * v), y0 - 2 * y0 * v]
    g.lineWidth = 1.6
    g.strokeStyle = css(k.warm, 0.25)
    g.beginPath()
    for (let s = 0; s <= 30; s++) {
      const [x, y] = at(s / 30)
      if (s === 0) g.moveTo(x, y)
      else g.lineTo(x, y)
    }
    g.stroke()
    g.strokeStyle = css(k.warm, 0.9)
    g.beginPath()
    for (let s = 0; s <= 30; s++) {
      const [x, y] = at((s / 30) * u)
      if (s === 0) g.moveTo(x, y)
      else g.lineTo(x, y)
    }
    g.stroke()
    const [hx, hy] = at(u)
    dot(g, x0, hy, 2, css(k.cool))
    dot(g, hx, hy, 2.4, css(k.warm))
  },

  // An embedding of the well: space sags around a mass, and a clock at the bottom runs slow.
  gravity(g, t, r, k) {
    g.lineWidth = 1
    for (let j = -3; j <= 3; j++) {
      const y0 = j * r * 0.24 - r * 0.12
      const depth = r * 0.42 * (1 - Math.abs(j) / 4.2)
      g.strokeStyle = css(k.mid, 0.2 + 0.4 * (1 - Math.abs(j) / 3))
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
    dot(g, 0, r * 0.3, 2.2 + beat * 1.2, css(k.warm, 0.6 + 0.4 * beat))
  },

  // A spinning hole: a dark shadow, a bright ring, and a tilted disk, brighter on the side moving at us.
  hole(g, t, r, k) {
    const rx = r * 0.9
    const ry = r * 0.24
    const spots = (front: boolean) => {
      for (let i = 0; i < 16; i++) {
        const a = t * 0.7 + (i / 16) * TAU
        const s = Math.sin(a)
        if (front !== s > 0) continue
        const beam = 0.25 + 0.75 * (0.5 - 0.5 * Math.cos(a))
        dot(g, Math.cos(a) * rx * (0.62 + 0.38 * frac(i * 0.618)), s * ry, 1.3, css(k.warm, beam * 0.85))
      }
    }
    g.lineWidth = 1
    g.strokeStyle = css(k.warm, 0.25)
    g.beginPath()
    g.ellipse(0, 0, rx, ry, 0, Math.PI, TAU)
    g.stroke()
    spots(false)
    dot(g, 0, 0, r * 0.4, css(k.base))
    g.strokeStyle = css(k.warm, 0.85)
    g.lineWidth = 1.4
    g.beginPath()
    g.arc(0, 0, r * 0.42, 0, TAU)
    g.stroke()
    g.lineWidth = 1
    g.strokeStyle = css(k.warm, 0.35)
    g.beginPath()
    g.ellipse(0, 0, rx, ry, 0, 0, Math.PI)
    g.stroke()
    spots(true)
  },

  // Falling in: space flows inward, and whatever rides it crosses the horizon and does not come back.
  horizon(g, t, r, k) {
    const h = r * 0.3
    for (let i = 0; i < 4; i++) {
      const s = frac(t * 0.22 + i / 4)
      const rad = h + (r - h) * (1 - s)
      g.strokeStyle = css(k.mid, 0.45 * Math.sin(Math.PI * s))
      g.lineWidth = 1
      g.beginPath()
      g.arc(0, 0, rad, 0, TAU)
      g.stroke()
    }
    dot(g, 0, 0, h, css(k.base))
    g.strokeStyle = css(k.cool, 0.7)
    g.lineWidth = 1.2
    g.beginPath()
    g.arc(0, 0, h, 0, TAU)
    g.stroke()
    const s = frac(t * 0.3)
    const rad = h + (r * 0.92 - h) * (1 - s * s)
    const a = -0.7
    dot(g, Math.cos(a) * rad, Math.sin(a) * rad, 2.3, css(k.warm, 1 - s * 0.7))
  },

  // A satellite on its orbit around the Earth.
  earth(g, t, r, k) {
    const tilt = -0.35
    const rx = r * 0.8
    const ry = r * 0.3
    const a = t * 0.8
    const back = Math.sin(a) < 0
    const sat = () => {
      const x = Math.cos(a) * rx
      const y = Math.sin(a) * ry
      dot(g, x * Math.cos(tilt) - y * Math.sin(tilt), x * Math.sin(tilt) + y * Math.cos(tilt), 2.4, css(k.warm))
    }
    g.save()
    g.rotate(tilt)
    g.lineWidth = 1
    g.strokeStyle = css(k.mid, 0.4)
    g.beginPath()
    g.ellipse(0, 0, rx, ry, 0, Math.PI, TAU)
    g.stroke()
    g.restore()
    if (back) sat()
    const pg = g.createRadialGradient(-r * 0.1, -r * 0.1, 1, 0, 0, r * 0.3)
    pg.addColorStop(0, css(k.cool, 0.9))
    pg.addColorStop(1, css(k.mid, 0.35))
    dot(g, 0, 0, r * 0.3, pg)
    g.save()
    g.rotate(tilt)
    g.strokeStyle = css(k.mid, 0.6)
    g.beginPath()
    g.ellipse(0, 0, rx, ry, 0, 0, Math.PI)
    g.stroke()
    g.restore()
    if (!back) sat()
  },

  // Galaxies carried apart by expanding space, reddening with distance.
  cosmos(g, t, r, k) {
    for (let c = 0; c < 2; c++) {
      const p = frac(t * 0.1 + c / 2)
      const scale = 0.2 + 1.1 * p
      const life = Math.sin(Math.PI * p)
      for (const [x, y] of GALAXIES) {
        const d = Math.hypot(x, y) * scale
        const col = d > 0.55 ? k.warm : k.cool
        dot(g, x * scale * r, y * scale * r, 1.1 + 0.6 * (1 - d), css(col, life * 0.85))
      }
    }
  },

  // The chirp of two holes spiralling together: faster and louder, then quiet.
  frontiers(g, t, r, k) {
    const p = frac(t * 0.12)
    g.lineWidth = 1.5
    const line = g.createLinearGradient(-r, 0, r, 0)
    line.addColorStop(0, css(k.cool, 0.25))
    line.addColorStop(0.75, css(k.warm, 0.95))
    line.addColorStop(1, css(k.warm, 0.4))
    g.strokeStyle = line
    g.beginPath()
    for (let s = 0; s <= 90; s++) {
      const u = s / 90
      const v = Math.min(1, u + p * 0.25)
      const env = v < 0.82 ? 0.25 + (v / 0.82) ** 3 : Math.exp(-(v - 0.82) * 24) * 1.25
      const phase = TAU * (2.2 * v + 9 * v ** 4) - t * 2
      const x = -r + 2 * r * u
      const y = r * 0.42 * Math.min(1, env) * Math.sin(phase)
      if (s === 0) g.moveTo(x, y)
      else g.lineTo(x, y)
    }
    g.stroke()
  },

  // A sweep being drawn on its axes: the workbench's own picture.
  bench(g, t, r, k) {
    const L = -r * 0.6
    const B = r * 0.5
    g.strokeStyle = css(k.mid, 0.55)
    g.lineWidth = 1
    g.beginPath()
    g.moveTo(L, -r * 0.6)
    g.lineTo(L, B)
    g.lineTo(r * 0.7, B)
    g.stroke()
    for (let i = 1; i < 4; i++) dot(g, L + i * r * 0.33, B + 4, 0.9, css(k.mid, 0.6))
    const u = Math.min(1, frac(t * 0.2) * 1.3)
    const f = (x: number) => B - r * 1.0 * (1 - Math.exp(-3 * x))
    g.strokeStyle = css(k.warm, 0.9)
    g.lineWidth = 1.5
    g.beginPath()
    for (let s = 0; s <= 30; s++) {
      const x = (s / 30) * u
      const px = L + x * r * 1.25
      if (s === 0) g.moveTo(px, f(x))
      else g.lineTo(px, f(x))
    }
    g.stroke()
    dot(g, L + u * r * 1.25, f(u), 2.2, css(k.warm))
  },
}

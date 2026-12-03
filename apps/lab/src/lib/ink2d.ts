// Ink for canvas drawings: the same night-print look as the WebGL sky, for 2D pictures. Bodies are
// flat stepped bands lit from one side with a dark pen line at every step, glows are stepped rings
// rather than soft gradients, and shading is hatched. Decoration only: none of this is physics.
export type Rgb = readonly [number, number, number]
const css = (c: Rgb, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`

/** The print's inks: a cold family and a fire family, over a navy night. */
export const PRINT = {
  night: [4, 7, 22],
  navy: [12, 20, 58],
  indigo: [26, 36, 120],
  cobalt: [38, 82, 214],
  azure: [74, 150, 255],
  teal: [44, 184, 200],
  foam: [204, 244, 236],
  plum: [46, 12, 56],
  violet: [124, 64, 186],
  magenta: [228, 56, 112],
  vermilion: [255, 98, 46],
  gold: [255, 204, 92],
} as const satisfies Record<string, Rgb>

export const COLD: readonly Rgb[] = [PRINT.navy, PRINT.indigo, PRINT.cobalt, PRINT.azure, PRINT.teal, PRINT.foam]
export const FIRE: readonly Rgb[] = [PRINT.plum, PRINT.violet, PRINT.magenta, PRINT.vermilion, PRINT.gold]
/** The dark of an unlit body, stepped. */
export const DUSK: readonly Rgb[] = [PRINT.night, [8, 13, 38], PRINT.navy, [20, 30, 82]]

const TAU = Math.PI * 2
const PEN = css(PRINT.night, 0.85)

/** Mix two inks, u from 0 to 1. */
export const mixInk = (a: Rgb, b: Rgb, u: number): Rgb => [
  Math.round(a[0] + (b[0] - a[0]) * u),
  Math.round(a[1] + (b[1] - a[1]) * u),
  Math.round(a[2] + (b[2] - a[2]) * u),
]

/**
 * A body in flat bands: each band a disc pulled toward the light, the outermost the darkest, so the
 * sphere reads by its steps the way a print shades a moon. (lx, ly) is the light, roughly unit.
 */
export function inkOrb(g: CanvasRenderingContext2D, x: number, y: number, r: number, bands: readonly Rgb[], lx = -0.6, ly = -0.7, alpha = 1, pen = true) {
  const n = bands.length
  g.save()
  g.globalAlpha *= alpha
  for (let i = 0; i < n; i++) {
    const q = i / n
    const rr = r * (1 - q * 0.82)
    const ox = lx * r * q * 0.62
    const oy = ly * r * q * 0.62
    g.fillStyle = css(bands[i]!)
    g.beginPath()
    g.arc(x + ox, y + oy, rr, 0, TAU)
    g.fill()
    if (pen && i > 0) {
      g.strokeStyle = PEN
      g.lineWidth = Math.max(0.6, r * 0.018)
      g.stroke()
    }
  }
  if (pen) {
    g.strokeStyle = PEN
    g.lineWidth = Math.max(0.8, r * 0.03)
    g.beginPath()
    g.arc(x, y, r, 0, TAU)
    g.stroke()
  }
  g.restore()
}

/** A glow as stepped rings of one ink, each a little fainter, with a thin line where they step. */
export function inkHalo(g: CanvasRenderingContext2D, x: number, y: number, r0: number, r1: number, ink: Rgb, strength = 0.2, steps = 5) {
  g.save()
  for (let i = 0; i < steps; i++) {
    const q = i / steps
    const rr = r1 - (r1 - r0) * q
    const a = strength * (0.18 + 0.82 * q) / steps * 2.2
    g.fillStyle = css(ink, a)
    g.beginPath()
    g.arc(x, y, rr, 0, TAU)
    g.fill()
    g.strokeStyle = css(ink, a * 1.6)
    g.lineWidth = 0.8
    g.stroke()
  }
  g.restore()
}

/** Parallel pen lines across the current clip, at angle a, every gap pixels. */
export function hatch(g: CanvasRenderingContext2D, x: number, y: number, r: number, a: number, gap: number, ink: Rgb, alpha = 0.3, w = 0.8) {
  const c = Math.cos(a)
  const s = Math.sin(a)
  g.save()
  g.strokeStyle = css(ink, alpha)
  g.lineWidth = w
  g.beginPath()
  for (let d = -r; d <= r; d += gap) {
    const h = Math.sqrt(Math.max(0, r * r - d * d))
    g.moveTo(x - s * d - c * h, y + c * d - s * h)
    g.lineTo(x - s * d + c * h, y + c * d + s * h)
  }
  g.stroke()
  g.restore()
}

/** A point of light as a stepped star: a hard core, two inked rings, nothing soft. */
export function inkSpark(g: CanvasRenderingContext2D, x: number, y: number, r: number, ink: Rgb, alpha = 1) {
  g.save()
  g.globalAlpha *= alpha
  g.fillStyle = css(ink, 0.16)
  g.beginPath()
  g.arc(x, y, r * 2.4, 0, TAU)
  g.fill()
  g.fillStyle = css(ink, 0.4)
  g.beginPath()
  g.arc(x, y, r * 1.5, 0, TAU)
  g.fill()
  g.fillStyle = css(mixInk(ink, PRINT.foam, 0.6))
  g.beginPath()
  g.arc(x, y, r, 0, TAU)
  g.fill()
  g.restore()
}

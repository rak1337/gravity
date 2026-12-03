// The lab's colour language, in the night prints' inks, plus physically based colours for Doppler-shifted light.

export const INK = {
  slow: '#ec4378', // clock runs slow / redshift: magenta ink
  fast: '#4a96ff', // clock runs fast / blueshift: azure ink
  gold: '#ffcc5c', // proper time, the traveller's clock: gold ink
  light: '#ccf4ec', // light, null rays, light cones: foam
  grav: '#a070e6', // gravity term: violet ink
  motion: '#2cb8c8', // motion term: teal ink
  muted: 'rgba(226, 240, 238, 0.5)',
  ink: '#e2f0ee',
}

/** Approximate sRGB of a blackbody at temperature T (K), normalised to max channel 1. */
export function blackbody(T: number): [number, number, number] {
  // Tanner Helland's fit, extended a little at both ends and clamped.
  const t = Math.min(40000, Math.max(1000, T)) / 100
  let r: number
  let g: number
  let b: number
  if (t <= 66) {
    r = 255
    g = 99.4708025861 * Math.log(t) - 161.1195681661
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307
  } else {
    r = 329.698727446 * (t - 60) ** -0.1332047592
    g = 288.1221695283 * (t - 60) ** -0.0755148492
    b = 255
  }
  const c = (v: number) => Math.min(1, Math.max(0, v / 255))
  return [c(r), c(g), c(b)]
}

export const rgb = ([r, g, b]: [number, number, number], a = 1) =>
  `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${a})`

/** A sequential ramp from deep violet through ember to pale gold, for magnitudes. */
export function ember(u: number): [number, number, number] {
  const s = Math.min(1, Math.max(0, u))
  const stops: [number, number, number][] = [
    [0.09, 0.07, 0.2],
    [0.42, 0.13, 0.42],
    [0.85, 0.3, 0.3],
    [0.98, 0.62, 0.3],
    [1.0, 0.92, 0.72],
  ]
  const x = s * (stops.length - 1)
  const i = Math.min(stops.length - 2, Math.floor(x))
  const f = x - i
  const a = stops[i]!
  const b = stops[i + 1]!
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]
}

// A deterministic star catalogue on the sphere, for the relativistic sky renderers.

export interface Star {
  x: number
  y: number
  z: number
  /** Surface temperature, K. */
  T: number
  /** Relative brightness at rest, 0..1. */
  b: number
}

export function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function stars(n: number, seed = 7): Star[] {
  const r = rng(seed)
  const out: Star[] = []
  for (let i = 0; i < n; i++) {
    const z = 2 * r() - 1
    const p = 2 * Math.PI * r()
    const s = Math.sqrt(1 - z * z)
    // Mostly cool stars, a few hot ones, roughly like a magnitude-limited sky.
    const u = r()
    const T = u < 0.55 ? 3200 + 2500 * r() : u < 0.85 ? 5200 + 2500 * r() : u < 0.97 ? 7500 + 4000 * r() : 12000 + 20000 * r()
    const b = Math.min(1, 0.04 + 0.96 * r() ** 6)
    out.push({ x: s * Math.cos(p), y: s * Math.sin(p), z, T, b })
  }
  return out
}

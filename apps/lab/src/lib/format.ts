// Number formatting for physics: scientific notation with real superscripts, and durations
// and lengths in the unit a person would choose.

const SUP: Record<string, string> = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' }
export const sup = (n: number | string) => String(n).replace(/[-0-9]/g, (c) => SUP[c] ?? c)

/** 3.86 × 10⁻⁵, or a plain number when it reads better. */
export function sci(x: number, digits = 3): string {
  if (!Number.isFinite(x)) return Number.isNaN(x) ? '—' : x > 0 ? '∞' : '−∞'
  if (x === 0) return '0'
  const a = Math.abs(x)
  if (a >= 1e-3 && a < 1e5) {
    const d = Math.max(0, digits - 1 - Math.floor(Math.log10(a)))
    return minus(x.toFixed(Math.min(d, 12)))
  }
  const e = Math.floor(Math.log10(a))
  let m = x / 10 ** e
  if (Math.abs(Number(m.toFixed(digits - 1))) >= 10) {
    m /= 10
    return `${minus(m.toFixed(digits - 1))} × 10${sup(e + 1)}`
  }
  return `${minus(m.toFixed(digits - 1))} × 10${sup(e)}`
}

const minus = (s: string) => s.replace('-', '−')

/** Fixed digits with a real minus sign. */
export const fix = (x: number, d = 3) => (Number.isFinite(x) ? minus(x.toFixed(d)) : '—')

/** Signed scientific, always showing + or −. */
export const signed = (x: number, digits = 3) => (x > 0 ? '+' : '') + sci(x, digits)

const UNITS: [number, string][] = [
  [1e-15, 'fs'],
  [1e-12, 'ps'],
  [1e-9, 'ns'],
  [1e-6, 'µs'],
  [1e-3, 'ms'],
  [1, 's'],
  [60, 'min'],
  [3600, 'h'],
  [86400, 'days'],
  [365.25 * 86400, 'years'],
  [1e3 * 365.25 * 86400, 'kyr'],
  [1e6 * 365.25 * 86400, 'Myr'],
  [1e9 * 365.25 * 86400, 'Gyr'],
]

/** A duration in seconds as e.g. "38.6 µs", "4.2 years", "1.3 × 10⁻²⁰ fs". */
export function duration(s: number, digits = 3): string {
  if (!Number.isFinite(s)) return '—'
  if (s === 0) return '0 s'
  const a = Math.abs(s)
  let u = UNITS[0]!
  for (const x of UNITS) if (a >= x[0] * 0.9999) u = x
  const v = s / u[0]
  if (Math.abs(v) < 1e-3 || Math.abs(v) >= 1e5) return `${sci(v, digits)} ${u[1]}`
  return `${sci(v, digits)} ${u[1]}`
}

const LEN: [number, string][] = [
  [1e-3, 'mm'],
  [1e-2, 'cm'],
  [1, 'm'],
  [1e3, 'km'],
  [1.495978707e11, 'AU'],
  [9.4607304725808e15, 'ly'],
  [3.0856775814913673e22, 'Mpc'],
]
export function length(m: number, digits = 3): string {
  if (!Number.isFinite(m)) return '—'
  const a = Math.abs(m)
  let u = LEN[0]!
  for (const x of LEN) if (a >= x[0]) u = x
  return `${sci(m / u[0], digits)} ${u[1]}`
}

export function speed(mps: number): string {
  const a = Math.abs(mps)
  if (a < 1000) return `${sci(mps, 3)} m/s`
  if (a < 1e7) return `${sci(mps / 1000, 3)} km/s`
  return `${sci(mps / 299792458, 4)} c`
}

/** "while the reference clock ticks 1 year, this one ticks …": readable ratio of two rates. */
export function perYear(rate: number): string {
  return duration(rate * 365.25 * 86400)
}

/** 1 − β as a string of nines: 0.999 999 99… */
export function nines(oneMinusBeta: number): string {
  if (oneMinusBeta >= 1e-3) return fix(1 - oneMinusBeta, 6)
  const n = Math.floor(-Math.log10(oneMinusBeta))
  return `0.${'9'.repeat(Math.min(n, 30))}${n > 30 ? '…' : ''} (1−β = ${sci(oneMinusBeta, 3)})`
}

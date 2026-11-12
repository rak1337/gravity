import { useRef } from 'react'
import { fit, reducedMotion, useEngine, useFrame, useLatest, usePersist, useSize } from '../../lib/hooks.ts'
import { duration, fix, length, signed } from '../../lib/format.ts'
import { INK } from '../../lib/color.ts'
import { Problem, Tag, Toggle } from '../../lib/ui.tsx'

// The GPS constellation drawn to scale around a sunlit Earth, in time-lapse. Geometry and the
// sidereal spin are drawing only; every clock figure in the HUD is the engine's `earth.orbit`
// rate multiplied by the simulated time.

const R_E = 6_378_137 // m, WGS84 equatorial; one world unit
const OMEGA_E = 7.292115e-5 // rad/s, Earth's sidereal spin
const C = 299_792_458
const GPS_ALT = 20_200e3
const ISS_ALT = 408e3
const GPS_INC = (55 * Math.PI) / 180
const ISS_INC = (51.6 * Math.PI) / 180
const RX_LAT = (40 * Math.PI) / 180
const MASK = Math.sin((10 * Math.PI) / 180) // receivers ignore satellites below 10° elevation
const FOV = (36 * Math.PI) / 180
const SUN = norm([0.86, -0.42, 0.29])

const LAPSES = [
  ['10 min/s', 600],
  ['1 h/s', 3600],
  ['6 h/s', 21600],
] as const

type V = [number, number, number]
function norm(v: V): V {
  const l = Math.hypot(v[0], v[1], v[2])
  return [v[0] / l, v[1] / l, v[2] / l]
}
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]

/** Position on a circular orbit of radius r: ascending node Ω, inclination i, argument of latitude u. */
function onOrbit(r: number, raan: number, inc: number, u: number): V {
  const cu = Math.cos(u)
  const su = Math.sin(u)
  const cO = Math.cos(raan)
  const sO = Math.sin(raan)
  return [r * (cO * cu - sO * su * Math.cos(inc)), r * (sO * cu + cO * su * Math.cos(inc)), r * su * Math.sin(inc)]
}

/** Six planes 60° apart in node, four satellites each, staggered 15° plane to plane. */
const SATS = Array.from({ length: 24 }, (_, n) => {
  const p = Math.floor(n / 4)
  return { raan: (p * Math.PI) / 3, u0: ((n % 4) * Math.PI) / 2 + (p * Math.PI) / 12 }
})

/** Fixed background stars: directions on the sky and brightness. */
const STARS = Array.from({ length: 520 }, (_, i) => {
  const a = Math.sin(i * 12.9898) * 43758.5453
  const b = Math.sin(i * 78.233) * 12543.123
  const u = a - Math.floor(a)
  const w = b - Math.floor(b)
  const z = 2 * u - 1
  const s = Math.sqrt(1 - z * z)
  const ph = 2 * Math.PI * w
  return { d: [s * Math.cos(ph), s * Math.sin(ph), z] as V, m: ((u * 7919 + w * 104729) % 1) ** 3 }
})

interface Cam {
  pos: V
  right: V
  up: V
  fwd: V
  f: number
  cx: number
  cy: number
}

function camera(az: number, el: number, D: number, W: number, H: number): Cam {
  const pos: V = [D * Math.cos(el) * Math.cos(az), D * Math.cos(el) * Math.sin(az), D * Math.sin(el)]
  const fwd = norm([-pos[0], -pos[1], -pos[2]])
  const right = norm([fwd[1], -fwd[0], 0])
  const up: V = [right[1] * fwd[2] - right[2] * fwd[1], right[2] * fwd[0] - right[0] * fwd[2], right[0] * fwd[1] - right[1] * fwd[0]]
  return { pos, right, up, fwd, f: (0.5 * Math.min(W, H)) / Math.tan(FOV / 2), cx: W / 2, cy: H / 2 }
}

/** Screen x, y and depth along the view axis. */
function project(c: Cam, p: V): [number, number, number] {
  const v = sub(p, c.pos)
  const z = dot(v, c.fwd)
  return [c.cx + (c.f * dot(v, c.right)) / z, c.cy - (c.f * dot(v, c.up)) / z, z]
}

/** True when the unit sphere hides p from the camera. */
function hidden(c: Cam, p: V): boolean {
  const d = sub(p, c.pos)
  const a = dot(d, d)
  const b = 2 * dot(c.pos, d)
  const q = dot(c.pos, c.pos) - 1
  const disc = b * b - 4 * a * q
  if (disc <= 0) return false
  const t = (-b - Math.sqrt(disc)) / (2 * a)
  return t > 0 && t < 1
}

/** Earth-fixed to inertial: a turn of θ about the pole. */
const spin = (p: V, th: number): V => [p[0] * Math.cos(th) - p[1] * Math.sin(th), p[0] * Math.sin(th) + p[1] * Math.cos(th), p[2]]

/** Per-pixel sunlit globe into a small offscreen canvas, then scaled onto the stage. */
function paintEarth(g: CanvasRenderingContext2D, off: HTMLCanvasElement, c: Cam, D: number, dpr: number) {
  const [ex, ey] = project(c, [0, 0, 0])
  const rs = c.f * Math.tan(Math.asin(1 / D))
  const N = Math.min(300, Math.ceil(2 * rs * dpr))
  if (off.width !== N) {
    off.width = N
    off.height = N
  }
  const o = off.getContext('2d')!
  const img = o.createImageData(N, N)
  const px = img.data
  const P = c.pos
  const pp = dot(P, P) - 1
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const sx = ex - rs + ((i + 0.5) / N) * 2 * rs
      const sy = ey - rs + ((j + 0.5) / N) * 2 * rs
      const x = (sx - c.cx) / c.f
      const y = -(sy - c.cy) / c.f
      const d = norm([c.fwd[0] + x * c.right[0] + y * c.up[0], c.fwd[1] + x * c.right[1] + y * c.up[1], c.fwd[2] + x * c.right[2] + y * c.up[2]])
      const b = dot(P, d)
      const disc = b * b - pp
      const k = (j * N + i) * 4
      if (disc < 0) continue
      const t = -b - Math.sqrt(disc)
      const n: V = [P[0] + t * d[0], P[1] + t * d[1], P[2] + t * d[2]]
      const L = dot(n, SUN)
      const mu = -dot(n, d) // cosine to the viewer
      const day = Math.max(0, L)
      const lit = day ** 0.75
      // ocean: deep blue in daylight, a faint cold blue at night, a warm band at the terminator
      let r = 4 + 30 * lit
      let gg = 9 + 88 * lit
      let bl = 18 + 150 * lit
      const dusk = Math.exp(-(((L - 0.02) / 0.05) ** 2)) * 0.6
      r += 110 * dusk
      gg += 48 * dusk
      bl += 18 * dusk
      // sun glint
      const h = norm([SUN[0] - d[0], SUN[1] - d[1], SUN[2] - d[2]])
      const spec = Math.max(0, dot(n, h)) ** 90 * (L > 0 ? 1 : 0)
      r += 110 * spec
      gg += 120 * spec
      bl += 110 * spec
      // atmosphere toward the limb, stronger on the day side
      const rim = (1 - Math.max(0, mu)) ** 3 * (0.25 + 0.75 * Math.max(0, L + 0.2))
      r += 60 * rim
      gg += 150 * rim
      bl += 230 * rim
      // soft edge
      const edge = Math.min(1, Math.max(0, (rs - Math.hypot(sx - ex, sy - ey)) * dpr))
      px[k] = Math.min(255, r)
      px[k + 1] = Math.min(255, gg)
      px[k + 2] = Math.min(255, bl)
      px[k + 3] = 255 * edge
    }
  }
  o.putImageData(img, 0, 0)
  // halo of air outside the limb
  const halo = g.createRadialGradient(ex, ey, rs * 0.98, ex, ey, rs * 1.12)
  halo.addColorStop(0, 'rgba(90,170,255,0.35)')
  halo.addColorStop(1, 'rgba(90,170,255,0)')
  g.fillStyle = halo
  g.beginPath()
  g.arc(ex, ey, rs * 1.12, 0, Math.PI * 2)
  g.fill()
  g.imageSmoothingEnabled = true
  g.drawImage(off, ex - rs, ey - rs, 2 * rs, 2 * rs)
  return { ex, ey, rs }
}

/** Latitude and longitude lines on the turning Earth, front hemisphere only. */
function graticule(g: CanvasRenderingContext2D, c: Cam, th: number) {
  const toCam = norm(c.pos)
  g.lineWidth = 0.7
  const line = (pt: (s: number) => V, n: number) => {
    let prev: [number, number] | null = null
    for (let k = 0; k <= n; k++) {
      const p = spin(pt(k / n), th)
      const facing = dot(p, toCam) - 1 / Math.hypot(...c.pos)
      if (facing <= 0) {
        prev = null
        continue
      }
      const [x, y] = project(c, [p[0] * 1.002, p[1] * 1.002, p[2] * 1.002])
      if (prev) {
        const lit = Math.max(0.25, Math.min(1, dot(p, SUN) + 0.6))
        g.strokeStyle = `rgba(150,205,255,${0.13 * lit * Math.min(1, facing * 4)})`
        g.beginPath()
        g.moveTo(prev[0], prev[1])
        g.lineTo(x, y)
        g.stroke()
      }
      prev = [x, y]
    }
  }
  for (let lat = -75; lat <= 75; lat += 15) {
    const a = (lat * Math.PI) / 180
    line((s) => [Math.cos(a) * Math.cos(2 * Math.PI * s), Math.cos(a) * Math.sin(2 * Math.PI * s), Math.sin(a)], 96)
  }
  for (let lon = 0; lon < 360; lon += 15) {
    const b = (lon * Math.PI) / 180
    line((s) => {
      const a = -Math.PI / 2 + Math.PI * s
      return [Math.cos(a) * Math.cos(b), Math.cos(a) * Math.sin(b), Math.sin(a)]
    }, 48)
  }
  g.lineWidth = 1
}

export function Constellation() {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const off = useRef<HTMLCanvasElement | null>(null)
  const hud = useRef<HTMLDivElement>(null)
  const still = reducedMotion()
  const [lapse, setLapse] = usePersist('earth.lapse', 3600)
  const [running, setRunning] = usePersist('earth.running', !still)
  const [signals, setSignals] = usePersist('earth.signals', true)
  const [iss, setIss] = usePersist('earth.iss', true)
  const gps = useEngine('earth.orbit', { altitude_m: GPS_ALT })
  const st = useEngine('earth.orbit', { altitude_m: ISS_ALT })
  const sim = useRef({ s: still ? 86400 : 0, az: 0.55, el: 0.32, dragged: 0 })
  const drag = useRef<[number, number] | null>(null)
  const live = useLatest({ size, lapse, running, signals, iss, G: gps.data, I: st.data })

  useFrame((t, dt) => {
    const cv = canvas.current
    const { size, lapse, running, signals, iss, G, I } = live.current
    if (!cv || !size.w) return
    const S = sim.current
    if (running && !still) S.s += dt * lapse
    if (!drag.current && !still && performance.now() - S.dragged > 2500) S.az += dt * 0.035
    const W = size.w
    const H = size.h
    const g = fit(cv, W, H)
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    g.fillStyle = '#020306'
    g.fillRect(0, 0, W, H)
    const aGps = 1 + GPS_ALT / R_E
    const D = aGps * 3.55
    const c = camera(S.az, S.el, D, W, H)

    // stars at infinity
    for (const s of STARS) {
      const z = dot(s.d, c.fwd)
      if (z <= 0) continue
      const x = c.cx + (c.f * dot(s.d, c.right)) / z
      const y = c.cy - (c.f * dot(s.d, c.up)) / z
      if (x < 0 || y < 0 || x > W || y > H) continue
      g.fillStyle = `rgba(225,232,255,${0.15 + 0.7 * s.m})`
      g.fillRect(x, y, 0.6 + 1.3 * s.m, 0.6 + 1.3 * s.m)
    }

    const th = OMEGA_E * S.s
    const ez = project(c, [0, 0, 0])[2]
    const Pg = G?.period_s ?? 43_082
    const Pi = I?.period_s ?? 5_550
    const far: (() => void)[] = []
    const near: (() => void)[] = []
    const later = (z: number, f: () => void) => (z > ez ? far : near).push(f)

    // orbit rings, split into far and near halves so Earth sits between them
    const ring = (r: number, raan: number, inc: number, color: string, aFar: number, aNear: number, n = 160) => {
      for (const half of [far, near]) {
        half.push(() => {
          g.strokeStyle = color
          g.globalAlpha = half === far ? aFar : aNear
          g.beginPath()
          let pen = false
          for (let k = 0; k <= n; k++) {
            const p = onOrbit(r, raan, inc, (2 * Math.PI * k) / n)
            const [x, y, z] = project(c, p)
            const mine = half === far ? z > ez : z <= ez
            if (!mine) {
              pen = false
              continue
            }
            if (pen) g.lineTo(x, y)
            else g.moveTo(x, y)
            pen = true
          }
          g.stroke()
          g.globalAlpha = 1
        })
      }
    }
    for (let p = 0; p < 6; p++) ring(aGps, (p * Math.PI) / 3, GPS_INC, INK.fast, 0.1, 0.22)
    const aIss = 1 + ISS_ALT / R_E
    if (iss) ring(aIss, 0.9, ISS_INC, INK.slow, 0.12, 0.35, 120)

    // the receiver, turning with the ground
    const rx = spin([Math.cos(RX_LAT), 0, Math.sin(RX_LAT)], th + 0.4)
    const rxVis = !hidden(c, [rx[0] * 1.01, rx[1] * 1.01, rx[2] * 1.01])

    const sats = SATS.map((q) => onOrbit(aGps, q.raan, GPS_INC, q.u0 + (2 * Math.PI * S.s) / Pg))
    sats.forEach((p, n) => {
      const q = SATS[n]!
      const [x, y, z] = project(c, p)
      const occ = hidden(c, p)
      later(z, () => {
        // short trail behind the satellite
        for (let k = 1; k <= 8; k++) {
          const a0 = project(c, onOrbit(aGps, q.raan, GPS_INC, q.u0 + (2 * Math.PI * S.s) / Pg - k * 0.045))
          const a1 = project(c, onOrbit(aGps, q.raan, GPS_INC, q.u0 + (2 * Math.PI * S.s) / Pg - (k - 1) * 0.045))
          g.strokeStyle = `rgba(106,168,255,${(occ ? 0.15 : 0.55) * (1 - k / 9)})`
          g.lineWidth = 1.6
          g.beginPath()
          g.moveTo(a0[0], a0[1])
          g.lineTo(a1[0], a1[1])
          g.stroke()
        }
        g.lineWidth = 1
        const s = Math.max(0.6, Math.min(1.5, D / z))
        const glow = g.createRadialGradient(x, y, 0, x, y, 11 * s)
        glow.addColorStop(0, occ ? 'rgba(106,168,255,0.18)' : 'rgba(106,168,255,0.75)')
        glow.addColorStop(1, 'rgba(106,168,255,0)')
        g.fillStyle = glow
        g.beginPath()
        g.arc(x, y, 11 * s, 0, Math.PI * 2)
        g.fill()
        g.fillStyle = occ ? '#6aa8ff55' : '#eef4ff'
        g.beginPath()
        g.arc(x, y, 2.2 * s, 0, Math.PI * 2)
        g.fill()
      })
    })

    if (iss) {
      const p = onOrbit(aIss, 0.9, ISS_INC, (2 * Math.PI * S.s) / Pi + 2.2)
      const [x, y, z] = project(c, p)
      const occ = hidden(c, p)
      if (!occ)
        later(z, () => {
          const glow = g.createRadialGradient(x, y, 0, x, y, 10)
          glow.addColorStop(0, 'rgba(255,122,89,0.8)')
          glow.addColorStop(1, 'rgba(255,122,89,0)')
          g.fillStyle = glow
          g.beginPath()
          g.arc(x, y, 10, 0, Math.PI * 2)
          g.fill()
          g.fillStyle = '#fff1ea'
          g.beginPath()
          g.arc(x, y, 2, 0, Math.PI * 2)
          g.fill()
        })
    }

    far.forEach((f) => f())
    paintEarth(g, (off.current ??= document.createElement('canvas')), c, D, dpr)
    graticule(g, c, th)
    near.forEach((f) => f())

    // receiver and its light signals from the satellites above its horizon
    if (rxVis) {
      const [x, y] = project(c, rx)
      if (signals) {
        sats.forEach((p, n) => {
          const v = sub(p, rx)
          const elev = dot(v, rx) / Math.hypot(...v)
          if (elev < MASK || hidden(c, p)) return
          const [sx, sy] = project(c, p)
          g.strokeStyle = 'rgba(127,227,212,0.22)'
          g.setLineDash([2, 5])
          g.beginPath()
          g.moveTo(sx, sy)
          g.lineTo(x, y)
          g.stroke()
          g.setLineDash([])
          // a pulse running down each line, for the eye only
          const ph = (t * 0.7 + n * 0.37) % 1
          const px = sx + (x - sx) * ph
          const py = sy + (y - sy) * ph
          g.fillStyle = `rgba(127,227,212,${0.9 * Math.sin(Math.PI * ph)})`
          g.beginPath()
          g.arc(px, py, 1.8, 0, Math.PI * 2)
          g.fill()
        })
      }
      const pulse = still ? 0.5 : (t * 0.8) % 1
      g.strokeStyle = `rgba(242,182,90,${0.7 * (1 - pulse)})`
      g.beginPath()
      g.arc(x, y, 4 + 14 * pulse, 0, Math.PI * 2)
      g.stroke()
      g.fillStyle = INK.gold
      g.beginPath()
      g.arc(x, y, 3.2, 0, Math.PI * 2)
      g.fill()
    }

    // HUD: engine rates times simulated time
    const h = hud.current
    if (h) {
      const lines = [`simulated ${duration(S.s)}`]
      if (G) {
        const lead = -G.offset * S.s
        lines.push(`GPS clocks ${signed(-G.offset * 86400 * 1e6, 4)} µs/day   ${signed(lead * 1e6, 2).padStart(9)} µs`)
        lines.push(`uncorrected, each range drifts ${length(Math.abs(lead) * C)}`)
      }
      if (I && iss) lines.push(`ISS clock  ${signed(-I.offset * 86400 * 1e6, 4)} µs/day   ${signed(-I.offset * S.s * 1e6, 2).padStart(9)} µs`)
      const txt = lines.join('\n')
      if (h.textContent !== txt) h.textContent = txt
    }
  })

  return (
    <section className="observatory" aria-label="The GPS constellation in time-lapse">
      <div className="obs-bar">
        <div className="scene-tabs" role="group" aria-label="Time-lapse">
          {LAPSES.map(([label, v]) => (
            <button key={label} type="button" className="scene-tab" aria-pressed={lapse === v} onClick={() => setLapse(v)}>
              {label}
            </button>
          ))}
        </div>
        <div className="row">
          <button type="button" className="btn" onClick={() => (sim.current.s = 0)}>
            Sync clocks
          </button>
          <button type="button" className="btn primary" onClick={() => setRunning((v) => !v)} disabled={still}>
            {running && !still ? 'Pause' : 'Play'}
          </button>
        </div>
      </div>
      <div
        className="stage obs-stage"
        ref={ref}
        style={{ height: 'min(72vh, 640px)' }}
        role="img"
        aria-label="Twenty-four GPS satellites in six orbital planes around a turning Earth, drawn to scale, with light signals to a receiver on the ground"
        onPointerDown={(e) => {
          drag.current = [e.clientX, e.clientY]
          ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (!drag.current) return
          const S = sim.current
          S.az -= (e.clientX - drag.current[0]) * 0.006
          S.el = Math.max(-1.35, Math.min(1.35, S.el + (e.clientY - drag.current[1]) * 0.006))
          S.dragged = performance.now()
          drag.current = [e.clientX, e.clientY]
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <canvas ref={canvas} />
        <div className="stage-tl">
          <span>GPS · 24 satellites, 6 planes at 55°, 20,200 km up · to scale</span>
          <span className="muted">drag to turn · gold: a receiver at 40° N</span>
        </div>
        <div className="hud" ref={hud} aria-live="off" style={{ top: 'auto', bottom: 10, textShadow: '0 0 6px #000, 0 0 2px #000' }} />
        <Problem error={gps.error ?? st.error} />
      </div>
      <div className="flight-toggles">
        <Toggle label="Signals" on={signals} onChange={setSignals} />
        <Toggle label="ISS" on={iss} onChange={setIss} />
        <span className="small muted">
          Clock rates against a ground clock {gps.data && <Tag kind={gps.data.kind} />} {gps.data ? gps.data.model.split(';')[0] : ''}
          {gps.data ? ` · GPS period ${fix(gps.data.period_s / 3600, 2)} h` : ''}
        </span>
      </div>
    </section>
  )
}

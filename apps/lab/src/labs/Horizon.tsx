// Event horizon: fall through a Schwarzschild horizon and watch what light does.
//   The fall  — a GPU-traced first-person view from a rain observer, from 30 M to the singularity;
//   River     — space flowing inward, with light flashes the engine integrates;
//   Cones     — light cones tipping over in Painlevé–Gullstrand coordinates;
//   Outside   — what a distant observer sees of a beacon that falls in.
// Every number comes from the engine (horizon.fall, horizon.flash, horizon.lightcones,
// horizon.beacon). The shaders and canvases draw pictures and quote nothing.

import { useEffect, useMemo, useRef, useState } from 'react'
import { fit, reducedMotion, useEngine, useFrame, useLatest, usePersist, useSize } from '../lib/hooks.ts'
import { duration, fix, sci } from '../lib/format.ts'
import { LabHead, Notes, Problem, Section, Seg, Slider, Tag, Tex, Toggle } from '../lib/ui.tsx'
import { Plot } from '../lib/Plot.tsx'
import { INK, blackbody, rgb } from '../lib/color.ts'
import { HorizonRenderer, type HorizonView } from '../lib/horizon.ts'

const MASSES = [
  ['10', 10, '10 M☉ stellar hole'],
  ['sgr', 4.297e6, 'Sgr A*'],
  ['m87', 6.5e9, 'M87*'],
] as const
type MassId = (typeof MASSES)[number][0]
type Quality = 'draft' | 'normal' | 'fine'
const STEP: Record<Quality, number> = { draft: 0.09, normal: 0.05, fine: 0.025 }

const R_START = 30
const R_END = 0.03
const LN0 = Math.log(R_START)
const LN1 = Math.log(R_END)
/** Wall-clock seconds for the whole fall, played evenly in ln r. */
const FALL_SECONDS = 24
const rAt = (u: number) => Math.exp(LN0 + u * (LN1 - LN0))
const uAt = (r: number) => (Math.log(r) - LN0) / (LN1 - LN0)

/** Linear interpolation in a table whose `xs` increase. */
function interp(xs: ArrayLike<number>, ys: ArrayLike<number>, x: number) {
  const n = xs.length - 1
  if (x <= xs[0]!) return ys[0]!
  if (x >= xs[n]!) return ys[n]!
  let lo = 0
  let hi = n
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1
    if (xs[m]! <= x) lo = m
    else hi = m
  }
  const f = (x - xs[lo]!) / (xs[hi]! - xs[lo]!)
  return ys[lo]! + f * (ys[hi]! - ys[lo]!)
}

const num = (v: number | null | undefined) => (typeof v === 'number' ? v : NaN)

export default function Horizon() {
  return (
    <div className="lab">
      <LabHead
        kicker="Event horizon"
        title="Through the horizon, and what light does there"
        lede={
          <>
            Fall from 30 M to the singularity as an observer who dropped from rest far away. Each pixel is a photon
            traced backwards through the exact Schwarzschild geometry in your own frame, so the view stays sharp as you
            cross r = 2M, where coordinates built for distant observers break. Nothing marks the crossing. What changes
            is where light can go.
          </>
        }
      />
      <Fall />
      <River />
      <div className="cols-2">
        <Cones />
        <Outside />
      </div>
      <Notes>
        <Tex block>{String.raw`ds^2=-dT^2+\left(dr+\beta\,dT\right)^2+r^2d\Omega^2,\qquad \beta=\sqrt{2M/r}`}</Tex>
        <p>
          Painlevé–Gullstrand coordinates: T is the proper time of observers falling from rest at infinity, and slices of
          constant T are flat. Space behaves like a river flowing inward at β; light moves at c through it, so radial
          light has dr/dT = ±1 − β. At r = 2M the river reaches c and outgoing light stands still. Inside it is carried
          inward.
        </p>
        <Tex block>{String.raw`E=1+\beta\,d_r,\quad L=r\,|d_\perp|,\qquad \left(\frac{dr}{d\lambda}\right)^2=E^2-\frac{L^2}{r^2}\left(1-\frac{2M}{r}\right),\qquad g_{\text{sky}}=\frac1{|E|}`}</Tex>
        <p>
          A photon reaching the camera along −d has conserved energy E and angular momentum L. Backward from the camera
          it follows the orbit equation above, which is regular at the horizon. Inside, the right side is positive for
          every ray, so every photon you see came from larger r. Rays with E &lt; 0 can only come out of the white hole
          of the eternal solution, from the other universe. A hole formed by collapse has no white hole, so turn off
          “Eternal hole” to see that sky dark.
        </p>
        <Tex block>{String.raw`\tau_{\text{left}}=\tfrac{2}{3}\sqrt2\,M\,(r/M)^{3/2},\qquad g_{\text{beacon}}\propto e^{-t/4M},\qquad \Delta a=\frac{2GM\,\ell}{r^3}`}</Tex>
        <p>
          The disk is a thin Keplerian disk from 6M, coloured as a blackbody shifted by g = 1/(uᵗ(E − ΩL_z)) and dimmed as
          g⁴. Its colours are a visible-light stand-in: real disks around stellar holes shine in X-rays. Tidal stretch is
          head-to-foot on a 2 m body.
        </p>
      </Notes>
    </div>
  )
}

// ── The fall ──

const LOOKS = [
  ['ahead', 'Look inward', 0, 0],
  ['side', 'Sideways', Math.PI / 2, 0],
  ['back', 'Look back up', Math.PI, 0],
] as const

function Fall() {
  const [massId, setMassId] = usePersist<MassId>('hz.mass', 'sgr')
  const [incl, setIncl] = usePersist('hz.incl', 80)
  const [fov, setFov] = usePersist('hz.fov', 78)
  const [disk, setDisk] = usePersist('hz.disk', true)
  const [rOut, setROut] = usePersist('hz.rout', 22)
  const [eternal, setEternal] = usePersist('hz.eternal', true)
  const [grid, setGrid] = usePersist('hz.grid', false)
  const [exposure, setExposure] = usePersist('hz.exp', 1)
  const [bloom, setBloom] = usePersist('hz.bloom', 0.9)
  const [quality, setQuality] = usePersist<Quality>('hz.q', 'normal')
  const mass = MASSES.find((m) => m[0] === massId)![1]

  const fall = useEngine('horizon.fall', { r_start: R_START, r_end: R_END, n: 1600, mass_solar: mass })
  const F = fall.data
  // Engine columns reversed, so they run with increasing ln r for interpolation.
  const T = useMemo(() => {
    if (!F) return null
    const rev = (a: ArrayLike<number | null>) => Array.from(a, num).reverse()
    return {
      lr: F.r.map(Math.log).reverse(),
      tau: rev(F.tau),
      left: rev(F.tau_left),
      beta: rev(F.beta),
      out: rev(F.out_light),
      inn: rev(F.in_light),
      up: rev(F.sky_up),
      t: rev(F.t),
      tide: rev(F.tidal_g),
    }
  }, [F])

  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const hud = useRef<HTMLDivElement>(null)
  const scrub = useRef<HTMLInputElement>(null)
  const compass = useRef<SVGSVGElement>(null)
  const rt = useRef<HorizonRenderer | null>(null)
  const [glErr, setGlErr] = useState<string | null>(null)
  const [running, setRunning] = useState(false)
  const [zone, setZone] = useState<'out' | 'in' | 'end'>('out')
  const still = reducedMotion()
  const cam = useRef({ yaw: 0, pitch: 0, u: uAt(9) })
  const drag = useRef<[number, number] | null>(null)
  const dirty = useRef(true)

  const st = useLatest({ incl, fov, disk, rOut, eternal, grid, exposure, bloom, quality, size, T, running })
  useEffect(() => {
    dirty.current = true
  }, [incl, fov, disk, rOut, eternal, grid, exposure, bloom, quality, size, T, running])

  useEffect(() => {
    if (!canvas.current) return
    try {
      rt.current = new HorizonRenderer(canvas.current)
    } catch (e) {
      setGlErr(String((e as Error).message))
    }
    return () => rt.current?.dispose()
  }, [])

  const clock = useRef(0)
  useFrame((_t, dt) => {
    const s = st.current
    const r = rt.current
    if (!r || !s.size.w) return
    if (s.running) {
      cam.current.u = Math.min(1, cam.current.u + dt / FALL_SECONDS)
      if (cam.current.u >= 1) setRunning(false)
    }
    const animating = !still || s.running
    if (!animating && !dirty.current) return
    if (!still) clock.current += dt
    dirty.current = false

    const u = cam.current.u
    const rr = rAt(u)
    const z = u >= 0.999 ? 'end' : rr < 2 ? 'in' : 'out'
    setZone((p) => (p === z ? p : z))
    if (scrub.current && document.activeElement !== scrub.current) scrub.current.value = String(u)

    const view: HorizonView = {
      r: rr,
      theta: (s.incl * Math.PI) / 180,
      yaw: cam.current.yaw,
      pitch: cam.current.pitch,
      fov: (s.fov * Math.PI) / 180,
      disk: s.disk,
      rOut: s.rOut,
      eternal: s.eternal,
      grid: s.grid,
      exposure: s.exposure,
      bloom: s.bloom,
      dt,
      step: STEP[s.quality],
    }
    if (s.T) writeHud(s.T, rr, hud.current, compass.current)
    const dpr = Math.min(devicePixelRatio || 1, 2)
    const t0 = performance.now()
    try {
      r.render(view, clock.current, Math.round(s.size.w * dpr), Math.round(s.size.h * dpr), r.governor.scale)
    } catch (e) {
      setGlErr(String((e as Error).message))
      rt.current = null
      return
    }
    r.governor.tick(Math.max(dt * 1000, performance.now() - t0))
  })

  const look = (yaw: number, pitch: number) => {
    cam.current.yaw = yaw
    cam.current.pitch = pitch
    dirty.current = true
  }

  const u = F?.time_unit_s ?? 0
  const label = MASSES.find((m) => m[0] === massId)![2]

  return (
    <section className="observatory" aria-label="Fall through the event horizon">
      <div className="obs-bar">
        <div className="row">
          <button
            type="button"
            className="btn primary"
            disabled={!F}
            onClick={() => {
              if (!running && cam.current.u >= 1) cam.current.u = 0
              setRunning((v) => !v)
            }}
          >
            {running ? 'Pause' : zone === 'end' ? 'Fall again' : cam.current.u > 0.01 ? 'Keep falling' : 'Start the fall'}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setRunning(false)
              cam.current.u = 0
              dirty.current = true
            }}
          >
            Back to 30 M
          </button>
        </div>
        <div className="chips" aria-label="Look">
          {LOOKS.map(([id, name, yaw, pitch]) => (
            <button key={id} type="button" className="chip" onClick={() => look(yaw, pitch)}>
              {name}
            </button>
          ))}
        </div>
      </div>

      <div
        className="stage obs-stage hz-stage"
        ref={ref}
        role="img"
        aria-label="Ray-traced view from an observer falling into a Schwarzschild black hole"
        onPointerDown={(e) => {
          drag.current = [e.clientX, e.clientY]
          ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (!drag.current) return
          const dx = e.clientX - drag.current[0]
          const dy = e.clientY - drag.current[1]
          drag.current = [e.clientX, e.clientY]
          const k = (0.004 * fov) / 78
          cam.current.yaw += dx * k
          cam.current.pitch = Math.max(-1.55, Math.min(1.55, cam.current.pitch - dy * k))
          dirty.current = true
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onWheel={(e) => {
          if (!(e.ctrlKey || e.metaKey)) return
          setFov((f) => Math.max(20, Math.min(140, f * Math.exp(e.deltaY * 0.001))))
        }}
      >
        <canvas ref={canvas} />
        <div className="stage-tl">
          <span>Schwarzschild · falling from rest at infinity · {label}</span>
          <span className="muted">drag to look around · ⌘/ctrl-scroll to zoom</span>
        </div>
        <div className="hud" ref={hud} aria-live="off" />
        <svg className="hz-compass" ref={compass} viewBox="-60 -64 120 92" aria-hidden>
          <line x1={-56} x2={56} y1={0} y2={0} className="hz-axis" />
          <line x1={0} x2={0} y1={0} y2={-58} className="hz-axis dash" />
          <path data-k="cone" className="hz-cone" />
          <line data-k="out" className="hz-ray out" x1={0} y1={0} />
          <line data-k="in" className="hz-ray in" x1={0} y1={0} />
          <line data-k="you" className="hz-ray you" x1={0} y1={0} />
          <text x={-56} y={14}>
            inward
          </text>
          <text x={56} y={14} textAnchor="end">
            outward
          </text>
          <text x={0} y={25} textAnchor="middle" className="hz-cap">
            your future light cone
          </text>
        </svg>
        {zone === 'in' && (
          <div className="hz-caption" key="in">
            <b>You are inside.</b> Nothing marked the crossing. Every direction you can move, even straight “up”, now leads to
            smaller r. Light from behind still reaches you, but none of yours can get out.
          </div>
        )}
        {zone === 'end' && F && (
          <div className="obs-veil">
            <b>The end of the fall, {fix(R_END, 2)} M from the centre.</b>
            <span>
              From the horizon to here took {duration((F.tau_horizon_to_singularity - num(F.tau_left[F.tau_left.length - 1])) * u)} of your
              time. Tides here stretch a 2 m body by {sci(num(F.tidal_g[F.tidal_g.length - 1]), 2)} g. General relativity predicts its
              own failure at r = 0, and quantum gravity has to take over before then.
            </span>
          </div>
        )}
        {glErr && <div className="problem obs-err">{glErr}</div>}
      </div>

      <div className="hz-scrub">
        <label htmlFor="hz-depth" className="small muted">
          Where you are
        </label>
        <div className="hz-track">
          <input
            id="hz-depth"
            ref={scrub}
            type="range"
            min={0}
            max={1}
            step={0.0005}
            defaultValue={cam.current.u}
            aria-valuetext={`r = ${fix(rAt(cam.current.u), 3)} M`}
            onChange={(e) => {
              cam.current.u = Number(e.target.value)
              e.target.setAttribute('aria-valuetext', `r = ${fix(rAt(cam.current.u), 3)} M`)
              dirty.current = true
            }}
          />
          <div className="hz-marks" aria-hidden>
            {(
              [
                [R_START, '30 M', ''],
                [6, 'ISCO 6 M', ''],
                [3, 'photon sphere 3 M', 'low'],
                [2, 'horizon 2 M', ''],
                [0.3, '0.3 M', ''],
                [R_END, 'r → 0', ''],
              ] as const
            ).map(([r, t, row]) => (
              <span key={t} className={`hz-mark ${r === 2 ? 'hz-h' : ''} ${row}`} style={{ left: `${uAt(r) * 100}%` }}>
                {t}
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="obs-strip">
        {F && (
          <div className="obs-facts">
            <Fact label="Your time, 30 M to the horizon" value={duration(F.tau_to_horizon * u)} sub={`for ${label}`} tone="gold" />
            <Fact label="Horizon to singularity" value={duration(F.tau_horizon_to_singularity * u)} sub={`${fix(F.tau_horizon_to_singularity, 4)} M of proper time, whatever you do`} tone="slow" />
            <Fact
              label="Tides at the horizon"
              value={`${sci(F.tidal_g_at_horizon, 2)} g`}
              sub={
                F.r_tidal_10g > 2
                  ? `10 g already at ${fix(F.r_tidal_10g, 1)} M, outside the horizon`
                  : `reach 10 g only at ${fix(F.r_tidal_10g, 3)} M, well inside`
              }
              tone={F.r_tidal_10g > 2 ? 'slow' : 'light'}
            />
            <Fact label="Time unit GM/c³" value={duration(u)} sub={F.model} />
          </div>
        )}
        <Problem error={fall.error} />
      </div>

      <div className="obs-controls">
        <div className="obs-group">
          <h4>Fall</h4>
          <Seg label="Hole" value={massId} onChange={setMassId} options={MASSES.map((m) => [m[0], m[2]] as const)} />
          <Slider label="Fall line, from the disk's axis" value={incl} min={4} max={88} onChange={setIncl} format={(v) => `${fix(v, 0)}°`} hint="88° skims the disk; 4° falls down the pole." />
          <Slider label="Field of view" value={fov} min={20} max={140} log onChange={setFov} format={(v) => `${fix(v, 0)}°`} />
        </div>
        <div className="obs-group">
          <h4>Light</h4>
          <Toggle label="Accretion disk" on={disk} onChange={setDisk} />
          {disk && <Slider label="Disk outer edge" value={rOut} min={8} max={60} log onChange={setROut} format={(v) => `${fix(v, 1)} M`} />}
          <Toggle label="Eternal hole: light from the other universe" on={eternal} onChange={setEternal} />
          <Toggle label="Draw a lattice on the horizon" on={grid} onChange={setGrid} />
        </div>
        <div className="obs-group">
          <h4>Camera</h4>
          <Slider label="Exposure" value={exposure} min={0.1} max={10} log onChange={setExposure} format={(v) => `×${fix(v, 2)}`} />
          <Slider label="Bloom" value={bloom} min={0} max={2} onChange={setBloom} format={(v) => fix(v, 2)} />
          <Seg label="Integration" value={quality} onChange={setQuality} options={[['draft', 'Draft'], ['normal', 'Normal'], ['fine', 'Fine']]} />
          <p className="small muted" style={{ margin: 0 }}>
            Your eye adapts to the scene, so a reddened, fading sky stays visible. Resolution adapts to keep the frame rate.
          </p>
        </div>
      </div>
    </section>
  )
}

type Table = { lr: number[]; tau: number[]; left: number[]; beta: number[]; out: number[]; inn: number[]; up: number[]; t: number[]; tide: number[] }

/** The HUD and the light-cone compass, written straight to the DOM every frame. */
function writeHud(T: Table, r: number, hud: HTMLDivElement | null, svg: SVGSVGElement | null) {
  const x = Math.log(r)
  const at = (ys: number[]) => interp(T.lr, ys, x)
  const out = at(T.out)
  const inn = at(T.inn)
  const b = at(T.beta)
  if (hud) {
    const t = r > 2 ? at(T.t) : NaN
    const fmt = (v: number) => (Math.abs(v) < 1e-3 ? sci(v, 2) : fix(v, 3))
    const line = [
      `r  ${fix(r, r < 0.1 ? 4 : 3)} M${Math.abs(r - 2) < 0.01 ? '  · horizon' : ''}`,
      `your clock  τ ${fix(at(T.tau), 3)} M`,
      `left until r = 0  ${fix(at(T.left), 3)} M`,
      `space flows in at  ${fix(b, 3)} c`,
      `outward light  dr/dT ${out >= 0 ? '+' : '−'}${fmt(Math.abs(out))}`,
      `inward light  dr/dT −${fix(-inn, 3)}`,
      `starlight overhead  ×${fix(at(T.up), 3)}`,
      `tides on 2 m  ${sci(at(T.tide), 2)} g`,
      r > 2 ? `far-away clock  t ${fix(t, 2)} M` : 'far-away t  not a time in here',
    ].join('\n')
    if (hud.textContent !== line) hud.textContent = line
  }
  if (svg) {
    // Each ray is drawn at its angle from the vertical T axis, atan(dr/dT), so the cone fits.
    const L = 56
    const pt = (slope: number) => {
      const a = Math.atan(slope)
      return [L * Math.sin(a), -L * Math.cos(a)] as const
    }
    const po = pt(out)
    const pi = pt(inn)
    const py = pt(-b)
    const set = (k: string, p: readonly [number, number]) => {
      const el = svg.querySelector(`[data-k="${k}"]`)
      el?.setAttribute('x2', p[0].toFixed(2))
      el?.setAttribute('y2', p[1].toFixed(2))
    }
    set('out', po)
    set('in', pi)
    set('you', [py[0] * 0.8, py[1] * 0.8])
    svg.querySelector('[data-k="cone"]')?.setAttribute('d', `M0,0 L${po[0].toFixed(2)},${po[1].toFixed(2)} A${L},${L} 0 0 0 ${pi[0].toFixed(2)},${pi[1].toFixed(2)} Z`)
  }
}

function Fact(p: { label: string; value: string; sub?: string; tone?: 'slow' | 'fast' | 'gold' | 'light' }) {
  return (
    <div className={`fact ${p.tone ?? ''}`}>
      <span className="fact-l">{p.label}</span>
      <b>{p.value}</b>
      {p.sub && <span className="fact-s">{p.sub}</span>}
    </div>
  )
}

// ── River: space falls inward; light swims through it ──

const VIEW_R = 11
/** Rain time T, in M, per second of wall time. */
const RIVER_SPEED = 3
const FLASHES = [
  ['Flash at 4 M', 4, 0],
  ['Flash at 2.4 M', 2.4, 0],
  ['On the horizon', 2, 0],
  ['Inside, at 1.4 M', 1.4, 0],
] as const

function River() {
  const [at, setAt] = useState<{ x: number; y: number }>({ x: 2.4, y: 0 })
  const flash = useEngine('horizon.flash', { x: at.x, y: at.y, n_rays: 144, t_max: 26, n_t: 140 })
  const D = flash.data
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const still = reducedMotion()
  const anim = useRef({ t: 0, key: '' })
  const parts = useRef<Float32Array | null>(null)
  const st = useLatest({ D, size })

  useFrame((_t, dt) => {
    const { D, size } = st.current
    const c = canvas.current
    if (!c || !size.w || !D) return
    const g = fit(c, size.w, size.h)
    const W = size.w
    const H = size.h
    const k = Math.min(W, H) / 2 / VIEW_R
    const cx = W / 2
    const cy = H / 2
    const key = `${D.t.length}:${D.xy[0]![0]}:${D.xy[0]![1]}`
    if (anim.current.key !== key) anim.current = { t: 0, key }
    const step = still ? 0 : dt * RIVER_SPEED
    anim.current.t += step
    const tMax = D.t[D.t.length - 1]!
    if (anim.current.t > tMax + 6) anim.current.t = 0

    // Inflowing tracers, advected with dr/dT = −β from the engine's table.
    const N = 1400
    if (!parts.current) {
      const p = new Float32Array(N * 2)
      for (let i = 0; i < N; i++) {
        p[2 * i] = Math.sqrt(Math.random()) * VIEW_R * 1.3
        p[2 * i + 1] = Math.random() * Math.PI * 2
      }
      parts.current = p
    }
    const P = parts.current
    g.fillStyle = 'rgba(3,4,8,0.34)'
    g.fillRect(0, 0, W, H)
    g.lineCap = 'round'
    for (let i = 0; i < N; i++) {
      const r = P[2 * i]!
      const a = P[2 * i + 1]!
      const b = interp(D.river_r, D.river_beta, r)
      let rn = r - b * step
      if (rn < 0.06) {
        rn = VIEW_R * (1.05 + 0.25 * Math.random())
        P[2 * i + 1] = Math.random() * Math.PI * 2
      }
      P[2 * i] = rn
      const inside = r < 2
      const tail = Math.max(0.03, b * 0.18)
      const x0 = cx + Math.cos(a) * r * k
      const y0 = cy - Math.sin(a) * r * k
      const x1 = cx + Math.cos(a) * (r + tail) * k
      const y1 = cy - Math.sin(a) * (r + tail) * k
      g.strokeStyle = inside ? 'rgba(255,122,89,0.55)' : `rgba(242,182,90,${0.18 + 0.3 * Math.min(1, b)})`
      g.lineWidth = 1
      g.beginPath()
      g.moveTo(x0, y0)
      g.lineTo(x1, y1)
      g.stroke()
    }

    // The horizon and the photon sphere.
    g.setLineDash([])
    g.strokeStyle = 'rgba(242,182,90,0.9)'
    g.lineWidth = 1.4
    g.beginPath()
    g.arc(cx, cy, 2 * k, 0, Math.PI * 2)
    g.stroke()
    g.setLineDash([3, 5])
    g.strokeStyle = 'rgba(127,227,212,0.35)'
    g.beginPath()
    g.arc(cx, cy, 3 * k, 0, Math.PI * 2)
    g.stroke()
    g.setLineDash([])
    const sing = g.createRadialGradient(cx, cy, 0, cx, cy, 0.4 * k)
    sing.addColorStop(0, 'rgba(255,255,255,0.0)')
    sing.addColorStop(1, 'rgba(0,0,0,0)')

    // The flash: every ray from the engine, joined into its wavefront.
    const ts = D.t
    const t = Math.min(anim.current.t, tMax)
    let f = 0
    while (f < ts.length - 2 && ts[f + 1]! < t) f++
    const w = Math.min(1, Math.max(0, (t - ts[f]!) / (ts[f + 1]! - ts[f]!)))
    const A = D.xy[f]!
    const B = D.xy[f + 1]!
    const S = D.shift[f]!
    const n = D.n_rays
    const fade = anim.current.t > tMax ? Math.max(0, 1 - (anim.current.t - tMax) / 6) : 1
    const pts: ([number, number, number] | null)[] = []
    for (let i = 0; i < n; i++) {
      const ax = A[2 * i]
      const ay = A[2 * i + 1]
      const bx = B[2 * i]
      const by = B[2 * i + 1]
      if (ax == null || ay == null) {
        pts.push(null)
        continue
      }
      const x = bx == null || by == null ? ax : ax + w * (bx - ax)
      const y = bx == null || by == null ? ay : ay + w * (by - ay)
      pts.push([cx + x * k, cy - y * k, S[i] ?? 1])
    }
    g.lineWidth = 1.6
    for (let i = 0; i < n; i++) {
      const p = pts[i]
      const q = pts[(i + 1) % n]
      if (!p || !q) continue
      if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.25 * Math.min(W, H)) continue
      g.strokeStyle = shiftColour(p[2], 0.85 * fade)
      g.beginPath()
      g.moveTo(p[0], p[1])
      g.lineTo(q[0], q[1])
      g.stroke()
    }
    for (const p of pts) {
      if (!p) continue
      g.fillStyle = shiftColour(p[2], fade)
      g.beginPath()
      g.arc(p[0], p[1], 1.7, 0, Math.PI * 2)
      g.fill()
    }
    // The emission point, carried by the river too would be another curve; mark where it began.
    const e0 = D.xy[0]!
    g.strokeStyle = 'rgba(235,231,222,0.6)'
    g.beginPath()
    g.arc(cx + num(e0[0]) * k, cy - num(e0[1]) * k, 4, 0, Math.PI * 2)
    g.stroke()

    g.fillStyle = 'rgba(235,231,222,0.75)'
    g.font = '11px "JetBrains Mono Variable", ui-monospace, monospace'
    g.fillText('horizon 2 M', cx + 2 * k * 0.72 + 4, cy - 2 * k * 0.72)
    g.fillStyle = 'rgba(127,227,212,0.6)'
    g.fillText('photon sphere 3 M', cx + 3 * k * 0.72 + 4, cy - 3 * k * 0.72)
    g.fillStyle = 'rgba(235,231,222,0.55)'
    g.fillText(`T = ${t.toFixed(1)} M after the flash`, 12, H - 14)
  })

  const pick = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget.getBoundingClientRect()
    const k = Math.min(el.width, el.height) / 2 / VIEW_R
    const x = (e.clientX - el.left - el.width / 2) / k
    const y = -(e.clientY - el.top - el.height / 2) / k
    const r = Math.hypot(x, y)
    if (r < 0.2 || r > VIEW_R * 1.4) return
    setAt({ x: Number(x.toFixed(3)), y: Number(y.toFixed(3)) })
  }

  const r0 = Math.hypot(at.x, at.y)
  return (
    <Section title="Space falls inward like a river, and light swims in it" aside={<Tag kind={D?.kind} />}>
      <div className="split wide">
        <div className="stage hz-river" ref={ref} onPointerDown={pick} role="img" aria-label="Tracers falling into the hole with a light flash spreading through them">
          <canvas ref={canvas} />
          <div className="stage-tl">
            <span className="muted">click anywhere to set off a flash</span>
          </div>
        </div>
        <div className="panel" style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
          <p style={{ margin: 0 }}>
            In these coordinates space itself flows inward at √(2M/r), and light always moves at c relative to the local
            flow. Outside the horizon the outward edge of a flash still makes headway. At 2M the flow reaches c, so
            outward light stands still. Inside, even light aimed straight out is carried to the centre.
          </p>
          <div className="chips">
            {FLASHES.map(([l, x, y]) => (
              <button key={l} type="button" className="chip" aria-pressed={Math.abs(at.x - x) < 1e-6 && Math.abs(at.y - y) < 1e-6} onClick={() => setAt({ x, y })}>
                {l}
              </button>
            ))}
          </div>
          <div className="legend small">
            <span>
              <i style={{ background: INK.fast }} /> bluer for the local rain observer
            </span>
            <span>
              <i style={{ background: INK.slow }} /> redder
            </span>
            <span>
              <i style={{ background: INK.gold }} /> tracers moving with space
            </span>
          </div>
          {D && (
            <div className="obs-facts tight">
              <Fact label="Flash at" value={`r = ${fix(r0, 2)} M`} sub={r0 > 2 ? 'outside: part of it escapes' : r0 === 2 ? 'on the horizon: the outward edge hangs there' : 'inside: all of it falls in'} tone={r0 > 2 ? 'light' : 'slow'} />
              <Fact label="Null-condition error" value={sci(D.null_error, 1)} sub="largest |H|/E² along any ray" />
            </div>
          )}
          <Problem error={flash.error} />
        </div>
      </div>
    </Section>
  )
}

function shiftColour(s: number, a: number) {
  const k = Math.max(-1, Math.min(1, Math.log(Math.max(s, 1e-6)) / Math.log(4)))
  const c: [number, number, number] =
    k >= 0 ? [0.9 - 0.5 * k, 0.9 - 0.25 * k, 0.88 + 0.12 * k] : [1, 0.9 + 0.5 * k, 0.88 + 0.75 * k]
  return rgb(c, a)
}

// ── Light cones tip over ──

function Cones() {
  const L = useEngine('horizon.lightcones', { r_max: 8, t_max: 10, n: 12 })
  const D = L.data
  const W = 460
  const H = 400
  const pad = { l: 34, r: 12, t: 14, b: 30 }
  // One scale for r and T, so a cone keeps its true tilt.
  const k = (W - pad.l - pad.r) / 8
  const X = (r: number) => pad.l + r * k
  const Y = (t: number) => H - pad.b - t * k
  const path = (tr: { r: number[]; t: number[] }) => tr.r.map((r, i) => `${i ? 'L' : 'M'}${X(Math.min(r, 8.4)).toFixed(1)},${Y(tr.t[i]!).toFixed(1)}`).join('')
  return (
    <Section title="Light cones tip over" aside={<Tag kind={D?.kind} />}>
      <svg viewBox={`0 0 ${W} ${H}`} className="hz-cones" role="img" aria-label="Radial light rays and falling observers in Painlevé–Gullstrand coordinates">
        <defs>
          <clipPath id="hz-clip">
            <rect x={pad.l} y={pad.t} width={W - pad.l - pad.r} height={H - pad.t - pad.b} />
          </clipPath>
        </defs>
        <rect x={pad.l} y={pad.t} width={X(2) - pad.l} height={H - pad.t - pad.b} fill="rgba(255,122,89,0.05)" />
        <g clipPath="url(#hz-clip)">
          {D?.outgoing.map((tr, i) => <path key={`o${i}`} d={path(tr)} fill="none" stroke={INK.light} strokeWidth={1.3} opacity={0.85} />)}
          {D?.ingoing.map((tr, i) => <path key={`i${i}`} d={path(tr)} fill="none" stroke={INK.fast} strokeWidth={1} opacity={0.55} />)}
          {D?.rain.map((tr, i) => <path key={`r${i}`} d={path(tr)} fill="none" stroke={INK.gold} strokeWidth={1.2} strokeDasharray="4 3" opacity={0.8} />)}
          {D &&
            [1.2, 4.2].flatMap((t0) =>
              [0.6, 1.3, 2, 3, 4.6, 6.6].map((rc) => {
                // The engine's slopes at the grid point nearest rc; a short cone of height dt.
                let i = 0
                for (let j = 1; j < D.grid_r.length; j++) if (Math.abs(D.grid_r[j]! - rc) < Math.abs(D.grid_r[i]! - rc)) i = j
                const r = D.grid_r[i]!
                const dt = 0.55
                const o = D.slope_out[i]!
                const n = D.slope_in[i]!
                return (
                  <path
                    key={`${t0}-${rc}`}
                    d={`M${X(r)},${Y(t0)} L${X(r + o * dt)},${Y(t0 + dt)} L${X(r + n * dt)},${Y(t0 + dt)} Z`}
                    fill="rgba(127,227,212,0.28)"
                    stroke={INK.light}
                    strokeWidth={1}
                    strokeLinejoin="round"
                  />
                )
              }),
            )}
        </g>
        <line x1={X(2)} x2={X(2)} y1={pad.t} y2={H - pad.b} stroke={INK.gold} strokeWidth={1.4} />
        <text x={X(2) + 5} y={pad.t + 12} fill={INK.gold} fontSize={11}>
          horizon
        </text>
        <path d={Array.from({ length: 24 }, (_, i) => `${i ? 'L' : 'M'}${pad.l + (i % 2) * 4},${pad.t + (i * (H - pad.t - pad.b)) / 23}`).join('')} fill="none" stroke={INK.slow} strokeWidth={1.2} />
        <text x={pad.l + 7} y={H - pad.b - 8} fill={INK.slow} fontSize={11}>
          r = 0
        </text>
        <line x1={pad.l} x2={W - pad.r} y1={H - pad.b} y2={H - pad.b} stroke="var(--line-2)" />
        {[0, 2, 4, 6, 8].map((r) => (
          <text key={r} x={X(r)} y={H - 10} fontSize={11} fill="var(--muted)" textAnchor="middle">
            {r}
          </text>
        ))}
        <text x={W - pad.r} y={H - 10} fontSize={11} fill="var(--muted)" textAnchor="end">
          r / M
        </text>
        <text x={8} y={pad.t + 10} fontSize={11} fill="var(--muted)">
          T
        </text>
      </svg>
      <div className="legend small">
        <span>
          <i style={{ background: INK.light }} /> outward light, dr/dT = 1 − β
        </span>
        <span>
          <i style={{ background: INK.fast }} /> inward light, −1 − β
        </span>
        <span>
          <i style={{ background: INK.gold }} /> falling observers, −β
        </span>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        Outside, outward light climbs away and the cone straddles the vertical. At the horizon its outward edge is vertical:
        that light stays put. Inside, both edges point inward, so every future, for light and for you, ends at r = 0.
      </p>
      <Problem error={L.error} />
    </Section>
  )
}

// ── What the outside sees ──

function Outside() {
  const [massId] = usePersist<MassId>('hz.mass', 'sgr')
  const mass = MASSES.find((m) => m[0] === massId)![1]
  const B = useEngine('horizon.beacon', { r_start: 10, r_obs: 1e6, n: 900, mass_solar: mass }).data
  const [frac, setFrac] = useState(0)
  const [playing, setPlaying] = useState(false)
  const still = reducedMotion()
  const tEnd = B ? num(B.t_g_1em3) * 1.15 : 1
  useFrame(
    (_t, dt) => {
      setFrac((f) => {
        const n = f + dt / 14
        if (n >= 1) {
          setPlaying(false)
          return 1
        }
        return n
      })
    },
    playing && !still,
  )
  if (!B) return <Section title="What a distant friend sees">{null}</Section>
  const tObs = frac * tEnd
  const tau = interp(B.t_obs, B.tau, tObs)
  const lnG = interp(B.t_obs, B.ln_g, tObs)
  const g = Math.exp(lnG)
  const u = B.time_unit_s
  const col = blackbody(6500 * g)
  const glow = Math.min(1, g ** 4 * 1.2)
  const yourTau = Math.min(B.tau_to_horizon, interp(B.t_obs, B.tau, tObs) + 0) // shown only as the image
  return (
    <Section title="What a distant friend sees" aside={<Tag kind={B.kind} />}>
      <div className="hz-out">
        <div className="hz-clock" style={{ ['--glow' as string]: String(glow), ['--c' as string]: rgb(col) }}>
          <ClockFace turns={yourTau / B.tau_to_horizon} colour={rgb(col, 0.25 + 0.75 * Math.min(1, glow * 3))} />
          <span className="small">the beacon's clock, as received</span>
          <b className="mono">τ = {fix(tau, 3)} M</b>
        </div>
        <div className="panel" style={{ display: 'grid', gap: 10 }}>
          <Slider label="Your time far away" value={frac} min={0} max={1} onChange={(v) => { setFrac(v); setPlaying(false) }} format={(v) => `t = ${fix(v * tEnd, 1)} M`} />
          <div className="row">
            <button type="button" className="btn primary" onClick={() => { if (frac >= 1) setFrac(0); setPlaying((p) => !p) }}>
              {playing ? 'Pause' : 'Watch it fall'}
            </button>
          </div>
          <div className="obs-facts tight">
            <Fact label="Its clock reaches the horizon" value={`τ = ${fix(B.tau_to_horizon, 3)} M`} sub={duration(B.tau_to_horizon * u)} tone="gold" />
            <Fact label="Frequency received" value={g > 1e-3 ? `×${fix(g, 4)}` : `×${sci(g, 2)}`} sub="falls by e every 4M of your time" tone="slow" />
            <Fact label="10× redder after" value={duration(num(B.t_g_0p1) * u)} />
            <Fact label="1000× after" value={duration(num(B.t_g_1em3) * u)} />
          </div>
        </div>
      </div>
      <Plot
        name="horizon-beacon"
        series={[{ label: 'received / emitted frequency', x: B.t_obs, y: B.ln_g.map(Math.exp), color: INK.slow, width: 2 }]}
        yScale="log"
        xLabel="your time far away, t / M"
        yLabel="g"
        markers={[{ x: tObs, label: 'now', color: INK.gold }]}
        xDomain={[0, num(B.t_g_1em6)]}
        yDomain={[1e-7, 1]}
        height={200}
      />
      <p className="small muted" style={{ margin: 0 }}>
        The beacon falls from 10 M and crosses the horizon after a finite {fix(B.tau_to_horizon, 2)} M of its own time. You
        never see that moment. Its image freezes, reddens and fades exponentially, with e-folding time 4M, the inverse of the
        surface gravity. {B.model}.
      </p>
    </Section>
  )
}

function ClockFace({ turns, colour }: { turns: number; colour: string }) {
  const a = turns * Math.PI * 2 * 3
  return (
    <svg viewBox="-50 -50 100 100" width={150} height={150} aria-hidden>
      <circle r={46} fill="none" stroke={colour} strokeWidth={2} />
      {Array.from({ length: 12 }, (_, i) => {
        const t = (i / 12) * Math.PI * 2
        return <line key={i} x1={Math.sin(t) * 38} y1={-Math.cos(t) * 38} x2={Math.sin(t) * 44} y2={-Math.cos(t) * 44} stroke={colour} strokeWidth={1.5} />
      })}
      <line x1={0} y1={0} x2={Math.sin(a) * 34} y2={-Math.cos(a) * 34} stroke={colour} strokeWidth={2.5} strokeLinecap="round" />
      <circle r={2.5} fill={colour} />
    </svg>
  )
}

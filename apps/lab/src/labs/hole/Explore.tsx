// Black holes, explored: a ray-traced Kerr hole filling the lab, to fly round and fall into.
// The picture is the shared shader (lib/spacetime.ts); every number on screen is the engine's.
import { useEffect, useRef, useState } from 'react'
import { useEngine, useFrame, useLatest, usePersist, useSize, reducedMotion } from '../../lib/hooks.ts'
import { SpacetimeRenderer, kerrGeometry, type ColourMode } from '../../lib/spacetime.ts'
import { duration, sci } from '../../lib/format.ts'
import './explore.css'
import type { ResultOf } from '@gravity/engine'
import { dprCap } from '../../lib/quality.ts'

type Fall = ResultOf<'kerr.infall'>

const MASSES = [
  { name: 'Sgr A*', m: 4.297e6 },
  { name: 'M87*', m: 6.5e9 },
  { name: '10 M☉', m: 10 },
]
const MODES: { id: ColourMode; label: string }[] = [
  { id: 'film', label: 'Film' },
  { id: 'light', label: 'Light' },
  { id: 'shift', label: 'Redshift' },
  { id: 'order', label: 'Image order' },
]
interface Shot { name: string; spin: number; theta: number; r: number; fov: number; doppler: boolean; film?: boolean }
const SHOTS: Shot[] = [
  { name: 'Edge on', spin: 0.9, theta: 86, r: 26, fov: 46, doppler: true },
  { name: 'Film look', spin: 0.6, theta: 87.5, r: 22, fov: 58, doppler: false, film: true },
  { name: 'From the pole', spin: 0.9, theta: 12, r: 24, fov: 44, doppler: true },
  { name: 'Skimming the photon ring', spin: 0.99, theta: 80, r: 5.2, fov: 90, doppler: true },
]

function interp(xs: number[], ys: number[], x: number) {
  if (x <= xs[0]!) return ys[0]!
  const n = xs.length - 1
  if (x >= xs[n]!) return ys[n]!
  let lo = 0, hi = n
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xs[m]! <= x) lo = m; else hi = m }
  const u = (x - xs[lo]!) / (xs[hi]! - xs[lo]!)
  return ys[lo]! + u * (ys[hi]! - ys[lo]!)
}

const R_OUT = 26

export default function Explore() {
  const [spin, setSpin] = usePersist('hole.ex.spin', 0.9)
  const [mode, setMode] = usePersist<ColourMode>('hole.ex.colour', 'film')
  const [doppler, setDoppler] = usePersist('hole.ex.doppler', true)
  const [hotspot, setHotspot] = usePersist('hole.ex.hotspot', false)
  const [grid, setGrid] = usePersist('hole.ex.grid', false)
  const [disk, setDisk] = usePersist('hole.ex.disk', true)
  const [mass, setMass] = usePersist('hole.ex.mass', 4.297e6)
  const [falling, setFalling] = useState<'no' | 'going' | 'landed'>('no')
  const [fallFrom, setFallFrom] = useState<number | null>(null)
  // Where the camera is, sampled a few times a second for the engine.
  const [pos, setPos] = useState({ r: 26, theta: 86 })

  const profile = useEngine('kerr.disk', { spin, r_out: R_OUT, n: 48, mass_solar: mass })
  const props = useEngine('kerr.properties', { spin, n: 4 })
  const rate = useEngine('kerr.rate', falling === 'no' ? { spin, r: pos.r, theta_deg: pos.theta, observer: 'zamo' } : null)
  const fall = useEngine('kerr.infall', fallFrom ? { spin, r_start: fallFrom, n: 900, mass_solar: mass } : null)

  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const rt = useRef<SpacetimeRenderer | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const still = reducedMotion()
  const cam = useRef({ r: 26, theta: 86, phi: 0.9, fov: 46, yaw: 0, pitch: 0, goal: { r: 26, theta: 86, fov: 46 } })
  const tau = useRef(0)
  const fallStart = useRef(0)
  const clock = useRef(0)
  const lastPos = useRef(0)
  const live = useRef<HTMLDivElement>(null)
  const prof = useRef<Float32Array | null>(null)
  useEffect(() => { prof.current = profile.data ? Float32Array.from(profile.data.temperature_rel) : null }, [profile.data])
  // While nothing is touched the camera keeps drifting round the hole, and the controls fade.
  const touched = useRef(performance.now())
  const [idle, setIdle] = useState(false)
  const wake = () => {
    touched.current = performance.now()
    if (idle) setIdle(false)
  }
  useEffect(() => {
    const on = () => wake()
    addEventListener('pointermove', on, { passive: true })
    addEventListener('keydown', on)
    const id = setInterval(() => {
      const quiet = performance.now() - touched.current > 3500 && !document.activeElement?.closest('.ex-dock, .ex-shots, .gx-bar, .gx-ledge')
      setIdle(quiet)
    }, 500)
    return () => {
      removeEventListener('pointermove', on)
      removeEventListener('keydown', on)
      clearInterval(id)
    }
  })
  useEffect(() => {
    const root = document.documentElement
    if (idle) root.dataset.cinema = 'idle'
    else delete root.dataset.cinema
    return () => { delete root.dataset.cinema }
  }, [idle])
  const st = useLatest({ spin, mode, doppler, hotspot, grid, disk, falling, fall: fall.data, size, props: props.data })

  useEffect(() => {
    if (!canvas.current) return
    try { rt.current = new SpacetimeRenderer(canvas.current) } catch (e) { setErr((e as Error).message) }
    return () => rt.current?.dispose()
  }, [])

  const minR = () => kerrGeometry(st.current.spin).rh * 1.25 + 0.3

  useFrame((_t, dt) => {
    const s = st.current, r = rt.current, c = cam.current
    if (!r || !s.size.w) return
    clock.current += still ? 0 : dt
    // the slow drift starts a few seconds after the last touch and eases in
    if (!still && s.falling === 'no' && !last.current) {
      const quiet = (performance.now() - touched.current) / 1000 - 3
      if (quiet > 0) c.phi -= dt * 0.035 * Math.min(1, quiet / 4)
    }
    const k = still ? 1 : 1 - Math.exp(-dt * 3)
    c.goal.r = Math.max(minR(), c.goal.r)
    c.r = Math.exp(Math.log(c.r) + (Math.log(c.goal.r) - Math.log(c.r)) * k)
    c.theta += (c.goal.theta - c.theta) * k
    c.fov += (c.goal.fov - c.fov) * k
    let radius = c.r, phi = c.phi, theta = c.theta
    let beta: [number, number, number] = [0, 0, 0]
    const F = s.fall
    if (s.falling !== 'no' && F) {
      if (s.falling === 'going') {
        // Wall-clock pacing: about 12 s to the horizon, quick far out, easing in near the edge.
        const u = Math.min(1, (performance.now() - fallStart.current) / 12000)
        tau.current = F.tau_to_horizon * (1 - (1 - u) ** 1.6)
      }
      const t = Math.min(tau.current, F.tau_to_horizon)
      radius = interp(F.tau, F.r, t)
      phi = c.phi + interp(F.tau, F.phi, t)
      theta = 89.5
      const v = interp(F.tau, F.v_zamo, t)
      beta = [-v, 0, 0]
      if (live.current) {
        const rateNow = interp(F.tau, F.rate, t)
        live.current.innerHTML =
          `<div><b>r = ${sci(radius, 4)} M</b> falling from ${sci(F.r_start, 3)} M</div>` +
          `<div>Your clock: <b>${duration(t * F.time_unit_s)}</b> since you let go</div>` +
          `<div>Speed past a local ZAMO: <b>${sci(v, 3)} c</b></div>` +
          `<div>dτ/dt here: <b>${sci(rateNow, 4)}</b></div>`
      }
      if (s.falling === 'going' && radius < F.horizon_outer * 1.004) setFalling('landed')
    } else {
      const now = performance.now()
      if (now - lastPos.current > 180 && (Math.abs(c.r - pos.r) / pos.r > 0.004 || Math.abs(c.theta - pos.theta) > 0.4)) {
        lastPos.current = now
        setPos({ r: Number(c.r.toPrecision(4)), theta: Math.round(c.theta * 10) / 10 })
      }
    }
    const dpr = dprCap(2), t0 = performance.now()
    try {
      r.render(
        {
          metric: 'kerr', spin: s.spin, r: radius, theta: (theta * Math.PI) / 180, phi,
          yaw: c.yaw, pitch: c.pitch, fov: (c.fov * Math.PI) / 180, beta, lens: [0, 0],
          disk: s.disk, rOut: R_OUT, tMax: 9000, doppler: s.doppler, beaming: s.doppler, mode: s.mode,
          sky: s.grid ? 'grid' : 'stars', hotspot: s.hotspot, hotspotR: 7, throat: 1,
          exposure: 1, bloom: 0.6, adapt: s.falling !== 'no' ? 1 : 0, dt, step: 0.06,
          profile: prof.current ?? undefined,
        },
        clock.current, Math.round(s.size.w * dpr), Math.round(s.size.h * dpr), r.governor.scale,
      )
    } catch (e) { setErr((e as Error).message); rt.current = null; return }
    r.governor.tick(Math.max(dt * 1000, performance.now() - t0))
  })

  // ── input ──
  const last = useRef<[number, number] | null>(null)
  const zoomBy = (f: number) => { const g = cam.current.goal; g.r = Math.max(minR(), Math.min(120, g.r * f)) }
  const shoot = (s: Shot) => {
    stopFall()
    setSpin(s.spin); setDoppler(s.doppler)
    if (s.film) { setMode('film'); setDisk(true) }
    Object.assign(cam.current.goal, { r: s.r, theta: s.theta, fov: s.fov })
    cam.current.yaw = 0; cam.current.pitch = 0
  }
  const startFall = () => {
    cam.current.yaw = 0; cam.current.pitch = 0
    tau.current = 0
    fallStart.current = performance.now()
    setFallFrom(Math.max(cam.current.r, kerrGeometry(spin).rh * 1.3))
    setFalling('going')
  }
  const stopFall = () => { setFalling('no'); setFallFrom(null); cam.current.yaw = 0; cam.current.pitch = 0 }

  const K = props.data, R = rate.data
  const inside = falling !== 'no'
  return (
    <div className="ex">
      <div
        className="ex-view" ref={ref} tabIndex={0}
        role="img" aria-label="A ray-traced spinning black hole. Drag to orbit, scroll to move closer."
        onWheel={(e) => !inside && zoomBy(Math.exp(e.deltaY * 0.0015))}
        onKeyDown={(e) => {
          const g = cam.current.goal
          if (e.key === 'ArrowLeft') cam.current.phi += 0.08
          else if (e.key === 'ArrowRight') cam.current.phi -= 0.08
          else if (e.key === 'ArrowUp') g.theta = Math.max(2, g.theta - 3)
          else if (e.key === 'ArrowDown') g.theta = Math.min(178, g.theta + 3)
          else if (e.key === '+' || e.key === '=') zoomBy(0.85)
          else if (e.key === '-') zoomBy(1.18)
        }}
        onPointerDown={(e) => { last.current = [e.clientX, e.clientY]; e.currentTarget.setPointerCapture(e.pointerId) }}
        onPointerMove={(e) => {
          if (!last.current) return
          const dx = e.clientX - last.current[0], dy = e.clientY - last.current[1]
          last.current = [e.clientX, e.clientY]
          const c = cam.current
          if (inside) { c.yaw += dx * 0.005; c.pitch = Math.max(-1.5, Math.min(1.5, c.pitch - dy * 0.005)) }
          else { c.phi -= dx * 0.006; c.goal.theta = Math.max(2, Math.min(178, c.goal.theta + dy * 0.25)) }
        }}
        onPointerUp={() => { last.current = null }}
      >
        <canvas ref={canvas} />
        {err && <p className="ex-err">This view needs WebGL 2 with float render targets. {err}</p>}
      </div>

      <nav className="ex-shots" aria-label="Camera positions">
        {SHOTS.map((s) => <button type="button" className="ex-b" key={s.name} onClick={() => shoot(s)}>{s.name}</button>)}
      </nav>

      <aside className="ex-read" aria-live="polite">
        {inside ? (
          <>
            <div key="live" ref={live} />
            {falling === 'landed' && fall.data && (
              <p className="ex-land">
                You crossed the horizon after {duration(fall.data.tau_to_horizon * fall.data.time_unit_s)} of your own time.
                The inner horizon is {duration((fall.data.tau_to_inner_horizon - fall.data.tau_to_horizon) * fall.data.time_unit_s)} further on.
              </p>
            )}
          </>
        ) : (
          <>
            <div><b>r = {sci(pos.r, 4)} M</b>, {Math.round(pos.theta)}° from the spin axis</div>
            {R ? (
              <>
                <div>Your clock runs at <b>{sci(R.rate, 5)}</b> of a distant clock</div>
                <div>One hour here is <b>{duration(3600 / R.rate)}</b> far away</div>
                <div>Space here turns at <b>{sci(R.frame_dragging, 3)}</b> M⁻¹</div>
              </>
            ) : <div className="ex-dim">Too close to hover here</div>}
            {K && (
              <div className="ex-dim">Horizon {sci(K.horizon_outer, 4)} M, photon orbit {sci(K.photon_prograde, 4)} M, ISCO {sci(K.isco_prograde, 4)} M</div>
            )}
          </>
        )}
        <div className="ex-prov">{inside ? 'Drag to look around.' : 'Drag to orbit, scroll to move closer, arrow keys work too.'} Numbers: Kerr metric, exact; disk temperature Novikov–Thorne.{mode === 'film' && ' Colour graded for the screen; Light shows the true blackbody colour.'}</div>
      </aside>

      <div className="ex-dock">
        <label className="ex-spin">
          <span>Spin <i>a</i>/<i>M</i></span>
          <input type="range" min={0} max={0.998} step={0.001} value={spin} disabled={inside} onChange={(e) => setSpin(Number(e.target.value))} />
          <output>{spin.toFixed(3)}</output>
        </label>
        <div className="ex-seg" role="group" aria-label="Colour">
          {MODES.map((m) => <button type="button" className="ex-b" key={m.id} aria-pressed={mode === m.id} onClick={() => setMode(m.id)}>{m.label}</button>)}
        </div>
        <div className="ex-seg" role="group" aria-label="Show">
          <button type="button" className="ex-b" aria-pressed={disk} onClick={() => setDisk(!disk)}>Disk</button>
          <button type="button" className="ex-b" aria-pressed={doppler} onClick={() => setDoppler(!doppler)} title="Off shows the symmetric disk used in Interstellar">Doppler</button>
          <button type="button" className="ex-b" aria-pressed={hotspot} onClick={() => setHotspot(!hotspot)}>Hot spot</button>
          <button type="button" className="ex-b" aria-pressed={grid} onClick={() => setGrid(!grid)}>Sky grid</button>
        </div>
        <div className="ex-seg" role="group" aria-label="Mass">
          {MASSES.map((m) => <button type="button" className="ex-b" key={m.name} aria-pressed={mass === m.m} onClick={() => setMass(m.m)}>{m.name}</button>)}
        </div>
        {inside
          ? <button type="button" className="ex-b ex-go" onClick={stopFall}>Back out</button>
          : <button type="button" className="ex-b ex-go" onClick={startFall}>Fall in from here</button>}
      </div>
    </div>
  )
}

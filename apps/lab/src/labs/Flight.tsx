import { useEffect, useRef, useState } from 'react'
import { reducedMotion, useFrame, useLatest, useSize } from '../lib/hooks.ts'
import { fix, sci } from '../lib/format.ts'
import { FlightRenderer } from '../lib/flight.ts'
import { Toggle } from '../lib/ui.tsx'
import type { ResultOf } from '@gravity/engine'
import { dprCap } from '../lib/quality.ts'

type Kin = ResultOf<'sr.kinematics'>

/** One world unit is a tenth of a light-second, so at 0.5 c the ship covers five units a second. */
const UNITS_PER_LS = 10
/** Playback never moves the camera faster than this many units per second of wall time. */
const CAP = 24
/** Throttle: rapidity changes at this many units per second while a key is held. */
const THRUST = 0.45
const PHI_MAX = 16

const rapidityOf = (k: number) => 2 * Math.asinh(Math.sqrt(Math.max(0, k) / 2))
const kOf = (phi: number) => 2 * Math.sinh(phi / 2) ** 2

const LOOKS = [
  ['Ahead', 0],
  ['Side', Math.PI / 2],
  ['Behind', Math.PI],
] as const

/**
 * The ship's-eye view at speed. The scene is static in the world frame: a lattice of glowing rods,
 * beacons, gates with clocks, and moons. Every pixel is aberrated and Doppler-shifted on the GPU.
 */
export function Flight({ k, setK, K }: { k: number; setK: (k: number) => void; K: Kin | null }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const hud = useRef<HTMLDivElement>(null)
  const rt = useRef<FlightRenderer | null>(null)
  const [glErr, setGlErr] = useState<string | null>(null)
  const still = reducedMotion()

  const [aberration, setAberration] = useState(true)
  const [doppler, setDoppler] = useState(true)
  const [beaming, setBeaming] = useState(true)
  const [lattice, setLattice] = useState(true)
  const [gates, setGates] = useState(true)
  const [moon, setMoon] = useState(true)
  const [adapt, setAdapt] = useState(true)
  const [running, setRunning] = useState(!still)

  const cam = useRef({ yaw: 0, pitch: 0 })
  const drag = useRef<[number, number] | null>(null)
  const keys = useRef(new Set<string>())
  const sim = useRef({ z: 3, tau: 0, t: 0, phi: rapidityOf(k), pushed: 0 })
  const dirty = useRef(true)

  // The slider and presets move the ship too; keep the throttle in step when not thrusting.
  useEffect(() => {
    if (!keys.current.size) sim.current.phi = rapidityOf(k)
    dirty.current = true
  }, [k])

  const st = useLatest({ size, aberration, doppler, beaming, lattice, gates, moon, adapt, running, K, setK })
  useEffect(() => {
    dirty.current = true
  }, [size, aberration, doppler, beaming, lattice, gates, moon, adapt, running])

  useEffect(() => {
    if (!canvas.current) return
    try {
      rt.current = new FlightRenderer(canvas.current)
    } catch (e) {
      setGlErr(String((e as Error).message))
    }
    return () => rt.current?.dispose()
  }, [])

  useFrame((_t, dt) => {
    const s = st.current
    const r = rt.current
    if (!r || !s.size.w) return
    const m = sim.current
    const held = keys.current

    // Throttle and look keys.
    let thrust = 0
    if (held.has('w') || held.has('arrowup')) thrust += 1
    if (held.has('s') || held.has('arrowdown')) thrust -= 1
    if (thrust) {
      m.phi = Math.max(0, Math.min(PHI_MAX, m.phi + thrust * THRUST * dt))
      // Commit to the lab (and so to the engine) a few times a second, not every frame.
      if (performance.now() - m.pushed > 120) {
        m.pushed = performance.now()
        s.setK(Math.max(1e-18, kOf(m.phi)))
      }
      dirty.current = true
    }
    const turn = (held.has('d') || held.has('arrowright') ? 1 : 0) - (held.has('a') || held.has('arrowleft') ? 1 : 0)
    if (turn) {
      cam.current.yaw += turn * dt * 1.2
      dirty.current = true
    }
    if (!s.running && !dirty.current) return
    dirty.current = false

    const kk = kOf(m.phi)
    const gamma = kk + 1
    const u = Math.sqrt(kk * (kk + 2)) // proper speed βγ
    const beta = u / gamma
    const omb = 1 / (gamma * (gamma + u)) // 1 − β without cancellation

    // Ship time runs with the wall clock until the camera would outrun CAP; then everything slows together.
    const slow = u * UNITS_PER_LS > CAP ? CAP / (u * UNITS_PER_LS) : 1
    if (s.running) {
      const dTau = dt * slow
      m.tau += dTau
      m.t += gamma * dTau
      m.z = (m.z + u * dTau * UNITS_PER_LS) % 80
    }

    const dpr = dprCap(2)
    const t0 = performance.now()
    try {
      r.render(
        {
          beta,
          omb,
          gamma,
          camZ: m.z,
          worldTime: (m.t * UNITS_PER_LS) % 2400,
          yaw: cam.current.yaw,
          pitch: cam.current.pitch,
          fov: 1.6,
          aberration: s.aberration,
          doppler: s.doppler,
          beaming: s.beaming,
          lattice: s.lattice,
          gates: s.gates,
          moon: s.moon,
          exposure: 1.2,
          bloom: 0.8,
          adapt: s.adapt ? 1 : 0,
          dt,
        },
        Math.round(s.size.w * dpr),
        Math.round(s.size.h * dpr),
        r.governor.scale,
      )
    } catch (e) {
      setGlErr(String((e as Error).message))
      rt.current = null
      return
    }
    r.governor.tick(Math.max(dt * 1000, performance.now() - t0))

    // The clocks are integrated here; the ratio between them is the engine's γ.
    const el = hud.current
    if (el) {
      const E = s.K
      el.textContent =
        `ship clock τ  ${fix(m.tau, 1)} s\n` +
        `world clock t  ${fix(m.t, 1)} s\n` +
        (E ? `γ = t/τ  ${E.gamma < 1.0001 ? `1 + ${sci(E.gamma_minus_one, 3)}` : sci(E.gamma, 4)}\n` : '') +
        (E ? `ahead ×${sci(E.doppler_approach, 3)} · behind ×${sci(E.doppler_recede, 3)}\n` : '') +
        (slow < 1 ? `playback slowed ×${sci(1 / slow, 2)}` : 'real time aboard')
    }
  })

  const onKey = (e: React.KeyboardEvent, down: boolean) => {
    const key = e.key.toLowerCase()
    if (!['w', 's', 'a', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) return
    e.preventDefault()
    if (down) keys.current.add(key)
    else keys.current.delete(key)
    if (!down && (key === 'w' || key === 's' || key === 'arrowup' || key === 'arrowdown')) {
      setK(Math.max(1e-18, kOf(sim.current.phi)))
    }
  }

  const hold = (key: string) => ({
    onPointerDown: (e: React.PointerEvent) => {
      ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
      keys.current.add(key)
    },
    onPointerUp: () => {
      keys.current.delete(key)
      setK(Math.max(1e-18, kOf(sim.current.phi)))
    },
    onPointerCancel: () => keys.current.delete(key),
  })

  return (
    <section className="observatory" aria-label="Relativistic flight">
      <div className="obs-bar">
        <div className="scene-tabs" role="group" aria-label="Look">
          {LOOKS.map(([label, yaw]) => (
            <button
              key={label}
              type="button"
              className="scene-tab"
              aria-pressed={Math.abs(Math.cos(cam.current.yaw - yaw) - 1) < 1e-6 && cam.current.pitch === 0}
              onClick={() => {
                cam.current = { yaw, pitch: 0 }
                dirty.current = true
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="row">
          <button type="button" className="btn" aria-label="Slow down (hold)" {...hold('s')}>
            − Brake
          </button>
          <button type="button" className="btn" aria-label="Speed up (hold)" {...hold('w')}>
            + Thrust
          </button>
          <button type="button" className="btn primary" onClick={() => setRunning((v) => !v)}>
            {running ? 'Hold position' : 'Fly'}
          </button>
        </div>
      </div>
      <div
        className="stage obs-stage flight-stage"
        ref={ref}
        tabIndex={0}
        role="img"
        aria-label={`View from a ship moving at ${K ? sci(K.beta, 6) : '…'} c, lattice of beacons at rest`}
        onKeyDown={(e) => onKey(e, true)}
        onKeyUp={(e) => onKey(e, false)}
        onBlur={() => keys.current.clear()}
        onPointerDown={(e) => {
          drag.current = [e.clientX, e.clientY]
          ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (!drag.current) return
          cam.current.yaw += (e.clientX - drag.current[0]) * 0.005
          cam.current.pitch = Math.max(-1.5, Math.min(1.5, cam.current.pitch - (e.clientY - drag.current[1]) * 0.005))
          drag.current = [e.clientX, e.clientY]
          dirty.current = true
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <canvas ref={canvas} />
        <div className="stage-tl">
          <span>Ship’s-eye view · grid cell 0.4 light-seconds</span>
          <span className="muted">drag to look · W/S or ↑/↓ throttle · A/D turn</span>
        </div>
        <div className="hud" ref={hud} aria-live="off" />
        {glErr && <div className="obs-veil">WebGL2 is unavailable here: {glErr}</div>}
      </div>
      <div className="flight-toggles">
        <Toggle label="Aberration" on={aberration} onChange={setAberration} />
        <Toggle label="Doppler colour" on={doppler} onChange={setDoppler} />
        <Toggle label="Beaming" on={beaming} onChange={setBeaming} />
        <Toggle label="Eye adapts" on={adapt} onChange={setAdapt} />
        <Toggle label="Lattice" on={lattice} onChange={setLattice} />
        <Toggle label="Gates & clocks" on={gates} onChange={setGates} />
        <Toggle label="Moons" on={moon} onChange={setMoon} />
      </div>
    </section>
  )
}

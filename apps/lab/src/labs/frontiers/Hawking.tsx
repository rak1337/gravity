import { useEffect, useRef, useState } from 'react'
import { fit, reducedMotion, useEngine, useFrame, useLatest, usePersist, useSize } from '../../lib/hooks.ts'
import { duration, length, sci } from '../../lib/format.ts'
import { Notes, Problem, Readout, Readouts, Section, Slider, Tag, Tex } from '../../lib/ui.tsx'
import { Plot } from '../../lib/Plot.tsx'
import { INK, blackbody, rgb } from '../../lib/color.ts'
import type { ResultOf } from '@gravity/engine'
import { MONO, interpLogLog } from './shared.ts'

type H = ResultOf<'hawking.evaporate'>

const MASSES = [
  ['Asteroid, 10¹² kg', 1e12],
  ['Moon', 7.342e22],
  ['Earth', 5.972e24],
  ['Sun', 1.98841e30],
  ['Sgr A*', 4.3e6 * 1.98841e30],
] as const

export function Hawking() {
  const [mass, setMass] = usePersist('fr.hk.m', 1e12)
  const [accel, setAccel] = usePersist('fr.hk.a', 9.80665)
  const live = useEngine('hawking.evaporate', { mass_kg: mass, n: 240 })
  const unruh = useEngine('unruh.temperature', { accel })
  const D = live.data
  const U = unruh.data
  return (
    <div className="fr-scene">
      <div className="split wide">
        <Glow D={D} />
        <div className="panel">
          <h4>A black hole that shines</h4>
          <Slider label="Mass" value={mass} min={1e5} max={1e40} log onChange={setMass} format={(m) => `${sci(m, 3)} kg`} />
          <div className="chips">
            {MASSES.map(([n, m]) => (
              <button key={n} type="button" className="chip" aria-pressed={Math.abs(mass / m - 1) < 1e-6} onClick={() => setMass(m)}>
                {n}
              </button>
            ))}
            {D && (
              <>
                <button type="button" className="chip" aria-pressed={Math.abs(mass / D.evaporating_now_kg - 1) < 1e-6} onClick={() => setMass(D.evaporating_now_kg)}>
                  Dying today
                </button>
                <button type="button" className="chip" aria-pressed={Math.abs(mass / D.cmb_balance_kg - 1) < 1e-6} onClick={() => setMass(D.cmb_balance_kg)}>
                  As warm as the CMB
                </button>
              </>
            )}
          </div>
          <Problem error={live.error} />
          {D && (
            <Readouts>
              <Readout label="Temperature" value={`${sci(D.temperature_k, 4)} K`} sub={D.temperature_k > D.cmb_k ? 'hotter than the sky: it shrinks' : 'colder than the sky: it grows today'} tone={D.temperature_k > D.cmb_k ? 'gold' : 'fast'} />
              <Readout label="Lifetime" value={duration(D.lifetime_s, 3)} sub={D.lifetime_s > D.age_universe_s ? 'longer than the universe has existed' : 'shorter than the age of the universe'} tone="slow" />
              <Readout label="Power" value={`${sci(D.luminosity_w, 3)} W`} />
              <Readout label="Horizon radius" value={length(D.horizon_m, 3)} />
              <Readout label="Surface gravity κ" value={`${sci(D.surface_gravity, 3)} m/s²`} sub="Unruh at κ gives the same T" tone="light" />
            </Readouts>
          )}
          {D && <Tag kind={D.kind} />}
        </div>
      </div>
      {D && (
        <div className="cols-2">
          <Section title="Smaller is hotter" aside={<Tag kind={D.kind} />}>
            <Plot
              name="hawking-temperature"
              series={[{ label: 'Hawking temperature, K', x: D.curve_mass, y: D.curve_temperature, color: INK.gold, width: 2 }]}
              xScale="log"
              yScale="log"
              xLabel="mass, kg"
              yLabel="temperature, K"
              markers={[
                { y: D.cmb_k, label: 'CMB today', color: INK.fast },
                { x: D.cmb_balance_kg, label: 'balance', color: INK.fast },
              ]}
              points={[{ x: D.mass_kg, y: D.temperature_k, color: INK.slow, label: 'this hole', r: 5 }]}
            />
          </Section>
          <Section title="And dies faster" aside={<Tag kind={D.kind} />}>
            <Plot
              name="hawking-lifetime"
              series={[{ label: 'evaporation time, s', x: D.curve_mass, y: D.curve_lifetime, color: INK.slow, width: 2 }]}
              xScale="log"
              yScale="log"
              xLabel="mass, kg"
              yLabel="lifetime, s"
              markers={[
                { y: D.age_universe_s, label: 'age of the universe', color: INK.light },
                { x: D.evaporating_now_kg, label: 'dying today', color: INK.light },
              ]}
              points={[{ x: D.mass_kg, y: D.lifetime_s, color: INK.gold, label: 'this hole', r: 5 }]}
            />
          </Section>
        </div>
      )}
      <div className="cols-2">
        <div className="panel">
          <h4>The Unruh effect</h4>
          <p className="muted small">
            An accelerating thermometer in empty space reads a temperature. Hawking radiation is the same effect seen by
            someone hovering above a horizon.
          </p>
          <Slider label="Acceleration" value={accel} min={1e-2} max={1e33} log onChange={setAccel} format={(a) => `${sci(a, 3)} m/s²`} />
          <div className="chips">
            <button type="button" className="chip" aria-pressed={accel === 9.80665} onClick={() => setAccel(9.80665)}>
              1 g
            </button>
            {D && (
              <button type="button" className="chip" aria-pressed={Math.abs(accel / D.surface_gravity - 1) < 1e-9} onClick={() => setAccel(D.surface_gravity)}>
                This hole’s κ
              </button>
            )}
          </div>
          <Problem error={unruh.error} />
          {U && (
            <Readouts>
              <Readout label="Vacuum temperature" value={`${sci(U.temperature_k, 4)} K`} tone="gold" sub={D && Math.abs(accel / D.surface_gravity - 1) < 1e-9 ? `Hawking: ${sci(D.temperature_k, 4)} K` : undefined} />
            </Readouts>
          )}
          {U && <Tag kind={U.kind} />}
        </div>
        <div className="section">
          <header>
            <h3>What it means</h3>
          </header>
          <p>
            Hawking (1974) found that a horizon turns vacuum fluctuations into thermal radiation at a temperature
            inversely proportional to the mass. Stellar holes are far colder than the cosmic background and only grow;
            a hole made in the early universe with the mass of a mountain range would be finishing now in a burst of
            gamma rays, which telescopes are still looking for.
          </p>
          <p>
            The temperature links gravity, quantum theory and thermodynamics in one formula, and the question of what
            happens to information when the hole is gone is one of the field’s deepest open problems.
          </p>
        </div>
      </div>
      <Notes>
        <Tex block>{String.raw`T_H = \frac{\hbar c^3}{8\pi G M k_B},\qquad t_{\rm ev} = \frac{5120\,\pi G^2 M^3}{\hbar c^4},\qquad T_U = \frac{\hbar a}{2\pi c\,k_B}`}</Tex>
        <p>
          Photons only, with no grey-body factors: real holes radiate every particle lighter than k_BT, which shortens
          the lifetime of the hottest holes by an order of magnitude (Page 1976). The mass history is M(t) = M₀(1 − t/t_ev)^⅓.
        </p>
      </Notes>
    </div>
  )
}

interface Spark {
  x: number
  y: number
  vx: number
  vy: number
  life: number
}

/** The hole as an ember: colour from the engine's temperature curve, size from its mass. */
function Glow({ D }: { D: H | null }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const hud = useRef<HTMLDivElement>(null)
  const still = reducedMotion()
  const [playing, setPlaying] = useState(false)
  const play = useRef({ s: 0 })
  const sparks = useRef<Spark[]>([])
  useEffect(() => {
    play.current.s = 0
    setPlaying(false)
  }, [D?.mass_kg])
  const st = useLatest({ D, size, playing })
  useFrame((_t, dt) => {
    const c = canvas.current
    const { D, size, playing } = st.current
    if (!c || !size.w || !D) return
    const g = fit(c, size.w, size.h)
    g.fillStyle = '#000'
    g.fillRect(0, 0, size.w, size.h)
    // Playback walks the engine's mass history at a steady pace. The history is uniform in time
    // to 90 % of the lifetime and logarithmic in the time left after that, so the final burst
    // gets as much screen time as the long quiet stretch before it.
    let idx = 0
    if (playing) {
      play.current.s = Math.min(1, play.current.s + dt / 12)
      if (play.current.s >= 1) setPlaying(false)
      idx = Math.round(play.current.s * (D.history_m.length - 1))
    } else if (play.current.s > 0) idx = Math.round(play.current.s * (D.history_m.length - 1))
    const m = D.history_m[idx]!
    const left = D.history_left[idx]!
    const T = m > 0 ? interpLogLog(D.curve_mass, D.curve_temperature, m) : Infinity
    const lt = Number.isFinite(T) ? Math.log10(T) : 40
    const heat = Math.max(0, Math.min(1, (lt + 1) / 13)) // 0.1 K → 0, 10¹² K → 1
    const col = T < 700 ? ([0.5, 0.06, 0.04] as [number, number, number]) : blackbody(T)
    const cx = size.w / 2
    const cy = size.h / 2
    const base = Math.min(size.w, size.h)
    // Size on a log scale of the starting mass, then shrinking in proportion to M, as the horizon does.
    const r0 = base * (0.05 + 0.13 * Math.max(0, Math.min(1, (Math.log10(D.mass_kg) - 4) / 36)))
    const r = m > 0 ? r0 * (m / D.mass_kg) : 0
    // Halo.
    const R = r + base * (0.08 + 0.5 * heat)
    const gr = g.createRadialGradient(cx, cy, r * 0.9, cx, cy, R)
    gr.addColorStop(0, rgb(col, 0.1 + 0.85 * heat))
    gr.addColorStop(0.35, rgb(col, 0.05 + 0.3 * heat))
    gr.addColorStop(1, rgb(col, 0))
    g.fillStyle = gr
    g.beginPath()
    g.arc(cx, cy, R, 0, Math.PI * 2)
    g.fill()
    // Sparks: emission rate follows the temperature on a log scale.
    if (!still) {
      const rate = 4 + 400 * heat ** 2
      const k = rate * dt
      for (let i = 0; i < k || (Math.random() < k - Math.floor(k) && i < k + 1); i++) {
        const a = Math.random() * Math.PI * 2
        const sp = base * (0.15 + 0.5 * Math.random()) * (0.4 + heat)
        sparks.current.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1 })
      }
      if (sparks.current.length > 900) sparks.current.splice(0, sparks.current.length - 900)
    }
    for (const s of sparks.current) {
      s.x += s.vx * dt
      s.y += s.vy * dt
      s.life -= dt * 0.9
      g.fillStyle = rgb(col, Math.max(0, s.life) * (0.25 + 0.75 * heat))
      g.fillRect(s.x - 1, s.y - 1, 2, 2)
    }
    sparks.current = sparks.current.filter((s) => s.life > 0)
    // The horizon itself.
    if (r > 0) {
      g.fillStyle = '#000'
      g.beginPath()
      g.arc(cx, cy, r, 0, Math.PI * 2)
      g.fill()
      g.strokeStyle = rgb(col, 0.25 + 0.6 * heat)
      g.lineWidth = 1.5
      g.stroke()
      g.lineWidth = 1
    } else {
      const f = g.createRadialGradient(cx, cy, 0, cx, cy, base * 0.6)
      f.addColorStop(0, 'rgba(255,255,255,0.9)')
      f.addColorStop(1, 'rgba(160,190,255,0)')
      g.fillStyle = f
      g.fillRect(0, 0, size.w, size.h)
    }
    g.fillStyle = INK.muted
    g.font = `11px ${MONO}`
    g.textAlign = 'center'
    g.fillText('colour from the Hawking temperature · not to scale', cx, size.h - 14)
    const el = hud.current
    if (el)
      el.textContent =
        `mass ${sci(m, 3)} kg\n` +
        (idx ? `left ${duration(left, 3)}\nof ${duration(D.lifetime_s, 3)}` : `lifetime ${duration(D.lifetime_s, 3)}`)
  })
  return (
    <div className="stage obs-stage" ref={ref} style={{ cursor: 'default' }} role="img" aria-label="A black hole glowing with Hawking radiation">
      <canvas ref={canvas} />
      <div className="stage-tl">
        <span>Hawking radiation</span>
        <span className="muted">a hole radiates like a black body at T_H</span>
      </div>
      <div className="hud" ref={hud} aria-live="off" />
      <div className="fr-actions">
        <button
          type="button"
          className="btn primary"
          onClick={() => {
            if (play.current.s >= 1) play.current.s = 0
            setPlaying((p) => !p)
          }}
        >
          {playing ? 'Pause' : play.current.s >= 1 ? 'Again' : 'Evaporate it'}
        </button>
        {play.current.s > 0 && (
          <button
            type="button"
            className="btn"
            onClick={() => {
              play.current.s = 0
              setPlaying(false)
            }}
          >
            Reset
          </button>
        )}
      </div>
    </div>
  )
}

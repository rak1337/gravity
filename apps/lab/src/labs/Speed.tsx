import { useEffect, useMemo, useRef, useState } from 'react'
import { useEngine, useFrame, usePersist, useSize, fit, reducedMotion } from '../lib/hooks.ts'
import { duration, fix, nines, sci, speed, sup } from '../lib/format.ts'
import { LabHead, Notes, Problem, Readout, Readouts, Section, Slider, Tag, Tex, Toggle, NumberField } from '../lib/ui.tsx'
import { Plot } from '../lib/Plot.tsx'
import { INK, blackbody, rgb } from '../lib/color.ts'
import { stars } from '../lib/sky.ts'
import { Flight } from './Flight.tsx'

/** Speeds are held as k = γ − 1 (kinetic energy over rest energy): exact from walking pace to cosmic rays. */
const fromBeta = (b: number) => {
  const g = 1 / Math.sqrt(1 - b * b)
  return (b * b * g * g) / (g + 1)
}
const betaOf = (k: number) => Math.sqrt(k * (k + 2)) / (k + 1)

const PRESETS: [string, number][] = [
  ['Walking', fromBeta(1.4 / 299792458)],
  ['Airliner', fromBeta(250 / 299792458)],
  ['ISS', fromBeta(7660 / 299792458)],
  ['Parker Probe', fromBeta(191700 / 299792458)],
  ['0.5 c', fromBeta(0.5)],
  ['0.9 c', fromBeta(0.9)],
  ['0.99 c', fromBeta(0.99)],
  ['Muon storage ring', 28.3],
  ['LHC proton', 7246],
  ['“Oh-My-God” particle', 3.4e11],
]

export default function Speed() {
  const [k, setK] = usePersist('speed.k', 1.294)
  const kin = useEngine('sr.kinematics', { kinetic_over_rest: k, rest_energy_ev: 938272088 })
  const beta = betaOf(k)
  const gamma = k + 1
  const curve = useEngine('sr.curve', { n: 400, min_one_minus_beta: 1e-24 })
  const dop = useEngine('sr.doppler', { beta: Math.min(beta, 1 - 1e-15), n: 361 })
  const K = kin.data

  return (
    <div className="lab">
      <LabHead
        kicker="Special relativity"
        title="How fast is fast enough?"
        lede={
          <>
            Motion alone slows a clock by the Lorentz factor γ. At walking pace that is a part in 10{sup(17)}; at the
            LHC it is seven thousand. Fly through a lattice of beacons at rest, then drag the speed and watch a light clock fall behind, and the sky crowd forward and
            turn blue.
          </>
        }
      />
      <Flight k={k} setK={setK} K={K} />
      <div className="split">
        <div style={{ display: 'grid', gap: 16, minWidth: 0 }}>
          <Sky beta={beta} gamma={gamma} />
          <LightClocks beta={beta} gamma={gamma} />
        </div>
        <div className="panel">
          <h4>Speed</h4>
          <Slider
            label="Kinetic energy ÷ rest energy (γ − 1)"
            value={k}
            min={1e-18}
            max={1e12}
            log
            onChange={setK}
            format={(v) => sci(v, 3)}
            hint="A log scale, so walking and cosmic rays share one slider."
          />
          <NumberField label="or type γ" value={Number(gamma.toPrecision(8))} onChange={(g) => g >= 1 && setK(g - 1)} />
          <div className="chips">
            {PRESETS.map(([n, v]) => (
              <button key={n} type="button" className="chip" aria-pressed={Math.abs(Math.log(v / k)) < 1e-3} onClick={() => setK(v)}>
                {n}
              </button>
            ))}
          </div>
          <Problem error={kin.error} />
          {K && (
            <>
              <div>
                <div className="muted small">
                  Lorentz factor γ <Tag kind={K.kind} />
                </div>
                <div className="big-num" style={{ color: 'var(--gold)' }}>
                  {K.gamma < 1.0001 ? `1 + ${sci(K.gamma_minus_one, 4)}` : sci(K.gamma, 6)}
                </div>
              </div>
              <Readouts>
                <Readout label="β = v/c" value={nines(K.one_minus_beta)} />
                <Readout label="Speed" value={speed(K.speed_mps)} />
                <Readout label="Clock loses per day" value={duration(Math.abs(K.per_day_s))} tone="slow" />
                <Readout label="1 year aboard" value={duration(K.gamma * 365.25 * 86400)} sub="passes at rest" tone="gold" />
                <Readout label="Length contraction" value={sci(K.length_contraction, 5)} sub="1/γ" />
                <Readout label="Rapidity φ" value={sci(K.rapidity, 5)} sub="adds linearly" />
                <Readout label="Doppler ahead" value={`×${sci(K.doppler_approach, 4)}`} tone="fast" />
                <Readout label="Doppler behind" value={`×${sci(K.doppler_recede, 4)}`} tone="slow" />
                {K.energy_ev !== null && <Readout label="Proton energy" value={`${sci(K.energy_ev, 4)} eV`} />}
              </Readouts>
            </>
          )}
        </div>
      </div>

      <div className="cols-2">
        <Section title="γ across twenty-four decades">
          {curve.data && (
            <Plot
              name="lorentz-factor"
              series={[
                { label: 'γ', x: curve.data.one_minus_beta, y: curve.data.gamma, color: INK.gold, width: 2 },
                { label: 'dτ/dt', x: curve.data.one_minus_beta, y: curve.data.rate, color: INK.slow, dash: [4, 4] },
              ]}
              xScale="log"
              yScale="log"
              xLabel="1 − β"
              yLabel="γ and dτ/dt"
              points={K ? [{ x: K.one_minus_beta, y: K.gamma, color: INK.ink, label: 'you' }] : []}
              xDomain={[1e-24, 1]}
              height={300}
            />
          )}
        </Section>
        <Section title="Where light appears to come from">
          {dop.data && (
            <Plot
              name="aberration-doppler"
              series={[
                { label: 'apparent angle θ′', x: dop.data.theta.map(deg), y: dop.data.aberrated.map(deg), color: INK.light, width: 2 },
                { label: 'no motion', x: [0, 180], y: [0, 180], color: INK.muted, dash: [3, 5] },
              ]}
              xLabel="direction in the rest frame θ (°)"
              yLabel="direction seen aboard θ′ (°)"
              height={300}
              xDomain={[0, 180]}
              yDomain={[0, 180]}
            />
          )}
        </Section>
      </div>
      <div className="cols-2">
        <Section title="Doppler factor around the sky">
          {dop.data && (
            <Plot
              name="doppler-factor"
              series={[{ label: 'frequency ×', x: dop.data.aberrated.map(deg), y: dop.data.doppler, color: INK.fast, width: 2 }]}
              yScale="log"
              xLabel="apparent angle from the direction of travel θ′ (°)"
              yLabel="observed ÷ emitted frequency"
              height={260}
              xDomain={[0, 180]}
            />
          )}
        </Section>
        <Compose />
      </div>
      <Notes>
        <Tex block>{String.raw`\gamma = \frac{1}{\sqrt{1-\beta^2}},\quad \frac{d\tau}{dt}=\frac1\gamma,\quad \cos\theta' = \frac{\cos\theta+\beta}{1+\beta\cos\theta},\quad D = \frac{1}{\gamma(1-\beta\cos\theta')}`}</Tex>
        <p>
          The engine holds speed as γ − 1 or 1 − β, whichever keeps the digits: at 0.99999999 c the naive 1 − β² loses
          half its precision. The sky is rendered with the same formulas per star: positions are aberrated, colours are
          blackbody spectra at temperature D·T, and brightness scales as D⁴ (bolometric), clamped for display.
        </p>
      </Notes>
    </div>
  )
}

const deg = (r: number) => (r * 180) / Math.PI

function Sky({ beta, gamma }: { beta: number; gamma: number }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const cat = useMemo(() => stars(4200), [])
  const [colour, setColour] = useState(true)
  const [beam, setBeam] = useState(true)
  useEffect(() => {
    const c = canvas.current
    if (!c || !size.w) return
    const W = size.w
    const H = size.h
    const g = fit(c, W, H)
    g.fillStyle = '#020306'
    g.fillRect(0, 0, W, H)
    const cx = W / 2
    const cy = H / 2
    const R = Math.min(W, H) * 0.47
    // The full sky as an azimuthal-equidistant map: centre is straight ahead, the rim straight behind.
    g.strokeStyle = '#ffffff14'
    g.lineWidth = 1
    g.fillStyle = '#ffffff40'
    g.font = '11px "Literata Variable", Georgia, serif'
    for (const a of [30, 60, 90, 120, 150, 180]) {
      g.beginPath()
      g.arc(cx, cy, (R * a) / 180, 0, Math.PI * 2)
      g.stroke()
      g.fillText(`${a}°`, cx + (R * a) / 180 + 3, cy - 3)
    }
    // Blueshifted CMB straight ahead: T = 2.725 K × D, visible once D ≳ 300.
    const Dfwd = gamma * (1 + beta)
    const Tc = 2.725 * Dfwd
    if (Tc > 600) {
      const col = blackbody(Tc)
      const glow = Math.min(1, ((Tc - 600) / 3000) ** 0.7)
      const rr = R * Math.min(1, 2.2 / Math.sqrt(Dfwd / 100))
      const gr = g.createRadialGradient(cx, cy, 0, cx, cy, rr)
      gr.addColorStop(0, rgb(col, glow))
      gr.addColorStop(1, rgb(col, 0))
      g.fillStyle = gr
      g.fillRect(cx - rr, cy - rr, 2 * rr, 2 * rr)
    }
    g.globalCompositeOperation = 'lighter'
    for (const s of cat) {
      const ct = s.z // direction of travel is +z
      const ctp = (ct + beta) / (1 + beta * ct)
      const th = Math.acos(Math.max(-1, Math.min(1, ctp)))
      const D = gamma * (1 + beta * ct) // = 1/(γ(1 − β cos θ'))
      const T = colour ? s.T * D : s.T
      if (colour && T < 900) continue
      // Bolometric beaming D⁴, shown through a logarithmic tone map so a thousandfold boost still reads.
      let L = s.b * (beam ? D ** 4 : 1)
      if (colour && T < 1600) L *= (T - 900) / 700
      const v = Math.log10(1 + 9 * L)
      if (v < 0.04) continue
      const ph = Math.atan2(s.y, s.x)
      const r = (R * th) / Math.PI
      const x = cx + r * Math.cos(ph)
      const y = cy + r * Math.sin(ph)
      const col = blackbody(T)
      const rad = 0.35 + Math.min(1.5, 0.42 * v)
      g.fillStyle = rgb(col, Math.min(0.9, 0.12 + 0.3 * v))
      g.beginPath()
      g.arc(x, y, rad, 0, Math.PI * 2)
      g.fill()
      if (v > 2.6) {
        g.fillStyle = rgb(col, Math.min(0.08, (v - 2.6) / 14))
        g.beginPath()
        g.arc(x, y, rad * 3, 0, Math.PI * 2)
        g.fill()
      }
    }
    g.globalCompositeOperation = 'source-over'
    g.strokeStyle = '#ffffff30'
    g.beginPath()
    g.arc(cx, cy, R, 0, Math.PI * 2)
    g.stroke()
    // crosshair at the direction of travel
    g.strokeStyle = INK.gold
    g.beginPath()
    g.moveTo(cx - 8, cy)
    g.lineTo(cx - 3, cy)
    g.moveTo(cx + 3, cy)
    g.lineTo(cx + 8, cy)
    g.moveTo(cx, cy - 8)
    g.lineTo(cx, cy - 3)
    g.moveTo(cx, cy + 3)
    g.lineTo(cx, cy + 8)
    g.stroke()
  }, [cat, beta, gamma, size, colour, beam])
  const half = Math.acos(beta) // rest-frame hemisphere ahead maps inside this apparent angle... reversed below
  const ahead = deg(Math.acos(beta)) // stars at θ = 90° appear at θ' = acos(β)
  void half
  return (
    <div className="stage" ref={ref} style={{ height: 'min(70vw, 460px)' }} role="img" aria-label={`The whole sky seen from a ship at β = ${fix(beta, 6)}`}>
      <canvas ref={canvas} />
      <div className="stage-tl">
        <span>The whole sky from the ship</span>
        <span className="muted">centre: straight ahead · rim: straight behind</span>
      </div>
      <div className="stage-cap" style={{ pointerEvents: 'auto' }}>
        <span>
          Half the sky now fits inside <b>{fix(ahead, 1)}°</b> of the bow
        </span>
        <span className="row">
          <Toggle label="Doppler colour" on={colour} onChange={setColour} />
          <Toggle label="Beaming" on={beam} onChange={setBeam} />
        </span>
      </div>
    </div>
  )
}

function LightClocks({ beta, gamma }: { beta: number; gamma: number }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const t = useRef(0)
  const [ticks, setTicks] = useState<[number, number]>([0, 0])
  const still = reducedMotion()
  useEffect(() => {
    t.current = 0
  }, [beta])
  useFrame((_, dt) => {
    const c = canvas.current
    if (!c || !size.w) return
    t.current += still ? 0 : dt
    const W = size.w
    const H = size.h
    const g = fit(c, W, H)
    g.clearRect(0, 0, W, H)
    const T0 = 1.6 // seconds per tick for the clock at rest
    const L = H - 70 // mirror separation
    const cLight = (2 * L) / T0 // px per second
    const left = Math.min(150, W * 0.28)
    const top = 34
    const time = t.current
    // rest clock
    const ph = (time % T0) / T0
    const yRest = top + L - L * (1 - Math.abs(1 - 2 * ph))
    drawClock(g, left / 2, top, L, yRest, INK.ink)
    // moving clock: same mirrors, moving right at βc; its ticks take γ T0
    const span = W - left - 20
    const vx = beta * cLight
    const x0 = left + 10 + ((vx * time) % span)
    const Tm = gamma * T0
    const pm = (time % Tm) / Tm
    const yMove = top + L - L * (1 - Math.abs(1 - 2 * pm))
    // zig-zag light path for the last two ticks
    g.strokeStyle = INK.light + '55'
    g.lineWidth = 1
    g.beginPath()
    const steps = 160
    for (let i = 0; i <= steps; i++) {
      const tt = time - (i / steps) * Math.min(time, 2 * Tm)
      const xx = left + 10 + ((vx * tt) % span)
      const p = (tt % Tm) / Tm
      const yy = top + L - L * (1 - Math.abs(1 - 2 * p))
      if (i === 0 || xx > left + 10 + ((vx * (tt + (Tm * 2) / steps)) % span)) g.moveTo(xx, yy)
      else g.lineTo(xx, yy)
    }
    g.stroke()
    drawClock(g, x0, top, L, yMove, INK.gold)
    g.fillStyle = INK.muted
    g.font = 'italic 12px \"Literata Variable\", Georgia, serif'
    g.textAlign = 'center'
    g.fillText('at rest', left / 2, H - 14)
    g.fillText(`moving at ${beta < 0.001 ? sci(beta, 2) : fix(beta, 4)} c`, Math.min(W - 70, Math.max(left + 70, x0)), H - 14)
    g.strokeStyle = '#ffffff12'
    g.beginPath()
    g.moveTo(left + 0.5, 10)
    g.lineTo(left + 0.5, H - 10)
    g.stroke()
    const a = Math.floor(time / T0)
    const b = Math.floor(time / Tm)
    if (a !== ticks[0] || b !== ticks[1]) setTicks([a, b])
  })
  return (
    <div className="stage" ref={ref} style={{ height: 230 }} role="img" aria-label="Two light clocks; the moving one ticks more slowly">
      <canvas ref={canvas} />
      <div className="stage-tl" style={{ left: 'auto', right: 12, textAlign: 'right' }}>
        <span>
          ticks: rest <b style={{ color: INK.ink }}>{ticks[0]}</b> · moving <b style={{ color: INK.gold }}>{ticks[1]}</b>
        </span>
        <span className="muted">light covers the longer diagonal at the same speed c</span>
      </div>
    </div>
  )
}

function drawClock(g: CanvasRenderingContext2D, x: number, top: number, L: number, y: number, col: string) {
  g.strokeStyle = col
  g.lineWidth = 2
  g.beginPath()
  g.moveTo(x - 16, top)
  g.lineTo(x + 16, top)
  g.moveTo(x - 16, top + L)
  g.lineTo(x + 16, top + L)
  g.stroke()
  const gr = g.createRadialGradient(x, y, 0, x, y, 12)
  gr.addColorStop(0, INK.light)
  gr.addColorStop(1, 'rgba(127,227,212,0)')
  g.fillStyle = gr
  g.beginPath()
  g.arc(x, y, 12, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#fff'
  g.beginPath()
  g.arc(x, y, 2.5, 0, Math.PI * 2)
  g.fill()
}

function Compose() {
  const [u, setU] = usePersist('speed.u', 0.75)
  const [v, setV] = usePersist('speed.v', 0.75)
  const r = useEngine('sr.compose', { u, v })
  return (
    <Section title="Adding velocities" aside={<Tag kind={r.data?.kind} />}>
      <p>A ship at u fires a probe forward at v relative to itself. Speeds never add past c; rapidities do add.</p>
      <Slider label="Ship u" value={u} min={-0.999} max={0.999} onChange={setU} format={(x) => `${fix(x, 3)} c`} />
      <Slider label="Probe v (relative to ship)" value={v} min={-0.999} max={0.999} onChange={setV} format={(x) => `${fix(x, 3)} c`} />
      <Problem error={r.error} />
      {r.data && (
        <Readouts>
          <Readout label="Relativistic" value={`${fix(r.data.result, 6)} c`} tone="gold" />
          <Readout label="Galilean u + v" value={`${fix(r.data.galilean, 3)} c`} sub={Math.abs(r.data.galilean) > 1 ? 'faster than light: wrong' : undefined} />
          <Readout label="Rapidity sum" value={fix(r.data.rapidity_sum, 5)} sub="tanh⁻¹u + tanh⁻¹v" />
        </Readouts>
      )}
      <Tex block>{String.raw`w = \frac{u+v}{1+uv/c^2}`}</Tex>
    </Section>
  )
}

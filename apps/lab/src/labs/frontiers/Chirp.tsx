import { useEffect, useRef, useState } from 'react'
import { fit, reducedMotion, useEngine, useFrame, useLatest, usePersist, useSize } from '../../lib/hooks.ts'
import { duration, fix, length, sci } from '../../lib/format.ts'
import { Notes, Problem, Readout, Readouts, Section, Seg, Slider, Tag, Tex } from '../../lib/ui.tsx'
import { Plot } from '../../lib/Plot.tsx'
import { INK } from '../../lib/color.ts'
import type { ResultOf } from '@gravity/engine'
import { MONO, interp, mix } from './shared.ts'

type C = ResultOf<'gw.chirp'>

export const EVENTS = [
  ['GW150914', 36, 29, 410],
  ['GW170817', 1.46, 1.27, 40],
  ['GW190521', 85, 66, 5300],
  ['Supermassive pair', 4e6, 3e6, 1000],
] as const

export type Pace = '1' | '0.1' | '0.02'

export function Chirp() {
  const [m1, setM1] = usePersist('fr.gw.m1', 36)
  const [m2, setM2] = usePersist('fr.gw.m2', 29)
  const [dist, setDist] = usePersist('fr.gw.d', 410)
  const [fLow, setFLow] = usePersist('fr.gw.f', 20)
  const [cycles, setCycles] = usePersist('fr.gw.n', 40)
  const [pace, setPace] = usePersist<Pace>('fr.gw.pace', '0.1')
  const live = useEngine('gw.chirp', { m1, m2, distance_mpc: dist, f_low: fLow, cycles })
  const D = live.data
  return (
    <div className="fr-scene">
      <div className="split wide">
        <Ring D={D} pace={Number(pace)} />
        <div className="panel">
          <h4>Two holes, spiralling in</h4>
          <div className="chips">
            {EVENTS.map(([n, a, b, d]) => (
              <button
                key={n}
                type="button"
                className="chip"
                aria-pressed={m1 === a && m2 === b && dist === d}
                onClick={() => {
                  setM1(a)
                  setM2(b)
                  setDist(d)
                  setFLow(a > 1e3 ? 1e-4 : 20)
                }}
              >
                {n}
              </button>
            ))}
          </div>
          <Slider label="Mass 1" value={m1} min={0.5} max={1e8} log onChange={setM1} format={(m) => `${sci(m, 3)} M☉`} />
          <Slider label="Mass 2" value={m2} min={0.5} max={1e8} log onChange={setM2} format={(m) => `${sci(m, 3)} M☉`} />
          <Slider label="Distance" value={dist} min={1} max={2e4} log onChange={setDist} format={(d) => `${sci(d, 3)} Mpc`} />
          <Slider label="Band starts at" value={fLow} min={1e-5} max={100} log onChange={setFLow} format={(f) => `${sci(f, 3)} Hz`} hint="LIGO ≈ 20 Hz, LISA ≈ 0.1 mHz" />
          <Seg label="Cycles shown" value={String(cycles) as '20' | '40' | '120' | '256'} options={[['20', '20'], ['40', '40'], ['120', '120'], ['256', '256']]} onChange={(v) => setCycles(Number(v))} />
          <Seg label="Playback" value={pace} options={[['1', 'real time'], ['0.1', '1/10'], ['0.02', '1/50']]} onChange={setPace} />
          <Problem error={live.error} />
          {D && (
            <Readouts>
              <Readout label="Chirp mass" value={`${fix(D.chirp_mass_solar, 3)} M☉`} sub="the one mass the waveform pins down" tone="gold" />
              <Readout label="Peak strain" value={sci(D.peak_strain, 3)} sub={`a 4 km arm moves ${length(D.arm_change_m, 3)}`} tone="slow" />
              <Readout label="In band for" value={duration(D.time_in_band_s, 3)} sub={`${sci(D.cycles_in_band, 3)} cycles`} />
              <Readout label="Merger frequency" value={`${sci(D.f_isco, 3)} Hz`} sub="at the innermost stable orbit" tone="fast" />
            </Readouts>
          )}
          {D && <Listen D={D} />}
          {D && <Tag kind={D.kind} />}
        </div>
      </div>
      {D && (
        <div className="cols-2">
          <Section title="The waveform" aside={<Tag kind={D.kind} />}>
            <Plot
              name="chirp-strain"
              series={[{ label: 'h₊', x: D.t, y: D.h_plus, color: INK.light, width: 1.25 }]}
              xLabel="time before merger, s"
              yLabel="strain h₊"
              formatY={(y) => sci(y, 2)}
            />
          </Section>
          <Section title="Frequency sweeps up" aside={<Tag kind={D.kind} />}>
            <Plot
              name="chirp-frequency"
              series={[{ label: 'GW frequency, Hz', x: D.t, y: D.freq, color: INK.gold, width: 2 }]}
              yScale="log"
              xLabel="time before merger, s"
              yLabel="frequency, Hz"
              markers={[{ y: D.f_isco, label: 'ISCO', color: INK.slow }]}
            />
          </Section>
        </div>
      )}
      <div className="section">
        <header>
          <h3>Ripples that stretch clocks and rulers</h3>
        </header>
        <p>
          A passing gravitational wave stretches space one way and squeezes it the other, then swaps, twice per orbit. The
          ring on the left is a circle of free-falling test masses, with the strain exaggerated by many orders of
          magnitude so you can see it: the real distortion of a LIGO arm is a thousandth of a proton.
        </p>
        <p>
          The pitch and loudness rise together as the orbit tightens: the chirp. Its rate of sweep fixes the chirp mass
          alone, which is why that combination is the best-measured number in every detection.
        </p>
      </div>
      <Notes>
        <Tex block>{String.raw`\mathcal M = \frac{(m_1m_2)^{3/5}}{(m_1+m_2)^{1/5}},\quad \tau(f) = \frac{5}{256}\Big(\frac{G\mathcal M}{c^3}\Big)^{-5/3}(\pi f)^{-8/3},\quad h = \frac{4}{d}\Big(\frac{G\mathcal M}{c^2}\Big)^{5/3}\Big(\frac{\pi f}{c}\Big)^{2/3}`}</Tex>
        <p>
          Quadrupole order, face-on, circular orbits, no cosmological redshift, cut at the Schwarzschild ISCO. Real
          templates add post-Newtonian phase terms, spins, the merger and the ringdown from numerical relativity.
        </p>
      </Notes>
    </div>
  )
}

/** A ring of free test masses distorted by h₊. */
export function Ring({ D, pace }: { D: C | null; pace: number }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const hud = useRef<HTMLDivElement>(null)
  const still = reducedMotion()
  const clock = useRef(0)
  useEffect(() => {
    clock.current = 0
  }, [D])
  const st = useLatest({ D, size, pace, still })
  useFrame((_t, dt) => {
    const c = canvas.current
    const { D, size, pace, still } = st.current
    if (!c || !size.w || !D || !D.t.length) return
    const g = fit(c, size.w, size.h)
    g.clearRect(0, 0, size.w, size.h)
    const t0 = D.t[0]!
    const span = -t0
    // Wall-clock duration of one pass, with a pause at the end.
    const wall = span / pace
    const hold = Math.max(0.8, wall * 0.15)
    if (!still) clock.current = (clock.current + dt) % (wall + hold)
    else clock.current = wall * 0.97
    const tNow = Math.min(0, t0 + Math.min(clock.current, wall) * pace)
    const h = interp(D.t, D.h_plus, tNow)
    const f = interp(D.t, D.freq, tNow)
    const u = h / D.peak_strain // −1 … 1
    const amp = 0.28 * u
    const cx = size.w / 2
    const cy = size.h * 0.44
    const R = Math.min(size.w, size.h) * 0.27
    // Faint reference circle and axes.
    g.strokeStyle = 'rgba(255,255,255,0.08)'
    g.setLineDash([3, 5])
    g.beginPath()
    g.arc(cx, cy, R, 0, Math.PI * 2)
    g.stroke()
    g.setLineDash([])
    // Strain field as a quadrupole shading.
    const q = g.createRadialGradient(cx, cy, 0, cx, cy, R * 1.8)
    q.addColorStop(0, mix(INK.light, INK.light, 0, 0.06 * Math.abs(u)))
    q.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = q
    g.fillRect(0, 0, size.w, size.h)
    const N = 48
    for (let ring = 0; ring < 3; ring++) {
      const rr = R * (0.45 + 0.275 * ring)
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2
        const x = Math.cos(a) * rr
        const y = Math.sin(a) * rr
        const px = cx + x * (1 + amp / 2)
        const py = cy - y * (1 - amp / 2)
        const lean = Math.cos(2 * a) * u
        g.fillStyle = lean > 0 ? mix(INK.light, INK.slow, Math.min(1, lean), 0.9) : mix(INK.light, INK.fast, Math.min(1, -lean), 0.9)
        g.beginPath()
        g.arc(px, py, ring === 2 ? 3 : 2, 0, Math.PI * 2)
        g.fill()
      }
    }
    // Strip with the waveform and a playhead.
    const sy = size.h * 0.86
    const sh = size.h * 0.08
    const sx0 = 24
    const sx1 = size.w - 24
    g.strokeStyle = 'rgba(127,227,212,0.55)'
    g.beginPath()
    const n = D.t.length
    for (let i = 0; i < n; i++) {
      const x = sx0 + ((D.t[i]! - t0) / span) * (sx1 - sx0)
      const y = sy - (D.h_plus[i]! / D.peak_strain) * sh
      if (i) g.lineTo(x, y)
      else g.moveTo(x, y)
    }
    g.stroke()
    const px = sx0 + ((tNow - t0) / span) * (sx1 - sx0)
    g.strokeStyle = INK.gold
    g.beginPath()
    g.moveTo(px, sy - sh * 1.4)
    g.lineTo(px, sy + sh * 1.4)
    g.stroke()
    g.fillStyle = INK.muted
    g.font = `11px ${MONO}`
    g.textAlign = 'center'
    g.fillText('test masses in free fall, strain exaggerated about 10²⁰ times', cx, size.h - 10)
    const el = hud.current
    if (el) el.textContent = `t ${tNow < -1 ? duration(-tNow, 3) : `${sci(-tNow * 1e3, 3)} ms`} to merger\nf ${sci(f, 3)} Hz\nh ${sci(h, 3)}`
  })
  return (
    <div className="stage obs-stage" ref={ref} style={{ cursor: 'default' }} role="img" aria-label="A ring of test masses stretched and squeezed by a gravitational wave">
      <canvas ref={canvas} />
      <div className="stage-tl">
        <span>h₊ polarisation</span>
        <span className="muted">wave travelling towards you</span>
      </div>
      <div className="hud" ref={hud} aria-live="off" />
    </div>
  )
}

/** Play the engine's waveform as sound, at true pitch or shifted up. */
export function Listen({ D }: { D: C }) {
  const [playing, setPlaying] = useState<number | null>(null)
  const ctx = useRef<AudioContext | null>(null)
  useEffect(() => () => void ctx.current?.close(), [])
  const play = (shift: number) => {
    const ac = (ctx.current ??= new AudioContext())
    const rate = ac.sampleRate
    const span = -D.t[0]!
    const secs = Math.min(span / shift, 12)
    const len = Math.max(1, Math.floor(secs * rate))
    const buf = ac.createBuffer(1, len, rate)
    const out = buf.getChannelData(0)
    const t0 = -secs * shift
    for (let i = 0; i < len; i++) {
      const t = t0 + (i / rate) * shift
      out[i] = (0.8 * interp(D.t, D.h_plus, t)) / D.peak_strain
    }
    // Short fades so the clip does not click.
    const fade = Math.min(len >> 3, Math.floor(rate * 0.01))
    for (let i = 0; i < fade; i++) {
      out[i]! *= i / fade
      out[len - 1 - i]! *= i / fade
    }
    const src = ac.createBufferSource()
    src.buffer = buf
    src.connect(ac.destination)
    src.onended = () => setPlaying(null)
    void ac.resume()
    src.start()
    setPlaying(shift)
  }
  const audible = D.f_isco > 15
  return (
    <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
      <button type="button" className="btn primary" disabled={!audible || playing !== null} onClick={() => play(1)}>
        {playing === 1 ? 'Playing…' : 'Listen'}
      </button>
      <button type="button" className="btn" disabled={playing !== null || D.f_isco * 8 < 15} onClick={() => play(8)}>
        {playing === 8 ? 'Playing…' : 'Listen, 8× pitch'}
      </button>
      {!audible && <span className="muted small">Below human hearing at true pitch.</span>}
    </div>
  )
}

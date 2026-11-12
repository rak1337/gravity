import { useEffect, useRef, useState } from 'react'
import type { ResultOf } from '@gravity/engine'
import { fit, useEngine, useFrame, usePersist, useSize, reducedMotion } from '../lib/hooks.ts'
import { fix, sci, nines } from '../lib/format.ts'
import { LabHead, Notes, Problem, Readout, Readouts, Section, Slider, Tag, Tex, Toggle } from '../lib/ui.tsx'
import { Plot } from '../lib/Plot.tsx'
import { INK } from '../lib/color.ts'

type Rocket = ResultOf<'sr.rocket'>

const TRIPS: [string, number][] = [
  ['Proxima b', 4.2465],
  ['Vega', 25],
  ['Pleiades', 444],
  ['Galactic centre', 26670],
  ['Andromeda', 2.5e6],
]

/** Linear interpolation of `ys` at `x` on ascending `xs`. */
function lerp(xs: number[], ys: number[], x: number) {
  let lo = 0
  let hi = xs.length - 1
  if (x <= xs[0]!) return ys[0]!
  if (x >= xs[hi]!) return ys[hi]!
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1
    if (xs[m]! <= x) lo = m
    else hi = m
  }
  const f = (x - xs[lo]!) / (xs[hi]! - xs[lo]!)
  return ys[lo]! + f * (ys[hi]! - ys[lo]!)
}

function niceStep(span: number, n: number) {
  const raw = span / n
  const p = 10 ** Math.floor(Math.log10(raw))
  const m = raw / p
  return (m < 1.5 ? 1 : m < 3 ? 2 : m < 7 ? 5 : 10) * p
}

const tick = (v: number) => (Math.abs(v) >= 1e5 ? sci(v, 2) : String(Number(v.toPrecision(4))))
const years = (y: number) => (Math.abs(y) >= 1e4 ? `${sci(y, 3)} yr` : `${fix(y, Math.abs(y) < 10 ? 2 : 1)} yr`)

export default function Journey() {
  const [dist, setDist] = usePersist('journey.d', 4.2465)
  const [accel, setAccel] = usePersist('journey.g', 1)
  const [capOn, setCapOn] = usePersist('journey.capOn', false)
  const [cap, setCap] = usePersist('journey.cap', 0.5)
  const [round, setRound] = usePersist('journey.round', true)
  const rocket = useEngine('sr.rocket', { distance_ly: dist, accel_g: accel, max_beta: capOn ? cap : null, round_trip: round, n: 800 })
  const R = rocket.data
  const [p, setP] = useState(0.62)
  const [playing, setPlaying] = useState(!reducedMotion())
  useFrame((_, dt) => setP((q) => (q + dt / 14) % 1), playing)

  const at = R ? sample(R, p * R.earth_time_yr) : null

  return (
    <div className="lab">
      <LabHead
        kicker="Journeys"
        title="The traveller comes home younger"
        lede={
          <>
            A ship accelerates at a steady 1 g, flips, decelerates, and comes back. Everyone agrees on who aged less:
            the one whose path through spacetime bent. The gold ticks are the ship's clock; the lines show what the
            crew would call &ldquo;now&rdquo; on Earth, and what they actually see.
          </>
        }
      />
      <div className="split wide">
        <div style={{ display: 'grid', gap: 12, minWidth: 0 }}>
          <Minkowski r={R} p={p} />
          <div className="row">
            <button type="button" className="btn" onClick={() => setPlaying(!playing)} aria-pressed={playing}>
              {playing ? 'Pause' : 'Play'}
            </button>
            <input
              type="range"
              min={0}
              max={1000}
              value={Math.round(p * 1000)}
              onChange={(e) => {
                setPlaying(false)
                setP(Number(e.target.value) / 1000)
              }}
              style={{ flex: 1, minWidth: 160, '--u': `${p * 100}%` } as React.CSSProperties}
              aria-label="Position along the journey (Earth time)"
            />
          </div>
          {at && R && (
            <Readouts>
              <Readout label="Earth clock" value={years(at.t)} />
              <Readout label="Ship clock" value={years(at.tau)} tone="gold" />
              <Readout label="Distance from Earth" value={`${dist < 1e4 ? fix(at.x, 3) : sci(at.x, 3)} ly`} />
              <Readout label="Speed" value={at.beta > 0.999 ? nines(1 - at.beta) : `${fix(at.beta, 4)} c`} sub={`γ = ${sci(at.gamma, 4)}`} />
              <Readout label="Earth as seen from ship" value={years(at.t - at.x)} sub="light leaving Earth then arrives now" tone="light" />
              <Readout label="Earth's “now” for the crew" value={years(at.t - at.b * at.x)} sub="ship's line of simultaneity" />
            </Readouts>
          )}
        </div>
        <div className="panel">
          <h4>Mission</h4>
          <Slider label="Distance" value={dist} min={0.1} max={3e6} log onChange={setDist} format={(v) => `${v < 1e4 ? fix(v, v < 10 ? 3 : 1) : sci(v, 3)} ly`} />
          <div className="chips">
            {TRIPS.map(([n, d]) => (
              <button key={n} type="button" className="chip" aria-pressed={Math.abs(d / dist - 1) < 1e-3} onClick={() => setDist(d)}>
                {n}
              </button>
            ))}
          </div>
          <Slider label="Proper acceleration" value={accel} min={0.05} max={20} log onChange={setAccel} format={(v) => `${fix(v, 2)} g`} />
          <div className="row">
            <Toggle label="Round trip" on={round} onChange={setRound} />
            <Toggle label="Speed limit" on={capOn} onChange={setCapOn} />
          </div>
          {capOn && <Slider label="Coast at" value={cap} min={0.01} max={0.9999} onChange={setCap} format={(v) => `${fix(v, 4)} c`} />}
          <Problem error={rocket.error} />
          {R && (
            <>
              <div>
                <div className="muted small">
                  Crew ages <Tag kind={R.kind} />
                </div>
                <div className="big-num" style={{ color: 'var(--gold)' }}>
                  {years(R.ship_time_yr)}
                </div>
                <div className="small">
                  while Earth ages <b>{years(R.earth_time_yr)}</b>
                </div>
              </div>
              <Readouts>
                <Readout label="Age gap" value={years(R.difference_yr)} tone="slow" />
                <Readout label="Peak speed" value={R.one_minus_peak_beta < 1e-3 ? `1 − ${sci(R.one_minus_peak_beta, 3)}` : `${fix(R.peak_beta, 4)} c`} sub={`γ = ${sci(R.peak_gamma, 4)}`} />
                {R.coast_yr > 0 && <Readout label="Coasting (ship)" value={years(R.coast_yr)} />}
              </Readouts>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Phase</th>
                      <th className="num">Ship</th>
                      <th className="num">Earth</th>
                    </tr>
                  </thead>
                  <tbody>
                    {R.phases.map((ph, i) => (
                      <tr key={i}>
                        <td>{ph.phase}</td>
                        <td className="num">{years(ph.ship_yr)}</td>
                        <td className="num">{years(ph.earth_yr)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>

      {R && (
        <div className="cols-2">
          <Section title="Ship clock against Earth clock">
            <Plot
              name="rocket-clocks"
              series={[
                { label: 'ship τ', x: R.t, y: R.tau, color: INK.gold, width: 2 },
                { label: 'Earth t', x: [0, R.earth_time_yr], y: [0, R.earth_time_yr], color: INK.muted, dash: [4, 4] },
              ]}
              xLabel="Earth time (yr)"
              yLabel="elapsed (yr)"
              height={260}
              markers={at ? [{ x: at.t, label: 'now', color: INK.ink }] : []}
            />
          </Section>
          <Section title="Lorentz factor along the way">
            <Plot
              name="rocket-gamma"
              series={[{ label: 'γ', x: R.tau, y: R.gamma, color: INK.slow, width: 2, fill: true }]}
              xLabel="ship time (yr)"
              yLabel="γ"
              yScale={R.peak_gamma > 20 ? 'log' : 'lin'}
              height={260}
              markers={at ? [{ x: at.tau, label: 'now', color: INK.ink }] : []}
            />
          </Section>
        </div>
      )}
      <Twin />
      <Notes>
        <Tex block>{String.raw`t = \frac{c}{a}\sinh\frac{a\tau}{c},\qquad x = \frac{c^2}{a}\left(\cosh\frac{a\tau}{c}-1\right),\qquad \beta = \tanh\frac{a\tau}{c}`}</Tex>
        <p>
          Each accelerating leg is hyperbolic motion at constant proper acceleration a; coasting legs are inertial. The
          ship's line of simultaneity has slope β in the diagram, which is why the Earth's &ldquo;now&rdquo; swings
          forward by years during the turnaround while nothing physical happens on Earth. What the crew sees is set by
          the past light cone, shown as the teal ray.
        </p>
      </Notes>
    </div>
  )
}

function sample(R: Rocket, t: number) {
  const x = lerp(R.t, R.x, t)
  const tau = lerp(R.t, R.tau, t)
  const b = lerp(R.t, R.beta, t)
  return { t, x, tau, b, beta: Math.abs(b), gamma: lerp(R.t, R.gamma, t) }
}

function Minkowski({ r, p }: { r: Rocket | null; p: number }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = canvas.current
    if (!c || !size.w || !r) return
    const W = size.w
    const H = size.h
    const g = fit(c, W, H)
    g.clearRect(0, 0, W, H)
    const T = r.earth_time_yr
    const X = Math.max(...r.x)
    const pad = { l: 56, r: 24, t: 22, b: 34 }
    // Same scale on both axes so light travels at 45°.
    const s = Math.min((W - pad.l - pad.r) / Math.max(X * 1.25, T * 0.35), (H - pad.t - pad.b) / T)
    const ox = pad.l
    const oy = H - pad.b
    const px = (x: number) => ox + x * s
    const py = (t: number) => oy - t * s
    const xMax = (W - pad.l - pad.r) / s
    // spacelike region outside the origin's light cone
    g.fillStyle = '#7fe3d408'
    g.beginPath()
    g.moveTo(px(0), py(0))
    g.lineTo(px(Math.min(xMax, T)), py(Math.min(xMax, T)))
    g.lineTo(px(xMax), py(Math.min(xMax, T)))
    g.lineTo(px(xMax), py(0))
    g.fill()
    // grid
    const step = niceStep(T, 8)
    g.font = '11px "JetBrains Mono Variable", monospace'
    g.fillStyle = INK.muted
    g.textAlign = 'right'
    g.textBaseline = 'middle'
    for (let k = 0; k * step <= T * 1.0001; k++) {
      const y = py(k * step)
      g.strokeStyle = '#ffffff0c'
      g.beginPath()
      g.moveTo(ox, y)
      g.lineTo(W - pad.r, y)
      g.stroke()
      g.fillText(tick(k * step), ox - 8, y)
    }
    const xs = niceStep(xMax, 6)
    g.textAlign = 'center'
    g.textBaseline = 'top'
    for (let k = 1; k * xs <= xMax; k++) {
      const x = px(k * xs)
      g.strokeStyle = '#ffffff0c'
      g.beginPath()
      g.moveTo(x, pad.t)
      g.lineTo(x, oy)
      g.stroke()
      g.fillText(tick(k * xs), x, oy + 6)
    }
    g.fillText('distance (light years)', ox + (W - pad.l - pad.r) / 2, H - 14)
    g.save()
    g.translate(14, pad.t + (oy - pad.t) / 2)
    g.rotate(-Math.PI / 2)
    g.textBaseline = 'middle'
    g.fillText('Earth time (years)', 0, 0)
    g.restore()
    // light cone from launch
    g.strokeStyle = INK.light + '66'
    g.setLineDash([4, 5])
    g.beginPath()
    g.moveTo(px(0), py(0))
    g.lineTo(px(Math.min(xMax, T)), py(Math.min(xMax, T)))
    g.stroke()
    g.setLineDash([])
    // Earth worldline and its ticks
    g.strokeStyle = INK.ink
    g.lineWidth = 2
    g.beginPath()
    g.moveTo(px(0), py(0))
    g.lineTo(px(0), py(T))
    g.stroke()
    // ship worldline
    g.strokeStyle = INK.gold
    g.lineWidth = 2
    g.beginPath()
    for (let i = 0; i < r.t.length; i++) {
      const X1 = px(r.x[i]!)
      const Y1 = py(r.t[i]!)
      if (i) g.lineTo(X1, Y1)
      else g.moveTo(X1, Y1)
    }
    g.stroke()
    // proper-time ticks on the ship, same spacing as Earth's grid
    g.fillStyle = INK.gold
    const tauEnd = r.tau[r.tau.length - 1]!
    for (let k = 1; k * step < tauEnd; k++) {
      const t = lerp(r.tau, r.t, k * step)
      const x = lerp(r.t, r.x, t)
      g.beginPath()
      g.arc(px(x), py(t), 3, 0, Math.PI * 2)
      g.fill()
    }
    // now
    const now = sample(r, p * T)
    const ex = px(now.x)
    const ey = py(now.t)
    // what the crew sees: the past light cone back to Earth
    g.strokeStyle = INK.light
    g.lineWidth = 1.5
    g.beginPath()
    g.moveTo(ex, ey)
    g.lineTo(px(0), py(now.t - now.x))
    g.stroke()
    // crew's line of simultaneity: t − t0 = β (x − x0)
    const tE = now.t - now.b * now.x
    g.strokeStyle = INK.fast
    g.setLineDash([6, 4])
    g.beginPath()
    g.moveTo(px(0), py(tE))
    g.lineTo(ex + (ex - px(0)) * 0.25, ey - (py(tE) - ey) * 0.25)
    g.stroke()
    // Earth's line of simultaneity
    g.strokeStyle = '#ffffff40'
    g.beginPath()
    g.moveTo(px(0), ey)
    g.lineTo(ex, ey)
    g.stroke()
    g.setLineDash([])
    for (const [y, col] of [
      [py(now.t - now.x), INK.light],
      [py(tE), INK.fast],
    ] as const) {
      g.fillStyle = col
      g.beginPath()
      g.arc(px(0), y, 4, 0, Math.PI * 2)
      g.fill()
    }
    const glow = g.createRadialGradient(ex, ey, 0, ex, ey, 16)
    glow.addColorStop(0, '#f2b65aaa')
    glow.addColorStop(1, '#f2b65a00')
    g.fillStyle = glow
    g.beginPath()
    g.arc(ex, ey, 16, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = '#fff'
    g.beginPath()
    g.arc(ex, ey, 3.5, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = INK.ink
    g.textAlign = 'left'
    g.textBaseline = 'bottom'
    g.font = '12px "Instrument Sans Variable", sans-serif'
    g.fillText('Earth', px(0) + 8, py(0) - 6)
  }, [r, p, size])
  return (
    <div className="stage" ref={ref} style={{ height: 'min(80vw, 520px)' }} role="img" aria-label="Spacetime diagram of the journey">
      <canvas ref={canvas} />
      <div className="stage-tl" style={{ left: 'auto', right: 14, textAlign: 'right' }}>
        <span>
          <i style={{ color: INK.gold }}>●</i> ship, one dot per grid step of its own clock
        </span>
        <span>
          <i style={{ color: INK.light }}>—</i> light reaching the ship now <i style={{ color: INK.fast }}>- -</i> crew&rsquo;s &ldquo;now&rdquo;
        </span>
      </div>
    </div>
  )
}

function Twin() {
  const [beta, setBeta] = usePersist('twin.b', 0.8)
  const [d, setD] = usePersist('twin.d', 4)
  const r = useEngine('sr.twin', { beta, distance_ly: d })
  return (
    <Section title="The textbook twin paradox" aside={<Tag kind={r.data?.kind} />}>
      <p>
        Constant speed out, instant turnaround, constant speed back. The crew&rsquo;s idea of Earth&rsquo;s
        &ldquo;now&rdquo; jumps at the turnaround; that jump is where the missing years are hiding.
      </p>
      <div className="cols-2">
        <Slider label="Cruise speed" value={beta} min={0.01} max={0.9999} onChange={setBeta} format={(v) => `${fix(v, 4)} c`} />
        <Slider label="Distance" value={d} min={0.1} max={1000} log onChange={setD} format={(v) => `${fix(v, 2)} ly`} />
      </div>
      <Problem error={r.error} />
      {r.data && (
        <Readouts>
          <Readout label="Earth twin ages" value={years(r.data.earth_time_yr)} />
          <Readout label="Travelling twin ages" value={years(r.data.ship_time_yr)} tone="gold" />
          <Readout label="Difference" value={years(r.data.difference_yr)} tone="slow" />
          <Readout label="Simultaneity jump" value={years(r.data.simultaneity_jump_yr)} sub="Earth's “now” at the turnaround" tone="fast" />
          <Readout label="Earth years seen outbound" value={years(r.data.signals_out)} sub="redshifted, slowed broadcast" />
          <Readout label="Earth years seen inbound" value={years(r.data.signals_back)} sub="blueshifted, sped up" tone="fast" />
        </Readouts>
      )}
    </Section>
  )
}

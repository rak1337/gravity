import { useRef } from 'react'
import type { Leg, ResultOf } from '@gravity/engine'
import { fit, reducedMotion, useEngine, useFrame, useLatest, usePersist, useSize } from '../lib/hooks.ts'
import { duration, fix, length, signed, speed } from '../lib/format.ts'
import { LabHead, NumberField, Notes, Problem, Readout, Readouts, Section, Slider, Tag, Tex } from '../lib/ui.tsx'
import { Plot } from '../lib/Plot.tsx'
import { INK } from '../lib/color.ts'
import { downloadJson, rowsToCsv, downloadText } from '../lib/export.ts'
import { Constellation } from './earth/Constellation.tsx'

const R_E = 6371e3
const C = 299792458
const ORBITS = [
  ['ISS', 408e3],
  ['Starlink', 550e3],
  ['GPS', 20200e3],
  ['Galileo', 23222e3],
  ['Geostationary', 35786e3],
  ['Moon', 384400e3 - R_E],
] as const

export default function Earth() {
  return (
    <div className="lab">
      <LabHead
        kicker="Earth & GPS"
        title="Your phone corrects for relativity every day"
        lede={
          <>
            Satellite clocks feel two effects at once. Being higher, they sit less deep in Earth&rsquo;s gravity and run
            fast; moving at kilometres per second, they run slow. Which one wins depends on altitude, and for GPS the
            answer is a gain of 38 microseconds a day: enough, left alone, to throw each satellite's range off by about 11 km a day.
          </>
        }
      />
      <Constellation />
      <Orbits />
      <Height />
      <Trip />
      <Notes>
        <Tex block>{String.raw`\frac{d\tau}{dt}-1 \approx \underbrace{\frac{W_0-W(\mathbf r)}{c^2}}_{\text{height}} \;-\; \underbrace{\frac{v^2}{2c^2}}_{\text{speed}}\qquad\text{(against TT, the rate of a clock on the geoid)}`}</Tex>
        <p>
          Ground clocks use the WGS84/GRS80 normal potential, which includes Earth&rsquo;s rotation and its
          flattening. Orbits are Keplerian and averaged over a revolution (J2 is neglected), which is the level at which
          the GPS factory offset of −4.465 × 10⁻¹⁰ is set. Flights are integrated in the Earth-centred inertial frame,
          so an eastbound plane adds its speed to the ground&rsquo;s 465 m/s and a westbound plane subtracts it.
        </p>
      </Notes>
    </div>
  )
}

function Orbits() {
  const [alt, setAlt] = usePersist('earth.alt', 20200e3)
  const sweep = useEngine('earth.altitude_sweep', { from_altitude_m: 1e5, to_altitude_m: 4e8, n: 300 })
  const orbit = useEngine('earth.orbit', { altitude_m: alt })
  const O = orbit.data
  const S = sweep.data
  const gain = O ? -O.offset : 0
  return (
    <div className="split wide">
      <div style={{ display: 'grid', gap: 16, minWidth: 0 }}>
        <Globe alt={alt} sweep={S} O={O} />
        {S && (
          <Plot
            name="altitude-sweep"
            series={[
              { label: 'total', x: S.altitude_m.map((h) => h / 1e3), y: S.total.map((v) => v * 86400 * 1e6), color: INK.gold, width: 2.2 },
              { label: 'height (gravity)', x: S.altitude_m.map((h) => h / 1e3), y: S.gravity.map((v) => v * 86400 * 1e6), color: INK.grav, width: 1.6, dash: [5, 4] },
              { label: 'speed (motion)', x: S.altitude_m.map((h) => h / 1e3), y: S.motion.map((v) => v * 86400 * 1e6), color: INK.fast, width: 1.6, dash: [2, 3] },
            ]}
            xScale="log"
            xLabel="orbit altitude (km)"
            yLabel="gain per day (µs)"
            markers={[
              { x: S.crossover_altitude_m / 1e3, label: `break-even ${fix(S.crossover_altitude_m / 1e3, 0)} km`, color: INK.ink },
              { y: 0, label: '', color: INK.muted },
            ]}
            points={O ? [{ x: alt / 1e3, y: gain * 86400 * 1e6, color: INK.ink, label: 'orbit' }] : []}
            height={260}
          />
        )}
      </div>
      <div className="panel">
        <h4>Satellite clock</h4>
        <Slider label="Altitude" value={alt} min={1e5} max={4e8} log onChange={setAlt} format={(v) => length(v)} />
        <div className="chips">
          {ORBITS.map(([n, h]) => (
            <button key={n} type="button" className="chip" aria-pressed={Math.abs(alt / h - 1) < 1e-3} onClick={() => setAlt(h)}>
              {n}
            </button>
          ))}
        </div>
        <Problem error={orbit.error} />
        {O && (
          <>
            <div>
              <div className="muted small">
                Against a clock on the ground <Tag kind={O.kind} />
              </div>
              <div className="big-num" style={{ color: gain > 0 ? INK.fast : INK.slow }}>
                {signed(gain * 86400 * 1e6, 4)} µs/day
              </div>
            </div>
            <Readouts>
              <Readout label="From height" value={`${signed(O.gravity * 86400 * 1e6, 3)} µs`} sub="per day, runs fast" tone="light" />
              <Readout label="From speed" value={`${signed(O.motion * 86400 * 1e6, 3)} µs`} sub="per day, runs slow" tone="slow" />
              <Readout label="Fractional rate" value={signed(gain, 4)} sub="GPS sets −4.465 × 10⁻¹⁰" />
              <Readout label="Ranging error if ignored" value={length(Math.abs(gain) * 86400 * C)} sub="per day" tone="gold" />
              <Readout label="Orbital speed" value={speed(O.speed_mps)} sub={`period ${duration(O.period_s)}`} />
            </Readouts>
          </>
        )}
      </div>
    </div>
  )
}

function Globe({ alt, sweep, O }: { alt: number; sweep: ResultOf<'earth.altitude_sweep'> | null; O: ResultOf<'earth.orbit'> | null }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const st = useLatest({ alt, sweep, O, size })
  const still = reducedMotion()
  // radius on screen: compress altitude logarithmically so ISS and the Moon both fit
  const rad = (h: number, Rpx: number, Max: number) => Rpx + (Max - Rpx) * (Math.log10(1 + h / 1e5) / Math.log10(1 + 4e8 / 1e5))
  useFrame((t) => {
    const c = canvas.current
    const { alt, sweep, O, size } = st.current
    if (!c || !size.w) return
    const W = size.w
    const H = size.h
    const g = fit(c, W, H)
    g.clearRect(0, 0, W, H)
    const cx = W / 2
    const cy = H / 2
    const Max = Math.min(W, H) * 0.47
    const Rpx = Max * 0.22
    // gain/loss field
    if (sweep) {
      const n = sweep.altitude_m.length
      const peak = Math.max(...sweep.total.map(Math.abs))
      for (let i = n - 1; i >= 0; i--) {
        const v = sweep.total[i]!
        const r = rad(sweep.altitude_m[i]!, Rpx, Max)
        const a = Math.min(0.32, 0.04 + 0.4 * Math.sqrt(Math.abs(v) / peak))
        g.fillStyle = v > 0 ? `rgba(106,168,255,${a})` : `rgba(255,122,89,${a})`
        g.beginPath()
        g.arc(cx, cy, r, 0, Math.PI * 2)
        g.fill()
        g.fillStyle = '#05070b'
        g.beginPath()
        g.arc(cx, cy, Math.max(Rpx, r - (Max - Rpx) / n - 0.6), 0, Math.PI * 2)
        g.fill()
      }
      const rc = rad(sweep.crossover_altitude_m, Rpx, Max)
      g.setLineDash([4, 4])
      g.strokeStyle = '#ebe7de88'
      g.beginPath()
      g.arc(cx, cy, rc, 0, Math.PI * 2)
      g.stroke()
      g.setLineDash([])
      g.fillStyle = INK.ink
      g.font = '11px "Instrument Sans Variable", sans-serif'
      g.textAlign = 'left'
      g.fillText('break-even', cx + rc * 0.72 + 6, cy - rc * 0.72)
    }
    // reference orbits
    g.font = '10px "JetBrains Mono Variable", monospace'
    for (const [n, h] of ORBITS) {
      const r = rad(h, Rpx, Max)
      g.strokeStyle = '#ffffff1c'
      g.beginPath()
      g.arc(cx, cy, r, 0, Math.PI * 2)
      g.stroke()
      g.fillStyle = INK.muted
      g.textAlign = 'center'
      if (n !== 'Starlink' && n !== 'Galileo') g.fillText(n, cx, cy + r + 12)
    }
    // Earth
    const eg = g.createRadialGradient(cx - Rpx * 0.3, cy - Rpx * 0.3, Rpx * 0.1, cx, cy, Rpx)
    eg.addColorStop(0, '#2c5f8a')
    eg.addColorStop(0.7, '#123049')
    eg.addColorStop(1, '#0a1a2a')
    g.fillStyle = eg
    g.beginPath()
    g.arc(cx, cy, Rpx, 0, Math.PI * 2)
    g.fill()
    g.strokeStyle = '#7fe3d455'
    g.lineWidth = 2
    g.stroke()
    g.lineWidth = 1
    // ground clock
    const spinA = still ? 0 : t * 0.25
    const gx = cx + Math.cos(spinA) * Rpx
    const gy = cy + Math.sin(spinA) * Rpx
    g.fillStyle = INK.ink
    g.beginPath()
    g.arc(gx, gy, 3, 0, Math.PI * 2)
    g.fill()
    // satellite: angular speed scaled from the real period, faster orbits faster
    const r = rad(alt, Rpx, Max)
    const period = O?.period_s ?? 86400
    const ang = still ? -0.8 : t * 0.25 * (86164 / period) ** 0.5 - 0.8
    const sx = cx + Math.cos(ang) * r
    const sy = cy + Math.sin(ang) * r
    g.strokeStyle = INK.gold
    g.beginPath()
    g.arc(cx, cy, r, 0, Math.PI * 2)
    g.stroke()
    const glow = g.createRadialGradient(sx, sy, 0, sx, sy, 16)
    glow.addColorStop(0, '#f2b65aaa')
    glow.addColorStop(1, '#f2b65a00')
    g.fillStyle = glow
    g.beginPath()
    g.arc(sx, sy, 16, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = '#fff'
    g.beginPath()
    g.arc(sx, sy, 3.5, 0, Math.PI * 2)
    g.fill()
    if (O) {
      // drift accumulated over the animation's simulated days
      const days = still ? 1 : (t * 0.25) / (2 * Math.PI)
      const drift = -O.offset * days * 86400
      g.fillStyle = INK.ink
      g.font = '12px "JetBrains Mono Variable", monospace'
      g.textAlign = 'left'
      g.fillText(`day ${fix(days, 1)}   satellite − ground = ${signed(drift * 1e6, 3)} µs`, 12, H - 14)
    }
  })
  return (
    <div className="stage" ref={ref} style={{ height: 'min(85vw, 480px)' }} role="img" aria-label="Earth with orbits, shaded by whether a clock in orbit gains or loses time">
      <canvas ref={canvas} />
      <div className="stage-tl">
        <span>Orbits gain (blue) or lose (red) against the ground</span>
        <span className="muted">altitude drawn on a log scale · one Earth turn ≈ 25 s</span>
      </div>
    </div>
  )
}

const HEIGHTS = [
  ['33 cm, NIST 2010', 0.33],
  ['Tokyo Skytree 450 m', 450],
  ['Denver 1609 m', 1609],
  ['Everest 8849 m', 8849],
  ['Airliner 11 km', 11000],
] as const

function Height() {
  const [h, setH] = usePersist('earth.h', 1609)
  const [lat, setLat] = usePersist('earth.lat', 40)
  const clk = useEngine('earth.clock', { height_m: h, lat_deg: lat })
  const prof = useEngine('earth.height_profile', { lat_deg: lat, max_height_m: Math.max(10, h * 1.6), n: 200 })
  const K = clk.data
  const P = prof.data
  return (
    <Section title="Raise a clock and it runs faster" aside={<Tag kind={K?.kind} />}>
      <div className="split">
        <div style={{ minWidth: 0 }}>
          {P && (
            <Plot
              name={`height-profile-lat${lat}`}
              series={[
                { label: 'potential', x: P.height_m, y: P.offset.map((v) => -v * 86400 * 1e9), color: INK.grav, width: 2.2 },
                { label: 'g h / c²', x: P.height_m, y: P.linear.map((v) => -v * 86400 * 1e9), color: INK.muted, width: 1.2, dash: [4, 4] },
              ]}
              xLabel="height above the geoid (m)"
              yLabel="gain per day (ns)"
              points={K ? [{ x: h, y: -K.offset * 86400 * 1e9, color: INK.ink, label: 'clock' }] : []}
              height={280}
            />
          )}
        </div>
        <div className="panel">
          <Slider label="Height" value={h} min={0.01} max={40000} log onChange={setH} format={(v) => length(v)} />
          <div className="chips">
            {HEIGHTS.map(([n, v]) => (
              <button key={n} type="button" className="chip" aria-pressed={Math.abs(h / v - 1) < 1e-3} onClick={() => setH(v)}>
                {n}
              </button>
            ))}
          </div>
          <Slider label="Latitude" value={lat} min={-90} max={90} step={0.5} onChange={setLat} format={(v) => `${fix(v, 1)}°`} />
          <Problem error={clk.error} />
          {K && (
            <Readouts>
              <Readout label="Gains per day" value={duration(-K.offset * 86400)} tone="fast" />
              <Readout label="Per year" value={duration(-K.offset * 365.25 * 86400)} />
              <Readout label="Fractional" value={signed(-K.offset, 4)} sub="≈ 1.1 × 10⁻¹⁶ per metre" />
              <Readout label="Local gravity" value={`${fix(K.normal_gravity, 5)} m/s²`} sub={`ground moves at ${speed(K.speed_inertial)}`} />
            </Readouts>
          )}
          <p className="small muted" style={{ margin: 0 }}>
            Optical clocks now resolve centimetres of height this way. Reference: TT, the rate of a clock on the
            geoid. All clocks on the geoid tick together, whatever their latitude.
          </p>
        </div>
      </div>
    </Section>
  )
}

const HK: Record<string, { label: string; legs: Leg[]; measured: string }> = {
  east: {
    label: 'Hafele–Keating eastward (1971)',
    legs: [{ hours: 41.2, height_m: 8900, lat_deg: 34, speed_mps: 236, heading_deg: 90 }],
    measured: '−59 ± 10 ns',
  },
  west: {
    label: 'Hafele–Keating westward (1971)',
    legs: [{ hours: 48.6, height_m: 9400, lat_deg: 31, speed_mps: 218, heading_deg: 270 }],
    measured: '+273 ± 7 ns',
  },
  lhr: {
    label: 'London → Singapore → Sydney',
    legs: [
      { hours: 13, height_m: 11000, lat_deg: 30, speed_mps: 250, heading_deg: 110 },
      { hours: 1.5, height_m: 0, lat_deg: 1.3, speed_mps: 0 },
      { hours: 8, height_m: 11000, lat_deg: -17, speed_mps: 250, heading_deg: 140 },
    ],
    measured: '',
  },
}

function Trip() {
  const [legs, setLegs] = usePersist<Leg[]>('earth.legs', HK.east!.legs)
  const [home, setHome] = usePersist('earth.home', 38.9)
  const trip = useEngine('earth.trip', { legs, home_lat_deg: home })
  const T = trip.data
  const set = (i: number, k: keyof Leg, v: number) => setLegs(legs.map((l, j) => (j === i ? { ...l, [k]: v } : l)))
  const preset = Object.entries(HK).find(([, p]) => JSON.stringify(p.legs) === JSON.stringify(legs))
  return (
    <Section title="Fly a clock around the world" aside={<Tag kind={T?.kind} />}>
      <p className="small muted" style={{ marginTop: 0 }}>
        In 1971 Hafele and Keating flew caesium clocks around the world, east then west, and compared them with the
        clocks at the US Naval Observatory. Build a trip from legs; each leg flies at constant height, latitude, speed
        and heading.
      </p>
      <div className="chips">
        {Object.entries(HK).map(([k, p]) => (
          <button key={k} type="button" className="chip" aria-pressed={preset?.[0] === k} onClick={() => setLegs(p.legs)}>
            {p.label}
          </button>
        ))}
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Leg</th>
              <th>Hours</th>
              <th>Height (m)</th>
              <th>Latitude (°)</th>
              <th>Ground speed (m/s)</th>
              <th>Heading (°)</th>
              <th className="num">Gain (ns)</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {legs.map((l, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                {(['hours', 'height_m', 'lat_deg', 'speed_mps', 'heading_deg'] as const).map((k) => (
                  <td key={k}>
                    <NumberField label="" value={l[k] ?? 0} onChange={(v) => set(i, k, v)} />
                  </td>
                ))}
                <td className="num">{T?.legs[i] ? fix(T.legs[i]!.total_s * 1e9, 1) : '—'}</td>
                <td>
                  <button type="button" className="link" onClick={() => setLegs(legs.filter((_, j) => j !== i))} disabled={legs.length < 2} aria-label={`Remove leg ${i + 1}`}>
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
        <button type="button" className="btn" onClick={() => setLegs([...legs, { hours: 5, height_m: 10000, lat_deg: 40, speed_mps: 240, heading_deg: 90 }])}>
          Add leg
        </button>
        <div style={{ width: 180 }}>
          <NumberField label="Home latitude" value={home} onChange={setHome} unit="°" />
        </div>
        {T && (
          <>
            <button type="button" className="btn" onClick={() => downloadText('trip.csv', rowsToCsv(legs.map((l, i) => ({ ...l, ...T.legs[i] }))), 'text/csv')}>
              CSV
            </button>
            <button type="button" className="btn" onClick={() => downloadJson('trip.json', { request: { legs, home_lat_deg: home }, result: T })}>
              JSON
            </button>
          </>
        )}
      </div>
      <Problem error={trip.error} />
      {T && (
        <Readouts>
          <Readout label="Flying clock vs home" value={`${signed(T.total_s * 1e9, 3)} ns`} tone={T.total_s > 0 ? 'fast' : 'slow'} sub={preset && HK[preset[0]]!.measured ? `measured ${HK[preset[0]]!.measured}` : undefined} />
          <Readout label="From height" value={`${signed(T.gravity_s * 1e9, 3)} ns`} tone="light" />
          <Readout label="From speed" value={`${signed(T.motion_s * 1e9, 3)} ns`} sub="relative to Earth's centre" />
          <Readout label="Trip length" value={duration(legs.reduce((s, l) => s + l.hours, 0) * 3600)} />
        </Readouts>
      )}
      <p className="small muted">
        The 1971 routes are reduced to one leg at the mean height, latitude and speed, so expect agreement at the
        level of the original ±20 ns predictions, not better.
      </p>
    </Section>
  )
}

// Earth & GPS. Clocks around our own planet seen four ways: the GPS constellation in time-lapse, any
// orbit from the ISS to the Moon, a clock raised above the ground, and a clock flown around the world.
// Every number is the engine's; the drawings are geometry only.

import { useRef } from 'react'
import type { Leg, ResultOf } from '@gravity/engine'
import { ConstellationView, GPS_ALT, ISS_ALT, LAPSES } from '../labs/earth/Constellation.tsx'
import { css } from '../glyphs.ts'
import { downloadJson, downloadText, rowsToCsv } from '../lib/export.ts'
import { duration, fix, length, signed, speed } from '../lib/format.ts'
import { fit, reducedMotion, useEngine, useFrame, useLatest, usePersist, useSize } from '../lib/hooks.ts'
import { Tex } from '../lib/ui.tsx'
import { Chart } from '../shell/Chart.tsx'
import { INKS } from '../shell/inks.ts'
import { PRINT, inkHalo, inkOrb } from '../lib/ink2d.ts'
import { Chip, Evidence, Guide, Line, Modes, Now, Play, Problem, Segmented, Slider, Stage, Tools } from '../shell/kit.tsx'

type Scene = 'gps' | 'orbit' | 'height' | 'trip'
const SCENES = [
  ['gps', 'GPS'],
  ['orbit', 'Any orbit'],
  ['height', 'Height'],
  ['trip', 'Fly a clock'],
] as const

const R_E = 6371e3
const DAY = 86400
const ORBITS = [
  ['ISS', 408e3],
  ['Starlink', 550e3],
  ['GPS', 20200e3],
  ['Galileo', 23222e3],
  ['GEO', 35786e3],
  ['Moon', 384400e3 - R_E],
] as const

const HEIGHTS = [
  ['33 cm', 0.33, 'NIST, 2010'],
  ['450 m', 450, 'Tokyo Skytree'],
  ['1609 m', 1609, 'Denver'],
  ['8849 m', 8849, 'Everest'],
  ['11 km', 11000, 'Airliner'],
] as const

const HK: Record<string, { label: string; legs: Leg[]; measured: string }> = {
  east: {
    label: 'HK east',
    legs: [{ hours: 41.2, height_m: 8900, lat_deg: 34, speed_mps: 236, heading_deg: 90 }],
    measured: '−59 ± 10 ns',
  },
  west: {
    label: 'HK west',
    legs: [{ hours: 48.6, height_m: 9400, lat_deg: 31, speed_mps: 218, heading_deg: 270 }],
    measured: '+273 ± 7 ns',
  },
  lhr: {
    label: 'LHR → SIN → SYD',
    legs: [
      { hours: 13, height_m: 11000, lat_deg: 30, speed_mps: 250, heading_deg: 110 },
      { hours: 1.5, height_m: 0, lat_deg: 1.3, speed_mps: 0 },
      { hours: 8, height_m: 11000, lat_deg: -17, speed_mps: 250, heading_deg: 140 },
    ],
    measured: '',
  },
}
const LEG_KEYS = [
  ['hours', 'Hours'],
  ['height_m', 'Height m'],
  ['lat_deg', 'Lat °'],
  ['speed_mps', 'Speed m/s'],
  ['heading_deg', 'Heading °'],
] as const

const us = (x: number) => `${signed(x * 1e6, 4)} µs`
const ns = (x: number) => `${signed(x * 1e9, 4)} ns`

export default function Earth() {
  const [scene, setScene] = usePersist<Scene>('earth.scene', 'gps')
  // GPS
  const [lapse, setLapse] = usePersist<string>('earth.lapse.s', '3600')
  const [running, setRunning] = usePersist('earth.running', true)
  const [signals, setSignals] = usePersist('earth.signals', true)
  const [iss, setIss] = usePersist('earth.iss', false)
  const [sync, setSync] = usePersist('earth.sync', 0)
  // Orbit
  const [alt, setAlt] = usePersist('earth.alt', 20200e3)
  // Height
  const [h, setH] = usePersist('earth.h', 1609)
  const [lat, setLat] = usePersist('earth.lat', 40)
  // Trip
  const [legs, setLegs] = usePersist<Leg[]>('earth.legs', HK.east!.legs)
  const [home, setHome] = usePersist('earth.home', 38.9)

  // ── engine ──
  const units = useEngine('units', {})
  const gps = useEngine('earth.orbit', scene === 'gps' ? { altitude_m: GPS_ALT } : null)
  const issO = useEngine('earth.orbit', scene === 'gps' ? { altitude_m: ISS_ALT } : null)
  const orbit = useEngine('earth.orbit', scene === 'orbit' ? { altitude_m: alt } : null)
  const sweep = useEngine('earth.altitude_sweep', scene === 'orbit' ? { from_altitude_m: 1e5, to_altitude_m: 4e8, n: 300 } : null)
  const clock = useEngine('earth.clock', scene === 'height' ? { height_m: h, lat_deg: lat } : null)
  const prof = useEngine('earth.height_profile', scene === 'height' ? { lat_deg: lat, max_height_m: Math.max(10, h * 1.6), n: 200 } : null)
  const trip = useEngine('earth.trip', scene === 'trip' ? { legs, home_lat_deg: home } : null)

  const c = units.data?.c ?? null
  const G = gps.data
  const I = issO.data
  const O = orbit.data
  const S = sweep.data
  const K = clock.data
  const P = prof.data
  const T = trip.data
  const error = [units, gps, issO, orbit, sweep, clock, prof, trip].map((x) => x.error).find(Boolean)

  // The constellation reports simulated seconds every frame; the live readout is written straight into
  // the DOM so the page does not re-render sixty times a second.
  const live = useRef<Record<'t' | 'gps' | 'range' | 'iss', HTMLElement | null>>({ t: null, gps: null, range: null, iss: null })
  const latest = useLatest({ G, I, c })
  const onTick = (s: number) => {
    const { G, I, c } = latest.current
    const L = live.current
    if (L.t) L.t.textContent = duration(s)
    if (G && L.gps) L.gps.textContent = us(-G.offset * s)
    if (G && c && L.range) L.range.textContent = length(Math.abs(G.offset) * s * c)
    if (I && L.iss) L.iss.textContent = us(-I.offset * s)
  }

  const preset = Object.entries(HK).find(([, p]) => JSON.stringify(p.legs) === JSON.stringify(legs))
  const setLeg = (i: number, k: keyof Leg, v: number) => setLegs(legs.map((l, j) => (j === i ? { ...l, [k]: v } : l)))

  // ── controls ──
  const tools = (
    <Tools>
      {scene === 'gps' && (
        <>
          <Play playing={running} onClick={() => setRunning(!running)} label={running ? 'Pause the time-lapse' : 'Run the time-lapse'} />
          <Segmented label="Time-lapse speed" value={LAPSES.some(([v]) => v === lapse) ? lapse : '3600'} options={LAPSES} onChange={setLapse} />
          <Chip onClick={() => setSync(sync + 1)}>Sync clocks</Chip>
          <Chip on={signals} onClick={() => setSignals(!signals)} dot="warm">
            Signals
          </Chip>
          <Chip on={iss} onClick={() => setIss(!iss)} dot="hot">
            ISS
          </Chip>
        </>
      )}
      {scene === 'orbit' && (
        <>
          <Slider name="Altitude" wide log value={alt} min={1e5} max={4e8} onChange={setAlt} format={(v) => length(v)} />
          {ORBITS.map(([n, a]) => (
            <Chip key={n} on={Math.abs(alt / a - 1) < 1e-3} onClick={() => setAlt(a)}>
              {n}
            </Chip>
          ))}
        </>
      )}
      {scene === 'height' && (
        <>
          <Slider name="Height" wide log value={h} min={0.01} max={40000} onChange={setH} format={(v) => length(v)} />
          {HEIGHTS.map(([n, v, where]) => (
            <Chip key={n} on={Math.abs(h / v - 1) < 1e-3} onClick={() => setH(v)} label={`${n}, ${where}`}>
              {n}
            </Chip>
          ))}
          <Slider name="Latitude" wide value={lat} min={-90} max={90} onChange={(v) => setLat(Math.round(v * 2) / 2)} format={(v) => `${fix(v, 1)}°`} />
        </>
      )}
      {scene === 'trip' && (
        <>
          {Object.entries(HK).map(([k, p]) => (
            <Chip key={k} on={preset?.[0] === k} onClick={() => setLegs(p.legs)}>
              {p.label}
            </Chip>
          ))}
          <Slider name="Home latitude" wide value={home} min={-90} max={90} onChange={(v) => setHome(Math.round(v * 10) / 10)} format={(v) => `${fix(v, 1)}°`} />
          <Chip onClick={() => setLegs([...legs, { hours: 5, height_m: 10000, lat_deg: 40, speed_mps: 240, heading_deg: 90 }])}>Add leg</Chip>
          {T && (
            <>
              <Chip onClick={() => downloadText('trip.csv', rowsToCsv(legs.map((l, i) => ({ ...l, ...T.legs[i] }))), 'text/csv')}>CSV</Chip>
              <Chip onClick={() => downloadJson('trip.json', { request: { legs, home_lat_deg: home }, result: T })}>JSON</Chip>
            </>
          )}
        </>
      )}
    </Tools>
  )

  // ── readout ──
  let readout: React.ReactNode = null
  if (scene === 'gps' && G) {
    readout = (
      <>
        <Line k="t" ink="mid">
          <span className="gx-m">
            <b ref={(el) => void (live.current.t = el)}>0 s</b> <span className="gx-dim">simulated since the clocks were synced</span>
          </span>
        </Line>
        <Line k="GPS" ink="cool">
          <span className="gx-m">
            <b ref={(el) => void (live.current.gps = el)}>{us(0)}</b> <span className="gx-dim">ahead of the ground, {us(-G.offset * DAY)} a day</span>
          </span>
          <Evidence kind={G.kind} />
        </Line>
        {c && (
          <Line k="range" ink="warm">
            <span className="gx-m">
              <b ref={(el) => void (live.current.range = el)}>{length(0)}</b> <span className="gx-dim">ranging error if nothing corrected it, {length(Math.abs(G.offset) * DAY * c)} a day</span>
            </span>
          </Line>
        )}
        {iss && I && (
          <Line k="ISS" ink="hot">
            <span className="gx-m">
              <b ref={(el) => void (live.current.iss = el)}>{us(0)}</b> <span className="gx-dim">against the ground, {us(-I.offset * DAY)} a day</span>
            </span>
            <Evidence kind={I.kind} />
          </Line>
        )}
      </>
    )
  } else if (scene === 'orbit' && O) {
    const gain = -O.offset
    readout = (
      <>
        <Line k="gain" ink={gain > 0 ? 'cool' : 'hot'}>
          <span className="gx-m">
            <b>{us(gain * DAY)}</b> <span className="gx-dim">a day against a clock on the ground</span>
          </span>
          <Evidence kind={O.kind} />
        </Line>
        <Line k="height" ink="cool">
          <span className="gx-m">
            <b>{us(O.gravity * DAY)}</b> <span className="gx-dim">a day from sitting higher</span>
          </span>
        </Line>
        <Line k="speed" ink="hot">
          <span className="gx-m">
            <b>{us(O.motion * DAY)}</b> <span className="gx-dim">a day from moving</span>
          </span>
        </Line>
        <Line k="rate" ink="mid">
          <span className="gx-m">
            <b>{signed(gain, 4)}</b> <span className="gx-dim">fractional</span>
          </span>
        </Line>
        {c && (
          <Line k="range" ink="warm">
            <span className="gx-m">
              <b>{length(Math.abs(gain) * DAY * c)}</b> <span className="gx-dim">a day of ranging error if ignored</span>
            </span>
          </Line>
        )}
        <Line k="v" ink="mid">
          <span className="gx-m">
            <b>{speed(O.speed_mps)}</b> <span className="gx-dim">one turn in {duration(O.period_s)}</span>
          </span>
        </Line>
      </>
    )
  } else if (scene === 'height' && K) {
    readout = (
      <>
        <Line k="gain" ink="cool">
          <span className="gx-m">
            <b>{duration(-K.offset * DAY)}</b> <span className="gx-dim">a day against a clock on the geoid</span>
          </span>
          <Evidence kind={K.kind} />
        </Line>
        <Line k="year" ink="mid">
          <span className="gx-m">
            <b>{duration(-K.offset * 365.25 * DAY)}</b> <span className="gx-dim">gained in a year</span>
          </span>
        </Line>
        <Line k="rate" ink="mid">
          <span className="gx-m">
            <b>{signed(-K.offset, 4)}</b> <span className="gx-dim">fractional</span>
          </span>
        </Line>
        <Line k="g" ink="mid">
          <span className="gx-m">
            <b>{fix(K.normal_gravity, 5)} m/s²</b> <span className="gx-dim">the ground under it turns at {speed(K.speed_inertial)}</span>
          </span>
        </Line>
      </>
    )
  } else if (scene === 'trip' && T) {
    const measured = preset ? HK[preset[0]]!.measured : ''
    readout = (
      <>
        <Line k="Δτ" ink={T.total_s > 0 ? 'cool' : 'hot'}>
          <span className="gx-m">
            <b>{ns(T.total_s)}</b> <span className="gx-dim">{measured ? `flying clock against home; measured ${measured}` : 'flying clock against home'}</span>
          </span>
          <Evidence kind={T.kind} />
        </Line>
        <Line k="height" ink="cool">
          <span className="gx-m">
            <b>{ns(T.gravity_s)}</b> <span className="gx-dim">from flying higher</span>
          </span>
        </Line>
        <Line k="speed" ink="hot">
          <span className="gx-m">
            <b>{ns(T.motion_s)}</b> <span className="gx-dim">from moving, seen from Earth&rsquo;s centre</span>
          </span>
        </Line>
        <Line k="trip" ink="mid">
          <span className="gx-m">
            <b>{duration(legs.reduce((s, l) => s + l.hours, 0) * 3600)}</b> <span className="gx-dim">in the air and on the ground</span>
          </span>
        </Line>
      </>
    )
  }

  const inset =
    scene === 'orbit' && S ? (
      <Chart
        label="Gain per day against orbit altitude"
        height={180}
        xLog
        xLabel="altitude, km"
        yLabel="µs a day"
        series={[
          { x: S.altitude_m.map((v) => v / 1e3), y: S.gravity.map((v) => v * DAY * 1e6), ink: INKS.cool, width: 1.2, dash: [4, 4] },
          { x: S.altitude_m.map((v) => v / 1e3), y: S.motion.map((v) => v * DAY * 1e6), ink: INKS.hot, width: 1.2, dash: [2, 3] },
          { x: S.altitude_m.map((v) => v / 1e3), y: S.total.map((v) => v * DAY * 1e6), ink: INKS.warm, width: 2 },
        ]}
        rules={[{ x: S.crossover_altitude_m / 1e3, label: 'break-even' }]}
        points={O ? [{ x: alt / 1e3, y: -O.offset * DAY * 1e6, ink: INKS.warm }] : []}
      />
    ) : null

  let stage: React.ReactNode = null
  if (scene === 'gps')
    stage = (
      <ConstellationView
        lapse={Number(lapse) || 3600}
        running={running}
        signals={signals}
        iss={iss}
        sync={sync}
        periods={G && I ? [G.period_s, I.period_s] : null}
        onTick={onTick}
      />
    )
  else if (scene === 'orbit') stage = <Globe alt={alt} sweep={S} O={O} />
  else if (scene === 'height')
    stage = (
      <div className="gx-plotstage">
        {P && (
          <Chart
            label="Clock gain per day against height above the geoid"
            xLabel="height, m"
            yLabel="ns a day"
            series={[
              { x: P.height_m, y: P.linear.map((v) => -v * DAY * 1e9), ink: INKS.mid, width: 1.2, dash: [4, 4] },
              { x: P.height_m, y: P.offset.map((v) => -v * DAY * 1e9), ink: INKS.cool, width: 2.2 },
            ]}
            points={K ? [{ x: h, y: -K.offset * DAY * 1e9, ink: INKS.warm, label: 'CLOCK' }] : []}
          />
        )}
      </div>
    )
  else
    stage = (
      <div className="gx-trip">
        <RouteMap legs={legs} home={home} gains={T?.legs.map((l) => l.total_s) ?? null} />
        <div className="gx-table-wrap">
          <table className="gx-table">
            <thead>
              <tr>
                <th>Leg</th>
                {LEG_KEYS.map(([k, n]) => (
                  <th key={k}>{n}</th>
                ))}
                <th className="num">Gain ns</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {legs.map((l, i) => (
                <tr key={i}>
                  <td className="code">{String(i + 1).padStart(2, '0')}</td>
                  {LEG_KEYS.map(([k, n]) => (
                    <td key={k}>
                      <input
                        className="gx-num"
                        type="number"
                        inputMode="decimal"
                        step="any"
                        aria-label={`Leg ${i + 1} ${n}`}
                        value={l[k] ?? 0}
                        onChange={(e) => {
                          const v = Number(e.target.value)
                          if (e.target.value !== '' && Number.isFinite(v)) setLeg(i, k, v)
                        }}
                      />
                    </td>
                  ))}
                  <td className="num">{T?.legs[i] ? signed(T.legs[i]!.total_s * 1e9, 4) : '—'}</td>
                  <td>
                    <button type="button" className="gx-x" onClick={() => setLegs(legs.filter((_, j) => j !== i))} disabled={legs.length < 2} aria-label={`Remove leg ${i + 1}`}>
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    )

  return (
    <>
      <Modes label="What to look at" value={scene} options={SCENES} onChange={setScene} />
      {tools}
      <Stage
        readout={
          <>
            {readout}
            <Problem error={error} />
          </>
        }
        inset={inset}
      >
        {stage}
      </Stage>
      <EarthGuide scene={scene} gps={G} c={c} o={O} s={S} k={K} t={T} />
    </>
  )
}

// ── the guide ──

function EarthGuide({
  scene,
  gps,
  c,
  o,
  s,
  k,
  t,
}: {
  scene: Scene
  gps: ResultOf<'earth.orbit'> | null
  c: number | null
  o: ResultOf<'earth.orbit'> | null
  s: ResultOf<'earth.altitude_sweep'> | null
  k: ResultOf<'earth.clock'> | null
  t: ResultOf<'earth.trip'> | null
}) {
  const formula = (
    <Tex block>{String.raw`\frac{d\tau}{dt}-1 \approx \underbrace{\frac{W_0-W(\mathbf r)}{c^2}}_{\text{height}} \;-\; \underbrace{\frac{v^2}{2c^2}}_{\text{speed}}`}</Tex>
  )
  if (scene === 'gps')
    return (
      <Guide title="Your phone corrects for relativity">
        <Now title={gps ? `GPS clocks gain ${us(-gps.offset * DAY)} a day` : 'Asking the engine'} kind={gps?.kind}>
          {gps && c ? `Left alone, that would move every satellite's range by ${length(Math.abs(gps.offset) * DAY * c)} a day.` : null}
        </Now>
        <p>
          Twenty-four satellites in six planes, drawn to scale around Earth. Each carries an atomic clock. Being high
          up, the clocks sit less deep in Earth&rsquo;s gravity and run fast; moving at kilometres a second, they run
          slow. At GPS height the first effect wins.
        </p>
        <p>
          A receiver works out its position from how long each signal took to arrive, so a clock error becomes a
          distance error at the speed of light. The satellites&rsquo; clocks are set slightly slow before launch to
          cancel the drift. Press <b>Sync clocks</b> and watch the error grow from zero.
        </p>
        <p>Turn on the ISS to see a low orbit, where speed wins and the clock loses time instead.</p>
        {formula}
      </Guide>
    )
  if (scene === 'orbit')
    return (
      <Guide title="Any orbit">
        <Now title={o ? `${us(-o.offset * DAY)} a day in this orbit` : 'Asking the engine'} kind={o?.kind}>
          {s ? `Below ${length(s.crossover_altitude_m)} speed wins and an orbiting clock loses time; above it, height wins.` : null}
        </Now>
        <p>
          The rings around Earth are shaded blue where an orbiting clock gains on the ground and red where it loses.
          Altitude is drawn on a log scale so the ISS and the Moon fit on the same picture.
        </p>
        <p>
          Orbits are circular and averaged over a turn. The ground clock is on the geoid, where all clocks tick
          together whatever their latitude.
        </p>
        {formula}
      </Guide>
    )
  if (scene === 'height')
    return (
      <Guide title="Raise a clock">
        <Now title={k ? `${duration(-k.offset * DAY)} a day faster` : 'Asking the engine'} kind={k?.kind} />
        <p>
          A clock higher up sits less deep in Earth&rsquo;s gravity and ticks faster. Near the ground the gain grows in
          a straight line with height, the dashed <Tex>{'gh/c^2'}</Tex>; the solid curve is the full potential.
        </p>
        <p>
          Optical clocks now resolve centimetres of height this way. The ground potential is WGS84/GRS80, which
          includes Earth&rsquo;s spin and flattening, so latitude matters a little.
        </p>
        {formula}
      </Guide>
    )
  return (
    <Guide title="Fly a clock around the world">
      <Now title={t ? `${ns(t.total_s)} against the clock at home` : 'Asking the engine'} kind={t?.kind} />
      <p>
        In 1971 Hafele and Keating flew caesium clocks around the world, east and then west, and compared them with
        the clocks at the US Naval Observatory. The eastbound clock lost time and the westbound one gained.
      </p>
      <p>
        Speeds are measured from Earth&rsquo;s centre, so a plane flying east adds its speed to the ground&rsquo;s spin
        and a plane flying west takes it away. Each leg flies at a constant height, latitude, speed and heading.
      </p>
      <p>
        The 1971 routes are reduced to one leg at the mean height, latitude and speed, so expect agreement at the
        level of the original predictions, not better.
      </p>
    </Guide>
  )
}

// ── drawings ──

function Globe({ alt, sweep, O }: { alt: number; sweep: ResultOf<'earth.altitude_sweep'> | null; O: ResultOf<'earth.orbit'> | null }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const st = useLatest({ alt, sweep, O, size })
  const still = reducedMotion()
  // Radius on screen: altitude compressed logarithmically so the ISS and the Moon both fit.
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
    const Max = Math.min(W, H) * 0.46
    const Rpx = Max * 0.2
    if (sweep) {
      const n = sweep.altitude_m.length
      const peak = Math.max(...sweep.total.map(Math.abs))
      // One stroked band per sample, as wide as its step, so the field has no seams or banding.
      for (let i = 0; i < n; i++) {
        const v = sweep.total[i]!
        const r = rad(sweep.altitude_m[i]!, Rpx, Max)
        const r1 = rad(sweep.altitude_m[Math.min(n - 1, i + 1)]!, Rpx, Max)
        g.strokeStyle = css(v > 0 ? INKS.cool : INKS.hot, 0.004 + 0.05 * Math.sqrt(Math.abs(v) / peak))
        g.lineWidth = Math.max(1, r1 - r) + 0.5
        g.beginPath()
        g.arc(cx, cy, r, 0, Math.PI * 2)
        g.stroke()
      }
      g.lineWidth = 1
      const rc = rad(sweep.crossover_altitude_m, Rpx, Max)
      g.setLineDash([3, 4])
      g.strokeStyle = css(INKS.mid, 0.6)
      g.beginPath()
      g.arc(cx, cy, rc, 0, Math.PI * 2)
      g.stroke()
      g.setLineDash([])
      g.fillStyle = css(INKS.mid, 0.9)
      g.font = 'italic 500 16px \"Literata Variable\", Georgia, serif'
      g.textAlign = 'left'
      g.fillText('break-even', cx + rc * 0.71 + 8, cy - rc * 0.71)
      g.letterSpacing = '0px'
    }
    g.font = 'italic 14px \"Literata Variable\", Georgia, serif'
    for (const [n, h] of ORBITS) {
      const r = rad(h, Rpx, Max)
      g.strokeStyle = css(INKS.mid, 0.12)
      g.beginPath()
      g.arc(cx, cy, r, 0, Math.PI * 2)
      g.stroke()
      g.fillStyle = css(INKS.mid, 0.6)
      g.textAlign = 'center'
      if (n !== 'Starlink' && n !== 'Galileo') g.fillText(n, cx, cy + r + 15)
    }
    // Earth: a small lit globe, sunlit from the upper left, with a hairline limb.
    inkHalo(g, cx, cy, Rpx, Rpx * 1.35, PRINT.teal, 0.22, 4)
    inkOrb(g, cx, cy, Rpx, [PRINT.navy, PRINT.indigo, PRINT.cobalt, PRINT.azure, PRINT.teal, PRINT.foam], -0.6, -0.6)
    g.beginPath()
    g.arc(cx, cy, Rpx, 0, Math.PI * 2)
    g.strokeStyle = css(PRINT.teal, 0.7)
    g.lineWidth = 1.5
    g.stroke()
    g.lineWidth = 1
    const spin = still ? 0 : t * 0.25
    g.fillStyle = css(INKS.mid, 1)
    g.fillRect(cx + Math.cos(spin) * Rpx - 2.5, cy + Math.sin(spin) * Rpx - 2.5, 5, 5)
    // Satellite: angular speed scaled from the real period, so faster orbits turn faster.
    const r = rad(alt, Rpx, Max)
    const period = O?.period_s ?? DAY
    const ang = still ? -0.8 : t * 0.25 * (86164 / period) ** 0.5 - 0.8
    const sx = cx + Math.cos(ang) * r
    const sy = cy + Math.sin(ang) * r
    g.strokeStyle = css(INKS.warm, 0.85)
    g.beginPath()
    g.arc(cx, cy, r, 0, Math.PI * 2)
    g.stroke()
    g.fillStyle = css(INKS.base, 1)
    g.fillRect(sx - 6, sy - 6, 12, 12)
    g.fillStyle = css(INKS.warm, 1)
    g.fillRect(sx - 4, sy - 4, 8, 8)
  })
  return (
    <div className="gx-fill" ref={ref} role="img" aria-label="Earth with orbits, shaded by whether a clock in orbit gains or loses time">
      <canvas ref={canvas} />
    </div>
  )
}

/** The trip as a drawing on a flat map: each leg along its latitude, eastward or westward by its heading. */
function RouteMap({ legs, home, gains }: { legs: Leg[]; home: number; gains: number[] | null }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const st = useLatest({ legs, home, gains, size })
  const still = reducedMotion()
  useFrame((t) => {
    const c = canvas.current
    const { legs, home, gains, size } = st.current
    if (!c || !size.w) return
    const W = size.w
    const H = size.h
    const g = fit(c, W, H)
    g.clearRect(0, 0, W, H)
    const pad = 28
    const mw = Math.min(W - pad * 2 - 24, (H - pad * 2) * 2)
    const mh = mw / 2
    const x0 = (W - mw) / 2 + 12
    const y0 = (H - mh) / 2
    const X = (lon: number) => x0 + ((((lon + 180) % 360) + 360) % 360) / 360 * mw
    const Y = (lat: number) => y0 + ((90 - lat) / 180) * mh
    // graticule
    g.strokeStyle = css(INKS.mid, 0.08)
    for (let lon = -180; lon <= 180; lon += 30) {
      const x = Math.round(x0 + ((lon + 180) / 360) * mw) + 0.5
      g.beginPath()
      g.moveTo(x, y0)
      g.lineTo(x, y0 + mh)
      g.stroke()
    }
    for (let la = -90; la <= 90; la += 30) {
      const y = Math.round(Y(la)) + 0.5
      g.strokeStyle = css(INKS.mid, la === 0 ? 0.24 : 0.08)
      g.beginPath()
      g.moveTo(x0, y)
      g.lineTo(x0 + mw, y)
      g.stroke()
    }
    g.font = '10px "Literata Variable", Georgia, serif'
    g.fillStyle = css(INKS.mid, 0.5)
    g.textAlign = 'right'
    g.textBaseline = 'middle'
    for (const la of [60, 30, 0, -30, -60]) g.fillText(`${la}°`, x0 - 6, Y(la))
    // home latitude
    g.setLineDash([3, 4])
    g.strokeStyle = css(INKS.mid, 0.5)
    g.beginPath()
    g.moveTo(x0, Y(home))
    g.lineTo(x0 + mw, Y(home))
    g.stroke()
    g.setLineDash([])
    g.textAlign = 'left'
    g.textBaseline = 'bottom'
    g.fillText('HOME', x0 + 4, Y(home) - 3)
    // legs
    let lon = -77
    const pts: { lon: number; lat: number; i: number }[] = []
    legs.forEach((l, i) => {
      const lat = l.lat_deg ?? 0
      const east = Math.sin(((l.heading_deg ?? 90) * Math.PI) / 180)
      const dist = (l.speed_mps ?? 0) * l.hours * 3600 * east
      const dlon = (dist / (R_E * Math.max(0.05, Math.cos((lat * Math.PI) / 180)))) * (180 / Math.PI)
      const steps = Math.max(2, Math.ceil(Math.abs(dlon) / 2))
      for (let k = 0; k <= steps; k++) pts.push({ lon: lon + (dlon * k) / steps, lat, i })
      lon += dlon
    })
    g.lineWidth = 2
    let prev: { x: number; y: number } | null = null
    for (const p of pts) {
      const x = X(p.lon)
      const y = Y(p.lat)
      const gain = gains?.[p.i]
      g.strokeStyle = css(gain === undefined ? INKS.mid : gain > 0 ? INKS.cool : INKS.hot, 0.95)
      if (prev && Math.abs(x - prev.x) < mw / 2) {
        g.beginPath()
        g.moveTo(prev.x, prev.y)
        g.lineTo(x, y)
        g.stroke()
      }
      prev = { x, y }
    }
    g.lineWidth = 1
    // leg starts and a travelling marker
    legs.forEach((_, i) => {
      const p = pts.find((q) => q.i === i)
      if (!p) return
      g.fillStyle = css(INKS.base, 1)
      g.fillRect(X(p.lon) - 4, Y(p.lat) - 4, 8, 8)
      g.strokeStyle = css(INKS.mid, 0.9)
      g.strokeRect(X(p.lon) - 3.5, Y(p.lat) - 3.5, 7, 7)
      g.fillStyle = css(INKS.mid, 0.8)
      g.textBaseline = 'bottom'
      g.fillText(String(i + 1).padStart(2, '0'), X(p.lon) + 6, Y(p.lat) - 5)
    })
    if (pts.length) {
      const u = still ? 1 : (t * 0.08) % 1
      const p = pts[Math.min(pts.length - 1, Math.floor(u * pts.length))]!
      g.fillStyle = css(INKS.warm, 1)
      g.fillRect(X(p.lon) - 4, Y(p.lat) - 4, 8, 8)
    }
  })
  return (
    <div className="gx-route" ref={ref} role="img" aria-label="The trip's legs drawn on a flat map of the Earth">
      <canvas ref={canvas} />
    </div>
  )
}

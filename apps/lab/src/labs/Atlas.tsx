import { useMemo, useState } from 'react'
import type { Scenario } from '@gravity/engine'
import { useEngine, usePersist } from '../lib/hooks.ts'
import { duration, sci, signed, sup } from '../lib/format.ts'
import { LabHead, Notes, Problem, Readout, Readouts, Section, Select, Tag, Tex } from '../lib/ui.tsx'
import { Ladder } from './atlas/Ladder.tsx'
import { downloadJson, downloadText, rowsToCsv } from '../lib/export.ts'

const GROUPS: Record<string, string> = {
  speed: 'Everyday speed',
  height: 'Height on Earth',
  flight: 'Flights',
  orbit: 'Orbits',
  solar: 'Solar system',
  compact: 'Dead stars & black holes',
  particle: 'Particles',
  journey: 'Journeys',
  cosmic: 'Cosmic expansion',
}

// The ladder axis is |ln(dτ/dt)|: equal to the fractional offset when it is small,
// and to ln(time-dilation factor) when it is large, so one log axis spans 10⁻¹⁸ to 10¹.
const LO = -18
const HI = 1.3
const pos = (s: Scenario) => {
  const m = Math.abs(s.ln_rate)
  return m === 0 ? 0 : Math.min(1, Math.max(0, (Math.log10(m) - LO) / (HI - LO)))
}

/** How a scenario's clock reads against its reference, in words. */
export function verdict(s: Pick<Scenario, 'ln_rate' | 'offset'>) {
  const factor = Math.exp(-s.ln_rate)
  if (Math.abs(s.ln_rate) > 0.01) {
    return s.ln_rate < 0 ? `runs ${sci(factor, 4)}× slower` : `runs ${sci(1 / factor, 4)}× faster`
  }
  return s.offset > 0 ? `slow by ${sci(s.offset, 3)}` : `fast by ${sci(-s.offset, 3)}`
}

export default function Atlas() {
  const { data, error } = useEngine('scenarios', {})
  const [sel, setSel] = usePersist<string>('atlas.sel', 'gps')
  const [a, setA] = usePersist<string>('atlas.a', 'gps')
  const [b, setB] = usePersist<string>('atlas.b', 'iss')
  const [order, setOrder] = useState<'group' | 'size'>('group')
  const list = useMemo(() => {
    const l = [...(data ?? [])]
    if (order === 'size') l.sort((x, y) => Math.abs(x.ln_rate) - Math.abs(y.ln_rate))
    return l
  }, [data, order])
  const by = (id: string) => data?.find((s) => s.id === id)
  const cur = by(sel)
  const A = by(a)
  const B = by(b)

  const ticks = []
  for (let e = LO; e <= 1; e += 3) ticks.push(e)

  let lastGroup = ''
  return (
    <div className="lab">
      <LabHead
        kicker="Atlas"
        title="Every clock, on one ladder"
        lede={
          <>
            Walking, lifting a clock 33 cm, a GPS satellite, the surface of the Sun, a neutron star, a planet beside
            Gargantua. Each rung shows how far a clock drifts from its reference, from one part in 10{sup(-17)} to a
            factor of sixty thousand. Click one to see what it is compared against and how the number was obtained.
          </>
        }
      />
      <Ladder data={data} error={error} groups={Object.keys(GROUPS)} sel={sel} setSel={setSel} verdict={verdict} />
      <div className="split wide">
        <Section
          title="The ladder of time dilation"
          aside={
            <div className="row small">
              <span className="muted">
                <i style={{ color: 'var(--slow)' }}>■</i> runs slow <i style={{ color: 'var(--fast)' }}>■</i> runs fast
              </span>
              <button type="button" className="chip" aria-pressed={order === 'size'} onClick={() => setOrder(order === 'size' ? 'group' : 'size')}>
                sort by size
              </button>
            </div>
          }
        >
          <div className="ladder-axis" aria-hidden>
            <span />
            <div>
              {ticks.map((e) => (
                <span key={e} style={{ left: `${((e - LO) / (HI - LO)) * 100}%` }}>
                  10{sup(e)}
                </span>
              ))}
            </div>
            <span style={{ textAlign: 'right' }}>|ln dτ/dt|</span>
          </div>
          <div className="ladder">
            {list.map((s) => {
              const head = order === 'group' && s.group !== lastGroup
              lastGroup = s.group
              const u = pos(s)
              const col = s.ln_rate < 0 ? 'var(--slow)' : 'var(--fast)'
              return (
                <div key={s.id}>
                  {head && <h4 className="muted small" style={{ margin: '10px 10px 2px', fontWeight: 500 }}>{GROUPS[s.group] ?? s.group}</h4>}
                  <button type="button" className="rung" aria-pressed={s.id === sel} onClick={() => setSel(s.id)}>
                    <span className="rung-name">
                      {s.name}
                      <small>{s.clock}</small>
                    </span>
                    <span className="rung-bar" aria-hidden>
                      <i style={{ left: 0, width: `${u * 100}%`, background: `linear-gradient(90deg, transparent, ${col})`, opacity: 0.85 }} />
                      <i style={{ left: `calc(${u * 100}% - 2px)`, width: 4, background: col }} />
                    </span>
                    <span className="rung-val" style={{ color: col }}>
                      {Math.abs(s.ln_rate) > 0.01 ? `×${sci(Math.exp(-s.ln_rate), 3)}` : signed(-s.offset, 2)}
                    </span>
                  </button>
                </div>
              )
            })}
          </div>
          <div className="row">
            <button type="button" className="link" onClick={() => data && downloadText('scenarios.csv', rowsToCsv(data as unknown as Record<string, unknown>[]))}>
              Export CSV
            </button>
            <button type="button" className="link" onClick={() => data && downloadJson('scenarios.json', data)}>
              Export JSON
            </button>
          </div>
        </Section>
        <div className="detail">
          {cur && <Detail s={cur} />}
        </div>
      </div>

      <Section title="Compare any two clocks">
        <p>
          Both clocks are referred to their own references, so the comparison is only physical when those match. The
          ratio is computed from logarithms, so 10{sup(-17)} differences survive.
        </p>
        <div className="cols-2">
          <Select label="Clock A" value={a} onChange={setA} options={(data ?? []).map((s) => [s.id, s.name] as const)} />
          <Select label="Clock B" value={b} onChange={setB} options={(data ?? []).map((s) => [s.id, s.name] as const)} />
        </div>
        {A && B && <Compare A={A} B={B} />}
      </Section>

      <Notes>
        <p>
          Each scenario's rate is the ratio of proper time to the reference clock's time, stored as its logarithm.
          For tiny effects the ladder position is the fractional offset itself; for large ones it is the logarithm of
          the dilation factor.
        </p>
        <Tex block>{String.raw`\left|\ln \frac{d\tau}{dt}\right| \approx \left|1-\frac{d\tau}{dt}\right| \text{ when small},\qquad \frac{d\tau}{dt} = \sqrt{1-\frac{2GM}{rc^2}-\frac{v^2}{c^2}}\ \text{(Schwarzschild)}`}</Tex>
        <p>
          Measured values are quoted from the experiment named beside each scenario so you can check the model against
          nature, not just against itself.
        </p>
      </Notes>
    </div>
  )
}

function Detail({ s }: { s: Scenario }) {
  const slow = s.ln_rate < 0
  return (
    <div className="panel">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h4>{GROUPS[s.group]}</h4>
        <Tag kind={s.kind} />
      </div>
      <h3 style={{ fontFamily: 'var(--serif)', fontWeight: 400, fontSize: 28, lineHeight: 1.1 }}>{s.name}</h3>
      <p className="small" style={{ margin: 0 }}>
        <b>{s.clock}</b> <span className="muted">compared with</span> <b>{s.reference}</b>
      </p>
      <div className="big-num" style={{ color: slow ? 'var(--slow)' : 'var(--fast)' }}>
        {verdict(s)}
      </div>
      <Readouts>
        <Readout label="dτ/dt" value={Math.abs(s.offset) < 1e-6 ? `1 ${s.offset > 0 ? '−' : '+'} ${sci(Math.abs(s.offset), 4)}` : sci(s.rate, 6)} />
        <Readout label={`Drift over ${duration(s.span_s, 3)}`} value={signed(s.accumulated_s, 3) + ' s'} sub={duration(Math.abs(s.accumulated_s)) + (s.accumulated_s < 0 ? ' behind' : ' ahead')} tone={slow ? 'slow' : 'fast'} />
        <Readout label="Per day" value={duration(Math.abs(s.per_day_s))} sub={s.per_day_s < 0 ? 'lost' : 'gained'} />
        <Readout label="Redshift z" value={sci(s.redshift, 4)} />
        {Math.abs(s.ln_rate) > 0.01 && <Readout label="1 hour on this clock" value={duration(3600 * Math.exp(-s.ln_rate))} sub="passes on the reference" tone="gold" />}
      </Readouts>
      <p className="small muted" style={{ margin: 0 }}>
        Cause: <span style={{ color: s.cause === 'gravity' ? 'var(--grav)' : s.cause === 'speed' ? 'var(--fast)' : 'var(--ink)' }}>{s.cause}</span> · Model: {s.model}
      </p>
      {s.measured && (
        <p className="small" style={{ margin: 0, borderLeft: '2px solid var(--light)', paddingLeft: 10 }}>
          <span className="muted">Measured:</span> {s.measured}
        </p>
      )}
    </div>
  )
}

function Compare({ A, B }: { A: Scenario; B: Scenario }) {
  const d = A.ln_rate - B.ln_rate
  const off = -Math.expm1(d)
  const sameRef = A.reference === B.reference
  const day = 86400
  return (
    <div className="panel">
      <div className="row" style={{ gap: 18, alignItems: 'baseline' }}>
        <span>{A.name}</span>
        <span className="vs muted">vs</span>
        <span>{B.name}</span>
      </div>
      <Readouts>
        <Readout label="A relative to B" value={Math.abs(d) > 0.01 ? `×${sci(Math.exp(d), 5)}` : `${off > 0 ? 'slow' : 'fast'} by ${sci(Math.abs(off), 4)}`} tone={off > 0 ? 'slow' : 'fast'} />
        <Readout label="A drifts per day" value={signed(-off * day, 4) + ' s'} sub={duration(Math.abs(off * day))} />
        <Readout label="Per year" value={duration(Math.abs(off * 365.25 * day))} sub={off > 0 ? 'A falls behind' : 'A gets ahead'} />
        <Readout label="Ratio of effects" value={B.ln_rate !== 0 ? sci(A.ln_rate / B.ln_rate, 4) : '—'} sub="ln rate A ÷ ln rate B" />
      </Readouts>
      {!sameRef && (
        <p className="small muted" style={{ margin: 0 }}>
          References differ ({A.reference} vs {B.reference}); read this as a comparison of magnitudes, not a clock you
          could hold side by side.
        </p>
      )}
    </div>
  )
}

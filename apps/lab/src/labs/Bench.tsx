import { useEffect, useMemo, useState } from 'react'
import { raw } from '../lib/engine.ts'
import { useEngine, usePersist } from '../lib/hooks.ts'
import { fix, sci } from '../lib/format.ts'
import { LabHead, Notes, Section, Toggle } from '../lib/ui.tsx'
import { Plot } from '../lib/Plot.tsx'
import { INK } from '../lib/color.ts'
import { downloadJson, downloadText, toCsv } from '../lib/export.ts'

interface Sweep {
  name: string
  op: string
  base: string
  param: string
  from: number
  to: number
  n: number
  log: boolean
  outputs: string
}

const SWEEPS: Sweep[] = [
  { name: 'Hovering clock near a 1 M☉ mass', op: 'clock.rate', base: '{"mass_solar": 1, "motion": "static"}', param: 'r_over_rs', from: 1.001, to: 1e6, n: 200, log: true, outputs: 'offset, gravity_only.offset' },
  { name: 'Satellite clock against altitude', op: 'earth.orbit', base: '{}', param: 'altitude_m', from: 1e5, to: 1e8, n: 200, log: true, outputs: 'gravity, motion, ln_rate' },
  { name: 'Kerr ISCO clock against spin', op: 'kerr.properties', base: '{"n": 2}', param: 'one_minus_spin', from: 1e-15, to: 1, n: 200, log: true, outputs: 'isco_rate_prograde.rate, isco_rate_retrograde.rate' },
  { name: 'Rocket at 1 g: crew years against distance', op: 'sr.rocket', base: '{"accel_g": 1, "n": 2}', param: 'distance_ly', from: 1, to: 1e6, n: 120, log: true, outputs: 'ship_time_yr, earth_time_yr' },
  { name: 'Age of the universe against H₀', op: 'cosmo.at', base: '{"z": 0}', param: 'h0', from: 60, to: 80, n: 100, log: false, outputs: 'age_now_gyr' },
]

const EXAMPLES = [
  '{"op": "sr.kinematics", "speed_mps": 7660}',
  '{"op": "clock.rate", "body": "earth", "r_over_rs": 3e9, "motion": "circular"}',
  '{"op": "kerr.solve", "hours_per_years": 7}',
  '{"op": "earth.trip", "legs": [{"hours": 10, "height_m": 11000, "lat_deg": 50, "speed_mps": 250, "heading_deg": 270}]}',
  '{"op": "geodesic.schwarzschild", "r": 7, "periapsis": 7, "apoapsis": 40, "n": 20}',
  '{"op": "batch", "requests": [{"op": "cosmo.at", "z": 1}, {"op": "cosmo.at", "z": 2}]}',
]

const get = (o: unknown, path: string): number => {
  let v: unknown = o
  for (const k of path.split('.')) v = v && typeof v === 'object' ? (v as Record<string, unknown>)[k] : undefined
  return typeof v === 'number' ? v : NaN
}

export default function Bench() {
  return (
    <div className="lab">
      <LabHead
        kicker="Workbench"
        title="Run the engine yourself"
        lede={
          <>
            Everything in the other labs is one JSON request to the same Rust engine. Sweep any parameter of any
            operation and export the table, or talk to the protocol directly. The same requests work from the command
            line through <code>gravity-cli</code>, so a figure here can be rebuilt in a script.
          </>
        }
      />
      <SweepBuilder />
      <Console />
      <div className="cols-2">
        <Constants />
        <Capabilities />
      </div>
      <Notes>
        <p>
          Command line: <code>echo &apos;{'{'}"op":"kerr.solve","hours_per_years":7{'}'}&apos; | cargo run -q -p gravity-cli</code>. Every
          response is <code>{'{'}"ok":true,"result":…{'}'}</code> or <code>{'{'}"ok":false,"error":{'{'}"kind","message"{'}'}{'}'}</code>;
          results that compute a rate say whether they are exact, first post-Newtonian (1PN) or numerical.
        </p>
      </Notes>
    </div>
  )
}

function SweepBuilder() {
  const [s, setS] = usePersist<Sweep>('bench.sweep', SWEEPS[0]!)
  const [res, setRes] = useState<{ x: number[]; ys: Record<string, number[]>; errors: number; ms: number; first?: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [bad, setBad] = useState<string | null>(null)
  const outs = s.outputs.split(',').map((x) => x.trim()).filter(Boolean)
  const xs = useMemo(() => {
    const n = Math.max(2, Math.min(512, Math.round(s.n)))
    return Array.from({ length: n }, (_, i) => {
      const u = i / (n - 1)
      return s.log ? s.from * (s.to / s.from) ** u : s.from + u * (s.to - s.from)
    })
  }, [s.from, s.to, s.n, s.log])
  const run = async () => {
    let base: Record<string, unknown>
    try {
      base = JSON.parse(s.base || '{}')
    } catch (e) {
      setBad(`Base arguments are not valid JSON: ${(e as Error).message}`)
      return
    }
    if (s.log && !(s.from > 0 && s.to > 0)) {
      setBad('A logarithmic sweep needs positive limits')
      return
    }
    setBad(null)
    setBusy(true)
    const req = { op: 'batch', requests: xs.map((x) => ({ ...base, op: s.op, [s.param]: x })) }
    const { text, ms } = await raw(JSON.stringify(req))
    setBusy(false)
    const env = JSON.parse(text) as { ok: boolean; result?: { ok: boolean; result?: unknown; error?: { message: string } }[]; error?: { message: string } }
    if (!env.ok || !env.result) {
      setBad(env.error?.message ?? 'The engine refused the batch')
      return
    }
    const ys: Record<string, number[]> = {}
    for (const o of outs) ys[o] = env.result.map((r) => (r.ok ? get(r.result, o) : NaN))
    const failed = env.result.filter((r) => !r.ok)
    setRes({ x: xs, ys, errors: failed.length, ms, first: failed[0]?.error?.message })
  }
  useEffect(() => {
    void run()
    // rerun when a preset is picked
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.name])
  const palette = [INK.gold, INK.light, INK.grav, INK.fast, INK.slow]
  const anyNeg = res ? Object.values(res.ys).some((a) => a.some((v) => v < 0)) : false
  const field = (k: keyof Sweep, label: string, type: 'text' | 'number' = 'text') => (
    <label className="numfield">
      <span>{label}</span>
      <input
        type={type}
        value={String(s[k])}
        spellCheck={false}
        onChange={(e) => setS({ ...s, name: 'custom', [k]: type === 'number' ? Number(e.target.value) : e.target.value })}
      />
    </label>
  )
  return (
    <Section title="Parameter sweep">
      <div className="chips">
        {SWEEPS.map((p) => (
          <button key={p.name} type="button" className="chip" aria-pressed={s.name === p.name} onClick={() => setS(p)}>
            {p.name}
          </button>
        ))}
      </div>
      <div className="split">
        <div style={{ minWidth: 0 }}>
          {res && (
            <Plot
              name={`sweep-${s.op}-${s.param}`}
              series={outs.map((o, i) => ({ label: o, x: res.x, y: res.ys[o] ?? [], color: palette[i % palette.length]!, width: 2 }))}
              xScale={s.log ? 'log' : 'lin'}
              yScale={anyNeg ? 'symlog' : 'log'}
              xLabel={s.param}
              yLabel={outs.join(', ')}
              height={320}
            />
          )}
        </div>
        <div className="panel">
          {field('op', 'Operation')}
          {field('base', 'Fixed arguments (JSON)')}
          {field('param', 'Swept argument')}
          <div className="cols-2" style={{ gap: 8 }}>
            {field('from', 'From', 'number')}
            {field('to', 'To', 'number')}
          </div>
          <div className="cols-2" style={{ gap: 8, alignItems: 'end' }}>
            {field('n', 'Points (≤ 512)', 'number')}
            <Toggle label="Log spacing" on={s.log} onChange={(v) => setS({ ...s, name: 'custom', log: v })} />
          </div>
          {field('outputs', 'Outputs (comma-separated paths)')}
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn primary" onClick={() => void run()} disabled={busy}>
              {busy ? 'Running…' : 'Run sweep'}
            </button>
            {res && (
              <>
                <button type="button" className="btn" onClick={() => downloadText(`sweep-${s.op}.csv`, toCsv({ [s.param]: res.x, ...res.ys }), 'text/csv')}>
                  CSV
                </button>
                <button type="button" className="btn" onClick={() => downloadJson(`sweep-${s.op}.json`, { sweep: s, x: res.x, y: res.ys })}>
                  JSON
                </button>
              </>
            )}
          </div>
          {bad && <div className="problem">{bad}</div>}
          {res && (
            <p className="small muted" style={{ margin: 0 }}>
              {res.x.length} requests in {fix(res.ms, 1)} ms.
              {res.errors > 0 && ` ${res.errors} failed (left as gaps): ${res.first}`}
            </p>
          )}
        </div>
      </div>
    </Section>
  )
}

function Console() {
  const [text, setText] = usePersist('bench.console', EXAMPLES[0]!)
  const [out, setOut] = useState<{ text: string; ms: number } | null>(null)
  const send = async () => {
    const r = await raw(text)
    try {
      setOut({ text: JSON.stringify(JSON.parse(r.text), null, 2), ms: r.ms })
    } catch {
      setOut(r)
    }
  }
  return (
    <Section title="Protocol console">
      <div className="chips">
        {EXAMPLES.map((e) => (
          <button key={e} type="button" className="chip" onClick={() => setText(e)}>
            {(JSON.parse(e) as { op: string }).op}
          </button>
        ))}
      </div>
      <div className="cols-2">
        <div style={{ display: 'grid', gap: 8 }}>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void send()
            }}
            rows={10}
            spellCheck={false}
            aria-label="JSON request"
          />
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn primary" onClick={() => void send()}>
              Send ⌘↵
            </button>
            {out && <span className="small muted">{fix(out.ms, 2)} ms</span>}
          </div>
        </div>
        <pre className="out" aria-live="polite">
          {out?.text ?? 'The response appears here.'}
        </pre>
      </div>
    </Section>
  )
}

function Constants() {
  const c = useEngine('constants', {})
  return (
    <Section title="Constants the engine uses">
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th className="num">Value</th>
              <th>Unit</th>
              <th>Source</th>
            </tr>
          </thead>
          <tbody>
            {c.data?.map((k) => (
              <tr key={k.key}>
                <td className="mono">{k.key}</td>
                <td className="num">{Math.abs(Math.log10(Math.abs(k.value) || 1)) > 4 ? sci(k.value, 10) : String(k.value)}</td>
                <td>{k.unit}</td>
                <td className="muted small">{k.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  )
}

function Capabilities() {
  const c = useEngine('capabilities', {})
  return (
    <Section title={`Operations${c.data ? ` · protocol ${c.data.version}` : ''}`}>
      <div className="table-wrap">
        <table>
          <tbody>
            {c.data?.ops.map((o) => (
              <tr key={o.op}>
                <td className="mono" style={{ whiteSpace: 'nowrap' }}>
                  {o.op}
                </td>
                <td className="small">{o.about}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  )
}

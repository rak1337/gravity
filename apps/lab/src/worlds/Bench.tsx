// Workbench. Everything in the other worlds is one JSON request to the same Rust engine. Here you
// sweep any argument of any operation and export the table, talk to the protocol directly, or
// read the constants and the list of operations the engine offers.

import { useEffect, useMemo, useState } from 'react'
import { raw } from '../lib/engine.ts'
import { downloadJson, downloadText, toCsv } from '../lib/export.ts'
import { fix, sci } from '../lib/format.ts'
import { useEngine, usePersist } from '../lib/hooks.ts'
import { Chart } from '../shell/Chart.tsx'
import { INKS } from '../shell/inks.ts'
import { Chip, Guide, Line, Modes, Now, Stage, Tools, type Ink } from '../shell/kit.tsx'

type Scene = 'sweep' | 'console' | 'constants' | 'ops'
const SCENES = [
  ['sweep', 'Sweep'],
  ['console', 'Console'],
  ['constants', 'Constants'],
  ['ops', 'Operations'],
] as const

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
  { name: 'Hovering clock near one solar mass', op: 'clock.rate', base: '{"mass_solar": 1, "motion": "static"}', param: 'r_over_rs', from: 1.001, to: 1e6, n: 200, log: true, outputs: 'offset, gravity_only.offset' },
  { name: 'Satellite clock against altitude', op: 'earth.orbit', base: '{}', param: 'altitude_m', from: 1e5, to: 1e8, n: 200, log: true, outputs: 'gravity, motion, ln_rate' },
  { name: 'Kerr ISCO clock against spin', op: 'kerr.properties', base: '{"n": 2}', param: 'one_minus_spin', from: 1e-15, to: 1, n: 200, log: true, outputs: 'isco_rate_prograde.rate, isco_rate_retrograde.rate' },
  { name: 'Rocket at 1 g, crew years against distance', op: 'sr.rocket', base: '{"accel_g": 1, "n": 2}', param: 'distance_ly', from: 1, to: 1e6, n: 120, log: true, outputs: 'ship_time_yr, earth_time_yr' },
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

const INK_ORDER: Ink[] = ['warm', 'cool', 'hot', 'mid']
const RGB = { warm: INKS.warm, cool: INKS.cool, hot: INKS.hot, mid: INKS.mid } as const

/** A whole power of ten for the chart, which raises the exponent itself. */
const tick10 = (v: number) => `10^${Math.round(v)}`

const get = (o: unknown, path: string): number => {
  let v: unknown = o
  for (const k of path.split('.')) v = v && typeof v === 'object' ? (v as Record<string, unknown>)[k] : undefined
  return typeof v === 'number' ? v : NaN
}

export default function Bench() {
  const [scene, setScene] = usePersist<Scene>('bench.scene', 'sweep')
  return (
    <>
      <Modes label="What to do" value={scene} options={SCENES} onChange={setScene} />
      {scene === 'sweep' && <SweepScene />}
      {scene === 'console' && <ConsoleScene />}
      {scene === 'constants' && <ConstantsScene />}
      {scene === 'ops' && <OpsScene />}
      <Guide title="Run the engine yourself">
        <Now title="Every number in every world is one JSON request to the same Rust engine" />
        <p>
          Sweep any argument of any operation and export the table, or talk to the protocol directly. The same requests
          work from the command line through gravity-cli, so a figure here can be rebuilt in a script:
        </p>
        <pre className="gx-code">echo '{'{'}"op":"kerr.solve","hours_per_years":7{'}'}' | cargo run -q -p gravity-cli</pre>
        <p>
          Every response is either {'{'}"ok": true, "result": …{'}'} or {'{'}"ok": false, "error": {'{'}"kind", "message"{'}'}
          {'}'}. Results that compute a clock rate carry it as ln(dτ/dt), and say whether they are exact, first
          post-Newtonian (1PN) or numerical.
        </p>
        <p>
          A sweep is a single batch request, one entry per point. Outputs are dotted paths into each result, such as
          gravity_only.offset. Points the engine refuses are left as gaps, and the count of failures is reported.
        </p>
      </Guide>
    </>
  )
}

function SweepScene() {
  const [s, setS] = usePersist<Sweep>('bench.sweep', SWEEPS[0]!)
  const [res, setRes] = useState<{ x: number[]; ys: Record<string, number[]>; errors: number; ms: number; first?: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [bad, setBad] = useState<string | null>(null)
  const outs = s.outputs
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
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
      setBad(`The fixed arguments are not valid JSON: ${(e as Error).message}`)
      return
    }
    if (s.log && !(s.from > 0 && s.to > 0)) {
      setBad('A logarithmic sweep needs positive limits.')
      return
    }
    setBad(null)
    setBusy(true)
    const req = { op: 'batch', requests: xs.map((x) => ({ ...base, op: s.op, [s.param]: x })) }
    const { text, ms } = await raw(JSON.stringify(req))
    setBusy(false)
    const env = JSON.parse(text) as { ok: boolean; result?: { ok: boolean; result?: unknown; error?: { message: string } }[]; error?: { message: string } }
    if (!env.ok || !env.result) {
      setBad(env.error?.message ?? 'The engine refused the batch.')
      return
    }
    const ys: Record<string, number[]> = {}
    for (const o of outs) ys[o] = env.result.map((r) => (r.ok ? get(r.result, o) : NaN))
    const failed = env.result.filter((r) => !r.ok)
    setRes({ x: xs, ys, errors: failed.length, ms, first: failed[0]?.error?.message })
  }
  useEffect(() => {
    // Rerun when a preset is picked; edits wait for the Run button.
    if (s.name !== 'custom') void run()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.name])

  // Draw y on a log axis when every value is positive and they span more than three decades.
  const all = res ? Object.values(res.ys).flat().filter(Number.isFinite) : []
  const yLog = all.length > 0 && all.every((v) => v > 0) && Math.max(...all) / Math.min(...all) > 1e3
  const edit = (k: keyof Sweep, label: string, type: 'text' | 'number' = 'text') => (
    <label className="gx-field">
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
    <>
      <Tools>
        {SWEEPS.map((p) => (
          <Chip key={p.name} on={s.name === p.name} onClick={() => setS(p)}>
            {p.name}
          </Chip>
        ))}
        <div className="gx-form">
          {edit('op', 'Operation')}
          {edit('base', 'Fixed arguments, as JSON')}
          {edit('param', 'Swept argument')}
          <div className="fr-pair">
            {edit('from', 'From', 'number')}
            {edit('to', 'To', 'number')}
          </div>
          <div className="fr-pair">
            {edit('n', 'Points, up to 512', 'number')}
            <Chip on={s.log} onClick={() => setS({ ...s, name: 'custom', log: !s.log })}>
              Log spacing
            </Chip>
          </div>
          {edit('outputs', 'Outputs, comma-separated paths')}
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn primary" onClick={() => void run()} disabled={busy}>
            {busy ? 'Running' : 'Run sweep'}
          </button>
          {res && (
            <>
              <button type="button" className="btn" onClick={() => downloadText(`sweep-${s.op}.csv`, toCsv({ [s.param]: res.x, ...res.ys }), 'text/csv')}>
                Save CSV
              </button>
              <button type="button" className="btn" onClick={() => downloadJson(`sweep-${s.op}.json`, { sweep: s, x: res.x, y: res.ys })}>
                Save JSON
              </button>
            </>
          )}
        </div>
      </Tools>
      <Stage
        readout={
          <>
            {res &&
              outs.map((o, i) => {
                const ys = res.ys[o] ?? []
                const ok = ys.filter(Number.isFinite)
                return (
                  <Line key={o} k={o} ink={INK_ORDER[i % INK_ORDER.length]}>
                    <span className="gx-m">
                      <b>{ok.length ? `${sci(Math.min(...ok), 3)} to ${sci(Math.max(...ok), 3)}` : 'no values'}</b>{' '}
                      <span className="gx-dim">over the sweep</span>
                    </span>
                  </Line>
                )
              })}
            {res && (
              <Line k="time" ink="none">
                <span className="gx-m">
                  <b>{fix(res.ms, 1)} ms</b>{' '}
                  <span className="gx-dim">
                    for {res.x.length} requests{res.errors > 0 ? `; ${res.errors} failed and are left as gaps: ${res.first}` : ''}
                  </span>
                </span>
              </Line>
            )}
            {bad && (
              <div className="gx-problem" role="alert">
                {bad}
              </div>
            )}
          </>
        }
      >
        <div className="gx-fill gx-bench-plot">
          {res && (
            <Chart
              label={`${outs.join(', ')} against ${s.param}`}
              xLog={s.log}
              yDecades={yLog}
              xLabel={s.param}
              yLabel={outs.join(', ')}
              format={{ x: (v) => (s.log && (v >= 1e4 || v < 1e-2) ? tick10(Math.log10(v)) : Math.abs(v) >= 1e4 || (v !== 0 && Math.abs(v) < 1e-2) ? sci(v, 2) : String(+v.toPrecision(3))), y: yLog ? tick10 : (v) => sci(v, 2) }}
              series={outs.map((o, i) => ({
                x: res.x,
                y: (res.ys[o] ?? []).map((v) => (yLog ? Math.log10(v) : v)),
                ink: RGB[INK_ORDER[i % INK_ORDER.length] as keyof typeof RGB],
                width: 2,
              }))}
            />
          )}
        </div>
      </Stage>
    </>
  )
}

function ConsoleScene() {
  const [text, setText] = usePersist('bench.console', EXAMPLES[0]!)
  const [out, setOut] = useState<{ text: string; ms: number; ok: boolean } | null>(null)
  const send = async () => {
    const r = await raw(text)
    try {
      const j = JSON.parse(r.text) as { ok?: boolean }
      setOut({ text: JSON.stringify(j, null, 2), ms: r.ms, ok: j.ok !== false })
    } catch {
      setOut({ ...r, ok: false })
    }
  }
  return (
    <>
      <Tools>
        {EXAMPLES.map((e) => (
          <Chip key={e} on={text === e} onClick={() => setText(e)}>
            {(JSON.parse(e) as { op: string }).op}
          </Chip>
        ))}
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="btn primary" onClick={() => void send()}>
            Send request
          </button>
          <span className="muted small">or ⌘ Enter in the editor</span>
        </div>
      </Tools>
      <Stage
        readout={
          out && (
            <Line k="reply" ink={out.ok ? 'cool' : 'hot'}>
              <span className="gx-m">
                <b>{fix(out.ms, 2)} ms</b> <span className="gx-dim">{out.ok ? 'the engine answered' : 'the engine refused the request'}</span>
              </span>
            </Line>
          )
        }
      >
        <div className="gx-fill gx-console">
          <label className="gx-console-pane">
            <span>Request</span>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void send()
              }}
              spellCheck={false}
            />
          </label>
          <div className="gx-console-pane">
            <span>Response</span>
            <pre aria-live="polite">{out?.text ?? 'Send a request and the reply appears here.'}</pre>
          </div>
        </div>
      </Stage>
    </>
  )
}

function ConstantsScene() {
  const c = useEngine('constants', {})
  return (
    <Stage>
      <div className="gx-fill gx-sheet">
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
                <td className="key">{k.key}</td>
                <td className="num">{Math.abs(Math.log10(Math.abs(k.value) || 1)) > 4 ? sci(k.value, 10) : String(k.value)}</td>
                <td>{k.unit}</td>
                <td className="note">{k.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Stage>
  )
}

function OpsScene() {
  const c = useEngine('capabilities', {})
  return (
    <Stage
      readout={
        c.data && (
          <Line k="protocol" ink="warm">
            <span className="gx-m">
              <b>version {c.data.version}</b> <span className="gx-dim">{c.data.ops.length} operations</span>
            </span>
          </Line>
        )
      }
    >
      <div className="gx-fill gx-sheet">
        <table>
          <tbody>
            {c.data?.ops.map((o) => (
              <tr key={o.op}>
                <td className="key">{o.op}</td>
                <td className="note">{o.about}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Stage>
  )
}

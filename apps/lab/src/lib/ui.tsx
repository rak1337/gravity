import { type ReactNode, useId, useMemo } from 'react'
import katex from 'katex'
import type { EngineErrorShape, Evidence } from '@gravity/engine'

/** A slider over a linear or logarithmic range; the value is always in real units. */
export function Slider(p: {
  label: ReactNode
  value: number
  min: number
  max: number
  onChange: (v: number) => void
  log?: boolean
  step?: number
  format?: (v: number) => string
  hint?: string
}) {
  const id = useId()
  const steps = 1000
  const toU = (v: number) => (p.log ? Math.log(v / p.min) / Math.log(p.max / p.min) : (v - p.min) / (p.max - p.min))
  const fromU = (u: number) => (p.log ? p.min * (p.max / p.min) ** u : p.min + u * (p.max - p.min))
  const u = Math.min(1, Math.max(0, toU(p.value)))
  return (
    <div className="slider">
      <div className="slider-head">
        <label htmlFor={id}>{p.label}</label>
        <output htmlFor={id}>{p.format ? p.format(p.value) : String(p.value)}</output>
      </div>
      <input
        id={id}
        type="range"
        min={0}
        max={steps}
        value={Math.round(u * steps)}
        style={{ '--u': `${u * 100}%` } as React.CSSProperties}
        onChange={(e) => {
          let v = fromU(Number(e.target.value) / steps)
          if (p.step) v = Math.round(v / p.step) * p.step
          p.onChange(v)
        }}
        aria-describedby={p.hint ? `${id}-h` : undefined}
      />
      {p.hint && (
        <div className="slider-hint" id={`${id}-h`}>
          {p.hint}
        </div>
      )}
    </div>
  )
}

export function NumberField(p: { label: ReactNode; value: number; onChange: (v: number) => void; unit?: string; step?: number }) {
  const id = useId()
  return (
    <div className="numfield">
      <label htmlFor={id}>{p.label}</label>
      <span>
        <input
          id={id}
          type="number"
          inputMode="decimal"
          step={p.step ?? 'any'}
          value={Number.isFinite(p.value) ? p.value : ''}
          onChange={(e) => {
            const v = Number(e.target.value)
            if (e.target.value !== '' && Number.isFinite(v)) p.onChange(v)
          }}
        />
        {p.unit && <em>{p.unit}</em>}
      </span>
    </div>
  )
}

export function Seg<T extends string>(p: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={p.label}>
      {p.options.map(([v, l]) => (
        <button key={v} type="button" role="radio" aria-checked={p.value === v} onClick={() => p.onChange(v)}>
          {l}
        </button>
      ))}
    </div>
  )
}

export function Select<T extends string>(p: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; label: string }) {
  const id = useId()
  return (
    <div className="select">
      <label htmlFor={id}>{p.label}</label>
      <select id={id} value={p.value} onChange={(e) => p.onChange(e.target.value as T)}>
        {p.options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </div>
  )
}

export function Toggle(p: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" className="toggle" aria-pressed={p.on} onClick={() => p.onChange(!p.on)}>
      <i />
      {p.label}
    </button>
  )
}

const EVIDENCE: Record<Evidence, string> = {
  exact: 'Closed form in the stated metric; limited only by f64 rounding.',
  '1PN': 'First post-Newtonian (weak-field) approximation; good to ~1e-16 near Earth.',
  leading: 'Lowest order in a systematic expansion (here the quadrupole formula); higher orders shift the details.',
  numerical: 'Integrated numerically; the engine reports an error check alongside.',
}

export function Tag({ kind }: { kind: Evidence | undefined }) {
  if (!kind) return null
  return (
    <span className={`tag tag-${kind === '1PN' ? 'pn' : kind}`} title={EVIDENCE[kind]}>
      {kind}
    </span>
  )
}

export function Readout(p: { label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: 'slow' | 'fast' | 'gold' | 'light' }) {
  return (
    <div className={`readout ${p.tone ? `tone-${p.tone}` : ''}`}>
      <dt>{p.label}</dt>
      <dd>{p.value}</dd>
      {p.sub && <dd className="readout-sub">{p.sub}</dd>}
    </div>
  )
}

export function Readouts({ children }: { children: ReactNode }) {
  return <dl className="readouts">{children}</dl>
}

export function Tex({ children, block }: { children: string; block?: boolean }) {
  const html = useMemo(() => katex.renderToString(children, { displayMode: !!block, throwOnError: false, output: 'html' }), [children, block])
  return block ? <div className="tex" dangerouslySetInnerHTML={{ __html: html }} /> : <span dangerouslySetInnerHTML={{ __html: html }} />
}

export function Problem({ error }: { error: EngineErrorShape | null }) {
  if (!error) return null
  return (
    <p className="problem" role="status">
      <b>{error.kind}</b> {error.message}
    </p>
  )
}

export function Section(p: { title: string; children: ReactNode; aside?: ReactNode; id?: string }) {
  return (
    <section className="section" id={p.id}>
      <header>
        <h3>{p.title}</h3>
        {p.aside}
      </header>
      {p.children}
    </section>
  )
}

/** The fixed header of every lab. */
export function LabHead(p: { kicker: string; title: string; lede: ReactNode; children?: ReactNode }) {
  return (
    <header className="lab-head">
      <p className="kicker">{p.kicker}</p>
      <h2>{p.title}</h2>
      <p className="lede">{p.lede}</p>
      {p.children}
    </header>
  )
}

export function Notes({ children }: { children: ReactNode }) {
  return (
    <details className="notes">
      <summary>Method and formulas</summary>
      <div className="notes-body">{children}</div>
    </details>
  )
}

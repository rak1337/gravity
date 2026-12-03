// The pieces every world is built from: a mode switch in the header, a stage that fills the left,
// and an instrument rail on the right holding the controls, the readout and a plot. The manual
// opens over the rail only when asked.

import { createContext, type ReactNode, type RefObject, useContext, useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import type { EngineErrorShape, Evidence as Kind } from '@gravity/engine'

/** Where a world's controls go: the top of the rail. */
export const ToolSlot = createContext<HTMLElement | null>(null)
/** Where a world's mode switch goes: the header, beside its name. */
export const ModeSlot = createContext<HTMLElement | null>(null)
/** Where the readout and the plot go: the rail, under the controls. */
export const ReadoutSlot = createContext<HTMLElement | null>(null)
export const InsetSlot = createContext<HTMLElement | null>(null)
/** Where a world's explanation goes: the guide panel, when it is open. */
export const GuideSlot = createContext<HTMLElement | null>(null)

export type Ink = 'cool' | 'mid' | 'warm' | 'hot' | 'none'

export function Tools({ children }: { children: ReactNode }) {
  const slot = useContext(ToolSlot)
  if (!slot) return null
  return createPortal(
    <div className="gx-tools" role="toolbar" aria-label="Controls">
      {children}
    </div>,
    slot,
  )
}

/** The world's top-level modes, as a switch in the header. */
export function Modes<T extends string>(p: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; label: string }) {
  const slot = useContext(ModeSlot)
  if (!slot) return null
  return createPortal(<Segmented {...p} />, slot)
}

/** A world's explanation. Rendered only while the guide is open. */
export function Guide({ title, children }: { title: ReactNode; children: ReactNode }) {
  const slot = useContext(GuideSlot)
  if (!slot) return null
  return createPortal(
    <>
      <h2 className="gx-guide-title">{title}</h2>
      <div className="gx-guide-body">{children}</div>
    </>,
    slot,
  )
}

/** The highlighted "what you are looking at right now" block at the top of the guide. */
export function Now({ title, kind, children }: { title: ReactNode; kind?: Kind; children?: ReactNode }) {
  return (
    <section className="gx-now" aria-live="polite">
      <div className="gx-now-title">
        <span>{title}</span>
        {kind && <Evidence kind={kind} />}
      </div>
      {children && <p>{children}</p>}
    </section>
  )
}

export function Stage({
  stageRef,
  children,
  readout,
  inset,
}: {
  stageRef?: RefObject<HTMLDivElement | null>
  children: ReactNode
  readout?: ReactNode
  inset?: ReactNode
}) {
  const rs = useContext(ReadoutSlot)
  const is = useContext(InsetSlot)
  return (
    <div className="gx-stage" ref={stageRef}>
      {children}
      {inset && is && createPortal(<div className="gx-inset">{inset}</div>, is)}
      {readout && rs && createPortal(<div className="gx-readout">{readout}</div>, rs)}
    </div>
  )
}

export function Chip({ on, onClick, dot, children, label }: { on?: boolean; onClick: () => void; dot?: Ink; children: ReactNode; label?: string }) {
  return (
    <button type="button" className="gx-chip" aria-pressed={on} onClick={onClick} aria-label={label}>
      {dot && <span className={`gx-dot gx-ink-${dot}`} aria-hidden />}
      {children}
    </button>
  )
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="gx-seg" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button type="button" key={v} role="radio" aria-checked={value === v} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  )
}

export function Slider({
  name,
  value,
  min,
  max,
  onChange,
  format,
  log,
  wide,
  title,
}: {
  name: ReactNode
  value: number
  min: number
  max: number
  onChange: (v: number) => void
  format: (v: number) => string
  log?: boolean
  wide?: boolean
  title?: string
}) {
  const id = useId()
  // Keep the readout as wide as the widest value in the range, so nothing after it shifts.
  const widest = useRef({ key: '', n: 1 })
  const key = `${min} ${max}`
  if (widest.current.key !== key) {
    let n = 1
    for (let k = 0; k <= 48; k++) {
      const u = k / 48
      n = Math.max(n, format(log ? min * (max / min) ** u : min + (max - min) * u).length)
    }
    widest.current = { key, n }
  }
  const chars = (widest.current.n = Math.max(widest.current.n, format(value).length))
  const to = (v: number) => (log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min))
  const from = (u: number) => (log ? min * (max / min) ** u : min + (max - min) * u)
  return (
    <div className={`gx-param${wide ? ' wide' : ''}`} title={title}>
      <label htmlFor={id}>{name}</label>
      <input id={id} type="range" min={0} max={1} step={0.001} value={to(value)} onChange={(e) => onChange(from(Number(e.target.value)))} />
      <output htmlFor={id} style={{ width: `${chars}ch` }}>
        {format(value)}
      </output>
    </div>
  )
}

export function Play({ playing, onClick, label }: { playing: boolean; onClick: () => void; label: string }) {
  return (
    <button type="button" className="gx-play" aria-pressed={playing} onClick={onClick} aria-label={label} title={label}>
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
        {playing ? <path d="M4 2.5h3v11H4zM9 2.5h3v11H9z" fill="currentColor" /> : <path d="M4 2.5v11l9-5.5z" fill="currentColor" />}
      </svg>
    </button>
  )
}

export const Sep = () => <span className="gx-sep" aria-hidden />

export function Evidence({ kind, title }: { kind: Kind; title?: string }) {
  return (
    <span className={`gx-ev gx-ev-${kind}`} title={title ?? EVIDENCE[kind]}>
      {kind}
    </span>
  )
}

const EVIDENCE: Record<Kind, string> = {
  exact: 'A closed-form result of the model',
  '1PN': 'First post-Newtonian order',
  leading: 'Leading order of an expansion',
  numerical: 'Integrated or solved numerically by the engine',
}

/** One line of the readout: an italic symbol, then the mathematics or value. */
export function Line({ k, ink = 'none', children }: { k: ReactNode; ink?: Ink; children: ReactNode }) {
  return (
    // a key too long for the narrow column (an output path, say) takes its own row above the value
    <div className="gx-line" data-long={typeof k === 'string' && k.length > 8 ? '' : undefined}>
      <span className={`gx-key gx-ink-${ink}`}>{k}</span>
      {children}
    </div>
  )
}

export function Problem({ error }: { error: EngineErrorShape | null | undefined }) {
  if (!error) return null
  return (
    <div className="gx-problem" role="alert">
      {error.message}
    </div>
  )
}

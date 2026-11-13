// The stage layout: one live picture fills the window, a short guided path of steps runs along
// the bottom, the step's one sentence and one number sit beside the picture, and everything
// secondary waits in a details sheet.

import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { goHome } from './nav.ts'

export interface Step {
  id: string
  title: string
}

/** The current step, kept in the URL (`#/lab?step=id`) so a step can be linked and survives reload. */
export function useStep(steps: readonly Step[]): [number, (i: number) => void] {
  const read = useCallback(() => {
    const q = new URLSearchParams(location.hash.split('?')[1] ?? '')
    const i = steps.findIndex((s) => s.id === q.get('step'))
    return Math.max(0, i)
  }, [steps])
  const [i, setI] = useState(read)
  useEffect(() => {
    const on = () => setI(read())
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [read])
  const go = useCallback(
    (n: number) => {
      const k = Math.max(0, Math.min(steps.length - 1, n))
      const base = location.hash.split('?')[0]
      history.replaceState(null, '', k ? `${base}?step=${steps[k]!.id}` : base)
      setI(k)
    },
    [steps],
  )
  return [i, go]
}

export function StageLab(p: {
  name: string
  steps: readonly Step[]
  step: number
  onStep: (i: number) => void
  /** The full-bleed live picture. */
  stage: ReactNode
  /** One or two sentences for this step. */
  copy: ReactNode
  /** The one number that matters here. */
  figure?: ReactNode
  /** The one thing to do here, beyond dragging the picture. */
  control?: ReactNode
  details: ReactNode
}) {
  const [open, setOpen] = useState(false)
  // Mount the details only once first opened, then keep them (closing should not lose their state).
  const [seen, setSeen] = useState(false)
  if (open && !seen) setSeen(true)
  const sheet = useRef<HTMLDivElement>(null)
  const { step, steps, onStep } = p
  const cur = steps[step]!

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (e.key === 'Escape') setOpen(false)
      if (open || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === 'ArrowRight') onStep(step + 1)
      if (e.key === 'ArrowLeft') onStep(step - 1)
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [open, step, onStep])

  useEffect(() => {
    if (open) sheet.current?.focus()
  }, [open])

  return (
    <div className="sl">
      <div className="sl-stage">{p.stage}</div>
      <header className="sl-top">
        <button
          type="button"
          className="sl-back"
          onClick={(e) => goHome(e.clientX || 24, e.clientY || 24)}
          aria-label="Back to the map"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
            <path d="M10 3 5 8l5 5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Map
        </button>
        <span className="sl-name">{p.name}</span>
        <button type="button" className="sl-more" aria-expanded={open} onClick={() => setOpen(true)}>
          Details
        </button>
      </header>

      <section className="sl-copy" aria-live="polite" key={cur.id}>
        <p className="sl-kicker">
          {step + 1} / {steps.length}
        </p>
        <h1 className="sl-title">{cur.title}</h1>
        <div className="sl-text">{p.copy}</div>
        {p.figure && <div className="sl-figure">{p.figure}</div>}
        {p.control && <div className="sl-control">{p.control}</div>}
      </section>

      <nav className="sl-steps" aria-label="Steps">
        <button type="button" className="sl-arrow" onClick={() => onStep(step - 1)} disabled={step === 0} aria-label="Previous step">
          ‹
        </button>
        <ol>
          {steps.map((s, i) => (
            <li key={s.id}>
              <button type="button" aria-current={i === step ? 'step' : undefined} onClick={() => onStep(i)}>
                <i>{i + 1}</i>
                <span>{s.title}</span>
              </button>
            </li>
          ))}
        </ol>
        <button
          type="button"
          className="sl-arrow"
          onClick={() => onStep(step + 1)}
          disabled={step === steps.length - 1}
          aria-label="Next step"
        >
          ›
        </button>
      </nav>

      <div className="sl-scrim" data-open={open} onClick={() => setOpen(false)} aria-hidden />
      <div className="sl-sheet" data-open={open} role="dialog" aria-modal="true" aria-label={`${p.name}: details`} tabIndex={-1} ref={sheet} inert={!open}>
        <div className="sl-sheet-head">
          <h2>Details</h2>
          <button type="button" className="sl-close" onClick={() => setOpen(false)} aria-label="Close details">
            ×
          </button>
        </div>
        <div className="sl-sheet-body">{seen ? p.details : null}</div>
      </div>
    </div>
  )
}

/** The one number: big, with what it is and how it was obtained. */
export function Figure(p: { value: ReactNode; label: ReactNode; sub?: ReactNode; tag?: ReactNode; tone?: 'slow' | 'fast' | 'gold' | 'light' }) {
  return (
    <div className={`fig${p.tone ? ` fig-${p.tone}` : ''}`}>
      <div className="fig-value">{p.value}</div>
      <div className="fig-label">
        {p.label} {p.tag}
      </div>
      {p.sub && <div className="fig-sub">{p.sub}</div>}
    </div>
  )
}

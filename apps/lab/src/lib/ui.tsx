import { type ReactNode, useId, useMemo } from 'react'
import katex from 'katex'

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

export function Tex({ children, block }: { children: string; block?: boolean }) {
  const html = useMemo(() => katex.renderToString(children, { displayMode: !!block, throwOnError: false, output: 'html' }), [children, block])
  return block ? <div className="tex" dangerouslySetInnerHTML={{ __html: html }} /> : <span dangerouslySetInnerHTML={{ __html: html }} />
}

// A canvas plot built for physics: log, linear and symmetric-log axes, many series,
// vertical markers, a crosshair readout and CSV export of exactly what is drawn.
import { useEffect, useRef, useState } from 'react'
import { fit, useSize } from './hooks.ts'
import { sci, sup } from './format.ts'
import { downloadText, toCsv } from './export.ts'

export type Scale = 'lin' | 'log' | 'symlog'

export interface Series {
  label: string
  x: ArrayLike<number>
  y: ArrayLike<number>
  color: string
  dash?: number[]
  width?: number
  fill?: boolean
}

export interface Marker {
  x?: number
  y?: number
  label: string
  color?: string
}

export interface PlotProps {
  series: Series[]
  xScale?: Scale
  yScale?: Scale
  xLabel: string
  yLabel: string
  markers?: Marker[]
  points?: { x: number; y: number; color: string; label?: string; r?: number }[]
  height?: number
  xDomain?: [number, number]
  yDomain?: [number, number]
  /** Threshold below which symlog is linear. */
  linthresh?: number
  name?: string
  formatX?: (x: number) => string
  formatY?: (y: number) => string
}

const symlog = (v: number, t: number) => Math.sign(v) * Math.log10(1 + Math.abs(v) / t)
const unsymlog = (u: number, t: number) => Math.sign(u) * t * (10 ** Math.abs(u) - 1)

function axis(scale: Scale, t: number) {
  return {
    f: (v: number) => (scale === 'log' ? Math.log10(v) : scale === 'symlog' ? symlog(v, t) : v),
    inv: (u: number) => (scale === 'log' ? 10 ** u : scale === 'symlog' ? unsymlog(u, t) : u),
  }
}

function niceStep(span: number, n: number) {
  const raw = span / n
  const p = 10 ** Math.floor(Math.log10(raw))
  const m = raw / p
  return (m < 1.5 ? 1 : m < 3 ? 2 : m < 7 ? 5 : 10) * p
}

function ticks(scale: Scale, lo: number, hi: number, t: number, px: number): { v: number; label: string; minor?: boolean }[] {
  const out: { v: number; label: string; minor?: boolean }[] = []
  if (scale === 'log') {
    const a = Math.floor(Math.log10(lo))
    const b = Math.ceil(Math.log10(hi))
    const decades = b - a
    const every = Math.max(1, Math.ceil(decades / Math.max(2, px / 70)))
    for (let e = a; e <= b; e++) {
      const v = 10 ** e
      if (v >= lo * 0.999 && v <= hi * 1.001 && (e - a) % every === 0) out.push({ v, label: e === 0 ? '1' : e === 1 ? '10' : `10${sup(e)}` })
      if (decades <= 4)
        for (let k = 2; k < 10; k++) {
          const w = k * 10 ** e
          if (w > lo && w < hi) out.push({ v: w, label: '', minor: true })
        }
    }
    // A span inside one decade has no labelled power of ten: label the minor ticks instead.
    if (out.filter((k) => k.label).length < 2)
      for (const k of out) if (k.minor) k.label = sci(k.v, 2)
    return out
  }
  if (scale === 'symlog') {
    const A = axis(scale, t)
    const ulo = A.f(lo)
    const uhi = A.f(hi)
    const maxE = Math.ceil(Math.log10(Math.max(Math.abs(lo), Math.abs(hi), t)))
    const minE = Math.floor(Math.log10(t))
    const span = uhi - ulo
    const every = Math.max(1, Math.ceil((maxE - minE + 1) / Math.max(1, (px / 60) * ((uhi - Math.max(ulo, 0)) / span || 0.5))))
    out.push({ v: 0, label: '0' })
    for (let e = minE; e <= maxE; e++) {
      if ((e - minE) % every) continue
      for (const s of [1, -1]) {
        const v = s * 10 ** e
        if (v >= lo && v <= hi) out.push({ v, label: `${s < 0 ? '−' : ''}10${sup(e)}` })
      }
    }
    return out
  }
  const step = niceStep(hi - lo, Math.max(2, px / 80))
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) {
    const r = Math.abs(v) < step * 1e-9 ? 0 : v
    out.push({ v: r, label: sci(r, 3) })
  }
  return out
}

function extent(series: Series[], key: 'x' | 'y', scale: Scale): [number, number] {
  let lo = Infinity
  let hi = -Infinity
  for (const s of series) {
    const a = s[key]
    for (let i = 0; i < a.length; i++) {
      const v = a[i]!
      if (!Number.isFinite(v) || (scale === 'log' && v <= 0)) continue
      if (v < lo) lo = v
      if (v > hi) hi = v
    }
  }
  if (!Number.isFinite(lo)) return scale === 'log' ? [1, 10] : [0, 1]
  if (lo === hi) {
    if (scale === 'log') return [lo / 2, hi * 2]
    const d = Math.abs(lo) || 1
    return [lo - d * 0.1, hi + d * 0.1]
  }
  if (scale === 'lin') {
    const pad = (hi - lo) * 0.04
    return [lo - pad, hi + pad]
  }
  if (scale === 'log') return [lo / 1.15, hi * 1.15]
  return [lo, hi]
}

export function Plot(p: PlotProps) {
  const [box, size] = useSize<HTMLDivElement>()
  const cv = useRef<HTMLCanvasElement>(null)
  const [hover, setHover] = useState<number | null>(null)
  const H = p.height ?? 300
  const xs = p.xScale ?? 'lin'
  const ys = p.yScale ?? 'lin'
  const t = p.linthresh ?? 1e-12
  const [x0, x1] = p.xDomain ?? extent(p.series, 'x', xs)
  const [y0, y1] = p.yDomain ?? extent(p.series, 'y', ys)
  const X = axis(xs, t)
  const Y = axis(ys, t)
  const ih = H - 12 - 40
  const yTicks = ticks(ys, y0, y1, t, ih)
  const yText = (k: { v: number; label: string }) => (p.formatY && ys === 'lin' ? p.formatY(k.v) : k.label)
  const widest = yTicks.reduce((w, k) => Math.max(w, k.label ? yText(k).length : 0), 0)
  const m = { l: Math.max(62, Math.ceil(widest * 6.8) + 30), r: 14, t: 12, b: 40 }
  const W = size.w
  const iw = Math.max(10, W - m.l - m.r)
  const ux0 = X.f(x0)
  const ux1 = X.f(x1)
  const uy0 = Y.f(y0)
  const uy1 = Y.f(y1)
  const px = (v: number) => m.l + ((X.f(v) - ux0) / (ux1 - ux0)) * iw
  const py = (v: number) => m.t + ih - ((Y.f(v) - uy0) / (uy1 - uy0)) * ih

  useEffect(() => {
    const c = cv.current
    if (!c || W === 0) return
    const g = fit(c, W, H)
    g.clearRect(0, 0, W, H)
    const css = getComputedStyle(c)
    const line = css.getPropertyValue('--line').trim() || 'rgba(255,255,255,.08)'
    const muted = css.getPropertyValue('--muted').trim() || '#8a8f98'
    g.font = '11px "JetBrains Mono Variable", ui-monospace, monospace'
    g.fillStyle = muted
    g.strokeStyle = line
    g.lineWidth = 1
    // grid + ticks
    g.textAlign = 'center'
    g.textBaseline = 'top'
    for (const k of ticks(xs, x0, x1, t, iw)) {
      const x = Math.round(px(k.v)) + 0.5
      g.globalAlpha = k.minor ? 0.45 : 1
      g.beginPath()
      g.moveTo(x, m.t)
      g.lineTo(x, m.t + ih)
      g.stroke()
      g.globalAlpha = 1
      if (k.label) g.fillText(p.formatX && xs === 'lin' ? p.formatX(k.v) : k.label, x, m.t + ih + 6)
    }
    g.textAlign = 'right'
    g.textBaseline = 'middle'
    for (const k of yTicks) {
      const y = Math.round(py(k.v)) + 0.5
      g.globalAlpha = k.minor ? 0.45 : 1
      g.beginPath()
      g.moveTo(m.l, y)
      g.lineTo(m.l + iw, y)
      g.stroke()
      g.globalAlpha = 1
      if (k.label) g.fillText(yText(k), m.l - 8, y)
    }
    // markers
    for (const mk of p.markers ?? []) {
      g.strokeStyle = mk.color ?? muted
      g.fillStyle = mk.color ?? muted
      g.setLineDash([3, 4])
      g.beginPath()
      if (mk.x !== undefined && mk.x >= Math.min(x0, x1) && mk.x <= Math.max(x0, x1)) {
        const x = px(mk.x)
        g.moveTo(x, m.t)
        g.lineTo(x, m.t + ih)
        g.stroke()
        g.setLineDash([])
        g.textAlign = 'left'
        g.textBaseline = 'top'
        g.fillText(mk.label, x + 4, m.t + 2)
      } else if (mk.y !== undefined && mk.y >= Math.min(y0, y1) && mk.y <= Math.max(y0, y1)) {
        const y = py(mk.y)
        g.moveTo(m.l, y)
        g.lineTo(m.l + iw, y)
        g.stroke()
        g.setLineDash([])
        g.textAlign = 'right'
        g.textBaseline = 'bottom'
        g.fillText(mk.label, m.l + iw - 4, y - 3)
      }
      g.setLineDash([])
    }
    // series
    g.save()
    g.beginPath()
    g.rect(m.l, m.t, iw, ih)
    g.clip()
    for (const s of p.series) {
      g.strokeStyle = s.color
      g.lineWidth = s.width ?? 1.75
      g.setLineDash(s.dash ?? [])
      g.lineJoin = 'round'
      g.beginPath()
      let pen = false
      for (let i = 0; i < s.x.length; i++) {
        const a = s.x[i]!
        const b = s.y[i]!
        const ok = Number.isFinite(a) && Number.isFinite(b) && !(xs === 'log' && a <= 0) && !(ys === 'log' && b <= 0)
        if (!ok) {
          pen = false
          continue
        }
        const x = px(a)
        const y = py(b)
        if (pen) g.lineTo(x, y)
        else g.moveTo(x, y)
        pen = true
      }
      g.stroke()
      if (s.fill) {
        g.lineTo(px(s.x[s.x.length - 1]!), m.t + ih)
        g.lineTo(px(s.x[0]!), m.t + ih)
        g.closePath()
        g.globalAlpha = 0.12
        g.fillStyle = s.color
        g.fill()
        g.globalAlpha = 1
      }
    }
    g.setLineDash([])
    for (const q of p.points ?? []) {
      if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) continue
      g.fillStyle = q.color
      g.beginPath()
      g.arc(px(q.x), py(q.y), q.r ?? 4, 0, Math.PI * 2)
      g.fill()
      if (q.label) {
        g.fillStyle = q.color
        g.textAlign = 'left'
        g.textBaseline = 'bottom'
        g.fillText(q.label, px(q.x) + 7, py(q.y) - 4)
      }
    }
    g.restore()
    // hover crosshair
    if (hover !== null) {
      g.strokeStyle = muted
      g.globalAlpha = 0.6
      g.beginPath()
      g.moveTo(hover + 0.5, m.t)
      g.lineTo(hover + 0.5, m.t + ih)
      g.stroke()
      g.globalAlpha = 1
    }
    // axis labels
    g.fillStyle = muted
    g.textAlign = 'center'
    g.textBaseline = 'bottom'
    g.font = '12px "Instrument Sans Variable", system-ui, sans-serif'
    g.fillText(p.xLabel, m.l + iw / 2, H - 2)
    g.save()
    g.translate(12, m.t + ih / 2)
    g.rotate(-Math.PI / 2)
    g.textBaseline = 'middle'
    g.fillText(p.yLabel, 0, 0)
    g.restore()
  })

  // readout of each series at the hovered x
  let readout: { label: string; color: string; y: number }[] = []
  let hx = NaN
  if (hover !== null && W > 0) {
    hx = X.inv(ux0 + ((hover - m.l) / iw) * (ux1 - ux0))
    readout = p.series.map((s) => {
      let best = -1
      let bd = Infinity
      for (let i = 0; i < s.x.length; i++) {
        const d = Math.abs(X.f(s.x[i]!) - X.f(hx))
        if (d < bd) {
          bd = d
          best = i
        }
      }
      return { label: s.label, color: s.color, y: best >= 0 ? s.y[best]! : NaN }
    })
  }

  const exportCsv = () => {
    const cols: Record<string, ArrayLike<number>> = {}
    p.series.forEach((s, i) => {
      cols[i === 0 ? p.xLabel : `${p.xLabel} (${s.label})`] = s.x
      cols[s.label] = s.y
    })
    // When every series shares x, keep a single x column.
    const same = p.series.every((s) => s.x === p.series[0]?.x)
    const flat: Record<string, ArrayLike<number>> = same ? { [p.xLabel]: p.series[0]?.x ?? [] } : {}
    p.series.forEach((s) => {
      if (!same) flat[`${s.label}: ${p.xLabel}`] = s.x
      flat[s.label] = s.y
    })
    downloadText(`${p.name ?? 'plot'}.csv`, toCsv(same ? flat : cols), 'text/csv')
  }

  return (
    <figure className="plot">
      <div
        ref={box}
        className="plot-box"
        style={{ height: H }}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          const x = e.clientX - r.left
          setHover(x >= m.l && x <= m.l + iw ? x : null)
        }}
        onPointerLeave={() => setHover(null)}
      >
        <canvas ref={cv} style={{ width: '100%', height: H }} role="img" aria-label={`${p.yLabel} against ${p.xLabel}`} />
        {hover !== null && (
          <div className="plot-tip" style={{ left: Math.min(hover + 12, W - 190) }}>
            <div className="plot-tip-x">
              {p.xLabel}: {p.formatX ? p.formatX(hx) : sci(hx, 4)}
            </div>
            {readout.map((r) => (
              <div key={r.label}>
                <i style={{ background: r.color }} />
                {r.label}: <b>{p.formatY ? p.formatY(r.y) : sci(r.y, 5)}</b>
              </div>
            ))}
          </div>
        )}
      </div>
      <figcaption>
        <span className="legend">
          {p.series.map((s) => (
            <span key={s.label}>
              <i style={{ background: s.color, opacity: s.dash ? 0.7 : 1 }} />
              {s.label}
            </span>
          ))}
        </span>
        <button className="link" onClick={exportCsv} type="button">
          CSV
        </button>
      </figcaption>
    </figure>
  )
}

// A quiet chart: faint grid lines, upright tick numbers, italic axis names, a few series and marked points. It draws
// what it is given and computes nothing about physics. It fills its parent unless given a height.

import { useEffect, useRef } from 'react'
import { css } from '../glyphs.ts'
import { fit, useSize } from '../lib/hooks.ts'
import { INKS } from './inks.ts'

type Rgb = readonly [number, number, number]

export interface Series {
  x: readonly number[]
  y: readonly number[]
  ink: Rgb
  width?: number
  dash?: number[]
}

export interface ChartProps {
  series: readonly Series[]
  xLog?: boolean
  xLabel: string
  yLabel: string
  /** Dots on the curves, with an optional label. */
  points?: readonly { x: number; y: number; ink: Rgb; label?: string }[]
  /** Vertical rules at an x, with an optional label. */
  rules?: readonly { x: number; label?: string }[]
  format?: { x?: (v: number) => string; y?: (v: number) => string }
  height?: number
  label: string
}

const BOOK = '"Literata Variable", Georgia, serif'

function niceTicks(a: number, b: number, n: number) {
  const span = b - a || 1
  const step0 = span / n
  const mag = 10 ** Math.floor(Math.log10(step0))
  const step = [1, 2, 5, 10].map((k) => k * mag).find((s) => span / s <= n) ?? 10 * mag
  const out: number[] = []
  for (let v = Math.ceil(a / step) * step; v <= b + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v)
  return out
}

const short = (v: number) => {
  const a = Math.abs(v)
  if (a === 0) return '0'
  if (a >= 1e5 || a < 1e-3) {
    const e = Math.floor(Math.log10(a))
    const m = v / 10 ** e
    return `${Math.abs(m - 1) < 1e-9 ? '' : `${+m.toFixed(1)}×`}1e${e}`
  }
  return String(+v.toPrecision(3))
}

export function Chart({ series, xLog, xLabel, yLabel, points = [], rules = [], format = {}, height, label }: ChartProps) {
  const [box, size] = useSize<HTMLDivElement>()
  const cv = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const c = cv.current
    const W = size.w
    const H = height ?? size.h
    if (!c || !W || !H) return
    const g = fit(c, W, H)
    g.clearRect(0, 0, W, H)
    const xs = series.flatMap((s) => s.x).filter((v) => Number.isFinite(v) && (!xLog || v > 0))
    const ys = series.flatMap((s) => s.y).filter(Number.isFinite)
    if (!xs.length || !ys.length) return
    const fx = (v: number) => (xLog ? Math.log10(v) : v)
    let x0 = Math.min(...xs.map(fx))
    let x1 = Math.max(...xs.map(fx))
    let y0 = Math.min(...ys, ...points.map((p) => p.y))
    let y1 = Math.max(...ys, ...points.map((p) => p.y))
    if (x1 === x0) x1 = x0 + 1
    const pad = (y1 - y0 || Math.abs(y1) || 1) * 0.08
    y0 -= pad
    y1 += pad
    if (x0 === x1) [x0, x1] = [x0 - 1, x0 + 1]
    const m = { l: 52, r: 12, t: 14, b: 30 }
    const iw = W - m.l - m.r
    const ih = H - m.t - m.b
    const px = (v: number) => m.l + ((fx(v) - x0) / (x1 - x0)) * iw
    const py = (v: number) => m.t + ih - ((v - y0) / (y1 - y0)) * ih

    g.font = `11px ${BOOK}`
    g.lineWidth = 1
    // y grid
    g.textAlign = 'right'
    g.textBaseline = 'middle'
    for (const v of niceTicks(y0, y1, Math.max(2, Math.floor(ih / 44)))) {
      const y = Math.round(py(v)) + 0.5
      g.strokeStyle = css(INKS.mid, v === 0 ? 0.32 : 0.08)
      g.beginPath()
      g.moveTo(m.l, y)
      g.lineTo(W - m.r, y)
      g.stroke()
      g.fillStyle = css(INKS.mid, 0.55)
      g.fillText(format.y ? format.y(v) : short(v), m.l - 8, y)
    }
    // x ticks
    g.textAlign = 'center'
    g.textBaseline = 'top'
    const xt = xLog
      ? Array.from({ length: Math.floor(x1) - Math.ceil(x0) + 1 }, (_, i) => 10 ** (Math.ceil(x0) + i))
      : niceTicks(x0, x1, Math.max(2, Math.floor(iw / 90)))
    for (const v of xt) {
      const x = Math.round(px(v)) + 0.5
      g.strokeStyle = css(INKS.mid, 0.22)
      g.beginPath()
      g.moveTo(x, m.t + ih)
      g.lineTo(x, m.t + ih + 5)
      g.stroke()
      g.strokeStyle = css(INKS.mid, 0.05)
      g.beginPath()
      g.moveTo(x, m.t)
      g.lineTo(x, m.t + ih)
      g.stroke()
      g.fillStyle = css(INKS.mid, 0.55)
      g.fillText(format.x ? format.x(v) : short(v), x, m.t + ih + 8)
    }
    // axis labels
    g.font = `italic 14px ${BOOK}`
    g.fillStyle = css(INKS.mid, 0.6)
    g.textAlign = 'right'
    g.textBaseline = 'bottom'
    g.fillText(xLabel, W - m.r, H - 1)
    g.textAlign = 'left'
    g.textBaseline = 'top'
    g.fillText(yLabel, m.l + 6, m.t)
    // rules
    g.font = `italic 13px ${BOOK}`
    for (const r of rules) {
      const x = Math.round(px(r.x)) + 0.5
      g.strokeStyle = css(INKS.mid, 0.45)
      g.setLineDash([3, 4])
      g.beginPath()
      g.moveTo(x, m.t)
      g.lineTo(x, m.t + ih)
      g.stroke()
      g.setLineDash([])
      if (r.label) {
        g.fillStyle = css(INKS.mid, 0.75)
        g.textAlign = x > W * 0.7 ? 'right' : 'left'
        g.fillText(r.label, x + (x > W * 0.7 ? -6 : 6), m.t + 16)
      }
    }
    // series
    g.save()
    g.beginPath()
    g.rect(m.l, m.t - 2, iw, ih + 4)
    g.clip()
    for (const s of series) {
      g.strokeStyle = css(s.ink, 0.95)
      g.lineWidth = s.width ?? 1.5
      g.setLineDash(s.dash ?? [])
      g.beginPath()
      let on = false
      s.x.forEach((xv, i) => {
        const yv = s.y[i]!
        if (!Number.isFinite(yv) || (xLog && xv <= 0)) {
          on = false
          return
        }
        if (on) g.lineTo(px(xv), py(yv))
        else g.moveTo(px(xv), py(yv))
        on = true
      })
      g.stroke()
    }
    g.setLineDash([])
    g.restore()
    // points
    for (const p of points) {
      const x = px(p.x)
      const y = py(p.y)
      g.strokeStyle = css(p.ink, 0.5)
      g.beginPath()
      g.moveTo(x, m.t)
      g.lineTo(x, m.t + ih)
      g.stroke()
      g.fillStyle = css(INKS.base, 1)
      g.fillRect(x - 4.5, y - 4.5, 9, 9)
      g.fillStyle = css(p.ink, 1)
      g.fillRect(x - 3, y - 3, 6, 6)
      if (p.label) {
        g.textAlign = x > W * 0.7 ? 'right' : 'left'
        g.textBaseline = 'bottom'
        g.fillText(p.label, x + (x > W * 0.7 ? -8 : 8), y - 6)
      }
    }
  }, [series, xLog, xLabel, yLabel, points, rules, format, height, size])

  return (
    <div className="gx-chart" ref={box} style={height ? { height } : undefined} role="img" aria-label={label}>
      <canvas ref={cv} />
    </div>
  )
}

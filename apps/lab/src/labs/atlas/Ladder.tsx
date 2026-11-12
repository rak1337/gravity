import { useEffect, useMemo, useRef, useState } from 'react'
import type { EngineErrorShape, Scenario } from '@gravity/engine'
import { fit, reducedMotion, useFrame, useLatest, useSize } from '../../lib/hooks.ts'
import { duration, sci, sup } from '../../lib/format.ts'
import { INK } from '../../lib/color.ts'
import { Problem, Tag } from '../../lib/ui.tsx'

// Every scenario the engine knows, as a light on one ladder whose rungs are decades of |ln dτ/dt|,
// beside two clocks: the scenario's reference and the scenario's own clock, run side by side in
// time-lapse at the engine's rate. Small effects show up as the gap that opens between them.

const LO = -18
const HI = 1.5
const pos = (s: Scenario) => {
  const m = Math.abs(s.ln_rate)
  return m === 0 ? 0 : Math.min(1, Math.max(0, (Math.log10(m) - LO) / (HI - LO)))
}

const LAPSES: [string, number][] = [
  ['Real time', 1],
  ['1 min / s', 60],
  ['1 hour / s', 3600],
  ['1 day / s', 86400],
  ['1 year / s', 365.25 * 86400],
]

interface Dot {
  id: string
  x: number
  y: number
}

interface Props {
  data: Scenario[] | null
  error: EngineErrorShape | null
  groups: string[]
  sel: string
  setSel: (id: string) => void
  verdict: (s: Scenario) => string
}

export function Ladder({ data, error, groups, sel, setSel, verdict }: Props) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const read = useRef<HTMLDivElement>(null)
  const still = reducedMotion()
  const [lapse, setLapse] = useState(3600)
  const [running, setRunning] = useState(true)
  const [hover, setHover] = useState<string | null>(null)
  const sim = useRef({ t: 0 })
  const dots = useRef<Dot[]>([])
  const cur = data?.find((s) => s.id === sel) ?? null
  const live = useLatest({ data, cur, size, lapse, running: running && !still, hover, groups })

  // a new clock starts in sync with its reference
  useEffect(() => {
    sim.current.t = still ? lapse * 12 : 0
  }, [sel, lapse, still])

  const tour = useMemo(() => [...(data ?? [])].sort((a, b) => Math.abs(a.ln_rate) - Math.abs(b.ln_rate)), [data])
  const step = (d: 1 | -1) => {
    if (!tour.length) return
    const i = tour.findIndex((s) => s.id === sel)
    setSel(tour[(i + d + tour.length) % tour.length]!.id)
  }

  useFrame((time, dt) => {
    const cv = canvas.current
    const { data, cur, size, lapse, running, hover, groups } = live.current
    if (!cv || !size.w) return
    const W = size.w
    const H = size.h
    const g = fit(cv, W, H)
    g.fillStyle = '#020306'
    g.fillRect(0, 0, W, H)
    if (running) sim.current.t += dt * lapse
    const t = sim.current.t
    const mobile = W < 700

    // --- the ladder -------------------------------------------------------------------------
    // desktop: vertical, decades climbing upward; phone: horizontal across the top
    const L = mobile
      ? { a0: 26, a1: W - 18, b0: 76, b1: 76 + Math.min(150, H * 0.26) }
      : { a0: H - 30, a1: 64, b0: 62, b1: Math.min(W * 0.4, 400) }
    const along = (u: number) => L.a0 + u * (L.a1 - L.a0)
    const lanes = Math.max(1, groups.length)
    const across = (k: number) => L.b0 + 14 + ((k + 0.5) / lanes) * (L.b1 - L.b0 - 28)
    const P = (u: number, b: number) => (mobile ? [along(u), b] : [b, along(u)]) as [number, number]
    const line = (u0: number, b0: number, u1: number, b1: number) => {
      g.beginPath()
      g.moveTo(...P(u0, b0))
      g.lineTo(...P(u1, b1))
      g.stroke()
    }

    // rails and a rung per decade
    g.strokeStyle = 'rgba(235,231,222,0.18)'
    g.lineWidth = 1.5
    line(0, L.b0, 1, L.b0)
    line(0, L.b1, 1, L.b1)
    g.lineWidth = 1
    g.font = '10px "JetBrains Mono Variable", monospace'
    for (let e = LO; e <= Math.floor(HI); e++) {
      const u = (e - LO) / (HI - LO)
      const major = e % 3 === 0
      g.strokeStyle = major ? 'rgba(235,231,222,0.16)' : 'rgba(235,231,222,0.06)'
      line(u, L.b0, u, L.b1)
      if (!major) continue
      g.fillStyle = INK.muted
      const label = e === 0 ? '1' : `10${sup(e)}`
      if (mobile) {
        g.textAlign = 'center'
        g.fillText(label, along(u), L.b1 + 14)
      } else {
        g.textAlign = 'right'
        g.fillText(label, L.b0 - 8, along(u) + 3)
      }
    }
    // two landmarks on the axis: one part in a billion, and a clock at half speed (|ln| = ln 2)
    const marks: [number, string, string][] = [
      [(-9 - LO) / (HI - LO), 'one part in a billion', '1 in 10⁹'],
      [(Math.log10(Math.LN2) - LO) / (HI - LO), 'half speed', 'half speed'],
    ]
    g.setLineDash([3, 4])
    for (const [u, text, short] of marks) {
      g.strokeStyle = 'rgba(242,182,90,0.35)'
      line(u, L.b0, u, L.b1)
      g.fillStyle = 'rgba(242,182,90,0.75)'
      if (mobile) {
        g.textAlign = u > 0.8 ? 'right' : 'center'
        g.fillText(short, along(u) + (u > 0.8 ? 4 : 0), L.b0 - 6)
      } else {
        g.textAlign = 'left'
        g.fillText(text, L.b1 + 6, along(u) + 3)
      }
    }
    g.setLineDash([])

    // the clocks
    const out: Dot[] = []
    let selDot: Dot | null = null
    let hovDot: (Dot & { s: Scenario }) | null = null
    for (const s of data ?? []) {
      const k = Math.max(0, groups.indexOf(s.group))
      const [x, y] = P(pos(s), across(k))
      const d = { id: s.id, x, y }
      out.push(d)
      const col = s.ln_rate < 0 ? INK.slow : INK.fast
      const on = s.id === cur?.id
      if (on) selDot = d
      if (s.id === hover && !on) hovDot = { ...d, s }
      g.fillStyle = col
      g.globalAlpha = on ? 1 : s.id === hover ? 0.95 : 0.7
      g.beginPath()
      g.arc(x, y, on ? 5 : 3.5, 0, Math.PI * 2)
      g.fill()
      g.globalAlpha = 1
    }
    dots.current = out

    // --- the two clocks ---------------------------------------------------------------------
    const D = mobile ? { x0: 0, x1: W, y0: L.b1 + 26, y1: H - 92 } : { x0: L.b1 + 150, x1: W, y0: 60, y1: H - 96 }
    const R = Math.max(30, Math.min((D.x1 - D.x0) / 5, (D.y1 - D.y0 - 44) / 2, 118))
    const cy = (D.y0 + D.y1) / 2 - 10
    const cxA = D.x0 + (D.x1 - D.x0) * 0.27
    const cxB = D.x0 + (D.x1 - D.x0) * 0.73

    if (selDot && cur) {
      const col = cur.ln_rate < 0 ? INK.slow : INK.fast
      // a beam from the selected light to its clock
      const bx = cxB - R - 10
      const grad = g.createLinearGradient(selDot.x, selDot.y, bx, cy)
      grad.addColorStop(0, col)
      grad.addColorStop(1, 'rgba(0,0,0,0)')
      g.strokeStyle = grad
      g.globalAlpha = 0.5
      g.beginPath()
      g.moveTo(selDot.x, selDot.y)
      if (mobile) g.bezierCurveTo(selDot.x, selDot.y + 40, cxB, cy - R - 40, cxB, cy - R - 6)
      else g.bezierCurveTo(selDot.x + 60, selDot.y, cxA, cy + R + 30, cxB, cy + R + 6)
      g.stroke()
      g.globalAlpha = 1
      const pulse = still ? 0 : 0.5 + 0.5 * Math.sin(time * 3)
      g.strokeStyle = col
      g.globalAlpha = 0.35 + 0.4 * pulse
      g.beginPath()
      g.arc(selDot.x, selDot.y, 9 + 3 * pulse, 0, Math.PI * 2)
      g.stroke()
      g.globalAlpha = 1
    }
    if (hovDot) tag(g, hovDot.s.name, hovDot.x, hovDot.y, W, mobile)

    if (!cur) return
    const col = cur.ln_rate < 0 ? INK.slow : INK.fast
    // the scenario clock reads t·dτ/dt; for tiny offsets keep the digits by subtracting t·offset
    const tB = Math.abs(cur.ln_rate) < 1e-3 ? t - t * cur.offset : t * cur.rate
    dial(g, cxA, cy, R, t, lapse, INK.ink, 'reference')
    dial(g, cxB, cy, R, tB, lapse * cur.rate, col, 'this clock')
    g.font = '12px "Instrument Sans Variable", sans-serif'
    g.textAlign = 'center'
    g.fillStyle = INK.muted
    const room = (D.x1 - D.x0) * 0.38
    g.fillText(clip(g, cur.reference, room), cxA, cy + R + 22)
    g.fillStyle = col
    g.fillText(clip(g, cur.clock, room), cxB, cy + R + 22)

    if (read.current) {
      const gap = t * cur.offset
      const small = Math.abs(cur.ln_rate) < 0.01
      read.current.textContent = small
        ? `after ${duration(t)} on the reference, this clock is ${duration(Math.abs(gap))} ${gap > 0 ? 'behind' : 'ahead'}`
        : `after ${duration(t)} on the reference, this clock has ticked ${duration(tB)}`
    }
  })

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - r.left
    const y = e.clientY - r.top
    let best: string | null = null
    let bd = 14 * 14
    for (const d of dots.current) {
      const q = (d.x - x) ** 2 + (d.y - y) ** 2
      if (q < bd) {
        bd = q
        best = d.id
      }
    }
    if (best !== hover) setHover(best)
  }

  return (
    <section className="observatory" aria-label="Every clock on one ladder, with the chosen one run against its reference">
      <div className="obs-bar">
        <div className="scene-tabs" role="group" aria-label="Time-lapse" style={{ maxWidth: '100%', minWidth: 0, overflowX: 'auto' }}>
          {LAPSES.map(([label, v]) => (
            <button key={label} type="button" className="scene-tab" aria-pressed={lapse === v} onClick={() => setLapse(v)}>
              {label}
            </button>
          ))}
        </div>
        <div className="row">
          <button type="button" className="btn" onClick={() => step(-1)} aria-label="Previous clock, smaller effect">
            ‹
          </button>
          <button type="button" className="btn" onClick={() => step(1)} aria-label="Next clock, larger effect">
            ›
          </button>
          <button type="button" className="btn" onClick={() => (sim.current.t = 0)}>
            Sync
          </button>
          <button type="button" className="btn primary" onClick={() => setRunning((v) => !v)} disabled={still}>
            {running && !still ? 'Pause' : 'Play'}
          </button>
        </div>
      </div>
      <div
        className="stage obs-stage atl-stage"
        ref={ref}
        style={{ cursor: hover ? 'pointer' : 'default' }}
        role="img"
        aria-label={
          cur
            ? `${data?.length ?? 0} clocks on a logarithmic ladder. Selected: ${cur.name}; it ${verdict(cur)} against ${cur.reference.toLowerCase()}.`
            : 'Clocks on a logarithmic ladder'
        }
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
        onClick={() => hover && setSel(hover)}
      >
        <canvas ref={canvas} />
        <div className="stage-tl">
          <span>The ladder · |ln dτ/dt|, a rung per decade</span>
          <span className="muted">
            <i style={{ color: INK.slow }}>●</i> runs slow <i style={{ color: INK.fast }}>●</i> runs fast · tap a light
          </span>
        </div>
        {cur && (
          <div className="atl-read">
            <div className="atl-name">
              {cur.name} <Tag kind={cur.kind} />
            </div>
            <b style={{ color: cur.ln_rate < 0 ? INK.slow : INK.fast }}>{verdict(cur)}</b>
            <div className="small muted" ref={read} aria-live="off" />
          </div>
        )}
        <Problem error={error} />
      </div>
      <div className="flight-toggles">
        <span className="small muted">
          {cur ? `${cur.model} · per day ${duration(Math.abs(cur.per_day_s))} ${cur.per_day_s < 0 ? 'lost' : 'gained'} · z ${sci(cur.redshift, 3)}` : ''}
        </span>
      </div>
    </section>
  )
}

/** A clock face. Hands that would spin faster than the eye can follow fade to a ghost. */
function dial(g: CanvasRenderingContext2D, cx: number, cy: number, R: number, t: number, speed: number, col: string, label: string) {
  const face = g.createRadialGradient(cx, cy - R * 0.3, R * 0.1, cx, cy, R)
  face.addColorStop(0, 'rgba(30,34,44,0.95)')
  face.addColorStop(1, 'rgba(8,10,14,0.95)')
  g.fillStyle = face
  g.beginPath()
  g.arc(cx, cy, R, 0, Math.PI * 2)
  g.fill()
  g.strokeStyle = col
  g.globalAlpha = 0.55
  g.lineWidth = 1.5
  g.stroke()
  g.globalAlpha = 1
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2
    const big = i % 5 === 0
    const r0 = R * (big ? 0.84 : 0.9)
    g.strokeStyle = big ? 'rgba(235,231,222,0.7)' : 'rgba(235,231,222,0.25)'
    g.lineWidth = big ? 1.6 : 1
    g.beginPath()
    g.moveTo(cx + Math.sin(a) * r0, cy - Math.cos(a) * r0)
    g.lineTo(cx + Math.sin(a) * R * 0.95, cy - Math.cos(a) * R * 0.95)
    g.stroke()
  }
  g.fillStyle = INK.muted
  g.textAlign = 'center'
  g.font = `${Math.max(9, Math.round(R * 0.1))}px "Instrument Sans Variable", sans-serif`
  g.fillText(label, cx, cy - R * 0.4)
  const hands: [number, number, number, string][] = [
    [43200, 0.5, 3.2, INK.ink],
    [3600, 0.74, 2.2, INK.ink],
    [60, 0.86, 1.2, col],
  ]
  for (const [period, len, wid, c] of hands) {
    const rps = Math.abs(speed) / period
    const alpha = rps < 0.4 ? 1 : rps > 2.5 ? 0.12 : 1 - (0.88 * (rps - 0.4)) / 2.1
    const a = ((t % period) / period) * Math.PI * 2
    g.strokeStyle = c
    g.globalAlpha = alpha
    g.lineWidth = wid
    g.lineCap = 'round'
    g.beginPath()
    g.moveTo(cx - Math.sin(a) * R * 0.1, cy + Math.cos(a) * R * 0.1)
    g.lineTo(cx + Math.sin(a) * R * len, cy - Math.cos(a) * R * len)
    g.stroke()
  }
  g.globalAlpha = 1
  g.lineCap = 'butt'
  g.lineWidth = 1
  g.fillStyle = col
  g.beginPath()
  g.arc(cx, cy, 3, 0, Math.PI * 2)
  g.fill()
  g.font = `${Math.max(10, Math.round(R * 0.12))}px "JetBrains Mono Variable", monospace`
  g.textAlign = 'center'
  const txt = duration(t, 4)
  const tw = g.measureText(txt).width + 12
  const th = Math.max(16, R * 0.18)
  g.fillStyle = 'rgba(6,8,12,0.88)'
  g.beginPath()
  g.roundRect(cx - tw / 2, cy + R * 0.45 - th * 0.72, tw, th, 4)
  g.fill()
  g.fillStyle = 'rgba(235,231,222,0.9)'
  g.fillText(txt, cx, cy + R * 0.45)
}

function clip(g: CanvasRenderingContext2D, s: string, w: number) {
  if (g.measureText(s).width <= w) return s
  let t = s
  while (t.length > 1 && g.measureText(`${t}…`).width > w) t = t.slice(0, -1)
  return `${t}…`
}

function tag(g: CanvasRenderingContext2D, text: string, x: number, y: number, W: number, mobile: boolean) {
  g.font = '12px "Instrument Sans Variable", sans-serif'
  const w = g.measureText(text).width + 14
  let lx = mobile ? x - w / 2 : x + 12
  const ly = mobile ? y - 30 : y - 11
  lx = Math.max(6, Math.min(W - w - 6, lx))
  g.fillStyle = 'rgba(12,14,20,0.92)'
  g.strokeStyle = 'rgba(235,231,222,0.25)'
  g.beginPath()
  g.roundRect(lx, ly, w, 22, 6)
  g.fill()
  g.stroke()
  g.fillStyle = INK.ink
  g.textAlign = 'left'
  g.fillText(text, lx + 7, ly + 15)
}

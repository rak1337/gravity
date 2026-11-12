import { useEffect, useMemo, useRef, useState } from 'react'
import type { EngineErrorShape, Scenario } from '@gravity/engine'
import { fit, reducedMotion, useFrame, useLatest, useSize } from '../../lib/hooks.ts'
import { duration, sci, signed, sup } from '../../lib/format.ts'
import { INK } from '../../lib/color.ts'
import { Problem, Tag } from '../../lib/ui.tsx'

// Every scenario the engine knows, named on one luminous spine whose height is |ln dτ/dt|, from a
// walker's 10⁻¹⁷ at the bottom to a cosmic-ray proton at the top. The chosen one runs as a clock
// beside its reference, in time-lapse, at the engine's rate.

const LO = -18
const HI = 1.6
const unit = (s: Scenario) => {
  const m = Math.abs(s.ln_rate)
  return m === 0 ? 0 : Math.min(1, Math.max(0, (Math.log10(m) - LO) / (HI - LO)))
}
const value = (s: Scenario) => (Math.abs(s.ln_rate) > 0.01 ? `×${sci(Math.exp(-s.ln_rate), 3)}` : signed(-s.offset, 2))
const tone = (s: Scenario) => (s.ln_rate < 0 ? INK.slow : INK.fast)

const LAPSES: [string, number][] = [
  ['Real time', 1],
  ['1 min / s', 60],
  ['1 hour / s', 3600],
  ['1 day / s', 86400],
  ['1 year / s', 365.25 * 86400],
]

// left of the spine: things on Earth and things that move; right: the rest of the universe
const LEFT = new Set(['speed', 'height', 'flight', 'particle', 'journey'])

interface Label {
  s: Scenario
  side: -1 | 1
  y0: number // true height on the spine
  y: number // where the name sits after spreading
}

interface Layout {
  wide: boolean
  W: number
  H: number
  spine: number
  top: number
  bottom: number
  reach: number // horizontal run of a leader
  labels: Label[]
  panel: { x: number; y: number; w: number; h: number }
}

/** Spreads ascending positions at least `gap` apart inside [lo, hi], keeping their order. */
function spread(ys: number[], gap: number, lo: number, hi: number) {
  const n = ys.length
  const g = Math.min(gap, (hi - lo) / Math.max(1, n - 1))
  const out = [...ys]
  for (let i = 0; i < n; i++) out[i] = Math.max(out[i]!, i ? out[i - 1]! + g : lo)
  for (let i = n - 1; i >= 0; i--) out[i] = Math.min(out[i]!, i < n - 1 ? out[i + 1]! - g : hi)
  for (let i = 0; i < n; i++) out[i] = Math.max(out[i]!, i ? out[i - 1]! + g : lo)
  return out
}

function layout(data: Scenario[], W: number): Layout {
  const wide = W >= 1000
  const scaleH = wide ? 640 : 600
  const top = 78
  const bottom = scaleH - 26
  const spine = wide ? 320 : 62
  const reach = wide ? 34 : 24
  const y0 = (s: Scenario) => bottom - unit(s) * (bottom - top)
  const labels: Label[] = []
  for (const side of wide ? ([-1, 1] as const) : ([1] as const)) {
    const col = data
      .filter((s) => !wide || (side < 0) === LEFT.has(s.group))
      .map((s) => ({ s, side, y0: y0(s), y: 0 }))
      .sort((a, b) => a.y0 - b.y0)
    const ys = spread(
      col.map((l) => l.y0),
      wide ? 19 : 17,
      top,
      bottom,
    )
    col.forEach((l, i) => (l.y = ys[i]!))
    labels.push(...col)
  }
  const panel = wide ? { x: spine + 320, y: 40, w: W - spine - 336, h: scaleH - 56 } : { x: 16, y: scaleH + 4, w: W - 32, h: 370 }
  return { wide, W, H: wide ? scaleH : scaleH + 380, spine, top, bottom, reach, labels, panel }
}

interface Props {
  data: Scenario[] | null
  error: EngineErrorShape | null
  groups: Record<string, string>
  sel: string
  setSel: (id: string) => void
  verdict: (s: Scenario) => string
}

export function Ladder({ data, error, groups, sel, setSel, verdict }: Props) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const read = useRef<HTMLParagraphElement>(null)
  const still = reducedMotion()
  const [lapse, setLapse] = useState(3600)
  const [running, setRunning] = useState(true)
  const [hover, setHover] = useState<string | null>(null)
  const sim = useRef({ t: 0 })
  const cur = data?.find((s) => s.id === sel) ?? null
  const L = useMemo(() => (data && size.w ? layout(data, size.w) : null), [data, size.w])
  const live = useLatest({ L, cur, lapse, running: running && !still, hover, H: size.h })

  // a newly chosen clock starts in sync with its reference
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
    const { L, cur, lapse, running, hover, H } = live.current
    if (!cv || !L || !H) return
    const { W, spine, top, bottom, reach } = L
    const g = fit(cv, W, H)
    if (running) sim.current.t += dt * lapse
    const t = sim.current.t

    // ground: still and cool at the bottom, warming toward the violent end at the top
    g.fillStyle = '#04060a'
    g.fillRect(0, 0, W, H)
    const ember = g.createRadialGradient(spine, top - 20, 0, spine, top - 20, L.wide ? 380 : 260)
    ember.addColorStop(0, 'rgba(255,122,89,0.17)')
    ember.addColorStop(1, 'rgba(255,122,89,0)')
    g.fillStyle = ember
    g.fillRect(0, 0, W, bottom)
    const calm = g.createRadialGradient(spine, bottom + 20, 0, spine, bottom + 20, L.wide ? 320 : 220)
    calm.addColorStop(0, 'rgba(127,227,212,0.07)')
    calm.addColorStop(1, 'rgba(127,227,212,0)')
    g.fillStyle = calm
    g.fillRect(0, top, W, bottom - top + 40)

    // decade hairlines, every third one numbered
    const yOf = (e: number) => bottom - ((e - LO) / (HI - LO)) * (bottom - top)
    const x0 = L.wide ? spine - 300 : spine
    const x1 = L.wide ? spine + 300 : W - 12
    g.font = '10px "Instrument Sans Variable", sans-serif'
    g.textAlign = 'right'
    for (let e = LO; e <= 1; e++) {
      const y = Math.round(yOf(e))
      const major = e % 3 === 0
      g.fillStyle = major ? 'rgba(235,231,222,0.045)' : 'rgba(235,231,222,0.02)'
      g.fillRect(x0, y, x1 - x0, 1)
      g.fillStyle = major ? 'rgba(235,231,222,0.45)' : 'rgba(235,231,222,0.18)'
      g.fillRect(spine - (major ? 6 : 3), y, major ? 12 : 6, 1)
      // on the wide layout the left column sits where the numbers would go, and every label carries its value
      if (!major || L.wide) continue
      g.fillStyle = INK.muted
      g.fillText(e === 0 ? '1' : `10${sup(e)}`, spine - 10, y + 3.5)
    }

    // the spine: cool where clocks barely differ, ember where they barely tick
    const sp = g.createLinearGradient(0, bottom, 0, top)
    sp.addColorStop(0, 'rgba(127,227,212,0.3)')
    sp.addColorStop(0.55, 'rgba(242,182,90,0.6)')
    sp.addColorStop(1, 'rgba(255,122,89,1)')
    g.fillStyle = sp
    g.fillRect(spine - 1, top - 10, 2, bottom - top + 20)
    g.globalAlpha = 0.22
    g.fillRect(spine - 4, top - 10, 8, bottom - top + 20)
    g.globalAlpha = 1

    // leaders from each clock's true height to its name
    for (const l of L.labels) {
      const hot = l.s.id === cur?.id || l.s.id === hover
      const xe = spine + l.side * reach
      g.strokeStyle = hot ? tone(l.s) : 'rgba(235,231,222,0.18)'
      g.lineWidth = hot ? 1.4 : 1
      g.beginPath()
      g.moveTo(spine + l.side * 3, l.y0)
      g.bezierCurveTo(spine + l.side * reach * 0.55, l.y0, spine + l.side * reach * 0.45, l.y, xe, l.y)
      g.stroke()
    }
    g.lineWidth = 1
    for (const l of L.labels) {
      const on = l.s.id === cur?.id
      g.fillStyle = tone(l.s)
      g.globalAlpha = on || l.s.id === hover ? 1 : 0.85
      g.beginPath()
      g.arc(spine, l.y0, on ? 4 : 2.6, 0, Math.PI * 2)
      g.fill()
      if (on && !still) {
        const k = (time * 0.8) % 1
        g.strokeStyle = tone(l.s)
        g.globalAlpha = 0.6 * (1 - k)
        g.beginPath()
        g.arc(spine, l.y0, 4 + 14 * k, 0, Math.PI * 2)
        g.stroke()
      }
      g.globalAlpha = 1
    }

    // the chosen clock against its reference
    if (!cur) return
    const P = L.panel
    const R = Math.max(34, Math.min(P.w / 5.4, L.wide ? 92 : 72))
    const cy = P.y + (L.wide ? 296 : 214)
    const cxA = P.x + P.w * 0.27
    const cxB = P.x + P.w * 0.73
    // the scenario clock reads t·dτ/dt; for tiny offsets keep the digits by subtracting t·offset
    const tB = Math.abs(cur.ln_rate) < 1e-3 ? t - t * cur.offset : t * cur.rate
    dial(g, cxA, cy, R, t, lapse, INK.ink, 'reference')
    dial(g, cxB, cy, R, tB, lapse * cur.rate, tone(cur), 'this clock')

    if (read.current) {
      const gap = t * cur.offset
      read.current.textContent =
        Math.abs(cur.ln_rate) < 0.01
          ? `After ${duration(t)} on the reference, this clock is ${duration(Math.abs(gap))} ${gap > 0 ? 'behind' : 'ahead'}.`
          : `After ${duration(t)} on the reference, this clock has ticked ${duration(tB)}.`
    }
  })

  const P = L?.panel
  return (
    <section className="observatory" aria-label="Every clock on one scale, with the chosen one run against its reference">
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
            ↓
          </button>
          <button type="button" className="btn" onClick={() => step(1)} aria-label="Next clock, larger effect">
            ↑
          </button>
          <button type="button" className="btn" onClick={() => (sim.current.t = 0)}>
            Sync
          </button>
          <button type="button" className="btn primary" onClick={() => setRunning((v) => !v)} disabled={still}>
            {running && !still ? 'Pause' : 'Play'}
          </button>
        </div>
      </div>
      <div className="stage obs-stage atl-stage" ref={ref} style={{ height: L?.H ?? 640 }}>
        <canvas ref={canvas} aria-hidden />
        {L && (
          <>
            <div className="atl-head" style={L.wide ? { right: L.W - L.spine + L.reach + 22, textAlign: 'right' } : { left: 2 * L.spine + 4, top: 22 }}>
              {L.wide ? 'On Earth, and in motion' : L.W < 600 ? 'Every clock, by drift' : 'Every clock, by how far it drifts'}
            </div>
            {L.wide && (
              <div className="atl-head" style={{ left: L.spine + L.reach + 22 }}>
                Out in the universe
              </div>
            )}
            <div className="atl-axis" style={L.wide ? { left: L.spine - 30, width: 60 } : { left: 8, width: 2 * L.spine - 16 }}>
              |ln dτ/dt|
              <br />
              <span>slower ↑</span>
            </div>
            {L.labels.map((l) => (
              <button
                key={l.s.id}
                type="button"
                className="atl-label"
                aria-pressed={l.s.id === sel}
                onClick={() => setSel(l.s.id)}
                onPointerEnter={() => setHover(l.s.id)}
                onPointerLeave={() => setHover((h) => (h === l.s.id ? null : h))}
                style={
                  l.side < 0
                    ? { right: L.W - L.spine + L.reach + 2, top: l.y - 10, maxWidth: L.spine - L.reach - 14, flexDirection: 'row-reverse' }
                    : { left: L.spine + L.reach + 2, top: l.y - 10, maxWidth: (L.wide ? 300 : L.W - L.spine) - L.reach - 12 }
                }
              >
                <span className="nm">{l.s.name}</span>
                <span className="v" style={{ color: tone(l.s) }}>
                  {value(l.s)}
                </span>
              </button>
            ))}
          </>
        )}
        {cur && P && (
          <div className="atl-panel" style={{ left: P.x, top: P.y, width: P.w }}>
            <div className="atl-kicker">
              {groups[cur.group] ?? cur.group} <Tag kind={cur.kind} />
            </div>
            <h3>{cur.name}</h3>
            <p className="atl-verdict" style={{ color: tone(cur) }}>
              {verdict(cur)}
            </p>
            <p className="atl-vs">
              {cur.clock}, against {cur.reference.charAt(0).toLowerCase() + cur.reference.slice(1)}
            </p>
          </div>
        )}
        {cur && P && <p className="atl-read" ref={read} aria-live="off" style={{ left: P.x, width: P.w, top: L.wide ? P.y + 296 + Math.max(34, Math.min(P.w / 5.4, 92)) + 64 : P.y + P.h - 44 }} />}
        <Problem error={error} />
      </div>
      <div className="flight-toggles">
        <span className="small muted">
          {cur ? `${cur.model} · per day ${duration(Math.abs(cur.per_day_s))} ${cur.per_day_s < 0 ? 'lost' : 'gained'}` : ''}
        </span>
      </div>
    </section>
  )
}

/** A quiet clock face. Hands that would spin faster than the eye can follow fade to a ghost. */
function dial(g: CanvasRenderingContext2D, cx: number, cy: number, R: number, t: number, speed: number, col: string, label: string) {
  const face = g.createRadialGradient(cx, cy, 0, cx, cy, R)
  face.addColorStop(0, 'rgba(255,255,255,0.04)')
  face.addColorStop(1, 'rgba(255,255,255,0.012)')
  g.fillStyle = face
  g.beginPath()
  g.arc(cx, cy, R, 0, Math.PI * 2)
  g.fill()
  g.strokeStyle = col
  g.globalAlpha = 0.5
  g.stroke()
  g.globalAlpha = 1
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2
    const major = i % 3 === 0
    const r0 = R * (major ? 0.8 : 0.87)
    g.strokeStyle = major ? 'rgba(235,231,222,0.75)' : 'rgba(235,231,222,0.3)'
    g.lineWidth = major ? 1.6 : 1
    g.beginPath()
    g.moveTo(cx + Math.sin(a) * r0, cy - Math.cos(a) * r0)
    g.lineTo(cx + Math.sin(a) * R * 0.94, cy - Math.cos(a) * R * 0.94)
    g.stroke()
  }
  const hands: [number, number, number, string][] = [
    [43200, 0.5, 2.6, INK.ink],
    [3600, 0.74, 1.8, INK.ink],
    [60, 0.86, 1, col],
  ]
  g.lineCap = 'round'
  for (const [period, len, wid, c] of hands) {
    const rps = Math.abs(speed) / period
    const a = ((t % period) / period) * Math.PI * 2
    g.strokeStyle = c
    g.globalAlpha = rps < 0.4 ? 1 : rps > 2.5 ? 0.1 : 1 - (0.9 * (rps - 0.4)) / 2.1
    g.lineWidth = wid
    g.beginPath()
    g.moveTo(cx - Math.sin(a) * R * 0.12, cy + Math.cos(a) * R * 0.12)
    g.lineTo(cx + Math.sin(a) * R * len, cy - Math.cos(a) * R * len)
    g.stroke()
  }
  g.globalAlpha = 1
  g.lineCap = 'butt'
  g.lineWidth = 1
  g.fillStyle = col
  g.beginPath()
  g.arc(cx, cy, 2.6, 0, Math.PI * 2)
  g.fill()
  g.textAlign = 'center'
  g.font = '600 10px "Instrument Sans Variable", sans-serif'
  g.fillStyle = INK.muted
  g.fillText(label.toUpperCase(), cx, cy - R - 12)
  g.font = '13px "JetBrains Mono Variable", monospace'
  g.fillStyle = col
  g.fillText(duration(t, 4), cx, cy + R + 24)
}

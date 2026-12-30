import { useRef } from 'react'
import { fit, useFrame, useLatest, useSize } from '../../lib/hooks.ts'
import { sci, signed } from '../../lib/format.ts'
import { INK } from '../../lib/color.ts'
import type { PpnBound } from '@gravity/engine'
import { MONO, mix } from './shared.ts'

export type Zoom = '1e-4' | '1e-3' | '1e-1'
export type Mode = 'free' | 'bd'
export const OMEGAS = [1, 10, 500, 40000]
const COLORS = [INK.gold, INK.light, INK.grav, INK.fast]

export function Pull({ b }: { b: PpnBound }) {
  const p = b.pull
  const w = Math.min(Math.abs(p), 5) / 5
  const tone = Math.abs(p) < 1 ? INK.light : Math.abs(p) < 3 ? INK.gold : INK.slow
  return (
    <div className="pull" role="listitem">
      <span className="pull-name" title={b.source}>
        {b.name}
      </span>
      <span className="pull-track" aria-hidden>
        <span className="pull-mid" />
        <span className="pull-bar" style={{ background: tone, width: `${w * 50}%`, left: p < 0 ? `${50 - w * 50}%` : '50%' }} />
      </span>
      <span className="pull-val" style={{ color: tone }}>
        {Math.abs(p) > 99 ? `${sci(p, 2)}σ` : `${signed(Number(p.toFixed(2)), 3)}σ`}
      </span>
    </div>
  )
}

/** The γ–β plane with each bound drawn as a 1σ and 2σ band, and their joint χ² as shading. */
export function Plane(p: { bounds: PpnBound[]; zoom: number; g: number; b: number; bd: { omega: number; g: number }[]; onPick: (g: number, b: number) => void }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const shade = useRef<{ key: string; img: HTMLCanvasElement | null }>({ key: '', img: null })
  const drag = useRef(false)
  const st = useLatest({ ...p, size })
  const toWorld = (sx: number, sy: number) => {
    const { size, zoom } = st.current
    const s = Math.min(size.w, size.h) / 2 / zoom
    return [(sx - size.w / 2) / s, -(sy - size.h / 2) / s] as const
  }
  useFrame(() => {
    const c = canvas.current
    const { bounds, zoom, g, b, bd, size } = st.current
    if (!c || !size.w) return
    const ctx = fit(c, size.w, size.h)
    const cx = size.w / 2
    const cy = size.h / 2
    const s = Math.min(size.w, size.h) / 2 / zoom
    const X = (x: number) => cx + x * s
    const Y = (y: number) => cy - y * s
    ctx.clearRect(0, 0, size.w, size.h)
    // χ² shading, rendered at low resolution and cached until the bounds, zoom or size change.
    const key = `${zoom}|${size.w}x${size.h}|${bounds.length}`
    if (shade.current.key !== key && bounds.length) {
      const W = Math.ceil(size.w / 3)
      const H = Math.ceil(size.h / 3)
      const off = document.createElement('canvas')
      off.width = W
      off.height = H
      const og = off.getContext('2d')!
      const im = og.createImageData(W, H)
      for (let j = 0; j < H; j++) {
        for (let i = 0; i < W; i++) {
          const x = (i * 3 - cx) / s
          const y = -(j * 3 - cy) / s
          let chi = 0
          for (const k of bounds) {
            const r = (k.a * x + k.b * y - k.value) / k.sigma
            chi += r * r
          }
          const u = Math.exp(-chi / 2)
          const o = (j * W + i) * 4
          im.data[o] = 127 * u + 20
          im.data[o + 1] = 227 * u + 24
          im.data[o + 2] = 212 * u + 34
          im.data[o + 3] = 40 + 120 * u
        }
      }
      og.putImageData(im, 0, 0)
      shade.current = { key, img: off }
    }
    if (shade.current.img) {
      ctx.imageSmoothingEnabled = true
      ctx.drawImage(shade.current.img, 0, 0, size.w, size.h)
    }
    // Grid.
    ctx.strokeStyle = 'rgba(255,255,255,0.06)'
    ctx.font = `10px ${MONO}`
    ctx.fillStyle = INK.muted
    for (let k = -4; k <= 4; k++) {
      const v = (k / 4) * zoom
      ctx.beginPath()
      ctx.moveTo(X(v), 0)
      ctx.lineTo(X(v), size.h)
      ctx.moveTo(0, Y(v))
      ctx.lineTo(size.w, Y(v))
      ctx.stroke()
      if (k && k % 2 === 0) {
        ctx.textAlign = 'center'
        if (X(v) > 50 && X(v) < size.w - 40) ctx.fillText(sci(v, 1), X(v), size.h - 6)
        ctx.textAlign = 'left'
        if (Y(v) > 30 && Y(v) < size.h - 24) ctx.fillText(sci(v, 1), 6, Y(v) - 3)
      }
    }
    // Bands: a·x + b·y = value ± kσ.
    const span = zoom * 4
    bounds.forEach((k, i) => {
      const col = COLORS[i % COLORS.length]!
      const line = (off: number) => {
        const v = k.value + off * k.sigma
        if (Math.abs(k.b) > Math.abs(k.a)) return [[-span, (v - k.a * -span) / k.b], [span, (v - k.a * span) / k.b]] as const
        return [[(v - k.b * -span) / k.a, -span], [(v - k.b * span) / k.a, span]] as const
      }
      for (const [lo, alpha] of [[2, 0.1], [1, 0.18]] as const) {
        const a = line(-lo)
        const z = line(lo)
        ctx.fillStyle = mix(col, col, 0, alpha)
        ctx.beginPath()
        ctx.moveTo(X(a[0][0]), Y(a[0][1]))
        ctx.lineTo(X(a[1][0]), Y(a[1][1]))
        ctx.lineTo(X(z[1][0]), Y(z[1][1]))
        ctx.lineTo(X(z[0][0]), Y(z[0][1]))
        ctx.closePath()
        ctx.fill()
      }
      const m = line(0)
      ctx.strokeStyle = mix(col, col, 0, 0.8)
      ctx.setLineDash([4, 4])
      ctx.beginPath()
      ctx.moveTo(X(m[0][0]), Y(m[0][1]))
      ctx.lineTo(X(m[1][0]), Y(m[1][1]))
      ctx.stroke()
      ctx.setLineDash([])
      // Label where the centre line meets the frame.
      ctx.fillStyle = col
      ctx.font = `11px ${MONO}`
      ctx.textAlign = 'left'
      const tw = ctx.measureText(k.name).width
      const lx = Math.abs(k.b) > Math.abs(k.a) ? size.w - tw - 10 : Math.min(size.w - tw - 10, Math.max(8, X((k.value - k.b * zoom * 0.85) / k.a) + 6))
      const ly = Math.abs(k.b) > Math.abs(k.a) ? Y((k.value - k.a * zoom * 0.9) / k.b) - 6 : Y(zoom * 0.85)
      ctx.fillText(k.name, lx, Math.min(size.h - 20, Math.max(14, ly)))
    })
    // GR crosshair.
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'
    ctx.beginPath()
    ctx.moveTo(X(0) - 10, Y(0))
    ctx.lineTo(X(0) + 10, Y(0))
    ctx.moveTo(X(0), Y(0) - 10)
    ctx.lineTo(X(0), Y(0) + 10)
    ctx.stroke()
    ctx.fillStyle = INK.ink
    ctx.textAlign = 'left'
    ctx.fillText('GR', X(0) + 8, Y(0) + 14)
    // Brans–Dicke points on β = 1.
    for (const q of bd) {
      const x = X(q.g)
      if (x < 0) {
        ctx.fillStyle = INK.grav
        ctx.textAlign = 'left'
        ctx.fillText(`← BD ω=${q.omega}`, 6, Y(0) - 8)
        continue
      }
      ctx.fillStyle = INK.grav
      ctx.beginPath()
      ctx.arc(x, Y(0), 3.5, 0, Math.PI * 2)
      ctx.fill()
      ctx.textAlign = 'center'
      ctx.fillText(`ω=${q.omega}`, x, Y(0) - 10)
    }
    // The chosen theory.
    const px = Math.max(6, Math.min(size.w - 6, X(g)))
    const py = Math.max(6, Math.min(size.h - 6, Y(b)))
    const out = px !== X(g) || py !== Y(b)
    ctx.fillStyle = INK.slow
    ctx.strokeStyle = '#000'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(px, py, out ? 5 : 7, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.lineWidth = 1
    if (out) {
      ctx.fillStyle = INK.slow
      ctx.textAlign = 'center'
      ctx.fillText('off the chart', Math.min(size.w - 44, Math.max(44, px)), py + (py > cy ? -12 : 18))
    }
    ctx.fillStyle = INK.muted
    ctx.textAlign = 'right'
    ctx.fillText('γ − 1 →', size.w - 8, cy - 6)
    ctx.textAlign = 'left'
    ctx.fillText('↑ β − 1', cx + 6, 14)
  })
  const at = (e: React.PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const [x, y] = toWorld(e.clientX - r.left, e.clientY - r.top)
    const z = st.current.zoom
    const q = (v: number) => Number(v.toPrecision(3)) || 0
    p.onPick(q(Math.abs(x) < z * 0.01 ? 0 : x), q(Math.abs(y) < z * 0.01 ? 0 : y))
  }
  return (
    <div
      className="stage obs-stage"
      ref={ref}
      style={{ cursor: 'crosshair', touchAction: 'none' }}
      onPointerDown={(e) => {
        drag.current = true
        ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
        at(e)
      }}
      onPointerMove={(e) => drag.current && at(e)}
      onPointerUp={() => (drag.current = false)}
      onPointerCancel={() => (drag.current = false)}
      role="img"
      aria-label="The plane of PPN parameters gamma and beta with experimental bounds"
    >
      <canvas ref={canvas} />
      <div className="stage-tl">
        <span>The γ–β plane</span>
        <span className="muted">bands at 1σ and 2σ, glow where they agree</span>
      </div>
    </div>
  )
}

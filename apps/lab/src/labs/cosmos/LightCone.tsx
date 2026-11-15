import { useRef, useState } from 'react'
import type { ResultOf } from '@gravity/engine'
import { fit, reducedMotion, useLatest, useFrame, useSize } from '../../lib/hooks.ts'
import { fix } from '../../lib/format.ts'
import { INK } from '../../lib/color.ts'
import { MONO, SANS, interp, mix } from '../frontiers/shared.ts'

type LC = ResultOf<'cosmo.lightcone'>
export type Frame = 'proper' | 'comoving' | 'conformal'

/**
 * The Davis–Lineweaver diagram: our worldline up the middle, the past light cone, the Hubble
 * sphere and both horizons. Every curve is an engine array; the canvas only maps them to pixels.
 */
export function LightCone({ D, frame, z, bare }: { D: LC; frame: Frame; z: number; bare?: boolean }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const hud = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<number | null>(null)
  const st = useLatest({ D, frame, z, size, hover })
  const phase = useRef(0)
  const still = reducedMotion()

  useFrame((_t, dt) => {
    const c = canvas.current
    const { D, frame, z, size, hover } = st.current
    if (!c || !size.w) return
    const W = size.w
    const H = size.h
    const g = fit(c, W, H)
    g.clearRect(0, 0, W, H)
    if (!still) phase.current = (phase.current + dt / 5) % 1.25

    const n = D.a.length
    const cn = D.cone_n
    const conformal = frame === 'conformal'
    const proper = frame === 'proper'
    const Ty = conformal ? D.eta_gyr : D.t_gyr
    const yNow = conformal ? D.eta_now_gyr : D.age_now_gyr
    const yMax = Ty[n - 1]!
    const ev = D.event_comoving_gly.length ? (proper ? D.event_proper_gly : D.event_comoving_gly) : null
    const hub = proper ? D.hubble_proper_gly : D.hubble_comoving_gly
    const part = proper ? D.particle_proper_gly : D.eta_gyr
    const cone = proper ? D.cone_proper_gly : D.cone_comoving_gly
    const coneMax = Math.max(...cone)
    const xMax = proper ? Math.max(coneMax * 4.2, (ev ?? hub)[n - 1]! * 1.35) : Math.max(D.eta_now_gyr, D.eta_end_gyr ?? 0, coneMax) * 1.08

    const m = { l: 46, r: 16, t: 18, b: 34 }
    const iw = W - m.l - m.r
    const ih = H - m.t - m.b
    const cx = m.l + iw / 2
    const X = (x: number) => cx + (x / xMax) * (iw / 2)
    const Y = (y: number) => m.t + ih - (y / yMax) * ih

    // Frame and grid.
    g.font = `13px ${MONO}`
    g.strokeStyle = 'rgba(255,255,255,0.06)'
    g.fillStyle = INK.muted
    g.lineWidth = 1
    const stepX = niceStep(xMax / 3)
    g.textAlign = 'center'
    g.textBaseline = 'top'
    for (let v = -Math.floor(xMax / stepX) * stepX; v <= xMax; v += stepX) {
      g.beginPath()
      g.moveTo(X(v), m.t)
      g.lineTo(X(v), m.t + ih)
      g.stroke()
      g.fillText(fix(Math.abs(v), 0), X(v), m.t + ih + 6)
    }
    const stepY = niceStep(yMax / 5)
    g.textAlign = 'right'
    g.textBaseline = 'middle'
    for (let v = 0; v <= yMax; v += stepY) {
      g.beginPath()
      g.moveTo(m.l, Y(v))
      g.lineTo(m.l + iw, Y(v))
      g.stroke()
      g.fillText(fix(v, 0), m.l - 6, Y(v))
    }
    g.save()
    g.beginPath()
    g.rect(m.l, m.t, iw, ih)
    g.clip()

    // Inside the event horizon: everything we can ever reach.
    if (ev) {
      g.fillStyle = mix(INK.slow, INK.slow, 0, 0.05)
      mirrorFill(g, n, (i) => X(ev[i]!), (i) => Y(Ty[i]!), cx)
    }
    // Galaxy worldlines.
    const sel = D.galaxies.findIndex((q) => Math.abs(q.z / z - 1) < 1e-6)
    D.galaxies.forEach((q, k) => {
      const on = k === sel
      g.strokeStyle = on ? mix(INK.ink, INK.ink, 0, 0.85) : 'rgba(255,255,255,0.13)'
      g.lineWidth = on ? 1.5 : 1
      for (const s of [1, -1]) {
        g.beginPath()
        for (let i = 0; i < n; i++) {
          const x = X(s * (proper ? q.proper_gly[i]! : q.comoving_gly))
          if (i) g.lineTo(x, Y(Ty[i]!))
          else g.moveTo(x, Y(Ty[i]!))
        }
        g.stroke()
      }
      if (!on) {
        g.fillStyle = 'rgba(255,255,255,0.32)'
        g.textAlign = 'left'
        g.textBaseline = 'bottom'
        const i = Math.max(0, n - 6)
        const x = X(proper ? q.proper_gly[i]! : q.comoving_gly)
        if (x < m.l + iw - 30) g.fillText(`z=${q.z < 10 ? fix(q.z, q.z < 1 ? 2 : 0) : fix(q.z, 0)}`, x + 3, Y(Ty[i]!) - 2)
      }
    })
    g.lineWidth = 1

    // Past light cone, filled.
    const cg = g.createLinearGradient(0, Y(0), 0, Y(yNow))
    cg.addColorStop(0, mix(INK.light, INK.light, 0, 0.04))
    cg.addColorStop(1, mix(INK.light, INK.light, 0, 0.22))
    g.fillStyle = cg
    mirrorFill(g, cn, (i) => X(cone[i]!), (i) => Y(Ty[i]!), cx)
    g.strokeStyle = INK.light
    g.lineWidth = 2
    g.shadowColor = INK.light
    g.shadowBlur = 10
    mirrorStroke(g, cn, (i) => X(cone[i]!), (i) => Y(Ty[i]!), cx)
    g.shadowBlur = 0

    // Horizons and the Hubble sphere.
    g.lineWidth = 1.5
    g.setLineDash([6, 5])
    g.strokeStyle = INK.grav
    mirrorStroke(g, n, (i) => X(hub[i]!), (i) => Y(Ty[i]!), cx)
    g.setLineDash([])
    g.strokeStyle = INK.gold
    mirrorStroke(g, n, (i) => X(part[i]!), (i) => Y(Ty[i]!), cx)
    if (ev) {
      g.strokeStyle = INK.slow
      mirrorStroke(g, n, (i) => X(ev[i]!), (i) => Y(Ty[i]!), cx)
    }
    g.lineWidth = 1

    // Our worldline and now.
    g.strokeStyle = 'rgba(255,255,255,0.5)'
    g.beginPath()
    g.moveTo(cx, Y(0))
    g.lineTo(cx, Y(yMax))
    g.stroke()
    g.setLineDash([2, 4])
    g.strokeStyle = 'rgba(255,255,255,0.35)'
    g.beginPath()
    g.moveTo(m.l, Y(yNow))
    g.lineTo(m.l + iw, Y(yNow))
    g.stroke()
    g.setLineDash([])

    // The selected galaxy's photon, riding the cone from emission to us.
    const q = D.galaxies[sel]
    if (q) {
      const yE = conformal ? q.eta_emit_gyr : q.t_emit_gyr
      const xE = proper ? q.proper_emit_gly : q.comoving_gly
      const ys = Ty.slice(0, cn)
      const u = still ? 0.62 : Math.min(1, phase.current)
      const y = yE + (yNow - yE) * u
      const x = interp(ys, cone.slice(0, cn), y)
      // Trail.
      g.strokeStyle = INK.ink
      g.lineWidth = 2.5
      g.beginPath()
      for (let k = 0; k <= 40; k++) {
        const yy = yE + (y - yE) * (k / 40)
        const xx = interp(ys, cone.slice(0, cn), yy)
        if (k) g.lineTo(X(xx), Y(yy))
        else g.moveTo(X(xx), Y(yy))
      }
      g.stroke()
      g.lineWidth = 1
      dot(g, X(xE), Y(yE), INK.slow, 5)
      dot(g, X(x), Y(y), '#ffffff', 4, INK.light)
      g.fillStyle = INK.ink
      g.font = `14px ${SANS}`
      g.textAlign = X(xE) > cx + iw * 0.3 ? 'right' : 'left'
      g.textBaseline = 'bottom'
      g.fillText(`light leaves z = ${q.z < 10 ? fix(q.z, 2) : fix(q.z, 0)}`, X(xE) + (g.textAlign === 'right' ? -8 : 8), Y(yE) - 4)
    }
    dot(g, cx, Y(yNow), INK.gold, 5)
    g.fillStyle = INK.gold
    g.font = `14px ${SANS}`
    g.textAlign = 'left'
    g.textBaseline = 'bottom'
    g.fillText('us, now', cx + 8, Y(yNow) - 4)

    // Curve labels near the top.
    const lab = (txt: string, x: number, y: number, col: string) => {
      g.fillStyle = col
      g.font = `13px ${MONO}`
      g.textAlign = 'left'
      g.textBaseline = 'middle'
      const tw = g.measureText(txt).width
      g.fillText(txt, Math.min(m.l + iw - tw - 4, Math.max(cx + 6, x + 6)), Math.max(m.t + 8, y))
    }
    const top = n - 1 - Math.floor(n * 0.08)
    lab('Hubble sphere', X(hub[top]!), Y(Ty[top]!), INK.grav)
    if (ev) lab('event horizon', X(ev[top]!), Y(Ty[top]!) + 14, INK.slow)
    const pi = Math.min(n - 1, Math.floor(cn * 0.92))
    lab('particle horizon', X(part[pi]!), Y(Ty[pi]!), INK.gold)
    const ci = cn - 1 - Math.floor(cn * 0.12)
    lab('past light cone', X(cone[ci]!), Y(Ty[ci]!), INK.light)

    // Hover readout.
    if (hover !== null) {
      const yy = Math.max(0, Math.min(yMax, ((m.t + ih - hover) / ih) * yMax))
      g.strokeStyle = 'rgba(255,255,255,0.25)'
      g.beginPath()
      g.moveTo(m.l, Y(yy))
      g.lineTo(m.l + iw, Y(yy))
      g.stroke()
      let i = 0
      while (i < n - 1 && Ty[i + 1]! < yy) i++
      if (hud.current)
        hud.current.textContent = `a ${fix(D.a[i]!, 3)}  t ${fix(D.t_gyr[i]!, 2)} Gyr\nHubble ${fix(hub[i]!, 2)} Gly\nparticle ${fix(part[i]!, 2)} Gly${ev ? `\nevent ${fix(ev[i]!, 2)} Gly` : ''}`
    } else if (hud.current) {
      const i = cn - 1
      hud.current.textContent = `now: age ${fix(D.age_now_gyr, 2)} Gyr\nHubble ${fix(hub[i]!, 2)} Gly\nparticle ${fix(part[i]!, 2)} Gly${ev ? `\nevent ${fix(ev[i]!, 2)} Gly` : '\nno event horizon'}`
    }
    g.restore()

    // Axis titles.
    g.fillStyle = INK.muted
    g.font = `14px ${SANS}`
    g.textAlign = 'center'
    g.textBaseline = 'bottom'
    g.fillText(proper ? 'proper distance, Gly' : 'comoving distance, Gly', cx, H - 2)
    g.save()
    g.translate(12, m.t + ih / 2)
    g.rotate(-Math.PI / 2)
    g.textBaseline = 'middle'
    g.fillText(conformal ? 'conformal time, Gyr' : 'cosmic time, Gyr', 0, 0)
    g.restore()
  })

  return (
    <div
      className={bare ? 'gx-fill' : 'stage'}
      ref={ref}
      style={bare ? undefined : { height: 'min(110vw, 560px)' }}
      role="img"
      aria-label="Spacetime diagram of the expanding universe with our past light cone, the Hubble sphere and the horizons"
      onPointerMove={(e) => setHover(e.clientY - e.currentTarget.getBoundingClientRect().top)}
      onPointerLeave={() => setHover(null)}
    >
      <canvas ref={canvas} />
      <div className={bare ? 'gx-cone-hud' : 'hud'} ref={hud} style={bare ? undefined : { whiteSpace: 'pre', left: 56, right: 'auto', top: 26, background: 'rgba(5,7,11,0.72)', padding: '4px 8px', borderRadius: 6 }} />
    </div>
  )
}

function niceStep(raw: number) {
  const p = 10 ** Math.floor(Math.log10(raw))
  const r = raw / p
  return (r < 1.5 ? 1 : r < 3 ? 2 : r < 7 ? 5 : 10) * p
}

function mirrorStroke(g: CanvasRenderingContext2D, n: number, x: (i: number) => number, y: (i: number) => number, cx: number) {
  for (const s of [1, -1]) {
    g.beginPath()
    for (let i = 0; i < n; i++) {
      const px = s > 0 ? x(i) : 2 * cx - x(i)
      if (i) g.lineTo(px, y(i))
      else g.moveTo(px, y(i))
    }
    g.stroke()
  }
}

function mirrorFill(g: CanvasRenderingContext2D, n: number, x: (i: number) => number, y: (i: number) => number, cx: number) {
  g.beginPath()
  for (let i = 0; i < n; i++) (i ? g.lineTo : g.moveTo).call(g, x(i), y(i))
  for (let i = n - 1; i >= 0; i--) g.lineTo(2 * cx - x(i), y(i))
  g.closePath()
  g.fill()
}

function dot(g: CanvasRenderingContext2D, x: number, y: number, col: string, r: number, glow?: string) {
  if (glow) {
    g.shadowColor = glow
    g.shadowBlur = 14
  }
  g.fillStyle = col
  g.beginPath()
  g.arc(x, y, r, 0, Math.PI * 2)
  g.fill()
  g.shadowBlur = 0
}

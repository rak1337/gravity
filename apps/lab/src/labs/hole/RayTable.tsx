// The ray table: the equatorial plane of a spinning hole seen from above, in Kerr–Schild x and y.
// You press to place a source, drag to aim and let go to fire. Every path is the engine's (kerr.rays),
// followed through the horizon to the inner horizon, where the exact solution stops being a prediction.
// This file only draws: geometry it is handed, paths it is handed.

import { useEffect, useRef, useState } from 'react'
import type { ResultOf } from '@gravity/engine'
import { fit, reducedMotion, useFrame, useLatest, useSize } from '../../lib/hooks.ts'

export type Tool = 'beam' | 'flash' | 'rock'
export type Rays = ResultOf<'kerr.rays'>
/** A source and the way it points: position in M, direction in degrees from +x, drag length in M. */
export interface Aim {
  x: number
  y: number
  dir: number
  len: number
}
/** The hole's landmarks from kerr.properties, as radii in M (Boyer–Lindquist r). */
export interface Marks {
  a: number
  rp: number
  rm: number
  ergo: number
  pro: number
  retro: number
}

type Rgb = readonly [number, number, number]
const PAPER: Rgb = [239, 233, 221]
const ICE: Rgb = [168, 212, 255]
const EMBER: Rgb = [255, 146, 84]
const CORAL: Rgb = [255, 108, 112]
const INK: Rgb = [214, 205, 188]
const rgba = (c: Rgb, a: number) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`
const mix = (p: Rgb, q: Rgb, t: number): Rgb => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]
/** Where a Boyer–Lindquist radius r lands in the Kerr–Schild picture. */
const drawn = (r: number, a: number) => Math.sqrt(r * r + a * a)

const SPAN = 17 // M from the centre to the nearest edge at zoom 1
const SPEED = 15 // drawn M per second along a path
const KEEP = 4 // volleys kept on the table
const LABEL = '"Literata Variable", Georgia, serif'
const MONO = '"Literata Variable", Georgia, serif'

/** The [x, y, dir] launches for a tool, leaving out any that would start inside the horizon. */
export function launches(tool: Tool, aim: Aim, m: Pick<Marks, 'a' | 'rp'>): [number, number, number][] {
  const ok = ([x, y]: [number, number, number]) => x * x + y * y - m.a * m.a > (m.rp * 1.06) ** 2
  const d = (aim.dir * Math.PI) / 180
  if (tool === 'flash') return Array.from({ length: 24 }, (_, i) => [aim.x, aim.y, aim.dir + i * 15] as [number, number, number]).filter(ok)
  if (tool === 'rock') return ([[aim.x, aim.y, aim.dir]] as [number, number, number][]).filter(ok)
  // A parallel beam, 13 rays a mass apart, centred on the press and square to the aim.
  const out: [number, number, number][] = []
  for (let i = -6; i <= 6; i++) out.push([aim.x - Math.sin(d) * i, aim.y + Math.cos(d) * i, aim.dir])
  return out.filter(ok)
}
/** A thrown body's launch speed (fraction of c) from how far you drag: a tap drops it from rest. */
export const throwSpeed = (len: number) => Math.min(0.95, 0.95 * (1 - Math.exp(-len / 9)))

interface Volley {
  data: Rays
  born: number
  /** Cumulative drawn length along each ray, and the colour at each sample. */
  run: Float32Array[]
  ink: string[][]
}

function prepare(data: Rays, born: number): Volley {
  const run: Float32Array[] = []
  const ink: string[][] = []
  for (const ray of data.rays) {
    const n = ray.x.length
    const s = new Float32Array(n)
    for (let i = 1; i < n; i++) s[i] = s[i - 1]! + Math.hypot(ray.x[i]! - ray.x[i - 1]!, ray.y[i]! - ray.y[i - 1]!)
    run.push(s)
    const e0 = ray.zamo_energy[0] ?? 1
    ink.push(
      ray.zamo_energy.map((e) => {
        if (e === null) return rgba(CORAL, 1)
        // The shift a local observer would measure, against the launch: blue as it gains, ember as it loses.
        const l = Math.round(Math.log(e / e0) * 14) / 14 // in steps, so runs of one colour draw as one stroke
        return rgba(l >= 0 ? mix(PAPER, ICE, Math.min(1, l / 1.4)) : mix(PAPER, EMBER, Math.min(1, -l / 0.9)), 1)
      }),
    )
  }
  return { data, born, run, ink }
}

export function RayTable(p: {
  tool: Tool
  marks: Marks | null
  /** The latest fired volley, once the engine has traced it; a new `nonce` re-fires the same one. */
  volley: { data: Rays; nonce: number } | null
  /** Paths for the shot being aimed, drawn faint. */
  preview: Rays | null
  onAim: (a: Aim | null) => void
  onFire: (a: Aim) => void
  /** Where the hole sits on screen, as a shift of the centre in px: [right, down]. */
  shift: [number, number]
}) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const st = useLatest({ ...p, size })
  const volleys = useRef<Volley[]>([])
  const clock = useRef(0)
  const view = useRef({ zoom: 1, px: 0, py: 0 }) // px, py: the world point at the centre
  const aim = useRef<Aim | null>(null)
  const pointers = useRef(new Map<number, [number, number]>())
  const pinch = useRef<{ d: number; mid: [number, number] } | null>(null)
  const [touched, setTouched] = useState(false)
  const still = reducedMotion()

  useEffect(() => {
    const v = p.volley
    if (!v) return
    const list = volleys.current
    // A new spin makes the old paths wrong for the hole now drawn: start again.
    const kept = list.filter((x) => Math.abs(x.data.spin - v.data.spin) < 1e-9).slice(-(KEEP - 1))
    volleys.current = [...kept, prepare(v.data, clock.current)]
  }, [p.volley])

  // ── the mapping between the table (M, y up) and the screen (px, y down) ──
  const scale = () => {
    const { w, h } = st.current.size
    return (Math.min(w - Math.abs(st.current.shift[0]) * 2, h) / 2 / SPAN) * view.current.zoom
  }
  const centre = (): [number, number] => {
    const { w, h } = st.current.size
    return [w / 2 + st.current.shift[0], h / 2 + st.current.shift[1]]
  }
  const toWorld = (sx: number, sy: number): [number, number] => {
    const k = scale()
    const [cx, cy] = centre()
    return [view.current.px + (sx - cx) / k, view.current.py - (sy - cy) / k]
  }
  /** Zoom by f keeping the world point under (sx, sy) where it is. */
  const zoomAt = (f: number, sx: number, sy: number) => {
    const v = view.current
    const [wx, wy] = toWorld(sx, sy)
    v.zoom = Math.max(0.35, Math.min(40, v.zoom * f))
    const k = scale()
    const [cx, cy] = centre()
    v.px = wx - (sx - cx) / k
    v.py = wy + (sy - cy) / k
    setTouched(true)
  }

  useFrame((_t, dt) => {
    const c = canvas.current
    const s = st.current
    if (!c || !s.size.w) return
    clock.current += still ? 60 : dt
    const now = clock.current
    const { w, h } = s.size
    const g = fit(c, w, h)
    g.clearRect(0, 0, w, h)
    const k = scale()
    const [cx, cy] = centre()
    const v = view.current
    const X = (x: number) => cx + (x - v.px) * k
    const Y = (y: number) => cy - (y - v.py) * k
    const ox = X(0)
    const oy = Y(0)
    const m = s.marks
    const a = m?.a ?? 0

    // ── the table: rings of constant r, labelled like a chart ──
    g.lineWidth = 1
    g.font = `11px ${MONO}`
    g.textBaseline = 'middle'
    g.textAlign = 'left'
    const far = Math.hypot(w, h) / k
    for (const r of [5, 10, 20, 40, 80, 160]) {
      if (r > far + Math.hypot(v.px, v.py)) break
      const R = drawn(r, a) * k
      if (R < 30) continue
      g.strokeStyle = rgba(INK, r === 10 || r === 40 ? 0.1 : 0.06)
      g.beginPath()
      g.arc(ox, oy, R, 0, Math.PI * 2)
      g.stroke()
      const t = -Math.PI / 2 - 0.5
      g.fillStyle = rgba(INK, 0.32)
      g.fillText(`${r} M`, ox + Math.cos(t) * R + 4, oy + Math.sin(t) * R - 6)
    }
    // A cross through the centre, very faint, so a beam's offset from it reads.
    g.strokeStyle = rgba(INK, 0.05)
    g.beginPath()
    g.moveTo(0, oy)
    g.lineTo(w, oy)
    g.moveTo(ox, 0)
    g.lineTo(ox, h)
    g.stroke()

    if (m) {
      const RH = drawn(m.rp, a) * k
      const RI = drawn(m.rm, a) * k
      const RE = drawn(m.ergo, a) * k
      // The ergosphere: inside it nothing can stay still against the spin.
      if (a > 0.05) {
        const grd = g.createRadialGradient(ox, oy, RH, ox, oy, RE)
        grd.addColorStop(0, rgba(ICE, 0.07))
        grd.addColorStop(1, rgba(ICE, 0.015))
        g.fillStyle = grd
        g.beginPath()
        g.arc(ox, oy, RE, 0, Math.PI * 2)
        g.arc(ox, oy, RH, 0, Math.PI * 2, true)
        g.fill()
        g.setLineDash([1, 4])
        g.strokeStyle = rgba(ICE, 0.35)
        g.beginPath()
        g.arc(ox, oy, RE, 0, Math.PI * 2)
        g.stroke()
        g.setLineDash([])
        // Which way it turns: an arc with a head, just outside.
        const R = RE + Math.max(10, k * 0.6)
        const t0 = -0.25
        const t1 = t0 - 0.9 // anticlockwise on screen: the hole turns the way φ grows
        g.strokeStyle = rgba(ICE, 0.55)
        g.lineWidth = 1.4
        g.beginPath()
        g.arc(ox, oy, R, t0, t1, true)
        g.stroke()
        const hx = ox + Math.cos(t1) * R
        const hy = oy + Math.sin(t1) * R
        const tx = Math.sin(t1)
        const ty = -Math.cos(t1)
        g.beginPath()
        g.moveTo(hx - tx * 7 + Math.cos(t1) * 4, hy - ty * 7 + Math.sin(t1) * 4)
        g.lineTo(hx, hy)
        g.lineTo(hx - tx * 7 - Math.cos(t1) * 4, hy - ty * 7 - Math.sin(t1) * 4)
        g.stroke()
        g.lineWidth = 1
      }
      // The photon orbits: light can circle here, once, unstably.
      g.setLineDash([5, 6])
      for (const [r, al] of [
        [m.pro, 0.42],
        [m.retro, 0.3],
      ] as const) {
        g.strokeStyle = rgba(PAPER, al)
        g.beginPath()
        g.arc(ox, oy, drawn(r, a) * k, 0, Math.PI * 2)
        g.stroke()
      }
      g.setLineDash([])

      // Inside the horizon: a warm dark, where r is a time and not a place.
      const inside = g.createRadialGradient(ox, oy, 0, ox, oy, RH)
      inside.addColorStop(0, 'rgba(8,4,6,0.98)')
      inside.addColorStop(0.7, 'rgba(22,8,10,0.96)')
      inside.addColorStop(1, 'rgba(58,18,20,0.92)')
      g.fillStyle = inside
      g.beginPath()
      g.arc(ox, oy, RH, 0, Math.PI * 2)
      g.fill()
      // The horizon's rim.
      const rim = g.createRadialGradient(ox, oy, RH, ox, oy, RH + Math.max(14, RH * 0.5))
      rim.addColorStop(0, rgba(EMBER, 0.28))
      rim.addColorStop(1, rgba(EMBER, 0))
      g.fillStyle = rim
      g.beginPath()
      g.arc(ox, oy, RH + Math.max(14, RH * 0.5), 0, Math.PI * 2)
      g.arc(ox, oy, RH, 0, Math.PI * 2, true)
      g.fill()
      g.strokeStyle = rgba(EMBER, 0.85)
      g.lineWidth = 1.3
      g.beginPath()
      g.arc(ox, oy, RH, 0, Math.PI * 2)
      g.stroke()
      g.lineWidth = 1
      // Where the exact solution stops: the inner horizon, or the singularity without spin.
      if (m.rm > 1e-6) {
        g.setLineDash([2, 3])
        g.strokeStyle = rgba(CORAL, 0.75)
        g.beginPath()
        g.arc(ox, oy, RI, 0, Math.PI * 2)
        g.stroke()
        g.setLineDash([])
      } else {
        g.strokeStyle = rgba(CORAL, 0.8)
        g.beginPath()
        g.moveTo(ox - 4, oy - 4)
        g.lineTo(ox + 4, oy + 4)
        g.moveTo(ox + 4, oy - 4)
        g.lineTo(ox - 4, oy + 4)
        g.stroke()
      }

      // ── callouts, each with a leader line, shown when there is room ──
      const callout = (ang: number, R: number, label: string, ink: Rgb, out = 34) => {
        const text = label
        const ex = ox + Math.cos(ang) * R
        const ey = oy - Math.sin(ang) * R
        const lx = ox + Math.cos(ang) * (R + out)
        const ly = oy - Math.sin(ang) * (R + out)
        const tw = g.measureText(text).width
        // Point the label the way it fits on the screen.
        const right = Math.cos(ang) >= 0 ? lx + 19 + tw < w - 8 : lx - 19 - tw < 8
        const tx = lx + (right ? 14 : -14)
        g.strokeStyle = rgba(ink, 0.45)
        g.beginPath()
        g.moveTo(ex, ey)
        g.lineTo(lx, ly)
        g.lineTo(tx, ly)
        g.stroke()
        g.fillStyle = rgba(ink, 0.9)
        g.beginPath()
        g.arc(ex, ey, 1.8, 0, Math.PI * 2)
        g.fill()
        g.textAlign = right ? 'left' : 'right'
        g.fillText(text, tx + (right ? 5 : -5), ly)
      }
      g.font = `italic 500 14px ${LABEL}`
      g.letterSpacing = '0px'
      if (RH > 14) callout(2.35, RH, 'event horizon', EMBER, Math.max(30, RH * 0.6))
      const RP = drawn(m.pro, a) * k
      const RR = drawn(m.retro, a) * k
      const both = a > 0.05 && RR > RP + 26 && RP - RH > 18
      if (both) {
        callout(0.62, RP, 'light can circle here, with the spin', PAPER)
        callout(-0.5, RR, 'and here, against it', PAPER, 26)
      } else if (RR - RH > 18) callout(-0.5, RR, 'light can circle here', PAPER, 26)
      if (a > 0.05 && RE - RH > 16) callout(-2.5, RE, 'ergosphere: nothing stands still', ICE, Math.max(40, RH * 0.9))
      if (RH > 110) {
        g.textAlign = 'center'
        g.fillStyle = rgba(CORAL, 0.8)
        g.letterSpacing = '0px'
        g.font = `italic 650 ${Math.min(26, RH / 9)}px ${LABEL}`
        // Between the horizons, but never off the screen.
        const mid = Math.min((RH + RI) / 2, oy - 90, h - oy - 90)
        g.fillText('inside, r is a time, not a place', ox, oy - mid - 4)
        g.font = `italic 500 ${Math.min(19, RH / 12)}px ${LABEL}`
        g.fillStyle = rgba(CORAL, 0.6)
        g.fillText('every path, light too, moves to smaller r', ox, oy - mid + Math.min(24, RH / 9))
        if (m.rm > 1e-6 && RI > 50) {
          g.font = `italic 500 ${Math.min(19, RI / 6)}px ${LABEL}`
          g.fillStyle = rgba(CORAL, 0.75)
          g.fillText('inner horizon: the map ends here', ox, oy + RI * 0.5)
        }
      }
      g.letterSpacing = '0px'
    }

    // ── the volleys ──
    const vs = volleys.current
    g.lineCap = 'round'
    g.lineJoin = 'round'
    vs.forEach((vol, vi) => {
      const age = vs.length - 1 - vi
      const fade = age === 0 ? 1 : 0.55 ** age
      const head = (now - vol.born) * SPEED
      vol.data.rays.forEach((ray, ri) => {
        const run = vol.run[ri]!
        const ink = vol.ink[ri]!
        const n = ray.x.length
        const total = run[n - 1]!
        const hs = Math.min(head, total)
        // The trace behind the head, coloured by the shift; dashed and coral once inside.
        let i = 1
        g.lineWidth = age === 0 ? 1.5 : 1
        while (i < n && run[i - 1]! < hs) {
          const colour = ink[i]!
          const inside = ray.zamo_energy[i] === null
          g.strokeStyle = colour
          g.globalAlpha = fade * (inside ? 0.95 : 0.7)
          g.setLineDash(inside ? [3, 3] : [])
          g.beginPath()
          g.moveTo(X(ray.x[i - 1]!), Y(ray.y[i - 1]!))
          while (i < n && run[i - 1]! < hs && ink[i] === colour && (ray.zamo_energy[i] === null) === inside) {
            g.lineTo(X(ray.x[i]!), Y(ray.y[i]!))
            i++
          }
          g.stroke()
        }
        g.setLineDash([])
        g.globalAlpha = 1
        // The head: a glowing comet while it travels, a small mark where it stops.
        let j = 0
        while (j < n - 1 && run[j + 1]! < hs) j++
        const u = j < n - 1 ? (hs - run[j]!) / Math.max(1e-9, run[j + 1]! - run[j]!) : 0
        const hx = X(ray.x[j]! + (ray.x[Math.min(n - 1, j + 1)]! - ray.x[j]!) * u)
        const hy = Y(ray.y[j]! + (ray.y[Math.min(n - 1, j + 1)]! - ray.y[j]!) * u)
        if (head < total && age === 0) {
          const glow = g.createRadialGradient(hx, hy, 0, hx, hy, 12)
          glow.addColorStop(0, ink[j]!.replace(',1)', ',0.95)'))
          glow.addColorStop(1, ink[j]!.replace(',1)', ',0)'))
          g.fillStyle = glow
          g.beginPath()
          g.arc(hx, hy, 12, 0, Math.PI * 2)
          g.fill()
          g.fillStyle = '#fff'
          g.beginPath()
          g.arc(hx, hy, s.tool === 'rock' || vol.data.body === 'matter' ? 3.2 : 2, 0, Math.PI * 2)
          g.fill()
        } else if (head >= total && ray.fate !== 'escaped') {
          g.fillStyle = rgba(CORAL, fade)
          g.beginPath()
          g.arc(hx, hy, 2.4, 0, Math.PI * 2)
          g.fill()
        }
      })
    })
    g.globalAlpha = 1

    // ── the shot being aimed ──
    const A = aim.current
    if (A) {
      const P = s.preview
      if (P) {
        g.lineWidth = 1
        g.setLineDash([2, 4])
        g.strokeStyle = rgba(PAPER, 0.42)
        for (const ray of P.rays) {
          g.beginPath()
          ray.x.forEach((x, i) => (i ? g.lineTo(X(x), Y(ray.y[i]!)) : g.moveTo(X(x), Y(ray.y[i]!))))
          g.stroke()
        }
        g.setLineDash([])
      }
      const sx = X(A.x)
      const sy = Y(A.y)
      const d = (A.dir * Math.PI) / 180
      g.strokeStyle = rgba(PAPER, 0.9)
      g.fillStyle = rgba(PAPER, 0.9)
      g.lineWidth = 1.4
      g.beginPath()
      g.arc(sx, sy, 5, 0, Math.PI * 2)
      g.stroke()
      if (s.tool !== 'flash') {
        const L = 34
        const ex = sx + Math.cos(d) * L
        const ey = sy - Math.sin(d) * L
        g.beginPath()
        g.moveTo(sx + Math.cos(d) * 8, sy - Math.sin(d) * 8)
        g.lineTo(ex, ey)
        g.stroke()
        g.beginPath()
        g.moveTo(ex, ey)
        g.lineTo(ex - Math.cos(d - 0.4) * 8, ey + Math.sin(d - 0.4) * 8)
        g.lineTo(ex - Math.cos(d + 0.4) * 8, ey + Math.sin(d + 0.4) * 8)
        g.closePath()
        g.fill()
      }
      if (s.tool === 'rock') {
        g.font = `13px ${MONO}`
        g.textAlign = 'left'
        g.fillStyle = rgba(PAPER, 0.8)
        g.fillText(`${throwSpeed(A.len).toFixed(2)} c`, sx + 10, sy + 16)
      }
      g.lineWidth = 1
    }
  })

  // ── input ──
  const press = useRef<[number, number] | null>(null)
  const local = (e: { clientX: number; clientY: number }, el: Element): [number, number] => {
    const b = el.getBoundingClientRect()
    return [e.clientX - b.left, e.clientY - b.top]
  }
  const aimFrom = (sx: number, sy: number) => {
    const p0 = press.current
    const m = st.current.marks
    if (!p0 || !m) return
    const [x, y] = toWorld(p0[0], p0[1])
    const [x1, y1] = toWorld(sx, sy)
    const dx = x1 - x
    const dy = y1 - y
    const dragged = Math.hypot(sx - p0[0], sy - p0[1]) > 8
    // A tap points at the hole.
    const dir = dragged ? (Math.atan2(dy, dx) * 180) / Math.PI : (Math.atan2(-y, -x) * 180) / Math.PI
    aim.current = { x, y, dir, len: dragged ? Math.hypot(dx, dy) : 0 }
    st.current.onAim(aim.current)
  }
  const endAim = (fire: boolean) => {
    const a = aim.current
    aim.current = null
    press.current = null
    st.current.onAim(null)
    if (fire && a) st.current.onFire(a)
  }

  return (
    <div
      className="gx-rays"
      ref={ref}
      tabIndex={0}
      role="application"
      aria-label="The plane of a spinning black hole seen from above. Press to place a source, drag to aim, let go to fire. Scroll to zoom."
      onWheel={(e) => {
        const [sx, sy] = local(e, e.currentTarget)
        zoomAt(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0016)), sx, sy)
      }}
      onDoubleClick={() => {
        view.current = { zoom: 1, px: 0, py: 0 }
      }}
      onKeyDown={(e) => {
        const { w, h } = st.current.size
        const [cx, cy] = [w / 2 + st.current.shift[0], h / 2 + st.current.shift[1]]
        if (e.key === '+' || e.key === '=') zoomAt(1.25, cx, cy)
        else if (e.key === '-' || e.key === '_') zoomAt(0.8, cx, cy)
        else if (e.key === '0') view.current = { zoom: 1, px: 0, py: 0 }
      }}
      onPointerDown={(e) => {
        const pt = local(e, e.currentTarget)
        pointers.current.set(e.pointerId, pt)
        e.currentTarget.setPointerCapture(e.pointerId)
        if (pointers.current.size >= 2) {
          endAim(false)
          return
        }
        if (e.button !== 0) return
        const m = st.current.marks
        const [x, y] = toWorld(pt[0], pt[1])
        if (!m || x * x + y * y - m.a * m.a < (m.rp * 1.06) ** 2) return // nothing starts inside
        press.current = pt
        aimFrom(pt[0], pt[1])
      }}
      onPointerMove={(e) => {
        const pts = pointers.current
        if (!pts.has(e.pointerId)) return
        const pt = local(e, e.currentTarget)
        pts.set(e.pointerId, pt)
        if (pts.size >= 2) {
          // Two fingers: pinch to zoom, move to pan.
          const [q1, q2] = [...pts.values()] as [[number, number], [number, number]]
          const d = Math.hypot(q1[0] - q2[0], q1[1] - q2[1])
          const mid: [number, number] = [(q1[0] + q2[0]) / 2, (q1[1] + q2[1]) / 2]
          const was = pinch.current
          if (was) {
            const k = scale()
            view.current.px -= (mid[0] - was.mid[0]) / k
            view.current.py += (mid[1] - was.mid[1]) / k
            zoomAt(d / was.d, mid[0], mid[1])
          }
          pinch.current = { d, mid }
          return
        }
        if (press.current) aimFrom(pt[0], pt[1])
      }}
      onPointerUp={(e) => {
        pointers.current.delete(e.pointerId)
        if (pointers.current.size < 2) pinch.current = null
        if (press.current) {
          endAim(true)
          setTouched(true)
        }
      }}
      onPointerCancel={(e) => {
        pointers.current.delete(e.pointerId)
        pinch.current = null
        endAim(false)
      }}
    >
      <canvas ref={canvas} />
      <p className="gx-hole-hint" data-gone={touched}>
        Press, drag to aim, let go to fire · scroll to zoom in to the horizon
      </p>
    </div>
  )
}

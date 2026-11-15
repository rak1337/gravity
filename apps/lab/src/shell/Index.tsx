// The landing: every lab as a small world on one map of the sky. Each planet carries the lab's living
// picture inside it and a moon on a tilted orbit. Arcs join labs that share mathematics, and a few
// comets wander along them. The map drifts slowly, and leans with the pointer so nearer planets move
// more. Nothing here is a result, so no number is shown.

import { useEffect, useMemo, useRef, useState } from 'react'
import { css, type Rgb } from '../glyphs.ts'
import { GLYPHS } from '../glyphs.ts'
import { fit, reducedMotion, useFrame, useSize } from '../lib/hooks.ts'
import { INKS } from './inks.ts'
import { EDGES, WORLDS } from './worlds.ts'
import { unlockAudio } from '../film/unlock.ts'

const TAU = Math.PI * 2
const SEEN = 'gravity:seen'
export const markSeen = (id: string) => {
  try {
    const s = new Set<string>(JSON.parse(localStorage.getItem(SEEN) ?? '[]'))
    s.add(id)
    localStorage.setItem(SEEN, JSON.stringify([...s]))
  } catch {
    /* storage may be unavailable */
  }
}
const seenSet = () => {
  try {
    return new Set<string>(JSON.parse(localStorage.getItem(SEEN) ?? '[]'))
  } catch {
    return new Set<string>()
  }
}

/** Where each lab sits on the map, from -1 to 1 across and down: motion on the left, gravity in the
 *  middle, horizons on the right, the universe along the bottom right, the workbench below. */
const SPOT: Record<string, readonly [number, number]> = {
  speed: [-0.84, -0.18],
  journey: [-0.62, 0.52],
  earth: [-0.36, -0.04],
  atlas: [-0.1, 0.62],
  gravity: [0.08, -0.6],
  hole: [0.44, -0.08],
  horizon: [0.84, -0.66],
  cosmos: [0.4, 0.7],
  frontiers: [0.88, 0.36],
  bench: [-0.36, 0.9],
}

/** Each planet's own tint, the colour its picture is mostly drawn in. */
const TINT: Record<string, Rgb> = {
  speed: INKS.cool,
  journey: INKS.warm,
  earth: INKS.cool,
  atlas: INKS.warm,
  gravity: INKS.mid,
  hole: INKS.warm,
  horizon: INKS.cool,
  cosmos: INKS.hot,
  frontiers: INKS.warm,
  bench: INKS.mid,
}

/** The film sits at the centre of the map, a little larger than the labs around it. */
const FILM: readonly [number, number] = [0.05, 0.02]

interface Placed {
  x: number
  y: number
  r: number
}

/** Every lab's place in pixels, and the film's after them. */
function place(w: number, h: number, top: number, foot: number): Placed[] {
  const portrait = h > w * 1.1
  const r = Math.max(22, Math.min(46, Math.min(w, h) * 0.052))
  const fh = Math.max(1, h - top - foot)
  const ax = w / 2 - r * (portrait ? 2.6 : 3.2)
  const ay = fh / 2 - r * 2.1
  const at = ([x, y]: readonly [number, number], k = 1) => {
    const [u, v] = portrait ? [y, x] : [x, y]
    return { x: w / 2 + u * ax, y: top + fh / 2 + v * ay, r: r * k }
  }
  return [...WORLDS.map((wd) => at(SPOT[wd.id] ?? [0, 0])), at(FILM, 1.3)]
}

export function Index({ onEnter }: { onEnter: (id: string, x: number, y: number) => void }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const [headRef, head] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const nodesRef = useRef<(HTMLElement | null)[]>([])
  const [hover, setHover] = useState<number | null>(null)
  const seen = useMemo(seenSet, [])
  const still = useMemo(reducedMotion, [])
  const pointer = useRef<[number, number]>([0, 0])
  const lean = useRef<[number, number]>([0, 0])
  const born = useRef(performance.now())
  const portrait = size.h > size.w * 1.1
  // Landscape: the map runs under the heading, whose corner the spots leave clear. Portrait: below it.
  const top = portrait ? (head.h || 120) + 24 : 40
  const nodes = useMemo(() => place(size.w, size.h, top, portrait ? 70 : 60), [size, top, portrait])
  const index = useMemo(() => new Map(WORLDS.map((w, i) => [w.id, i])), [])
  const edges = useMemo(() => EDGES.map(([a, b]) => [index.get(a)!, index.get(b)!] as const), [index])
  const comets = useRef(
    Array.from({ length: 4 }, (_, i) => ({ e: (i * 5) % EDGES.length, u: (i * 0.37) % 1, v: 0.05 + ((i * 0.031) % 0.06), dir: i % 2 ? 1 : -1 })),
  )

  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return
      pointer.current = [e.clientX / innerWidth - 0.5, e.clientY / innerHeight - 0.5]
    }
    addEventListener('pointermove', move, { passive: true })
    return () => removeEventListener('pointermove', move)
  }, [])

  // Where each planet is this frame: a slow drift, and a lean toward the pointer, more for nearer ones.
  const live = (i: number, t: number): [number, number] => {
    const n = nodes[i]
    if (!n) return [0, 0]
    const d = 0.4 + ((i * 37) % 10) / 16
    const [px, py] = lean.current
    const k = still ? 0 : 1
    return [n.x + (Math.sin(t * 0.19 + i * 1.7) * 6 - px * 16 * d) * k, n.y + (Math.cos(t * 0.15 + i * 2.3) * 6 - py * 16 * d) * k]
  }

  useFrame((t, dt) => {
    const c = canvas.current
    if (!c || !size.w) return
    const g = fit(c, size.w, size.h)
    g.clearRect(0, 0, size.w, size.h)
    const age = still ? 99 : (performance.now() - born.current) / 1000
    lean.current = [
      lean.current[0] + (pointer.current[0] - lean.current[0]) * Math.min(1, dt * 3),
      lean.current[1] + (pointer.current[1] - lean.current[1]) * Math.min(1, dt * 3),
    ]
    const pos = WORLDS.map((_, i) => live(i, t))
    pos.forEach(([x, y], i) => {
      const el = nodesRef.current[i]
      if (el) el.style.transform = `translate(${x}px, ${y}px)`
    })

    // Arcs: gently bowed, drawn in one after another when the map opens.
    const ctrl = (a: number, b: number): [number, number] => {
      const [x1, y1] = pos[a]!
      const [x2, y2] = pos[b]!
      return [(x1 + x2) / 2 - (y2 - y1) * 0.14, (y1 + y2) / 2 + (x2 - x1) * 0.14]
    }
    const at = (a: number, b: number, u: number): [number, number] => {
      const [x1, y1] = pos[a]!
      const [x2, y2] = pos[b]!
      const [cx, cy] = ctrl(a, b)
      const v = 1 - u
      return [v * v * x1 + 2 * v * u * cx + u * u * x2, v * v * y1 + 2 * v * u * cy + u * u * y2]
    }
    edges.forEach(([a, b], j) => {
      const grow = Math.max(0, Math.min(1, (age - 0.4 - j * 0.05) / 0.9))
      if (grow <= 0) return
      const lit = hover !== null && (a === hover || b === hover)
      const both = seen.has(WORLDS[a]!.id) && seen.has(WORLDS[b]!.id)
      g.strokeStyle = css(lit ? INKS.warm : INKS.mid, lit ? 0.55 : both ? 0.2 : 0.11)
      g.lineWidth = lit ? 1.4 : 1
      g.setLineDash(lit ? [] : [2, 5])
      g.beginPath()
      const steps = 28
      for (let s = 0; s <= steps * grow; s++) {
        const [x, y] = at(a, b, s / steps)
        if (s === 0) g.moveTo(x, y)
        else g.lineTo(x, y)
      }
      g.stroke()
      g.setLineDash([])
      if (lit && !still) {
        // Light travels out from the planet under the pointer toward its neighbours.
        for (let p = 0; p < 3; p++) {
          let u = (t * 0.55 + p / 3) % 1
          if (b === hover) u = 1 - u
          const [x, y] = at(a, b, u)
          g.fillStyle = css(INKS.warm, Math.sin(u * Math.PI) * 0.9)
          g.beginPath()
          g.arc(x, y, 2.2, 0, TAU)
          g.fill()
        }
      }
    })

    // Comets wander the arcs on their own, taking a new arc at each planet.
    if (!still && age > 1.6) {
      for (const cm of comets.current) {
        cm.u += cm.v * dt * cm.dir
        if (cm.u > 1 || cm.u < 0) {
          const [a, b] = edges[cm.e]!
          const end = cm.u > 1 ? b : a
          const next = edges.map((e, j) => [e, j] as const).filter(([e]) => e[0] === end || e[1] === end)
          const [e, j] = next[Math.floor(Math.random() * next.length)]!
          cm.e = j
          cm.dir = e[0] === end ? 1 : -1
          cm.u = cm.dir === 1 ? 0 : 1
        }
        const [a, b] = edges[cm.e]!
        for (let s = 0; s < 10; s++) {
          const u = cm.u - s * 0.011 * cm.dir
          if (u < 0 || u > 1) break
          const [x, y] = at(a, b, u)
          g.fillStyle = css(INKS.cool, (1 - s / 10) * 0.6)
          g.beginPath()
          g.arc(x, y, 1.7 - s * 0.12, 0, TAU)
          g.fill()
        }
      }
    }

    // Planets: a glow, a dark body lit from the upper left, the lab's picture inside, and a moon.
    pos.forEach(([x, y], i) => {
      const n = nodes[i]!
      const w = WORLDS[i]!
      const appear = Math.max(0, Math.min(1, (age - i * 0.06) / 0.7))
      if (appear <= 0) return
      const e = 1 - (1 - appear) ** 3
      const hot = hover === i
      const been = seen.has(w.id)
      const tint = TINT[w.id] ?? INKS.mid
      const r = n.r * (0.6 + 0.4 * e) * (hot ? 1.1 : 1)
      // The moon's orbit is tilted; the half behind the planet is drawn first.
      const tilt = -0.35 + ((i * 0.53) % 0.7)
      const ma = (still ? 1.1 + i : t * (0.35 + ((i * 7) % 5) * 0.06) + i * 1.3) % TAU
      const mr = r * 1.55
      const mx = Math.cos(ma) * mr
      const my = Math.sin(ma) * mr * 0.32
      const moon = (front: boolean) => {
        if (front !== Math.sin(ma) > 0) return
        const cx = x + mx * Math.cos(tilt) - my * Math.sin(tilt)
        const cy = y + mx * Math.sin(tilt) + my * Math.cos(tilt)
        g.fillStyle = css(INKS.mid, (front ? 0.85 : 0.35) * e)
        g.beginPath()
        g.arc(cx, cy, Math.max(1.6, r * 0.07), 0, TAU)
        g.fill()
      }
      g.save()
      g.translate(x, y)
      g.rotate(tilt)
      g.strokeStyle = css(INKS.mid, (hot ? 0.28 : 0.1) * e)
      g.lineWidth = 1
      g.beginPath()
      g.ellipse(0, 0, mr, mr * 0.32, 0, Math.PI, TAU)
      g.stroke()
      g.restore()
      moon(false)

      g.save()
      g.translate(x, y)
      g.globalAlpha = e
      const halo = g.createRadialGradient(0, 0, r * 0.6, 0, 0, r * 2.4)
      halo.addColorStop(0, css(tint, hot ? 0.22 : been ? 0.12 : 0.07))
      halo.addColorStop(1, css(tint, 0))
      g.fillStyle = halo
      g.beginPath()
      g.arc(0, 0, r * 2.4, 0, TAU)
      g.fill()
      const body = g.createRadialGradient(-r * 0.45, -r * 0.5, r * 0.1, 0, 0, r)
      body.addColorStop(0, 'rgb(26, 28, 40)')
      body.addColorStop(1, 'rgb(3, 3, 7)')
      g.fillStyle = body
      g.beginPath()
      g.arc(0, 0, r, 0, TAU)
      g.fill()
      g.strokeStyle = css(hot ? INKS.warm : tint, hot ? 0.9 : been ? 0.5 : 0.28)
      g.lineWidth = hot ? 1.6 : 1
      g.stroke()
      g.beginPath()
      g.arc(0, 0, r - 2, 0, TAU)
      g.clip()
      g.globalAlpha = e * (been || hot ? 1 : 0.62)
      GLYPHS[w.id]?.(g, still ? 1.3 : t * (hot ? 1.8 : 0.8) + i, r * 0.8, INKS)
      g.restore()

      g.save()
      g.translate(x, y)
      g.rotate(tilt)
      g.strokeStyle = css(INKS.mid, (hot ? 0.28 : 0.1) * e)
      g.beginPath()
      g.ellipse(0, 0, mr, mr * 0.32, 0, 0, Math.PI)
      g.stroke()
      g.restore()
      moon(true)
    })

    const fi = nodes.length - 1
    const fn = nodes[fi]
    if (fn) {
      const [fx, fy] = live(fi, t)
      const fe = nodesRef.current[fi]
      if (fe) fe.style.transform = `translate(${fx}px, ${fy}px)`
      const appear = Math.max(0, Math.min(1, (age - 0.2) / 1.1))
      if (appear > 0) spacetime(g, fx, fy, fn.r * (0.6 + 0.4 * (1 - (1 - appear) ** 3)) * (hover === fi ? 1.08 : 1), still ? 1.3 : t, appear, hover === fi)
    }
  }, size.w > 0)

  const enter = (i: number) => {
    const el = nodesRef.current[i]
    const r = el?.getBoundingClientRect()
    onEnter(WORLDS[i]!.id, r ? r.left + r.width / 2 : innerWidth / 2, r ? r.top + r.height / 2 : innerHeight / 2)
  }
  const wander = () => {
    const pool = WORLDS.map((w, i) => [w, i] as const).filter(([w]) => !seen.has(w.id))
    const from = pool.length ? pool : WORLDS.map((w, i) => [w, i] as const)
    enter(from[Math.floor(Math.random() * from.length)]![1])
  }

  return (
    <div className="gx-map" ref={ref}>
      <canvas ref={canvas} className="gx-map-canvas" aria-hidden style={{ width: size.w, height: size.h }} />
      <div className="gx-map-head" ref={headRef}>
        <h1 className="gx-index-title">How fast does time go?</h1>
        <p className="gx-index-sub">
          It depends where your clock sits and how it moves. Each world on this map is a lab worked out by the same physics engine, and
          every number in it says how it was worked out.
        </p>
      </div>
      <nav className="gx-map-nodes" aria-label="Labs">
        {WORLDS.map((w, i) => (
          <button
            key={w.id}
            type="button"
            ref={(el) => {
              nodesRef.current[i] = el
            }}
            className="gx-node"
            data-seen={seen.has(w.id) || undefined}
            data-side={(SPOT[w.id]?.[0] ?? 0) > 0.6 ? 'left' : (SPOT[w.id]?.[0] ?? 0) < -0.6 ? 'right' : undefined}
            style={{ '--r': `${nodes[i]?.r ?? 30}px`, '--i': i } as React.CSSProperties}
            onPointerEnter={() => setHover(i)}
            onPointerLeave={() => setHover(null)}
            onFocus={() => setHover(i)}
            onBlur={() => setHover(null)}
            onClick={() => enter(i)}
          >
            <span className="gx-node-name">{w.name}</span>
            <span className="gx-node-blurb">{w.blurb}</span>
          </button>
        ))}
        <a
          href="#/spacetime"
          ref={(el) => {
            nodesRef.current[WORLDS.length] = el
          }}
          className="gx-node gx-node-film"
          aria-label="Spacetime: six minutes through space, time, gravity and time dilation, with sound"
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
            // Inside the click, so the browser lets the sound start and the screen fill.
            unlockAudio()
            void document.documentElement.requestFullscreen?.().catch(() => {})
          }}
          style={{ '--r': `${nodes[WORLDS.length]?.r ?? 40}px`, '--i': 0 } as React.CSSProperties}
          onPointerEnter={() => setHover(WORLDS.length)}
          onPointerLeave={() => setHover(null)}
          onFocus={() => setHover(WORLDS.length)}
          onBlur={() => setHover(null)}
        >
          <span className="gx-node-name">Spacetime</span>
        </a>
      </nav>
      <button type="button" className="gx-index-pick" onClick={wander}>
        {seen.size ? 'Take me somewhere new' : 'Take me somewhere'}
      </button>
    </div>
  )
}

/** The film's world: a warm star at the bottom of a gravity well, the grid of spacetime bending down
 *  into it, and a point of light circling the well. */
function spacetime(g: CanvasRenderingContext2D, x: number, y: number, r: number, t: number, k: number, hot: boolean) {
  const GOLD = INKS.warm
  g.save()
  g.translate(x, y)
  g.globalAlpha = k
  const halo = g.createRadialGradient(0, 0, r * 0.5, 0, 0, r * 3.2)
  halo.addColorStop(0, css(GOLD, hot ? 0.3 : 0.18 + Math.sin(t * 0.9) * 0.03))
  halo.addColorStop(1, css(GOLD, 0))
  g.fillStyle = halo
  g.beginPath()
  g.arc(0, 0, r * 3.2, 0, TAU)
  g.fill()
  const body = g.createRadialGradient(-r * 0.4, -r * 0.45, r * 0.1, 0, 0, r)
  body.addColorStop(0, 'rgb(30, 26, 22)')
  body.addColorStop(1, 'rgb(4, 3, 6)')
  g.fillStyle = body
  g.beginPath()
  g.arc(0, 0, r, 0, TAU)
  g.fill()
  g.strokeStyle = css(GOLD, hot ? 0.95 : 0.6)
  g.lineWidth = hot ? 1.8 : 1.2
  g.stroke()

  g.save()
  g.beginPath()
  g.arc(0, 0, r - 2, 0, TAU)
  g.clip()
  // The well seen from above and to one side: rings that crowd and sink toward the centre.
  const tilt = 0.42
  for (let i = 1; i <= 7; i++) {
    const q = i / 7
    const rr = r * 1.05 * q ** 1.5
    const sink = r * 0.34 * (1 - q) ** 2
    g.strokeStyle = css(INKS.mid, 0.14 + (1 - q) * 0.2)
    g.lineWidth = 1
    g.beginPath()
    g.ellipse(0, sink, rr, rr * tilt, 0, 0, TAU)
    g.stroke()
  }
  for (let j = 0; j < 12; j++) {
    const a = (j / 12) * TAU + t * 0.05
    g.strokeStyle = css(INKS.mid, 0.12)
    g.beginPath()
    for (let s = 0; s <= 10; s++) {
      const q = 0.12 + (s / 10) * 0.95
      const rr = r * 1.05 * q ** 1.5
      const px = Math.cos(a) * rr
      const py = Math.sin(a) * rr * tilt + r * 0.34 * (1 - q) ** 2
      if (s === 0) g.moveTo(px, py)
      else g.lineTo(px, py)
    }
    g.stroke()
  }
  // A point of light in orbit, low in the well.
  const oa = t * 0.9
  const orr = r * 0.52
  const ox = Math.cos(oa) * orr
  const oy = Math.sin(oa) * orr * tilt + r * 0.08
  const dot = g.createRadialGradient(ox, oy, 0, ox, oy, 6)
  dot.addColorStop(0, css(INKS.cool, 0.95))
  dot.addColorStop(1, css(INKS.cool, 0))
  g.fillStyle = dot
  g.fillRect(ox - 6, oy - 6, 12, 12)
  // The star at the bottom.
  const core = g.createRadialGradient(0, r * 0.3, 0, 0, r * 0.3, r * 0.5)
  core.addColorStop(0, css(GOLD, 0.85))
  core.addColorStop(0.3, css(GOLD, 0.25))
  core.addColorStop(1, css(GOLD, 0))
  g.fillStyle = core
  g.fillRect(-r, -r * 0.2, r * 2, r)
  g.restore()

  g.restore()
}

// The landing: every lab as a small world on one map of the sky. Each planet carries the lab's living
// picture inside it and a moon on a tilted orbit. Arcs join labs that share mathematics, and a few
// comets wander along them. The map drifts slowly, and leans with the pointer so nearer planets move
// more. Nothing here is a result, so no number is shown.

import { useEffect, useMemo, useRef, useState } from 'react'
import { css, type Rgb } from '../glyphs.ts'
import { GLYPHS } from '../glyphs.ts'
import { fit, reducedMotion, useFrame, useSize } from '../lib/hooks.ts'
import { INKS } from './inks.ts'
import { COLD, DUSK, FIRE, PRINT, inkHalo, inkOrb, inkSpark } from '../lib/ink2d.ts'
import { EDGES, WORLDS } from './worlds.ts'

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
  speed: PRINT.azure,
  journey: PRINT.gold,
  earth: PRINT.teal,
  atlas: PRINT.gold,
  gravity: PRINT.violet,
  hole: PRINT.vermilion,
  horizon: PRINT.azure,
  cosmos: PRINT.magenta,
  frontiers: PRINT.vermilion,
  bench: PRINT.foam,
}

/** Space, to fly through galaxy to galaxy, sits at the centre of the map, a little larger than the labs around it. */
const CENTRE: readonly [number, number] = [0.05, 0.02]
/** The narrated film, out at the lower right corner of the map. */
const FILM: readonly [number, number] = [0.86, 0.9]
/** Perihelion, the comet game, out at the lower left corner. */
const GAME: readonly [number, number] = [-0.88, 0.94]
/** How we move, the zoom from the turning Earth to the expansion, up toward the top right. */
const MOVE: readonly [number, number] = [0.46, -0.84]

interface Placed {
  x: number
  y: number
  r: number
}

/** Every lab's place in pixels, then space's, the film's, the game's and the zoom's. */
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
  return [...WORLDS.map((wd) => at(SPOT[wd.id] ?? [0, 0])), at(CENTRE, 1.35), at(FILM, 1.05), at(GAME, 1.05), at(MOVE, 1.05)]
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
  // Where a world sits from left to right; a portrait map swaps the axes.
  const across = (id: string) => SPOT[id]?.[portrait ? 1 : 0] ?? 0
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
      inkHalo(g, 0, 0, r * 1.02, r * (hot ? 2.1 : 1.8), tint, hot ? 0.34 : been ? 0.2 : 0.12)
      inkOrb(g, 0, 0, r, DUSK, -0.55, -0.65)
      g.strokeStyle = css(hot ? PRINT.gold : tint, hot ? 0.95 : been ? 0.65 : 0.4)
      g.lineWidth = hot ? 2 : 1.3
      g.beginPath()
      g.arc(0, 0, r, 0, TAU)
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

    const ri = WORLDS.length + 1
    const rn = nodes[ri]
    if (rn) {
      const [rx, ry] = live(ri, t)
      const re = nodesRef.current[ri]
      if (re) re.style.transform = `translate(${rx}px, ${ry}px)`
      const appear = Math.max(0, Math.min(1, (age - 0.5) / 1.1))
      if (appear > 0) reel(g, rx, ry, rn.r * (0.6 + 0.4 * (1 - (1 - appear) ** 3)) * (hover === ri ? 1.08 : 1), still ? 1.3 : t, appear, hover === ri)
    }

    const fi = WORLDS.length
    const fn = nodes[fi]
    if (fn) {
      const [fx, fy] = live(fi, t)
      const fe = nodesRef.current[fi]
      if (fe) fe.style.transform = `translate(${fx}px, ${fy}px)`
      const appear = Math.max(0, Math.min(1, (age - 0.2) / 1.1))
      if (appear > 0) galaxy(g, fx, fy, fn.r * (0.6 + 0.4 * (1 - (1 - appear) ** 3)) * (hover === fi ? 1.08 : 1), still ? 1.3 : t, appear, hover === fi)
    }

    const gi = WORLDS.length + 2
    const gn = nodes[gi]
    if (gn) {
      const [gx, gy] = live(gi, t)
      const ge = nodesRef.current[gi]
      if (ge) ge.style.transform = `translate(${gx}px, ${gy}px)`
      const appear = Math.max(0, Math.min(1, (age - 0.8) / 1.1))
      if (appear > 0) comet(g, gx, gy, gn.r * (0.6 + 0.4 * (1 - (1 - appear) ** 3)) * (hover === gi ? 1.08 : 1), still ? 1.3 : t, appear, hover === gi)
    }

    const mi = WORLDS.length + 3
    const mn = nodes[mi]
    if (mn) {
      const [mx, my] = live(mi, t)
      const me = nodesRef.current[mi]
      if (me) me.style.transform = `translate(${mx}px, ${my}px)`
      const appear = Math.max(0, Math.min(1, (age - 1.1) / 1.1))
      if (appear > 0) helix(g, mx, my, mn.r * (0.6 + 0.4 * (1 - (1 - appear) ** 3)) * (hover === mi ? 1.08 : 1), still ? 1.3 : t, appear, hover === mi)
    }
  }, size.w > 0)

  const enter = (i: number) => {
    const el = nodesRef.current[i]
    const r = el?.getBoundingClientRect()
    onEnter(WORLDS[i]!.id, r ? r.left + r.width / 2 : innerWidth / 2, r ? r.top + r.height / 2 : innerHeight / 2)
  }
  // Space and the film are links, so they open in a new tab as usual; a plain click crosses over with the portal
  const through = (e: React.MouseEvent<HTMLAnchorElement>, id: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
    e.preventDefault()
    const r = e.currentTarget.getBoundingClientRect()
    onEnter(id, r.left + r.width / 2, r.top + r.height / 2)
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
            data-side={across(w.id) > 0.6 ? 'left' : across(w.id) < -0.6 ? 'right' : undefined}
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
          href="#/space"
          onClick={(e) => through(e, 'space')}
          ref={(el) => {
            nodesRef.current[WORLDS.length] = el
          }}
          className="gx-node gx-node-film"
          aria-label="Space: the whole sky in photographs, to zoom into without end"
          style={{ '--r': `${nodes[WORLDS.length]?.r ?? 40}px`, '--i': 0 } as React.CSSProperties}
          onPointerEnter={() => setHover(WORLDS.length)}
          onPointerLeave={() => setHover(null)}
          onFocus={() => setHover(WORLDS.length)}
          onBlur={() => setHover(null)}
        >
          <span className="gx-node-name">Space</span>
        </a>
        <a
          href="#/film"
          onClick={(e) => through(e, 'film')}
          ref={(el) => {
            nodesRef.current[WORLDS.length + 1] = el
          }}
          className="gx-node gx-node-film"
          aria-label="The film: about five and a half minutes through the ideas behind the labs, scored and narrated"
          style={{ '--r': `${nodes[WORLDS.length + 1]?.r ?? 32}px`, '--i': 1 } as React.CSSProperties}
          onPointerEnter={() => setHover(WORLDS.length + 1)}
          onPointerLeave={() => setHover(null)}
          onFocus={() => setHover(WORLDS.length + 1)}
          onBlur={() => setHover(null)}
        >
          <span className="gx-node-name">The film</span>
        </a>
        <a
          href="#/fly"
          onClick={(e) => through(e, 'fly')}
          ref={(el) => {
            nodesRef.current[WORLDS.length + 2] = el
          }}
          className="gx-node gx-node-film"
          aria-label="Perihelion: a game. Steer a comet round planets, suns and black holes and let their pull fling you on."
          style={{ '--r': `${nodes[WORLDS.length + 2]?.r ?? 32}px`, '--i': 2 } as React.CSSProperties}
          onPointerEnter={() => setHover(WORLDS.length + 2)}
          onPointerLeave={() => setHover(null)}
          onFocus={() => setHover(WORLDS.length + 2)}
          onBlur={() => setHover(null)}
        >
          <span className="gx-node-name">Play Perihelion</span>
        </a>
        <a
          href="#/move"
          onClick={(e) => through(e, 'move')}
          ref={(el) => {
            nodesRef.current[WORLDS.length + 3] = el
          }}
          className="gx-node gx-node-film"
          aria-label="How we move: one zoom from you on the turning Earth out to the expanding universe, in one to four dimensions"
          style={{ '--r': `${nodes[WORLDS.length + 3]?.r ?? 32}px`, '--i': 3 } as React.CSSProperties}
          onPointerEnter={() => setHover(WORLDS.length + 3)}
          onPointerLeave={() => setHover(null)}
          onFocus={() => setHover(WORLDS.length + 3)}
          onBlur={() => setHover(null)}
        >
          <span className="gx-node-name">How we move</span>
        </a>
      </nav>
      <button type="button" className="gx-index-pick" onClick={wander}>
        {seen.size ? 'Take me somewhere new' : 'Take me somewhere'}
      </button>
    </div>
  )
}

/** The galaxy's world: a disk of stars seen at a slant, two inked arms winding out of a fire core. */
function galaxy(g: CanvasRenderingContext2D, x: number, y: number, r: number, t: number, k: number, hot: boolean) {
  g.save()
  g.translate(x, y)
  g.globalAlpha = k
  g.save()
  g.rotate(-0.35)
  g.scale(1, 0.46)
  // the disk's stepped glow, a cold ellipse under the arms
  for (let i = 0; i < 4; i++) {
    const q = i / 4
    g.fillStyle = css(COLD[i]!, (hot ? 0.34 : 0.22) * (0.5 + q))
    g.beginPath()
    g.arc(0, 0, r * (1.45 - q * 0.9), 0, TAU)
    g.fill()
    g.strokeStyle = css(PRINT.night, 0.5)
    g.lineWidth = 1
    g.stroke()
  }
  const spin = t * 0.04
  for (let arm = 0; arm < 2; arm++) {
    for (let i = 0; i < 60; i++) {
      const q = i / 60
      const a = arm * Math.PI + q * 4.6 + spin
      const rr = r * (0.16 + q * 1.15)
      const j = Math.sin(i * 12.9898 + arm * 78.233) * 43758.5453
      const nn = j - Math.floor(j)
      const px = Math.cos(a) * rr + (nn - 0.5) * r * 0.12
      const py = Math.sin(a) * rr + (((nn * 7.3) % 1) - 0.5) * r * 0.12
      const ink = q < 0.25 ? PRINT.gold : nn > 0.75 ? PRINT.magenta : nn > 0.4 ? PRINT.teal : PRINT.foam
      g.fillStyle = css(ink, (hot ? 0.95 : 0.75) * (1 - q * 0.5))
      g.beginPath()
      g.arc(px, py, Math.max(0.7, r * 0.032 * (1.3 - q)), 0, TAU)
      g.fill()
    }
  }
  g.restore()
  // the core: fire bands, flat and stepped
  g.save()
  g.rotate(-0.35)
  g.scale(1, 0.62)
  inkOrb(g, 0, 0, r * 0.34, [PRINT.violet, PRINT.magenta, PRINT.vermilion, PRINT.gold, [255, 240, 200]], 0, 0, hot ? 1 : 0.85)
  g.restore()
  g.restore()
}

/** The zoom's world: a sun running through the dark with its planets wound into a helix behind it. */
function helix(g: CanvasRenderingContext2D, x: number, y: number, r: number, t: number, k: number, hot: boolean) {
  g.save()
  g.translate(x, y)
  g.globalAlpha = k
  inkHalo(g, 0, 0, r * 1.02, r * (hot ? 2.2 : 1.9), PRINT.gold, hot ? 0.3 : 0.15)
  inkOrb(g, 0, 0, r, DUSK, -0.5, -0.6)
  g.strokeStyle = css(hot ? PRINT.gold : PRINT.azure, hot ? 0.95 : 0.6)
  g.lineWidth = hot ? 2 : 1.3
  g.beginPath()
  g.arc(0, 0, r, 0, TAU)
  g.stroke()
  g.beginPath()
  g.arc(0, 0, r - 2, 0, TAU)
  g.clip()
  g.rotate(-0.6)
  // the sun runs along the axis; each planet winds round it, older turns fainter and farther back
  const run = r * 0.55
  const phase = t * 1.6
  const worlds: [number, number, Rgb][] = [
    [0.16, 2.6, PRINT.teal],
    [0.3, 1.6, PRINT.azure],
    [0.46, 0.9, PRINT.vermilion],
  ]
  g.globalCompositeOperation = 'lighter'
  for (const [rad, w, ink] of worlds) {
    g.lineWidth = Math.max(0.8, r * 0.03)
    for (let s = 0; s < 60; s++) {
      const u0 = s / 60
      const u1 = (s + 1) / 60
      const p = (u: number) => {
        const a = phase * w - u * 14 * w * 0.5
        return [run - u * r * 2.2, Math.sin(a) * r * rad, Math.cos(a)] as const
      }
      const [x0, y0, z0] = p(u0)
      const [x1, y1] = p(u1)
      g.strokeStyle = css(ink, (1 - u0) ** 1.2 * (z0 > 0 ? 0.85 : 0.35))
      g.beginPath()
      g.moveTo(x0, y0)
      g.lineTo(x1, y1)
      g.stroke()
    }
    const a = phase * w
    inkSpark(g, run, Math.sin(a) * r * rad, Math.max(1, r * 0.05), ink)
  }
  g.globalCompositeOperation = 'source-over'
  inkHalo(g, run, 0, r * 0.06, r * 0.32, PRINT.gold, 0.35, 4)
  inkOrb(g, run, 0, r * 0.11, FIRE, -0.4, -0.5, 1, false)
  g.restore()
}

/** The game's world: a ringed planet in its well, with a comet swinging round it and light to gather. */
function comet(g: CanvasRenderingContext2D, x: number, y: number, r: number, t: number, k: number, hot: boolean) {
  g.save()
  g.translate(x, y)
  g.globalAlpha = k
  inkHalo(g, 0, 0, r * 1.02, r * (hot ? 2.2 : 1.9), PRINT.teal, hot ? 0.34 : 0.18)
  inkOrb(g, 0, 0, r, DUSK, -0.5, -0.6)
  g.strokeStyle = css(hot ? PRINT.gold : PRINT.teal, hot ? 0.95 : 0.6)
  g.lineWidth = hot ? 2 : 1.3
  g.beginPath()
  g.arc(0, 0, r, 0, TAU)
  g.stroke()
  g.beginPath()
  g.arc(0, 0, r - 2, 0, TAU)
  g.clip()
  // the well, in a few cold rings
  for (let i = 0; i < 3; i++) {
    g.fillStyle = css(COLD[i + 1]!, 0.22 + i * 0.08)
    g.beginPath()
    g.arc(0, 0, r * (0.78 - i * 0.16), 0, TAU)
    g.fill()
  }
  // the ringed world at its heart
  const pr = r * 0.2
  const ring = (front: boolean) => {
    g.strokeStyle = css(PRINT.vermilion, 0.9)
    g.lineWidth = Math.max(1.2, r * 0.05)
    g.beginPath()
    g.ellipse(0, 0, pr * 1.9, pr * 0.55, -0.3, front ? 0 : Math.PI, front ? Math.PI : TAU)
    g.stroke()
  }
  ring(false)
  inkOrb(g, 0, 0, pr, [PRINT.night, PRINT.cobalt, PRINT.azure, PRINT.teal, PRINT.foam], -0.5, -0.6)
  ring(true)
  // the gold light round the orbit
  const or = r * 0.6
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + 0.3
    g.fillStyle = css(PRINT.gold, 0.85)
    g.beginPath()
    g.arc(Math.cos(a) * or, Math.sin(a) * or * 0.8, Math.max(1, r * 0.035), 0, TAU)
    g.fill()
  }
  // the comet and its tail
  const w = t * 0.9
  for (let s = 14; s >= 0; s--) {
    const a = w - s * 0.07
    const q = 1 - s / 14
    g.fillStyle = css(s ? PRINT.foam : [255, 255, 255], s ? 0.7 * q : 1)
    g.beginPath()
    g.arc(Math.cos(a) * or, Math.sin(a) * or * 0.8, Math.max(0.6, r * (s ? 0.05 * q : 0.075)), 0, TAU)
    g.fill()
  }
  g.restore()
}

/** The film's world: a dark hole with a star's light bent into a ring around it, and a strip of
 *  frames running round the rim. */
function reel(g: CanvasRenderingContext2D, x: number, y: number, r: number, t: number, k: number, hot: boolean) {
  g.save()
  g.translate(x, y)
  g.globalAlpha = k
  inkHalo(g, 0, 0, r * 1.02, r * (hot ? 2.2 : 1.9), PRINT.gold, hot ? 0.34 : 0.18)
  inkOrb(g, 0, 0, r, DUSK, -0.5, -0.6)
  g.save()
  g.beginPath()
  g.arc(0, 0, r - 1, 0, TAU)
  g.clip()
  // The lensed ring, brighter on the side moving toward us.
  for (let i = 0; i < 48; i++) {
    const a0 = (i / 48) * TAU
    const lit = 0.35 + 0.65 * (0.5 + 0.5 * Math.cos(a0 - Math.PI))
    g.strokeStyle = css(i % 2 ? PRINT.gold : PRINT.vermilion, 0.85 * lit)
    g.lineWidth = r * 0.09
    g.beginPath()
    g.arc(0, 0, r * 0.5, a0, a0 + TAU / 48 + 0.01)
    g.stroke()
  }
  g.fillStyle = css(PRINT.night)
  g.beginPath()
  g.arc(0, 0, r * 0.42, 0, TAU)
  g.fill()
  // Frames of film running round just inside the rim.
  g.strokeStyle = css(PRINT.foam, 0.35)
  g.lineWidth = 1
  const n = 18
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + t * 0.12
    const c = Math.cos(a)
    const s2 = Math.sin(a)
    g.beginPath()
    g.moveTo(c * r * 0.76, s2 * r * 0.76)
    g.lineTo(c * r * 0.9, s2 * r * 0.9)
    g.stroke()
  }
  g.beginPath()
  g.arc(0, 0, r * 0.76, 0, TAU)
  g.arc(0, 0, r * 0.9, 0, TAU)
  g.stroke()
  g.restore()
  g.strokeStyle = css(PRINT.gold, hot ? 0.95 : 0.6)
  g.lineWidth = hot ? 2.2 : 1.4
  g.beginPath()
  g.arc(0, 0, r, 0, TAU)
  g.stroke()
  g.restore()
}

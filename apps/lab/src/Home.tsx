// The landing page: every lab as a small living node on one calm map, joined by the mathematics
// they share. Hovering a lab shows its equation and one number the engine computed for it.

import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react'
import type { Evidence } from '@gravity/engine'
import { ask } from './lib/engine.ts'
import { duration, fix, sci } from './lib/format.ts'
import { fit, reducedMotion, useFrame, useLatest, useSize } from './lib/hooks.ts'
import { Tag, Tex } from './lib/ui.tsx'
import { GLYPHS, type Inks, css } from './glyphs.ts'

export interface Door {
  id: string
  name: string
  blurb: string
  glyph: string
}

interface Fact {
  text: string
  kind?: Evidence
  model?: string
}

/** Where each lab sits on the map, in [-1, 1], from motion on the left to horizons on the right. */
const WORLDS: Record<string, { x: number; y: number; title: string; tex: string }> = {
  atlas: { x: 0, y: 0.02, title: 'One scale for every clock', tex: String.raw`\ln\frac{d\tau}{dt}\approx-\frac{GM}{rc^2}-\frac{v^2}{2c^2}` },
  speed: { x: -0.74, y: -0.3, title: 'The Lorentz factor', tex: String.raw`\gamma=\frac{1}{\sqrt{1-v^2/c^2}}` },
  journey: { x: -0.56, y: 0.48, title: 'Proper time aboard a rocket', tex: String.raw`\tau=\frac{c}{a}\,\operatorname{arsinh}\frac{a\,t}{c}` },
  earth: { x: -0.3, y: -0.62, title: 'Clocks around the Earth', tex: String.raw`\frac{\Delta f}{f}=\frac{\Delta\Phi}{c^2}-\frac{\Delta v^2}{2c^2}` },
  gravity: { x: 0.3, y: 0.42, title: 'Gravitational time dilation', tex: String.raw`\frac{d\tau}{dt}=\sqrt{1-\frac{r_s}{r}}` },
  hole: { x: 0.56, y: -0.22, title: 'Kerr horizons', tex: String.raw`r_\pm=M\pm\sqrt{M^2-a^2}` },
  horizon: { x: 0.82, y: 0.46, title: 'Rain coordinates', tex: String.raw`ds^2=-dT^2+\Big(dr+\sqrt{\tfrac{2M}{r}}\,dT\Big)^2+r^2\,d\Omega^2` },
  cosmos: { x: 0.18, y: -0.82, title: 'Cosmological redshift', tex: String.raw`1+z=\frac{a(t_0)}{a(t)}` },
  frontiers: { x: 0.8, y: -0.8, title: 'Hawking temperature', tex: String.raw`T_H=\frac{\hbar c^3}{8\pi G M k_B}` },
  bench: { x: -0.12, y: 0.86, title: 'The raw protocol', tex: String.raw`\{\,\text{op},\ \text{args}\,\}\ \to\ \{\,\text{result},\ \text{model},\ \text{kind}\,\}` },
}

/** Lines between labs that share a piece of mathematics, labelled with it. */
const LINKS: [string, string, string][] = [
  ['speed', 'journey', 'γ'],
  ['speed', 'earth', 'v²/2c²'],
  ['earth', 'atlas', 'ln dτ/dt'],
  ['atlas', 'gravity', 'ln dτ/dt'],
  ['earth', 'cosmos', 'redshift'],
  ['gravity', 'hole', '1 − rₛ/r'],
  ['hole', 'horizon', 'r = 2M'],
  ['gravity', 'horizon', '√(2M/r)'],
  ['hole', 'frontiers', 'T = κ/2π'],
  ['cosmos', 'frontiers', 'Λ'],
  ['journey', 'atlas', '∫ dτ'],
  ['bench', 'atlas', 'clock.rate'],
  ['bench', 'journey', 'sr.rocket'],
]

const IDLE = 'Ten labs on time, light and curved spacetime. Every number is computed by a Rust engine running in your browser.'

const INKS: Inks = {
  base: [6, 9, 17],
  mid: [148, 166, 196],
  cool: [127, 227, 212],
  warm: [242, 182, 90],
}
const TAU = Math.PI * 2
const TOP = 64

function place(w: number, h: number, ids: string[]) {
  const portrait = h > w * 1.1
  const r = Math.max(22, Math.min(40, Math.min(w, h) * 0.045))
  const foot = w < 600 ? 150 : 168
  const field = h - TOP - foot
  const ay = Math.max(40, field / 2 - r - 26)
  const ax = Math.min(w / 2 - Math.max(r * 1.4, 62), portrait ? Infinity : ay * 1.8)
  const cy = TOP + field / 2 - 6
  return ids.map((id) => {
    const n = WORLDS[id]!
    const [u, v] = portrait ? [n.y, n.x] : [n.x, n.y]
    return { x: w / 2 + u * ax, y: cy + v * ay, r }
  })
}

function readSeen(): string[] {
  try {
    return JSON.parse(localStorage.getItem('gravity:seen') ?? '[]') as string[]
  } catch {
    return []
  }
}
function markSeen(id: string) {
  try {
    const s = new Set(readSeen())
    s.add(id)
    localStorage.setItem('gravity:seen', JSON.stringify([...s]))
  } catch {
    /* storage may be unavailable */
  }
}

/** One question per lab, asked once. Each answer keeps the engine's own model and kind. */
function useFacts() {
  const [facts, setFacts] = useState<Record<string, Fact>>({})
  useEffect(() => {
    let live = true
    const put = (id: string, f: Fact) => live && setFacts((s) => ({ ...s, [id]: f }))
    void ask('scenarios', {}).then((o) => {
      if (o.ok) put('atlas', { text: `${o.result.length} clocks, measured and imagined, each with its own evidence tag.` })
    })
    void ask('sr.kinematics', { beta: 0.99 }).then((o) => {
      if (o.ok) put('speed', { text: `At 0.99 c, one tick of a moving clock lasts ${fix(o.result.gamma, 2)} of yours.`, kind: o.result.kind, model: o.result.model })
    })
    void ask('sr.rocket', { distance_ly: 2.5e6, accel_g: 1, round_trip: false }).then((o) => {
      if (o.ok)
        put('journey', {
          text: `To Andromeda at a steady 1 g: ${fix(o.result.ship_time_yr, 1)} years aboard, ${sci(o.result.earth_time_yr, 3)} years on Earth.`,
          kind: o.result.kind,
          model: o.result.model,
        })
    })
    void ask('clock.rate', { body: 'ns-canonical' }).then((o) => {
      if (o.ok) put('gravity', { text: `On the surface of a ${o.result.body.toLowerCase()} a clock runs at ${fix(o.result.rate, 3)} of a distant clock’s rate.`, kind: o.result.kind, model: o.result.model })
    })
    void ask('kerr.properties', { spin: 0.998 }).then((o) => {
      if (o.ok)
        put('hole', {
          text: `At spin 0.998 the innermost stable orbit is at ${fix(o.result.isco_prograde, 2)} M, where a clock runs at ${fix(o.result.isco_rate_prograde.rate, 3)} of the far-away rate.`,
          kind: o.result.kind,
          model: 'Kerr metric',
        })
    })
    void ask('horizon.fall', { mass_solar: 4.3e6 }).then((o) => {
      if (o.ok)
        put('horizon', {
          text: `Falling into a 4.3 million M☉ hole, ${duration(o.result.tau_horizon_to_singularity * o.result.time_unit_s, 2)} of your own time pass between the horizon and the singularity.`,
          kind: o.result.kind,
          model: o.result.model,
        })
    })
    void ask('earth.orbit', { altitude_m: 20_200_000 }).then((o) => {
      if (o.ok) put('earth', { text: `A GPS satellite clock gains ${fix(o.result.per_day_s * 1e6, 1)} µs a day on a clock at sea level.`, kind: o.result.kind, model: o.result.model })
    })
    void ask('cosmo.at', { z: 1 }).then((o) => {
      if (o.ok)
        put('cosmos', {
          text: `Light from z = 1 set out ${fix(o.result.lookback_gyr, 2)} billion years ago, and events there play out ${fix(o.result.dilation, 1)}× slower.`,
          kind: o.result.kind,
          model: o.result.model,
        })
    })
    void ask('hawking.evaporate', { mass_solar: 1 }).then((o) => {
      if (o.ok)
        put('frontiers', {
          text: `A one-solar-mass black hole glows at ${sci(o.result.temperature_k, 3)} K, colder than the ${fix(o.result.cmb_k, 2)} K sky around it.`,
          kind: o.result.kind,
          model: o.result.model,
        })
    })
    void ask('capabilities', {}).then((o) => {
      if (o.ok) put('bench', { text: `gravity-core ${o.result.version} answers ${o.result.ops.length} operations, compiled to WebAssembly.` })
    })
    return () => {
      live = false
    }
  }, [])
  return facts
}

export function Home({ doors, onEnter }: { doors: readonly Door[]; onEnter: (id: string, x: number, y: number) => void }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const [hover, setHover] = useState<number | null>(null)
  const [seen] = useState(readSeen)
  const facts = useFacts()
  const still = useMemo(reducedMotion, [])

  const worlds = useMemo(() => doors.filter((d) => WORLDS[d.id]), [doors])
  const ids = useMemo(() => worlds.map((w) => w.id), [worlds])
  const index = useMemo(() => new Map(ids.map((id, i) => [id, i])), [ids])
  const links = useMemo(
    () => LINKS.map(([a, b, l]) => [index.get(a), index.get(b), l] as const).filter((e): e is readonly [number, number, string] => e[0] !== undefined && e[1] !== undefined),
    [index],
  )
  const nodes = useMemo(() => place(size.w, size.h, ids), [size, ids])
  const seenSet = useMemo(() => new Set(seen), [seen])

  const st = useLatest({ nodes, hover })
  const pointer = useRef<[number, number]>([0, 0])
  const age = useRef(0)
  const comets = useRef(Array.from({ length: 4 }, (_, i) => ({ e: (i * 4) % LINKS.length, u: Math.random(), v: 0.05 + Math.random() * 0.07, dir: i % 2 ? -1 : 1 })))

  useEffect(() => {
    const move = (e: PointerEvent) => {
      pointer.current = [e.clientX / innerWidth - 0.5, e.clientY / innerHeight - 0.5]
    }
    addEventListener('pointermove', move)
    return () => removeEventListener('pointermove', move)
  }, [])

  /** Where node i is drawn at time t: a slow drift, and a little parallax with the pointer. */
  const live = (i: number, t: number): [number, number] => {
    const n = st.current.nodes[i]
    if (!n) return [0, 0]
    const d = 0.4 + ((i * 37) % 10) / 16
    const [px, py] = pointer.current
    const m = still ? 0 : 1
    return [n.x + Math.sin(t * 0.21 + i * 1.7) * 4 * m - px * 12 * d, n.y + Math.cos(t * 0.17 + i * 2.3) * 4 * m - py * 12 * d]
  }

  useFrame((t, dt) => {
    const cv = canvas.current
    const { nodes: N, hover: hv } = st.current
    if (!cv || !size.w || !N.length) return
    const g = fit(cv, size.w, size.h)
    g.clearRect(0, 0, size.w, size.h)
    age.current += dt
    const a = still ? 99 : age.current
    const P = N.map((_, i) => live(i, t))
    P.forEach(([x, y], i) => {
      const b = buttons.current[i]
      if (b) b.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`
    })

    // Links bow gently to one side, and draw themselves in.
    const ctrl = (i: number, j: number): [number, number] => {
      const [x1, y1] = P[i]!
      const [x2, y2] = P[j]!
      return [(x1 + x2) / 2 - (y2 - y1) * 0.12, (y1 + y2) / 2 + (x2 - x1) * 0.12]
    }
    const at = (i: number, j: number, u: number): [number, number] => {
      const [x1, y1] = P[i]!
      const [x2, y2] = P[j]!
      const [cx, cy] = ctrl(i, j)
      const v = 1 - u
      return [v * v * x1 + 2 * v * u * cx + u * u * x2, v * v * y1 + 2 * v * u * cy + u * u * y2]
    }
    links.forEach(([i, j, l], n) => {
      const grow = Math.max(0, Math.min(1, (a - 0.5 - n * 0.03) / 0.9))
      if (grow <= 0) return
      const lit = hv !== null && (i === hv || j === hv)
      const both = seenSet.has(ids[i]!) && seenSet.has(ids[j]!)
      g.strokeStyle = css(lit ? INKS.warm : INKS.mid, lit ? 0.55 : both ? 0.24 : 0.15)
      g.lineWidth = lit ? 1.4 : 1
      g.beginPath()
      for (let s = 0; s <= 24 * grow; s++) {
        const [x, y] = at(i, j, s / 24)
        if (s === 0) g.moveTo(x, y)
        else g.lineTo(x, y)
      }
      g.stroke()
      if (!lit) return
      const [lx, ly] = at(i, j, 0.5)
      if (size.w >= 600) drawLabel(g, lx, ly, l)
      if (still) return
      for (let p = 0; p < 3; p++) {
        let u = (t * 0.6 + p / 3) % 1
        if (j === hv) u = 1 - u
        const [x, y] = at(i, j, u)
        g.fillStyle = css(INKS.warm, Math.sin(u * Math.PI) * 0.9)
        g.beginPath()
        g.arc(x, y, 2.2, 0, TAU)
        g.fill()
      }
    })

    // A few comets wander the network on their own.
    if (!still && a > 1.5 && links.length) {
      for (const cm of comets.current) {
        cm.u += cm.v * dt * cm.dir
        if (cm.u > 1 || cm.u < 0) {
          const [ei, ej] = links[cm.e % links.length]!
          const end = cm.u > 1 ? ej : ei
          const next = links.map((e, k) => [e, k] as const).filter(([e]) => e[0] === end || e[1] === end)
          const [e, k] = next[Math.floor(Math.random() * next.length)]!
          cm.e = k
          cm.dir = e[0] === end ? 1 : -1
          cm.u = cm.dir === 1 ? 0 : 1
        }
        const [ei, ej] = links[cm.e % links.length]!
        for (let s = 0; s < 8; s++) {
          const u = cm.u - s * 0.012 * cm.dir
          if (u < 0 || u > 1) break
          const [x, y] = at(ei, ej, u)
          g.fillStyle = css(INKS.cool, (1 - s / 8) * 0.5)
          g.beginPath()
          g.arc(x, y, 1.6 - s * 0.12, 0, TAU)
          g.fill()
        }
      }
    }

    // Nodes: a halo, a ring, and the lab's own living picture inside.
    P.forEach(([x, y], i) => {
      const n = N[i]!
      const appear = Math.max(0, Math.min(1, (a - i * 0.045) / 0.6))
      if (appear <= 0) return
      const e = 1 - (1 - appear) ** 3
      const was = seenSet.has(ids[i]!)
      const hot = hv === i
      const r = n.r * (0.6 + 0.4 * e) * (hot ? 1.12 : 1)
      g.save()
      g.globalAlpha = e
      g.translate(x, y)
      const halo = g.createRadialGradient(0, 0, r * 0.4, 0, 0, r * 2.2)
      halo.addColorStop(0, css(hot ? INKS.warm : was ? INKS.cool : INKS.mid, hot ? 0.16 : was ? 0.08 : 0.05))
      halo.addColorStop(1, css(INKS.cool, 0))
      g.fillStyle = halo
      g.beginPath()
      g.arc(0, 0, r * 2.2, 0, TAU)
      g.fill()
      g.fillStyle = 'rgb(11, 16, 28)'
      g.beginPath()
      g.arc(0, 0, r, 0, TAU)
      g.fill()
      g.strokeStyle = css(hot ? INKS.warm : INKS.mid, hot ? 0.9 : was ? 0.5 : 0.25)
      g.lineWidth = hot ? 1.6 : 1
      g.stroke()
      g.beginPath()
      g.arc(0, 0, r - 2, 0, TAU)
      g.clip()
      g.globalAlpha = e * (was || hot ? 1 : 0.62)
      GLYPHS[ids[i]!]?.(g, still ? 1.3 : t * (hot ? 1.8 : 1) + i, r * 0.78, INKS)
      g.restore()
    })
  }, size.w > 0)

  const enter = (i: number) => {
    const id = ids[i]!
    const b = buttons.current[i]?.getBoundingClientRect()
    markSeen(id)
    onEnter(id, b ? b.left + b.width / 2 : innerWidth / 2, b ? b.top + b.height / 2 : innerHeight / 2)
  }
  const wander = () => {
    const fresh = ids.map((_, i) => i).filter((i) => !seenSet.has(ids[i]!))
    const pool = fresh.length ? fresh : ids.map((_, i) => i)
    enter(pool[Math.floor(Math.random() * pool.length)]!)
  }

  const shown = hover === null ? null : worlds[hover]!
  const card = shown ? WORLDS[shown.id]! : null
  const fact = shown ? facts[shown.id] : undefined
  const explored = ids.filter((id) => seenSet.has(id)).length

  return (
    <div className="gv" ref={ref}>
      <canvas ref={canvas} className="gv-ink" aria-hidden style={{ width: size.w, height: size.h }} />

      <header className="gv-bar">
        <a className="gv-brand" href="#/">
          <img src="/mark.svg" width="26" height="26" alt="" />
          <span>Gravity</span>
        </a>
      </header>

      <nav className="gv-nodes" aria-label="Labs">
        {worlds.map((w, i) => (
          <button
            key={w.id}
            ref={(el) => {
              buttons.current[i] = el
            }}
            className={`gv-node${seenSet.has(w.id) ? ' seen' : ''}${hover === i ? ' hot' : ''}`}
            style={{ '--r': `${nodes[i]?.r ?? 30}px`, '--i': i } as CSSProperties}
            aria-describedby="gv-card"
            onPointerEnter={() => setHover(i)}
            onPointerLeave={() => setHover((h) => (h === i ? null : h))}
            onFocus={() => setHover(i)}
            onBlur={() => setHover((h) => (h === i ? null : h))}
            onClick={() => enter(i)}
          >
            <span>{w.name}</span>
          </button>
        ))}
      </nav>

      <section className="gv-card" id="gv-card" aria-live="polite">
        {card && shown ? (
          <div className="gv-show" key={shown.id}>
            <p className="gv-kicker">
              <span className="gv-lab">{shown.name}</span>
              <span>{card.title}</span>
            </p>
            <div className="gv-eq">
              <Tex block>{card.tex}</Tex>
            </div>
            <p className="gv-fact">
              {fact ? (
                <>
                  <span>{fact.text}</span> {fact.kind && <Tag kind={fact.kind} />}
                </>
              ) : (
                <span className="gv-model">{shown.blurb}</span>
              )}
            </p>
          </div>
        ) : (
          <p className="gv-idle">{IDLE}</p>
        )}
      </section>

      <div className="gv-foot">
        <span className="gv-count mono">
          {explored}/{worlds.length} explored
        </span>
        <button className="gv-chip" onClick={wander}>
          Wander
        </button>
      </div>
    </div>
  )
}

function drawLabel(g: CanvasRenderingContext2D, x: number, y: number, text: string) {
  g.font = 'italic 16px "Instrument Serif", Georgia, serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const w = g.measureText(text).width + 14
  g.fillStyle = 'rgba(6, 9, 17, 0.85)'
  g.beginPath()
  g.roundRect(x - w / 2, y - 11, w, 22, 11)
  g.fill()
  g.fillStyle = css(INKS.warm)
  g.fillText(text, x, y + 1)
}

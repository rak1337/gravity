// The landing page: a live, ray-traced black hole with the labs on orbits around it.
//
// Math first: the caption is always an equation. Engine second: every number under it is asked of
// gravity-core when the page opens. Light third: the hole behind it is the same tracer the Event
// horizon lab uses, here held at a distance so it can sit still and look good.

import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react'
import type { Evidence } from '@gravity/engine'
import { ask } from './lib/engine.ts'
import { duration, fix, sci } from './lib/format.ts'
import { fit, reducedMotion, useFrame, useLatest, useSize } from './lib/hooks.ts'
import { HorizonRenderer, type HorizonView } from './lib/horizon.ts'
import { Tag, Tex } from './lib/ui.tsx'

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

type Orbit = 0 | 1 | 2

/** Where each lab sits: deeper wells orbit closer to the hole. Phases are in units of π. */
const WORLDS: Record<string, { orbit: Orbit; phase: number; title: string; tex: string; line: string }> = {
  horizon: {
    orbit: 0,
    phase: 0.3,
    title: 'Rain coordinates',
    tex: String.raw`ds^2=-dT^2+\Big(dr+\sqrt{\tfrac{2M}{r}}\,dT\Big)^2+r^2\,d\Omega^2`,
    line: 'Space flows inward at √(2M/r). Inside r = 2M it outruns light, and everything goes with it.',
  },
  hole: {
    orbit: 0,
    phase: 1.3,
    title: 'Kerr horizons',
    tex: String.raw`r_\pm=M\pm\sqrt{M^2-a^2}`,
    line: 'A spinning hole drags spacetime around with it, and its orbits and shadow are dragged too.',
  },
  gravity: {
    orbit: 1,
    phase: 0.12,
    title: 'Gravitational time dilation',
    tex: String.raw`\frac{d\tau}{dt}=\sqrt{1-\frac{r_s}{r}}`,
    line: 'A clock deeper in a well runs slower, and a clock below sees one above it running fast.',
  },
  frontiers: {
    orbit: 1,
    phase: 0.78,
    title: 'Hawking temperature',
    tex: String.raw`T_H=\frac{\hbar c^3}{8\pi G M k_B}`,
    line: 'Where relativity runs into quantum theory: warm horizons, warp bubbles, wormholes.',
  },
  earth: {
    orbit: 1,
    phase: 1.45,
    title: 'Clocks around the Earth',
    tex: String.raw`\frac{\Delta f}{f}=\frac{\Delta\Phi}{c^2}-\frac{\Delta v^2}{2c^2}`,
    line: 'GPS works only because both of these terms are corrected for, every day.',
  },
  atlas: {
    orbit: 2,
    phase: 0.22,
    title: 'One scale for every clock',
    tex: String.raw`\ln\frac{d\tau}{dt}\approx-\frac{GM}{rc^2}-\frac{v^2}{2c^2}`,
    line: 'Lab benches, aircraft, satellites, pulsars and black holes, all on one logarithmic ladder.',
  },
  speed: {
    orbit: 2,
    phase: 0.72,
    title: 'The Lorentz factor',
    tex: String.raw`\gamma=\frac{1}{\sqrt{1-v^2/c^2}}`,
    line: 'Moving clocks tick slowly, and the sky ahead of you crowds together and turns blue.',
  },
  journey: {
    orbit: 2,
    phase: 1.22,
    title: 'Proper time aboard a rocket',
    tex: String.raw`\tau=\frac{c}{a}\,\operatorname{arsinh}\frac{a\,t}{c}`,
    line: 'Proper time is the length of a worldline, so the twin who turns around comes home younger.',
  },
  cosmos: {
    orbit: 2,
    phase: 1.72,
    title: 'Cosmological redshift',
    tex: String.raw`1+z=\frac{a(t_0)}{a(t)}`,
    line: 'Expanding space stretches light, and stretches the time between distant events with it.',
  },
}

/** Lines between labs that share a piece of mathematics, labelled with it. */
const LINKS: [string, string, string][] = [
  ['speed', 'journey', 'γ'],
  ['speed', 'earth', 'v²/2c²'],
  ['earth', 'gravity', 'GM/rc²'],
  ['gravity', 'hole', '1 − rₛ/r'],
  ['hole', 'horizon', 'r = 2M'],
  ['horizon', 'frontiers', 'T = κ/2π'],
  ['journey', 'horizon', '∫ dτ'],
  ['cosmos', 'speed', '1 + z'],
  ['cosmos', 'frontiers', 'Λ'],
  ['atlas', 'earth', 'ln dτ/dt'],
  ['atlas', 'gravity', 'ln dτ/dt'],
]

const HERO = {
  title: 'The Schwarzschild metric',
  tex: String.raw`c^2d\tau^2=\Big(1-\frac{r_s}{r}\Big)c^2dt^2-\frac{dr^2}{1-r_s/r}-r^2\,d\Omega^2`,
  line: 'Mass curves spacetime, and a clock keeps the time its place in the metric allows. Every lab here starts from an equation, is computed by a Rust engine, and only then is drawn.',
}

/** The orbits' periods follow Kepler, ∝ R^1.5, starting from this one for the inner ring. */
const PERIOD_S = 150
const FOV = (74 * Math.PI) / 180
const SHADOW = 3 * Math.sqrt(3) // apparent radius of the shadow from far away, in M
const TAU = Math.PI * 2

function layout(w: number, h: number) {
  const wide = w >= h * 0.9
  const cx = w / 2
  const cy = wide ? h * 0.4 : h * 0.33
  const S = wide ? Math.min(h * 0.135, w * 0.095) : Math.min(h * 0.1, w * 0.105)
  const R = [1.8, 2.95, 4.15].map((k) => k * S)
  const squeeze = Math.min(1, (w * 0.46) / R[2]!)
  const rx = R.map((r) => r * squeeze)
  return { cx, cy, S, rx, tilt: wide ? 0.32 : 0.8 }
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
  const [engine, setEngine] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    const put = (id: string, f: Fact) => live && setFacts((s) => ({ ...s, [id]: f }))
    void ask('clock.rate', { body: 'earth' }).then((o) => {
      if (o.ok) put('home', { text: `On Earth’s surface a clock runs at 1 − ${sci(o.result.offset, 3)} of the rate of one far away.`, kind: o.result.kind, model: o.result.model })
    })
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
      if (o.ok && live) setEngine(`gravity-core ${o.result.version} · ${o.result.ops.length} operations`)
    })
    return () => {
      live = false
    }
  }, [])
  return { facts, engine }
}

export function Home({ doors, onEnter }: { doors: readonly Door[]; onEnter: (id: string, x: number, y: number) => void }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const gl = useRef<HTMLCanvasElement>(null)
  const ink = useRef<HTMLCanvasElement>(null)
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const rt = useRef<HorizonRenderer | null>(null)
  const [glOk, setGlOk] = useState(true)
  const [hover, setHover] = useState<number | null>(null)
  const [seen] = useState(readSeen)
  const { facts, engine } = useFacts()
  const still = reducedMotion()

  const worlds = useMemo(() => doors.filter((d) => WORLDS[d.id]), [doors])
  const index = useMemo(() => new Map(worlds.map((w, i) => [w.id, i])), [worlds])
  const links = useMemo(() => LINKS.map(([a, b, l]) => [index.get(a)!, index.get(b)!, l] as const).filter(([a, b]) => a !== undefined && b !== undefined), [index])

  const st = useLatest({ size, hover })
  const pointer = useRef<[number, number]>([0, 0])
  const clock = useRef({ t: 0, orbit: 0, age: 0 })
  const comets = useRef(Array.from({ length: 5 }, (_, i) => ({ e: (i * 3) % LINKS.length, u: Math.random(), v: 0.12 + Math.random() * 0.1, dir: i % 2 ? -1 : 1 })))
  const pos = useRef<[number, number, number][]>([])

  useEffect(() => {
    if (!gl.current) return
    try {
      const r = new HorizonRenderer(gl.current)
      r.governor.setMax(devicePixelRatio > 1.5 ? 0.55 : 0.85)
      rt.current = r
    } catch {
      setGlOk(false)
    }
    return () => rt.current?.dispose()
  }, [])

  useEffect(() => {
    const move = (e: PointerEvent) => {
      pointer.current = [e.clientX / innerWidth - 0.5, e.clientY / innerHeight - 0.5]
    }
    addEventListener('pointermove', move)
    return () => removeEventListener('pointermove', move)
  }, [])

  const place = (i: number, L: ReturnType<typeof layout>, orbitT: number): [number, number, number] => {
    const w = WORLDS[worlds[i]!.id]!
    const rx = L.rx[w.orbit]!
    const period = PERIOD_S * (rx / L.rx[0]!) ** 1.5
    const a = w.phase * Math.PI + (TAU * orbitT) / period
    const depth = Math.sin(a)
    const [px, py] = pointer.current
    // Nearer worlds shift more with the pointer, which reads as depth.
    const par = 6 + 10 * (depth + 1)
    return [L.cx + rx * Math.cos(a) - px * par, L.cy + rx * L.tilt * depth - py * par * 0.6, depth]
  }

  useFrame((_t, dt) => {
    const { size: sz, hover: hv } = st.current
    if (!sz.w) return
    const c = clock.current
    c.age += dt
    if (!still) {
      c.t += dt
      if (hv === null) c.orbit += dt
    }
    const L = layout(sz.w, sz.h)

    // The hole, sized so its shadow sits just inside the inner orbit.
    const r = rt.current
    if (r && gl.current) {
      const tanHalf = Math.tan(FOV / 2)
      const shadowPx = L.S * 0.6
      const rCam = Math.min(160, Math.max(22, (SHADOW * (sz.h / 2)) / (shadowPx * tanHalf)))
      const lift = Math.atan(((sz.h / 2 - L.cy) * 2 * tanHalf) / sz.h)
      const [px, py] = pointer.current
      const view: HorizonView = {
        r: rCam,
        theta: ((84 + 1.2 * Math.sin(c.t / 23)) * Math.PI) / 180,
        yaw: px * 0.03,
        pitch: -lift + py * 0.02,
        fov: FOV,
        disk: true,
        rOut: 20,
        eternal: false,
        grid: false,
        exposure: 0.8,
        bloom: 0.75,
        dt,
        step: 0.06,
      }
      const dpr = Math.min(devicePixelRatio || 1, 2)
      const t0 = performance.now()
      try {
        r.render(view, c.t * 4, Math.round(sz.w * dpr), Math.round(sz.h * dpr), r.governor.scale)
        r.governor.tick(Math.max(dt * 1000, performance.now() - t0))
      } catch {
        rt.current = null
        setGlOk(false)
      }
    }

    pos.current = worlds.map((_, i) => place(i, L, c.orbit))
    const P = pos.current

    // Place the DOM buttons; they carry focus, hover and the click.
    P.forEach(([x, y, d], i) => {
      const b = buttons.current[i]
      if (!b) return
      const behind = d < 0 && Math.hypot((x - L.cx) / L.S, (y - L.cy) / L.S) < 1.05
      const s = 0.84 + 0.16 * ((d + 1) / 2)
      b.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${s.toFixed(3)})`
      b.style.zIndex = String(d > 0 ? 3 : 1)
      b.style.setProperty('--fade', behind ? '0.5' : (0.82 + 0.18 * ((d + 1) / 2)).toFixed(3))
    })

    // The ink layer: orbits, links, comets.
    const cv = ink.current
    if (!cv) return
    const g = fit(cv, sz.w, sz.h)
    g.clearRect(0, 0, sz.w, sz.h)
    const grow = Math.min(1, c.age / 1.6)
    g.lineWidth = 1
    for (const rx of L.rx) {
      g.strokeStyle = `rgba(242, 182, 90, ${0.06 * grow})`
      g.beginPath()
      g.ellipse(L.cx, L.cy, rx, rx * L.tilt, 0, 0, TAU * grow)
      g.stroke()
    }

    // Links bow away from the hole, as light passing it would.
    const ctrl = (a: number, b: number): [number, number] => {
      const [x1, y1] = P[a]!
      const [x2, y2] = P[b]!
      const mx = (x1 + x2) / 2
      const my = (y1 + y2) / 2
      let nx = mx - L.cx
      let ny = (my - L.cy) / L.tilt
      const n = Math.hypot(nx, ny)
      if (n < 1e-3) {
        nx = -(y2 - y1)
        ny = x2 - x1
      }
      const k = Math.hypot(x2 - x1, y2 - y1) * 0.22 / (Math.hypot(nx, ny) || 1)
      return [mx + nx * k, my + ny * k * L.tilt]
    }
    const at = (a: number, b: number, u: number): [number, number] => {
      const [x1, y1] = P[a]!
      const [x2, y2] = P[b]!
      const [cx, cy] = ctrl(a, b)
      const v = 1 - u
      return [v * v * x1 + 2 * v * u * cx + u * u * x2, v * v * y1 + 2 * v * u * cy + u * u * y2]
    }
    links.forEach(([a, b, label], j) => {
      const u1 = Math.max(0, Math.min(1, (c.age - 0.6 - j * 0.05) / 0.9))
      if (u1 <= 0) return
      const lit = hv !== null && (a === hv || b === hv)
      g.strokeStyle = lit ? 'rgba(242, 182, 90, 0.6)' : 'rgba(197, 193, 184, 0.11)'
      g.lineWidth = lit ? 1.3 : 1
      g.beginPath()
      for (let s = 0; s <= 28 * u1; s++) {
        const [x, y] = at(a, b, s / 28)
        if (s === 0) g.moveTo(x, y)
        else g.lineTo(x, y)
      }
      g.stroke()
      if (!lit) return
      const [lx, ly] = at(a, b, 0.5)
      g.font = 'italic 17px "Instrument Serif", Georgia, serif'
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      const w = g.measureText(label).width + 14
      g.fillStyle = 'rgba(5, 7, 11, 0.78)'
      g.beginPath()
      g.roundRect(lx - w / 2, ly - 12, w, 24, 12)
      g.fill()
      g.fillStyle = '#f2b65a'
      g.fillText(label, lx, ly + 1)
      if (still) return
      for (let p = 0; p < 3; p++) {
        let u = (c.t * 0.5 + p / 3) % 1
        if (b === hv) u = 1 - u
        const [x, y] = at(a, b, u)
        g.fillStyle = `rgba(242, 182, 90, ${Math.sin(u * Math.PI) * 0.9})`
        g.beginPath()
        g.arc(x, y, 2.2, 0, TAU)
        g.fill()
      }
    })

    if (!still && c.age > 2 && links.length) {
      for (const cm of comets.current) {
        cm.u += cm.v * dt * cm.dir
        if (cm.u > 1 || cm.u < 0) {
          const [a, b] = links[cm.e % links.length]!
          const end = cm.u > 1 ? b : a
          const next = links.map((e, j) => [e, j] as const).filter(([e]) => e[0] === end || e[1] === end)
          const [e, j] = next[Math.floor(Math.random() * next.length)]!
          cm.e = j
          cm.dir = e[0] === end ? 1 : -1
          cm.u = cm.dir === 1 ? 0 : 1
        }
        const [a, b] = links[cm.e % links.length]!
        for (let s = 0; s < 9; s++) {
          const u = cm.u - s * 0.012 * cm.dir
          if (u < 0 || u > 1) break
          const [x, y] = at(a, b, u)
          g.fillStyle = `rgba(127, 227, 212, ${(1 - s / 9) * 0.6})`
          g.beginPath()
          g.arc(x, y, 1.7 - s * 0.13, 0, TAU)
          g.fill()
        }
      }
    }
  }, size.w > 0)

  const enter = (i: number) => {
    const id = worlds[i]!.id
    const b = buttons.current[i]?.querySelector('.gv-orb')?.getBoundingClientRect()
    markSeen(id)
    onEnter(id, b ? b.left + b.width / 2 : innerWidth / 2, b ? b.top + b.height / 2 : innerHeight / 2)
  }
  const wander = () => {
    const fresh = worlds.map((_, i) => i).filter((i) => !seen.includes(worlds[i]!.id))
    const pool = fresh.length ? fresh : worlds.map((_, i) => i)
    enter(pool[Math.floor(Math.random() * pool.length)]!)
  }
  const fall = () => {
    const i = index.get('horizon')
    if (i !== undefined) enter(i)
  }

  const shown = hover === null ? null : worlds[hover]!
  const card = shown ? WORLDS[shown.id]! : HERO
  const fact = facts[shown ? shown.id : 'home']
  const explored = worlds.filter((w) => seen.includes(w.id)).length

  return (
    <div className="gv" ref={ref}>
      <canvas ref={gl} className="gv-gl" aria-hidden style={{ width: size.w, height: size.h, opacity: glOk ? 1 : 0 }} />
      {!glOk && <div className="gv-fallback" aria-hidden />}
      <div className="gv-shade" aria-hidden />
      <canvas ref={ink} className="gv-ink" aria-hidden style={{ width: size.w, height: size.h }} />

      <header className="gv-bar">
        <a className="gv-brand" href="#/">
          <img src="/mark.svg" width="30" height="30" alt="" />
          <span>Gravity</span>
        </a>
        <ol className="gv-order" aria-label="How this site is built">
          <li>
            <b>Math</b> first
          </li>
          <li>
            <b>Engine</b> second
          </li>
          <li>
            <b>Light</b> third
          </li>
        </ol>
      </header>

      <nav className="gv-nodes" aria-label="Labs">
        {worlds.map((w, i) => (
          <button
            key={w.id}
            ref={(el) => {
              buttons.current[i] = el
            }}
            className={`gv-node${seen.includes(w.id) ? ' seen' : ''}${hover === i ? ' hot' : ''}`}
            style={{ '--i': i } as CSSProperties}
            aria-describedby="gv-card"
            onPointerEnter={() => setHover(i)}
            onPointerLeave={() => setHover((h) => (h === i ? null : h))}
            onFocus={() => setHover(i)}
            onBlur={() => setHover((h) => (h === i ? null : h))}
            onClick={() => enter(i)}
          >
            <span className="gv-orb" aria-hidden>
              {w.glyph}
            </span>
            <span className="gv-name">{w.name}</span>
          </button>
        ))}
      </nav>

      <section className="gv-card" id="gv-card" aria-live="polite">
        <p className="gv-kicker">
          {shown ? <span className="gv-lab">{shown.name}</span> : null}
          <span>{card.title}</span>
        </p>
        <div className="gv-eq" key={shown?.id ?? 'home'}>
          <Tex block>{card.tex}</Tex>
        </div>
        <p className="gv-line">{card.line}</p>
        <p className="gv-fact">
          {fact ? (
            <>
              <span>{fact.text}</span> <Tag kind={fact.kind} />
              {fact.model && (
                <span className="gv-model" title={fact.model}>
                  {fact.model.split(/[;:]/)[0]}
                </span>
              )}
            </>
          ) : (
            <span className="gv-model">asking the engine…</span>
          )}
        </p>
        <div className="gv-actions">
          <button className="gv-cta" onClick={fall}>
            Fall into a black hole
          </button>
          <button className="gv-chip" onClick={wander}>
            Wander
          </button>
          <span className="gv-count mono">
            {explored}/{worlds.length} explored
          </span>
        </div>
      </section>

      <footer className="gv-foot">
        <span className="mono">{engine ?? 'gravity-core'}</span>
        <span aria-hidden>·</span>
        <span>Rust compiled to WebAssembly, running in your browser</span>
        <span aria-hidden>·</span>
        <a href="#/bench">Workbench</a>
      </footer>
    </div>
  )
}

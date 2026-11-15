// The clock ladder. Every scenario the engine knows, hung on one luminous spine whose height is
// |ln dτ/dt|: a walker's 10⁻¹⁷ at the foot, a cosmic-ray proton at the top. Pick a clock to see what it
// is compared against and to run it beside its reference in time-lapse, at the engine's rate.

import { useEffect, useMemo, useRef, useState } from 'react'
import type { Scenario } from '@gravity/engine'
import { css, type Rgb } from '../glyphs.ts'
import { duration, sci, signed, sup } from '../lib/format.ts'
import { fit, reducedMotion, useFrame, useLatest, useEngine, usePersist, useSize } from '../lib/hooks.ts'
import { Tex } from '../lib/ui.tsx'
import { INKS } from '../shell/inks.ts'
import { Chip, Evidence, Guide, Line, Modes, Now, Play, Problem, Segmented, Stage, Tools } from '../shell/kit.tsx'

type Scene = 'ladder' | 'race'
const SCENES = [
  ['ladder', 'Every clock'],
  ['race', 'Run it against its reference'],
] as const

const GROUPS: Record<string, string> = {
  speed: 'Everyday speed',
  height: 'Height on Earth',
  flight: 'Flights',
  orbit: 'Orbits',
  solar: 'Solar system',
  compact: 'Dead stars and black holes',
  particle: 'Particles',
  journey: 'Journeys',
  cosmic: 'Cosmic expansion',
}
// Left of the spine: things on Earth and things that move. Right: the rest of the universe.
const LEFT = new Set(['speed', 'height', 'flight', 'particle', 'journey'])

const LAPSES = [
  ['1', 'Real time'],
  ['3600', 'An hour a second'],
  ['86400', 'A day a second'],
  ['31557600', 'A year a second'],
] as const

const LO = -18
const HI = 1.6
const unit = (s: Scenario) => {
  const m = Math.abs(s.ln_rate)
  return m === 0 ? 0 : Math.min(1, Math.max(0, (Math.log10(m) - LO) / (HI - LO)))
}
const big = (s: Scenario) => Math.abs(s.ln_rate) > 0.01
const value = (s: Scenario) => (big(s) ? `×${sci(Math.exp(-s.ln_rate), 3)}` : signed(-s.offset, 2))
const tone = (s: Scenario): Rgb => (s.ln_rate < 0 ? INKS.hot : INKS.cool)
const FONT = '"Literata Variable", Georgia, serif'

/** How a scenario's clock reads against its reference, in words. */
function verdict(s: Scenario) {
  if (big(s)) return s.ln_rate < 0 ? `runs ${sci(Math.exp(-s.ln_rate), 4)} times slower` : `runs ${sci(Math.exp(s.ln_rate), 4)} times faster`
  return s.offset > 0 ? `slow by ${sci(s.offset, 3)}` : `fast by ${sci(-s.offset, 3)}`
}

export default function Atlas() {
  const { data, error } = useEngine('scenarios', {})
  const [scene, setScene] = usePersist<Scene>('atlas.scene', 'ladder')
  const [sel, setSel] = usePersist('atlas.sel', 'gps')
  const [lapse, setLapse] = usePersist<string>('atlas.lapse', '3600')
  const [playing, setPlaying] = useState(true)
  const still = reducedMotion()
  const tour = useMemo(() => [...(data ?? [])].sort((a, b) => Math.abs(a.ln_rate) - Math.abs(b.ln_rate)), [data])
  const cur = data?.find((s) => s.id === sel) ?? null
  const step = (d: 1 | -1) => {
    if (!tour.length) return
    const i = tour.findIndex((s) => s.id === sel)
    setSel(tour[(i + d + tour.length) % tour.length]!.id)
  }

  const tools = (
    <Tools>
      <Chip onClick={() => step(-1)}>Smaller effect</Chip>
      <Chip onClick={() => step(1)}>Larger effect</Chip>
      {scene === 'race' && (
        <>
          <Play playing={playing && !still} onClick={() => setPlaying(!playing)} label={playing ? 'Pause' : 'Play'} />
          <Segmented label="Time-lapse" value={lapse} options={LAPSES} onChange={setLapse} />
        </>
      )}
    </Tools>
  )

  const readout = cur && (
    <>
      <Line k="" ink="none">
        <span className="gx-m">
          <b>{cur.name}</b> <span className="gx-dim">{GROUPS[cur.group] ?? cur.group}</span>
        </span>
        <Evidence kind={cur.kind} title={cur.model} />
      </Line>
      <Line k="dτ/dt" ink={cur.ln_rate < 0 ? 'hot' : 'cool'}>
        <span className="gx-m">
          <b>{verdict(cur)}</b>{' '}
          <span className="gx-dim">
            {cur.clock}, against {cur.reference.charAt(0).toLowerCase() + cur.reference.slice(1)}
          </span>
        </span>
      </Line>
      <Line k="Δτ" ink="warm">
        <span className="gx-m">
          <b>{duration(Math.abs(cur.per_day_s))}</b> <span className="gx-dim">{cur.per_day_s < 0 ? 'lost' : 'gained'} each day</span>
        </span>
      </Line>
      <Line k="Σ" ink="mid">
        <span className="gx-m">
          <b>{duration(Math.abs(cur.accumulated_s))}</b>{' '}
          <span className="gx-dim">
            {cur.accumulated_s < 0 ? 'behind' : 'ahead'} over {duration(cur.span_s, 3)}
          </span>
        </span>
      </Line>
      <Line k="z" ink="none">
        <span className="gx-m">
          <b>{sci(cur.redshift, 4)}</b> <span className="gx-dim">redshift of its light, seen from the reference</span>
        </span>
      </Line>
      {cur.measured && (
        <Line k="seen" ink="warm">
          <span className="gx-m gx-dim">{cur.measured}</span>
        </Line>
      )}
    </>
  )

  return (
    <>
      <Modes label="What to look at" value={scene} options={SCENES} onChange={setScene} />
      {tools}
      <Stage
        readout={
          <>
            {readout}
            <Problem error={error} />
          </>
        }
      >
        {scene === 'ladder' ? (
          <LadderView data={data} sel={sel} setSel={setSel} />
        ) : (
          <RaceView cur={cur} lapse={Number(lapse)} running={playing && !still} />
        )}
      </Stage>
      <Guide title="One ladder for every clock">
        <Now title={cur ? `${cur.name}: ${verdict(cur)}` : 'Asking the engine'} kind={cur?.kind}>
          {cur?.model}
        </Now>
        <p>
          Every rung is a clock compared against a reference: a clock at rest beside it, at sea level, or far from
          everything. The height is how far the two drift apart, on a scale where each step is a factor of ten. Red
          clocks run slow; blue ones run fast, like a clock lifted higher than its partner.
        </p>
        <p>
          Near the foot, the differences are parts in a quintillion and take optical clocks to see. Halfway up are the
          satellites, whose clocks are corrected every day. At the top are clocks that barely tick at all: particles
          moving close to light, and planets beside giant black holes.
        </p>
        <p>
          Where a clock has been measured, the experiment is quoted, so the model can be checked against nature, not
          only against itself.
        </p>
        <Tex block>{String.raw`\left|\ln \frac{d\tau}{dt}\right| \approx \left|1-\frac{d\tau}{dt}\right|\ \text{when small},\qquad \frac{d\tau}{dt}=\sqrt{1-\frac{2GM}{rc^2}-\frac{v^2}{c^2}}`}</Tex>
      </Guide>
    </>
  )
}

// ── the ladder ──

interface Label {
  s: Scenario
  side: -1 | 1
  y0: number
  y: number
}

function spread(ys: number[], gap: number, lo: number, hi: number) {
  const n = ys.length
  const g = Math.min(gap, (hi - lo) / Math.max(1, n - 1))
  const out = [...ys]
  for (let i = 0; i < n; i++) out[i] = Math.max(out[i]!, i ? out[i - 1]! + g : lo)
  for (let i = n - 1; i >= 0; i--) out[i] = Math.min(out[i]!, i < n - 1 ? out[i + 1]! - g : hi)
  for (let i = 0; i < n; i++) out[i] = Math.max(out[i]!, i ? out[i - 1]! + g : lo)
  return out
}

function layout(data: Scenario[], W: number, Hs: number) {
  const wide = W >= 760
  const gap = wide ? 21 : 20
  const most = wide ? Math.max(data.filter((s) => LEFT.has(s.group)).length, data.filter((s) => !LEFT.has(s.group)).length) : data.length
  const H = Math.max(Hs, most * gap + 90)
  const top = 50
  const bottom = H - 30
  const spine = wide ? W / 2 : 70
  const reach = wide ? 40 : 26
  const labels: Label[] = []
  for (const side of wide ? ([-1, 1] as const) : ([1] as const)) {
    const col = data
      .filter((s) => !wide || (side < 0) === LEFT.has(s.group))
      .map((s) => ({ s, side, y0: bottom - unit(s) * (bottom - top), y: 0 }))
      .sort((a, b) => a.y0 - b.y0)
    const ys = spread(
      col.map((l) => l.y0),
      gap,
      top,
      bottom,
    )
    col.forEach((l, i) => (l.y = ys[i]!))
    labels.push(...col)
  }
  return { wide, W, H, spine, top, bottom, reach, labels }
}

function LadderView({ data, sel, setSel }: { data: Scenario[] | null; sel: string; setSel: (id: string) => void }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const [hover, setHover] = useState<string | null>(null)
  const L = useMemo(() => (data && size.w ? layout(data, size.w, size.h) : null), [data, size.w, size.h])
  const live = useLatest({ L, sel, hover })
  const still = reducedMotion()

  useFrame((time) => {
    const c = canvas.current
    const { L, sel, hover } = live.current
    if (!c || !L) return
    const { W, H, spine, top, bottom, reach } = L
    const g = fit(c, W, H)
    g.clearRect(0, 0, W, H)
    // Cool calm at the foot, warm violence at the top.
    const ember = g.createRadialGradient(spine, top, 0, spine, top, Math.min(L.wide ? 380 : 240, spine + 20, W - spine))
    ember.addColorStop(0, css(INKS.hot, 0.16))
    ember.addColorStop(1, css(INKS.hot, 0))
    g.fillStyle = ember
    g.fillRect(0, 0, W, H)
    const calm = g.createRadialGradient(spine, bottom, 0, spine, bottom, Math.min(L.wide ? 320 : 200, spine + 20, W - spine))
    calm.addColorStop(0, css(INKS.cool, 0.1))
    calm.addColorStop(1, css(INKS.cool, 0))
    g.fillStyle = calm
    g.fillRect(0, 0, W, H)

    // Decade marks, every third one numbered.
    const yOf = (e: number) => bottom - ((e - LO) / (HI - LO)) * (bottom - top)
    g.font = `italic 12px ${FONT}`
    g.textAlign = 'right'
    g.textBaseline = 'middle'
    for (let e = LO; e <= 1; e++) {
      const y = Math.round(yOf(e))
      const major = e % 3 === 0
      g.fillStyle = css(INKS.mid, major ? 0.5 : 0.22)
      g.fillRect(spine - (major ? 7 : 3), y, major ? 14 : 6, 1)
      if (!major) continue
      if (L.wide) {
        g.fillStyle = css(INKS.mid, 0.04)
        g.fillRect(0, y, W, 1)
      } else {
        g.fillStyle = css(INKS.mid, 0.5)
        g.fillText(e === 0 ? '1' : `10${sup(e)}`, spine - 12, y)
      }
    }

    const sp = g.createLinearGradient(0, bottom, 0, top)
    sp.addColorStop(0, css(INKS.cool, 0.4))
    sp.addColorStop(0.55, css(INKS.warm, 0.7))
    sp.addColorStop(1, css(INKS.hot, 1))
    g.fillStyle = sp
    g.fillRect(spine - 1, top - 14, 2, bottom - top + 28)
    g.globalAlpha = 0.2
    g.fillRect(spine - 4, top - 14, 8, bottom - top + 28)
    g.globalAlpha = 1

    for (const l of L.labels) {
      const hot = l.s.id === sel || l.s.id === hover
      g.strokeStyle = hot ? css(tone(l.s), 1) : css(INKS.mid, 0.16)
      g.lineWidth = hot ? 1.4 : 1
      g.beginPath()
      g.moveTo(spine + l.side * 3, l.y0)
      g.bezierCurveTo(spine + l.side * reach * 0.55, l.y0, spine + l.side * reach * 0.45, l.y, spine + l.side * reach, l.y)
      g.stroke()
    }
    g.lineWidth = 1
    for (const l of L.labels) {
      const on = l.s.id === sel
      g.fillStyle = css(tone(l.s), on || l.s.id === hover ? 1 : 0.85)
      g.beginPath()
      g.arc(spine, l.y0, on ? 4.5 : 2.6, 0, Math.PI * 2)
      g.fill()
      if (on && !still) {
        const k = (time * 0.8) % 1
        g.strokeStyle = css(tone(l.s), 0.6 * (1 - k))
        g.beginPath()
        g.arc(spine, l.y0, 4 + 16 * k, 0, Math.PI * 2)
        g.stroke()
      }
    }
  })

  return (
    <div className="gx-fill gx-ladder" ref={ref}>
      <div className="gx-ladder-in" style={{ height: L?.H ?? '100%' }}>
        <canvas ref={canvas} aria-hidden />
        {L && (
          <>
            <p className="gx-ladder-head" style={L.wide ? { right: L.W - L.spine + L.reach + 6, textAlign: 'right' } : { left: L.spine + L.reach + 6 }}>
              {L.wide ? 'On Earth, and in motion' : 'Slower toward the top'}
            </p>
            {L.wide && (
              <p className="gx-ladder-head" style={{ left: L.spine + L.reach + 6 }}>
                Out in the universe
              </p>
            )}
            {L.labels.map((l) => (
              <button
                key={l.s.id}
                type="button"
                className="gx-rung"
                aria-pressed={l.s.id === sel}
                onClick={() => setSel(l.s.id)}
                onPointerEnter={() => setHover(l.s.id)}
                onPointerLeave={() => setHover((h) => (h === l.s.id ? null : h))}
                style={
                  l.side < 0
                    ? { right: L.W - L.spine + L.reach + 4, top: l.y - 11, maxWidth: L.spine - L.reach - 12, flexDirection: 'row-reverse' }
                    : { left: L.spine + L.reach + 4, top: l.y - 11, maxWidth: L.W - L.spine - L.reach - 8 }
                }
              >
                <span className="nm">{l.s.name}</span>
                <span className="v" style={{ color: css(tone(l.s), 1) }}>
                  {value(l.s)}
                </span>
              </button>
            ))}
          </>
        )}
      </div>
    </div>
  )
}

// ── the race ──

/** Two dials in time-lapse: the reference and the chosen clock, ticking at the engine's rate. Hands
 * that would spin faster than the eye can follow fade to a ghost. */
function RaceView({ cur, lapse, running }: { cur: Scenario | null; lapse: number; running: boolean }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const sim = useRef(0)
  const live = useLatest({ cur, lapse, running, size })
  useEffect(() => {
    sim.current = 0
  }, [cur?.id, lapse])

  useFrame((_, dt) => {
    const c = canvas.current
    const { cur, lapse, running, size } = live.current
    if (!c || !size.w || !cur) return
    const W = size.w
    const H = size.h
    const g = fit(c, W, H)
    g.clearRect(0, 0, W, H)
    if (running) sim.current += dt * lapse
    const t = sim.current
    const narrow = W < 560
    const R = Math.max(60, Math.min(W / (narrow ? 4.6 : 6), H / 3.4, 170))
    const cy = H * 0.46
    const cxA = W * (narrow ? 0.27 : 0.3)
    const cxB = W * (narrow ? 0.73 : 0.7)
    // For tiny offsets keep the digits by subtracting t·offset rather than multiplying by a rate near 1.
    const tB = Math.abs(cur.ln_rate) < 1e-3 ? t - t * cur.offset : t * cur.rate
    dial(g, cxA, cy, R, t, lapse, INKS.mid, 'the reference')
    dial(g, cxB, cy, R, tB, lapse * cur.rate, tone(cur), cur.clock.length < 28 ? cur.clock : 'this clock')
    const gap = t * cur.offset
    g.textAlign = 'center'
    g.font = `italic ${narrow ? 15 : 18}px ${FONT}`
    g.fillStyle = css(INKS.mid, 0.85)
    const line = big(cur)
      ? `After ${duration(t)} on the reference, this clock has ticked ${duration(tB)}`
      : `After ${duration(t)} on the reference, this clock is ${duration(Math.abs(gap))} ${gap > 0 ? 'behind' : 'ahead'}`
    g.fillText(line, W / 2, Math.min(H - 30, cy + R + 84), W - 32)
  })

  return (
    <div className="gx-fill" ref={ref} role="img" aria-label={cur ? `${cur.name} ticking beside its reference` : 'Two clocks'}>
      <canvas ref={canvas} />
    </div>
  )
}

function dial(g: CanvasRenderingContext2D, cx: number, cy: number, R: number, t: number, speed: number, ink: Rgb, label: string) {
  const halo = g.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * 1.5)
  halo.addColorStop(0, css(ink, 0.1))
  halo.addColorStop(1, css(ink, 0))
  g.fillStyle = halo
  g.fillRect(cx - R * 1.5, cy - R * 1.5, R * 3, R * 3)
  g.fillStyle = 'rgba(0,0,0,0.55)'
  g.beginPath()
  g.arc(cx, cy, R, 0, Math.PI * 2)
  g.fill()
  g.strokeStyle = css(ink, 0.6)
  g.lineWidth = 1.5
  g.stroke()
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2
    const major = i % 15 === 0
    const hour = i % 5 === 0
    const r0 = R * (major ? 0.8 : hour ? 0.86 : 0.92)
    g.strokeStyle = css(INKS.mid, major ? 0.85 : hour ? 0.45 : 0.15)
    g.lineWidth = major ? 2 : 1
    g.beginPath()
    g.moveTo(cx + Math.sin(a) * r0, cy - Math.cos(a) * r0)
    g.lineTo(cx + Math.sin(a) * R * 0.96, cy - Math.cos(a) * R * 0.96)
    g.stroke()
  }
  const hands: [number, number, number, Rgb][] = [
    [43200, 0.5, 3.4, INKS.mid],
    [3600, 0.74, 2.2, INKS.mid],
    [60, 0.88, 1.2, ink],
  ]
  g.lineCap = 'round'
  for (const [period, len, wid, c] of hands) {
    const rps = Math.abs(speed) / period
    const a = ((t % period) / period) * Math.PI * 2
    g.strokeStyle = css(c, rps < 0.4 ? 1 : rps > 2.5 ? 0.1 : 1 - (0.9 * (rps - 0.4)) / 2.1)
    g.lineWidth = wid
    g.beginPath()
    g.moveTo(cx - Math.sin(a) * R * 0.12, cy + Math.cos(a) * R * 0.12)
    g.lineTo(cx + Math.sin(a) * R * len, cy - Math.cos(a) * R * len)
    g.stroke()
  }
  g.lineCap = 'butt'
  g.lineWidth = 1
  g.fillStyle = css(ink, 1)
  g.beginPath()
  g.arc(cx, cy, 3.2, 0, Math.PI * 2)
  g.fill()
  g.textAlign = 'center'
  g.textBaseline = 'alphabetic'
  g.font = `italic 500 16px ${FONT}`
  g.fillStyle = css(INKS.mid, 0.85)
  g.fillText(label, cx, cy - R - 16)
  g.font = `17px ${FONT}`
  g.fillStyle = css(ink, 1)
  g.fillText(duration(t, 4), cx, cy + R + 32)
}

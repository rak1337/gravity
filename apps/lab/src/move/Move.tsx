// How we move: one unbroken zoom from a point on the turning Earth out to the expanding universe.
// The engine's `motion.zoom` gives seven stages of tracks, with who holds each stretch of time;
// this view flies a camera through them and shows each in one of four ways.

import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import type { ZoomStage } from '@gravity/engine'
import { fit, hashParam, reducedMotion, useEngine, useFrame, useSize } from '../lib/hooks.ts'
import { sci } from '../lib/format.ts'
import { AMBIENT, backdrop, drawStage, placeLabels, prepare, smooth, type Label, type Layer, type Prepared, type View } from './draw.ts'
import { DIMS, ROWS, SHOTS, long, when, word, type Dim, type Facts } from './shots.ts'
import { mixInk } from '../lib/ink2d.ts'
import './move.css'

const ARGS = {}
const MOVE_S = 3.6
const ease = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2)
const lerpLog = (a: number, b: number, u: number) => Math.exp(Math.log(a) + (Math.log(b) - Math.log(a)) * u)

interface Clock {
  p: number
  anim: { from: number; to: number; start: number; dur: number } | null
  held: number
  playing: boolean
  tau: Record<string, number>
  dim: Dim
  dimFrom: Dim
  dimMix: number
  yaw: number
  pitch: number
  wheelAt: number
  time: number
}

/** Default camera angles for the depth views: ahead of the motion, looking back down the wake. */
const YAW: Record<number, number> = { 3: 0.2, 4: 0.5 }
const PITCH: Record<number, number> = { 3: 0.16, 4: 0.3 }

export default function Move({ onLeave }: { onLeave: () => void }) {
  const zoom = useEngine('motion.zoom', ARGS)
  const stages = zoom.data?.stages ?? null
  const prepared = useMemo(() => {
    if (!stages) return null
    const m: Record<string, Prepared> = {}
    for (const s of stages) m[s.id] = prepare(s)
    return m
  }, [stages])

  const [boxRef, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const still = useMemo(reducedMotion, [])
  const start = useMemo(() => {
    const i = SHOTS.findIndex((s) => s.key === hashParam('shot'))
    const d = Number(hashParam('dim'))
    return { p: Math.max(0, i), dim: (d >= 1 && d <= 4 ? d : 3) as Dim }
  }, [])
  const clock = useRef<Clock>({
    p: start.p,
    anim: null,
    held: 0,
    playing: !still,
    tau: {},
    dim: start.dim,
    dimFrom: start.dim,
    dimMix: 1,
    yaw: YAW[start.dim] ?? 0,
    pitch: PITCH[start.dim] ?? 0,
    wheelAt: 0,
    time: 0,
  })
  // What the words show, refreshed a few times a second rather than every frame.
  const [ui, setUi] = useState({ shot: start.p, tau: 0, playing: !still, dim: start.dim })
  const [how, setHow] = useState(false)
  const cursor = useRef<HTMLDivElement>(null)
  const lastUi = useRef(0)

  useEffect(() => {
    if (!stages) return
    // start each stage one wake in, so there is a past to trail behind even where its span begins today
    for (const s of stages) {
      const t0 = s.t[0]!
      const t1 = s.t[s.t.length - 1]!
      const wake = Math.min(0.12 * (t1 - t0), Math.max(0, ...SHOTS.filter((h) => h.stage === s.id).map((h) => h.trail)))
      clock.current.tau[s.id] ??= Math.min(t1, Math.max(s.now, t0 + wake))
    }
  }, [stages])

  const goTo = (to: number) => {
    const c = clock.current
    const t = Math.max(0, Math.min(SHOTS.length - 1, to))
    c.held = 0
    if (still) {
      c.p = t
      c.anim = null
      return
    }
    const dur = Math.min(2.4, 0.9 + Math.abs(t - c.p) * 0.5) * (Math.abs(t - c.p) <= 1 ? MOVE_S / 2.4 : 1)
    c.anim = { from: c.p, to: t, start: c.time, dur }
  }
  const setDim = (d: Dim) => {
    const c = clock.current
    if (d === c.dim) return
    c.dimFrom = c.dim
    c.dim = d
    c.dimMix = still ? 1 : 0
    if (d >= 3) {
      c.pitch = PITCH[d]!
      c.yaw = YAW[d]!
    }
    setUi((u) => ({ ...u, dim: d }))
  }
  const toggle = () => {
    const c = clock.current
    c.playing = !c.playing
    c.held = 0
    setUi((u) => ({ ...u, playing: c.playing }))
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const c = clock.current
      if (e.code === 'Escape') onLeave()
      else if (e.code === 'Space') {
        e.preventDefault()
        toggle()
      } else if (e.key >= '1' && e.key <= '4') setDim(Number(e.key) as Dim)
      else if (e.code === 'ArrowRight' || e.code === 'ArrowUp' || e.key === '+' || e.key === '=') {
        e.preventDefault()
        goTo(Math.floor(c.anim?.to ?? c.p) + 1)
      } else if (e.code === 'ArrowLeft' || e.code === 'ArrowDown' || e.key === '-') {
        e.preventDefault()
        goTo(Math.ceil(c.anim?.to ?? c.p) - 1)
      }
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  })

  // the wheel and a pinch both move along the zoom
  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const c = clock.current
      c.anim = null
      c.p = Math.max(0, Math.min(SHOTS.length - 1, c.p + Math.sign(e.deltaY) * Math.min(1, Math.abs(e.deltaY) / 400) * 0.35))
      c.wheelAt = c.time
      c.held = 0
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [boxRef])

  const drag = useRef<{ x: number; y: number; id: number } | null>(null)
  const down = (e: RPointerEvent) => {
    drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId }
    ;(e.target as HTMLElement).setPointerCapture?.(e.pointerId)
  }
  const move = (e: RPointerEvent) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const c = clock.current
    if (c.dim >= 3) {
      c.yaw += (e.clientX - d.x) * 0.006
      c.pitch = Math.max(-1.3, Math.min(1.45, c.pitch + (e.clientY - d.y) * 0.005))
    }
    d.x = e.clientX
    d.y = e.clientY
  }
  const up = () => (drag.current = null)

  useFrame((_, dt) => {
    const cv = canvas.current
    if (!cv || !prepared || size.w === 0) return
    const c = clock.current
    c.time += dt
    // move along the zoom
    if (c.anim) {
      const u = Math.min(1, (c.time - c.anim.start) / c.anim.dur)
      c.p = c.anim.from + (c.anim.to - c.anim.from) * ease(u)
      if (u >= 1) {
        c.p = c.anim.to
        c.anim = null
        c.held = 0
      }
    } else if (c.wheelAt && c.time - c.wheelAt > 0.45 && Math.abs(c.p - Math.round(c.p)) > 1e-3) {
      c.wheelAt = 0
      c.anim = { from: c.p, to: Math.round(c.p), start: c.time, dur: 0.8 }
    } else if (c.playing && c.p < SHOTS.length - 1) {
      c.held += dt
      if (c.held > SHOTS[Math.round(c.p)]!.hold) c.anim = { from: c.p, to: Math.round(c.p) + 1, start: c.time, dur: MOVE_S }
    }
    c.dimMix = Math.min(1, c.dimMix + dt / 0.55)

    const k = Math.min(SHOTS.length - 2, Math.floor(c.p))
    const u = c.p - k
    const A = SHOTS[k]!
    const B = SHOTS[k + 1]!
    const PA = prepared[A.stage]!
    const PB = prepared[B.stage]!
    const zu = smooth(0, 1, u)
    const V = lerpLog(A.view * PA.um, B.view * PB.um, zu)
    const same = A.stage === B.stage

    // advance each visible stage's own clock, wrapping round its span
    const tick = (P: Prepared, rate: number, trail: number) => {
      if (!c.playing) return
      let t = (c.tau[P.s.id] ?? P.s.now) + rate * dt
      if (t > P.t1) t = P.t0 + Math.min(trail, (P.t1 - P.t0) * 0.3)
      c.tau[P.s.id] = t
    }
    const layers: Layer[] = []
    if (same) {
      const rate = lerpLog(A.rate, B.rate, zu)
      const trail = lerpLog(A.trail, B.trail, zu)
      tick(PA, rate, trail)
      layers.push({ P: PA, t: c.tau[PA.s.id]!, alpha: 1, pan: 1, offset: [0, 0, 0], trail, window: lerpLog(A.window, B.window, zu), span: V })
    } else {
      const aIn = 1 - smooth(0.35, 0.8, u)
      const bIn = smooth(0.12, 0.6, u)
      if (aIn > 0.01) tick(PA, A.rate, A.trail)
      if (bIn > 0.01) tick(PB, B.rate, B.trail)
      const pan = smooth(0.55, 1, u)
      const tb = c.tau[PB.s.id]!
      // where B's focus, the stand-in for A, sits relative to B's anchor, in B's basis
      const fB = PB.focus
      const anchorB = (() => {
        const f = atStage(PB, PB.focus, tb)
        const cc = atStage(PB, PB.centre, tb)
        return [f[0] + (cc[0] - f[0]) * pan, f[1] + (cc[1] - f[1]) * pan, f[2] + (cc[2] - f[2]) * pan]
      })()
      const fp = atStage(PB, fB, tb)
      const d = [(fp[0] - anchorB[0]) * PB.um, (fp[1] - anchorB[1]) * PB.um, (fp[2] - anchorB[2]) * PB.um]
      const [e1, e2, nn] = PB.basis
      const off: [number, number, number] = [
        d[0] * e1[0] + d[1] * e1[1] + d[2] * e1[2],
        d[0] * e2[0] + d[1] * e2[1] + d[2] * e2[2],
        d[0] * nn[0] + d[1] * nn[1] + d[2] * nn[2],
      ]
      layers.push({ P: PB, t: tb, alpha: bIn, pan, offset: [0, 0, 0], trail: B.trail, window: B.window, span: V })
      layers.push({ P: PA, t: c.tau[PA.s.id]!, alpha: aIn, pan: 1, offset: [off[0], off[1], c.dim === 4 ? 0 : off[2]], trail: A.trail, window: A.window, span: V })
    }

    const g = fit(cv, size.w, size.h)
    const phone = size.w < 720
    const S = Math.min(size.w, size.h) * (phone ? 0.44 : 0.4)
    const cx = phone ? size.w / 2 : size.w * 0.47
    const cy = phone ? size.h * 0.44 : size.h * 0.5
    const ambient = mixInk(AMBIENT[A.stage]!, AMBIENT[B.stage]!, zu)
    const la = PA.look
    const lb = PB.look
    const look = [la[0] + (lb[0] - la[0]) * zu, la[1] + (lb[1] - la[1]) * zu, la[2] + (lb[2] - la[2]) * zu] as [number, number, number]
    const ll = Math.hypot(...look) || 1
    const base: View = { w: size.w, h: size.h, cx, cy, S, V, dim: c.dim, yaw: c.yaw, pitch: c.pitch, look: [look[0] / ll, look[1] / ll, look[2] / ll] }
    backdrop(g, base, ambient, c.time * 0.004)
    const labels: Label[] = []
    const views: [Dim, number][] = c.dimMix < 1 ? [[c.dimFrom, 1 - c.dimMix], [c.dim, c.dimMix]] : [[c.dim, 1]]
    for (const [dim, m] of views) {
      const v: View = { ...base, dim, pitch: dim >= 3 ? c.pitch : 0, cy: dim === 4 ? cy + S * 0.25 : cy }
      const ls: Label[] = []
      for (const L of layers) drawStage(g, v, { ...L, alpha: L.alpha * m }, ls)
      for (const l of ls) labels.push({ ...l, rank: l.rank * m })
    }
    placeLabels(g, labels, size.w, size.h)

    const shot = u < 0.5 ? k : k + 1
    const ps = prepared[SHOTS[shot]!.stage]!
    const tau = c.tau[ps.s.id] ?? ps.s.now
    if (cursor.current) cursor.current.style.left = `${((tau - ps.t0) / (ps.t1 - ps.t0)) * 100}%`
    if (c.time - lastUi.current > 0.22 || shot !== ui.shot) {
      lastUi.current = c.time
      setUi((o) => (o.shot === shot && Math.abs(o.tau - tau) < 1e-12 && o.playing === c.playing ? o : { shot, tau, playing: c.playing, dim: c.dim }))
    }
  }, !!prepared)

  const shot = SHOTS[ui.shot]!
  const stage = stages?.find((s) => s.id === shot.stage) ?? null
  const facts: Facts = (id, key, digits = 3) => {
    if (!stage) return '…'
    const src = id ? stage.tracks.find((t) => t.id === id)?.facts : stage.facts
    const v = src?.[key]
    return typeof v === 'number' ? sci(v, digits) : '…'
  }
  const scrub = (e: RPointerEvent<HTMLDivElement>) => {
    if (!stage) return
    const r = e.currentTarget.getBoundingClientRect()
    const f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))
    clock.current.tau[stage.id] = stage.t[0]! + f * (stage.t[stage.t.length - 1]! - stage.t[0]!)
  }

  return (
    <div className="mv" data-dim={ui.dim}>
      <div ref={boxRef} className="mv-view" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <canvas ref={canvas} aria-label={`${shot.title}, shown as ${DIMS[ui.dim - 1]!.name.toLowerCase()}`} role="img" />
      </div>

      <header className="mv-head">
        <button type="button" className="mv-back" onClick={onLeave} aria-label="Back to the map">
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
            <path d="M12.5 4.5 7 10l5.5 5.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          The map
        </button>
        <p className="mv-kicker">How we move</p>
        <h1 key={shot.key} className="mv-title">
          {shot.title}
        </h1>
        <p key={`${shot.key}-l`} className="mv-line">
          {stage ? shot.line(stage, facts) : zoom.error ? 'The engine could not work this out.' : 'Working out where everything is…'}
        </p>
        {stage && (
          <button type="button" className="mv-how" aria-expanded={how} onClick={() => setHow((h) => !h)}>
            How this is worked out
          </button>
        )}
        {how && stage && (
          <p className="mv-model">
            {stage.model} <span>{stage.kind === 'numerical' ? 'Integrated numerically.' : stage.kind === 'exact' ? 'Exact.' : `${stage.kind}.`}</span>
          </p>
        )}
      </header>

      <div className="mv-dims" role="radiogroup" aria-label="How to show it">
        {DIMS.map((d) => (
          <button
            key={d.key}
            type="button"
            role="radio"
            aria-checked={ui.dim === d.key}
            className="mv-dim"
            title={d.hint}
            onClick={() => setDim(d.key)}
          >
            <span className="mv-dim-n">{d.key}D</span>
            <span className="mv-dim-name">{d.name}</span>
          </button>
        ))}
        <p className="mv-hint">{DIMS[ui.dim - 1]!.hint}</p>
      </div>

      <nav className="mv-ladder" aria-label="Scale">
        {SHOTS.map((s, i) => (
          <button key={s.key} type="button" className="mv-rung" aria-current={i === ui.shot ? 'step' : undefined} onClick={() => goTo(i)}>
            <i aria-hidden="true" />
            <span>{s.name}</span>
          </button>
        ))}
      </nav>

      {stage && <Timeline stage={stage} tau={ui.tau} cursor={cursor} scrub={scrub} playing={ui.playing} toggle={toggle} />}
    </div>
  )
}

function atStage(P: Prepared, k: number, t: number): [number, number, number] {
  if (k < 0) return [0, 0, 0]
  const tr = P.tracks[k]!
  const f = Math.min(P.n - 1, Math.max(0, ((t - P.t0) / (P.t1 - P.t0)) * (P.n - 1)))
  const i = Math.min(P.n - 2, Math.floor(f))
  const u = f - i
  return [tr.x[i]! + (tr.x[i + 1]! - tr.x[i]!) * u, tr.y[i]! + (tr.y[i + 1]! - tr.y[i]!) * u, tr.z[i]! + (tr.z[i + 1]! - tr.z[i]!) * u]
}

function Timeline({
  stage,
  tau,
  cursor,
  scrub,
  playing,
  toggle,
}: {
  stage: ZoomStage
  tau: number
  cursor: React.RefObject<HTMLDivElement | null>
  scrub: (e: RPointerEvent<HTMLDivElement>) => void
  playing: boolean
  toggle: () => void
}) {
  const t0 = stage.t[0]!
  const t1 = stage.t[stage.t.length - 1]!
  const x = (t: number) => `${((Math.max(t0, Math.min(t1, t)) - t0) / (t1 - t0)) * 100}%`
  const rows = useMemo(() => {
    const names: string[] = []
    for (const s of stage.spans) if (!names.includes(s.row)) names.push(s.row)
    for (const m of stage.marks) if (!names.includes(m.row)) names.push(m.row)
    return names.slice(0, 3)
  }, [stage])
  const holding = stage.spans.filter((s) => s.from <= tau && tau < s.to && rows.includes(s.row))
  const scrubbing = useRef(false)
  const nowAt = stage.now >= t0 && stage.now <= t1 ? x(stage.now) : null

  return (
    <section className="mv-time" aria-label="Who is where, and for how long">
      <div className="mv-time-top">
        <button type="button" className="mv-play" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}>
          {playing ? (
            <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true">
              <rect x="5" y="4" width="3.2" height="12" rx="1" fill="currentColor" />
              <rect x="11.8" y="4" width="3.2" height="12" rx="1" fill="currentColor" />
            </svg>
          ) : (
            <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true">
              <path d="M6 4.2v11.6a.6.6 0 0 0 .9.5l9.3-5.8a.6.6 0 0 0 0-1L6.9 3.7a.6.6 0 0 0-.9.5Z" fill="currentColor" />
            </svg>
          )}
        </button>
        <p className="mv-when">{when(stage, tau)}</p>
        <p className="mv-holds">
          {holding.map((s, i) => (
            <span key={s.row + s.id}>
              {i > 0 && ' '}
              <b>{word(s.id, stage)}</b> for {long(stage, s.to - tau)} more{i < holding.length - 1 ? ';' : '.'}
            </span>
          ))}
        </p>
      </div>
      <div
        className="mv-rows"
        onPointerDown={(e) => {
          scrubbing.current = true
          e.currentTarget.setPointerCapture(e.pointerId)
          scrub(e)
        }}
        onPointerMove={(e) => scrubbing.current && scrub(e)}
        onPointerUp={() => (scrubbing.current = false)}
        onPointerCancel={() => (scrubbing.current = false)}
      >
        {rows.map((r) => (
          <div key={r} className="mv-row">
            <span className="mv-row-name">{ROWS[r] ?? r}</span>
            <div className="mv-track">
              {stage.spans
                .filter((s) => s.row === r)
                .map((s, i) => (
                  <span
                    key={i}
                    className="mv-span"
                    data-alt={i % 2 ? '' : undefined}
                    data-on={s.from <= tau && tau < s.to ? '' : undefined}
                    style={{ left: x(s.from), width: `calc(${x(s.to)} - ${x(s.from)})` }}
                    title={`${word(s.id, stage)}: ${long(stage, s.to - s.from)}`}
                  >
                    {(s.to - s.from) / (t1 - t0) > 0.08 && <em>{word(s.id, stage)}</em>}
                  </span>
                ))}
              {stage.marks
                .filter((m) => m.row === r)
                .map((m, i) => (
                  <span key={`m${i}`} className="mv-mark" style={{ left: x(m.t) }} title={`${word(m.id, stage)}, ${when(stage, m.t).toLowerCase()}`} />
                ))}
            </div>
          </div>
        ))}
        <div className="mv-track mv-track-cursor" aria-hidden="true">
          {nowAt && <span className="mv-today" style={{ left: nowAt }} />}
          <div ref={cursor} className="mv-cursor" />
        </div>
      </div>
    </section>
  )
}

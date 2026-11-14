import { useEffect, useRef } from 'react'
import { fit, reducedMotion, useEngine, useFrame, useLatest, usePersist, useSize } from '../../lib/hooks.ts'
import { fix, sci } from '../../lib/format.ts'
import { Notes, Problem, Readout, Readouts, Slider, Tag, Tex } from '../../lib/ui.tsx'
import { INK } from '../../lib/color.ts'
import type { ResultOf } from '@gravity/engine'
import { MONO, SANS, interp, mix, projector, useOrbit } from './shared.ts'

type T = ResultOf<'wormhole.timemachine'>

export function Wormhole() {
  const [beta, setBeta] = usePersist('fr.wh.beta', 0.8)
  const [trip, setTrip] = usePersist('fr.wh.trip', 10)
  const [sep, setSep] = usePersist('fr.wh.sep', 1)
  const live = useEngine('wormhole.timemachine', { beta, trip_yr: trip, separation_ly: sep, n: 400, embed_n: 90 })
  const M = live.data
  return (
    <div className="fr-scene">
      <div className="split wide">
        <Spacetime M={M} />
        <div className="panel">
          <h4>Build a time machine</h4>
          <p className="muted small">
            Two mouths of one short wormhole sit {fix(sep, 1)} light-years apart. Fly mouth B out and back; through the
            throat, the two mouths always show the same time on their own clocks.
          </p>
          <Slider label="Mouth B’s speed" value={beta} min={0.05} max={0.999} onChange={setBeta} format={(x) => `${fix(x, 3)} c`} />
          <Slider label="Trip, lab time" value={trip} min={0.5} max={200} log onChange={setTrip} format={(x) => `${fix(x, x < 10 ? 1 : 0)} yr`} />
          <Slider label="Mouth separation" value={sep} min={0} max={40} onChange={setSep} format={(x) => `${fix(x, 1)} ly`} />
          <Problem error={live.error} />
          {M && (
            <>
              <div>
                <div className="muted small">
                  {M.time_machine ? 'Step into B, come out of A in your own past by' : 'Through the throat you gain'} <Tag kind={M.kind} />
                </div>
                <div className="big-num" style={{ color: M.time_machine ? INK.slow : INK.light }}>
                  {M.time_machine ? `${fix(M.reach_back_yr, 2)} yr` : `${fix(-M.reach_back_yr, 2)} yr short`}
                </div>
              </div>
              <Readouts>
                <Readout label="γ of the trip" value={sci(M.gamma, 4)} />
                <Readout label="Mouth clocks differ by" value={`${fix(M.offset_yr, 3)} yr`} sub="the twin-paradox lag" tone="gold" />
                <Readout label="Light outside takes" value={`${fix(sep, 2)} yr`} sub="from B back to A" />
                <Readout
                  label="Closed loops"
                  value={M.chronology_horizon_yr !== null ? `from year ${fix(M.chronology_horizon_yr, 1)}` : 'never'}
                  sub={M.chronology_horizon_yr !== null ? 'the chronology horizon' : 'the offset is less than the light time'}
                  tone={M.chronology_horizon_yr !== null ? 'slow' : 'light'}
                />
              </Readouts>
            </>
          )}
        </div>
      </div>
      <div className="cols-2">
        <Embedding M={M} />
        <div className="section">
          <header>
            <h3>Why a wormhole becomes a time machine</h3>
          </header>
          <p>
            Morris, Thorne and Yurtsever (1988) noticed that a traversable wormhole is two clocks joined at the hip. Move
            one mouth on a round trip and it ages less, exactly like the travelling twin. The throat still joins equal
            readings of the mouths’ own clocks, so once the lag exceeds the light time between the mouths, a signal can
            go out through ordinary space and come back through the throat before it left.
          </p>
          <p>
            In the diagram the throat links (thin lines) tilt as B travels. When one tips past the light cone (red), a
            closed timelike curve exists. Hawking’s chronology-protection conjecture says vacuum fluctuations circulating
            through the loop diverge at the horizon and destroy the throat first; whether they do is still open.
          </p>
        </div>
      </div>
      <Notes>
        <p>Mouth A stays at x = 0; B leaves from x = D at speed β and returns after a lab time T. Its own clock lags by</p>
        <Tex block>{String.raw`\Delta = T\,\big(1 - 1/\gamma\big),\qquad \text{time machine} \iff \Delta > D/c`}</Tex>
        <p>
          computed as −expm1(ln dτ/dt) so that slow trips keep their digits. The throat is assumed short and the
          space outside flat. The embedding diagram is the Ellis throat, r(ℓ) = √(ℓ² + b²), z = b·asinh(ℓ/b).
        </p>
      </Notes>
    </div>
  )
}

export function Spacetime({ M }: { M: T | null }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const st = useLatest({ M, size })
  const still = reducedMotion()
  const clock = useRef(0)
  useFrame((_t, dt) => {
    const c = canvas.current
    const { M, size } = st.current
    if (!c || !size.w || !M) return
    if (!still) clock.current = (clock.current + dt / 4) % 1
    const g = fit(c, size.w, size.h)
    g.clearRect(0, 0, size.w, size.h)
    const n = M.t.length
    const tMax = M.t[n - 1]!
    let xm = 0
    for (const x of M.x) xm = Math.max(xm, x)
    const xMax = Math.max(xm * 1.08, 0.5)
    const xMin = -0.14 * xMax
    const L = 56
    const R = size.w - 24
    const top = 44
    const B = size.h - 40
    const X = (x: number) => L + ((x - xMin) / (xMax - xMin)) * (R - L)
    const Y = (t: number) => B - (t / tMax) * (B - top)
    // Axes.
    g.strokeStyle = '#ffffff1c'
    g.fillStyle = INK.muted
    g.font = `11px ${MONO}`
    const step = niceStep(tMax / 8)
    g.textAlign = 'right'
    for (let t = 0; t <= tMax + 1e-9; t += step) {
      g.beginPath()
      g.moveTo(L, Y(t))
      g.lineTo(R, Y(t))
      g.stroke()
      g.fillText(fix(t, step < 1 ? 1 : 0), L - 6, Y(t) + 4)
    }
    g.textAlign = 'left'
    g.fillText('lab time, years', 8, top - 18)
    g.textAlign = 'right'
    g.fillText('position, light-years →', R, B + 28)
    // Throat links: B's event with own-clock reading τ is joined to A's event at time τ.
    const tauEnd = M.tau[n - 1]!
    const linkStep = niceStep(tauEnd / 18)
    for (let k = linkStep; k < tauEnd; k += linkStep) {
      const tB = interp(M.tau, M.t, k)
      const xB = interp(M.t, M.x, tB)
      const back = tB - k > xB // the link reaches further back than light could
      g.strokeStyle = back ? 'rgba(255,92,58,0.75)' : 'rgba(127,227,212,0.28)'
      g.lineWidth = back ? 1.3 : 1
      g.beginPath()
      g.moveTo(X(xB), Y(tB))
      g.lineTo(X(0), Y(k))
      g.stroke()
    }
    g.lineWidth = 1
    // Chronology horizon.
    if (M.chronology_horizon_yr !== null) {
      const y = Y(M.chronology_horizon_yr)
      g.fillStyle = 'rgba(255,92,58,0.07)'
      g.fillRect(L, top, R - L, y - top)
      g.strokeStyle = 'rgba(255,92,58,0.5)'
      g.setLineDash([6, 5])
      g.beginPath()
      g.moveTo(L, y)
      g.lineTo(R, y)
      g.stroke()
      g.setLineDash([])
      g.fillStyle = INK.slow
      g.textAlign = 'right'
      g.fillText('chronology horizon: closed loops above', R - 4, y - 6)
    }
    // Worldlines.
    g.strokeStyle = INK.fast
    g.lineWidth = 2.5
    g.beginPath()
    g.moveTo(X(0), Y(0))
    g.lineTo(X(0), Y(tMax))
    g.stroke()
    g.strokeStyle = INK.gold
    g.beginPath()
    for (let i = 0; i < n; i++) {
      if (i) g.lineTo(X(M.x[i]!), Y(M.t[i]!))
      else g.moveTo(X(M.x[i]!), Y(M.t[i]!))
    }
    g.stroke()
    g.lineWidth = 1
    // Own-clock ticks on B.
    g.fillStyle = INK.gold
    for (let k = linkStep; k < tauEnd; k += linkStep) {
      const tB = interp(M.tau, M.t, k)
      g.beginPath()
      g.arc(X(interp(M.t, M.x, tB)), Y(tB), 2.5, 0, Math.PI * 2)
      g.fill()
    }
    g.font = `12px ${SANS}`
    g.textAlign = 'center'
    g.fillStyle = INK.fast
    g.fillText('mouth A', X(0), top - 4)
    g.fillStyle = INK.gold
    g.fillText('mouth B', X(M.x[n - 1]!), top - 4)
    // The loop: a light signal from A goes out to B, enters, and emerges from A before it left.
    if (M.chronology_horizon_yr !== null && M.reach_back_yr > 0) {
      const D = M.x[n - 1]!
      const t0 = M.chronology_horizon_yr + (tMax - M.chronology_horizon_yr - D) * 0.35
      if (t0 + D < tMax) {
        const t2 = t0 - M.reach_back_yr
        const u = still ? 1 : clock.current
        const p1 = Math.min(1, u * 2)
        const p2 = Math.max(0, u * 2 - 1)
        g.strokeStyle = INK.light
        g.lineWidth = 2
        g.beginPath()
        g.moveTo(X(0), Y(t0))
        g.lineTo(X(D * p1), Y(t0 + D * p1))
        g.stroke()
        if (p2 > 0) {
          g.setLineDash([3, 4])
          g.strokeStyle = INK.slow
          g.beginPath()
          const cx = X(D * 0.5)
          const steps = 30
          for (let i = 0; i <= steps * p2; i++) {
            const s = i / steps
            const xx = X(D) + (X(0) - X(D)) * s
            const yy = Y(t0 + D) + (Y(t2) - Y(t0 + D)) * s
            const bow = Math.sin(Math.PI * s) * Math.min(60, (cx - X(0)) * 0.6)
            if (i) g.lineTo(xx + bow * 0.2, yy - bow * 0.3)
            else g.moveTo(xx, yy)
          }
          g.stroke()
          g.setLineDash([])
        }
        g.lineWidth = 1
        if (u > 0.98 || still) {
          g.fillStyle = INK.slow
          g.beginPath()
          g.arc(X(0), Y(t2), 5, 0, Math.PI * 2)
          g.fill()
          g.textAlign = 'left'
          g.font = `12px ${SANS}`
          g.fillText(`arrives ${fix(M.reach_back_yr, 2)} yr before it was sent`, X(0) + 10, Y(t2) + 4)
        }
        g.fillStyle = INK.light
        g.beginPath()
        g.arc(X(0), Y(t0), 4, 0, Math.PI * 2)
        g.fill()
      }
    }
  })
  return (
    <div className="stage" ref={ref} style={{ height: 'min(80vh, 600px)' }} role="img" aria-label="Spacetime diagram of a wormhole time machine">
      <canvas ref={canvas} />
      <div className="stage-cap">
        <span>
          <b style={{ color: INK.gold }}>●</b> B’s own years; thin lines join equal clock readings through the throat
        </span>
      </div>
    </div>
  )
}

function niceStep(raw: number) {
  if (!(raw > 0)) return 1
  const p = 10 ** Math.floor(Math.log10(raw))
  const m = raw / p
  return (m < 1.5 ? 1 : m < 3 ? 2 : m < 7 ? 5 : 10) * p
}

/** The Ellis throat as a rotating surface of revolution, with a pulse falling through it. */
export function Embedding({ M }: { M: T | null }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const { orbit, handlers, touched } = useOrbit({ yaw: 0.3, pitch: 0.32 })
  const st = useLatest({ M, size })
  const still = reducedMotion()
  const phase = useRef(0)
  useEffect(() => {
    phase.current = 0
  }, [M])
  useFrame((_t, dt) => {
    const c = canvas.current
    const { M, size } = st.current
    if (!c || !size.w || !M) return
    if (!still && !touched()) orbit.current.yaw += dt * 0.25
    if (!still) phase.current = (phase.current + dt * 0.18) % 1
    const g = fit(c, size.w, size.h)
    g.clearRect(0, 0, size.w, size.h)
    const n = M.embed_l.length
    let zmax = 0
    for (const z of M.embed_z) zmax = Math.max(zmax, Math.abs(z))
    let rmax = 0
    for (const r of M.embed_r) rmax = Math.max(rmax, r)
    const scale = Math.min(size.w / (2.4 * rmax), size.h / (2.6 * zmax)) * 1.15
    // Lay the throat on its side so it reads as a tunnel between two sheets.
    const P = projector({ yaw: orbit.current.yaw, pitch: orbit.current.pitch }, size.w / 2, size.h / 2, scale, 14)
    const seg = 48
    const ringEvery = 3
    const pulse = still ? 0.5 : phase.current
    for (let i = 0; i < n; i += ringEvery) {
      const r = M.embed_r[i]!
      const z = M.embed_z[i]!
      const near = Math.abs(i / (n - 1) - pulse) < 0.035
      g.strokeStyle = near ? INK.light : mix('#2b3547', INK.grav, 1 - Math.abs(z) / zmax, 0.75)
      g.lineWidth = near ? 2 : 1
      g.beginPath()
      for (let s = 0; s <= seg; s++) {
        const a = (s / seg) * Math.PI * 2
        const [x, y] = P(r * Math.cos(a), r * Math.sin(a), z)
        if (s) g.lineTo(x, y)
        else g.moveTo(x, y)
      }
      g.stroke()
    }
    g.lineWidth = 1
    for (let s = 0; s < 24; s++) {
      const a = (s / 24) * Math.PI * 2
      g.strokeStyle = 'rgba(180,147,255,0.28)'
      g.beginPath()
      for (let i = 0; i < n; i++) {
        const [x, y] = P(M.embed_r[i]! * Math.cos(a), M.embed_r[i]! * Math.sin(a), M.embed_z[i]!)
        if (i) g.lineTo(x, y)
        else g.moveTo(x, y)
      }
      g.stroke()
    }
    g.fillStyle = INK.muted
    g.font = `11px ${MONO}`
    g.textAlign = 'left'
    g.fillText('through mouth A', 12, size.h - 14)
    g.textAlign = 'right'
    g.fillText('through mouth B', size.w - 12, 22)
  })
  return (
    <div className="stage obs-stage" ref={ref} {...handlers} style={{ height: 340, minHeight: 0 }} role="img" aria-label="Embedding diagram of a wormhole throat">
      <canvas ref={canvas} />
      <div className="stage-tl">
        <span>The Ellis throat, embedded</span>
        <span className="muted">drag to turn</span>
      </div>
    </div>
  )
}

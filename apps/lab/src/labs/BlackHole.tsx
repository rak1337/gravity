import { useMemo, useRef } from 'react'
import { fit, reducedMotion, useEngine, useFrame, useLatest, usePersist, useSize } from '../lib/hooks.ts'
import { duration, fix, sci } from '../lib/format.ts'
import { LabHead, Notes, Problem, Readout, Readouts, Section, Slider, Tag, Tex } from '../lib/ui.tsx'
import { Plot } from '../lib/Plot.tsx'
import { INK, rgb, ember } from '../lib/color.ts'
import { Observatory, Plunge, ShadowAtlas } from './Observatory.tsx'
import type { ResultOf } from '@gravity/engine'

const SGR_A = 4.297e6

export default function BlackHole() {
  return (
    <div className="lab">
      <LabHead
        kicker="Black holes"
        title="Where time stands still, seen from outside"
        lede={
          <>
            Every pixel is a photon traced backwards through the exact Kerr geometry on your graphics card. Watch from far
            away, fall in and read both clocks, or fly through a wormhole. The picture is the shader&rsquo;s; every number
            beside it comes from the Rust engine.
          </>
        }
      />
      <Observatory />
      <ShadowAtlas />
      <Spin />
      <Plunge />
      <div className="cols-2">
        <Miller />
        <Lensing />
      </div>
      <Orbits />
      <Notes>
        <Tex block>{String.raw`g=\frac{\nu_{\text{obs}}}{\nu_{\text{emit}}}=\frac{\sqrt{1-3M/r}}{1+\Omega\,\lambda},\qquad \Omega=\sqrt{M/r^3},\qquad I_{\text{obs}}=g^4 I_{\text{emit}}`}</Tex>
        <p>
          The image integrates Kerr null geodesics in Boyer&ndash;Lindquist coordinates from the conserved energy, angular
          momentum and Carter constant, with a thin Keplerian disk from the innermost stable orbit outwards; the wormhole
          is the Ellis metric. The camera is a zero-angular-momentum observer, boosted by its velocity when it falls.
          Disk colours are a visible-light stand-in: real disks around stellar black holes peak in X-rays.
        </p>
        <p>
          The dashed outline is Bardeen&rsquo;s critical curve for an observer at infinity, from the engine. The dive
          follows a fall from rest at infinity in the equatorial plane (E = 1, L = 0); off the equator the camera reuses
          that equatorial clock and speed, which is an approximation. Spin, Miller&rsquo;s planet and the clock rates use
          the exact Kerr metric in the equatorial plane.
        </p>
      </Notes>
    </div>
  )
}

function Spin() {
  const [eps, setEps] = usePersist('bh.eps', 0.1)
  const k = useEngine('kerr.properties', { one_minus_spin: eps, n: 300 })
  const K = k.data
  return (
    <Section title="Spin drags spacetime around" aside={<Tag kind={K?.kind} />}>
      <div className="split">
        <div style={{ display: 'grid', gap: 16 }}>
          <KerrMap K={K} />
          {K && (
            <Plot
              name={`kerr-rates-a${fix(K.spin, 6)}`}
              series={[
                { label: 'prograde orbit', x: K.r, y: K.prograde, color: INK.gold, width: 2 },
                { label: 'retrograde orbit', x: K.r, y: K.retrograde, color: INK.fast, width: 2 },
                { label: 'zero-angular-momentum', x: K.r, y: K.zamo, color: INK.grav, width: 1.6, dash: [5, 4] },
                { label: 'static (not rotating)', x: K.r, y: K.static, color: INK.slow, width: 1.6, dash: [2, 3] },
              ]}
              xScale="log"
              xLabel="r / M (equator)"
              yLabel="dτ/dt"
              yDomain={[0, 1]}
              markers={[
                { x: K.horizon_outer, label: 'horizon', color: INK.muted },
                { x: K.isco_prograde, label: 'ISCO', color: INK.gold },
              ]}
              height={280}
            />
          )}
        </div>
        <div className="panel">
<Slider label="Spin a / M" value={eps} min={1e-15} max={1} log onChange={setEps} format={(v) => (v < 1e-4 ? `1 − ${sci(v, 3)}` : fix(1 - v, 6))} hint="Slide left to approach the maximum; the scale is 1 − a, logarithmic." />
          <div className="chips">
            {(
              [
                ['none', 1],
                ['0.5', 0.5],
                ['0.9', 0.1],
                ['0.998 Thorne limit', 0.002],
                ['Gargantua', 1.3327e-14],
              ] as const
            ).map(([l, v]) => (
              <button key={l} type="button" className="chip" aria-pressed={Math.abs(Math.log(eps / v)) < 1e-3} onClick={() => setEps(v)}>
                {l}
              </button>
            ))}
          </div>
          <Problem error={k.error} />
          {K && (
            <Readouts>
              <Readout label="Outer horizon" value={`${fix(K.horizon_outer, 4)} M`} sub={`inner ${fix(K.horizon_inner, 4)} M`} />
              <Readout label="Ergosphere (equator)" value={`${fix(K.ergosphere_equator, 3)} M`} sub="nothing can stay still inside" />
              <Readout label="ISCO, with the spin" value={`${fix(K.isco_prograde, 4)} M`} sub={`clock ${fix(K.isco_rate_prograde.rate, 4)}`} tone="gold" />
              <Readout label="ISCO, against it" value={`${fix(K.isco_retrograde, 4)} M`} sub={`clock ${fix(K.isco_rate_retrograde.rate, 4)}`} tone="fast" />
              <Readout label="1 h at prograde ISCO" value={duration(3600 / K.isco_rate_prograde.rate)} sub="far away" tone="slow" />
              <Readout label="Horizon spins at" value={`Ω = ${fix(K.horizon_omega, 4)} c³/GM`} sub={`${fix(K.horizon_omega / (2 * Math.PI) / (SGR_A * 4.925e-6) * 3600, 2)} turns/h for Sgr A*`} />
            </Readouts>
          )}
        </div>
      </div>
    </Section>
  )
}

function KerrMap({ K }: { K: ResultOf<'kerr.properties'> | null }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const st = useLatest({ K, size })
  const still = reducedMotion()
  useFrame((t) => {
    const c = canvas.current
    const { K, size } = st.current
    if (!c || !K || !size.w) return
    const W = size.w
    const H = size.h
    const g = fit(c, W, H)
    g.clearRect(0, 0, W, H)
    const half = W / 2
    const S = Math.min(half * 0.46, H * 0.46) / 9.5
    const tt = still ? 0 : t
    // top view
    const cx = half / 2
    const cy = H / 2
    const ring = (r: number, col: string, dash: number[] = [], w = 1.2) => {
      g.setLineDash(dash)
      g.strokeStyle = col
      g.lineWidth = w
      g.beginPath()
      g.arc(cx, cy, r * S, 0, Math.PI * 2)
      g.stroke()
      g.setLineDash([])
    }
    // frame dragging swirl
    for (let i = 0; i < 90; i++) {
      const r0 = K.horizon_outer + ((i * 0.618) % 1) * 8
      const w = (2 * K.spin * r0) / ((r0 * r0 + K.spin ** 2) ** 2 - K.spin ** 2 * ((r0 - 1) ** 2 - (1 - K.spin ** 2)))
      const ang = i * 2.399 + tt * w * 30
      g.fillStyle = rgb(ember(0.3 + 0.7 * Math.min(1, w * 3)), 0.5)
      g.beginPath()
      g.arc(cx + Math.cos(ang) * r0 * S, cy + Math.sin(ang) * r0 * S, 1.2, 0, Math.PI * 2)
      g.fill()
    }
    g.fillStyle = 'rgba(180,147,255,0.10)'
    g.beginPath()
    g.arc(cx, cy, K.ergosphere_equator * S, 0, Math.PI * 2)
    g.fill()
    ring(K.ergosphere_equator, INK.grav, [3, 3])
    ring(K.photon_prograde, INK.light, [1, 3], 1)
    ring(K.photon_retrograde, INK.light, [1, 3], 1)
    ring(K.isco_prograde, INK.gold, [], 1.4)
    ring(K.isco_retrograde, INK.fast, [], 1.4)
    g.fillStyle = '#000'
    g.beginPath()
    g.arc(cx, cy, K.horizon_outer * S, 0, Math.PI * 2)
    g.fill()
    ring(K.horizon_outer, '#ffffff99')
    // orbiters at ISCO with their angular velocities
    const orb = (r: number, sgn: number, col: string) => {
      const w = sgn / (r ** 1.5 + sgn * K.spin)
      const a = tt * w * 30
      g.fillStyle = col
      g.beginPath()
      g.arc(cx + Math.cos(a) * r * S, cy + Math.sin(a) * r * S, 4, 0, Math.PI * 2)
      g.fill()
    }
    orb(K.isco_prograde, 1, INK.gold)
    orb(K.isco_retrograde, -1, INK.fast)
    // side view: ergosphere and horizon in the r–θ plane
    const sx = half + half / 2
    const S2 = Math.min(half * 0.4, H * 0.4) / 2.2
    g.fillStyle = 'rgba(180,147,255,0.10)'
    g.strokeStyle = INK.grav
    g.setLineDash([3, 3])
    g.beginPath()
    const es = K.ergo_shape
    for (let i = 0; i < es.length * 2; i++) {
      const j = i < es.length ? i : 2 * es.length - 1 - i
      const th = (j / (es.length - 1)) * Math.PI
      const x = sx + (i < es.length ? 1 : -1) * es[j]! * Math.sin(th) * S2
      const y = cy - es[j]! * Math.cos(th) * S2
      if (i) g.lineTo(x, y)
      else g.moveTo(x, y)
    }
    g.closePath()
    g.fill()
    g.stroke()
    g.setLineDash([])
    g.fillStyle = '#000'
    g.beginPath()
    g.arc(sx, cy, K.horizon_outer * S2, 0, Math.PI * 2)
    g.fill()
    g.strokeStyle = '#ffffff99'
    g.stroke()
    g.strokeStyle = '#ffffff22'
    g.beginPath()
    g.moveTo(sx, cy - 2.3 * S2)
    g.lineTo(sx, cy + 2.3 * S2)
    g.moveTo(sx - 2.3 * S2, cy)
    g.lineTo(sx + 2.3 * S2, cy)
    g.stroke()
    // labels
    g.fillStyle = INK.muted
    g.font = '11px "Instrument Sans Variable", sans-serif'
    g.textAlign = 'center'
    g.fillText('seen from above the pole', cx, H - 10)
    g.fillText('seen side-on (spin axis up)', sx, H - 10)
  })
  return (
    <div className="stage" ref={ref} style={{ height: 'min(46vw, 300px)' }} role="img" aria-label="Horizon, ergosphere, photon orbits and innermost stable orbits of a spinning black hole">
      <canvas ref={canvas} />
      <div className="stage-tl">
        <span className="legend">
          <span style={{ color: INK.gold }}>— ISCO with spin</span>
          <span style={{ color: INK.fast }}>— against spin</span>
          <span style={{ color: INK.light }}>··· photon orbits</span>
          <span style={{ color: INK.grav }}>- - ergosphere</span>
        </span>
      </div>
    </div>
  )
}

function Miller() {
  const [yph, setYph] = usePersist('bh.yph', 7)
  const m = useEngine('kerr.solve', { hours_per_years: yph })
  const M = m.data
  return (
    <Section title="Solve for Miller's planet" aside={<Tag kind={M?.kind} />}>
      <p className="small muted" style={{ marginTop: 0 }}>
        How fast must a black hole spin for a planet on its innermost stable orbit to age one hour while seven years
        pass far away? The engine solves the Kerr metric for it.
      </p>
      <Slider label="Years far away per hour on the planet" value={yph} min={0.001} max={1000} log onChange={setYph} format={(v) => `${sci(v, 3)} yr`} />
      <Problem error={m.error} />
      {M && (
        <Readouts>
          <Readout label="Spin needed" value={M.one_minus_spin < 1e-4 ? `1 − ${sci(M.one_minus_spin, 3)}` : fix(1 - M.one_minus_spin, 6)} tone="gold" />
          <Readout label="Orbit radius" value={`${fix(M.isco, 6)} M`} sub="horizon → 1 M as a → 1" />
          <Readout label="Clock rate" value={sci(M.rate, 4)} sub="dτ/dt" tone="slow" />
        </Readouts>
      )}
      <p className="small muted">
        Seven years per hour needs 1 − a ≈ 1.3 × 10⁻¹⁴, a spin within one part in a hundred trillion of the
        maximum. Astrophysical holes are expected to stop near a = 0.998.
      </p>
    </Section>
  )
}

function Lensing() {
  const l = useEngine('lensing.deflection', { n: 300 })
  const L = l.data
  return (
    <Section title="How far light bends" aside={<Tag kind={L?.kind} />}>
      {L && (
        <Plot
          name="deflection"
          series={[
            { label: 'exact', x: L.b, y: L.alpha, color: INK.light, width: 2 },
            { label: 'weak field 4M/b', x: L.b, y: L.weak, color: INK.muted, width: 1.4, dash: [5, 4] },
          ]}
          xScale="log"
          yScale="log"
          xLabel="impact parameter b / M"
          yLabel="deflection (rad)"
          markers={[{ x: L.b_critical, label: 'capture b = 3√3 M', color: INK.slow }]}
          height={260}
        />
      )}
      <Problem error={l.error} />
      <p className="small muted">
        Light passing at b bends by α. Far out it follows Einstein&rsquo;s 4GM/bc²; near the capture radius it winds
        around the hole any number of times, which is what makes the thin bright photon ring in the image.
      </p>
    </Section>
  )
}

function Orbits() {
  const [peri, setPeri] = usePersist('bh.peri', 10)
  const [apo, setApo] = usePersist('bh.apo', 30)
  const p = Math.min(peri, apo)
  const a = Math.max(peri, apo)
  const semi = (p + a) / 2
  const g = useEngine('geodesic.schwarzschild', {
    r: p,
    periapsis: p,
    apoapsis: a,
    max_tau: Math.min(4e5, 7 * 2 * Math.PI * semi ** 1.5),
    n: 4000,
    mass_solar: SGR_A,
  })
  const G = g.data
  const prec = G?.precession_per_orbit.length ? G.precession_per_orbit.reduce((s, x) => s + x, 0) / G.precession_per_orbit.length : NaN
  const ecc = (a - p) / (a + p)
  const weak = (6 * Math.PI) / (semi * (1 - ecc * ecc))
  return (
    <Section title="Orbits that don't close" aside={<Tag kind={G?.kind} />}>
      <div className="split">
        <OrbitView G={G} />
        <div className="panel">
          <Slider label="Closest approach" value={peri} min={4.05} max={100} log onChange={setPeri} format={(v) => `${fix(v, 2)} M`} />
          <Slider label="Farthest point" value={apo} min={4.05} max={300} log onChange={setApo} format={(v) => `${fix(v, 2)} M`} />
          <Problem error={g.error} />
          {G && (
            <Readouts>
              <Readout label="Perihelion advance" value={`${fix((prec * 180) / Math.PI, 2)}° / orbit`} sub={`weak field ${fix((weak * 180) / Math.PI, 2)}°`} tone="gold" />
              <Readout label="Orbiting clock" value={fix(G.tau[G.tau.length - 1]! / G.t[G.t.length - 1]!, 5)} sub="τ / t averaged" tone="slow" />
              <Readout label="One orbit at Sgr A*" value={duration(2 * Math.PI * semi ** 1.5 * G.m_seconds)} sub="Kepler estimate, far-away clock" />
              <Readout label="Fate" value={G.fate} sub={`constraint error ${sci(G.max_constraint_error, 2)}`} />
            </Readouts>
          )}
          <p className="small muted" style={{ margin: 0 }}>
            Bound orbits need a periapsis above 4 M; below the ISCO (6 M) they zoom and whirl before swinging out.
            Mercury&rsquo;s 43″ per century is the same effect at 10⁸ M.
          </p>
        </div>
      </div>
    </Section>
  )
}

function OrbitView({ G }: { G: ResultOf<'geodesic.schwarzschild'> | null }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const pts = useMemo(() => {
    if (!G) return null
    const xs = new Float32Array(G.r.length)
    const ys = new Float32Array(G.r.length)
    for (let i = 0; i < G.r.length; i++) {
      xs[i] = G.r[i]! * Math.cos(G.phi[i]!)
      ys[i] = G.r[i]! * Math.sin(G.phi[i]!)
    }
    return { xs, ys, rMax: Math.max(...G.r) }
  }, [G])
  const st = useLatest({ pts, G, size })
  const still = reducedMotion()
  useFrame((t) => {
    const c = canvas.current
    const { pts, G, size } = st.current
    if (!c || !pts || !G || !size.w) return
    const W = size.w
    const H = size.h
    const g = fit(c, W, H)
    g.clearRect(0, 0, W, H)
    const cx = W / 2
    const cy = H / 2
    const S = (Math.min(W, H) * 0.45) / pts.rMax
    const n = pts.xs.length
    const head = still ? n - 1 : Math.floor(((t * 0.06) % 1) * (n - 1))
    // full path, faint
    g.strokeStyle = 'rgba(242,182,90,0.18)'
    g.lineWidth = 1
    g.beginPath()
    for (let i = 0; i < n; i++) {
      const x = cx + pts.xs[i]! * S
      const y = cy - pts.ys[i]! * S
      if (i) g.lineTo(x, y)
      else g.moveTo(x, y)
    }
    g.stroke()
    // trail
    const trail = Math.floor(n / 6)
    for (let i = Math.max(1, head - trail); i <= head; i++) {
      const u = 1 - (head - i) / trail
      g.strokeStyle = `rgba(242,182,90,${u * 0.95})`
      g.lineWidth = 0.6 + 1.8 * u
      g.beginPath()
      g.moveTo(cx + pts.xs[i - 1]! * S, cy - pts.ys[i - 1]! * S)
      g.lineTo(cx + pts.xs[i]! * S, cy - pts.ys[i]! * S)
      g.stroke()
    }
    // hole, photon sphere, ISCO
    const circ = (r: number, col: string, dash: number[] = []) => {
      g.setLineDash(dash)
      g.strokeStyle = col
      g.beginPath()
      g.arc(cx, cy, r * S, 0, Math.PI * 2)
      g.stroke()
      g.setLineDash([])
    }
    circ(6, '#f2b65a55', [3, 3])
    circ(3, '#7fe3d455', [1, 3])
    g.fillStyle = '#000'
    g.beginPath()
    g.arc(cx, cy, 2 * S, 0, Math.PI * 2)
    g.fill()
    circ(2, '#ffffff88')
    const x = cx + pts.xs[head]! * S
    const y = cy - pts.ys[head]! * S
    g.fillStyle = '#fff'
    g.beginPath()
    g.arc(x, y, 3.5, 0, Math.PI * 2)
    g.fill()
    // the orbiter's clock rate here vs far away: dτ/dt between samples
    const i = Math.max(1, head)
    const rate = (G.tau[i]! - G.tau[i - 1]!) / (G.t[i]! - G.t[i - 1]! || 1)
    g.fillStyle = INK.ink
    g.font = '11px "JetBrains Mono Variable", monospace'
    g.textAlign = 'left'
    g.fillText(`r = ${fix(G.r[head]!, 2)} M   dτ/dt = ${fix(rate, 4)}`, 12, H - 12)
  })
  return (
    <div className="stage" ref={ref} style={{ height: 'min(80vw, 440px)' }} role="img" aria-label="Precessing orbit around a black hole">
      <canvas ref={canvas} />
      <div className="stage-tl">
        <span>Equatorial geodesic, integrated with an error check</span>
        <span className="muted">dashed: ISCO 6 M · dotted: photon sphere 3 M</span>
      </div>
    </div>
  )
}

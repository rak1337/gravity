import { useMemo, useRef, useState } from 'react'
import { fit, reducedMotion, useEngine, useFrame, useLatest, usePersist, useSize } from '../lib/hooks.ts'
import { duration, fix, sci } from '../lib/format.ts'
import { Notes, Problem, Readout, Readouts, Section, Slider, Seg, Tag, Tex } from '../lib/ui.tsx'
import { Plot } from '../lib/Plot.tsx'
import { INK, rgb, ember } from '../lib/color.ts'
import { Figure, StageLab, useStep, type Step } from '../lib/stage.tsx'
import type { ColourMode } from '../lib/spacetime.ts'
import { ShadowAtlas } from './Observatory.tsx'
import { HoleView, useFallReadout, type Pose } from './hole/HoleView.tsx'
import type { ResultOf } from '@gravity/engine'

const SGR_A = 4.297e6
const R_OUT = 26

const STEPS: readonly Step[] = [
  { id: 'look', title: 'A hole in the sky' },
  { id: 'spin', title: 'Spin it' },
  { id: 'rings', title: 'Rings within rings' },
  { id: 'fall', title: 'Fall in' },
  { id: 'miller', title: 'Miller’s planet' },
]

const LOOK = { spin: 0.6, incl: 84 }
const FALL = { spin: 0.6, from: 30 }
const MILLER_DRAWN = 0.9999

export default function BlackHole() {
  const [step, setStep] = useStep(STEPS)
  const id = STEPS[step]!.id
  const [spin, setSpin] = usePersist('bh.spin', 0.9)
  const [mode, setMode] = usePersist<ColourMode>('bh.mode', 'order')
  const [yph, setYph] = usePersist('bh.yph', 7)
  const [falling, setFalling] = useState(false)
  const [landed, setLanded] = useState(false)
  const [hud, writeHud] = useFallReadout()

  const pose: Pose =
    id === 'look'
      ? { spin: LOOK.spin, incl: LOOK.incl, dist: 34, fov: 40, mode: 'light' }
      : id === 'spin'
        ? { spin, incl: 86, dist: 30, fov: 44, mode: 'light' }
        : id === 'rings'
          ? { spin: 0.9, incl: 80, dist: 28, fov: 38, mode }
          : id === 'fall'
            ? { spin: FALL.spin, incl: 88, dist: FALL.from, fov: 70, mode: 'light' }
            : { spin: MILLER_DRAWN, incl: 84, dist: 20, fov: 56, mode: 'light' }

  // ── engine ──
  const disk = useEngine('kerr.disk', { spin: pose.spin, r_out: R_OUT, n: 48 })
  const shadow = useEngine('kerr.shadow', id === 'look' ? { spin: LOOK.spin, inclination_deg: LOOK.incl, n: 120 } : null)
  const props = useEngine('kerr.properties', id === 'rings' ? { spin: 0.9, n: 4 } : null)
  const fall = useEngine('kerr.infall', id === 'fall' ? { spin: FALL.spin, r_start: FALL.from, n: 900, mass_solar: SGR_A } : null)
  const miller = useEngine('kerr.solve', id === 'miller' ? { hours_per_years: yph } : null)

  const go = (i: number) => {
    setFalling(false)
    setLanded(false)
    setStep(i)
  }

  const D = disk.data
  const S = shadow.data
  const K = props.data
  const F = fall.data
  const M = miller.data
  const sgr = S?.targets.find((t) => t.name === 'Sgr A*')

  let copy: React.ReactNode = null
  let figure: React.ReactNode = null
  let control: React.ReactNode = null
  let error = null
  if (id === 'look') {
    copy = (
      <p>
        Nothing gets out of the dark patch. The thin bright ring hugging it is light that swung around the hole before
        heading your way. The disk&rsquo;s near side is brighter because that gas is rushing towards you.
      </p>
    )
    error = shadow.error
    figure = sgr && (
      <Figure
        value={`${fix(sgr.predicted_uas, 1)} µas`}
        label="Sgr A*’s shadow, as this hole predicts"
        sub={`The Event Horizon Telescope measured ${fix(sgr.eht_ring_uas, 1)} ± ${fix(sgr.eht_error_uas, 1)} µas`}
        tag={<Tag kind={S?.kind} />}
        tone="light"
      />
    )
  } else if (id === 'spin') {
    copy = (
      <p>
        A spinning hole drags space around with it, so gas can circle closer before it plunges. Falling deeper, it turns
        more of its mass into light. The disk&rsquo;s glow is the engine&rsquo;s Novikov&ndash;Thorne model.
      </p>
    )
    error = disk.error
    figure = D && (
      <Figure
        value={`${fix(D.efficiency * 100, 1)}%`}
        label="of the infalling mass leaves as light"
        sub={`Inner edge at ${fix(D.r_in, 2)} M. Around a ${fix(D.mass_solar, 0)} M☉ hole the hottest gas glows at ${fix(D.peak_photon_kev, 1)} keV: X-rays, not the visible colours drawn here.`}
        tag={<Tag kind={D.kind} />}
        tone="gold"
      />
    )
    control = (
      <Slider label="Spin a / M" value={spin} min={0} max={0.998} onChange={setSpin} format={(v) => fix(v, 3)} />
    )
  } else if (id === 'rings') {
    copy = (
      <p>
        Light from behind the hole bends over the top to reach you, and some loops all the way round first, so you see
        the disk again and again in ever thinner rings. Colour by image order to tell them apart.
      </p>
    )
    error = props.error
    figure = K && (
      <Figure
        value={`${fix(K.photon_prograde, 2)} M`}
        label="where light itself can orbit, with the spin"
        sub={`Against the spin it needs ${fix(K.photon_retrograde, 2)} M. The rings crowd towards these orbits.`}
        tag={<Tag kind={K.kind} />}
        tone="light"
      />
    )
    control = (
      <Seg
        label="Colour shows"
        value={mode}
        onChange={setMode}
        options={[
          ['light', 'Light'],
          ['order', 'Image order'],
          ['shift', 'Frequency shift'],
        ]}
      />
    )
  } else if (id === 'fall') {
    copy = (
      <p>
        Drop from {FALL.from} M with nothing to slow you. Your clock keeps normal time and carries you through the horizon
        in minutes. Anyone watching from far away never sees you cross.
      </p>
    )
    error = fall.error
    figure = F && (
      <>
        <Figure
          value={duration(F.tau_to_horizon * F.time_unit_s)}
          label="your time to the horizon of Sgr A*"
          sub="Far-away time grows without limit as you approach it."
          tag={<Tag kind={F.kind} />}
          tone="gold"
        />
        <div className="fall-hud" ref={hud} aria-live="off" />
      </>
    )
    control = (
      <button
        type="button"
        className="sl-go"
        onClick={() => {
          setLanded(false)
          setFalling(false)
          requestAnimationFrame(() => setFalling(true))
        }}
      >
        {falling ? 'Falling…' : landed ? 'Fall again' : 'Fall'}
      </button>
    )
  } else {
    copy = (
      <p>
        For a planet on the innermost orbit to age one hour while years pass far away, the hole must spin almost exactly
        at the limit. The engine solves for how close. Slide to ask for another ratio.
      </p>
    )
    error = miller.error
    figure = M && (
      <Figure
        value={M.one_minus_spin < 1e-4 ? sci(M.one_minus_spin, 2) : fix(M.one_minus_spin, 6)}
        label="how far below the maximum spin it must sit (1 − a)"
        sub={`Drawn here at a = ${MILLER_DRAWN}, as close as graphics precision allows. The planet skims just outside the horizon.`}
        tag={<Tag kind={M.kind} />}
        tone="slow"
      />
    )
    control = (
      <Slider label="Years far away per hour on the planet" value={yph} min={0.01} max={1000} log onChange={setYph} format={(v) => (v < 10 ? fix(v, 2) : fix(v, 0))} />
    )
  }

  return (
    <StageLab
      name="Black holes"
      steps={STEPS}
      step={step}
      onStep={go}
      stage={
        <HoleView
          pose={pose}
          profile={D && Math.abs(D.spin - pose.spin) < 1e-9 ? D.temperature_rel : null}
          fall={id === 'fall' ? F : null}
          falling={falling}
          onLanded={() => {
            setFalling(false)
            setLanded(true)
          }}
          onFallFrame={writeHud}
          resetKey={id}
        />
      }
      copy={
        <>
          {copy}
          <Problem error={error} />
        </>
      }
      figure={figure}
      control={control}
      details={<Details />}
    />
  )
}

function Details() {
  return (
    <>
      <ShadowAtlas />
      <Spin />
      <Orbits />
      <Lensing />
      <Notes>
        <Tex block>{String.raw`F(r)=-\frac{\dot M}{4\pi r}\,\frac{\Omega_{,r}}{(E-\Omega L)^2}\int_{r_{\rm in}}^{r}(E-\Omega L)\,L_{,r}\,dr`}</Tex>
        <p>
          Every pixel is a photon traced backwards through the exact Kerr geometry on your graphics card, in Mino time
          from its conserved energy, angular momentum and Carter constant. Light that crosses the equatorial disk takes
          the gas&rsquo;s colour, shifted by its orbital Doppler shift and time dilation and brightened as g⁴.
        </p>
        <p>
          The disk&rsquo;s temperature profile is the engine&rsquo;s Novikov&ndash;Thorne flux (Page &amp; Thorne
          1974), which radiates exactly 1 − E(ISCO) of the rest mass. Its colours are a visible-light stand-in: real
          disks around stellar holes peak in X-rays. The fall is the engine&rsquo;s equatorial plunge from rest at
          infinity. Shadow sizes are Bardeen&rsquo;s critical curve against the EHT rings.
        </p>
      </Notes>
    </>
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

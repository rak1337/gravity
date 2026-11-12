// The black-hole observatory: a GPU-traced Kerr hole or Ellis wormhole, with three scenes.
//   orbit — hover at a chosen radius and inclination, compare the image with the exact
//           critical curve and with the Event Horizon Telescope rings;
//   dive  — fall from rest at infinity, with proper time and far-away time from the engine;
//   worm  — look through, or travel through, a traversable wormhole.
// Every number on screen comes from the engine (kerr.shadow, kerr.infall, kerr.rate,
// kerr.properties); the shader draws the picture and does not report numbers.

import { useEffect, useMemo, useRef, useState } from 'react'
import { reducedMotion, useEngine, useFrame, useLatest, usePersist, useSize } from '../lib/hooks.ts'
import { duration, fix, sci } from '../lib/format.ts'
import { Problem, Section, Seg, Slider, Tag, Toggle } from '../lib/ui.tsx'
import { Plot } from '../lib/Plot.tsx'
import { INK } from '../lib/color.ts'
import { SpacetimeRenderer, kerrGeometry, type ColourMode, type SpacetimeView } from '../lib/spacetime.ts'
import type { V3 } from '../lib/gl.ts'

type Scene = 'orbit' | 'dive' | 'worm'
type Quality = 'draft' | 'normal' | 'fine'
const STEP: Record<Quality, number> = { draft: 0.1, normal: 0.06, fine: 0.03 }
const MASSES = [
  ['10', 10, '10 M☉ stellar hole'],
  ['sgr', 4.297e6, 'Sgr A*'],
  ['m87', 6.5e9, 'M87*'],
] as const
type MassId = (typeof MASSES)[number][0]

interface Preset {
  label: string
  spin: number
  incl: number
  dist: number
  fov: number
  doppler: boolean
  beaming: boolean
  mode: ColourMode
}
const PRESETS: Preset[] = [
  { label: 'Edge-on, a = 0.99', spin: 0.99, incl: 86, dist: 60, fov: 34, doppler: true, beaming: true, mode: 'light' },
  { label: 'Film look (no Doppler)', spin: 0.999, incl: 84, dist: 38, fov: 58, doppler: false, beaming: false, mode: 'light' },
  { label: 'M87* geometry, 17°', spin: 0.94, incl: 163, dist: 220, fov: 9, doppler: true, beaming: true, mode: 'light' },
  { label: 'Schwarzschild', spin: 0, incl: 80, dist: 60, fov: 34, doppler: true, beaming: true, mode: 'light' },
  { label: 'Image orders', spin: 0.9, incl: 76, dist: 50, fov: 30, doppler: true, beaming: true, mode: 'order' },
  { label: 'Frequency shift', spin: 0.9, incl: 70, dist: 50, fov: 34, doppler: true, beaming: true, mode: 'shift' },
]

/** Linear interpolation in a table whose `xs` increase. */
function interp(xs: number[], ys: number[], x: number) {
  if (x <= xs[0]!) return ys[0]!
  const n = xs.length - 1
  if (x >= xs[n]!) return ys[n]!
  let lo = 0
  let hi = n
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1
    if (xs[m]! <= x) lo = m
    else hi = m
  }
  const u = (x - xs[lo]!) / (xs[hi]! - xs[lo]!)
  return ys[lo]! + u * (ys[hi]! - ys[lo]!)
}

export function Observatory() {
  const [scene, setScene] = usePersist<Scene>('obs.scene', 'orbit')
  const [spin, setSpin] = usePersist('obs.spin', 0.99)
  const [incl, setIncl] = usePersist('obs.incl', 86)
  const [dist, setDist] = usePersist('obs.dist', 60)
  const [fov, setFov] = usePersist('obs.fov', 34)
  const [disk, setDisk] = usePersist('obs.disk', true)
  const [rOut, setROut] = usePersist('obs.rout', 22)
  const [doppler, setDoppler] = usePersist('obs.dop', true)
  const [beaming, setBeaming] = usePersist('obs.beam', true)
  const [hotspot, setHotspot] = usePersist('obs.spot', false)
  const [mode, setMode] = usePersist<ColourMode>('obs.mode', 'light')
  const [sky, setSky] = usePersist<'stars' | 'grid'>('obs.sky', 'stars')
  const [overlay, setOverlay] = usePersist('obs.curve', false)
  const [exposure, setExposure] = usePersist('obs.exp', 1.1)
  const [bloom, setBloom] = usePersist('obs.bloom', 0.9)
  const [quality, setQuality] = usePersist<Quality>('obs.q', 'normal')
  const [massId, setMassId] = usePersist<MassId>('obs.mass', 'sgr')
  const [wormL, setWormL] = usePersist('obs.wl', 9)
  const [wormBeta, setWormBeta] = usePersist('obs.wb', 0.6)
  const mass = MASSES.find((m) => m[0] === massId)![1]

  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const hud = useRef<HTMLDivElement>(null)
  const rt = useRef<SpacetimeRenderer | null>(null)
  const [glErr, setGlErr] = useState<string | null>(null)
  const still = reducedMotion()

  // Camera state that changes every frame lives in refs, not React state.
  const cam = useRef({ phi: 0.9, yaw: 0, pitch: 0 })
  const drag = useRef<[number, number] | null>(null)
  const [running, setRunning] = useState(false)
  const [crossed, setCrossed] = useState(false)
  const run = useRef({ tau: 0, l: wormL })
  const dirty = useRef(true)

  const { rh, isco } = kerrGeometry(spin)
  const startR = Math.max(dist, rh * 3)

  // ── engine ──
  const props = useEngine('kerr.properties', { spin, n: 8 })
  const shadow = useEngine('kerr.shadow', scene === 'orbit' ? { spin, inclination_deg: incl, n: 240 } : null)
  const camRate = useEngine('kerr.rate', scene === 'orbit' ? { spin, r: dist, theta_deg: incl, observer: 'zamo' } : null)
  const fall = useEngine('kerr.infall', scene === 'dive' ? { spin, r_start: startR, n: 900, mass_solar: mass } : null)
  const F = fall.data

  const st = useLatest({ scene, spin, incl, dist, fov, disk, rOut, doppler, beaming, hotspot, mode, sky, exposure, bloom, quality, size, F, running, wormL, wormBeta, mass, rh, isco })
  useEffect(() => {
    dirty.current = true
  }, [scene, spin, incl, dist, fov, disk, rOut, doppler, beaming, hotspot, mode, sky, exposure, bloom, quality, size, wormL, running])

  // Leaving a scene stops whatever was running in it.
  useEffect(() => {
    setRunning(false)
    setCrossed(false)
    run.current = { tau: 0, l: wormL }
    cam.current.yaw = 0
    cam.current.pitch = 0
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene])

  useEffect(() => {
    if (!canvas.current) return
    try {
      rt.current = new SpacetimeRenderer(canvas.current)
    } catch (e) {
      setGlErr(String((e as Error).message))
    }
    return () => rt.current?.dispose()
  }, [])

  const clock = useRef(0)
  useFrame((_t, dt) => {
    const s = st.current
    const r = rt.current
    if (!r || !s.size.w) return
    const animating = !still || s.running
    if (!animating && !dirty.current) return
    if (!still) clock.current += dt
    dirty.current = false

    let view: SpacetimeView
    const base = {
      spin: s.spin,
      fov: (s.fov * Math.PI) / 180,
      disk: s.disk,
      rOut: s.rOut,
      tMax: 9000,
      doppler: s.doppler,
      beaming: s.beaming,
      mode: s.mode,
      sky: s.sky,
      hotspot: s.hotspot,
      hotspotR: Math.max(s.isco * 1.6, 6.5),
      throat: 1,
      exposure: s.exposure,
      bloom: s.bloom,
      step: STEP[s.quality],
    }
    let line = ''
    if (s.scene === 'worm') {
      if (s.running) {
        // constant speed through the throat, in throat radii per second of wall time
        run.current.l -= dt * s.wormBeta * 4
        if (run.current.l < -s.wormL) {
          run.current.l = -s.wormL
          setRunning(false)
        }
      }
      const l = s.running || run.current.l !== s.wormL ? run.current.l : s.wormL
      const moving = s.running ? s.wormBeta : 0
      // Travelling, look ahead: towards the throat before it, away from it after.
      const flip = s.running && l < 0 ? Math.PI : 0
      view = {
        ...base,
        metric: 'wormhole',
        r: l,
        theta: Math.PI / 2,
        phi: 0,
        yaw: cam.current.yaw + flip,
        pitch: cam.current.pitch,
        beta: [-moving, 0, 0],
      }
      view.adapt = 1
      view.dt = dt
      line = `l = ${fix(l, 2)} b · ${l >= 0 ? 'our universe' : 'the other universe'}${moving ? ` · β = ${fix(moving, 2)}` : ''}`
    } else if (s.scene === 'dive' && s.F) {
      const F = s.F
      const tauH = F.tau_to_horizon
      if (s.running) {
        // proper time runs uniformly, so the whole fall to the horizon takes ~16 s of wall time
        run.current.tau += dt * (tauH / 16)
      }
      const tau = Math.min(run.current.tau, tauH)
      const rr = interp(F.tau, F.r, tau)
      if (s.running && rr < s.rh * 1.04) {
        setRunning(false)
        setCrossed(true)
      }
      const v = interp(F.tau, F.v_zamo, tau)
      const t = interp(F.tau, F.t, tau)
      const ph = interp(F.tau, F.phi, tau)
      const rate = interp(F.tau, F.rate, tau)
      view = {
        ...base,
        metric: 'kerr',
        r: rr,
        theta: (s.incl * Math.PI) / 180,
        phi: ph,
        yaw: cam.current.yaw,
        pitch: cam.current.pitch,
        beta: [-v, 0, 0] as V3,
      }
      // The sky ahead brightens as g⁴ and the inner disk is blinding up close, so the camera's
      // eye adapts to the frame's log-average luminance, as yours would.
      view.adapt = 1
      view.dt = dt
      const u = F.time_unit_s
      line = [
        `r ${fix(rr, 3)} M`,
        `your clock τ ${duration(tau * u)}`,
        `far-away t ${duration(t * u)}`,
        `dτ/dt ${rate < 1e-3 ? sci(rate, 3) : fix(rate, 4)}`,
        `speed past a ZAMO ${fix(v, v > 0.999 ? 6 : 4)} c`,
      ].join('\n')
    } else {
      view = {
        ...base,
        metric: 'kerr',
        r: s.dist,
        theta: (s.incl * Math.PI) / 180,
        phi: cam.current.phi,
        yaw: 0,
        pitch: 0,
        beta: [0, 0, 0],
      }
    }
    if (hud.current && hud.current.textContent !== line) hud.current.textContent = line
    const dpr = Math.min(devicePixelRatio || 1, 2)
    const t0 = performance.now()
    try {
      r.render(view, clock.current, Math.round(s.size.w * dpr), Math.round(s.size.h * dpr), r.governor.scale)
    } catch (e) {
      setGlErr(String((e as Error).message))
      rt.current = null
      return
    }
    // The GPU runs ahead of the CPU, so frame-to-frame time is the honest cost measure.
    r.governor.tick(Math.max(dt * 1000, performance.now() - t0))
  })

  const onDrag = (dx: number, dy: number) => {
    if (scene === 'orbit') {
      cam.current.phi -= dx * 0.006
      setIncl((v) => Math.max(1, Math.min(179, v + dy * 0.25)))
    } else {
      cam.current.yaw += dx * 0.005
      cam.current.pitch = Math.max(-1.5, Math.min(1.5, cam.current.pitch - dy * 0.005))
    }
    dirty.current = true
  }

  const save = () => {
    const c = canvas.current
    if (!c) return
    c.toBlob((b) => {
      if (!b) return
      const a = document.createElement('a')
      a.href = URL.createObjectURL(b)
      a.download = `spacetime-${scene}-a${fix(spin, 3)}-i${fix(incl, 0)}.png`
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    }, 'image/png')
  }

  const apply = (p: Preset) => {
    setScene('orbit')
    setSpin(p.spin)
    setIncl(p.incl)
    setDist(p.dist)
    setFov(p.fov)
    setDoppler(p.doppler)
    setBeaming(p.beaming)
    setMode(p.mode)
  }

  const S = shadow.data
  const K = props.data
  const showCurve = overlay && scene === 'orbit' && S

  return (
    <section className="observatory" aria-label="Black hole observatory">
      <div className="obs-bar">
        <div className="scene-tabs" role="tablist" aria-label="Scene">
          {(
            [
              ['orbit', 'Observe'],
              ['dive', 'Dive in'],
              ['worm', 'Wormhole'],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={scene === id} className="scene-tab" onClick={() => setScene(id)}>
              {label}
            </button>
          ))}
        </div>
        <div className="row">
          {scene === 'dive' && (
            <button
              type="button"
              className="btn primary"
              disabled={!F}
              onClick={() => {
                if (crossed || !running) {
                  if (crossed) run.current.tau = 0
                  setCrossed(false)
                }
                setRunning((v) => !v)
              }}
            >
              {running ? 'Pause' : crossed ? 'Fall again' : run.current.tau > 0 ? 'Resume' : 'Start the fall'}
            </button>
          )}
          {scene === 'dive' && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                run.current.tau = 0
                setRunning(false)
                setCrossed(false)
                dirty.current = true
              }}
            >
              Reset
            </button>
          )}
          {scene === 'worm' && (
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                if (!running && run.current.l <= -wormL + 1e-6) run.current.l = wormL
                if (!running && run.current.l === wormL) run.current.l = wormL
                setRunning((v) => !v)
              }}
            >
              {running ? 'Pause' : run.current.l < wormL ? 'Continue' : 'Travel through'}
            </button>
          )}
          {scene === 'worm' && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                run.current.l = wormL
                setRunning(false)
                dirty.current = true
              }}
            >
              Reset
            </button>
          )}
          <button type="button" className="btn" onClick={save}>
            Save image
          </button>
        </div>
      </div>

      <div
        className="stage obs-stage"
        ref={ref}
        role="img"
        aria-label={
          scene === 'worm'
            ? 'Ray-traced view through a traversable wormhole'
            : `Ray-traced Kerr black hole, spin ${fix(spin, 3)}, seen from ${fix(incl, 0)} degrees`
        }
        onPointerDown={(e) => {
          drag.current = [e.clientX, e.clientY]
          ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (!drag.current) return
          onDrag(e.clientX - drag.current[0], e.clientY - drag.current[1])
          drag.current = [e.clientX, e.clientY]
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onWheel={(e) => {
          if (!(e.ctrlKey || e.metaKey)) return
          if (scene === 'orbit') setDist((d) => Math.max(rh * 2.2, Math.min(400, d * Math.exp(e.deltaY * 0.001))))
          else setFov((f) => Math.max(8, Math.min(120, f * Math.exp(e.deltaY * 0.001))))
        }}
      >
        <canvas ref={canvas} />
        {showCurve && <CriticalCurve S={S} dist={dist} fov={fov} w={size.w} h={size.h} />}
        <div className="stage-tl">
          <span>
            {scene === 'worm'
              ? 'Ellis wormhole, throat radius b'
              : `Kerr a = ${fix(spin, spin > 0.99 ? 4 : 3)} · seen from ${fix(incl, 0)}° · ${scene === 'orbit' ? `r = ${fix(dist, 1)} M` : 'free fall'}`}
          </span>
          <span className="muted">{scene === 'orbit' ? 'drag to orbit · ⌘/ctrl-scroll to move' : 'drag to look around · ⌘/ctrl-scroll to zoom'}</span>
        </div>
        <div className="hud" ref={hud} aria-live="off" />
        {crossed && F && (
          <div className="obs-veil">
            <b>You crossed the horizon.</b>
            <span>
              From here every path ends at the ring singularity within {duration((F.tau_to_singularity - F.tau_to_horizon) * F.time_unit_s)} of
              your time (past the inner horizon at {fix(F.horizon_inner, 3)} M, where the exact solution stops being trustworthy).
            </span>
            <span className="muted">A distant observer never sees you cross: your image freezes and reddens at the horizon.</span>
          </div>
        )}
        {glErr && <div className="problem obs-err">{glErr}</div>}
      </div>

      <div className="obs-strip">
        {scene === 'orbit' && <OrbitFacts S={S} K={K} rate={camRate.data?.rate} dist={dist} />}
        {scene === 'dive' && F && <DiveFacts F={F} massLabel={MASSES.find((m) => m[0] === massId)![2]} />}
        {scene === 'worm' && (
          <div className="obs-facts">
            <Fact label="Clock at rest anywhere" value="dτ/dt = 1" sub="the Ellis metric has g_tt = −1: no gravitational time dilation" />
            <Fact label="What bends the light" value="geometry alone" sub="the throat is a minimal sphere of area 4πb²" />
            <Fact label="What holds it open" value="negative energy" sub="it violates the null energy condition at the throat" tone="slow" />
          </div>
        )}
        <Problem error={shadow.error ?? fall.error ?? camRate.error} />
      </div>

      <div className="obs-controls">
        <div className="obs-group">
          <h4>Hole</h4>
          {scene !== 'worm' ? (
            <>
              <Slider label="Spin a / M" value={spin} min={0} max={0.999} onChange={setSpin} format={(v) => fix(v, 3)} />
              <Slider label="Inclination from the spin axis" value={incl} min={1} max={179} onChange={setIncl} format={(v) => `${fix(v, 0)}°`} />
              {scene === 'orbit' && <Slider label="Distance" value={dist} min={Math.max(4, rh * 2.2)} max={400} log onChange={setDist} format={(v) => `${fix(v, 1)} M`} />}
              {scene === 'dive' && (
                <>
                  <Slider label="Fall from" value={dist} min={6} max={120} log onChange={setDist} format={(v) => `${fix(v, 1)} M`} />
                  <Seg label="Units of time for" value={massId} onChange={setMassId} options={MASSES.map((m) => [m[0], m[2]] as const)} />
                </>
              )}
            </>
          ) : (
            <>
              <Slider label="Where you stand" value={wormL} min={-30} max={30} onChange={(v) => { setWormL(v); run.current.l = v }} format={(v) => `l = ${fix(v, 1)} b`} hint="Proper distance from the throat; negative is the other side." />
              <Slider label="Travel speed" value={wormBeta} min={0} max={0.99} onChange={setWormBeta} format={(v) => `${fix(v, 2)} c`} />
            </>
          )}
          <Slider label="Field of view" value={fov} min={6} max={120} log onChange={setFov} format={(v) => `${fix(v, 0)}°`} />
        </div>
        <div className="obs-group">
          <h4>Light</h4>
          <Seg label="Colour shows" value={mode} onChange={setMode} options={[['light', 'Light'], ['shift', 'Shift g'], ['order', 'Image order']]} />
          <Seg label="Background" value={sky} onChange={setSky} options={[['stars', 'Stars'], ['grid', 'Coordinate grid']]} />
          {scene !== 'worm' && (
            <>
              <Toggle label="Accretion disk" on={disk} onChange={setDisk} />
              {disk && <Slider label="Disk outer edge" value={rOut} min={isco + 1} max={60} log onChange={setROut} format={(v) => `${fix(v, 1)} M`} />}
              <Toggle label="Doppler shift of the gas" on={doppler} onChange={setDoppler} />
              <Toggle label="Relativistic beaming (I ∝ g⁴)" on={beaming} onChange={setBeaming} />
              <Toggle label="Orbiting hot spot" on={hotspot} onChange={setHotspot} />
            </>
          )}
          {scene === 'orbit' && <Toggle label="Exact shadow outline (engine)" on={overlay} onChange={setOverlay} />}
        </div>
        <div className="obs-group">
          <h4>Camera</h4>
          <Slider label="Exposure" value={exposure} min={0.1} max={10} log onChange={setExposure} format={(v) => `×${fix(v, 2)}`} />
          <Slider label="Bloom" value={bloom} min={0} max={2} onChange={setBloom} format={(v) => fix(v, 2)} />
          <Seg label="Integration" value={quality} onChange={setQuality} options={[['draft', 'Draft'], ['normal', 'Normal'], ['fine', 'Fine']]} />
          <p className="small muted" style={{ margin: 0 }}>
            Resolution adapts to keep the frame rate; Fine halves the geodesic step, which sharpens the higher-order rings.
          </p>
        </div>
      </div>

      <div className="obs-presets chips" aria-label="Presets">
        {PRESETS.map((p) => (
          <button key={p.label} type="button" className="chip" onClick={() => apply(p)}>
            {p.label}
          </button>
        ))}
      </div>
    </section>
  )
}

function Fact(p: { label: string; value: string; sub?: string; tone?: 'slow' | 'fast' | 'gold' | 'light' }) {
  return (
    <div className={`fact ${p.tone ?? ''}`}>
      <span className="fact-l">{p.label}</span>
      <b>{p.value}</b>
      {p.sub && <span className="fact-s">{p.sub}</span>}
    </div>
  )
}

type ShadowResult = NonNullable<ReturnType<typeof useEngine<'kerr.shadow'>>['data']>
type PropsResult = NonNullable<ReturnType<typeof useEngine<'kerr.properties'>>['data']>
type FallResult = NonNullable<ReturnType<typeof useEngine<'kerr.infall'>>['data']>

function OrbitFacts({ S, K, rate, dist }: { S: ShadowResult | null; K: PropsResult | null; rate?: number; dist: number }) {
  return (
    <div className="obs-facts">
      {K && <Fact label="Horizon" value={`${fix(K.horizon_outer, 4)} M`} sub={`ISCO ${fix(K.isco_prograde, 3)} M, clocks there ${fix(K.isco_rate_prograde.rate, 3)}`} />}
      {S && <Fact label="Shadow diameter" value={`${fix(S.area_diameter, 3)} M`} sub={`${fix(S.width, 2)} wide × ${fix(S.height, 2)} tall, off-centre ${fix(S.shift, 2)} M`} tone="light" />}
      {S?.targets.map((t) => (
        <Fact
          key={t.name}
          label={`${t.name} at this spin`}
          value={`${fix(t.predicted_uas, 1)} µas`}
          sub={`EHT ring ${fix(t.eht_ring_uas, 1)} ± ${fix(t.eht_error_uas, 1)} µas · θg ${fix(t.theta_g_uas, 2)} µas`}
          tone="gold"
        />
      ))}
      {rate !== undefined && <Fact label={`Your clock at ${fix(dist, 0)} M`} value={fix(rate, 5)} sub="dτ/dt for a ZAMO camera" tone="slow" />}
    </div>
  )
}

function DiveFacts({ F, massLabel }: { F: FallResult; massLabel: string }) {
  const u = F.time_unit_s
  const tH = F.tau_to_horizon * u
  return (
    <div className="obs-facts">
      <Fact label="Your time to the horizon" value={duration(tH)} sub={`from ${fix(F.r_start, 1)} M, for ${massLabel}`} tone="gold" />
      <Fact label="…and to the singularity" value={duration(F.tau_to_singularity * u)} sub="proper time stays finite" tone="slow" />
      <Fact label="Far-away time" value="→ ∞" sub={`t has reached ${duration(F.t[F.t.length - 1]! * u)} by r − r₊ = 10⁻⁹ r₊`} />
      <Fact label="Time unit GM/c³" value={duration(u)} sub={F.model} />
    </div>
  )
}

/** The engine's critical curve, placed on screen for a distant observer at angle (α, β)/r. */
function CriticalCurve({ S, dist, fov, w, h }: { S: ShadowResult; dist: number; fov: number; w: number; h: number }) {
  const d = useMemo(() => {
    const k = h / 2 / Math.tan((fov * Math.PI) / 360)
    let s = ''
    for (let i = 0; i < S.alpha.length; i++) {
      const x = w / 2 + (S.alpha[i]! / dist) * k
      const y = h / 2 - (S.beta[i]! / dist) * k
      s += `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`
    }
    return s + 'Z'
  }, [S, dist, fov, w, h])
  return (
    <svg className="obs-curve" width={w} height={h} aria-hidden>
      <path d={d} fill="none" stroke={INK.light} strokeWidth={1.3} strokeDasharray="4 3" />
      <text x={12} y={h - 14} fill={INK.light} fontSize={11}>
        dashed: exact critical curve (Bardeen) for a distant observer · a camera at finite r sees it ~√(1 − 2M/r) smaller
      </text>
    </svg>
  )
}


// ── Shadow atlas: how spin and viewing angle shape the shadow, against the EHT rings ──

const ATLAS = [
  [0, INK.muted],
  [0.5, INK.fast],
  [0.9, INK.light],
  [0.998, INK.gold],
] as const

export function ShadowAtlas() {
  const [incl, setIncl] = usePersist('atlas.incl', 90)
  const curves = [
    useEngine('kerr.shadow', { spin: ATLAS[0][0], inclination_deg: incl, n: 200 }),
    useEngine('kerr.shadow', { spin: ATLAS[1][0], inclination_deg: incl, n: 200 }),
    useEngine('kerr.shadow', { spin: ATLAS[2][0], inclination_deg: incl, n: 200 }),
    useEngine('kerr.shadow', { spin: ATLAS[3][0], inclination_deg: incl, n: 200 }),
  ]
  const all = curves.map((c) => c.data)
  const ready = all.every(Boolean) ? (all as ShadowResult[]) : null
  const W = 420
  const k = W / 2 / 7.2
  return (
    <Section title="Shadow atlas: spin squashes and shifts the silhouette" aside={<Tag kind={ready?.[0]?.kind} />}>
      <div className="split">
        <div style={{ display: 'grid', gap: 12 }}>
          <svg viewBox={`0 0 ${W} ${W}`} className="atlas" role="img" aria-label={`Kerr shadow outlines for four spins at ${fix(incl, 0)} degrees`}>
            {[-6, -3, 0, 3, 6].map((g) => (
              <g key={g} stroke="var(--line)" strokeWidth={g === 0 ? 1 : 0.5}>
                <line x1={W / 2 + g * k} x2={W / 2 + g * k} y1={0} y2={W} />
                <line y1={W / 2 + g * k} y2={W / 2 + g * k} x1={0} x2={W} />
              </g>
            ))}
            {ready?.map((S, i) => (
              <path
                key={i}
                fill={i === ready.length - 1 ? 'rgba(242,182,90,0.06)' : 'none'}
                stroke={ATLAS[i]![1]}
                strokeWidth={i === ready.length - 1 ? 2 : 1.4}
                strokeDasharray={i === 0 ? '4 3' : undefined}
                d={S.alpha.map((a, j) => `${j ? 'L' : 'M'}${(W / 2 + a * k).toFixed(1)},${(W / 2 - S.beta[j]! * k).toFixed(1)}`).join('') + 'Z'}
              />
            ))}
            <text x={8} y={W - 10} fontSize={11} fill="var(--muted)">
              α, β in units of M · grid every 3 M · spin axis points up
            </text>
          </svg>
          <div className="legend">
            {ATLAS.map(([a, c]) => (
              <span key={a}>
                <i style={{ background: c }} /> a = {a}
              </span>
            ))}
          </div>
        </div>
        <div className="panel" style={{ display: 'grid', gap: 14 }}>
          <Slider label="Viewing angle from the spin axis" value={incl} min={1} max={179} onChange={setIncl} format={(v) => `${fix(v, 0)}°`} hint="M87*'s jet points about 17° from us; seen down the axis every spin gives a circle." />
          {ready && (
            <table className="tbl">
              <thead>
                <tr>
                  <th>a</th>
                  <th>diameter</th>
                  <th>width / height</th>
                  <th>shift</th>
                </tr>
              </thead>
              <tbody>
                {ready.map((S) => (
                  <tr key={S.spin}>
                    <td>{fix(S.spin, 3)}</td>
                    <td>{fix(S.area_diameter, 3)} M</td>
                    <td>{fix(S.width / S.height, 3)}</td>
                    <td>{fix(S.shift, 2)} M</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {ready && <EhtBars all={ready} />}
          <Problem error={curves.find((c) => c.error)?.error ?? null} />
        </div>
      </div>
    </Section>
  )
}

/** Predicted ring size across the spins against each EHT measurement. */
function EhtBars({ all }: { all: ShadowResult[] }) {
  const names = all[0]!.targets.map((t) => t.name)
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      {names.map((name, ti) => {
        const T = all.map((S) => S.targets[ti]!)
        const t0 = T[0]!
        const lo = Math.min(t0.eht_ring_uas - 2.5 * t0.eht_error_uas, ...T.map((t) => t.predicted_uas)) - 1
        const hi = Math.max(t0.eht_ring_uas + 2.5 * t0.eht_error_uas, ...T.map((t) => t.predicted_uas)) + 1
        const X = (v: number) => `${(((v - lo) / (hi - lo)) * 100).toFixed(2)}%`
        return (
          <div key={name} className="eht">
            <div className="small">
              <b>{name}</b> <span className="muted">— EHT {fix(t0.eht_ring_uas, 1)} ± {fix(t0.eht_error_uas, 1)} µas, with the mass and distance in the engine</span>
            </div>
            <div className="eht-track">
              <span className="eht-band" style={{ left: X(t0.eht_ring_uas - t0.eht_error_uas), right: `calc(100% - ${X(t0.eht_ring_uas + t0.eht_error_uas)})` }} />
              <span className="eht-mid" style={{ left: X(t0.eht_ring_uas) }} />
              {T.map((t, i) => (
                <span key={i} className="eht-dot" title={`a = ${all[i]!.spin}: ${fix(t.predicted_uas, 2)} µas`} style={{ left: X(t.predicted_uas), background: ATLAS[i]![1] }} />
              ))}
            </div>
            <div className="eht-scale small muted">
              <span>{fix(lo, 0)} µas</span>
              <span>{fix(hi, 0)} µas</span>
            </div>
          </div>
        )
      })}
      <p className="small muted" style={{ margin: 0 }}>
        The bright ring the EHT measures tracks the critical curve to about 10%; the collaboration calibrated that offset
        with simulations. Every spin fits, which is why the image alone does not pin down a.
      </p>
    </div>
  )
}

// ── The plunge: two clocks for one fall ──

export function Plunge() {
  const [spin, setSpin] = usePersist('plunge.spin', 0.9)
  const [r0, setR0] = usePersist('plunge.r0', 20)
  const fall = useEngine('kerr.infall', { spin, r_start: r0, n: 500 })
  const F = fall.data
  return (
    <Section title="The plunge: your clock finishes, theirs never does" aside={<Tag kind={F?.kind} />}>
      <div className="split">
        <div style={{ display: 'grid', gap: 12 }}>
          {F && (
            <Plot
              name={`kerr-plunge-a${fix(spin, 3)}`}
              series={[
                { label: 'your proper time τ', x: F.r, y: F.tau, color: INK.gold, width: 2 },
                { label: 'far-away time t', x: F.r, y: F.t, color: INK.slow, width: 2 },
                { label: 'orbits dragged, φ / 2π', x: F.r, y: F.phi.map((p) => p / (2 * Math.PI)), color: INK.grav, width: 1.4, dash: [5, 4] },
              ]}
              xScale="log"
              yScale="log"
              xLabel="r / M"
              yLabel="time / M  ·  turns"
              markers={[{ x: F.horizon_outer, label: `horizon r₊ = ${fix(F.horizon_outer, 3)}`, color: INK.slow }]}
              height={300}
            />
          )}
        </div>
        <div className="panel" style={{ display: 'grid', gap: 14 }}>
          <Slider label="Spin a / M" value={spin} min={0} max={0.999} onChange={setSpin} format={(v) => fix(v, 3)} />
          <Slider label="Drop from" value={r0} min={4} max={200} log onChange={setR0} format={(v) => `${fix(v, 1)} M`} />
          {F && (
            <div className="obs-facts tight">
              <Fact label="τ to the horizon" value={`${fix(F.tau_to_horizon, 3)} M`} tone="gold" />
              <Fact label="τ to the singularity" value={`${fix(F.tau_to_singularity, 3)} M`} />
              <Fact label="t when sampling stops" value={`${fix(F.t[F.t.length - 1]!, 1)} M`} sub="grows like −2M·ln(r − r₊) without limit" tone="slow" />
              <Fact label="Turns before the horizon" value={fix(F.phi[F.phi.length - 1]! / (2 * Math.PI), 2)} sub="no angular momentum, yet frame dragging spins you" />
            </div>
          )}
          <Problem error={fall.error} />
        </div>
      </div>
    </Section>
  )
}

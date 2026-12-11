// Event horizon. Fall through a Schwarzschild horizon and see what light does there, four ways:
//   Fall     a GPU-traced first-person view from a rain observer, from 30 M to the singularity;
//   River    space flowing inward, with light flashes the engine integrates;
//   Cones    light cones tipping over in Painlevé–Gullstrand coordinates;
//   Outside  what a distant friend sees of a beacon that falls in.
// Every number comes from the engine (horizon.fall, horizon.flash, horizon.lightcones,
// horizon.beacon). The shader and the canvases draw pictures and quote nothing.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { blackbody, rgb } from '../lib/color.ts'
import { duration, fix, sci } from '../lib/format.ts'
import { HorizonRenderer, type HorizonView } from '../lib/horizon.ts'
import { fit, reducedMotion, useEngine, useFrame, useLatest, usePersist, useSize } from '../lib/hooks.ts'
import { Tex } from '../lib/ui.tsx'
import { Chart } from '../shell/Chart.tsx'
import { INKS } from '../shell/inks.ts'
import { Chip, Evidence, Guide, Line, Modes, Now, Play, Problem, Segmented, Slider, Stage, Tools } from '../shell/kit.tsx'
import { dprCap } from '../lib/quality.ts'

type Scene = 'fall' | 'river' | 'cones' | 'outside'
const SCENES = [
  ['fall', 'Fall in'],
  ['river', 'River'],
  ['cones', 'Light cones'],
  ['outside', 'From outside'],
] as const

const MASSES = [
  ['10', 10, 'Stellar, 10 suns'],
  ['sgr', 4.297e6, 'Sgr A*'],
  ['m87', 6.5e9, 'M87*'],
] as const
type MassId = (typeof MASSES)[number][0]
type Quality = 'draft' | 'normal' | 'fine'
const STEP: Record<Quality, number> = { draft: 0.09, normal: 0.05, fine: 0.025 }
const QUALITIES = [
  ['draft', 'Draft'],
  ['normal', 'Normal'],
  ['fine', 'Fine'],
] as const

const R_START = 30
const R_END = 0.03
const LN0 = Math.log(R_START)
const LN1 = Math.log(R_END)
/** Wall-clock seconds for the whole fall, played evenly in ln r. */
const FALL_SECONDS = 24
const rAt = (u: number) => Math.exp(LN0 + u * (LN1 - LN0))
const uAt = (r: number) => (Math.log(r) - LN0) / (LN1 - LN0)

const rgba = (c: readonly [number, number, number], a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`

/** Linear interpolation in a table whose `xs` increase. */
function interp(xs: ArrayLike<number>, ys: ArrayLike<number>, x: number) {
  const n = xs.length - 1
  if (x <= xs[0]!) return ys[0]!
  if (x >= xs[n]!) return ys[n]!
  let lo = 0
  let hi = n
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1
    if (xs[m]! <= x) lo = m
    else hi = m
  }
  const f = (x - xs[lo]!) / (xs[hi]! - xs[lo]!)
  return ys[lo]! + f * (ys[hi]! - ys[lo]!)
}

const num = (v: number | null | undefined) => (typeof v === 'number' ? v : NaN)

export default function Horizon() {
  const [scene, setScene] = usePersist<Scene>('hz.scene', 'fall')
  const [massId, setMassId] = usePersist<MassId>('hz.mass', 'sgr')
  return (
    <>
      <Modes label="What to look at" value={scene} options={SCENES} onChange={setScene} />
      {scene === 'fall' && <Fall massId={massId} setMassId={setMassId} />}
      {scene === 'river' && <River />}
      {scene === 'cones' && <Cones />}
      {scene === 'outside' && <Outside massId={massId} setMassId={setMassId} />}
    </>
  )
}

const massOptions = MASSES.map((m) => [m[0], m[2]] as const)

// ── Fall in ──

const LOOKS = [
  ['ahead', 'Look inward', 0, 0],
  ['side', 'Sideways', Math.PI / 2, 0],
  ['back', 'Look back up', Math.PI, 0],
] as const

const MARKS = [
  [R_START, '30 M'],
  [6, '6 M'],
  [3, '3 M'],
  [2, 'horizon'],
  [0.3, '0.3 M'],
] as const

type Table = { lr: number[]; tau: number[]; left: number[]; beta: number[]; out: number[]; inn: number[]; up: number[]; t: number[]; tide: number[] }

function Fall({ massId, setMassId }: { massId: MassId; setMassId: (m: MassId) => void }) {
  const [incl, setIncl] = usePersist('hz.incl', 80)
  const [fov, setFov] = usePersist('hz.fov', 78)
  const [disk, setDisk] = usePersist('hz.disk', true)
  const [rOut, setROut] = usePersist('hz.rout', 22)
  const [eternal, setEternal] = usePersist('hz.eternal', true)
  const [grid, setGrid] = usePersist('hz.grid', false)
  const [exposure, setExposure] = usePersist('hz.exp', 1)
  const [bloom, setBloom] = usePersist('hz.bloom', 0.9)
  const [quality, setQuality] = usePersist<Quality>('hz.q', 'normal')
  const mass = MASSES.find((m) => m[0] === massId)![1]
  const label = MASSES.find((m) => m[0] === massId)![2]

  const fall = useEngine('horizon.fall', { r_start: R_START, r_end: R_END, n: 1600, mass_solar: mass })
  const F = fall.data
  // Engine columns reversed, so they run with increasing ln r for interpolation.
  const T = useMemo<Table | null>(() => {
    if (!F) return null
    const rev = (a: ArrayLike<number | null>) => Array.from(a, num).reverse()
    return {
      lr: F.r.map(Math.log).reverse(),
      tau: rev(F.tau),
      left: rev(F.tau_left),
      beta: rev(F.beta),
      out: rev(F.out_light),
      inn: rev(F.in_light),
      up: rev(F.sky_up),
      t: rev(F.t),
      tide: rev(F.tidal_g),
    }
  }, [F])

  const [stageRef, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const scrub = useRef<HTMLInputElement>(null)
  const compass = useRef<SVGSVGElement>(null)
  const live = useRef<(HTMLElement | null)[]>([])
  const rt = useRef<HorizonRenderer | null>(null)
  const [glErr, setGlErr] = useState<string | null>(null)
  const [running, setRunning] = useState(false)
  const [zone, setZone] = useState<'out' | 'in' | 'end'>('out')
  const still = reducedMotion()
  const cam = useRef({ yaw: 0, pitch: 0, u: uAt(9) })
  const drag = useRef<[number, number] | null>(null)
  const dirty = useRef(true)

  const st = useLatest({ incl, fov, disk, rOut, eternal, grid, exposure, bloom, quality, size, T, running })
  useEffect(() => {
    dirty.current = true
  }, [incl, fov, disk, rOut, eternal, grid, exposure, bloom, quality, size, T, running])

  useEffect(() => {
    if (!canvas.current) return
    try {
      rt.current = new HorizonRenderer(canvas.current)
    } catch (e) {
      setGlErr(String((e as Error).message))
    }
    return () => rt.current?.dispose()
  }, [])

  const clock = useRef(0)
  useFrame((_t, dt) => {
    const s = st.current
    const r = rt.current
    if (!s.size.w) return
    if (s.running) {
      cam.current.u = Math.min(1, cam.current.u + dt / FALL_SECONDS)
      if (cam.current.u >= 1) setRunning(false)
    }
    const animating = !still || s.running
    if (!animating && !dirty.current) return
    if (!still) clock.current += dt
    dirty.current = false

    const u = cam.current.u
    const rr = rAt(u)
    const z = u >= 0.999 ? 'end' : rr < 2 ? 'in' : 'out'
    setZone((p) => (p === z ? p : z))
    if (scrub.current && document.activeElement !== scrub.current) scrub.current.value = String(u)
    if (s.T) writeLive(s.T, rr, live.current, compass.current)
    if (!r) return

    const view: HorizonView = {
      r: rr,
      theta: (s.incl * Math.PI) / 180,
      yaw: cam.current.yaw,
      pitch: cam.current.pitch,
      fov: (s.fov * Math.PI) / 180,
      disk: s.disk,
      rOut: s.rOut,
      eternal: s.eternal,
      grid: s.grid,
      exposure: s.exposure,
      bloom: s.bloom,
      dt,
      step: STEP[s.quality],
    }
    const dpr = dprCap(2)
    const t0 = performance.now()
    try {
      r.render(view, clock.current, Math.round(s.size.w * dpr), Math.round(s.size.h * dpr), r.governor.scale)
    } catch (e) {
      setGlErr(String((e as Error).message))
      rt.current = null
      return
    }
    r.governor.tick(Math.max(dt * 1000, performance.now() - t0))
  })

  const look = (yaw: number, pitch: number) => {
    cam.current.yaw = yaw
    cam.current.pitch = pitch
    dirty.current = true
  }
  const unit = F?.time_unit_s ?? 0
  const ref = (i: number) => (e: HTMLElement | null) => void (live.current[i] = e)

  return (
    <>
      <Tools>
        <Play
          playing={running}
          label={running ? 'Pause the fall' : zone === 'end' ? 'Fall again' : 'Fall'}
          onClick={() => {
            if (!running && cam.current.u >= 1) cam.current.u = 0
            setRunning((v) => !v)
          }}
        />
        <span className="gx-act">{running ? 'Falling' : zone === 'end' ? 'At the end' : zone === 'in' ? 'Inside' : 'Outside'}</span>
        <button
          type="button"
          className="btn"
          onClick={() => {
            setRunning(false)
            cam.current.u = 0
            dirty.current = true
          }}
        >
          Back to 30 M
        </button>
        <div className="row" role="group" aria-label="Where to look">
          {LOOKS.map(([id, name, yaw, pitch]) => (
            <Chip key={id} onClick={() => look(yaw, pitch)}>
              {name}
            </Chip>
          ))}
        </div>
        <Segmented label="Hole" value={massId} options={massOptions} onChange={setMassId} />
        <Slider name="i" title="The line of the fall, measured from the disk's axis; 88° skims the disk" value={incl} min={4} max={88} onChange={setIncl} format={(v) => `${fix(v, 0)}°`} />
        <Slider name="view" log value={fov} min={20} max={140} onChange={setFov} format={(v) => `${fix(v, 0)}°`} />
        <Chip on={disk} onClick={() => setDisk(!disk)} dot="warm">
          Disk
        </Chip>
        {disk && <Slider name="disk to" log value={rOut} min={8} max={60} onChange={setROut} format={(v) => `${fix(v, 1)} M`} />}
        <Chip on={eternal} onClick={() => setEternal(!eternal)} dot="cool">
          The other universe
        </Chip>
        <Chip on={grid} onClick={() => setGrid(!grid)} dot="mid">
          Lattice on the horizon
        </Chip>
        <Slider name="exposure" log value={exposure} min={0.1} max={10} onChange={setExposure} format={(v) => `×${fix(v, 2)}`} />
        <Slider name="bloom" value={bloom} min={0} max={2} onChange={setBloom} format={(v) => fix(v, 2)} />
        <Segmented label="Ray steps" value={quality} options={QUALITIES} onChange={setQuality} />
      </Tools>
      <Stage
        stageRef={stageRef}
        readout={
          <>
            {F && (
              <>
                <Line k="r" ink="mid">
                  <span className="gx-m">
                    <b ref={ref(0)}>—</b> <span className="gx-dim">from the centre, the horizon at 2 M</span>
                  </span>
                  <Evidence kind={F.kind} />
                </Line>
                <Line k={<Tex>{'\\tau'}</Tex>} ink="warm">
                  <span className="gx-m">
                    <b ref={ref(1)}>—</b> <span className="gx-dim">on your clock so far;</span> <b ref={ref(2)}>—</b> <span className="gx-dim">left before r = 0</span>
                  </span>
                </Line>
                <Line k={<Tex>{'\\beta'}</Tex>} ink="cool">
                  <span className="gx-m">
                    <b ref={ref(3)}>—</b> <span className="gx-dim">the speed space flows in, as a fraction of c</span>
                  </span>
                </Line>
                <Line k={<Tex>{'dr/dT'}</Tex>} ink="cool">
                  <span className="gx-m">
                    <b ref={ref(4)}>—</b> <span className="gx-dim">for light aimed straight out</span>
                  </span>
                </Line>
                <Line k="sky" ink="mid">
                  <span className="gx-m">
                    <b ref={ref(5)}>—</b> <span className="gx-dim">the frequency of starlight from directly above</span>
                  </span>
                </Line>
                <Line k="tide" ink="hot">
                  <span className="gx-m">
                    <b ref={ref(6)}>—</b> <span className="gx-dim">head-to-foot stretch on a 2 m body</span>
                  </span>
                </Line>
                <Line k="t" ink="none">
                  <span className="gx-m">
                    <b ref={ref(7)}>—</b> <span className="gx-dim" ref={ref(8)}>on a clock far away</span>
                  </span>
                </Line>
              </>
            )}
            <Problem error={fall.error} />
          </>
        }
        inset={
          <figure className="hz-compass-box">
            <svg className="hz-compass" ref={compass} viewBox="-64 -66 128 84" aria-hidden>
              <line x1={-58} x2={58} y1={0} y2={0} className="hz-axis" />
              <line x1={0} x2={0} y1={0} y2={-60} className="hz-axis dash" />
              <path data-k="cone" className="hz-cone" />
              <line data-k="out" className="hz-ray out" x1={0} y1={0} />
              <line data-k="in" className="hz-ray in" x1={0} y1={0} />
              <line data-k="you" className="hz-ray you" x1={0} y1={0} />
              <text x={-58} y={13}>
                inward
              </text>
              <text x={58} y={13} textAnchor="end">
                outward
              </text>
            </svg>
            <figcaption>Your future light cone. Up is your time; the gold line is you.</figcaption>
          </figure>
        }
      >
        <div
          className="gx-fill hz-view"
          role="img"
          aria-label="Ray-traced view from an observer falling into a Schwarzschild black hole"
          onPointerDown={(e) => {
            drag.current = [e.clientX, e.clientY]
            ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
          }}
          onPointerMove={(e) => {
            if (!drag.current) return
            const dx = e.clientX - drag.current[0]
            const dy = e.clientY - drag.current[1]
            drag.current = [e.clientX, e.clientY]
            const k = (0.004 * fov) / 78
            cam.current.yaw += dx * k
            cam.current.pitch = Math.max(-1.55, Math.min(1.55, cam.current.pitch - dy * k))
            dirty.current = true
          }}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
          onWheel={(e) => {
            if (!(e.ctrlKey || e.metaKey)) return
            setFov((f) => Math.max(20, Math.min(140, f * Math.exp(e.deltaY * 0.001))))
          }}
        >
          <canvas ref={canvas} />
        </div>
        <div className="hz-hint">Drag to look around, {label}</div>
        {zone === 'in' && (
          <div className="hz-note" key="in">
            <b>You are inside.</b> Nothing marked the crossing. Every way you can move, even straight up, now leads to smaller r. Light from above still
            reaches you; none of yours can get out.
          </div>
        )}
        {zone === 'end' && F && (
          <div className="hz-note end">
            <b>The end of the fall, {fix(R_END, 2)} M from the centre.</b> From the horizon to here took{' '}
            {duration((F.tau_horizon_to_singularity - num(F.tau_left[F.tau_left.length - 1])) * unit)} of your time. Tides stretch a 2 m body by{' '}
            {sci(num(F.tidal_g[F.tidal_g.length - 1]), 2)} g. General relativity predicts its own failure at r = 0.
          </div>
        )}
        {glErr && <div className="gx-problem hz-err">{glErr}</div>}
        <div className="hz-scrub">
          <label htmlFor="hz-depth">Where you are</label>
          <div className="hz-track">
            <input
              id="hz-depth"
              ref={scrub}
              type="range"
              min={0}
              max={1}
              step={0.0005}
              defaultValue={cam.current.u}
              aria-valuetext={`r = ${fix(rAt(cam.current.u), 3)} M`}
              onChange={(e) => {
                cam.current.u = Number(e.target.value)
                e.target.setAttribute('aria-valuetext', `r = ${fix(rAt(cam.current.u), 3)} M`)
                dirty.current = true
              }}
            />
            <div className="hz-marks" aria-hidden>
              {MARKS.map(([r, t]) => (
                <span key={t} className={r === 2 ? 'hz-h' : r === 3 || r === 6 ? 'hz-minor' : ''} style={{ left: `${uAt(r) * 100}%` }}>
                  {t}
                </span>
              ))}
            </div>
          </div>
        </div>
      </Stage>
      <FallGuide f={F} zone={zone} label={label} />
    </>
  )
}

/** The live readout and the light-cone compass, written straight to the DOM every frame. */
function writeLive(T: Table, r: number, el: (HTMLElement | null)[], svg: SVGSVGElement | null) {
  const x = Math.log(r)
  const at = (ys: number[]) => interp(T.lr, ys, x)
  const out = at(T.out)
  const inn = at(T.inn)
  const b = at(T.beta)
  const fmt = (v: number) => (Math.abs(v) < 1e-3 ? sci(v, 2) : fix(v, 3))
  const put = (i: number, s: string) => {
    const e = el[i]
    if (e && e.textContent !== s) e.textContent = s
  }
  put(0, `${fix(r, r < 0.1 ? 4 : 3)} M`)
  put(1, `${fix(at(T.tau), 3)} M`)
  put(2, `${fix(at(T.left), 3)} M`)
  put(3, fix(b, 3))
  put(4, `${out >= 0 ? '+' : '−'}${fmt(Math.abs(out))}`)
  put(5, `×${fix(at(T.up), 3)}`)
  put(6, `${sci(at(T.tide), 2)} g`)
  put(7, r > 2 ? `${fix(at(T.t), 2)} M` : 'none')
  put(8, r > 2 ? 'on a clock far away' : 'inside, the far-away t is no longer a time')
  if (svg) {
    // Each ray is drawn at its angle from the vertical T axis, atan(dr/dT), so the cone fits.
    const L = 58
    const pt = (slope: number) => {
      const a = Math.atan(slope)
      return [L * Math.sin(a), -L * Math.cos(a)] as const
    }
    const po = pt(out)
    const pi = pt(inn)
    const py = pt(-b)
    const set = (k: string, p: readonly [number, number]) => {
      const e = svg.querySelector(`[data-k="${k}"]`)
      e?.setAttribute('x2', p[0].toFixed(2))
      e?.setAttribute('y2', p[1].toFixed(2))
    }
    set('out', po)
    set('in', pi)
    set('you', [py[0] * 0.8, py[1] * 0.8])
    svg.querySelector('[data-k="cone"]')?.setAttribute('d', `M0,0 L${po[0].toFixed(2)},${po[1].toFixed(2)} A${L},${L} 0 0 0 ${pi[0].toFixed(2)},${pi[1].toFixed(2)} Z`)
  }
}

function FallGuide({ f, zone, label }: { f: ReturnType<typeof useEngine<'horizon.fall'>>['data']; zone: 'out' | 'in' | 'end'; label: string }) {
  const u = f?.time_unit_s ?? 0
  return (
    <Guide title="Falling through the horizon">
      <Now
        title={
          !f
            ? 'Integrating the fall'
            : zone === 'in'
              ? `Inside: at most ${duration(f.tau_horizon_to_singularity * u)} left, for ${label}`
              : zone === 'end'
                ? 'At the end of the fall'
                : `${duration(f.tau_to_horizon * u)} from 30 M to the horizon, on your clock`
        }
        kind={f?.kind}
      >
        You fall from 30 M, having dropped from rest far away. Each pixel is a photon traced backwards from your eye through the exact Schwarzschild
        geometry, in your own frame, so the view stays sharp as you cross r = 2M.
      </Now>
      <p className="gx-lede">Nothing marks the crossing. What changes is where light, and you, can go.</p>
      <section>
        <h3>What you are seeing</h3>
        <p>
          Ahead, the black disc is every direction whose light, traced back, came from the hole: there is none. The bright ring around it is starlight and
          disk light that skimmed the photon sphere at 3 M. The whole sky is squeezed and brightened towards the direction you move, the same aberration as
          flying fast in empty space, and that is why the dark never swallows the sky: even at the horizon it covers less than half of it.
        </p>
        <p>
          Look back up and the universe you left is still there, redder the deeper you go, because you are falling away from the light that chases you. You
          keep seeing it until the end.
        </p>
      </section>
      <section>
        <h3>Why nothing happens at 2M</h3>
        <p>
          The horizon is not a surface made of anything. It is the place where outward light can only stand still, and it is defined by the whole future of
          the spacetime, not by anything local. A falling observer feels only tides, and those depend on the mass:
        </p>
        <Tex block>{'\\Delta a = \\frac{2GM\\,\\ell}{r^3}, \\qquad \\Delta a\\big|_{r=2M} \\propto \\frac{1}{M^2}'}</Tex>
        <p>
          {f
            ? f.r_tidal_10g > 2
              ? `Around this hole the stretch reaches 10 g at ${fix(f.r_tidal_10g, 1)} M, before the horizon; a small hole tears you apart outside it.`
              : `Around this hole the stretch reaches only ${sci(f.tidal_g_at_horizon, 2)} g at the horizon and 10 g at ${fix(f.r_tidal_10g, 3)} M, well inside. A big hole lets you cross without noticing.`
            : 'Bigger holes have gentler horizons.'}{' '}
          Switch the hole to compare.
        </p>
      </section>
      <section>
        <h3>The time you have left</h3>
        <p>Inside, r is no longer a place you can stay at; it shrinks the way time passes. For someone who fell from rest far away, the time left is</p>
        <Tex block>{'\\tau_{\\text{left}} = \\tfrac{2}{3}\\sqrt{2}\\,M\\left(\\frac{r}{M}\\right)^{3/2}'}</Tex>
        <p>
          {f ? `From the horizon that is ${fix(f.tau_horizon_to_singularity, 4)} M of proper time, ${duration(f.tau_horizon_to_singularity * u)} for ${label}. ` : ''}
          Firing a rocket does not buy time: no path from the horizon lasts longer than πM, and pushing outward hard only shortens it.
        </p>
      </section>
      <section>
        <h3>How the picture is made</h3>
        <p>
          The geometry is written in Painlevé–Gullstrand coordinates, whose time T is your own clock and whose slices of constant T are flat. A photon reaching
          you along −d has energy E and angular momentum L, and backwards from the camera it follows
        </p>
        <Tex block>{'E = 1 + \\beta\\,d_r,\\quad L = r\\,|d_\\perp|,\\qquad \\left(\\frac{dr}{d\\lambda}\\right)^2 = E^2 - \\frac{L^2}{r^2}\\left(1 - \\frac{2M}{r}\\right)'}</Tex>
        <p>
          which is regular at the horizon. Inside, the right side is positive for every ray, so every photon you see came from larger r. Rays with E &lt; 0
          can only come from the white hole of the eternal solution, out of another universe. A hole made by a collapsing star has no white hole: turn off
          the other universe to see that part of the sky go dark.
        </p>
        <p>
          The disk is a thin Keplerian disk from 6 M, coloured as a blackbody shifted by g = 1/(uᵗ(E − ΩL)) and dimmed as g⁴. Its colours are a visible-light
          stand-in: a real disk around a stellar hole shines in X-rays. Your eye adapts to the scene, so a reddened, fading sky stays visible, and the
          resolution adapts to keep the frame rate.
        </p>
      </section>
      <section>
        <h3>Try</h3>
        <p>
          Stop just outside the horizon and look back up: the sky is a bright, shrunken disc. Step across and look again. Then fall down the pole, with the
          line set near 4°, and watch the disk fold around the black.
        </p>
      </section>
    </Guide>
  )
}

// ── River: space falls inward, light swims in it ──

const VIEW_R = 7
/** Rain time T, in M, per second of wall time. */
const RIVER_SPEED = 3
const FLASHES = [
  ['At 4 M', 4],
  ['At 2.4 M', 2.4],
  ['On the horizon', 2],
  ['Inside, at 1.4 M', 1.4],
] as const

function River() {
  const [at, setAt] = useState<{ x: number; y: number }>({ x: 2.4, y: 0 })
  const flash = useEngine('horizon.flash', { x: at.x, y: at.y, n_rays: 144, t_max: 26, n_t: 140 })
  const D = flash.data
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const still = reducedMotion()
  const anim = useRef({ t: 0, key: '' })
  const parts = useRef<Float32Array | null>(null)
  const st = useLatest({ D, size })

  useFrame((_t, dt) => {
    const { D, size } = st.current
    const c = canvas.current
    if (!c || !size.w || !D) return
    const g = fit(c, size.w, size.h)
    const W = size.w
    const H = size.h
    const k = Math.min(W, H) / 2 / VIEW_R
    const cx = W / 2
    const cy = H / 2
    const key = `${D.t.length}:${D.xy[0]![0]}:${D.xy[0]![1]}`
    if (anim.current.key !== key) anim.current = { t: 0, key }
    const step = still ? 0 : dt * RIVER_SPEED
    anim.current.t += step
    const tMax = D.t[D.t.length - 1]!
    if (anim.current.t > tMax + 6) anim.current.t = 0

    // Fade the last frame towards transparent, so the stars behind show and tracers leave short trails.
    g.globalCompositeOperation = 'destination-out'
    g.fillStyle = still ? 'rgba(0,0,0,1)' : 'rgba(0,0,0,0.3)'
    g.fillRect(0, 0, W, H)
    g.globalCompositeOperation = 'source-over'

    // The hole itself: black inside the horizon, so the starfield does not show through.
    const hole = g.createRadialGradient(cx, cy, 0, cx, cy, 2 * k)
    hole.addColorStop(0, 'rgba(0,0,0,1)')
    hole.addColorStop(0.92, 'rgba(0,0,0,0.92)')
    hole.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = hole
    g.beginPath()
    g.arc(cx, cy, 2 * k, 0, Math.PI * 2)
    g.fill()

    // Inflowing tracers, advected with dr/dT = −β from the engine's table.
    const N = 1400
    if (!parts.current) {
      const p = new Float32Array(N * 2)
      for (let i = 0; i < N; i++) {
        p[2 * i] = Math.sqrt(Math.random()) * VIEW_R * 2.4
        p[2 * i + 1] = Math.random() * Math.PI * 2
      }
      parts.current = p
    }
    const P = parts.current
    g.lineCap = 'round'
    g.lineWidth = 1
    for (let i = 0; i < N; i++) {
      const r = P[2 * i]!
      const a = P[2 * i + 1]!
      const b = interp(D.river_r, D.river_beta, r)
      let rn = r - b * step
      if (rn < 0.06) {
        rn = (Math.hypot(W, H) / 2 / k) * (1 + 0.15 * Math.random())
        P[2 * i + 1] = Math.random() * Math.PI * 2
      }
      P[2 * i] = rn
      const tail = Math.max(0.03, b * 0.18)
      g.strokeStyle = r < 2 ? rgba(INKS.hot, 0.6) : rgba(INKS.warm, 0.14 + 0.3 * Math.min(1, b))
      g.beginPath()
      g.moveTo(cx + Math.cos(a) * r * k, cy - Math.sin(a) * r * k)
      g.lineTo(cx + Math.cos(a) * (r + tail) * k, cy - Math.sin(a) * (r + tail) * k)
      g.stroke()
    }

    // The horizon and the photon sphere.
    g.strokeStyle = rgba(INKS.warm, 0.9)
    g.lineWidth = 1.4
    g.beginPath()
    g.arc(cx, cy, 2 * k, 0, Math.PI * 2)
    g.stroke()
    g.setLineDash([3, 5])
    g.strokeStyle = rgba(INKS.cool, 0.4)
    g.beginPath()
    g.arc(cx, cy, 3 * k, 0, Math.PI * 2)
    g.stroke()
    g.setLineDash([])

    // The flash: every ray from the engine, joined into its wavefront.
    const ts = D.t
    const t = Math.min(anim.current.t, tMax)
    let f = 0
    while (f < ts.length - 2 && ts[f + 1]! < t) f++
    const w = Math.min(1, Math.max(0, (t - ts[f]!) / (ts[f + 1]! - ts[f]!)))
    const A = D.xy[f]!
    const B = D.xy[f + 1]!
    const S = D.shift[f]!
    const n = D.n_rays
    const fade = anim.current.t > tMax ? Math.max(0, 1 - (anim.current.t - tMax) / 6) : 1
    const pts: ([number, number, number] | null)[] = []
    for (let i = 0; i < n; i++) {
      const ax = A[2 * i]
      const ay = A[2 * i + 1]
      const bx = B[2 * i]
      const by = B[2 * i + 1]
      if (ax == null || ay == null) {
        pts.push(null)
        continue
      }
      const x = bx == null || by == null ? ax : ax + w * (bx - ax)
      const y = bx == null || by == null ? ay : ay + w * (by - ay)
      pts.push([cx + x * k, cy - y * k, S[i] ?? 1])
    }
    g.lineWidth = 1.8
    for (let i = 0; i < n; i++) {
      const p = pts[i]
      const q = pts[(i + 1) % n]
      if (!p || !q) continue
      if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.25 * Math.min(W, H)) continue
      g.strokeStyle = shiftColour(p[2], 0.85 * fade)
      g.beginPath()
      g.moveTo(p[0], p[1])
      g.lineTo(q[0], q[1])
      g.stroke()
    }
    for (const p of pts) {
      if (!p) continue
      g.fillStyle = shiftColour(p[2], fade)
      g.beginPath()
      g.arc(p[0], p[1], 1.8, 0, Math.PI * 2)
      g.fill()
    }
    // Where the flash went off.
    const e0 = D.xy[0]!
    g.strokeStyle = rgba(INKS.mid, 0.7)
    g.lineWidth = 1.2
    g.beginPath()
    g.arc(cx + num(e0[0]) * k, cy - num(e0[1]) * k, 5, 0, Math.PI * 2)
    g.stroke()

    g.font = '13px "Literata Variable", Georgia, serif'
    g.fillStyle = rgba(INKS.warm, 0.85)
    g.fillText('horizon', cx + 2 * k * 0.72 + 6, cy - 2 * k * 0.72)
    g.fillStyle = rgba(INKS.cool, 0.75)
    g.fillText('photon sphere', cx + 3 * k * 0.72 + 6, cy - 3 * k * 0.72)
  })

  const pick = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget.getBoundingClientRect()
    const k = Math.min(el.width, el.height) / 2 / VIEW_R
    const x = (e.clientX - el.left - el.width / 2) / k
    const y = -(e.clientY - el.top - el.height / 2) / k
    const r = Math.hypot(x, y)
    if (r < 0.2 || r > VIEW_R * 1.4) return
    setAt({ x: Number(x.toFixed(3)), y: Number(y.toFixed(3)) })
  }

  const r0 = Math.hypot(at.x, at.y)
  const where = r0 > 2.001 ? 'outside: the outward part escapes' : r0 > 1.999 ? 'on the horizon: the outward edge hangs there' : 'inside: every part of it falls in'
  return (
    <>
      <Tools>
        {FLASHES.map(([l, x]) => (
          <Chip key={l} on={Math.abs(at.x - x) < 1e-6 && Math.abs(at.y) < 1e-6} onClick={() => setAt({ x, y: 0 })}>
            {l}
          </Chip>
        ))}
      </Tools>
      <Stage
        readout={
          <>
            <Line k="flash" ink="mid">
              <span className="gx-m">
                <b>r = {fix(r0, 2)} M</b> <span className="gx-dim">{where}</span>
              </span>
              {D && <Evidence kind={D.kind} />}
            </Line>
            <Line k="bluer" ink="cool">
              <span className="gx-dim">light gaining energy, as a falling observer measures it</span>
            </Line>
            <Line k="redder" ink="hot">
              <span className="gx-dim">light losing it</span>
            </Line>
            <Line k="space" ink="warm">
              <span className="gx-dim">tracers carried by the flow, red once inside</span>
            </Line>
            {D && (
              <Line k="H" ink="none">
                <span className="gx-m">
                  <b>{sci(D.null_error, 1)}</b> <span className="gx-dim">largest drift from the null condition along any ray</span>
                </span>
              </Line>
            )}
            <Problem error={flash.error} />
          </>
        }
      >
        <div className="gx-fill hz-river" ref={ref} onPointerDown={pick} role="img" aria-label="Tracers falling into the hole with a light flash spreading through them">
          <canvas ref={canvas} />
        </div>
        <div className="hz-hint">Click anywhere to set off a flash</div>
      </Stage>
      <Guide title="Space as a river">
        <Now title={`A flash at ${fix(r0, 2)} M`} kind={D?.kind}>
          The gold streaks are space itself, falling inward. The ring is a single flash of light, every ray integrated by the engine, moving at c through the
          flow around it.
        </Now>
        <p className="gx-lede">Outside the horizon the outward edge of the flash makes headway. At 2M the river runs at c and it stands still. Inside it is swept in.</p>
        <section>
          <h3>The river model</h3>
          <p>In Painlevé–Gullstrand coordinates the Schwarzschild geometry reads</p>
          <Tex block>{'ds^2 = -dT^2 + \\left(dr + \\beta\\,dT\\right)^2 + r^2 d\\Omega^2, \\qquad \\beta = \\sqrt{2M/r}'}</Tex>
          <p>
            Read it as flat space flowing inward at speed β, with T the clock of someone carried along. Light moves at c relative to the local flow, so a radial
            ray has
          </p>
          <Tex block>{'\\frac{dr}{dT} = \\pm 1 - \\beta'}</Tex>
          <p>
            β reaches 1 exactly at r = 2M. That is the whole meaning of the horizon: the place where the flow outruns the fastest swimmer. The flow is
            speeding up inward, and that stretching is the tide.
          </p>
        </section>
        <section>
          <h3>Is the river real?</h3>
          <p>
            It is a choice of coordinates, not a substance; you could not measure a current by dipping a probe in. But every number it gives is something a
            falling observer would measure: their own clock, the speed of light past them, the colour of the flash. That is why it is the cleanest way to see
            the horizon.
          </p>
        </section>
        <section>
          <h3>The colours</h3>
          <p>
            Each ray is coloured by the energy a falling observer at that point would measure, relative to the emitter. Light sent inward gains energy and turns
            blue; light climbing outward loses it and reddens. Near the horizon the outward edge reddens without limit.
          </p>
        </section>
        <section>
          <h3>Try</h3>
          <p>Set off a flash just outside the horizon, then just inside. Watch the outward edge: it creeps away, then hangs, then turns back.</p>
        </section>
      </Guide>
    </>
  )
}

function shiftColour(s: number, a: number) {
  const k = Math.max(-1, Math.min(1, Math.log(Math.max(s, 1e-6)) / Math.log(4)))
  const blue = INKS.cool
  const red = INKS.hot
  const white = INKS.mid
  const c = k >= 0 ? white.map((w, i) => w + (blue[i]! - w) * k) : white.map((w, i) => w + (red[i]! - w) * -k)
  return rgba(c as unknown as [number, number, number], a)
}

// ── Light cones tip over ──

function Cones() {
  const L = useEngine('horizon.lightcones', { r_max: 8, t_max: 10, n: 12 })
  const D = L.data
  const W = 600
  const H = 480
  const pad = { l: 40, r: 16, t: 16, b: 34 }
  // One scale for r and T, so a cone keeps its true tilt.
  const k = (W - pad.l - pad.r) / 8
  const X = (r: number) => pad.l + r * k
  const Y = (t: number) => H - pad.b - t * k
  const path = (tr: { r: number[]; t: number[] }) => tr.r.map((r, i) => `${i ? 'L' : 'M'}${X(Math.min(r, 8.4)).toFixed(1)},${Y(tr.t[i]!).toFixed(1)}`).join('')
  const cool = rgba(INKS.cool, 1)
  const warm = rgba(INKS.warm, 1)
  const hot = rgba(INKS.hot, 1)
  const mid = rgba(INKS.mid, 1)
  return (
    <>
      <Stage
        readout={
          <>
            <Line k="out" ink="cool">
              <span className="gx-m">
                <b><Tex>{'dr/dT = 1 - \\beta'}</Tex></b> <span className="gx-dim">light aimed outward</span>
              </span>
              {D && <Evidence kind={D.kind} />}
            </Line>
            <Line k="in" ink="mid">
              <span className="gx-m">
                <b><Tex>{'dr/dT = -1 - \\beta'}</Tex></b> <span className="gx-dim">light aimed inward</span>
              </span>
            </Line>
            <Line k="you" ink="warm">
              <span className="gx-m">
                <b><Tex>{'dr/dT = -\\beta'}</Tex></b> <span className="gx-dim">someone falling from rest far away</span>
              </span>
            </Line>
            <Problem error={L.error} />
          </>
        }
      >
        <svg viewBox={`0 0 ${W} ${H}`} className="gx-fill hz-cones" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Radial light rays and falling observers in Painlevé–Gullstrand coordinates">
          <defs>
            <clipPath id="hz-clip">
              <rect x={pad.l} y={pad.t} width={W - pad.l - pad.r} height={H - pad.t - pad.b} />
            </clipPath>
          </defs>
          <rect x={pad.l} y={pad.t} width={X(2) - pad.l} height={H - pad.t - pad.b} fill={rgba(INKS.hot, 0.07)} />
          <g clipPath="url(#hz-clip)">
            {D?.ingoing.map((tr, i) => <path key={`i${i}`} d={path(tr)} fill="none" stroke={mid} strokeWidth={1} opacity={0.35} />)}
            {D?.outgoing.map((tr, i) => <path key={`o${i}`} d={path(tr)} fill="none" stroke={cool} strokeWidth={1.4} opacity={0.85} />)}
            {D?.rain.map((tr, i) => <path key={`r${i}`} d={path(tr)} fill="none" stroke={warm} strokeWidth={1.3} strokeDasharray="5 4" opacity={0.85} />)}
            {D &&
              [1.2, 4.6].flatMap((t0) =>
                [1.2, 2, 3.3, 5, 7].map((rc) => {
                  // The engine's slopes at the grid point nearest rc; a short cone of height dt.
                  let i = 0
                  for (let j = 1; j < D.grid_r.length; j++) if (Math.abs(D.grid_r[j]! - rc) < Math.abs(D.grid_r[i]! - rc)) i = j
                  const r = D.grid_r[i]!
                  const dt = 0.45
                  const o = D.slope_out[i]!
                  const n = D.slope_in[i]!
                  return (
                    <path
                      key={`${t0}-${rc}`}
                      d={`M${X(r)},${Y(t0)} L${X(r + o * dt)},${Y(t0 + dt)} L${X(r + n * dt)},${Y(t0 + dt)} Z`}
                      fill={rgba(INKS.cool, 0.22)}
                      stroke={cool}
                      strokeWidth={1.1}
                      strokeLinejoin="round"
                    />
                  )
                }),
              )}
          </g>
          <line x1={X(2)} x2={X(2)} y1={pad.t} y2={H - pad.b} stroke={warm} strokeWidth={1.6} />
          <text x={X(2) + 6} y={pad.t + 14} fill={warm}>
            horizon
          </text>
          <text x={X(2) - 6} y={pad.t + 14} fill={hot} textAnchor="end">
            inside
          </text>
          <path
            d={Array.from({ length: 28 }, (_, i) => `${i ? 'L' : 'M'}${pad.l + (i % 2) * 4},${pad.t + (i * (H - pad.t - pad.b)) / 27}`).join('')}
            fill="none"
            stroke={hot}
            strokeWidth={1.3}
          />
          <text x={pad.l + 12} y={H - pad.b - 10} fill={hot}>
            r = 0
          </text>
          <line x1={pad.l} x2={W - pad.r} y1={H - pad.b} y2={H - pad.b} className="hz-rule" />
          {[0, 2, 4, 6].map((r) => (
            <text key={r} x={X(r)} y={H - 12} className="hz-tick" textAnchor="middle">
              {r}
            </text>
          ))}
          <text x={W - pad.r} y={H - 12} className="hz-tick" textAnchor="end">
            r, in M
          </text>
          <text x={10} y={pad.t + 12} className="hz-tick">
            T
          </text>
        </svg>
      </Stage>
      <Guide title="Light cones tip over">
        <Now title="Inside, every future points at r = 0" kind={D?.kind}>
          Each small triangle is a light cone: the two edges are light aimed straight out and straight in, and anything with mass moves somewhere between them.
          Time runs up the page and both axes share one scale, so a tilt is a true tilt.
        </Now>
        <p className="gx-lede">Far out, the cones stand nearly upright. Closer in they lean inward, at the horizon the outer edge is vertical, and inside both edges point in.</p>
        <section>
          <h3>Reading the diagram</h3>
          <p>
            The blue curves are outward light from a sequence of starting places. Outside 2M they climb away, slowly at first. One starting exactly at 2M runs
            straight up the page forever: it is the horizon. Any that start inside bend back to r = 0. The faint lines are inward light, and the gold dashes are
            people falling from rest far away, each reaching r = 0 in a finite T.
          </p>
        </section>
        <section>
          <h3>Why r becomes time</h3>
          <p>
            Outside the horizon you can hover at fixed r with a rocket: your path is a vertical line, inside your cone. Inside, a vertical line lies outside
            every cone. Standing still would need faster than light. Smaller r is simply the future, in the same way tomorrow is; no thrust, in any direction,
            changes that. This is what &ldquo;nothing escapes&rdquo; means, more precisely than any talk of escape speed.
          </p>
        </section>
        <section>
          <h3>Where the slopes come from</h3>
          <p>
            In the river coordinates, light moves at c through space that falls at β = √(2M/r), so the edges are 1 − β and −1 − β. Each cone keeps the same
            opening; it is the flow that tilts it.
          </p>
          <Tex block>{'\\beta(2M) = 1 \\quad\\Longrightarrow\\quad \\frac{dr}{dT}\\Big|_{\\text{out}} = 0'}</Tex>
        </section>
      </Guide>
    </>
  )
}

// ── From outside ──

function Outside({ massId, setMassId }: { massId: MassId; setMassId: (m: MassId) => void }) {
  const mass = MASSES.find((m) => m[0] === massId)![1]
  const label = MASSES.find((m) => m[0] === massId)![2]
  const beacon = useEngine('horizon.beacon', { r_start: 10, r_obs: 1e6, n: 900, mass_solar: mass })
  const B = beacon.data
  const [frac, setFrac] = useState(0)
  const [playing, setPlaying] = useState(false)
  const still = reducedMotion()
  const tEnd = B ? num(B.t_g_1em3) * 1.15 : 1
  useFrame(
    (_t, dt) => {
      setFrac((f) => {
        const n = f + dt / 14
        if (n >= 1) {
          setPlaying(false)
          return 1
        }
        return n
      })
    },
    playing && !still,
  )
  const curve = useMemo(() => {
    if (!B) return null
    const lim = num(B.t_g_1em6)
    const x: number[] = []
    const y: number[] = []
    B.t_obs.forEach((t, i) => {
      if (t <= lim) {
        x.push(t)
        y.push(B.ln_g[i]! / Math.LN10)
      }
    })
    return { x, y }
  }, [B])

  const tObs = frac * tEnd
  const tau = B ? interp(B.t_obs, B.tau, tObs) : 0
  const g = B ? Math.exp(interp(B.t_obs, B.ln_g, tObs)) : 1
  const u = B?.time_unit_s ?? 0
  const col = blackbody(6500 * g)
  const glow = Math.min(1, g ** 4 * 1.2)
  const turns = B ? Math.min(B.tau_to_horizon, tau) / B.tau_to_horizon : 0
  const sup = (v: number) => `10${String(Math.round(v)).replace(/./g, (c) => ({ '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' })[c] ?? c)}`

  return (
    <>
      <Tools>
        <Play
          playing={playing}
          label={playing ? 'Pause' : 'Watch it fall'}
          onClick={() => {
            if (frac >= 1) setFrac(0)
            setPlaying((p) => !p)
          }}
        />
        <span className="gx-act">{playing ? 'Falling' : frac >= 1 ? 'Faded' : 'Watch it fall'}</span>
        <Slider
          name="t"
          title="Your time far away, in units of M"
          wide
          value={frac}
          min={0}
          max={1}
          onChange={(v) => {
            setFrac(v)
            setPlaying(false)
          }}
          format={(v) => `${fix(v * tEnd, 1)} M`}
        />
        <Segmented label="Hole" value={massId} options={massOptions} onChange={setMassId} />
      </Tools>
      <Stage
        readout={
          <>
            {B && (
              <>
                <Line k={<Tex>{'\\tau'}</Tex>} ink="warm">
                  <span className="gx-m">
                    <b>{fix(tau, 3)} M</b> <span className="gx-dim">on the beacon&rsquo;s clock as you see it; it crosses at {fix(B.tau_to_horizon, 3)} M</span>
                  </span>
                  <Evidence kind={B.kind} />
                </Line>
                <Line k="g" ink="hot">
                  <span className="gx-m">
                    <b>×{g > 1e-3 ? fix(g, 4) : sci(g, 2)}</b> <span className="gx-dim">the frequency you receive, against what it sends</span>
                  </span>
                </Line>
                <Line k="10×" ink="cool">
                  <span className="gx-m">
                    <b>{duration(num(B.t_g_0p1) * u)}</b> <span className="gx-dim">until it is ten times redder, for {label}</span>
                  </span>
                </Line>
                <Line k="1000×" ink="cool">
                  <span className="gx-m">
                    <b>{duration(num(B.t_g_1em3) * u)}</b> <span className="gx-dim">until a thousand times</span>
                  </span>
                </Line>
                <Line k="e-fold" ink="none">
                  <span className="gx-m">
                    <b>{fix(B.efold, 3)} M</b> <span className="gx-dim">of your time for each factor of e, {duration(B.efold * u)}</span>
                  </span>
                </Line>
              </>
            )}
            <Problem error={beacon.error} />
          </>
        }
        inset={
          curve && (
            <Chart
              label="The beacon's light fades exponentially"
              height={190}
              xLabel="your time, M"
              yLabel="received frequency"
              format={{ y: sup }}
              series={[{ x: curve.x, y: curve.y, ink: INKS.hot, width: 2 }]}
              points={[{ x: tObs, y: Math.log10(g), ink: INKS.warm }]}
            />
          )
        }
      >
        <div className="gx-fill hz-out">
          <div className="hz-clock" style={{ ['--glow' as string]: String(glow), ['--c' as string]: rgb(col) }}>
            <ClockFace turns={turns} colour={rgb(col, 0.25 + 0.75 * Math.min(1, glow * 3))} />
          </div>
          <p className="hz-out-cap">The beacon&rsquo;s clock, as the light reaches you</p>
        </div>
      </Stage>
      <OutsideGuide b={B} />
    </>
  )
}

function OutsideGuide({ b }: { b: ReturnType<typeof useEngine<'horizon.beacon'>>['data'] }) {
  return (
    <Guide title="What a friend far away sees">
      <Now title={b ? `It crosses after ${fix(b.tau_to_horizon, 2)} M of its own time. You never see that moment.` : 'Tracing the light'} kind={b?.kind}>
        A beacon falls from 10 M, ticking. Its clock is shown as its light reaches you, far away. The hands slow, the colour reddens and the glow fades,
        and the last tick before the horizon never arrives.
      </Now>
      <p className="gx-lede">Both stories are true. The beacon crosses in finite time; your picture of it freezes and fades forever.</p>
      <section>
        <h3>Why the image freezes</h3>
        <p>
          Light sent from just outside the horizon spends longer and longer climbing out. Light sent from the horizon itself stays there. So each tick takes
          longer to reach you than the last, and the final one before crossing would take forever. What you see is the beacon slowing towards a moment it
          passes without noticing.
        </p>
      </section>
      <section>
        <h3>Why it fades so fast</h3>
        <p>Late in the fall the received frequency drops exponentially in your time:</p>
        <Tex block>{'g \\propto e^{-t/4M} = e^{-\\kappa t}, \\qquad \\kappa = \\frac{1}{4M}'}</Tex>
        <p>
          κ is the surface gravity of the horizon. The fade is so quick that for a stellar hole the beacon is gone in well under a second; only for the giants
          does it take hours. Photons arrive further and further apart as well, so the beacon sends you a finite number before crossing: the image does not
          linger, it goes out.
        </p>
      </section>
      <section>
        <h3>The same number as Hawking&rsquo;s</h3>
        <p>
          The surface gravity that sets this fade also sets the temperature of a hole&rsquo;s Hawking glow, T = κ/2π in natural units. The exponential
          stretching of light near the horizon is exactly what turns the vacuum into a faint thermal bath. The Frontiers world follows that thread.
        </p>
      </section>
      <section>
        <h3>Frozen stars</h3>
        <p>
          Early on, collapsed stars were called frozen stars for this reason. It is an effect of where you watch from, not a place where matter piles up:
          everything that falls in crosses, and the horizon you see is the last light, not the last stuff.
        </p>
      </section>
    </Guide>
  )
}

function ClockFace({ turns, colour }: { turns: number; colour: string }): ReactNode {
  const a = turns * Math.PI * 2 * 3
  return (
    <svg viewBox="-50 -50 100 100" aria-hidden>
      <circle r={46} fill="none" stroke={colour} strokeWidth={1.6} />
      {Array.from({ length: 12 }, (_, i) => {
        const t = (i / 12) * Math.PI * 2
        return <line key={i} x1={Math.sin(t) * 38} y1={-Math.cos(t) * 38} x2={Math.sin(t) * 44} y2={-Math.cos(t) * 44} stroke={colour} strokeWidth={1.4} />
      })}
      <line x1={0} y1={0} x2={Math.sin(a) * 34} y2={-Math.cos(a) * 34} stroke={colour} strokeWidth={2.2} strokeLinecap="round" />
      <circle r={2.5} fill={colour} />
    </svg>
  )
}

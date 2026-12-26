// Black holes. One spinning (Kerr) hole seen six ways: a ray-traced hole you fly round and fall into, its
// shadow, light you fire at it from above, the disk that feeds it, a fall plotted against the clocks, and a
// planet whose clock runs years slow. Every number is the engine's.

import { useContext, useRef, useState } from 'react'
import type { ResultOf } from '@gravity/engine'
import Explore from '../labs/hole/Explore.tsx'
import { HoleView, type Pose } from '../labs/hole/HoleView.tsx'
import { RayTable, launches, throwSpeed, type Aim, type Marks, type Rays, type Tool } from '../labs/hole/RayTable.tsx'
import { css } from '../glyphs.ts'
import { duration, fix, sci } from '../lib/format.ts'
import { fit, useEngine, useFrame, usePersist, useSize } from '../lib/hooks.ts'
import type { ColourMode } from '../lib/spacetime.ts'
import { Tex } from '../lib/ui.tsx'
import { INKS } from '../shell/inks.ts'
import { Chip, Evidence, Guide, GuideSlot, Line, Modes, Now, Play, Problem, Segmented, Slider, Stage, Tools } from '../shell/kit.tsx'

type Scene = 'explore' | 'shadow' | 'rays' | 'disk' | 'fall' | 'miller'
const SCENES = [
  ['explore', 'Explore'],
  ['shadow', 'Shadow'],
  ['rays', 'Shoot light'],
  ['disk', 'Disk'],
  ['fall', 'Fall'],
  ['miller', 'Miller'],
] as const

const SGR_A = 4.297e6 // solar masses
const R_OUT = 26
const FROM = 30
const DRAWN_MAX = 0.9999 // the renderer cannot resolve a hole closer to extremal than this

const TOOLS = [
  ['beam', 'Beam'],
  ['flash', 'Flash'],
  ['rock', 'Rock'],
] as const
// The volley fired when the scene opens: a beam from the left, spread across both sides of the hole.
const DEMO: Aim = { x: -20, y: 0, dir: 0, len: 0 }

type FallFrame = { r: number; tau: number; t: number; rate: number; v: number; unit: number }

export default function Hole() {
  const [scene, setScene] = usePersist<Scene>('hole.view', 'explore')
  const [spin, setSpin] = usePersist('hole.spin', 0.6)
  const [incl, setIncl] = usePersist('hole.incl', 84)
  const [mode, setMode] = usePersist<ColourMode>('hole.mode', 'light')
  const [yph, setYph] = usePersist('hole.yph', 7)
  const [tool, setTool] = usePersist<Tool>('hole.tool', 'beam')
  const [shot, setShot] = useState<{ aim: Aim; tool: Tool; nonce: number }>({ aim: DEMO, tool: 'beam', nonce: 0 })
  const [aim, setAim] = useState<Aim | null>(null)
  const [falling, setFalling] = useState(false)
  const [landed, setLanded] = useState(false)
  const [stageRef, size] = useSize<HTMLDivElement>()
  const guideOpen = useContext(GuideSlot) !== null

  // ── engine ──
  const miller = useEngine('kerr.solve', scene === 'miller' ? { hours_per_years: yph } : null)
  const drawnSpin = scene === 'miller' ? Math.min(DRAWN_MAX, 1 - (miller.data?.one_minus_spin ?? 1e-4)) : spin
  const disk = useEngine('kerr.disk', scene === 'explore' ? null : { spin: drawnSpin, r_out: R_OUT, n: 48, mass_solar: SGR_A })
  const props = useEngine('kerr.properties', scene === 'shadow' || scene === 'disk' || scene === 'rays' ? { spin, n: 4 } : null)
  const shadow = useEngine('kerr.shadow', scene === 'shadow' ? { spin, inclination_deg: incl, n: 160 } : null)
  const fall = useEngine('kerr.infall', scene === 'fall' ? { spin, r_start: FROM, n: 900, mass_solar: SGR_A } : null)

  // Rays: the fired volley and, while aiming, a live preview of the same shot.
  const K0 = props.data
  const marks: Marks | null = K0
    ? { a: K0.spin, rp: K0.horizon_outer, rm: K0.horizon_inner, ergo: K0.ergosphere_equator, pro: K0.photon_prograde, retro: K0.photon_retrograde }
    : null
  const shotArgs = (s: { aim: Aim; tool: Tool }, n: number) => {
    if (!marks) return null
    const rays = launches(s.tool, s.aim, marks)
    if (!rays.length) return null
    return s.tool === 'rock'
      ? { spin, rays, n, body: 'matter' as const, speed: throwSpeed(s.aim.len), mass_solar: SGR_A }
      : { spin, rays, n, body: 'light' as const, mass_solar: SGR_A }
  }
  const firedArgs = scene === 'rays' ? shotArgs(shot, 320) : null
  const fired = useEngine('kerr.rays', firedArgs)
  const preview = useEngine('kerr.rays', scene === 'rays' && aim ? shotArgs({ aim, tool }, 140) : null)
  // Only hand the table a volley that is the shot just fired, not the last one still on its way back.
  const R = fired.data
  const first = firedArgs?.rays[0]
  const matches =
    R && firedArgs && first && R.rays.length === firedArgs.rays.length && Math.abs(R.spin - spin) < 1e-9 && R.body === firedArgs.body &&
    Math.abs(R.rays[0]!.x[0]! - first[0]) < 1e-6 && Math.abs(R.rays[0]!.y[0]! - first[1]) < 1e-6
  const volleyRef = useRef<{ data: Rays; nonce: number } | null>(null)
  if (matches && (volleyRef.current?.data !== R || volleyRef.current.nonce !== shot.nonce)) volleyRef.current = { data: R, nonce: shot.nonce }
  const volley = matches ? volleyRef.current : null

  const base: Pose =
    scene === 'shadow'
      ? { spin, incl, dist: 34, fov: 38, mode: 'light' }
      : scene === 'disk'
        ? { spin, incl: 78, dist: 30, fov: 44, mode }
        : scene === 'fall'
          ? { spin, incl: 88, dist: FROM, fov: 70, mode: 'light' }
          : { spin: drawnSpin, incl: 84, dist: 20, fov: 56, mode: 'light' }
  // A portrait screen is narrow: widen the view so the hole and its disk still fit across it.
  const tall = size.w > 0 && size.h > size.w * 1.15
  const pose: Pose = tall ? { ...base, fov: Math.min(100, base.fov * Math.min(2, (size.h / size.w) * 0.95)) } : base

  // On a wide screen the manual opens over the rail, not the stage; on a phone it is a sheet over the
  // stage, so lift the hole above it.
  const phone = size.w > 0 && size.w <= 720
  const lens: [number, number] = !size.h
    ? [0, 0]
    : phone
      ? [0, guideOpen ? 0.6 : 0.16]
      : [0, 0.04]

  const pick = (s: Scene) => {
    setFalling(false)
    setLanded(false)
    setScene(s)
  }

  // The fall's live lines are written straight into the DOM every frame.
  const live = useRef<FallFrame | null>(null)
  const lines = useRef<(HTMLSpanElement | null)[]>([])
  const onFallFrame = (f: FallFrame) => {
    live.current = f
    const [r, tau, t, rate] = lines.current
    if (r) r.textContent = `${fix(f.r, 2)} M`
    if (tau) tau.textContent = duration(f.tau * f.unit)
    if (t) t.textContent = duration(f.t * f.unit)
    if (rate) rate.textContent = f.rate < 1e-3 ? sci(f.rate, 2) : fix(f.rate, 3)
  }

  const S = shadow.data
  const D = disk.data
  const K = props.data
  const F = fall.data
  const M = miller.data
  const sgr = S?.targets.find((t) => t.name.startsWith('Sgr'))
  const error = [miller, disk, props, shadow, fall, fired].map((x) => x.error).find(Boolean)

  // ── controls ──
  const tools = (
    <Tools>
      {scene !== 'miller' && (
        <Slider
          name="a"
          title="Spin, as a fraction of the most a hole of this mass can have"
          value={spin}
          min={0}
          max={0.998}
          onChange={(v) => {
            setSpin(v)
            if (scene === 'fall') {
              setFalling(false)
              setLanded(false)
            }
          }}
          format={(v) => fix(v, 3)}
        />
      )}
      {scene === 'rays' && (
        <Segmented label="What to fire" value={tool} options={TOOLS} onChange={setTool} />
      )}
      {scene === 'shadow' && <Slider name="i" title="Inclination: 90° looks along the disk" value={incl} min={5} max={90} onChange={setIncl} format={(v) => `${fix(v, 0)}°`} />}
      {scene === 'disk' && (
        <>
          <Chip on={mode === 'light'} onClick={() => setMode('light')} dot="warm">
            Light
          </Chip>
          <Chip on={mode === 'shift'} onClick={() => setMode('shift')} dot="cool">
            Shift
          </Chip>
          <Chip on={mode === 'order'} onClick={() => setMode('order')} dot="mid">
            Order
          </Chip>
        </>
      )}
      {scene === 'fall' && (
        <>
          <Play
            playing={falling}
            label={falling ? 'Pause the fall' : landed ? 'Fall again' : 'Fall in'}
            onClick={() => {
              if (landed) {
                setLanded(false)
                setFalling(false)
                requestAnimationFrame(() => setFalling(true))
              } else setFalling((f) => !f)
            }}
          />
          <span className="gx-act">{falling ? 'Falling' : landed ? 'At the horizon' : `From ${FROM} M`}</span>
        </>
      )}
      {scene === 'miller' && (
        <Slider name="years per hour" wide log value={yph} min={0.01} max={100} onChange={setYph} format={(v) => (v < 1 ? fix(v, 2) : v < 10 ? fix(v, 1) : fix(v, 0))} />
      )}
    </Tools>
  )

  // ── readout ──
  let readout: React.ReactNode = null
  if (scene === 'shadow' && S && K) {
    readout = (
      <>
        <Line k={<Tex>{'r_+'}</Tex>} ink="mid">
          <span className="gx-m">
            <b>{fix(K.horizon_outer, 3)} M</b> <span className="gx-dim">the horizon</span>
          </span>
          <Evidence kind={K.kind} />
        </Line>
        <Line k={<Tex>{'r_{\\gamma}'}</Tex>} ink="cool">
          <span className="gx-m">
            <b>{fix(K.photon_prograde, 2)} M</b> <span className="gx-dim">with the spin, and</span> <b>{fix(K.photon_retrograde, 2)} M</b> <span className="gx-dim">against it</span>
          </span>
        </Line>
        <Line k="d" ink="mid">
          <span className="gx-m">
            <b>{fix(S.area_diameter, 2)} M</b> <span className="gx-dim">across the shadow, {fix(S.schwarzschild_diameter, 2)} M without spin</span>
          </span>
          <Evidence kind={S.kind} />
        </Line>
        {sgr && (
          <Line k="Sgr A*" ink="warm">
            <span className="gx-m">
              <b>{fix(sgr.predicted_uas, 1)} µas</b> <span className="gx-dim">predicted; the EHT measured</span> <b>{fix(sgr.eht_ring_uas, 1)} ± {fix(sgr.eht_error_uas, 1)}</b>
            </span>
          </Line>
        )}
      </>
    )
  } else if (scene === 'rays' && R && matches) {
    const fell = R.rays.filter((r) => r.fate === 'inner_horizon' || r.fate === 'singularity').length
    const out = R.rays.filter((r) => r.fate === 'escaped').length
    const most = Math.max(...R.rays.map((r) => r.turns))
    const rock = R.body === 'matter' ? R.rays[0] : null
    readout = (
      <>
        <Line k="fate" ink="hot">
          <span className="gx-m">
            <b>{fell}</b> <span className="gx-dim">fell in,</span> <b>{out}</b> <span className="gx-dim">got away</span>
            {R.rays.length - fell - out > 0 && (
              <>
                {' '}
                <span className="gx-dim">and</span> <b>{R.rays.length - fell - out}</b> <span className="gx-dim">still circling</span>
              </>
            )}
          </span>
          <Evidence kind={R.kind} />
        </Line>
        {rock && rock.lambda_horizon !== null ? (
          <Line k={<Tex>{'\\tau'}</Tex>} ink="warm">
            <span className="gx-m">
              <b>{duration(rock.lambda_horizon * R.time_unit_s)}</b> <span className="gx-dim">on its clock to the horizon, then</span>{' '}
              <b>{duration((rock.lambda[rock.lambda.length - 1]! - rock.lambda_horizon) * R.time_unit_s)}</b>{' '}
              <span className="gx-dim">to {R.horizon_inner > 1e-6 ? 'the inner horizon' : 'the centre'}, around Sgr A*</span>
            </span>
          </Line>
        ) : (
          <Line k="turns" ink="cool">
            <span className="gx-m">
              <b>{fix(most, 2)}</b> <span className="gx-dim">times round the hole, the most any path went</span>
            </span>
          </Line>
        )}
        <Line k={<Tex>{'r_-'}</Tex>} ink="mid">
          <span className="gx-m">
            {R.horizon_inner > 1e-6 ? (
              <>
                <b>{fix(R.horizon_inner, 3)} M</b> <span className="gx-dim">the inner horizon, where every path that fell in stops</span>
              </>
            ) : (
              <>
                <b>0</b> <span className="gx-dim">without spin, every path that fell in ends at the centre</span>
              </>
            )}
          </span>
        </Line>
        <Line k="H" ink="none">
          <span className="gx-m">
            <b>{sci(R.max_constraint_error, 1)}</b> <span className="gx-dim">largest drift from {R.body === 'light' ? 'the null condition' : 'unit mass'} along any path</span>
          </span>
        </Line>
      </>
    )
  } else if (scene === 'disk' && D) {
    readout = (
      <>
        <Line k={<Tex>{'r_{\\rm in}'}</Tex>} ink="mid">
          <span className="gx-m">
            <b>{fix(D.r_in, 3)} M</b> <span className="gx-dim">the innermost stable orbit, where the disk ends</span>
          </span>
          <Evidence kind={D.kind} />
        </Line>
        <Line k={<Tex>{'\\eta'}</Tex>} ink="warm">
          <span className="gx-m">
            <b>{fix(D.efficiency * 100, 1)}%</b> <span className="gx-dim">of the mass that falls in leaves as light</span>
          </span>
        </Line>
        <Line k={<Tex>{'T_{\\max}'}</Tex>} ink="hot">
          <span className="gx-m">
            <b>{sci(D.t_peak_k, 2)} K</b> <span className="gx-dim">at {fix(D.r_peak, 2)} M, photons near</span> <b>{fix(D.peak_photon_kev, 2)} keV</b>{' '}
            <span className="gx-dim">for Sgr A*</span>
          </span>
        </Line>
      </>
    )
  } else if (scene === 'fall' && F) {
    readout = (
      <>
        <Line k="r" ink="mid">
          <span className="gx-m">
            <b ref={(e) => void (lines.current[0] = e)}>{fix(FROM, 2)} M</b> <span className="gx-dim">from the centre, horizon at {fix(F.horizon_outer, 3)} M</span>
          </span>
          <Evidence kind={F.kind} />
        </Line>
        <Line k={<Tex>{'\\tau'}</Tex>} ink="warm">
          <span className="gx-m">
            <b ref={(e) => void (lines.current[1] = e)}>{duration(0)}</b> <span className="gx-dim">on your clock, {duration(F.tau_to_horizon * F.time_unit_s)} to the horizon</span>
          </span>
        </Line>
        <Line k="t" ink="hot">
          <span className="gx-m">
            <b ref={(e) => void (lines.current[2] = e)}>{duration(0)}</b> <span className="gx-dim">far away, and it never reaches the horizon</span>
          </span>
        </Line>
        <Line k={<Tex>{'d\\tau/dt'}</Tex>} ink="cool">
          <span className="gx-m">
            <b ref={(e) => void (lines.current[3] = e)}>—</b> <span className="gx-dim">your clock against theirs</span>
          </span>
        </Line>
      </>
    )
  } else if (scene === 'miller' && M) {
    readout = (
      <>
        <Line k="1 − a" ink="mid">
          <span className="gx-m">
            <b>{sci(M.one_minus_spin, 2)}</b> <span className="gx-dim">how close to the limit the hole must spin</span>
          </span>
          <Evidence kind={M.kind} />
        </Line>
        <Line k={<Tex>{'r_{\\rm isco}'}</Tex>} ink="cool">
          <span className="gx-m">
            <b>{fix(M.isco, 4)} M</b> <span className="gx-dim">the planet&rsquo;s orbit, the closest stable one</span>
          </span>
        </Line>
        <Line k={<Tex>{'d\\tau/dt'}</Tex>} ink="warm">
          <span className="gx-m">
            <b>{sci(M.rate, 3)}</b> <span className="gx-dim">one hour there is {fix(M.years_per_hour, 2)} years here</span>
          </span>
        </Line>
      </>
    )
  }

  const inset =
    scene === 'rays' && R && matches ? <ShiftPlot d={R} /> : scene === 'shadow' && S ? <ShadowPlot s={S} /> : scene === 'disk' && D ? <DiskPlot d={D} /> : scene === 'fall' && F ? <FallPlot f={F} live={live} /> : null

  if (scene === 'explore')
    return (
      <>
        <Modes label="What to look at" value={scene} options={SCENES} onChange={pick} />
        <Explore />
        <HoleGuide scene={scene} s={null} d={null} k={null} f={null} m={null} r={null} tool={tool} landed={false} />
      </>
    )

  return (
    <>
      <Modes label="What to look at" value={scene} options={SCENES} onChange={pick} />
      {tools}
      <Stage
        stageRef={stageRef}
        readout={
          <>
            {readout}
            <Problem error={error} />
          </>
        }
        inset={inset}
      >
        {scene === 'rays' ? (
          <RayTable
            tool={tool}
            marks={marks}
            volley={volley}
            preview={aim ? preview.data : null}
            onAim={setAim}
            onFire={(a) => setShot((s) => ({ aim: a, tool, nonce: s.nonce + 1 }))}
            shift={phone ? [0, guideOpen ? -size.h * 0.2 : -size.h * 0.06] : [0, 0]}
          />
        ) : (
        <HoleView
          pose={pose}
          lens={lens}
          profile={D?.temperature_rel ?? null}
          fall={scene === 'fall' ? F : null}
          falling={scene === 'fall' && falling}
          onLanded={() => {
            setFalling(false)
            setLanded(true)
          }}
          onFallFrame={onFallFrame}
          resetKey={scene}
        />
        )}
      </Stage>
      <HoleGuide scene={scene} s={S} d={D} k={K} f={F} m={M} r={matches ? R : null} tool={tool} landed={landed} />
    </>
  )
}

// ── the guide ──

function HoleGuide({
  scene,
  s,
  d,
  k,
  f,
  m,
  r,
  tool,
  landed,
}: {
  scene: Scene
  s: ResultOf<'kerr.shadow'> | null
  d: ResultOf<'kerr.disk'> | null
  k: ResultOf<'kerr.properties'> | null
  f: ResultOf<'kerr.infall'> | null
  m: ResultOf<'kerr.solve'> | null
  r: Rays | null
  tool: Tool
  landed: boolean
}) {
  if (scene === 'explore')
    return (
      <Guide title="Explore">
        <Now title="A spinning hole, ray-traced">
          Drag to fly round it, scroll to move closer, and press Fall in from here to drop straight in. While you fall, drag to look around.
        </Now>
        <p className="gx-lede">
          Every pixel is a ray of light traced backwards from your eye through the Kerr geometry, until it lands on the disk, escapes to the stars,
          or falls through the horizon.
        </p>
        <section>
          <h3>What you are seeing</h3>
          <p>
            The disk is drawn once, yet you see it above the hole, below it, and again as a thin ring hugging the shadow: the far side of the disk,
            bent over the top and under the bottom, then light that went once round the hole. Image order colours each pixel by how many times its
            ray crossed the disk&rsquo;s plane.
          </p>
          <p>
            One side is brighter and bluer because that gas is coming towards you at a good fraction of light speed. Turn Doppler off and the disk
            becomes symmetric: that is the choice the makers of Interstellar made, to keep the picture readable.
          </p>
        </section>
        <section>
          <h3>Where the numbers come from</h3>
          <p>
            The panel at the top left is the engine&rsquo;s, never the picture&rsquo;s. Hovering, it gives the clock rate of an observer who turns
            with the hole&rsquo;s dragging (a zero angular momentum observer), exact in the Kerr metric. The disk&rsquo;s temperature is the
            Novikov–Thorne solution.
          </p>
          <p>
            Falling, you drop from rest far away (E = 1, L = 0) in the equatorial plane, and the engine integrates your proper time, your speed past
            the local observers, and your clock against a distant one, out to the inner horizon. The pace on screen is sped up; the clock is not.
          </p>
        </section>
        <section>
          <h3>Try</h3>
          <p>
            Skim the photon ring with the spin near its limit and look at how the shadow flattens on one side. Fall in around Sgr A*, then around a 10 M☉ hole,
            and compare the clocks: the same fall, in units of M, scales with the mass.
          </p>
        </section>
      </Guide>
    )
  if (scene === 'rays') {
    const fell = r ? r.rays.filter((x) => x.fate === 'inner_horizon' || x.fate === 'singularity').length : 0
    return (
      <Guide title="Shoot light">
        <Now title={r ? `${fell} of ${r.rays.length} fell in` : 'Tracing the paths'} kind={r?.kind}>
          Press anywhere on the plane, drag to aim and let go. {tool === 'beam' ? 'A beam is thirteen parallel rays, one mass apart.' : tool === 'flash' ? 'A flash sends light every way at once.' : 'A rock is thrown at the speed the drag sets; a tap drops it from rest.'}{' '}
          Scroll or pinch to zoom in on the horizon.
        </Now>
        <p className="gx-lede">
          Light that comes inside the circling orbit is lost. On the side that turns with the hole it can pass closer and still get away, so a beam is
          eaten lopsided.
        </p>
        <section>
          <h3>How a ray falls in</h3>
          <p>
            Each path is a null geodesic in the plane of the spin, in ingoing Kerr coordinates, which stay smooth across the horizon. Energy E and angular
            momentum L are conserved, and the radial momentum obeys
          </p>
          <Tex block>{'\\Delta\\,p_r^{2} - 2\\big[(r^2+a^2)E - aL\\big]\\,p_r + (L - aE)^2 = 0'}</Tex>
          <p>
            with Δ = r² − 2Mr + a² (add r² on the left for a body with mass). The colour is the energy a local observer, circling with the hole&rsquo;s
            dragging, would measure: icy as the light gains it falling in, ember as it climbs out and loses it.
          </p>
        </section>
        <section>
          <h3>Inside</h3>
          <p>
            Between the two horizons Δ is negative, and r stops being a place: it becomes a time. Every path, light aimed straight out included, moves to
            smaller r, as surely as you move to tomorrow. The coral dashes are that part.
          </p>
        </section>
        <section>
          <h3>What nobody knows</h3>
          <p>
            The paths stop at the inner horizon{r && r.horizon_inner > 1e-6 ? `, r₋ = ${fix(r.horizon_inner, 3)} M` : ''}. The exact solution runs on past it,
            but that surface is unstable: light falling in behind you piles up there with unbounded blueshift, so a real hole&rsquo;s interior is not the
            textbook one. Without spin there is no inner horizon, and everything reaches r = 0, where the curvature diverges and general relativity stops
            predicting anything.
          </p>
          <p>Whether what fell in comes back out, encoded in the hole&rsquo;s slow Hawking glow, is the information problem. It is open.</p>
        </section>
        <section>
          <h3>Try</h3>
          <p>Spin the hole fast and fire a beam just past each side. Throw a rock slowly outwards: it comes back. Zoom into the horizon to see where r turns into time.</p>
        </section>
      </Guide>
    )
  }
  if (scene === 'shadow')
    return (
      <Guide title="The shadow">
        <Now title={s ? `${fix(s.area_diameter, 2)} M across, shifted ${fix(s.shift, 2)} M` : 'Tracing the edge'} kind={s?.kind}>
          The dark patch is every direction in which a ray, traced back from your eye, ends inside the horizon. Spin flattens
          the side moving towards you and pushes the whole shadow sideways.
        </Now>
        <p className="gx-lede">Nothing gets out of the dark. The thin bright ring hugging it is light that circled the hole before heading your way.</p>
        <section>
          <h3>How it works</h3>
          <p>A spinning hole has two horizons, where the radial part of the metric vanishes:</p>
          <Tex block>{'r_\\pm = M \\pm \\sqrt{M^2 - a^2}'}</Tex>
          <p>
            Light can circle on unstable orbits between {k ? `${fix(k.photon_prograde, 2)} M` : 'r'} and {k ? `${fix(k.photon_retrograde, 2)} M` : 'r'}. Rays that
            graze them mark the shadow&rsquo;s edge, the curve drawn in the corner, in the observer&rsquo;s sky coordinates α and β.
          </p>
          <p>Without spin the edge is a circle of radius √27 M.</p>
        </section>
        <section>
          <h3>Why the shadow is bigger than the hole</h3>
          <p>
            The horizon of a non-spinning hole has radius 2M, yet its shadow spans √27 M ≈ 5.2 M in radius. Gravity bends light passing near the hole
            towards you, so the dark region is magnified: you see the photon sphere&rsquo;s capture zone, not the horizon itself. The shadow&rsquo;s size
            depends almost only on mass and distance, which is why measuring it weighs a hole.
          </p>
        </section>
        <section>
          <h3>What the telescopes saw</h3>
          <p>
            The Event Horizon Telescope linked radio dishes across the Earth into one Earth-sized aperture and imaged the rings around M87* and Sgr A*.
            The bright ring is hot gas lensed around the shadow; inside it sit thinner rings, light that went round once, twice and more, each exponentially thinner than the last. Those subrings are not resolved yet.
          </p>
        </section>
        <section>
          <h3>Try</h3>
          <p>Push the spin towards 1 at an inclination near 90°: the left edge flattens into a straight line.</p>
        </section>
      </Guide>
    )
  if (scene === 'disk')
    return (
      <Guide title="The disk">
        <Now title={d ? `${fix(d.efficiency * 100, 1)}% of the mass becomes light` : 'Solving the disk'} kind={d?.kind}>
          Gas spirals in, rubbing itself hot, until the innermost stable orbit, then plunges. The faster the hole spins, the
          deeper that edge, and the more energy the gas gives up first.
        </Now>
        <p className="gx-lede">The near side is brighter and bluer because that gas is rushing towards you; the far side is seen again over the top, bent by the hole.</p>
        <section>
          <h3>How it works</h3>
          <p>The engine solves the Novikov–Thorne thin disk. The flux leaving each face is</p>
          <Tex block>{'F(r) = \\frac{3\\dot M}{8\\pi r^3}\\,\\frac{f(r,a)}{\\mathcal{B}\\sqrt{\\mathcal{C}}}'}</Tex>
          <p>
            zero at the inner edge {d ? `(${fix(d.r_in, 2)} M)` : ''} and peaking just outside it. The colour of the disk drawn here is (F/F
            <sub>max</sub>)<sup>¼</sup> from that profile; the plot shows F itself.
          </p>
          <p>The efficiency is the binding energy at the inner edge: 1 − E<sub>isco</sub>.</p>
        </section>
        <section>
          <h3>Colour</h3>
          <p>
            <b>Light</b> is what you would see. <b>Shift</b> colours each point by how much its light is blue- or redshifted. <b>Order</b> colours by how many
            times the light went round: the thin rings inside are the disk seen again and again.
          </p>
        </section>
        <section>
          <h3>Why spin matters so much</h3>
          <p>
            The innermost stable orbit moves from 6 M for a still hole to 1 M for a maximally spinning one, on the side that turns with it. Gas that can
            orbit closer falls further before it plunges, so it radiates more, several times more than around a still hole and far more than fusion could. The headline above is the engine&rsquo;s number for this spin.
            This is why quasars, fed by holes like these, outshine their whole galaxies.
          </p>
        </section>
        <section>
          <h3>Why it looks lopsided</h3>
          <p>
            The gas moves at a sizeable fraction of c. Light from the side coming towards you is boosted and beamed forward, so it is far brighter and
            bluer than light from the receding side. On top of that every photon climbs out of the hole&rsquo;s well and arrives redder than it left.
          </p>
        </section>
      </Guide>
    )
  if (scene === 'fall')
    return (
      <Guide title="Falling in">
        <Now title={landed ? 'At the horizon' : f ? `${duration(f.tau_to_horizon * f.time_unit_s)} to the horizon, on your clock` : 'Integrating the fall'} kind={f?.kind}>
          {landed
            ? 'You crossed in a finite time on your own clock. Someone far away, watching, would see you slow and redden forever and never see you cross.'
            : 'You fall from 30 M around a hole the mass of Sgr A*, having dropped from rest far away. Your clock and a distant one are compared at every step.'}
        </Now>
        <p className="gx-lede">Your own clock reaches the horizon. The distant clock in the readout keeps running: in its time, you never arrive.</p>
        <section>
          <h3>How it works</h3>
          <p>The engine integrates a timelike geodesic of the Kerr metric for a body falling from rest in the equator, with</p>
          <Tex block>{'\\frac{dt}{d\\tau} = \\frac{(r^2+a^2)^2 - a^2\\Delta}{r^2\\,\\Delta}\\,E,\\qquad \\Delta = r^2 - 2Mr + a^2'}</Tex>
          <p>As Δ → 0 at the horizon, dt/dτ grows without bound. The plot shows r against your time τ and against the far time t.</p>
        </section>
        <section>
          <h3>Dragged along</h3>
          <p>
            Close to a spinning hole you cannot fall straight down. Space near it is dragged round with the spin, and inside the ergosphere, which touches
            the horizon at the poles and reaches 2M at the equator, nothing can stay still relative to the distant stars, however hard it pushes. Your path
            spirals in the sense of the spin even though you started with no angular momentum at all.
          </p>
        </section>
        <section>
          <h3>Two stories, both true</h3>
          <p>
            Your clock reaches the horizon in finite time and keeps running past it. The far-away clock never shows the crossing, because the light from
            it never gets out. The Event horizon world follows the rest of the fall, inside, and shows the far-away view fading.
          </p>
        </section>
        <section>
          <h3>Try</h3>
          <p>Drag while falling to turn your head; the sky ahead crowds into a bright ring as you speed up.</p>
        </section>
      </Guide>
    )
  return (
    <Guide title="Miller’s planet">
      <Now title={m ? `1 − a = ${sci(m.one_minus_spin, 2)}` : 'Solving for the spin'} kind={m?.kind}>
        For one hour on the planet to be {m ? fix(m.years_per_hour, 1) : 'that many'} years far away, the hole has to spin this close to its limit, with the
        planet on the innermost stable orbit.
      </Now>
      <p className="gx-lede">Choose how slow the planet&rsquo;s clock is, and the engine solves for the spin that gives it.</p>
      <section>
        <h3>How it works</h3>
        <p>On a circular equatorial orbit the clock runs at</p>
        <Tex block>{'\\frac{d\\tau}{dt} = \\frac{\\sqrt{1 - 3M/r + 2a\\sqrt{M}/r^{3/2}}}{1 + a\\sqrt{M}/r^{3/2}}'}</Tex>
        <p>
          The engine carries ln(dτ/dt) and 1 − a directly, so a spin like 1 − 10<sup>−14</sup> keeps all its digits. The picture is drawn at a = {fix(DRAWN_MAX, 4)}:
          closer than that the disk&rsquo;s edge sits on the horizon and cannot be resolved.
        </p>
      </section>
      <section>
        <h3>Why it takes so much spin</h3>
        <p>
          Around a still hole, the slowest clock on a stable orbit runs at √(1 − 3M/r) with r = 6M, a modest slowdown. A huge slowdown needs
          an orbit right against the horizon, and only a hole spinning almost as fast as it can lets a stable orbit get there. The required closeness to the
          limit grows steeply with the slowdown asked for.
        </p>
      </section>
      <section>
        <h3>Could a planet live there?</h3>
        <p>
          The orbit itself is stable, and around a heavy enough hole the tides are mild. The trouble is the sky: the light of the whole universe falling onto
          the planet is blueshifted by the same factor its clock is slowed, so the starlight and microwave background would arrive as hard radiation.
          Real holes are also thought to stop short of the maximum spin, held back by the light their own disks send in.
        </p>
      </section>
    </Guide>
  )
}

// ── inset plots ──

const PW = 300
const PH = 170
const PAD = { l: 34, r: 10, t: 12, b: 24 }

function frame(c: HTMLCanvasElement | null) {
  if (!c) return null
  const g = fit(c, PW, PH)
  g.clearRect(0, 0, PW, PH)
  g.font = '10.5px "Literata Variable", Georgia, serif'
  g.textBaseline = 'middle'
  return g
}

function axisLabel(g: CanvasRenderingContext2D, text: string, x: number, y: number, align: CanvasTextAlign = 'left') {
  // Numbers upright, words in italic.
  g.font = /^[-−+\d.,\s×]+$/.test(text) ? '11px "Literata Variable", Georgia, serif' : 'italic 14px \"Literata Variable\", Georgia, serif'
  g.fillStyle = css(INKS.mid, 0.6)
  g.textAlign = align
  g.fillText(text, x, y)
}

function ShadowPlot({ s }: { s: ResultOf<'kerr.shadow'> }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useFrame(() => {
    const g = frame(ref.current)
    if (!g) return
    const R = s.schwarzschild_diameter / 2
    const span = R * 1.25
    const cx = PW / 2
    const cy = PH / 2
    const k = (PH / 2 - 10) / span
    g.strokeStyle = css(INKS.mid, 0.14)
    g.beginPath()
    g.moveTo(cx - span * k * 1.5, cy)
    g.lineTo(cx + span * k * 1.5, cy)
    g.moveTo(cx, 8)
    g.lineTo(cx, PH - 8)
    g.stroke()
    g.setLineDash([3, 4])
    g.strokeStyle = css(INKS.mid, 0.4)
    g.beginPath()
    g.arc(cx, cy, R * k, 0, Math.PI * 2)
    g.stroke()
    g.setLineDash([])
    g.strokeStyle = css(INKS.cool, 0.95)
    g.lineWidth = 1.6
    g.beginPath()
    s.alpha.forEach((a, i) => {
      const x = cx + a * k
      const y = cy - s.beta[i]! * k
      if (i) g.lineTo(x, y)
      else g.moveTo(x, y)
    })
    g.closePath()
    g.stroke()
    g.lineWidth = 1
    axisLabel(g, 'α', cx + span * k * 1.45, cy - 8, 'right')
    axisLabel(g, 'β', cx + 8, 14)
    axisLabel(g, `a = 0, ${fix(s.schwarzschild_diameter, 2)} M`, 6, PH - 10)
  })
  return <canvas ref={ref} style={{ height: PH }} role="img" aria-label="The shadow's outline against the circle a non-spinning hole would cast" />
}

function DiskPlot({ d }: { d: ResultOf<'kerr.disk'> }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useFrame(() => {
    const g = frame(ref.current)
    if (!g) return
    const x0 = Math.log(1)
    const x1 = Math.log(R_OUT)
    const X = (r: number) => PAD.l + ((Math.log(r) - x0) / (x1 - x0)) * (PW - PAD.l - PAD.r)
    const Y = (f: number) => PH - PAD.b - (f / d.flux_peak) * (PH - PAD.t - PAD.b) * 0.92
    g.strokeStyle = css(INKS.mid, 0.14)
    g.beginPath()
    g.moveTo(PAD.l, PH - PAD.b)
    g.lineTo(PW - PAD.r, PH - PAD.b)
    g.stroke()
    for (const r of [1, 2, 6, 20]) axisLabel(g, String(r), X(r), PH - PAD.b + 12, 'center')
    axisLabel(g, 'r / M', PW - PAD.r, PH - PAD.b - 8, 'right')
    axisLabel(g, 'F(r)', 4, PAD.t + 4)
    // The inner edge.
    g.setLineDash([3, 4])
    g.strokeStyle = css(INKS.mid, 0.5)
    g.beginPath()
    g.moveTo(X(d.r_in), PAD.t)
    g.lineTo(X(d.r_in), PH - PAD.b)
    g.stroke()
    g.setLineDash([])
    axisLabel(g, 'ISCO', X(d.r_in) + 4, PAD.t + 4)
    // The flux, filled.
    const grad = g.createLinearGradient(0, PAD.t, 0, PH - PAD.b)
    grad.addColorStop(0, css(INKS.warm, 0.3))
    grad.addColorStop(1, css(INKS.warm, 0))
    g.beginPath()
    g.moveTo(X(d.r[0]!), PH - PAD.b)
    d.r.forEach((r, i) => g.lineTo(X(r), Y(d.flux[i]!)))
    g.lineTo(X(d.r[d.r.length - 1]!), PH - PAD.b)
    g.fillStyle = grad
    g.fill()
    g.strokeStyle = css(INKS.warm, 0.95)
    g.lineWidth = 1.6
    g.beginPath()
    d.r.forEach((r, i) => (i ? g.lineTo(X(r), Y(d.flux[i]!)) : g.moveTo(X(r), Y(d.flux[i]!))))
    g.stroke()
    g.lineWidth = 1
  })
  return <canvas ref={ref} style={{ height: PH }} role="img" aria-label="The disk's flux against radius, with the innermost stable orbit marked" />
}

function FallPlot({ f, live }: { f: ResultOf<'kerr.infall'>; live: React.RefObject<FallFrame | null> }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useFrame(() => {
    const g = frame(ref.current)
    if (!g) return
    const tMax = f.tau_to_horizon * 1.6
    const X = (t: number) => PAD.l + (t / tMax) * (PW - PAD.l - PAD.r)
    const Y = (r: number) => PH - PAD.b - (r / f.r_start) * (PH - PAD.t - PAD.b)
    g.strokeStyle = css(INKS.mid, 0.14)
    g.beginPath()
    g.moveTo(PAD.l, PH - PAD.b)
    g.lineTo(PW - PAD.r, PH - PAD.b)
    g.moveTo(PAD.l, PAD.t)
    g.lineTo(PAD.l, PH - PAD.b)
    g.stroke()
    g.setLineDash([3, 4])
    g.strokeStyle = css(INKS.mid, 0.45)
    g.beginPath()
    g.moveTo(PAD.l, Y(f.horizon_outer))
    g.lineTo(PW - PAD.r, Y(f.horizon_outer))
    g.stroke()
    g.setLineDash([])
    axisLabel(g, 'horizon', PW - PAD.r, Y(f.horizon_outer) - 7, 'right')
    axisLabel(g, 'r', 14, PAD.t + 4)
    axisLabel(g, 'time', PW - PAD.r, PH - PAD.b + 12, 'right')
    const curve = (xs: number[], ink: readonly [number, number, number]) => {
      g.strokeStyle = css(ink, 0.95)
      g.lineWidth = 1.6
      g.beginPath()
      let started = false
      for (let i = 0; i < xs.length; i++) {
        if (xs[i]! > tMax) break
        const x = X(xs[i]!)
        const y = Y(f.r[i]!)
        if (started) g.lineTo(x, y)
        else g.moveTo(x, y)
        started = true
      }
      g.stroke()
      g.lineWidth = 1
    }
    curve(f.t, INKS.hot)
    curve(f.tau, INKS.warm)
    axisLabel(g, 'τ, yours', X(f.tau_to_horizon) + 6, Y(f.horizon_outer) + 10)
    const n = live.current
    if (n) {
      for (const [x, ink] of [
        [n.tau, INKS.warm],
        [n.t, INKS.hot],
      ] as const) {
        if (x > tMax) continue
        g.fillStyle = css(ink, 1)
        g.beginPath()
        g.arc(X(x), Y(n.r), 3.2, 0, Math.PI * 2)
        g.fill()
      }
    }
  })
  return <canvas ref={ref} style={{ height: PH }} role="img" aria-label="Distance from the centre against your own time and against far-away time" />
}

/** The energy a local observer measures along each path, against the launch, as the path closes in. */
function ShiftPlot({ d }: { d: Rays }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useFrame(() => {
    const g = frame(ref.current)
    if (!g) return
    const rMax = Math.max(12, ...d.rays.map((r) => r.r[0]!))
    const x0 = Math.log(d.horizon_outer)
    const x1 = Math.log(rMax)
    const X = (r: number) => PAD.l + ((Math.log(r) - x0) / (x1 - x0)) * (PW - PAD.l - PAD.r)
    const ly = Math.log(10)
    const Y = (e: number) => PH - PAD.b - ((Math.log(e) + ly * 0.35) / (ly * 1.35)) * (PH - PAD.t - PAD.b)
    g.strokeStyle = css(INKS.mid, 0.14)
    g.beginPath()
    g.moveTo(PAD.l, Y(1))
    g.lineTo(PW - PAD.r, Y(1))
    g.stroke()
    g.setLineDash([3, 4])
    g.strokeStyle = css(INKS.hot, 0.5)
    g.beginPath()
    g.moveTo(X(d.horizon_outer), PAD.t)
    g.lineTo(X(d.horizon_outer), PH - PAD.b)
    g.stroke()
    g.setLineDash([])
    axisLabel(g, 'horizon', X(d.horizon_outer) + 6, PH - PAD.b - 4)
    axisLabel(g, '1', PAD.l - 6, Y(1), 'right')
    axisLabel(g, '10', PAD.l - 6, Y(10), 'right')
    axisLabel(g, 'r / M', PW - PAD.r, PH - PAD.b + 12, 'right')
    axisLabel(g, 'E local / E launch', PAD.l + 4, PH - PAD.b + 12)
    g.save()
    g.beginPath()
    g.rect(PAD.l, PAD.t - 4, PW - PAD.l - PAD.r, PH - PAD.t - PAD.b + 4)
    g.clip()
    for (const ray of d.rays) {
      const e0 = ray.zamo_energy[0] ?? 1
      g.strokeStyle = ray.fate === 'escaped' ? css(INKS.warm, 0.8) : css(INKS.cool, 0.85)
      g.lineWidth = 1.2
      g.beginPath()
      let on = false
      ray.r.forEach((r, i) => {
        const e = ray.zamo_energy[i]
        if (e === null || e === undefined) {
          on = false
          return
        }
        const px = X(r)
        const py = Y(Math.max(1e-3, e / e0))
        if (on) g.lineTo(px, py)
        else g.moveTo(px, py)
        on = true
      })
      g.stroke()
    }
    g.restore()
    g.lineWidth = 1
  })
  return <canvas ref={ref} style={{ height: PH }} role="img" aria-label="The energy a local observer measures along each path against distance, rising without bound at the horizon" />
}

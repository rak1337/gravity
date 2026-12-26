// Frontiers. Five places where general relativity is pushed past anything we can build or have
// seen: a warp bubble, a wormhole time machine, a black hole that evaporates, two holes spiralling
// together, and the experiments that fence in every rival theory. Each scene keeps its own canvas
// from labs/frontiers and puts its controls, numbers and explanation in the shell.

import { useEffect, useState } from 'react'
import { ask } from '../lib/engine.ts'
import { duration, fix, length, sci, signed } from '../lib/format.ts'
import { useEngine, usePersist } from '../lib/hooks.ts'
import { NumberField, Tex } from '../lib/ui.tsx'
import { Chart } from '../shell/Chart.tsx'
import { INKS } from '../shell/inks.ts'
import { Chip, Evidence, Guide, Line, Modes, Now, Problem, Segmented, Slider, Stage, Tools } from '../shell/kit.tsx'
import { PRESETS, WarpSlice, WarpSurface, type Field } from '../labs/frontiers/Warp.tsx'
import { Embedding, Spacetime } from '../labs/frontiers/Wormhole.tsx'
import { Glow, MASSES } from '../labs/frontiers/Hawking.tsx'
import { EVENTS, Listen, Ring, type Pace } from '../labs/frontiers/Chirp.tsx'
import { OMEGAS, Plane, Pull, type Mode, type Zoom } from '../labs/frontiers/Ppn.tsx'

type Scene = 'warp' | 'wormhole' | 'hawking' | 'chirp' | 'ppn'
const SCENES = [
  ['warp', 'Warp bubble'],
  ['wormhole', 'Wormhole'],
  ['hawking', 'Evaporation'],
  ['chirp', 'Chirp'],
  ['ppn', 'Is Einstein right?'],
] as const

const SUP: Record<string, string> = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' }
/** A tick on a log axis: 10 to a power. */
const pow10 = (v: number) => `10${String(Math.round(v)).replace(/./g, (c) => SUP[c] ?? c)}`

export default function Frontiers() {
  const [scene, setScene] = usePersist<Scene>('fr.scene', 'warp')
  return (
    <>
      <Modes label="Which frontier" value={scene} options={SCENES} onChange={setScene} />
      {scene === 'warp' && <WarpScene />}
      {scene === 'wormhole' && <WormholeScene />}
      {scene === 'hawking' && <HawkingScene />}
      {scene === 'chirp' && <ChirpScene />}
      {scene === 'ppn' && <PpnScene />}
    </>
  )
}

function WarpScene() {
  const [v, setV] = usePersist('fr.warp.v', 2)
  const [sigma, setSigma] = usePersist('fr.warp.sigma', 8)
  const [radius, setRadius] = usePersist('fr.warp.r', 100)
  const [field, setField] = usePersist<Field>('fr.warp.field', 'york')
  const live = useEngine('warp.alcubierre', { v, sigma, n: 72, extent: 2.5, radius_m: radius })
  const W = live.data
  return (
    <>
      <Tools>
        <Segmented
          label="Field"
          value={field}
          onChange={setField}
          options={[
            ['york', 'Expansion of space'],
            ['energy', 'Energy density'],
          ]}
        />
        <Slider name="Bubble speed" wide log value={v} min={0.05} max={20} onChange={setV} format={(x) => `${fix(x, x < 1 ? 2 : 1)} c`} />
        <Slider name="Wall sharpness σR" wide log value={sigma} min={1} max={60} onChange={setSigma} format={(x) => fix(x, 1)} />
        <Slider name="Bubble radius" wide log value={radius} min={1} max={1e5} onChange={setRadius} format={(x) => length(x, 3)} />
        {PRESETS.map(([n, pv, ps]) => (
          <Chip key={n} on={Math.abs(v - pv) < 1e-9 && Math.abs(sigma - ps) < 1e-9} onClick={() => (setV(pv), setSigma(ps))}>
            {n}
          </Chip>
        ))}
      </Tools>
      <Stage
        readout={
          <>
            {W && (
              <>
                <Line k="dτ/dt" ink="warm">
                  <span className="gx-m">
                    <b>{fix(W.ship.rate, 6)}</b> <span className="gx-dim">the ship’s clock: no dilation at the centre, at any speed</span>
                  </span>
                  <Evidence kind={W.kind} title={W.model} />
                </Line>
                <Line k="E" ink="hot">
                  <span className="gx-m">
                    <b>{sci(W.total_energy_j, 3)} J</b> <span className="gx-dim">of negative energy, {sci(W.mass_equivalent_suns, 3)} Suns of mass</span>
                  </span>
                </Line>
                <Line k="c⁴R/G" ink="mid">
                  <span className="gx-m">
                    <b>{sci(W.total_energy, 4)}</b> <span className="gx-dim">the same, in the bubble’s units; quadrature check {sci(W.total_energy_error, 2)}</span>
                  </span>
                </Line>
                <Line k="horizon" ink={W.horizon ? 'hot' : 'cool'}>
                  <span className="gx-m">
                    <b>{W.horizon ? `±${fix(W.horizon[0], 3)} R` : 'none'}</b>{' '}
                    <span className="gx-dim">{W.horizon ? 'the front wall is cut off from the ship' : 'below light speed the bubble can be steered'}</span>
                  </span>
                </Line>
              </>
            )}
            <Problem error={live.error} />
          </>
        }
        inset={
          <div className="fr-inset">
            <WarpSlice W={W} field={field} />
          </div>
        }
      >
        <WarpSurface W={W} field={field} />
      </Stage>
      <Guide title="Riding a wave of space">
        <Now title={W ? (W.horizon ? 'Faster than light, and the ship has lost control of its own bubble' : 'The ship floats in a flat patch that space carries along') : 'Asking the engine'} kind={W?.kind}>
          {W?.model}
        </Now>
        <p>
          The ship never moves through space. Space contracts ahead of the bubble (blue) and expands behind it (red), so
          the flat patch in the middle is carried along. Inside, the ship floats on a geodesic and its clock keeps exactly
          the same rate as clocks far away: no time dilation and no felt acceleration, at any speed.
        </p>
        <p>
          The price is in the second field. The walls need an energy density that is negative for every observer: a torus
          of exotic matter round the ship. The total grows as v² and roughly in proportion to the wall sharpness σR.
          Quantum field theory allows negative energy only in thin, brief patches, which forces walls so sharp that the
          bill passes the mass of the visible universe (Pfenning and Ford, 1997).
        </p>
        <p>
          Above light speed a horizon forms inside the front wall. No signal from the ship can reach it, so the ship cannot
          create or steer the bubble it rides in (Hiscock, 1997; Natário, 2002). The small plot is a slice along the line
          of flight.
        </p>
        <Tex block>{String.raw`ds^2 = -dt^2 + \big(dx - v\,f(r_s)\,dt\big)^2 + dy^2 + dz^2,\quad f = \frac{\tanh\sigma(r+1) - \tanh\sigma(r-1)}{2\tanh\sigma}`}</Tex>
        <p>Observers at rest in the slicing measure the expansion of their volume (York time) and an energy density</p>
        <Tex block>{String.raw`\theta = v\,\frac{x}{r}\,\frac{df}{dr},\qquad \rho = -\frac{1}{8\pi}\,\frac{v^2}{4}\,\frac{y^2+z^2}{r^2}\Big(\frac{df}{dr}\Big)^2`}</Tex>
        <p>
          The engine integrates ρ with 16-point Gauss–Legendre panels at two resolutions to get the total. The lapse is 1
          everywhere, so the ship’s proper time equals coordinate time exactly.
        </p>
      </Guide>
    </>
  )
}

function WormholeScene() {
  const [beta, setBeta] = usePersist('fr.wh.beta', 0.8)
  const [trip, setTrip] = usePersist('fr.wh.trip', 10)
  const [sep, setSep] = usePersist('fr.wh.sep', 1)
  const live = useEngine('wormhole.timemachine', { beta, trip_yr: trip, separation_ly: sep, n: 400, embed_n: 90 })
  const M = live.data
  return (
    <>
      <Tools>
        <Slider name="Mouth B’s speed" wide value={beta} min={0.05} max={0.999} onChange={setBeta} format={(x) => `${fix(x, 3)} c`} />
        <Slider name="Trip, lab time" wide log value={trip} min={0.5} max={200} onChange={setTrip} format={(x) => `${fix(x, x < 10 ? 1 : 0)} years`} />
        <Slider name="Mouth separation" wide value={sep} min={0} max={40} onChange={setSep} format={(x) => `${fix(x, 1)} light-years`} />
      </Tools>
      <Stage
        readout={
          <>
            {M && (
              <>
                <Line k={M.time_machine ? 'back' : 'short'} ink={M.time_machine ? 'hot' : 'cool'}>
                  <span className="gx-m">
                    <b>{M.time_machine ? `${fix(M.reach_back_yr, 2)} years` : `${fix(-M.reach_back_yr, 2)} years`}</b>{' '}
                    <span className="gx-dim">
                      {M.time_machine ? 'into your own past: step into B, come out of A' : 'short of a time machine: through the throat you gain less than light does'}
                    </span>
                  </span>
                  <Evidence kind={M.kind} title={M.model} />
                </Line>
                <Line k="Δ" ink="warm">
                  <span className="gx-m">
                    <b>{fix(M.offset_yr, 3)} years</b> <span className="gx-dim">the mouths’ clocks differ by: the twin-paradox lag</span>
                  </span>
                </Line>
                <Line k="γ" ink="mid">
                  <span className="gx-m">
                    <b>{sci(M.gamma, 4)}</b> <span className="gx-dim">of the trip</span>
                  </span>
                </Line>
                <Line k="loops" ink={M.chronology_horizon_yr !== null ? 'hot' : 'none'}>
                  <span className="gx-m">
                    <b>{M.chronology_horizon_yr !== null ? `from year ${fix(M.chronology_horizon_yr, 1)}` : 'never'}</b>{' '}
                    <span className="gx-dim">{M.chronology_horizon_yr !== null ? 'closed timelike curves exist: the chronology horizon' : 'the lag never beats the light time'}</span>
                  </span>
                </Line>
              </>
            )}
            <Problem error={live.error} />
          </>
        }
        inset={
          <div className="fr-inset">
            <Embedding M={M} />
          </div>
        }
      >
        <Spacetime M={M} />
      </Stage>
      <Guide title="A wormhole is two clocks joined at the hip">
        <Now title={M ? (M.time_machine ? `A signal can return ${fix(M.reach_back_yr, 2)} years before it left` : 'No time machine yet: the lag is smaller than the light time') : 'Asking the engine'} kind={M?.kind}>
          {M?.model}
        </Now>
        <p>
          Two mouths of one short wormhole sit {fix(sep, 1)} light-years apart. Fly mouth B out and back. Through the
          throat, the two mouths always show the same time on their own clocks, but B, like the travelling twin, has aged
          less.
        </p>
        <p>
          Morris, Thorne and Yurtsever (1988) saw what follows. Once the lag exceeds the light time between the mouths, a
          signal can go out through ordinary space and come back through the throat before it left. In the diagram the
          throat links (thin lines) tilt as B travels; when one tips past the light cone (red), a closed timelike curve
          exists.
        </p>
        <p>
          Hawking’s chronology-protection conjecture says vacuum fluctuations circling the loop pile up at that horizon and
          destroy the throat first. Whether they do is still open. The small picture is the throat itself, embedded as a
          surface; drag it to turn.
        </p>
        <p>Mouth A stays at x = 0; B leaves from x = D at speed β and returns after a lab time T. Its own clock lags by</p>
        <Tex block>{String.raw`\Delta = T\,\big(1 - 1/\gamma\big),\qquad \text{time machine} \iff \Delta > D/c`}</Tex>
        <p>
          The engine computes Δ as −expm1(ln dτ/dt) so that slow trips keep their digits. The throat is assumed short and
          the space outside flat. The embedding is the Ellis throat, r(ℓ) = √(ℓ² + b²).
        </p>
      </Guide>
    </>
  )
}

function HawkingScene() {
  const [mass, setMass] = usePersist('fr.hk.m', 1e12)
  const [accel, setAccel] = usePersist('fr.hk.a', 9.80665)
  const live = useEngine('hawking.evaporate', { mass_kg: mass, n: 240 })
  const unruh = useEngine('unruh.temperature', { accel })
  const D = live.data
  const U = unruh.data
  const near = (a: number, b: number, tol = 1e-6) => Math.abs(a / b - 1) < tol
  return (
    <>
      <Tools>
        <Slider name="Mass" wide log value={mass} min={1e5} max={1e40} onChange={setMass} format={(m) => `${sci(m, 3)} kg`} />
        {MASSES.map(([n, m]) => (
          <Chip key={n} on={near(mass, m)} onClick={() => setMass(m)}>
            {n}
          </Chip>
        ))}
        {D && (
          <>
            <Chip on={near(mass, D.evaporating_now_kg)} onClick={() => setMass(D.evaporating_now_kg)}>
              Dying today
            </Chip>
            <Chip on={near(mass, D.cmb_balance_kg)} onClick={() => setMass(D.cmb_balance_kg)}>
              As warm as the sky
            </Chip>
          </>
        )}
        <Slider name="Accelerate a thermometer" wide log value={accel} min={1e-2} max={1e33} onChange={setAccel} format={(a) => `${sci(a, 3)} m/s²`} />
        <Chip on={accel === 9.80665} onClick={() => setAccel(9.80665)}>
          1 g
        </Chip>
        {D && (
          <Chip on={near(accel, D.surface_gravity, 1e-9)} onClick={() => setAccel(D.surface_gravity)}>
            This hole’s surface gravity
          </Chip>
        )}
      </Tools>
      <Stage
        readout={
          <>
            {D && (
              <>
                <Line k="T" ink="warm">
                  <span className="gx-m">
                    <b>{sci(D.temperature_k, 4)} K</b>{' '}
                    <span className="gx-dim">{D.temperature_k > D.cmb_k ? 'hotter than the sky, so it shrinks' : 'colder than the sky, so today it grows'}</span>
                  </span>
                  <Evidence kind={D.kind} title={D.model} />
                </Line>
                <Line k="life" ink="hot">
                  <span className="gx-m">
                    <b>{duration(D.lifetime_s, 3)}</b>{' '}
                    <span className="gx-dim">{D.lifetime_s > D.age_universe_s ? 'longer than the universe has existed' : 'shorter than the age of the universe'}</span>
                  </span>
                </Line>
                <Line k="P" ink="mid">
                  <span className="gx-m">
                    <b>{sci(D.luminosity_w, 3)} W</b> <span className="gx-dim">radiated</span>
                  </span>
                </Line>
                <Line k="r" ink="none">
                  <span className="gx-m">
                    <b>{length(D.horizon_m, 3)}</b> <span className="gx-dim">horizon radius</span>
                  </span>
                </Line>
                <Line k="κ" ink="cool">
                  <span className="gx-m">
                    <b>{sci(D.surface_gravity, 3)} m/s²</b> <span className="gx-dim">surface gravity</span>
                  </span>
                </Line>
              </>
            )}
            {U && (
              <Line k="Unruh" ink="cool">
                <span className="gx-m">
                  <b>{sci(U.temperature_k, 4)} K</b>{' '}
                  <span className="gx-dim">
                    {D && near(accel, D.surface_gravity, 1e-9) ? 'at the hole’s surface gravity: the same as its Hawking temperature' : 'what the accelerating thermometer reads in empty space'}
                  </span>
                </span>
                <Evidence kind={U.kind} title={U.model} />
              </Line>
            )}
            <Problem error={live.error ?? unruh.error} />
          </>
        }
        inset={
          D && (
            <Chart
              label="Smaller is hotter"
              height={180}
              xLog
              xLabel="mass, kg"
              yLabel="temperature, K"
              format={{ y: pow10 }}
              series={[{ x: D.curve_mass, y: D.curve_temperature.map(Math.log10), ink: INKS.warm, width: 2 }]}
              rules={[
                { x: D.cmb_balance_kg, label: 'as warm as the sky' },
                { x: D.evaporating_now_kg, label: 'dying today' },
              ]}
              points={[{ x: D.mass_kg, y: Math.log10(D.temperature_k), ink: INKS.hot }]}
            />
          )
        }
      >
        <Glow D={D} />
      </Stage>
      <Guide title="A black hole that shines">
        <Now title={D ? `This hole glows at ${sci(D.temperature_k, 3)} K and lasts ${duration(D.lifetime_s, 2)}` : 'Asking the engine'} kind={D?.kind}>
          {D?.model}
        </Now>
        <p>
          Hawking (1974) found that a horizon turns vacuum fluctuations into thermal radiation, at a temperature inversely
          proportional to the mass. Smaller is hotter, and hotter loses mass faster, so evaporation runs away: press
          Evaporate it and the last instants are a flash.
        </p>
        <p>
          Stellar holes are far colder than the cosmic background and only grow. A hole made in the early universe with the
          mass of a mountain range would be finishing now in a burst of gamma rays, which telescopes are still looking for.
        </p>
        <p>
          The second slider is the Unruh effect. An accelerating thermometer in empty space reads a temperature. Hawking
          radiation is the same effect seen by someone hovering just above a horizon: set the acceleration to the hole’s
          surface gravity and the two temperatures agree.
        </p>
        <Tex block>{String.raw`T_H = \frac{\hbar c^3}{8\pi G M k_B},\qquad t_{\rm ev} = \frac{5120\,\pi G^2 M^3}{\hbar c^4},\qquad T_U = \frac{\hbar a}{2\pi c\,k_B}`}</Tex>
        <p>
          Photons only, with no grey-body factors. Real holes radiate every particle lighter than k_BT, which shortens the
          lifetime of the hottest holes by an order of magnitude (Page, 1976). The mass history is M(t) = M₀(1 − t/t_ev)^⅓.
        </p>
      </Guide>
    </>
  )
}

function ChirpScene() {
  const [m1, setM1] = usePersist('fr.gw.m1', 36)
  const [m2, setM2] = usePersist('fr.gw.m2', 29)
  const [dist, setDist] = usePersist('fr.gw.d', 410)
  const [fLow, setFLow] = usePersist('fr.gw.f', 20)
  const [cycles, setCycles] = usePersist('fr.gw.n', 40)
  const [pace, setPace] = usePersist<Pace>('fr.gw.pace', '0.1')
  const live = useEngine('gw.chirp', { m1, m2, distance_mpc: dist, f_low: fLow, cycles })
  const D = live.data
  return (
    <>
      <Tools>
        {EVENTS.map(([n, a, b, d]) => (
          <Chip key={n} on={m1 === a && m2 === b && dist === d} onClick={() => (setM1(a), setM2(b), setDist(d), setFLow(a > 1e3 ? 1e-4 : 20))}>
            {n}
          </Chip>
        ))}
        <Slider name="Mass 1" wide log value={m1} min={0.5} max={1e8} onChange={setM1} format={(m) => `${sci(m, 3)} M☉`} />
        <Slider name="Mass 2" wide log value={m2} min={0.5} max={1e8} onChange={setM2} format={(m) => `${sci(m, 3)} M☉`} />
        <Slider name="Distance" wide log value={dist} min={1} max={2e4} onChange={setDist} format={(d) => `${sci(d, 3)} Mpc`} />
        <Slider name="Detector band starts at" wide log value={fLow} min={1e-5} max={100} onChange={setFLow} format={(f) => `${sci(f, 3)} Hz`} />
        <Segmented
          label="Cycles shown"
          value={String(cycles) as '20' | '40' | '120' | '256'}
          options={[
            ['20', '20 cycles'],
            ['40', '40'],
            ['120', '120'],
            ['256', '256'],
          ]}
          onChange={(v) => setCycles(Number(v))}
        />
        <Segmented
          label="Playback"
          value={pace}
          options={[
            ['1', 'Real time'],
            ['0.1', 'Tenth speed'],
            ['0.02', 'Fiftieth'],
          ]}
          onChange={setPace}
        />
        {D && <Listen D={D} />}
      </Tools>
      <Stage
        readout={
          <>
            {D && (
              <>
                <Line k="ℳ" ink="warm">
                  <span className="gx-m">
                    <b>{fix(D.chirp_mass_solar, 3)} M☉</b> <span className="gx-dim">chirp mass: the one mass the waveform pins down</span>
                  </span>
                  <Evidence kind={D.kind} title={D.model} />
                </Line>
                <Line k="h" ink="hot">
                  <span className="gx-m">
                    <b>{sci(D.peak_strain, 3)}</b> <span className="gx-dim">peak strain: a 4 km arm moves {length(D.arm_change_m, 3)}</span>
                  </span>
                </Line>
                <Line k="in band" ink="mid">
                  <span className="gx-m">
                    <b>{duration(D.time_in_band_s, 3)}</b> <span className="gx-dim">{sci(D.cycles_in_band, 3)} cycles before the merger</span>
                  </span>
                </Line>
                <Line k="f" ink="cool">
                  <span className="gx-m">
                    <b>{sci(D.f_isco, 3)} Hz</b> <span className="gx-dim">at the innermost stable orbit, where the inspiral ends</span>
                  </span>
                </Line>
              </>
            )}
            <Problem error={live.error} />
          </>
        }
        inset={
          D && (
            <Chart
              label="The waveform"
              height={170}
              xLabel="seconds before merger"
              yLabel="strain"
              format={{ y: (v) => sci(v, 1) }}
              series={[{ x: D.t, y: D.h_plus, ink: INKS.cool, width: 1.25 }]}
            />
          )
        }
      >
        <Ring D={D} pace={Number(pace)} />
      </Stage>
      <Guide title="Ripples that stretch clocks and rulers">
        <Now title={D ? `A ${fix(D.chirp_mass_solar, 1)} M☉ chirp, ${duration(D.time_in_band_s, 2)} in the detector’s band` : 'Asking the engine'} kind={D?.kind}>
          {D?.model}
        </Now>
        <p>
          A passing gravitational wave stretches space one way and squeezes it the other, then swaps, twice per orbit. The
          ring is a circle of free-falling test masses, with the strain exaggerated by many orders of magnitude so you can
          see it. The real distortion of a LIGO arm is a thousandth of a proton.
        </p>
        <p>
          Pitch and loudness rise together as the orbit tightens: the chirp. Listen plays the engine’s waveform at its true
          frequency when it is audible. How fast it sweeps fixes the chirp mass alone, which is why that combination is the
          best-measured number in every detection.
        </p>
        <Tex block>{String.raw`\mathcal M = \frac{(m_1m_2)^{3/5}}{(m_1+m_2)^{1/5}},\quad \tau(f) = \frac{5}{256}\Big(\frac{G\mathcal M}{c^3}\Big)^{-5/3}(\pi f)^{-8/3},\quad h = \frac{4}{d}\Big(\frac{G\mathcal M}{c^2}\Big)^{5/3}\Big(\frac{\pi f}{c}\Big)^{2/3}`}</Tex>
        <p>
          Quadrupole order, face-on, circular orbits, no cosmological redshift, cut at the Schwarzschild innermost stable
          orbit. Real templates add post-Newtonian phase terms, spins, and the merger and ringdown from numerical
          relativity.
        </p>
      </Guide>
    </>
  )
}

function PpnScene() {
  const [mode, setMode] = usePersist<Mode>('fr.ppn.mode', 'free')
  const [g1, setG1] = usePersist('fr.ppn.g', 0)
  const [b1, setB1] = usePersist('fr.ppn.b', 0)
  const [omega, setOmega] = usePersist('fr.ppn.w', 500)
  const [zoom, setZoom] = usePersist<Zoom>('fr.ppn.z', '1e-4')
  const live = useEngine('ppn.tests', mode === 'bd' ? { omega_bd: omega } : { gamma: 1 + g1, beta: 1 + b1 })
  const bounds = useEngine('ppn.tests', { gamma: 1, beta: 1 })
  // Brans–Dicke reference points along β = 1.
  const [bd, setBd] = useState<{ omega: number; g: number }[]>([])
  useEffect(() => {
    let on = true
    void Promise.all(OMEGAS.map((w) => ask('ppn.tests', { omega_bd: w }))).then((rs) => {
      if (on) setBd(rs.flatMap((r, i) => (r.ok ? [{ omega: OMEGAS[i]!, g: r.result.gamma - 1 }] : [])))
    })
    return () => {
      on = false
    }
  }, [])
  const D = live.data
  const B = bounds.data?.bounds ?? []
  const pick = (g: number, b: number) => {
    setMode('free')
    setG1(g)
    setB1(b)
  }
  const isGr = mode === 'free' && g1 === 0 && b1 === 0
  return (
    <>
      <Tools>
        <Segmented
          label="Theory"
          value={mode}
          options={[
            ['free', 'Any γ and β'],
            ['bd', 'Brans–Dicke'],
          ]}
          onChange={setMode}
        />
        {mode === 'free' ? (
          <div className="fr-pair">
            <NumberField label="γ − 1" value={g1} step={1e-5} onChange={setG1} />
            <NumberField label="β − 1" value={b1} step={1e-5} onChange={setB1} />
          </div>
        ) : (
          <Slider name="Scalar coupling ω" wide log value={omega} min={0.5} max={1e6} onChange={setOmega} format={(w) => sci(w, 3)} />
        )}
        <Segmented
          label="Zoom"
          value={zoom}
          options={[
            ['1e-4', '±10⁻⁴'],
            ['1e-3', '±10⁻³'],
            ['1e-1', '±0.1'],
          ]}
          onChange={setZoom}
        />
        <Chip on={isGr} onClick={() => pick(0, 0)}>
          General relativity
        </Chip>
        <Chip on={mode === 'free' && g1 === -1 && b1 === -1} onClick={() => pick(-1, -1)}>
          Newton
        </Chip>
      </Tools>
      <Stage
        readout={
          <>
            {D && (
              <>
                <div className="pulls" role="list" aria-label="Tension with each measurement">
                  {D.bounds.map((b) => (
                    <Pull key={b.name} b={b} />
                  ))}
                </div>
                <Line k="δθ" ink="warm">
                  <span className="gx-m">
                    <b>{fix(D.deflection_arcsec, 5)}″</b> <span className="gx-dim">of starlight at the Sun’s limb; GR says {fix(D.gr.deflection_arcsec, 5)}″</span>
                  </span>
                  <Evidence kind={D.kind} title={D.model} />
                </Line>
                <Line k="Δt" ink="cool">
                  <span className="gx-m">
                    <b>{fix(D.shapiro_us, 3)} µs</b> <span className="gx-dim">Shapiro delay, Earth to Cassini past the Sun; GR {fix(D.gr.shapiro_us, 3)} µs</span>
                  </span>
                </Line>
                <Line k="Δϖ" ink="hot">
                  <span className="gx-m">
                    <b>{fix(D.perihelion_arcsec_cy, 4)}″</b> <span className="gx-dim">Mercury’s perihelion shift per century; GR {fix(D.gr.perihelion_arcsec_cy, 4)}″</span>
                  </span>
                </Line>
                <Line k="η" ink="mid">
                  <span className="gx-m">
                    <b>{signed(D.nordtvedt_eta, 3)}</b> <span className="gx-dim">Nordtvedt: the Moon’s orbit pulled {sci(D.llr_range_m, 3)} m towards the Sun</span>
                  </span>
                </Line>
              </>
            )}
            <Problem error={live.error} />
          </>
        }
      >
        <Plane bounds={B} zoom={Number(zoom)} g={D ? D.gamma - 1 : g1} b={D ? D.beta - 1 : b1} bd={bd} onPick={pick} />
      </Stage>
      <Guide title="Two numbers that fence in gravity">
        <Now title={D ? (isGr ? 'General relativity, sitting where the bands cross' : 'A rival theory, measured against the Solar System') : 'Asking the engine'} kind={D?.kind}>
          {D?.model}
        </Now>
        <p>
          Every metric theory of gravity, to first order round the Sun, is fixed by two numbers: γ, how much space curves per
          unit mass, and β, how nonlinear gravity is. General relativity says both are exactly 1. Drag the point on the
          plane to try another theory; the bars in the rail show how many standard deviations each experiment would
          disagree.
        </p>
        <p>
          Each band is one experiment. The Cassini radio link (2003) measures γ alone through the Shapiro delay. MESSENGER’s
          tracking of Mercury constrains β. Lunar laser ranging tests whether the Earth and Moon fall alike towards the Sun,
          the strong equivalence principle, which pins a different mix of the two. Where the bands cross is where any
          viable theory must live.
        </p>
        <p>
          Brans–Dicke theory adds a scalar field with coupling ω. Small ω is ruled out at once; Cassini forces ω above about
          40 000, so close to GR that the scalar is all but switched off.
        </p>
        <Tex block>{String.raw`\delta\theta = \frac{1+\gamma}{2}\,\frac{4GM}{c^2b},\quad \Delta\varpi = \frac{2+2\gamma-\beta}{3}\,\frac{6\pi GM}{c^2a(1-e^2)},\quad \eta = 4\beta-\gamma-3,\quad \gamma_{\rm BD} = \frac{1+\omega}{2+\omega}`}</Tex>
        <p>
          Bounds are 1σ values from Bertotti, Iess and Tortora 2003 (Cassini), Genova et al. 2018 (MESSENGER) and Hofmann and
          Müller 2018 (lunar ranging). The glow is the combined χ² of the three, assuming independent Gaussian errors.
        </p>
      </Guide>
    </>
  )
}

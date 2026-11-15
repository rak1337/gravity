// Cosmos. Light from a galaxy at redshift z has been stretched by 1 + z on its way here, and so has
// everything that happened there: a distant supernova brightens and fades 1 + z times more slowly.
// Two scenes: the supernovae side by side, and the shape of the past light cone.

import { useMemo, useRef } from 'react'
import { css, type Rgb } from '../glyphs.ts'
import { blackbody, rgb } from '../lib/color.ts'
import { fix, sci } from '../lib/format.ts'
import { fit, reducedMotion, useEngine, useFrame, useLatest, usePersist, useSize } from '../lib/hooks.ts'
import { rng } from '../lib/sky.ts'
import { Tex } from '../lib/ui.tsx'
import { LightCone, type Frame } from '../labs/cosmos/LightCone.tsx'
import { Chart } from '../shell/Chart.tsx'
import { INKS } from '../shell/inks.ts'
import { Chip, Evidence, Guide, Line, Modes, Now, Problem, Segmented, Slider, Stage, Tools } from '../shell/kit.tsx'

type Scene = 'slow' | 'cone'
const SCENES = [
  ['slow', 'Slow-motion supernovae'],
  ['cone', 'The shape of the past'],
] as const
const FRAMES = [
  ['proper', 'Proper distance'],
  ['comoving', 'Comoving'],
  ['conformal', 'Conformal time'],
] as const

const MARKS = [
  ['Virgo cluster', 0.0036],
  ['Coma cluster', 0.023],
  ['SN 1997ff', 1.755],
  ['Quasars, 2023', 6],
  ['GN-z11', 10.6],
  ['JADES-GS-z14-0', 14.32],
  ['The CMB', 1089.9],
] as const

const MODELS = [
  ['Planck 2018', 67.66, 0.3097],
  ['SH0ES H₀', 73.04, 0.3],
  ['Matter only', 70, 1],
] as const

const FONT = '"Literata Variable", Georgia, serif'
const zText = (v: number) => (v < 10 ? fix(v, 3) : fix(v, 1))
const gyr = (v: number) => (v < 0.01 ? `${fix(v * 1e6, 0)} thousand years` : `${fix(v, 3)} billion years`)

/** An illustrative type Ia light curve: brightness against rest-frame days since the explosion. */
function lightCurve(t: number) {
  if (t <= 0) return 0
  if (t < 18) return (t / 18) ** 2
  const m = 2.8 * (1 - Math.exp(-(t - 18) / 14)) + 0.016 * (t - 18)
  return 10 ** (-0.4 * m)
}

export default function Cosmos() {
  const [scene, setScene] = usePersist<Scene>('cos.scene', 'slow')
  const [z, setZ] = usePersist('cos.z', 1)
  const [h0, setH0] = usePersist('cos.h0', 67.66)
  const [om, setOm] = usePersist('cos.om', 0.3097)
  const [ol, setOl] = usePersist('cos.ol', 0.6888)
  const [flat, setFlat] = usePersist('cos.flat', true)
  const [frame, setFrame] = usePersist<Frame>('cos.frame', 'proper')
  const args = { h0, omega_m: om, omega_l: flat ? undefined : ol, flat }
  const at = useEngine('cosmo.at', { ...args, z })
  const curve = useEngine('cosmo.curve', { ...args, z_max: 1100, n: 300 })
  const marks = useMemo(() => [...new Set([0.5, 1, 3, 10, 1089.9, z])].sort((a, b) => a - b), [z])
  const lc = useEngine('cosmo.lightcone', scene === 'cone' ? { ...args, a_max: 4, n: 360, z_marks: marks } : null)
  const A = at.data
  const Cv = curve.data
  const L = lc.data
  const error = [at, curve, lc].map((q) => q.error).find(Boolean)

  const tools = (
    <Tools>
      <Slider name="Redshift" wide log value={z} min={0.001} max={1100} onChange={setZ} format={zText} />
      {MARKS.map(([n, v]) => (
        <Chip key={n} on={Math.abs(z / v - 1) < 1e-3} onClick={() => setZ(v)}>
          {n}
        </Chip>
      ))}
      {scene === 'cone' && <Segmented label="Draw it in" value={frame} options={FRAMES} onChange={setFrame} />}
      <Slider name="Hubble constant" wide value={h0} min={60} max={80} onChange={setH0} format={(v) => `${fix(v, 2)} km/s/Mpc`} />
      <Slider name="Matter" wide value={om} min={0.05} max={1} onChange={setOm} format={(v) => fix(v, 4)} />
      <Chip on={flat} onClick={() => setFlat(!flat)}>
        Flat space
      </Chip>
      {!flat && <Slider name="Dark energy" wide value={ol} min={0} max={1.2} onChange={setOl} format={(v) => fix(v, 4)} />}
      {MODELS.map(([n, h, m]) => (
        <Chip key={n} on={flat && h0 === h && om === m} onClick={() => (setH0(h), setOm(m), setFlat(true))}>
          {n}
        </Chip>
      ))}
    </Tools>
  )

  const readout = (
    <>
      {A && (
        <>
          <Line k="1 + z" ink="hot">
            <span className="gx-m">
              <b>×{A.dilation < 100 ? fix(A.dilation, 4) : fix(A.dilation, 1)}</b>{' '}
              <span className="gx-dim">slower there, as seen from here: one of its seconds takes {fix(A.dilation, 3)} of ours</span>
            </span>
            <Evidence kind={A.kind} title={A.model} />
          </Line>
          <Line k="t" ink="warm">
            <span className="gx-m">
              <b>{gyr(A.age_gyr)}</b> <span className="gx-dim">the age of the universe when the light left; {fix(A.age_now_gyr, 3)} now</span>
            </span>
          </Line>
          <Line k="Δt" ink="mid">
            <span className="gx-m">
              <b>{gyr(A.lookback_gyr)}</b> <span className="gx-dim">the light has been travelling</span>
            </span>
          </Line>
          <Line k="D" ink="cool">
            <span className="gx-m">
              <b>{sci(A.comoving_mpc, 3)} Mpc</b> <span className="gx-dim">away now, comoving; {sci(A.luminosity_mpc, 3)} Mpc by its brightness</span>
            </span>
          </Line>
          <Line k="H" ink="none">
            <span className="gx-m">
              <b>{sci(A.hubble, 4)}</b> <span className="gx-dim">km/s/Mpc, the expansion rate then</span>
            </span>
          </Line>
        </>
      )}
      {scene === 'cone' && L && (
        <>
          <Line k="horizon" ink="warm">
            <span className="gx-m">
              <b>{fix(L.particle_proper_gly[L.cone_n - 1]!, 2)} Gly</b> <span className="gx-dim">the farthest anything could ever have signalled us</span>
            </span>
            <Evidence kind={L.kind} title={L.model} />
          </Line>
          <Line k="c" ink="cool">
            <span className="gx-m">
              <b>{fix(L.hubble_proper_gly[L.cone_n - 1]!, 2)} Gly</b> <span className="gx-dim">where galaxies recede at the speed of light</span>
            </span>
          </Line>
          <Line k="never" ink="hot">
            <span className="gx-m">
              <b>{L.event_proper_gly.length ? `${fix(L.event_proper_gly[L.cone_n - 1]!, 2)} Gly` : 'none'}</b>{' '}
              <span className="gx-dim">light sent today from beyond this never arrives</span>
            </span>
          </Line>
        </>
      )}
      <Problem error={error} />
    </>
  )

  const inset = Cv && (
    <Chart
      label="When the light left"
      height={180}
      xLog
      xLabel="redshift"
      yLabel="billion years"
      series={[
        { x: Cv.z, y: Cv.age_gyr, ink: INKS.warm, width: 2 },
        { x: Cv.z, y: Cv.lookback_gyr, ink: INKS.cool, width: 2, dash: [5, 4] },
      ]}
      points={A ? [{ x: z, y: A.age_gyr, ink: INKS.warm }] : []}
    />
  )

  return (
    <>
      <Modes label="What to look at" value={scene} options={SCENES} onChange={setScene} />
      {tools}
      <Stage readout={readout} inset={inset}>
        {scene === 'slow' ? <Supernovae z={z} /> : L ? <LightCone D={L} frame={frame} z={z} bare /> : <div className="gx-fill" />}
      </Stage>
      <Guide title="The distant universe runs in slow motion">
        <Now title={A ? `At redshift ${zText(z)}, everything happens ${fix(A.dilation, 3)} times more slowly` : 'Asking the engine'} kind={A?.kind}>
          {A?.model}
        </Now>
        {scene === 'slow' ? (
          <>
            <p>
              Space has stretched while the light was on its way, and the stretch applies to everything the light
              carries: its waves, and the rhythm of whatever sent it. A supernova at redshift 1 takes twice as long to
              brighten and fade as one next door. Astronomers see exactly this in hundreds of supernovae, and since 2023
              in quasars from when the universe was a billion years old.
            </p>
            <p>
              The light curve drawn here is an illustrative shape, not a fit to one supernova. Its colour is a 10 000 K
              glow shifted by the same factor, which is why the most distant ones are hunted in the infrared.
            </p>
          </>
        ) : (
          <>
            <p>
              Everything we see lies on our past light cone. Drawn in proper distance it is a teardrop: light from a
              distant galaxy first moved away from us, carried off by expansion faster than it could travel, until the
              region where galaxies recede at the speed of light grew past it and it could turn for home.
            </p>
            <p>
              Redraw it in comoving distance or conformal time and the same cone becomes straight lines at 45 degrees.
              The white trace is the light now reaching us from the redshift you picked.
            </p>
          </>
        )}
        <p>The slow motion depends only on the redshift. The ages and distances depend on the model you choose.</p>
        <Tex block>{String.raw`\Delta t_{\text{seen}}=(1+z)\,\Delta t_{\text{there}},\qquad H(z)=H_0\sqrt{\Omega_r(1+z)^4+\Omega_m(1+z)^3+\Omega_k(1+z)^2+\Omega_\Lambda}`}</Tex>
      </Guide>
    </>
  )
}

/** Two spiral galaxies, one nearby and one at z, each with a supernova going off; below, both light
 * curves in our time. The distant one rises and fades 1 + z times more slowly, and reddens. */
function Supernovae({ z }: { z: number }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const live = useLatest({ z, size })
  const still = reducedMotion()
  const gal = useMemo(() => {
    const r = rng(11)
    return Array.from({ length: 900 }, () => {
      const arm = Math.floor(r() * 2)
      const d = r() ** 0.7
      const a = arm * Math.PI + d * 5 + (r() - 0.5) * 0.7
      return { x: Math.cos(a) * d, y: Math.sin(a) * d * 0.42, b: r() }
    })
  }, [])
  const clock = useRef(0)

  useFrame((time, dt) => {
    const c = canvas.current
    const { z, size } = live.current
    if (!c || !size.w) return
    const W = size.w
    const H = size.h
    const g = fit(c, W, H)
    g.clearRect(0, 0, W, H)
    const narrow = W < 560
    const k = 1 + z
    const span = 120 * Math.min(k, 30)
    if (!still) clock.current = (clock.current + dt * (span / 10)) % span
    const tObs = still ? 25 : clock.current
    const top = 16
    const panelH = H * 0.5
    const half = W / 2
    const fs = narrow ? 13 : 16

    const draw = (cx: number, zz: number, name: string, ink: Rgb) => {
      const kk = 1 + zz
      const tRest = tObs / kk
      const f = lightCurve(tRest)
      const s = (Math.min(half, panelH) * 0.4) / Math.max(1, Math.log10(kk) * 0.6 + 1)
      const cy = top + panelH * 0.45
      const spin = still ? 0 : time * 0.03
      const col = blackbody(5200 / kk)
      const core = g.createRadialGradient(cx, cy, 0, cx, cy, s * 0.5)
      core.addColorStop(0, rgb(col, 0.5))
      core.addColorStop(1, rgb(col, 0))
      g.fillStyle = core
      g.fillRect(cx - s, cy - s, s * 2, s * 2)
      const cs = Math.cos(spin)
      const sn = Math.sin(spin)
      for (const p of gal) {
        const x = p.x * cs - (p.y / 0.42) * sn
        const y = (p.x * sn + (p.y / 0.42) * cs) * 0.42
        g.fillStyle = rgb(col, 0.12 + 0.4 * p.b)
        g.fillRect(cx + x * s * 1.6, cy + y * s * 1.6, 1.3, 1.3)
      }
      const sx = cx + s * 0.55
      const sy = cy - s * 0.16
      const sc = blackbody(10000 / kk)
      const R = 3 + 34 * Math.sqrt(f)
      const gr = g.createRadialGradient(sx, sy, 0, sx, sy, R)
      gr.addColorStop(0, rgb(sc, Math.min(1, 0.25 + f)))
      gr.addColorStop(1, rgb(sc, 0))
      g.fillStyle = gr
      g.beginPath()
      g.arc(sx, sy, R, 0, Math.PI * 2)
      g.fill()
      g.textAlign = 'center'
      g.font = `italic 500 ${fs}px ${FONT}`
      g.fillStyle = css(ink, 1)
      g.fillText(name, cx, top + panelH - 14)
      g.font = `${fs - 2}px ${FONT}`
      g.fillStyle = css(INKS.mid, 0.6)
      g.fillText(`${fix(tRest, 1)} days of its own time`, cx, top + panelH + 6)
    }
    draw(half / 2, 0, 'A supernova next door', INKS.cool)
    draw(half + half / 2, z, `A supernova at redshift ${zText(z)}`, INKS.hot)

    // Both light curves in our time.
    const px = narrow ? 20 : 48
    const py = top + panelH + 40
    const pw = W - px - (narrow ? 20 : 48)
    const ph = H - py - 40
    g.strokeStyle = css(INKS.mid, 0.15)
    g.beginPath()
    g.moveTo(px, py + ph)
    g.lineTo(px + pw, py + ph)
    g.stroke()
    const trace = (kk: number, ink: Rgb) => {
      g.beginPath()
      for (let i = 0; i <= 300; i++) {
        const t = (i / 300) * span
        const x = px + (t / span) * pw
        const y = py + ph - lightCurve(t / kk) * ph
        if (i) g.lineTo(x, y)
        else g.moveTo(x, y)
      }
      g.lineTo(px + pw, py + ph)
      g.lineTo(px, py + ph)
      const fill = g.createLinearGradient(0, py, 0, py + ph)
      fill.addColorStop(0, css(ink, 0.18))
      fill.addColorStop(1, css(ink, 0))
      g.fillStyle = fill
      g.fill()
      g.beginPath()
      for (let i = 0; i <= 300; i++) {
        const t = (i / 300) * span
        const x = px + (t / span) * pw
        const y = py + ph - lightCurve(t / kk) * ph
        if (i) g.lineTo(x, y)
        else g.moveTo(x, y)
      }
      g.strokeStyle = css(ink, 1)
      g.lineWidth = 2
      g.stroke()
      g.lineWidth = 1
    }
    trace(1, INKS.cool)
    trace(k, INKS.hot)
    const cx = px + (tObs / span) * pw
    g.strokeStyle = css(INKS.warm, 0.9)
    g.beginPath()
    g.moveTo(cx, py - 6)
    g.lineTo(cx, py + ph)
    g.stroke()
    g.fillStyle = css(INKS.warm, 1)
    g.beginPath()
    g.arc(cx, py + ph, 3.5, 0, Math.PI * 2)
    g.fill()
    g.font = `italic ${fs - 1}px ${FONT}`
    g.fillStyle = css(INKS.mid, 0.6)
    g.textAlign = 'left'
    g.fillText('brightness', px, py - 12)
    g.textAlign = 'right'
    g.fillText(`${fix(tObs, 0)} of our days since the light arrived`, px + pw, py + ph + 24)
  })

  return (
    <div className="gx-fill" ref={ref} role="img" aria-label="Two supernovae, nearby and distant, fading at different rates">
      <canvas ref={canvas} />
    </div>
  )
}

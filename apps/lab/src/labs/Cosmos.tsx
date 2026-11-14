import { useMemo, useRef } from 'react'
import { fit, reducedMotion, useEngine, useFrame, useLatest, usePersist, useSize } from '../lib/hooks.ts'
import { fix, sci } from '../lib/format.ts'
import { LabHead, Notes, Problem, Readout, Readouts, Section, Seg, Slider, Tag, Tex, Toggle } from '../lib/ui.tsx'
import { LightCone, type Frame } from './cosmos/LightCone.tsx'
import { Plot } from '../lib/Plot.tsx'
import { INK, blackbody, rgb } from '../lib/color.ts'
import { rng } from '../lib/sky.ts'

const MARKS = [
  ['Virgo cluster', 0.0036],
  ['Coma cluster', 0.023],
  ['SN 1997ff', 1.755],
  ['Quasars, 2023 test', 6],
  ['GN-z11', 10.6],
  ['JADES-GS-z14-0', 14.32],
  ['Light of the CMB', 1089.9],
] as const

/** Illustrative type Ia light curve, flux against rest-frame days since explosion. */
function lightCurve(t: number) {
  if (t <= 0) return 0
  if (t < 18) return (t / 18) ** 2
  const m = 2.8 * (1 - Math.exp(-(t - 18) / 14)) + 0.016 * (t - 18)
  return 10 ** (-0.4 * m)
}

export default function Cosmos() {
  const [z, setZ] = usePersist('cos.z', 1)
  const [h0, setH0] = usePersist('cos.h0', 67.66)
  const [om, setOm] = usePersist('cos.om', 0.3097)
  const [ol, setOl] = usePersist('cos.ol', 0.6888)
  const [flat, setFlat] = usePersist('cos.flat', true)
  const args = { h0, omega_m: om, omega_l: flat ? undefined : ol, flat }
  const at = useEngine('cosmo.at', { ...args, z })
  const curve = useEngine('cosmo.curve', { ...args, z_max: 1100, n: 300 })
  const [frame, setFrame] = usePersist<Frame>('cos.frame', 'proper')
  const marks = useMemo(() => [...new Set([0.5, 1, 3, 10, 1089.9, z])].sort((a, b) => a - b), [z])
  const lc = useEngine('cosmo.lightcone', { ...args, a_max: 4, n: 360, z_marks: marks })
  const A = at.data
  const Cv = curve.data
  const L = lc.data
  return (
    <div className="lab">
      <LabHead
        kicker="Cosmological time dilation"
        title="The distant universe runs in slow motion"
        lede={
          <>
            Light from a galaxy at redshift z has had its waves stretched by 1 + z on the way here, and so has
            everything else about it: a supernova there takes 1 + z times longer to brighten and fade. Astronomers see
            exactly this in hundreds of supernovae and, since 2023, in quasars out to z ≈ 7.
          </>
        }
      />
      <div className="split wide">
        <Supernovae z={z} />
        <div className="panel">
          <h4>Look back</h4>
          <Slider label="Redshift z" value={z} min={0.001} max={1100} log onChange={setZ} format={(v) => (v < 10 ? fix(v, 3) : fix(v, 1))} />
          <div className="chips">
            {MARKS.map(([n, v]) => (
              <button key={n} type="button" className="chip" aria-pressed={Math.abs(z / v - 1) < 1e-3} onClick={() => setZ(v)}>
                {n}
              </button>
            ))}
          </div>
          <Problem error={at.error} />
          {A && (
            <>
              <div>
                <div className="muted small">
                  Clocks there run slower, as seen from here <Tag kind={A.kind} />
                </div>
                <div className="big-num" style={{ color: INK.slow }}>
                  ×{A.dilation < 100 ? fix(A.dilation, 4) : fix(A.dilation, 1)}
                </div>
              </div>
              <Readouts>
                <Readout label="1 second there" value={`${fix(A.dilation, 3)} s here`} tone="slow" />
                <Readout label="Universe was" value={A.age_gyr < 0.01 ? `${fix(A.age_gyr * 1e6, 0)} kyr old` : `${fix(A.age_gyr, 3)} Gyr old`} sub={`now ${fix(A.age_now_gyr, 3)} Gyr`} tone="gold" />
                <Readout label="Light travelled" value={`${fix(A.lookback_gyr, 3)} Gyr`} sub="lookback time" />
                <Readout label="Distance now" value={`${sci(A.comoving_mpc / 1000 * 3.2616, 3)} Gly`} sub={`comoving, ${sci(A.comoving_mpc, 3)} Mpc`} />
                <Readout label="Luminosity distance" value={`${sci(A.luminosity_mpc, 3)} Mpc`} />
                <Readout label="Expansion rate then" value={`${sci(A.hubble, 4)} km/s/Mpc`} sub="H(z)" tone="light" />
              </Readouts>
            </>
          )}
        </div>
      </div>
      <div className="cols-2">
        <Section title="When the light left" aside={<Tag kind={Cv?.kind} />}>
          {Cv && (
            <Plot
              name="cosmo-age"
              series={[
                { label: 'age of the universe then', x: Cv.z, y: Cv.age_gyr, color: INK.gold, width: 2 },
                { label: 'lookback time', x: Cv.z, y: Cv.lookback_gyr, color: INK.light, width: 2, dash: [5, 4] },
              ]}
              xScale="log"
              xLabel="redshift z"
              yLabel="Gyr"
              points={A ? [{ x: z, y: A.age_gyr, color: INK.ink, label: 'z' }] : []}
              height={280}
            />
          )}
        </Section>
        <Section title="Model">
          <Slider label="Hubble constant H₀" value={h0} min={60} max={80} step={0.01} onChange={setH0} format={(v) => `${fix(v, 2)} km/s/Mpc`} />
          <Slider label="Matter Ωm" value={om} min={0.05} max={1} step={0.001} onChange={setOm} format={(v) => fix(v, 4)} />
          <Toggle label="Flat (ΩΛ = 1 − Ωm − Ωr)" on={flat} onChange={setFlat} />
          {!flat && <Slider label="Dark energy ΩΛ" value={ol} min={0} max={1.2} step={0.001} onChange={setOl} format={(v) => fix(v, 4)} />}
          <div className="chips">
            <button type="button" className="chip" onClick={() => (setH0(67.66), setOm(0.3097), setFlat(true))}>
              Planck 2018
            </button>
            <button type="button" className="chip" onClick={() => (setH0(73.04), setOm(0.3), setFlat(true))}>
              SH0ES H₀
            </button>
            <button type="button" className="chip" onClick={() => (setH0(70), setOm(1), setFlat(true))}>
              Einstein–de Sitter
            </button>
          </div>
          <Problem error={curve.error} />
          <p className="small muted">
            Time dilation 1 + z does not depend on the model; ages and distances do. Radiation is included from the CMB
            temperature.
          </p>
        </Section>
      </div>
      <Section title="The shape of the past" aside={<Tag kind={L?.kind} />}>
        <p className="small muted" style={{ maxWidth: '72ch' }}>
          Everything we see lies on our past light cone. Drawn in proper distance it is a teardrop: light from a distant
          galaxy first moves <em>away</em> from us, carried by expansion faster than it travels, until the Hubble sphere
          grows past it and it can turn for home. Switch to comoving or conformal time and the same cone straightens out.
          The white trace is the light now reaching us from the redshift you picked above.
        </p>
        <Seg
          label="Coordinates"
          value={frame}
          onChange={setFrame}
          options={[
            ['proper', 'Proper distance'],
            ['comoving', 'Comoving'],
            ['conformal', 'Conformal time'],
          ]}
        />
        <Problem error={lc.error} />
        {L && <LightCone D={L} frame={frame} z={z} />}
        {L && (
          <Readouts>
            <Readout label="Particle horizon" value={`${fix(L.particle_proper_gly[L.cone_n - 1]!, 2)} Gly`} sub="farthest anything could ever have signalled us" tone="gold" />
            <Readout label="Hubble sphere" value={`${fix(L.hubble_proper_gly[L.cone_n - 1]!, 2)} Gly`} sub="recession speed = c" />
            <Readout
              label="Event horizon"
              value={L.event_proper_gly.length ? `${fix(L.event_proper_gly[L.cone_n - 1]!, 2)} Gly` : 'none'}
              sub="light sent from beyond never arrives"
              tone="slow"
            />
            <Readout label="Widest the cone gets" value={`${fix(Math.max(...L.cone_proper_gly), 2)} Gly`} sub="proper distance, then" tone="light" />
          </Readouts>
        )}
      </Section>
      <Notes>
        <Tex block>{String.raw`\Delta t_{\text{obs}} = (1+z)\,\Delta t_{\text{emit}},\qquad t(z)=\int_z^\infty \frac{dz'}{(1+z')H(z')},\qquad H(z)=H_0\sqrt{\Omega_r(1+z)^4+\Omega_m(1+z)^3+\Omega_k(1+z)^2+\Omega_\Lambda}`}</Tex>
        <p>
          The light curve is an illustrative type Ia shape, not a fit to any one supernova. Its colour is a 10 000 K
          blackbody redshifted by 1 + z, so at high z the light leaves the visible band entirely, which is why distant
          supernovae are observed in the infrared.
        </p>
      </Notes>
    </div>
  )
}

function Supernovae({ z }: { z: number }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const st = useLatest({ z, size })
  const still = reducedMotion()
  const gal = useMemo(() => {
    const r = rng(11)
    return Array.from({ length: 700 }, () => {
      const arm = Math.floor(r() * 2)
      const d = r() ** 0.7
      const a = arm * Math.PI + d * 5 + (r() - 0.5) * 0.7
      return { x: Math.cos(a) * d, y: Math.sin(a) * d * 0.45, b: r() }
    })
  }, [])
  const clock = useRef(0)
  useFrame((_t, dt) => {
    const c = canvas.current
    const { z, size } = st.current
    if (!c || !size.w) return
    const W = size.w
    const H = size.h
    const g = fit(c, W, H)
    g.clearRect(0, 0, W, H)
    const k = 1 + z
    const span = 120 * Math.min(k, 30) // observed days shown
    if (!still) clock.current = (clock.current + dt * (span / 9)) % span
    const tObs = still ? 25 : clock.current
    const top = H * 0.08
    const panelH = H * 0.46
    const half = W / 2
    const draw = (cx: number, zz: number, label: string) => {
      const kk = 1 + zz
      const tRest = tObs / kk
      const f = lightCurve(tRest)
      const s = Math.min(half, panelH) * 0.36 / Math.max(1, Math.log10(kk) * 0.6 + 1)
      const cy = top + panelH / 2
      const col = blackbody(5200 / kk)
      for (const p of gal) {
        g.fillStyle = rgb(col, 0.12 + 0.35 * p.b)
        g.fillRect(cx + p.x * s * 1.6, cy + p.y * s * 1.6, 1.2, 1.2)
      }
      // supernova
      const sx = cx + s * 0.55
      const sy = cy - s * 0.18
      const sc = blackbody(10000 / kk)
      const R = 3 + 26 * Math.sqrt(f)
      const gr = g.createRadialGradient(sx, sy, 0, sx, sy, R)
      gr.addColorStop(0, rgb(sc, Math.min(1, 0.2 + f)))
      gr.addColorStop(1, rgb(sc, 0))
      g.fillStyle = gr
      g.beginPath()
      g.arc(sx, sy, R, 0, Math.PI * 2)
      g.fill()
      g.fillStyle = INK.ink
      g.font = 'italic 12px \"Literata Variable\", Georgia, serif'
      g.textAlign = 'center'
      g.fillText(label, cx, top + panelH - 4)
      g.fillStyle = INK.muted
      g.font = '11px "Literata Variable", Georgia, serif'
      g.fillText(`${fix(tRest, 1)} days of its own time`, cx, top + panelH + 12)
    }
    draw(half / 2, 0, 'Nearby supernova')
    draw(half + half / 2, z, `Supernova at z = ${z < 10 ? fix(z, 3) : fix(z, 1)}`)
    // light curves in observed time
    const px = 48
    const py = top + panelH + 30
    const pw = W - px - 16
    const ph = H - py - 34
    g.strokeStyle = '#ffffff22'
    g.beginPath()
    g.moveTo(px, py)
    g.lineTo(px, py + ph)
    g.lineTo(px + pw, py + ph)
    g.stroke()
    const curve = (kk: number, color: string) => {
      g.strokeStyle = color
      g.lineWidth = 2
      g.beginPath()
      for (let i = 0; i <= 300; i++) {
        const t = (i / 300) * span
        const x = px + (t / span) * pw
        const y = py + ph - lightCurve(t / kk) * ph
        if (i) g.lineTo(x, y)
        else g.moveTo(x, y)
      }
      g.stroke()
      g.lineWidth = 1
    }
    curve(1, INK.fast)
    curve(k, INK.slow)
    const cx = px + (tObs / span) * pw
    g.strokeStyle = INK.gold
    g.beginPath()
    g.moveTo(cx, py)
    g.lineTo(cx, py + ph)
    g.stroke()
    g.fillStyle = INK.muted
    g.font = '11px "Literata Variable", Georgia, serif'
    g.textAlign = 'left'
    g.fillText('brightness (normalised)', px, py - 6)
    g.textAlign = 'right'
    g.fillText(`our days since the light arrived: ${fix(tObs, 0)} of ${fix(span, 0)}`, px + pw, py + ph + 16)
  })
  return (
    <div className="stage" ref={ref} style={{ height: 'min(95vw, 520px)' }} role="img" aria-label="Two supernovae, nearby and distant, fading at different rates">
      <canvas ref={canvas} />
      <div className="stage-tl">
        <span className="legend">
          <span style={{ color: INK.fast }}>— nearby</span>
          <span style={{ color: INK.slow }}>— distant, stretched by 1 + z</span>
        </span>
      </div>
    </div>
  )
}

import { useEffect, useRef, useState } from 'react'
import { fit, useEngine, useFrame, useLatest, usePersist, useSize } from '../../lib/hooks.ts'
import { ask } from '../../lib/engine.ts'
import { fix, sci, signed } from '../../lib/format.ts'
import { Notes, NumberField, Problem, Readout, Readouts, Seg, Slider, Tag, Tex } from '../../lib/ui.tsx'
import { INK } from '../../lib/color.ts'
import type { PpnBound } from '@gravity/engine'
import { MONO, mix } from './shared.ts'

export type Zoom = '1e-4' | '1e-3' | '1e-1'
export type Mode = 'free' | 'bd'
export const OMEGAS = [1, 10, 500, 40000]
const COLORS = [INK.gold, INK.light, INK.grav, INK.fast]

export function Ppn() {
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
  return (
    <div className="fr-scene">
      <div className="split wide">
        <Plane bounds={B} zoom={Number(zoom)} g={D ? D.gamma - 1 : g1} b={D ? D.beta - 1 : b1} bd={bd} onPick={pick} />
        <div className="panel">
          <h4>Is Einstein right?</h4>
          <p className="muted small">
            Every metric theory of gravity, at first order around the Sun, is fixed by two numbers: γ, how much space
            curves per unit mass, and β, how nonlinear gravity is. General relativity says both are exactly 1. Drag the
            point to try another theory.
          </p>
          <Seg label="Theory" value={mode} options={[['free', 'Free γ, β'], ['bd', 'Brans–Dicke']]} onChange={setMode} />
          {mode === 'free' ? (
            <div className="fr-pair">
              <NumberField label="γ − 1" value={g1} step={1e-5} onChange={setG1} />
              <NumberField label="β − 1" value={b1} step={1e-5} onChange={setB1} />
            </div>
          ) : (
            <Slider label="Coupling ω" value={omega} min={0.5} max={1e6} log onChange={setOmega} format={(w) => sci(w, 3)} hint="GR is the limit ω → ∞; β = 1 for every ω" />
          )}
          <Seg label="Zoom" value={zoom} options={[['1e-4', '±10⁻⁴'], ['1e-3', '±10⁻³'], ['1e-1', '±0.1']]} onChange={setZoom} />
          <div className="chips">
            <button type="button" className="chip" onClick={() => pick(0, 0)}>
              General relativity
            </button>
            <button type="button" className="chip" onClick={() => pick(-1, -1)}>
              Newton (γ = β = 0)
            </button>
          </div>
          <Problem error={live.error} />
          {D && (
            <>
              <div className="pulls" role="list" aria-label="Tension with each measurement">
                {D.bounds.map((b) => (
                  <Pull key={b.name} b={b} />
                ))}
              </div>
              <Readouts>
                <Readout label="Light bending at the Sun’s limb" value={`${fix(D.deflection_arcsec, 5)}″`} sub={`GR ${fix(D.gr.deflection_arcsec, 5)}″`} tone="gold" />
                <Readout label="Shapiro delay, Earth–Sun–Cassini" value={`${fix(D.shapiro_us, 3)} µs`} sub={`GR ${fix(D.gr.shapiro_us, 3)} µs`} tone="light" />
                <Readout label="Mercury’s perihelion" value={`${fix(D.perihelion_arcsec_cy, 4)}″ per century`} sub={`GR ${fix(D.gr.perihelion_arcsec_cy, 4)}″`} tone="slow" />
                <Readout label="Nordtvedt η" value={signed(D.nordtvedt_eta, 3)} sub={`Moon’s orbit polarised by ${sci(D.llr_range_m, 3)} m`} tone="fast" />
              </Readouts>
            </>
          )}
          {D && <Tag kind={D.kind} />}
        </div>
      </div>
      <div className="section">
        <header>
          <h3>Reading the plane</h3>
        </header>
        <p>
          Each band is one experiment: the Cassini radio link (2003) measures γ alone through the Shapiro delay;
          MESSENGER’s tracking of Mercury constrains β; lunar laser ranging tests whether the Earth and Moon fall alike
          towards the Sun, the strong equivalence principle, which pins a different mix of the two. Where the bands cross
          is where any viable theory must live, and GR sits in the middle of it.
        </p>
        <p>
          Brans–Dicke theory adds a scalar field with coupling ω. Small ω is ruled out at once; Cassini forces ω above about
          40 000, so close to GR that the scalar is all but switched off.
        </p>
      </div>
      <Notes>
        <Tex block>{String.raw`\delta\theta = \frac{1+\gamma}{2}\,\frac{4GM}{c^2b},\quad \Delta\varpi = \frac{2+2\gamma-\beta}{3}\,\frac{6\pi GM}{c^2a(1-e^2)},\quad \eta = 4\beta-\gamma-3,\quad \gamma_{\rm BD} = \frac{1+\omega}{2+\omega}`}</Tex>
        <p>
          Bounds are 1σ values from Bertotti, Iess &amp; Tortora 2003 (Cassini), Genova et al. 2018 (MESSENGER) and
          Hofmann &amp; Müller 2018 (LLR). The shading shows the combined χ² of the three, assuming independent Gaussian
          errors; the published analyses are joint fits with other parameters.
        </p>
      </Notes>
    </div>
  )
}

export function Pull({ b }: { b: PpnBound }) {
  const p = b.pull
  const w = Math.min(Math.abs(p), 5) / 5
  const tone = Math.abs(p) < 1 ? INK.light : Math.abs(p) < 3 ? INK.gold : INK.slow
  return (
    <div className="pull" role="listitem">
      <span className="pull-name" title={b.source}>
        {b.name}
      </span>
      <span className="pull-track" aria-hidden>
        <span className="pull-mid" />
        <span className="pull-bar" style={{ background: tone, width: `${w * 50}%`, left: p < 0 ? `${50 - w * 50}%` : '50%' }} />
      </span>
      <span className="pull-val" style={{ color: tone }}>
        {Math.abs(p) > 99 ? `${sci(p, 2)}σ` : `${signed(Number(p.toFixed(2)), 3)}σ`}
      </span>
    </div>
  )
}

/** The γ–β plane with each bound drawn as a 1σ and 2σ band, and their joint χ² as shading. */
export function Plane(p: { bounds: PpnBound[]; zoom: number; g: number; b: number; bd: { omega: number; g: number }[]; onPick: (g: number, b: number) => void }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const shade = useRef<{ key: string; img: HTMLCanvasElement | null }>({ key: '', img: null })
  const drag = useRef(false)
  const st = useLatest({ ...p, size })
  const toWorld = (sx: number, sy: number) => {
    const { size, zoom } = st.current
    const s = Math.min(size.w, size.h) / 2 / zoom
    return [(sx - size.w / 2) / s, -(sy - size.h / 2) / s] as const
  }
  useFrame(() => {
    const c = canvas.current
    const { bounds, zoom, g, b, bd, size } = st.current
    if (!c || !size.w) return
    const ctx = fit(c, size.w, size.h)
    const cx = size.w / 2
    const cy = size.h / 2
    const s = Math.min(size.w, size.h) / 2 / zoom
    const X = (x: number) => cx + x * s
    const Y = (y: number) => cy - y * s
    ctx.clearRect(0, 0, size.w, size.h)
    // χ² shading, rendered at low resolution and cached until the bounds, zoom or size change.
    const key = `${zoom}|${size.w}x${size.h}|${bounds.length}`
    if (shade.current.key !== key && bounds.length) {
      const W = Math.ceil(size.w / 3)
      const H = Math.ceil(size.h / 3)
      const off = document.createElement('canvas')
      off.width = W
      off.height = H
      const og = off.getContext('2d')!
      const im = og.createImageData(W, H)
      for (let j = 0; j < H; j++) {
        for (let i = 0; i < W; i++) {
          const x = (i * 3 - cx) / s
          const y = -(j * 3 - cy) / s
          let chi = 0
          for (const k of bounds) {
            const r = (k.a * x + k.b * y - k.value) / k.sigma
            chi += r * r
          }
          const u = Math.exp(-chi / 2)
          const o = (j * W + i) * 4
          im.data[o] = 127 * u + 20
          im.data[o + 1] = 227 * u + 24
          im.data[o + 2] = 212 * u + 34
          im.data[o + 3] = 40 + 120 * u
        }
      }
      og.putImageData(im, 0, 0)
      shade.current = { key, img: off }
    }
    if (shade.current.img) {
      ctx.imageSmoothingEnabled = true
      ctx.drawImage(shade.current.img, 0, 0, size.w, size.h)
    }
    // Grid.
    ctx.strokeStyle = 'rgba(255,255,255,0.06)'
    ctx.font = `10px ${MONO}`
    ctx.fillStyle = INK.muted
    for (let k = -4; k <= 4; k++) {
      const v = (k / 4) * zoom
      ctx.beginPath()
      ctx.moveTo(X(v), 0)
      ctx.lineTo(X(v), size.h)
      ctx.moveTo(0, Y(v))
      ctx.lineTo(size.w, Y(v))
      ctx.stroke()
      if (k && k % 2 === 0) {
        ctx.textAlign = 'center'
        if (X(v) > 50 && X(v) < size.w - 40) ctx.fillText(sci(v, 1), X(v), size.h - 6)
        ctx.textAlign = 'left'
        if (Y(v) > 30 && Y(v) < size.h - 24) ctx.fillText(sci(v, 1), 6, Y(v) - 3)
      }
    }
    // Bands: a·x + b·y = value ± kσ.
    const span = zoom * 4
    bounds.forEach((k, i) => {
      const col = COLORS[i % COLORS.length]!
      const line = (off: number) => {
        const v = k.value + off * k.sigma
        if (Math.abs(k.b) > Math.abs(k.a)) return [[-span, (v - k.a * -span) / k.b], [span, (v - k.a * span) / k.b]] as const
        return [[(v - k.b * -span) / k.a, -span], [(v - k.b * span) / k.a, span]] as const
      }
      for (const [lo, alpha] of [[2, 0.1], [1, 0.18]] as const) {
        const a = line(-lo)
        const z = line(lo)
        ctx.fillStyle = mix(col, col, 0, alpha)
        ctx.beginPath()
        ctx.moveTo(X(a[0][0]), Y(a[0][1]))
        ctx.lineTo(X(a[1][0]), Y(a[1][1]))
        ctx.lineTo(X(z[1][0]), Y(z[1][1]))
        ctx.lineTo(X(z[0][0]), Y(z[0][1]))
        ctx.closePath()
        ctx.fill()
      }
      const m = line(0)
      ctx.strokeStyle = mix(col, col, 0, 0.8)
      ctx.setLineDash([4, 4])
      ctx.beginPath()
      ctx.moveTo(X(m[0][0]), Y(m[0][1]))
      ctx.lineTo(X(m[1][0]), Y(m[1][1]))
      ctx.stroke()
      ctx.setLineDash([])
      // Label where the centre line meets the frame.
      ctx.fillStyle = col
      ctx.font = `11px ${MONO}`
      ctx.textAlign = 'left'
      const tw = ctx.measureText(k.name).width
      const lx = Math.abs(k.b) > Math.abs(k.a) ? size.w - tw - 10 : Math.min(size.w - tw - 10, Math.max(8, X((k.value - k.b * zoom * 0.85) / k.a) + 6))
      const ly = Math.abs(k.b) > Math.abs(k.a) ? Y((k.value - k.a * zoom * 0.9) / k.b) - 6 : Y(zoom * 0.85)
      ctx.fillText(k.name, lx, Math.min(size.h - 20, Math.max(14, ly)))
    })
    // GR crosshair.
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'
    ctx.beginPath()
    ctx.moveTo(X(0) - 10, Y(0))
    ctx.lineTo(X(0) + 10, Y(0))
    ctx.moveTo(X(0), Y(0) - 10)
    ctx.lineTo(X(0), Y(0) + 10)
    ctx.stroke()
    ctx.fillStyle = INK.ink
    ctx.textAlign = 'left'
    ctx.fillText('GR', X(0) + 8, Y(0) + 14)
    // Brans–Dicke points on β = 1.
    for (const q of bd) {
      const x = X(q.g)
      if (x < 0) {
        ctx.fillStyle = INK.grav
        ctx.textAlign = 'left'
        ctx.fillText(`← BD ω=${q.omega}`, 6, Y(0) - 8)
        continue
      }
      ctx.fillStyle = INK.grav
      ctx.beginPath()
      ctx.arc(x, Y(0), 3.5, 0, Math.PI * 2)
      ctx.fill()
      ctx.textAlign = 'center'
      ctx.fillText(`ω=${q.omega}`, x, Y(0) - 10)
    }
    // The chosen theory.
    const px = Math.max(6, Math.min(size.w - 6, X(g)))
    const py = Math.max(6, Math.min(size.h - 6, Y(b)))
    const out = px !== X(g) || py !== Y(b)
    ctx.fillStyle = INK.slow
    ctx.strokeStyle = '#000'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(px, py, out ? 5 : 7, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.lineWidth = 1
    if (out) {
      ctx.fillStyle = INK.slow
      ctx.textAlign = 'center'
      ctx.fillText('off the chart', Math.min(size.w - 44, Math.max(44, px)), py + (py > cy ? -12 : 18))
    }
    ctx.fillStyle = INK.muted
    ctx.textAlign = 'right'
    ctx.fillText('γ − 1 →', size.w - 8, cy - 6)
    ctx.textAlign = 'left'
    ctx.fillText('↑ β − 1', cx + 6, 14)
  })
  const at = (e: React.PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const [x, y] = toWorld(e.clientX - r.left, e.clientY - r.top)
    const z = st.current.zoom
    const q = (v: number) => Number(v.toPrecision(3)) || 0
    p.onPick(q(Math.abs(x) < z * 0.01 ? 0 : x), q(Math.abs(y) < z * 0.01 ? 0 : y))
  }
  return (
    <div
      className="stage obs-stage"
      ref={ref}
      style={{ cursor: 'crosshair', touchAction: 'none' }}
      onPointerDown={(e) => {
        drag.current = true
        ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
        at(e)
      }}
      onPointerMove={(e) => drag.current && at(e)}
      onPointerUp={() => (drag.current = false)}
      onPointerCancel={() => (drag.current = false)}
      role="img"
      aria-label="The plane of PPN parameters gamma and beta with experimental bounds"
    >
      <canvas ref={canvas} />
      <div className="stage-tl">
        <span>The γ–β plane</span>
        <span className="muted">bands at 1σ and 2σ, glow where they agree</span>
      </div>
    </div>
  )
}

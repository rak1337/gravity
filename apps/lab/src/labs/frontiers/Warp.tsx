import { useEffect, useMemo, useRef } from 'react'
import { fit, reducedMotion, useEngine, useFrame, useLatest, usePersist, useSize } from '../../lib/hooks.ts'
import { fix, length, sci } from '../../lib/format.ts'
import { Notes, Problem, Readout, Readouts, Seg, Slider, Tag, Tex } from '../../lib/ui.tsx'
import { INK, ember, rgb } from '../../lib/color.ts'
import type { ResultOf } from '@gravity/engine'
import { MONO, mix, projector, useOrbit } from './shared.ts'

type W = ResultOf<'warp.alcubierre'>
export type Field = 'york' | 'energy'

export const PRESETS = [
  ['Gentle, 0.5c', 0.5, 4],
  ['Alcubierre’s plot, 1c', 1, 8],
  ['Faster than light, 2c', 2, 8],
  ['Thin walls, 5c', 5, 30],
] as const

export function Warp() {
  const [v, setV] = usePersist('fr.warp.v', 2)
  const [sigma, setSigma] = usePersist('fr.warp.sigma', 8)
  const [radius, setRadius] = usePersist('fr.warp.r', 100)
  const [field, setField] = usePersist<Field>('fr.warp.field', 'york')
  const live = useEngine('warp.alcubierre', { v, sigma, n: 72, extent: 2.5, radius_m: radius })
  const W = live.data
  return (
    <div className="fr-scene">
      <div className="split wide">
        <WarpSurface W={W} field={field} />
        <div className="panel">
          <h4>The bubble</h4>
          <Seg
            label="Field"
            value={field}
            onChange={setField}
            options={[
              ['york', 'Expansion of space'],
              ['energy', 'Energy density'],
            ]}
          />
          <Slider label="Bubble speed" value={v} min={0.05} max={20} log onChange={setV} format={(x) => `${fix(x, x < 1 ? 2 : 1)} c`} />
          <Slider label="Wall sharpness σR" value={sigma} min={1} max={60} log onChange={setSigma} format={(x) => fix(x, 1)} />
          <Slider label="Bubble radius" value={radius} min={1} max={1e5} log onChange={setRadius} format={(x) => length(x, 3)} />
          <div className="chips">
            {PRESETS.map(([n, pv, ps]) => (
              <button
                key={n}
                type="button"
                className="chip"
                aria-pressed={Math.abs(v - pv) < 1e-9 && Math.abs(sigma - ps) < 1e-9}
                onClick={() => {
                  setV(pv)
                  setSigma(ps)
                }}
              >
                {n}
              </button>
            ))}
          </div>
          <Problem error={live.error} />
          {W && (
            <Readouts>
              <Readout label="Ship’s clock" value={`dτ/dt = ${fix(W.ship.rate, 6)}`} sub="no dilation at the centre, at any speed" tone="gold" />
              <Readout
                label="Energy needed"
                value={`${sci(W.total_energy_j, 3)} J`}
                sub={`${sci(W.mass_equivalent_suns, 3)} Suns of mass, negative`}
                tone="slow"
              />
              <Readout label="In units of c⁴R/G" value={sci(W.total_energy, 4)} sub={`quadrature check ${sci(W.total_energy_error, 2)}`} />
              <Readout
                label="Horizon"
                value={W.horizon ? `at ±${fix(W.horizon[0], 3)} R` : 'none'}
                sub={W.horizon ? 'the front wall is cut off from the ship' : 'below light speed the bubble is steerable'}
                tone={W.horizon ? 'slow' : 'light'}
              />
            </Readouts>
          )}
          {W && <Tag kind={W.kind} />}
        </div>
      </div>
      <div className="cols-2">
        <WarpSlice W={W} field={field} />
        <div className="section">
          <header>
            <h3>What the picture says</h3>
          </header>
          <p>
            The ship never moves through space. Space contracts ahead of the bubble (blue) and expands behind it (red),
            so the flat patch in the middle is carried along. Inside, the ship floats on a geodesic and its clock keeps
            exactly the same rate as clocks far away: there is no time dilation and no acceleration felt, at any speed.
          </p>
          <p>
            The price is the second field. The walls need energy density that is negative for every observer, a torus
            of exotic matter around the ship. The total grows as v² and roughly in proportion to the wall sharpness σR.
            Quantum field theory allows negative energy only in thin, brief patches, which forces walls so sharp that
            the bill passes the mass of the visible universe (Pfenning &amp; Ford 1997).
          </p>
          <p>
            Above light speed a horizon forms inside the front wall: no signal from the ship can reach it, so the ship
            cannot create or steer the bubble it rides in (Hiscock 1997, Natário 2002).
          </p>
        </div>
      </div>
      <Notes>
        <p>The metric in units of the bubble radius, with the shape function f and its wall sharpness σ:</p>
        <Tex block>{String.raw`ds^2 = -dt^2 + \big(dx - v\,f(r_s)\,dt\big)^2 + dy^2 + dz^2,\quad f = \frac{\tanh\sigma(r+1) - \tanh\sigma(r-1)}{2\tanh\sigma}`}</Tex>
        <p>Eulerian observers measure the expansion of their volume elements (York time) and an energy density</p>
        <Tex block>{String.raw`\theta = v\,\frac{x}{r}\,\frac{df}{dr},\qquad \rho = -\frac{1}{8\pi}\,\frac{v^2}{4}\,\frac{y^2+z^2}{r^2}\Big(\frac{df}{dr}\Big)^2`}</Tex>
        <p>
          Their integral, by 16-point Gauss–Legendre panels compared at two resolutions, is the total energy. Lapse is 1
          everywhere, so the ship’s proper time equals coordinate time exactly.
        </p>
      </Notes>
    </div>
  )
}

/** The classic Alcubierre surface: the chosen field over the plane through the line of flight. */
export function WarpSurface({ W, field }: { W: W | null; field: Field }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const dirty = useRef(true)
  const { orbit, handlers, touched } = useOrbit({ yaw: -0.65, pitch: 0.55 }, () => (dirty.current = true))
  const still = reducedMotion()

  const mesh = useMemo(() => {
    if (!W) return null
    const nx = W.x.length
    const nr = W.rho.length
    const src = field === 'york' ? W.york : W.energy
    let peak = 0
    for (const s of src) peak = Math.max(peak, Math.abs(s))
    const rows = 2 * nr - 1
    const pts = new Float32Array(rows * nx * 3)
    const val = new Float32Array(rows * nx)
    for (let j = 0; j < rows; j++) {
      const k = Math.abs(j - (nr - 1))
      const y = (j < nr - 1 ? -1 : 1) * W.rho[k]!
      for (let i = 0; i < nx; i++) {
        const u = peak ? src[k * nx + i]! / peak : 0
        const o = (j * nx + i) * 3
        pts[o] = W.x[i]!
        pts[o + 1] = y
        pts[o + 2] = u * 1.1
        val[j * nx + i] = u
      }
    }
    return { pts, val, nx, rows, peak, extent: W.x[nx - 1]! }
  }, [W, field])

  const st = useLatest({ mesh, size, field })
  useEffect(() => void (dirty.current = true), [mesh, size])

  useFrame((_t, dt) => {
    const c = canvas.current
    const { mesh, size, field } = st.current
    if (!c || !size.w || !mesh) return
    if (!still && !touched()) {
      orbit.current.yaw += dt * 0.12
      dirty.current = true
    }
    if (!dirty.current) return
    dirty.current = false
    const g = fit(c, size.w, size.h)
    g.clearRect(0, 0, size.w, size.h)
    const scale = Math.min(size.w, size.h * 1.25) / (mesh.extent * 3.3)
    const P = projector(orbit.current, size.w / 2, size.h * 0.54, scale, 9)
    const { pts, val, nx, rows } = mesh
    const sx = new Float32Array(nx * rows)
    const sy = new Float32Array(nx * rows)
    const sd = new Float32Array(nx * rows)
    for (let q = 0; q < nx * rows; q++) {
      const [a, b, d] = P(pts[q * 3]!, pts[q * 3 + 1]!, pts[q * 3 + 2]!)
      sx[q] = a
      sy[q] = b
      sd[q] = d
    }
    const quads: number[] = []
    for (let j = 0; j < rows - 1; j++) for (let i = 0; i < nx - 1; i++) quads.push(j * nx + i)
    const depth = (q: number) => sd[q]! + sd[q + 1]! + sd[q + nx]! + sd[q + nx + 1]!
    quads.sort((a, b) => depth(b) - depth(a))
    for (const q of quads) {
      const u = (val[q]! + val[q + 1]! + val[q + nx]! + val[q + nx + 1]!) / 4
      const a = Math.min(1, Math.abs(u))
      let fillc: string
      if (field === 'york') fillc = u > 0 ? mix('#141a26', INK.slow, Math.sqrt(a), 0.92) : mix('#141a26', INK.fast, Math.sqrt(a), 0.92)
      else fillc = rgb(ember(0.15 + 0.85 * Math.sqrt(a)), 0.92)
      g.fillStyle = fillc
      g.strokeStyle = field === 'york' ? `rgba(235,231,222,${0.06 + 0.25 * a})` : `rgba(255,220,180,${0.05 + 0.2 * a})`
      g.beginPath()
      g.moveTo(sx[q]!, sy[q]!)
      g.lineTo(sx[q + 1]!, sy[q + 1]!)
      g.lineTo(sx[q + nx + 1]!, sy[q + nx + 1]!)
      g.lineTo(sx[q + nx]!, sy[q + nx]!)
      g.closePath()
      g.fill()
      g.stroke()
    }
    // The ship at the centre, and the direction of travel.
    const [shx, shy] = P(0, 0, 0.02)
    g.fillStyle = INK.gold
    g.beginPath()
    g.arc(shx, shy, 4, 0, Math.PI * 2)
    g.fill()
    const [ax, ay] = P(mesh.extent * 1.05, 0, 0)
    const [bx, by] = P(mesh.extent * 0.7, 0, 0)
    g.strokeStyle = INK.gold
    g.lineWidth = 1.5
    g.beginPath()
    g.moveTo(bx, by)
    g.lineTo(ax, ay)
    g.stroke()
    const ang = Math.atan2(ay - by, ax - bx)
    g.beginPath()
    g.moveTo(ax, ay)
    g.lineTo(ax - 9 * Math.cos(ang - 0.4), ay - 9 * Math.sin(ang - 0.4))
    g.moveTo(ax, ay)
    g.lineTo(ax - 9 * Math.cos(ang + 0.4), ay - 9 * Math.sin(ang + 0.4))
    g.stroke()
    g.lineWidth = 1
    g.fillStyle = INK.gold
    g.font = `11px ${MONO}`
    g.textAlign = 'center'
    g.fillText('direction of travel', Math.max(70, Math.min(size.w - 70, ax)), Math.max(16, Math.min(size.h - 30, ay - 10)))
  })

  const peak = mesh?.peak ?? 0
  return (
    <div className="stage obs-stage fr-stage" ref={ref} {...handlers} role="img" aria-label="Alcubierre warp bubble: a surface plot of the chosen field around the ship">
      <canvas ref={canvas} />
      <div className="stage-tl">
        <span>{field === 'york' ? 'York time θ: how fast space expands' : 'Eulerian energy density ρ'}</span>
        <span className="muted">
          peak |{field === 'york' ? 'θ' : 'ρ'}| = {sci(peak, 3)} {field === 'york' ? 'c/R' : 'c⁴/(G R²)'}; drag to turn
        </span>
      </div>
      {field === 'york' && (
        <div className="stage-cap">
          <span>
            <b style={{ color: INK.fast }}>■</b> contracting ahead, <b style={{ color: INK.slow }}>■</b> expanding behind
          </span>
        </div>
      )}
    </div>
  )
}

/** Top-down slice through the bubble: the field as a heat map with the wall and horizon marked. */
export function WarpSlice({ W, field }: { W: W | null; field: Field }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const st = useLatest({ W, size, field })
  const dirty = useRef(true)
  useEffect(() => void (dirty.current = true), [W, size, field])
  useFrame(() => {
    const c = canvas.current
    const { W, size, field } = st.current
    if (!c || !size.w || !W || !dirty.current) return
    dirty.current = false
    const g = fit(c, size.w, size.h)
    g.clearRect(0, 0, size.w, size.h)
    const nx = W.x.length
    const nr = W.rho.length
    const src = field === 'york' ? W.york : W.energy
    let peak = 0
    for (const s of src) peak = Math.max(peak, Math.abs(s))
    const rows = 2 * nr - 1
    const img = new ImageData(nx, rows)
    for (let j = 0; j < rows; j++) {
      const k = Math.abs(j - (nr - 1))
      for (let i = 0; i < nx; i++) {
        const u = peak ? src[k * nx + i]! / peak : 0
        const a = Math.sqrt(Math.min(1, Math.abs(u)))
        let col: [number, number, number]
        if (field === 'york') {
          const base = u > 0 ? [1, 0.48, 0.35] : [0.42, 0.66, 1]
          col = [0.03 + base[0]! * a, 0.04 + base[1]! * a, 0.07 + base[2]! * a]
        } else col = ember(a)
        const o = (j * nx + i) * 4
        img.data[o] = col[0] * 255
        img.data[o + 1] = col[1] * 255
        img.data[o + 2] = col[2] * 255
        img.data[o + 3] = 255
      }
    }
    const tmp = new OffscreenCanvas(nx, rows)
    tmp.getContext('2d')!.putImageData(img, 0, 0)
    const ext = W.x[nx - 1]!
    const side = Math.min(size.w - 24, (size.h - 40) * (nx / rows))
    const h = side * (rows / nx)
    const x0 = (size.w - side) / 2
    const y0 = (size.h - h) / 2 + 6
    g.imageSmoothingEnabled = true
    g.drawImage(tmp, x0, y0, side, h)
    const toX = (x: number) => x0 + ((x + ext) / (2 * ext)) * side
    const toY = (y: number) => y0 + h / 2 - (y / ext) * (h / 2)
    // Nominal wall at r = R.
    g.strokeStyle = 'rgba(235,231,222,0.35)'
    g.setLineDash([4, 4])
    g.beginPath()
    g.ellipse(toX(0), toY(0), side / (2 * ext), h / (2 * ext), 0, 0, Math.PI * 2)
    g.stroke()
    g.setLineDash([])
    if (W.horizon) {
      g.strokeStyle = INK.slow
      g.lineWidth = 2
      for (const hx of W.horizon) {
        g.beginPath()
        g.arc(toX(hx), toY(0), 6, 0, Math.PI * 2)
        g.stroke()
      }
      g.lineWidth = 1
    }
    g.fillStyle = INK.gold
    g.beginPath()
    g.moveTo(toX(0.18), toY(0))
    g.lineTo(toX(-0.1), toY(0.08))
    g.lineTo(toX(-0.1), toY(-0.08))
    g.closePath()
    g.fill()
    g.fillStyle = INK.muted
    g.font = `11px ${MONO}`
    g.textAlign = 'left'
    g.fillText(`−${fix(ext, 1)} R`, x0, y0 + h + 14)
    g.textAlign = 'right'
    g.fillText(`+${fix(ext, 1)} R  →`, x0 + side, y0 + h + 14)
  })
  return (
    <div className="stage" ref={ref} style={{ height: 300 }} role="img" aria-label="Slice through the bubble along the line of flight">
      <canvas ref={canvas} />
      <div className="stage-tl">
        <span>Slice through the line of flight</span>
        <span className="muted">dashed: r = R{W?.horizon ? '; circles: the horizon, where the bubble outruns light' : ''}</span>
      </div>
    </div>
  )
}

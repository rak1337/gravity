import { useEffect, useMemo, useRef } from 'react'
import type { Body } from '@gravity/engine'
import { fit, useEngine, useFrame, useLatest, usePersist, useSize, reducedMotion } from '../lib/hooks.ts'
import { duration, fix, length, sci, signed, speed } from '../lib/format.ts'
import { LabHead, Notes, Problem, Readout, Readouts, Section, Seg, Select, Slider, Tag, Tex } from '../lib/ui.tsx'
import { Plot } from '../lib/Plot.tsx'
import { INK, ember, rgb } from '../lib/color.ts'

type Motion = 'static' | 'circular' | 'freefall' | 'moving'

/** Rate of a static clock inside (uniform density) or outside a body, in units of r_s. */
function staticRate(r: number, R: number) {
  if (r >= R) return Math.sqrt(Math.max(0, 1 - 1 / r))
  // Interior Schwarzschild solution: 3/2 √(1 − rs/R) − 1/2 √(1 − rs r²/R³)
  return 1.5 * Math.sqrt(1 - 1 / R) - 0.5 * Math.sqrt(1 - (r * r) / (R * R * R))
}

/** Height of Flamm's embedding surface, exterior and uniform-density interior, in units of r_s. */
function embedding(R: number, rOut: number, n: number) {
  const r: number[] = []
  const z: number[] = []
  const r0 = R > 1 ? 0 : 1
  let acc = 0
  let prev = r0
  for (let i = 0; i <= n; i++) {
    // denser sampling near the inner edge
    const u = i / n
    const x = r0 + (rOut - r0) * u * u
    if (i) {
      const mid = 0.5 * (x + prev)
      const slope = mid >= R ? Math.sqrt(1 / (mid - 1)) : Math.sqrt((mid * mid) / (R * R * R) / (1 - (mid * mid) / (R * R * R)))
      acc += slope * (x - prev)
    }
    r.push(x)
    z.push(acc)
    prev = x
  }
  return { r, z }
}

export default function Gravity() {
  const bodies = useEngine('bodies', {})
  const [id, setId] = usePersist('grav.body', 'ns-canonical')
  const [rr, setRr] = usePersist('grav.r', 3)
  const [motion, setMotion] = usePersist<Motion>('grav.motion', 'static')
  const [v, setV] = usePersist('grav.v', 1e7)
  const body = bodies.data?.find((b) => b.id === id)
  const surface = body ? Math.max(1, body.radius_m / body.rs_m) : 1
  const rMin = body?.horizon_m ? 1.0001 : surface
  const r = Math.max(rMin, rr)
  const rate = useEngine('clock.rate', body ? { body: id, r_over_rs: r, motion, speed_mps: motion === 'moving' ? v : undefined } : null)
  const profile = useEngine('clock.profile', body ? { body: id, n: 300, from_r_over_rs: rMin * 1.0000001, to_r_over_rs: Math.max(rMin * 1e4, 1e3) } : null)
  const nested = useEngine('clock.nested', body && !body.horizon_m ? { body: id, altitude_m: Math.max(0, (r - surface) * body.rs_m) } : null)
  const C = rate.data

  return (
    <div className="lab">
      <LabHead
        kicker="Gravitational time dilation"
        title="Clocks deep in a well run slow"
        lede={
          <>
            Space around a mass is curved, and a clock lower in the well ticks slower than one above it. The funnel is
            Flamm&rsquo;s embedding of that curved space, coloured by how fast a clock held still there runs. Pick a
            body, place a clock, and choose whether it hovers, orbits or falls.
          </>
        }
      />
      <div className="split wide">
        <Funnel body={body} r={r} motion={motion} />
        <div className="panel">
          <h4>Clock</h4>
          <Select label="Body" value={id} onChange={setId} options={(bodies.data ?? []).map((b) => [b.id, `${b.name} (${b.kind})`] as const)} />
          {body && (
            <p className="small muted" style={{ margin: 0 }}>
              {body.note} Mass {sci(body.mass_solar, 3)} M☉, radius {length(body.radius_m)}, r<sub>s</sub> = {length(body.rs_m)}.
            </p>
          )}
          <Slider
            label="Distance from centre (r / rₛ)"
            value={r}
            min={rMin}
            max={Math.max(rMin * 1e6, 1e4)}
            log
            onChange={setRr}
            format={(x) => (body ? `${sci(x, 4)}, or ${length(x * body.rs_m)}` : sci(x, 4))}
          />
          <div className="chips">
            {body && !body.horizon_m && (
              <button type="button" className="chip" onClick={() => setRr(surface)}>
                surface
              </button>
            )}
            {rMin < 1.5 && <button type="button" className="chip" onClick={() => setRr(1.5)}>
              photon sphere 1.5 rₛ
            </button>}
            {rMin < 3 && <button type="button" className="chip" onClick={() => setRr(3)}>
              ISCO 3 rₛ
            </button>}
          </div>
          <Seg
            label="Motion"
            value={motion}
            onChange={setMotion}
            options={[
              ['static', 'Hovering'],
              ['circular', 'Orbiting'],
              ['freefall', 'Falling in'],
              ['moving', 'Custom speed'],
            ]}
          />
          {motion === 'moving' && <Slider label="Local speed" value={v} min={1} max={2.99e8} log onChange={setV} format={speed} />}
          <Problem error={rate.error} />
          {C && (
            <>
              <div>
                <div className="muted small">
                  dτ/dt against a distant clock <Tag kind={C.kind} />
                </div>
                <div className="big-num" style={{ color: 'var(--slow)' }}>
                  {C.offset < 1e-4 ? `1 − ${sci(C.offset, 4)}` : fix(C.rate, 6)}
                </div>
              </div>
              <Readouts>
                <Readout label="Loses per day" value={duration(-C.per_day_s)} tone="slow" />
                <Readout label="Gravity alone" value={C.gravity_only.offset < 1e-4 ? sci(C.gravity_only.offset, 4) : fix(C.gravity_only.rate, 6)} sub={C.gravity_only.offset < 1e-4 ? 'fractional offset' : 'dτ/dt'} tone="light" />
                <Readout label="Local speed" value={C.local_beta ? speed(C.local_beta * 299792458) : '0'} sub={`escape ${speed(C.escape_beta * 299792458)}`} />
                <Readout label="Local gravity" value={`${sci(C.g_local, 4)} m/s²`} sub={`${sci(C.g_local / 9.80665, 3)} g`} />
                <Readout label="Newtonian estimate" value={sci(C.weak_field_estimate, 4)} sub={`GM/rc² ${C.offset > 0 ? `· off by ${sci(Math.abs(C.weak_field_estimate / C.gravity_only.offset - 1), 2)}` : ''}`} />
                {C.rate < 0.5 && <Readout label="1 hour here" value={duration(3600 / C.rate)} sub="passes far away" tone="gold" />}
              </Readouts>
              <p className="small muted" style={{ margin: 0 }}>
                {C.model}
              </p>
            </>
          )}
        </div>
      </div>

      <div className="cols-2">
        <Section title="Clock rate with distance">
          {profile.data && (
            <Plot
              name={`profile-${id}`}
              series={[
                { label: 'hovering', x: profile.data.r_over_rs, y: profile.data.static_offset, color: INK.grav, width: 2 },
                { label: 'circular orbit', x: profile.data.r_over_rs, y: profile.data.circular_offset, color: INK.gold, width: 2, dash: [5, 4] },
              ]}
              xScale="log"
              yScale="log"
              xLabel="r / rₛ"
              yLabel="1 − dτ/dt"
              points={C ? [{ x: r, y: Math.max(C.offset, 1e-300), color: INK.ink, label: 'clock' }] : []}
              height={300}
            />
          )}
        </Section>
        <Section title="Every potential the clock sits in" aside={<Tag kind={nested.data?.kind} />}>
          {body?.horizon_m ? (
            <p>Black holes are not given host systems here; see the Black holes lab for spin and orbits.</p>
          ) : (
            nested.data && <Budget terms={nested.data.terms} total={nested.data.ln_rate} />
          )}
          <Problem error={nested.error} />
        </Section>
      </div>
      <Notes>
        <Tex block>{String.raw`\frac{d\tau}{dt}\Big|_{\text{hover}} = \sqrt{1-\frac{r_s}{r}},\quad \frac{d\tau}{dt}\Big|_{\text{orbit}} = \sqrt{1-\frac{3r_s}{2r}},\quad \frac{d\tau}{dt}\Big|_{\text{fall}} = 1-\frac{r_s}{r},\quad z_{\text{Flamm}} = 2\sqrt{r_s(r-r_s)}`}</Tex>
        <p>
          Outside a non-rotating, spherical body the Schwarzschild metric is exact whatever the body is made of.
          Inside, the funnel and colours use the uniform-density interior solution, which is a teaching model. Planets
          and stars in the solar system are also embedded in the Sun&rsquo;s and the Galaxy&rsquo;s potentials; the
          budget on the right adds those weak-field terms.
        </p>
      </Notes>
    </div>
  )
}

function Budget({ terms, total }: { terms: { label: string; value: number }[]; total: number }) {
  const max = Math.max(...terms.map((t) => Math.abs(t.value)))
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      {terms.map((t) => (
        <div key={t.label} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', gap: 4 }}>
          <span className="small">{t.label}</span>
          <span className="mono small" style={{ color: /motion/i.test(t.label) ? INK.fast : INK.grav }}>
            {signed(t.value, 3)}
          </span>
          <span style={{ gridColumn: '1 / -1', height: 6, background: 'var(--line)', borderRadius: 3, overflow: 'hidden' }}>
            <i style={{ display: 'block', height: '100%', width: `${(Math.abs(t.value) / max) * 100}%`, background: /motion/i.test(t.label) ? INK.fast : INK.grav }} />
          </span>
        </div>
      ))}
      <div className="row small" style={{ justifyContent: 'space-between', borderTop: '1px solid var(--line)', paddingTop: 8 }}>
        <span>Total ln(dτ/dt) against a clock at rest far from the Galaxy</span>
        <b className="mono">{signed(total, 4)}</b>
      </div>
      <p className="small muted">That is {duration(-total * 365.25 * 86400)} lost per year: almost all of it to the Sun and the Galaxy, which no Earth-bound comparison can see.</p>
    </div>
  )
}

function Funnel({ body, r, motion }: { body: Body | undefined; r: number; motion: Motion }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const spin = useRef(0.6)
  const drag = useRef<number | null>(null)
  const R = body ? Math.max(1, body.radius_m / body.rs_m) : 1
  const isHole = !!body?.horizon_m
  const inner = isHole ? 1 : R
  const rOut = inner * 9
  const shape = useMemo(() => embedding(isHole ? 1 : R, rOut, 220), [R, rOut, isHole])
  const st = useLatest({ r, motion, shape, R, isHole, rOut, size })
  const still = reducedMotion()
  useFrame((t, dt) => {
    const c = canvas.current
    const { r, motion, shape, R, isHole, rOut, size } = st.current
    if (!c || !size.w) return
    if (drag.current === null && !still) spin.current += dt * 0.08
    const W = size.w
    const H = size.h
    const g = fit(c, W, H)
    g.clearRect(0, 0, W, H)
    const cx = W / 2
    const cy = H * 0.36
    const S = Math.min(W * 0.46, H * 0.9) / rOut
    const tilt = 0.42
    const zTop = shape.z[shape.z.length - 1]!
    const zIn = shape.z[0]!
    const depthNat = zTop - zIn
    const want = rOut * 0.55
    const E = depthNat > 0 ? Math.min(want / depthNat, 1e12) : 1
    const ex = Math.max(1, E)
    const proj = (rad: number, ang: number, z: number) => {
      const x = rad * Math.cos(ang + spin.current)
      const y = rad * Math.sin(ang + spin.current)
      const depth = (zTop - z) * ex
      return [cx + S * x, cy + S * (y * Math.sin(tilt) + depth * Math.cos(tilt))] as const
    }
    const zAt = (rad: number) => {
      const i = Math.min(shape.r.length - 1, Math.max(0, shape.r.findIndex((q) => q >= rad)))
      return shape.z[i]!
    }
    const offOut = 1 - staticRate(rOut, R)
    const offIn = isHole ? 1 : 1 - staticRate(0, R)
    const colour = (rad: number) => {
      const off = isHole && rad <= 1 ? 1 : 1 - staticRate(rad, R)
      const u = (Math.log(off) - Math.log(offOut)) / (Math.log(offIn) - Math.log(offOut) || 1)
      return ember(0.08 + 0.92 * Math.min(1, Math.max(0, u)))
    }
    // rings
    const rings = 26
    for (let k = rings; k >= 0; k--) {
      const idx = Math.round((k / rings) * (shape.r.length - 1))
      const rad = shape.r[idx]!
      const z = shape.z[idx]!
      if (rad < 1e-9) continue
      g.strokeStyle = rgb(colour(rad), k % 5 === 0 ? 0.9 : 0.5)
      g.lineWidth = k % 5 === 0 ? 1.4 : 0.9
      g.beginPath()
      for (let j = 0; j <= 96; j++) {
        const [x, y] = proj(rad, (j / 96) * Math.PI * 2, z)
        if (j) g.lineTo(x, y)
        else g.moveTo(x, y)
      }
      g.stroke()
    }
    // spokes
    for (let j = 0; j < 32; j++) {
      const ang = (j / 32) * Math.PI * 2
      g.beginPath()
      for (let i = 0; i < shape.r.length; i += 4) {
        const [x, y] = proj(shape.r[i]!, ang, shape.z[i]!)
        if (i) g.lineTo(x, y)
        else g.moveTo(x, y)
      }
      const gr = g.createLinearGradient(...proj(rOut, ang, zTop), ...proj(shape.r[0]!, ang, shape.z[0]!))
      gr.addColorStop(0, rgb(colour(rOut), 0.25))
      gr.addColorStop(1, rgb(colour(shape.r[0]! + 1e-6), 0.7))
      g.strokeStyle = gr
      g.lineWidth = 0.8
      g.stroke()
    }
    // horizon throat or body surface
    if (isHole) {
      const [, y0] = proj(1, -Math.PI / 2 - spin.current, zIn)
      const [, y1] = proj(1, Math.PI / 2 - spin.current, zIn)
      const [hx] = proj(0, 0, zIn)
      const rx = S * 1
      const ry = Math.abs(y1 - y0) / 2
      g.fillStyle = '#000'
      g.beginPath()
      g.ellipse(hx, (y0 + y1) / 2, rx, Math.max(1, ry), 0, 0, Math.PI * 2)
      g.fill()
      g.strokeStyle = rgb(ember(1), 0.9)
      g.lineWidth = 1.5
      g.stroke()
    } else {
      const zR = zAt(R)
      g.setLineDash([3, 4])
      g.strokeStyle = '#ffffffa0'
      g.lineWidth = 1.2
      g.beginPath()
      for (let j = 0; j <= 96; j++) {
        const [x, y] = proj(R, (j / 96) * Math.PI * 2, zR)
        if (j) g.lineTo(x, y)
        else g.moveTo(x, y)
      }
      g.stroke()
      g.setLineDash([])
    }
    // the clock
    const shown = Math.min(r, rOut)
    const zc = zAt(shown)
    const ang = motion === 'circular' ? t * 0.9 : motion === 'freefall' ? 0 : -0.5
    if (motion === 'circular') {
      g.strokeStyle = '#ffb02055'
      g.lineWidth = 1
      g.beginPath()
      for (let j = 0; j <= 96; j++) {
        const [x, y] = proj(shown, (j / 96) * Math.PI * 2, zc)
        if (j) g.lineTo(x, y)
        else g.moveTo(x, y)
      }
      g.stroke()
    }
    const [x, y] = proj(shown, ang - spin.current + 0.6, zc)
    const glow = g.createRadialGradient(x, y, 0, x, y, 18)
    glow.addColorStop(0, '#ffb020cc')
    glow.addColorStop(1, '#ffb02000')
    g.fillStyle = glow
    g.beginPath()
    g.arc(x, y, 18, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = '#fff'
    g.beginPath()
    g.arc(x, y, 3.5, 0, Math.PI * 2)
    g.fill()
    // a ticking hand: angle advances at the clock's own rate
    const rate = staticRate(r, R)
    const hand = (t * rate * 2) % (Math.PI * 2)
    g.strokeStyle = INK.gold
    g.lineWidth = 1.5
    g.beginPath()
    g.arc(x, y, 9, 0, Math.PI * 2)
    g.moveTo(x, y)
    g.lineTo(x + 7 * Math.sin(hand), y - 7 * Math.cos(hand))
    g.stroke()
    if (r > rOut) {
      g.fillStyle = INK.muted
      g.font = '11px "Literata Variable", Georgia, serif'
      g.textAlign = 'left'
      g.fillText('clock is farther out →', x + 14, y + 4)
    }
    // far-away reference clock
    const fx = W - 40
    const fy = 40
    const fh = t * 2 % (Math.PI * 2)
    g.strokeStyle = INK.ink
    g.beginPath()
    g.arc(fx, fy, 14, 0, Math.PI * 2)
    g.moveTo(fx, fy)
    g.lineTo(fx + 11 * Math.sin(fh), fy - 11 * Math.cos(fh))
    g.stroke()
    g.fillStyle = INK.muted
    g.textAlign = 'right'
    g.font = 'italic 11px \"Literata Variable\", Georgia, serif'
    g.fillText('far away', fx - 20, fy + 4)
    // depth note
    g.textAlign = 'left'
    if (ex > 1.5) g.fillText(`depth exaggerated ×${sci(ex, 2)}`, 12, H - 12)
  })
  return (
    <div
      className="stage"
      ref={ref}
      style={{ height: 'min(85vw, 520px)', cursor: 'grab', touchAction: 'pan-y' }}
      role="img"
      aria-label={`Embedding diagram of space around ${body?.name ?? 'the body'}, coloured by clock rate`}
      onPointerDown={(e) => {
        drag.current = e.clientX
        ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        if (drag.current === null) return
        spin.current += (e.clientX - drag.current) * 0.01
        drag.current = e.clientX
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
    >
      <canvas ref={canvas} />
      <div className="stage-tl">
        <span>{body?.name ?? '…'}: curved space, seen from the side</span>
        <span className="muted">Drag to turn. Colour shows how slowly a hovering clock runs</span>
      </div>
      <Legend />
    </div>
  )
}

function Legend() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const g = fit(c, 120, 8)
    for (let i = 0; i < 120; i++) {
      g.fillStyle = rgb(ember(0.08 + (0.92 * i) / 119))
      g.fillRect(i, 0, 1, 8)
    }
  }, [])
  return (
    <div className="stage-cap" style={{ justifyContent: 'flex-end', alignItems: 'center' }}>
      <span>faster</span>
      <canvas ref={ref} style={{ width: 120, height: 8, borderRadius: 4 }} />
      <span>slower</span>
    </div>
  )
}

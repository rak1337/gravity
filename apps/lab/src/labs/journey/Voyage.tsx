import { useRef } from 'react'
import { fit, reducedMotion, useFrame, useLatest, useSize } from '../../lib/hooks.ts'
import { fix, nines, sci } from '../../lib/format.ts'
import { INK } from '../../lib/color.ts'
import { Problem, Tag } from '../../lib/ui.tsx'
import type { EngineErrorShape } from '@gravity/engine'
import { lerp, niceStep, sample, type Rocket, type Sample } from './track.ts'

// The journey as the eye would follow it: Earth on the left, the destination on the right, the ship
// between them on the engine's worldline. Light pulses leave Earth once per Earth interval and leave
// the ship once per the same interval of the ship's own clock, all moving at c; their bunching and
// stretching is the Doppler effect, and the count the ship has caught is what the crew has seen.

const years = (y: number) => (Math.abs(y) >= 1e4 ? `${sci(y, 3)} yr` : `${fix(y, Math.abs(y) < 10 ? 2 : 1)} yr`)

const STARS = Array.from({ length: 260 }, (_, i) => {
  const a = Math.sin(i * 91.7) * 43758.5453
  const b = Math.sin(i * 12.3) * 24634.6345
  const u = a - Math.floor(a)
  const v = b - Math.floor(b)
  return { x: u, y: v, z: 0.2 + 0.8 * ((u * 31 + v * 17) % 1), m: ((u * 7 + v * 13) % 1) ** 2 }
})

interface Props {
  r: Rocket | null
  at: Sample | null
  error: EngineErrorShape | null
  place: string
  trips: [string, number][]
  dist: number
  setDist: (d: number) => void
  p: number
  setP: (p: number) => void
  playing: boolean
  setPlaying: (v: boolean) => void
}

export function Voyage(props: Props) {
  const { r, at, error, place, trips, dist, setDist, p, setP, playing, setPlaying } = props
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const drift = useRef(0)
  const still = reducedMotion()
  const live = useLatest({ r, p, size, place })

  useFrame((time, dt) => {
    const cv = canvas.current
    const { r, p, size, place } = live.current
    if (!cv || !size.w) return
    const W = size.w
    const H = size.h
    const g = fit(cv, W, H)
    g.fillStyle = '#020306'
    g.fillRect(0, 0, W, H)
    const now = r ? sample(r, p * r.earth_time_yr) : null

    // stars slide past faster the faster the ship goes, for the eye only
    if (now && !still) drift.current += dt * 0.08 * Math.sign(now.b || 0) * Math.min(1, now.beta * 1.5)
    for (const s of STARS) {
      const x = (((s.x - drift.current * s.z) % 1) + 1) % 1
      g.fillStyle = `rgba(220,228,255,${0.12 + 0.6 * s.m * s.z})`
      const k = 0.5 + 1.4 * s.m * s.z
      const streak = now ? Math.min(40, Math.max(0, now.beta - 0.3) * 36 * s.z) : 0
      g.fillRect(x * W - (now && now.b > 0 ? streak : 0), s.y * H, k + streak, k)
    }

    const mobile = W < 600
    const xL = W * (mobile ? 0.12 : 0.1)
    const xR = W * (mobile ? 0.88 : 0.9)
    const y0 = H * (mobile ? 0.42 : 0.46)
    // the lane between the two worlds
    const lane = g.createLinearGradient(xL, 0, xR, 0)
    lane.addColorStop(0, 'rgba(112,210,232,0.35)')
    lane.addColorStop(1, 'rgba(255,176,32,0.35)')
    g.strokeStyle = lane
    g.setLineDash([2, 6])
    g.beginPath()
    g.moveTo(xL, y0)
    g.lineTo(xR, y0)
    g.stroke()
    g.setLineDash([])

    // destination: a warm star
    const glow = (x: number, y: number, rad: number, c0: string, c1: string) => {
      const gr = g.createRadialGradient(x, y, 0, x, y, rad)
      gr.addColorStop(0, c0)
      gr.addColorStop(1, c1)
      g.fillStyle = gr
      g.beginPath()
      g.arc(x, y, rad, 0, Math.PI * 2)
      g.fill()
    }
    const tw = still ? 1 : 1 + 0.06 * Math.sin(time * 2.1)
    glow(xR, y0, 46 * tw, 'rgba(255,214,150,0.55)', 'rgba(255,170,90,0)')
    glow(xR, y0, 9, '#fffaf0', 'rgba(255,230,190,0.2)')
    // Earth
    glow(xL, y0, 34, 'rgba(90,160,255,0.35)', 'rgba(90,160,255,0)')
    const eg = g.createRadialGradient(xL - 4, y0 - 4, 1, xL, y0, 11)
    eg.addColorStop(0, '#bfe0ff')
    eg.addColorStop(0.5, '#3d7fd6')
    eg.addColorStop(1, '#0d2449')
    g.fillStyle = eg
    g.beginPath()
    g.arc(xL, y0, 11, 0, Math.PI * 2)
    g.fill()

    g.font = 'italic 12px \"Literata Variable\", Georgia, serif'
    g.textAlign = 'center'
    g.fillStyle = INK.ink
    g.fillText('Earth', xL, y0 + 34)
    g.fillText(place, xR, y0 + 34)
    if (!r || !now) return

    const T = r.earth_time_yr
    const X = Math.max(...r.x) || 1
    const s = (xR - xL) / X
    const sx = (x: number) => xL + x * s
    const step = niceStep(T, 18)
    const reach = Math.min(H * 0.32, 90)

    const ripple = (cx: number, rad: number, dir: 1 | -1, color: string, alpha: number) => {
      if (rad <= 0) return
      const a = Math.asin(Math.min(1, reach / rad))
      const base = dir > 0 ? 0 : Math.PI
      g.strokeStyle = color
      g.globalAlpha = alpha
      g.lineWidth = 1.6
      g.beginPath()
      g.arc(cx, y0, rad, base - a, base + a)
      g.stroke()
      g.globalAlpha = 1
      g.lineWidth = 1
    }

    // Earth's pulses: one per `step` of Earth time, heading out at c
    let seen = 0
    for (let k = 0; k * step <= now.t; k++) {
      const age = now.t - k * step
      const caught = age >= now.x // has already passed the ship
      if (caught) seen = k + 1
      if (age > X * 1.3) continue
      ripple(xL, age * s, 1, INK.light, caught ? 0.3 : 0.85)
    }
    // the ship's pulses: one per `step` of its own clock, heading home at c
    for (let k = 1; k * step <= now.tau; k++) {
      const te = lerp(r.tau, r.t, k * step)
      const xe = lerp(r.t, r.x, te)
      const rad = (now.t - te) * s
      if (rad > xe * s + 2) continue // already home
      ripple(sx(xe), rad, -1, INK.gold, 0.7)
    }

    // the ship's track so far
    g.strokeStyle = 'rgba(255,176,32,0.55)'
    g.lineWidth = 2
    g.beginPath()
    g.moveTo(sx(0), y0)
    g.lineTo(sx(Math.max(...r.x.filter((_, i) => r.t[i]! <= now.t), 0)), y0)
    g.stroke()
    g.lineWidth = 1

    // the ship: it points along its thrust, and the flame runs the other way
    const e = T * 2e-3
    const db = lerp(r.t, r.beta, Math.min(T, now.t + e)) - lerp(r.t, r.beta, Math.max(0, now.t - e))
    const firing = Math.abs(db) > 1e-9 && now.t > 0 && now.t < T
    const face = firing ? Math.sign(db) : Math.sign(now.b || 1)
    const px = sx(now.x)
    glow(px, y0, 26, 'rgba(255,176,32,0.45)', 'rgba(255,176,32,0)')
    if (firing) {
      const len = 26 + (still ? 0 : 5 * Math.sin(time * 31))
      const fl = g.createLinearGradient(px, y0, px - face * len, y0)
      fl.addColorStop(0, 'rgba(255,240,210,0.95)')
      fl.addColorStop(0.35, 'rgba(255,150,80,0.7)')
      fl.addColorStop(1, 'rgba(255,90,60,0)')
      g.fillStyle = fl
      g.beginPath()
      g.moveTo(px - face * 5, y0 - 3.5)
      g.quadraticCurveTo(px - face * len * 0.6, y0, px - face * len, y0)
      g.quadraticCurveTo(px - face * len * 0.6, y0, px - face * 5, y0 + 3.5)
      g.fill()
    }
    g.fillStyle = '#fff4e2'
    g.beginPath()
    g.moveTo(px + face * 9, y0)
    g.lineTo(px - face * 6, y0 - 5)
    g.lineTo(px - face * 3, y0)
    g.lineTo(px - face * 6, y0 + 5)
    g.closePath()
    g.fill()

    // tally under the ship
    g.font = '11px "Literata Variable", Georgia, serif'
    g.fillStyle = INK.light
    g.textAlign = 'center'
    g.fillText(`${seen} Earth pulse${seen === 1 ? '' : 's'} received`, Math.max(80, Math.min(W - 80, px)), y0 - 22)
  })

  const phase = (() => {
    if (!r || !at) return ''
    let acc = 0
    for (const ph of r.phases) {
      acc += ph.earth_yr
      if (at.t <= acc + 1e-12) return ph.phase
    }
    return 'home'
  })()
  const T = r?.earth_time_yr ?? 1
  const step = r ? niceStep(T, 18) : 0

  return (
    <section className="observatory" aria-label="The journey, with light pulses from Earth and from the ship">
      <div className="obs-bar">
        <div className="scene-tabs" role="group" aria-label="Destination" style={{ maxWidth: '100%', minWidth: 0, overflowX: 'auto' }}>
          {trips.map(([n, d]) => (
            <button key={n} type="button" className="scene-tab" aria-pressed={Math.abs(d / dist - 1) < 1e-3} onClick={() => setDist(d)}>
              {n}
            </button>
          ))}
        </div>
        <button type="button" className="btn primary" onClick={() => setPlaying(!playing)}>
          {playing ? 'Pause' : 'Play'}
        </button>
      </div>
      <div
        className="stage obs-stage"
        ref={ref}
        style={{ height: 'min(62vh, 540px)', cursor: 'default' }}
        role="img"
        aria-label={`A ship flying from Earth to ${place}${at ? `, ${years(at.t)} into the trip by Earth's clock and ${years(at.tau)} by the ship's` : ''}`}
      >
        <canvas ref={canvas} />
        <div className="stage-tl voy-tl">
          <span>Earth to {place}, distance to scale, light moves at c</span>
          <span className="muted">
            <i style={{ color: INK.light }}>)</i> a pulse from Earth every {step ? years(step) : '…'} of Earth time ·{' '}
            <i style={{ color: INK.gold }}>(</i> one from the ship every {step ? years(step) : '…'} of ship time
          </span>
        </div>
        {at && r && (
          <>
            <div className="hud" aria-live="off">
              {`${phase}\nspeed ${at.beta > 0.999 ? nines(1 - at.beta) : `${fix(at.beta, 4)} c`}\nγ ${sci(at.gamma, 4)}`}
            </div>
            <div className="voy-clocks">
              <div>
                <span className="muted small">Earth has aged</span>
                <b>{years(at.t)}</b>
                <i style={{ width: `${(100 * at.t) / T}%`, background: INK.ink }} />
              </div>
              <div>
                <span className="muted small">
                  The crew has aged <Tag kind={r.kind} />
                </span>
                <b style={{ color: INK.gold }}>{years(at.tau)}</b>
                <i style={{ width: `${(100 * at.tau) / T}%`, background: INK.gold }} />
              </div>
            </div>
          </>
        )}
        <Problem error={error} />
      </div>
      <div className="flight-toggles" style={{ alignItems: 'center' }}>
        <input
          type="range"
          min={0}
          max={1000}
          value={Math.round(p * 1000)}
          onChange={(e) => {
            setPlaying(false)
            setP(Number(e.target.value) / 1000)
          }}
          style={{ flex: 1, minWidth: 160, '--u': `${p * 100}%` } as React.CSSProperties}
          aria-label="Position along the journey (Earth time)"
        />
        <span className="small muted">Earth time {at ? `${years(at.t)} of ${years(T)}` : ''}</span>
      </div>
    </section>
  )
}

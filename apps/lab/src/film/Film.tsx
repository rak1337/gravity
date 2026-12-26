// The film: about five and a half minutes through the ideas behind the labs, scored and narrated,
// flying through one continuous sky. The pictures are illustration; every number on screen comes
// from the engine and says which model produced it and how (exact, 1PN, numerical).
import './film.css'
import { type PointerEvent as ReactPointerEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { fit, reducedMotion, useFrame } from '../lib/hooks.ts'
import { BEAT, Score } from './score.ts'
import { takeAudio } from './unlock.ts'
import { ARRIVAL, BETA, CHAPTERS, type Chapter, LENGTH, type Reading, chapterAt, readings } from './script.ts'
import { type Scene, Voyage, mix } from './voyage.ts'

type Phase = 'playing' | 'ended'

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const smooth = (a: number, b: number, x: number) => {
  const u = clamp((x - a) / (b - a))
  return u * u * (3 - 2 * u)
}

function sceneAt(t: number, still: boolean): { scene: Scene; c: Chapter; local: number } {
  const c = chapterAt(t)
  const i = CHAPTERS.indexOf(c)
  const len = c.end - c.start
  const local = clamp(t - c.start, 0, len)
  let scene = c.scene(local / len)
  if (i > 0) scene = mix(CHAPTERS[i - 1]!.scene(1), scene, smooth(0, 7, local))
  if (still) scene = { ...scene, warp: 0, roll: 0, speed: Math.min(scene.speed, 0.05) }
  return { scene, c, local }
}

function lineAt(c: Chapter, t: number) {
  const l = c.lines.find((x) => t >= x.at - 1.4 && t < x.until + 1.4)
  if (!l) return null
  return { text: l.text, alpha: smooth(l.at - 1.4, l.at + 0.4, t) * (1 - smooth(l.until - 0.4, l.until + 1.4, t)) }
}

const startAt = () => {
  const m = /[?&]t=([\d.]+)/.exec(location.hash)
  return m ? clamp(Number(m[1]), 0, LENGTH - 1) : null
}

export default function Film({ onLeave }: { onLeave: () => void }) {
  const root = useRef<HTMLDivElement>(null)
  const sky = useRef<HTMLCanvasElement>(null)
  const ink = useRef<HTMLCanvasElement>(null)
  const lineEl = useRef<HTMLParagraphElement>(null)
  const readEl = useRef<HTMLSpanElement>(null)
  const srcEl = useRef<HTMLSpanElement>(null)
  const readBox = useRef<HTMLDivElement>(null)
  const fillEl = useRef<HTMLDivElement>(null)
  const cardEl = useRef<HTMLDivElement>(null)
  const voyage = useRef<Voyage | null>(null)
  const score = useRef<Score | null>(null)
  const data = useRef<Record<string, Reading>>({})
  const T = useRef(startAt() ?? 0)
  const idle = useRef(0)
  const shown = useRef({ line: '', read: '', chapter: '' })
  const [phase, setPhase] = useState<Phase>('playing')
  const [paused, setPaused] = useState(false)
  const [muted, setMuted] = useState(false)
  const [chapter, setChapter] = useState(() => chapterAt(T.current).id)
  const [noGL, setNoGL] = useState(false)
  const phaseRef = useRef(phase)
  phaseRef.current = phase
  const pausedRef = useRef(paused)
  pausedRef.current = paused

  useEffect(() => {
    try {
      voyage.current = new Voyage(sky.current!)
    } catch {
      setNoGL(true)
    }
    void readings().then((r) => (data.current = r))
    // It plays at once: the click that brought us here already unlocked the sound.
    begin(startAt() ?? 0)
    return () => {
      voyage.current?.dispose()
      voyage.current = null
      score.current?.close()
      score.current = null
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    }
  }, [])

  useEffect(() => {
    const s = score.current
    if (!s) return
    if (paused) void s.suspend()
    else void s.resume()
  }, [paused])
  useEffect(() => {
    const vis = () => {
      const s = score.current
      if (!s) return
      if (document.hidden) void s.suspend()
      else if (!pausedRef.current) void s.resume()
    }
    document.addEventListener('visibilitychange', vis)
    return () => document.removeEventListener('visibilitychange', vis)
  }, [])
  useEffect(() => score.current?.setVolume(muted ? 0 : 0.8), [muted])

  const seek = (to: number) => {
    T.current = clamp(to, 0, LENGTH - 0.05)
    if (phaseRef.current === 'ended') {
      // The end changed the music, so the chapter sets its own mood again.
      shown.current.chapter = ''
      setPhase('playing')
    }
  }

  const begin = (at = T.current) => {
    T.current = at
    setPaused(false)
    if (!score.current) {
      try {
        score.current = new Score(takeAudio())
      } catch {
        score.current = null
      }
    }
    const s = score.current
    if (s) {
      // From the very start, the score's first chord lands as the ship leaves the tunnel.
      void s.start(chapterAt(at).mood, at < 1 ? () => ARRIVAL - T.current : undefined)
      s.setMood(chapterAt(at).mood, 0.5)
      s.setVolume(muted ? 0 : 0.8)
    }
    shown.current.chapter = ''
    setPhase('playing')
    const el = root.current
    if (el && !document.fullscreenElement && el.requestFullscreen) void el.requestFullscreen().catch(() => {})
  }

  const leave = () => {
    score.current?.fade(1)
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    onLeave()
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.('input,textarea,[contenteditable]')) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const i = CHAPTERS.indexOf(chapterAt(T.current))
      if (e.key === ' ') {
        e.preventDefault()
        if (phaseRef.current === 'playing') setPaused((p) => !p)
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        seek(CHAPTERS[Math.min(CHAPTERS.length - 1, i + 1)]!.start + 0.01)
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        const here = T.current - CHAPTERS[i]!.start
        seek(CHAPTERS[here < 3 && i > 0 ? i - 1 : i]!.start + 0.01)
      } else if (e.key === 'm' || e.key === 'M') setMuted((m) => !m)
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [phase])

  useFrame((clock, dt) => {
    const wrap = root.current
    const cv = ink.current
    if (!wrap || !cv) return
    const w = wrap.clientWidth
    const h = wrap.clientHeight
    if (w < 2 || h < 2) return
    const ph = phaseRef.current
    const still = reducedMotion()
    const running = ph === 'playing' && !pausedRef.current
    if (running) {
      T.current = Math.min(LENGTH, T.current + dt)
      if (T.current >= LENGTH) {
        setPhase('ended')
        score.current?.setMood('ambient', 4)
      }
    } else idle.current += dt
    const now = T.current
    const { scene, c, local } = sceneAt(now, still)
    const len = c.end - c.start
    if (ph === 'ended') {
      scene.fade = 0.35
      scene.speed = 0.15
    }

    if (ph === 'playing' && shown.current.chapter !== c.id) {
      shown.current.chapter = c.id
      score.current?.setMood(c.mood)
      setChapter(c.id)
    }

    const look: [number, number] = still ? [0, 0] : [Math.sin(clock * 0.045) * 0.05, Math.cos(clock * 0.033) * 0.035]
    voyage.current?.draw(scene, ph === 'playing' ? now : 30 + idle.current, running || ph !== 'playing' ? dt : 0, look)

    // The overlay for this chapter.
    const g = fit(cv, w, h)
    g.clearRect(0, 0, w, h)
    const a = ph !== 'playing' ? 0 : c.overlay === 'open' ? 1 : smooth(2, 4.5, local) * (1 - smooth(len - 2.5, len - 0.5, local))
    // Cues fire when the picture crosses a moment between the last frame and this one.
    const prev = running ? local - dt : local
    if (a > 0.01) draw(c, { g, w, h, t: local, prev, a, scene, d: data.current, still, fx: score.current, look })

    // The title card, once the sky has opened.
    const card = cardEl.current
    if (card) {
      const k = ph === 'playing' && c.id === 'open' ? smooth(ARRIVAL + 1.2, ARRIVAL + 3.4, local) * (1 - smooth(15.2, 17.4, local)) : 0
      card.style.opacity = k.toFixed(3)
      card.style.filter = still || k > 0.98 || k < 0.01 ? '' : `blur(${((1 - k) * 10).toFixed(2)}px)`
      card.style.letterSpacing = still ? '' : `${(0.02 + (1 - smooth(ARRIVAL + 1.2, 17.4, local)) * 0.1).toFixed(4)}em`
    }

    // Words.
    const el = lineEl.current
    if (el) {
      const said = ph === 'playing' ? lineAt(c, now) : null
      const txt = said?.text ?? ''
      if (txt !== shown.current.line) {
        shown.current.line = txt
        el.textContent = txt
      }
      const al = said?.alpha ?? 0
      el.style.opacity = String(al)
      el.style.filter = still || al > 0.98 ? '' : `blur(${((1 - al) * 8).toFixed(2)}px)`
      el.style.transform = still ? '' : `translateY(${((1 - al) * 6).toFixed(2)}px)`
    }
    const r = ph === 'playing' && c.reading ? data.current[c.reading] : undefined
    const ra = r ? smooth(len * 0.45, len * 0.45 + 2, local) * (1 - smooth(len - 2, len - 0.3, local)) : 0
    if (readEl.current && srcEl.current) {
      const key = r ? r.text : ''
      if (key !== shown.current.read) {
        shown.current.read = key
        readEl.current.textContent = r?.text ?? ''
        srcEl.current.textContent = r?.source ?? ''
      }
    }
    if (readBox.current) readBox.current.style.opacity = String(ra)
    if (fillEl.current) fillEl.current.style.transform = `scaleX(${(T.current / LENGTH).toFixed(5)})`
  })

  const track = useRef<HTMLDivElement>(null)
  const scrub = (e: ReactPointerEvent) => {
    const r = track.current?.getBoundingClientRect()
    if (!r) return
    seek(((e.clientX - r.left) / r.width) * LENGTH)
  }
  const current = CHAPTERS.find((x) => x.id === chapter)!

  return (
    <div
      ref={root}
      className={`film is-${phase}${noGL ? ' no-gl' : ''}`}
      data-paused={paused || undefined}
      // Opened from a link with no click behind it, the browser holds the sound back until the first touch.
      onPointerDown={() => void (paused || score.current?.resume())}
    >
      <canvas ref={sky} className="film-sky" aria-hidden />
      <canvas ref={ink} className="film-ink" aria-hidden />

      <div ref={cardEl} className="film-card" style={{ opacity: 0 }} aria-hidden>
        <h2>Spacetime</h2>
        <p>Space, time, gravity and time dilation</p>
      </div>

      {phase === 'playing' && chapter !== 'open' && (
        <div className="film-title" key={chapter} aria-hidden>
          {current.title}
        </div>
      )}

      <p ref={lineEl} className="film-line" aria-live="polite" />

      <div ref={readBox} className="film-reading" style={{ opacity: 0 }}>
        <span ref={readEl} className="film-read" />
        <span ref={srcEl} className="film-src" />
      </div>

      {phase === 'ended' && (
        <div className="film-gate is-end">
          <h1>Spacetime</h1>
          <div className="film-actions">
            <button type="button" className="film-begin" onClick={() => begin(0)} autoFocus>
              Watch again
            </button>
            <button type="button" className="film-quiet" onClick={leave}>
              Open the labs
            </button>
          </div>
        </div>
      )}

      {(
        <div className="film-thread">
          <button type="button" className="film-icon" onClick={() => phase === 'playing' && setPaused((p) => !p)} aria-label={paused ? 'Play' : 'Pause'} title={paused ? 'Play  Space' : 'Pause  Space'}>
            {paused ? <PlayIcon /> : <PauseIcon />}
          </button>
          <div
            ref={track}
            className="film-track"
            role="slider"
            aria-label="Position"
            aria-valuemin={0}
            aria-valuemax={Math.round(LENGTH)}
            aria-valuenow={Math.round(T.current)}
            aria-valuetext={current.title}
            tabIndex={0}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              scrub(e)
            }}
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) scrub(e)
            }}
          >
            <div className="film-rail">
              <div ref={fillEl} className="film-fill" />
            </div>
            {CHAPTERS.map((ch) => (
              <button
                type="button"
                key={ch.id}
                className="film-mark"
                style={{ left: `${(ch.start / LENGTH) * 100}%` }}
                aria-current={ch.id === chapter || undefined}
                aria-label={ch.title}
                title={ch.title}
                tabIndex={-1}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => seek(ch.start + 0.01)}
              />
            ))}
          </div>
          <button type="button" className="film-icon" onClick={() => setMuted((m) => !m)} aria-label={muted ? 'Sound on' : 'Sound off'} aria-pressed={muted} title="Sound  M">
            {muted ? <MuteIcon /> : <SoundIcon />}
          </button>
          <button type="button" className="film-icon" onClick={leave} aria-label="Leave" title="Leave  Esc">
            <CloseIcon />
          </button>
        </div>
      )}
    </div>
  )
}

interface Ctx {
  g: CanvasRenderingContext2D
  w: number
  h: number
  t: number
  a: number
  scene: Scene
  d: Record<string, Reading>
  still: boolean
  /** The chapter time at the previous frame; equal to `t` while paused, so nothing fires. */
  prev: number
  fx: Score | null
  /** The camera's slow drift, as passed to the shader. */
  look: [number, number]
}

/** True when the moment `x` passed between the previous frame and this one. */
const crossed = ({ prev, t }: Ctx, x: number) => prev < x && t >= x && t - prev < 0.5

const BLUE = '74, 150, 255'
const GOLD = '255, 204, 92'
const PINK = '236, 67, 120'

function draw(c: Chapter, x: Ctx) {
  if (c.overlay === 'open') opening(x)
  else if (c.overlay === 'sheet') sheet(x)
  else if (c.overlay === 'ticks') ticks(x)
  else if (c.overlay === 'clocks') clocks(x)
  else if (c.overlay === 'orbits') orbits(x)
  else if (c.overlay === 'well') well(x)
  else if (c.overlay === 'wave') wave(x)
  else if (c.overlay === 'hole') hole(x)
  else if (c.overlay === 'fall') fall(x)
  else if (c.overlay === 'home') homecoming(x)
}

/** The opening: one point of light in the black that swells as the tunnel takes hold, and a soft flash
 *  as the ship drops out of it. */
function opening({ g, w, h, t, still }: Ctx) {
  const cx = w / 2
  const cy = h / 2
  const m = Math.min(w, h)
  const grow = smooth(0.3, 3, t) * (1 - smooth(5.5, ARRIVAL, t))
  if (grow > 0.01) {
    const pulse = still ? 1 : 1 + Math.sin(t * 2.4) * 0.08
    const r = m * (0.004 + smooth(0.3, ARRIVAL, t) * 0.05) * pulse
    const halo = g.createRadialGradient(cx, cy, 0, cx, cy, r * 9)
    halo.addColorStop(0, `rgba(255, 250, 240, ${0.95 * grow})`)
    halo.addColorStop(0.08, `rgba(220, 232, 255, ${0.5 * grow})`)
    halo.addColorStop(0.35, `rgba(${BLUE}, ${0.12 * grow})`)
    halo.addColorStop(1, `rgba(${BLUE}, 0)`)
    g.fillStyle = halo
    g.fillRect(cx - r * 9, cy - r * 9, r * 18, r * 18)
  }
  const f = smooth(ARRIVAL - 0.35, ARRIVAL, t) * (1 - smooth(ARRIVAL, ARRIVAL + (still ? 0.6 : 2.4), t))
  if (f > 0.005) {
    const R = Math.hypot(w, h) * 0.6
    const flash = g.createRadialGradient(cx, cy, 0, cx, cy, R)
    flash.addColorStop(0, `rgba(255, 252, 245, ${0.85 * f})`)
    flash.addColorStop(0.25, `rgba(200, 220, 255, ${0.35 * f})`)
    flash.addColorStop(1, 'rgba(74, 150, 255, 0)')
    g.fillStyle = flash
    g.fillRect(0, 0, w, h)
    // A thin horizontal flare, the way a lens catches a bright point.
    const fl = g.createLinearGradient(0, 0, w, 0)
    fl.addColorStop(0, 'rgba(74, 150, 255, 0)')
    fl.addColorStop(0.5, `rgba(235, 242, 255, ${0.7 * f})`)
    fl.addColorStop(1, 'rgba(74, 150, 255, 0)')
    g.fillStyle = fl
    g.fillRect(0, cy - 1.5, w, 3)
  }
}

const at = (t: number, a: number, b: number) => smooth(a, b, t)

/** Space as a sheet of light seen from just above. At first a flat, empty stage. A star drops onto it
 *  and the sheet gives way beneath it; ripples run out across it; small bodies nearby are drawn into
 *  orbit; and the threads turn gold as time is woven in. */
function sheet(x: Ctx) {
  const { g, w, h, t, a, still, fx } = x
  const LAND = 11.2
  const hor = h * 0.3
  const f = Math.min(w * 0.9, h * 1.15)
  const cam = 1.2
  // The star: it falls from above, lands, then drifts slowly across.
  const drop = still ? 0 : (1 - at(t, 9.6, LAND)) * 3.2
  const sx = -0.6 + at(t, LAND, 30) * 1.2
  const sz = 9
  const depth = 2.1 * at(t, LAND - 0.25, LAND + 1.6)
  const dip = (X: number, Z: number) => {
    const d2 = (X - sx) ** 2 + (Z - sz) ** 2
    let y = depth / (1 + d2 / 3.2)
    if (!still)
      for (const t0 of [LAND, 15.2, 19.4]) {
        const age = t - t0
        if (age <= 0 || age > 9) continue
        const d = Math.sqrt(d2)
        const front = age * 1.9
        y += 0.3 * Math.exp(-((d - front) ** 2) / 0.9) * Math.sin((d - front) * 3.2) * (1 - age / 9)
      }
    return y
  }
  const P = (X: number, Z: number, lift = 0): [number, number] => [w / 2 + (X / Z) * f, hor + ((cam + dip(X, Z) - lift) / Z) * f]
  const gold = at(t, 20.5, 24)
  const rgb = (k: number) => `${Math.round(143 + (255 - 143) * k)}, ${Math.round(184 + (199 - 184) * k)}, ${Math.round(255 + (107 - 255) * k)}`
  const line = (pts: [number, number][], z0: number, z1: number) => {
    const fog = 1 - Math.min(1, ((z0 + z1) / 2 - 1) / 13)
    g.strokeStyle = `rgba(${rgb(gold)}, ${a * fog * 0.85})`
    g.beginPath()
    pts.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)))
    g.stroke()
  }
  g.lineWidth = w < 640 ? 1 : 1.25
  g.shadowBlur = 0
  // Threads across, near to far.
  for (let i = 0; i < 26; i++) {
    const Z = 1.4 + i * 0.5
    const pts: [number, number][] = []
    for (let X = -10; X <= 10.01; X += 0.25) pts.push(P(X, Z))
    line(pts, Z, Z)
  }
  // Threads running away into the distance, drawn in pieces so they fade with the fog.
  for (let X = -10; X <= 10.01; X += 0.8) {
    for (let k = 0; k < 13; k++) {
      const z0 = 1.4 + k
      const pts: [number, number][] = []
      for (let Z = z0; Z <= z0 + 1.01; Z += 0.1) pts.push(P(X, Z))
      line(pts, z0, z0 + 1)
    }
  }
  // The weave of time: a pulse of gold runs out across the sheet on every beat.
  if (gold > 0.01 && !still) {
    const ring = ((t - 20.5) / BEAT) % 1
    for (let X = -6.4; X <= 6.41; X += 0.8)
      for (let Z = 1.9; Z < 11; Z += 1) {
        const d = Math.hypot(X - sx, Z - sz)
        const k = Math.exp(-(((d / 7 - ring) * 7) ** 2)) * gold * (1 - Z / 12)
        if (k < 0.03) continue
        const [px, py] = P(X, Z)
        glow(g, GOLD, a * k, 8)
        g.beginPath()
        g.arc(px, py, 1.6, 0, Math.PI * 2)
        g.fill()
      }
  }
  // Small bodies near the star, carried round it once the sheet bends.
  const pull = at(t, 13, 29)
  for (let i = 0; i < 3; i++) {
    const r0 = 1.5 + i * 0.7
    const ang = 0.6 + i * 2.1 + (still ? 0 : (t - 12) * (0.5 - i * 0.1) * pull)
    const r = r0 * (1 - pull * 0.35)
    const bx = sx + Math.cos(ang) * r
    const bz = sz + Math.sin(ang) * r * 0.9
    const [px, py] = P(bx, bz, 0.08)
    glow(g, BLUE, a * at(t, 6, 9), 12)
    g.beginPath()
    g.arc(px, py, Math.max(1.5, 14 / bz), 0, Math.PI * 2)
    g.fill()
  }
  // The star itself.
  if (t > 9.4) {
    const [px, py] = P(sx, sz, 0.35 + drop)
    const R = (f / sz) * 0.16
    const k = a * at(t, 9.4, 10.2)
    const halo = g.createRadialGradient(px, py, 0, px, py, R * 5)
    halo.addColorStop(0, `rgba(255, 246, 225, ${k})`)
    halo.addColorStop(0.12, `rgba(${GOLD}, ${0.7 * k})`)
    halo.addColorStop(0.4, `rgba(${GOLD}, ${0.12 * k})`)
    halo.addColorStop(1, `rgba(${GOLD}, 0)`)
    g.fillStyle = halo
    g.fillRect(px - R * 5, py - R * 5, R * 10, R * 10)
  }
  g.shadowBlur = 0
  if (crossed(x, LAND)) fx?.thud(1)
  if (crossed(x, 15.2) || crossed(x, 19.4)) fx?.swell(3.2, 0.8)
  if (crossed(x, 20.5)) fx?.swell(4, 0.6)
}

/** Clocks scattered through the dark. They appear one by one and tick together, each a note; then,
 *  away from home, each keeps its own rate and the ticking scatters into a cascade. */
const CLOCKS: [number, number, number][] = [
  [0.2, 0.3, -0.9],
  [0.38, 0.17, 0.35],
  [0.57, 0.31, -0.4],
  [0.77, 0.2, 0.75],
  [0.86, 0.45, -0.15],
  [0.27, 0.53, 0.6],
  [0.66, 0.55, -0.65],
]
const NOTES = [24, 31, 26, 36, 38, 43, 33]
function ticks(x: Ctx) {
  const { g, w, h, t, prev, a, still, fx } = x
  const m = Math.min(w, h)
  const R = m * (w < 640 ? 0.055 : 0.045)
  // How far each clock's rate has wandered, integrated so the count of ticks only ever grows.
  const spread = (u: number) => 0.004 * u + (u < 18 ? 0 : u < 26 ? (0.32 * (u - 18) ** 2) / 16 : 0.32 * 4 + 0.32 * (u - 26))
  const out = 1 + 0.18 * at(t, 20, 29)
  CLOCKS.forEach(([nx, ny, off], i) => {
    const born = 1.2 + i * 0.85
    const show = at(t, born, born + 0.8)
    if (show < 0.01) return
    const phase = (u: number) => (u - born + off * spread(u)) / BEAT
    const k = phase(t)
    const cx = w / 2 + (nx * w - w / 2) * out
    const cy = h * 0.42 + (ny * h - h * 0.42) * out
    dial(g, cx, cy, R, k, i === 0 ? GOLD : BLUE, a * show, still)
    if (fx && t - prev < 0.5 && k >= 0 && Math.floor(phase(prev)) < Math.floor(k)) fx.tick((nx - 0.5) * 1.4, NOTES[i]!, (0.5 + 0.5 * show) * (t < 20 ? 0.7 : 0.55))
  })
  g.shadowBlur = 0
  if (crossed(x, 20)) fx?.swell(5, 0.7)
}

/** A clock face: a ring that flashes on each tick and a hand that snaps forward one step. `k` is the
 *  number of ticks so far, fractional between ticks. */
function dial(g: CanvasRenderingContext2D, cx: number, cy: number, R: number, k: number, rgb: string, a: number, still: boolean) {
  const n = Math.floor(k)
  const fr = k - n
  const flash = still ? 0 : Math.exp(-fr * 5)
  // A dark face, so the dial reads over a bright disk or a star as well as over the dark.
  g.shadowBlur = 0
  g.fillStyle = `rgba(3, 5, 12, ${a * 0.55})`
  g.beginPath()
  g.arc(cx, cy, R, 0, Math.PI * 2)
  g.fill()
  glow(g, rgb, a * (0.45 + 0.5 * flash), 6 + 14 * flash)
  g.lineWidth = 1.4
  g.beginPath()
  g.arc(cx, cy, R * (1 + flash * 0.06), 0, Math.PI * 2)
  g.stroke()
  const snap = still ? 0 : Math.min(1, fr / 0.12)
  const ang = ((n + 1 - (1 - snap) ** 3) / 12) * Math.PI * 2 - Math.PI / 2
  g.lineWidth = 1.8
  g.beginPath()
  g.moveTo(cx, cy)
  g.lineTo(cx + Math.cos(ang) * R * 0.78, cy + Math.sin(ang) * R * 0.78)
  g.stroke()
  g.beginPath()
  g.arc(cx, cy, 2, 0, Math.PI * 2)
  g.fill()
}

/** Ticks counted from `t0` to `t` for a clock whose rate (ticks per second) changes with time. */
function count(t: number, t0: number, rate: (u: number) => number) {
  let n = 0
  for (let u = t0; u < t; u += 0.04) {
    const dt = Math.min(0.04, t - u)
    n += rate(u + dt / 2) * dt
  }
  return n
}

/** True when a clock counting `k` ticked between the previous frame and this one. */
const ticked = ({ prev, t }: Ctx, k: (u: number) => number) => t > prev && t - prev < 0.5 && Math.floor(k(prev)) < Math.floor(k(t))

/** A colour between two "r, g, b" strings. */
const tint = (p: string, q: string, k: number) => {
  const A = p.split(',').map(Number)
  const B = q.split(',').map(Number)
  return A.map((v, i) => Math.round(v + (B[i]! - v) * k)).join(', ')
}
const WHITE = '236, 242, 255'
const RED = '255, 86, 70'

function glow(g: CanvasRenderingContext2D, rgb: string, a: number, blur = 10) {
  g.strokeStyle = `rgba(${rgb}, ${a})`
  g.fillStyle = `rgba(${rgb}, ${a})`
  g.shadowColor = `rgba(${rgb}, ${a})`
  g.shadowBlur = blur
}

function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, a: number, align: CanvasTextAlign = 'center') {
  g.shadowBlur = 0
  g.font = 'italic 15px "Literata Variable", Georgia, serif'
  g.textAlign = align
  g.fillStyle = `rgba(226, 240, 238, ${a * 0.72})`
  g.fillText(text, x, y)
}

/** Gravity. Light leaves the Sun's surface in small packets, each with a chime, and is drawn out and
 *  reddened as it climbs out of the well. Then the Sun is squeezed down to a point. */
function well(x: Ctx) {
  const { g, w, h, t, a, scene, still, fx } = x
  const [, bx, by, br] = scene.body
  const cx = w / 2 + bx * h
  const cy = h / 2 - by * h
  const R = br * h
  const m = Math.min(w, h)
  const far = Math.hypot(w, h) * 0.62
  const E = 2 * BEAT
  const LIFE = 6.5
  const FIRST = 4
  const LAST = 31
  const lam0 = Math.max(14, m * 0.026)
  for (let n = Math.max(0, Math.floor((t - LIFE - FIRST) / E)); ; n++) {
    const born = FIRST + n * E
    if (born > t || born > LAST) break
    const age = t - born
    if (age > LIFE) continue
    const u = age / LIFE
    // Upward and to the sides, clear of the words below.
    const ang = -Math.PI / 2 + (((n * 0.618034) % 1) - 0.5) * 2.7
    const head = R * 1.02 + (far - R) * u ** 1.1
    const lam = lam0 * (1 + 1.8 * u)
    const len = lam * 3
    const k = at(age, 0, 0.5) * (1 - at(u, 0.7, 1))
    const amp = lam * 0.42
    const ca = Math.cos(ang)
    const sa = Math.sin(ang)
    glow(g, tint(WHITE, RED, Math.min(1, u * 1.3)), a * k, 14)
    g.lineWidth = 2.4
    g.beginPath()
    for (let s = 0; s <= len; s += 1.5) {
      const env = Math.sin((Math.PI * s) / len)
      const off = Math.sin((2 * Math.PI * s) / lam - (still ? 0 : age * 9)) * amp * env
      const d = head - s
      const px = cx + ca * d - sa * off
      const py = cy + sa * d + ca * off
      if (s === 0) g.moveTo(px, py)
      else g.lineTo(px, py)
    }
    g.stroke()
    if (crossed(x, born)) fx?.tick(ca * 0.9, [43, 38, 45, 36][n % 4]!, 0.5)
  }
  // The squeeze: a rim of light closes in with the Sun.
  const rim = at(t, 32.5, 34) * (1 - at(t, 38.4, 39.4))
  if (rim > 0.01) {
    glow(g, GOLD, a * rim * 0.8, 18)
    g.lineWidth = 2
    g.beginPath()
    g.arc(cx, cy, R * 1.06 + 2, 0, Math.PI * 2)
    g.stroke()
  }
  const flash = at(t, 38.4, 38.7) * (1 - at(t, 38.7, still ? 39 : 40.5))
  if (flash > 0.01) {
    const f = g.createRadialGradient(cx, cy, 0, cx, cy, m * 0.5)
    f.addColorStop(0, `rgba(255, 246, 225, ${a * flash})`)
    f.addColorStop(0.2, `rgba(${GOLD}, ${a * flash * 0.4})`)
    f.addColorStop(1, `rgba(${GOLD}, 0)`)
    g.fillStyle = f
    g.fillRect(cx - m * 0.5, cy - m * 0.5, m, m)
  }
  g.shadowBlur = 0
  if (crossed(x, 12)) fx?.swell(4, 0.5)
  if (crossed(x, 33)) fx?.swell(5.6, 0.9)
  if (crossed(x, 38.6)) fx?.thud(1)
}

/** Where the black hole's shadow sits on screen and how big it looks, from the shader's own camera. */
function shadow({ w, h, scene, look }: Ctx) {
  const D = scene.hole[1]
  const s = Math.min(0.95, 2.598 / D)
  const r = (1.25 * h * s) / Math.sqrt(1 - s * s)
  // The shader turns each ray by `look`, then rolls the screen; undo both for the centre.
  const lx = -Math.tan(look[0]) * 1.25
  const ly = -Math.tan(look[1]) * 1.25
  const c = Math.cos(scene.roll)
  const n = Math.sin(scene.roll)
  return { cx: w / 2 + (c * lx - n * ly) * h, cy: h / 2 - (n * lx + c * ly) * h, r }
}

/** The hole. Light circling at the edge of the shadow, chiming each half turn; then two clocks, one far
 *  away and one lowered toward the edge, whose ticking slows to the engine's rate as it goes down. */
function hole(x: Ctx) {
  const { g, w, h, t, a, d, still, fx } = x
  const { cx, cy, r } = shadow(x)
  const m = Math.min(w, h)
  // A photon on the edge, with a fading tail.
  const lap = 4 * BEAT
  const orbit = at(t, 12, 13.5) * (1 - at(t, 21.5, 23))
  if (orbit > 0.01) {
    const th = ((t - 12) / lap) * Math.PI * 2 - Math.PI / 2
    const rr = r * 1.04
    for (let i = 0; i < 36; i++) {
      const u0 = th - (i / 36) * 1.6
      glow(g, WHITE, a * orbit * (1 - i / 36) * 0.8, i ? 0 : 16)
      g.lineWidth = 2.2 * (1 - i / 40)
      g.beginPath()
      g.arc(cx, cy, rr, u0 - 1.6 / 36, u0)
      g.stroke()
    }
    glow(g, WHITE, a * orbit, 18)
    g.beginPath()
    g.arc(cx + Math.cos(th) * rr, cy + Math.sin(th) * rr, 3.4, 0, Math.PI * 2)
    g.fill()
    const half = (u: number) => (u - 12) / (lap / 2)
    if (fx && t > 12 && ticked(x, half)) fx.tick(Math.cos(th) * 0.8, Math.floor(half(t)) % 2 ? 45 : 38, 0.55 * orbit)
  }
  const rate = d.hover?.value
  const show = at(t, 33, 34.5)
  if (rate && show > 0.01) {
    const R = m * (w < 640 ? 0.05 : 0.038)
    // Far away: steady.
    const fx0 = w * (w < 640 ? 0.78 : 0.84)
    const fy0 = h * 0.18
    const far = (u: number) => (u - 33) / BEAT
    dial(g, fx0, fy0, R, far(t), GOLD, a * show, still)
    label(g, 'Far away', fx0, fy0 + R + 24, a * show)
    // Held near the edge: lowered on a thread, its rate falling to the engine's value.
    const p = at(t, 33, 41)
    const near = (u: number) => count(u, 33, (v) => Math.exp(at(v, 33, 41) * Math.log(rate)) / BEAT)
    const ny = cy - r * (1.14 + 2.4 * (1 - p)) - R
    glow(g, BLUE, a * show * 0.25, 0)
    g.lineWidth = 1
    g.beginPath()
    g.moveTo(cx, 0)
    g.lineTo(cx, ny - R)
    g.stroke()
    dial(g, cx, ny, R, near(t), tint(BLUE, PINK, p), a * show, still)
    label(g, 'Held near the edge', cx + R + 14, ny + 5, a * show, 'left')
    if (fx && ticked(x, far)) fx.tick(0.6, 31, 0.4 * show)
    if (fx && ticked(x, near)) fx.tick(0, 36, 0.75 * show)
  }
  g.shadowBlur = 0
  if (crossed(x, 23)) fx?.swell(4.5, 0.7)
}

/** A fixed scatter of stars inside a unit circle, for the shrinking window of sky. */
const SKY: [number, number, number][] = Array.from({ length: 90 }, (_, i) => {
  const r = Math.sqrt((i * 0.618034) % 1) * 0.94
  const th = i * 2.39996
  return [Math.cos(th) * r, Math.sin(th) * r, 0.35 + ((i * 0.37) % 0.65)]
})

/** Falling in. Your watch ticks on, steady. Beside it, the same watch as seen from outside slows,
 *  reddens and freezes. Then the whole outside universe closes into a small bright window above. */
function fall(x: Ctx) {
  const { g, w, h, t, a, still, fx } = x
  const m = Math.min(w, h)
  const sky = at(t, 20, 21.5)
  if (sky > 0.01) {
    const p = at(t, 21, 33)
    const big = Math.hypot(w, h) * 0.62
    const r = big * Math.pow((0.07 * m) / big, p)
    const cx = w / 2
    const cy = h / 2 + (h * 0.15 - h / 2) * p
    const fill = g.createRadialGradient(cx, cy, 0, cx, cy, r)
    fill.addColorStop(0, `rgba(205, 222, 255, ${a * sky * (0.04 + 0.4 * p)})`)
    fill.addColorStop(1, `rgba(${BLUE}, ${a * sky * 0.03})`)
    g.fillStyle = fill
    g.beginPath()
    g.arc(cx, cy, r, 0, Math.PI * 2)
    g.fill()
    for (const [sx, sy, b] of SKY) {
      g.fillStyle = `rgba(${WHITE}, ${a * sky * b * (0.35 + 0.65 * p)})`
      g.beginPath()
      g.arc(cx + sx * r, cy + sy * r, 0.8 + p * 0.7, 0, Math.PI * 2)
      g.fill()
    }
    glow(g, BLUE, a * sky * (0.45 + 0.5 * p), 16)
    g.lineWidth = 1.5
    g.beginPath()
    g.arc(cx, cy, r, 0, Math.PI * 2)
    g.stroke()
  }
  const R = m * (w < 640 ? 0.1 : 0.075)
  const y = h * (w < 640 ? 0.44 : 0.46)
  const apart = at(t, 11, 13)
  const mine = (u: number) => u / BEAT
  const xm = w / 2 + R * 1.7 * apart
  dial(g, xm, y, R, mine(t), GOLD, a, still)
  label(g, 'Your watch', xm, y + R + 26, a)
  if (fx && ticked(x, mine)) fx.tick(0.25 * apart, 36, 0.5)
  if (apart > 0.01) {
    const seen = (u: number) => (Math.min(u, 12) + count(u, 12, (v) => Math.exp(-(v - 12) * 0.38))) / BEAT
    const fade = 1 - 0.6 * at(t, 14, 26)
    const xs = w / 2 - R * 1.7
    dial(g, xs, y, R, seen(t), tint(BLUE, RED, at(t, 12, 21)), a * apart * fade, still)
    label(g, 'Seen from outside', xs, y + R + 26, a * apart * fade)
    if (fx && t > 12 && ticked(x, seen)) fx.tick(-0.4, 24, 0.5 * fade)
  }
  g.shadowBlur = 0
  if (crossed(x, 20.5)) fx?.swell(5, 0.7)
  if (crossed(x, 39.6)) fx?.thud(0.8)
}

/** Two light clocks: yours, still, and one moving past. The moving one ticks slower by the engine's γ,
 *  and each bounce chimes, so you hear the two rhythms come apart. */
function clocks(x: Ctx) {
  const { g, w, h, t, prev, a, d, still, fx } = x
  const gamma = d.gamma?.value
  const small = w < 640
  const H = small ? 120 : Math.min(320, h * 0.3)
  const mw = Math.max(22, H * 0.16)
  const P = 1.3 // seconds for one bounce in the still clock
  // On a phone the moving clock gets its own row below yours, so the two never collide.
  const row = small ? H + 90 : 0
  let y0 = h * (small ? 0.12 : 0.22)
  let yb = y0 + H
  const pan = (px: number) => (px / w - 0.5) * 1.4
  const bounced = (period: number) => t > prev && t - prev < 0.5 && Math.floor(prev / period) < Math.floor(t / period)
  const mirror = (cx: number, rgb: string) => {
    glow(g, rgb, 0.85 * a, 8)
    g.lineWidth = 2
    g.beginPath()
    g.moveTo(cx - mw, y0)
    g.lineTo(cx + mw, y0)
    g.moveTo(cx - mw, yb)
    g.lineTo(cx + mw, yb)
    g.stroke()
  }
  const bounce = (phase: number) => {
    const p = phase % 2
    return p < 1 ? yb - p * H : y0 + (p - 1) * H
  }
  // Yours.
  const x1 = w * (small ? 0.5 : 0.3)
  mirror(x1, BLUE)
  const py = bounce(still ? 0.5 : t / P)
  glow(g, BLUE, a, 16)
  g.beginPath()
  g.arc(x1, py, 4, 0, Math.PI * 2)
  g.fill()
  label(g, 'Your clock', x1, yb + 30, a)
  if (fx && bounced(P)) fx.tick(pan(x1), 36, 0.5)
  if (crossed(x, 21)) fx?.swell(5, 0.6)
  if (!gamma) return

  // The moving clock: it slides right at BETA of the photon's speed, so the photon runs a slanted path.
  const span = w * (small ? 0.6 : 0.42)
  const xs = w * (small ? 0.2 : 0.48)
  y0 += row
  yb += row
  // Light crosses H in P seconds, so the clock slides at BETA of that; its photon then climbs at
  // 1/γ of it, which is the engine's γ setting the slower tick.
  const vpx = (BETA * H) / P
  const Pm = P * gamma
  const pos = still ? 0.3 : ((t * vpx) % span) / span
  const cx = xs + pos * span
  mirror(cx, GOLD)
  const phase = still ? 0.5 : t / Pm
  const my = bounce(phase)
  // The slanted trail behind the photon, back to its last mirror.
  const back = phase % 1
  const dx = back * (Pm * vpx)
  g.lineWidth = 1.4
  glow(g, GOLD, 0.4 * a, 0)
  g.beginPath()
  g.moveTo(cx - dx, Math.floor(phase) % 2 === 0 ? yb : y0)
  g.lineTo(cx, my)
  g.stroke()
  glow(g, GOLD, a, 16)
  g.beginPath()
  g.arc(cx, my, 4, 0, Math.PI * 2)
  g.fill()
  label(g, 'Moving past you', cx, yb + 30, a)
  if (fx && bounced(Pm)) fx.tick(pan(cx), 29, 0.55)
  g.shadowBlur = 0
}

/** Orbits around the planet in the shader: the station close in, the GPS shell further out. Near the
 *  end every satellite in view sends a pulse down to one spot, and the receiver there finds itself. */
function orbits(x: Ctx) {
  const { g, w, h, t, a, scene, still, fx } = x
  const [, bx, by, br] = scene.body
  const cx = w / 2 + bx * h
  const cy = h / 2 - by * h
  const R = br * h
  const sats: [number, number][] = []
  const pulse = still || t < 23 ? 0 : Math.exp(-(t - 23) * 1.4)
  const ring = (k: number, tilt: number, rot: number, speed: number, rgb: string, name: string | null, n: number, gps: boolean) => {
    const rx = R * k
    const ry = R * k * tilt
    const cr = Math.cos(rot)
    const sr = Math.sin(rot)
    g.save()
    g.translate(cx, cy)
    g.rotate(rot)
    // The far half of the ring is hidden by the planet where it passes behind.
    for (let i = 0; i < 160; i++) {
      const u0 = (i / 160) * Math.PI * 2
      const u1 = ((i + 1) / 160) * Math.PI * 2
      const px = Math.cos(u0) * rx
      const py = Math.sin(u0) * ry
      if (Math.sin(u0) < 0 && Math.hypot(px, py) < R) continue
      glow(g, rgb, a * (Math.sin(u0) < 0 ? 0.3 : 0.7), 0)
      g.lineWidth = 1.2
      g.beginPath()
      g.moveTo(px, py)
      g.lineTo(Math.cos(u1) * rx, Math.sin(u1) * ry)
      g.stroke()
    }
    for (let j = 0; j < n; j++) {
      const u = t * speed + (j / n) * Math.PI * 2
      const px = Math.cos(u) * rx
      const py = Math.sin(u) * ry
      if (Math.sin(u) < 0 && Math.hypot(px, py) < R) continue
      glow(g, rgb, a, 14 + 20 * (gps ? pulse : 0))
      g.beginPath()
      g.arc(px, py, 2.8 + (gps ? 4 * pulse : 0), 0, Math.PI * 2)
      g.fill()
      if (gps && Math.sin(u) > -0.2) sats.push([cx + cr * px - sr * py, cy + sr * px + cr * py])
    }
    g.restore()
    if (name) label(g, name, cx + Math.cos(rot) * rx * 0.98, cy + Math.sin(rot) * rx * 0.98 - 14, a, 'left')
  }
  ring(1.09, 0.22, -0.2, 0.9, BLUE, null, 1, false)
  ring(2.2, 0.3, 0.32, 0.13, GOLD, 'GPS satellites', 4, true)
  ring(2.25, 0.26, -0.55, 0.11, GOLD, null, 3, true)
  const tx = cx - R * 0.3
  const ty = cy - R * 0.3
  const C = 2 * BEAT
  const FLY = 0.8 * BEAT
  const here = at(t, 33, 34)
  if (here > 0.01) {
    for (let n = 0; n < 6; n++) {
      const ts = 33.2 + n * C
      if (ts > t) break
      const q = (t - ts) / FLY
      if (q < 1)
        for (const [sx, sy] of sats) {
          const q0 = Math.max(0, q - 0.18)
          glow(g, GOLD, a * 0.55, 0)
          g.lineWidth = 1.4
          g.beginPath()
          g.moveTo(sx + (tx - sx) * q0, sy + (ty - sy) * q0)
          g.lineTo(sx + (tx - sx) * q, sy + (ty - sy) * q)
          g.stroke()
          glow(g, GOLD, a, 12)
          g.beginPath()
          g.arc(sx + (tx - sx) * q, sy + (ty - sy) * q, 2.4, 0, Math.PI * 2)
          g.fill()
        }
      const age = t - ts - FLY
      if (age > 0 && age < 1.8) {
        glow(g, WHITE, a * (1 - age / 1.8) * 0.8, 10)
        g.lineWidth = 1.5
        g.beginPath()
        g.arc(tx, ty, 4 + age * R * 0.22, 0, Math.PI * 2)
        g.stroke()
      }
      if (crossed(x, ts + FLY)) fx?.tick((tx / w - 0.5) * 1.4, n % 2 ? 43 : 38, 0.6)
    }
    glow(g, WHITE, a * here, 14)
    g.beginPath()
    g.arc(tx, ty, 3.4, 0, Math.PI * 2)
    g.fill()
    label(g, 'Your phone', tx, ty + 26, a * here)
  }
  g.shadowBlur = 0
  if (crossed(x, 23)) fx?.swell(3.5, 0.6)
}

/** Light leaving a distant galaxy, stretched by the engine's factor by the time it reaches us. Pulses
 *  leave on a steady beat and space stretches under each one in flight, so they arrive that many
 *  times further apart, and you hear the arrivals come slower than the departures. */
function wave(x: Ctx) {
  const { g, w, h, t, a, d, still, fx } = x
  const k = d.cosmos?.value
  if (!k) return
  const y = h * (w < 640 ? 0.48 : 0.62)
  const x0 = w * 0.08
  const x1 = w * 0.92
  const amp = Math.min(22, h * 0.03)
  const lam0 = Math.max(18, w * 0.022)
  const shift = still ? 0 : t * 0.9
  const grad = g.createLinearGradient(x0, 0, x1, 0)
  grad.addColorStop(0, `rgba(${BLUE}, ${a * 0.9})`)
  grad.addColorStop(0.55, `rgba(226, 240, 238, ${a * 0.6})`)
  grad.addColorStop(1, `rgba(${PINK}, ${a * 0.9})`)
  g.strokeStyle = grad
  g.lineWidth = 1.6
  g.shadowColor = `rgba(${PINK}, ${a * 0.5})`
  g.shadowBlur = 10
  g.beginPath()
  // Phase accumulates with a wavelength growing smoothly from lam0 to k × lam0.
  const ys: number[] = []
  let ph = 0
  for (let px = x0; px <= x1; px += 2) {
    const u = (px - x0) / (x1 - x0)
    const lam = lam0 * Math.pow(k, u)
    ph += (2 * Math.PI * 2) / lam
    const yy = y + Math.sin(ph - shift * 2 * Math.PI * 0.4) * amp
    ys.push(yy)
    if (px === x0) g.moveTo(px, yy)
    else g.lineTo(px, yy)
  }
  g.stroke()
  g.shadowBlur = 0
  // The source and the receiver.
  glow(g, BLUE, a, 18)
  g.beginPath()
  g.arc(x0, y, 5, 0, Math.PI * 2)
  g.fill()
  glow(g, PINK, a, 18)
  g.beginPath()
  g.arc(x1, y, 5, 0, Math.PI * 2)
  g.fill()
  const E = 2 * BEAT
  const T0 = 3.2
  for (let n = 0; ; n++) {
    const te = 3 + n * E
    if (te > t || te > 30) break
    const T = T0 + (k - 1) * n * E
    const q = (t - te) / T
    if (crossed(x, te)) fx?.tick(-0.8, 43, 0.45)
    if (crossed(x, te + T)) fx?.tick(0.8, 31, 0.6)
    if (q > 1) continue
    const px = x0 + q * (x1 - x0)
    const py = ys[Math.min(ys.length - 1, Math.round((px - x0) / 2))] ?? y
    glow(g, tint(BLUE, PINK, q), a, 14)
    g.beginPath()
    g.arc(px, py, 3.4, 0, Math.PI * 2)
    g.fill()
  }
  g.shadowBlur = 0
  label(g, 'Leaving a far galaxy', x0, y + amp + 30, a, 'left')
  label(g, 'Arriving here', x1, y + amp + 30, a, 'right')
}

/** The return. The clocks from the start come back, still each at its own rate, then gather into one
 *  light at the centre and sound together once. */
function homecoming(x: Ctx) {
  const { g, w, h, t, a, still, fx } = x
  const m = Math.min(w, h)
  const R0 = m * (w < 640 ? 0.055 : 0.045)
  const conv = at(t, 21, 25.5)
  const ox = w / 2
  const oy = h * 0.42
  CLOCKS.forEach(([nx, ny, off], i) => {
    const show = at(t, 0.6 + i * 0.3, 1.4 + i * 0.3) * (1 - conv)
    const dx = still ? 0 : Math.sin(t * 0.13 + i * 1.7) * 0.02
    const dy = still ? 0 : Math.cos(t * 0.11 + i * 2.3) * 0.015
    const sx = ox + ((nx + dx) * w - ox) * 1.18
    const sy = oy + ((ny + dy) * h - oy) * 1.18
    const cx = sx + (ox - sx) * conv
    const cy = sy + (oy - sy) * conv
    const rate = 1 + off * 0.32
    const k = (u: number) => (u * rate) / BEAT + i * 0.37
    if (show > 0.01) dial(g, cx, cy, R0 * (1 - conv * 0.6), k(t), i === 0 ? GOLD : BLUE, a * show, still)
    if (fx && conv < 0.4 && ticked(x, k)) fx.tick((cx / w - 0.5) * 1.4, NOTES[i]!, 0.5 * show)
  })
  const one = at(t, 23.5, 26)
  if (one > 0.01) {
    const r = m * (0.03 + 0.05 * one)
    const f = g.createRadialGradient(ox, oy, 0, ox, oy, r * 4)
    f.addColorStop(0, `rgba(255, 246, 225, ${a * one})`)
    f.addColorStop(0.15, `rgba(${GOLD}, ${a * one * 0.6})`)
    f.addColorStop(1, `rgba(${GOLD}, 0)`)
    g.fillStyle = f
    g.fillRect(ox - r * 4, oy - r * 4, r * 8, r * 8)
  }
  if (crossed(x, 21)) fx?.swell(4.6, 0.6)
  if (crossed(x, 25.6)) NOTES.forEach((n, i) => fx?.tick((i / 6 - 0.5) * 1.2, n, 0.42))
}

const Svg = ({ children }: { children: ReactNode }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {children}
  </svg>
)
const PlayIcon = () => (
  <Svg>
    <path d="M7 5l12 7-12 7z" fill="currentColor" />
  </Svg>
)
const PauseIcon = () => (
  <Svg>
    <path d="M8 5v14M16 5v14" />
  </Svg>
)
const SoundIcon = () => (
  <Svg>
    <path d="M4 10v4h4l5 4V6l-5 4z" />
    <path d="M16.5 8.5a5 5 0 0 1 0 7" />
  </Svg>
)
const MuteIcon = () => (
  <Svg>
    <path d="M4 10v4h4l5 4V6l-5 4z" />
    <path d="M17 9l4 6M21 9l-4 6" />
  </Svg>
)
const CloseIcon = () => (
  <Svg>
    <path d="M6 6l12 12M18 6L6 18" />
  </Svg>
)

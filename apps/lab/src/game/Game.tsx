// Perihelion: a comet loose among planets, suns, pulsars, wormholes and black holes. Hold to burn toward the
// pointer; let the pull of each body bend you round it and fling you on. The closer the pass, the more it is
// worth, and passes in a run multiply. Near a hole time drags, and the edge of the dark pays most of all. An
// arcade game with its own softened pull: none of it is a measurement.

import { useEffect, useRef, useState } from 'react'
import { Game, blankInput, type Body, type Mote, type Note } from './comet.ts'
import { Field, Overlay, type Cam } from './render.ts'
import { Sfx } from './sfx.ts'
import './game.css'
import { dprCap } from '../lib/quality.ts'

// renamed when the scoring changed, so a record from the old rules does not stand over the new ones
const HI = 'perihelion.best.2'
const SOUND = 'perihelion.sound'
const read = (k: string) => {
  try {
    return localStorage.getItem(k)
  } catch {
    return null
  }
}
const write = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v)
  } catch {
    /* private window */
  }
}

type Phase = 'menu' | 'play' | 'over'
interface Ui {
  score: number
  combo: number
  lives: number
}
interface Result {
  score: number
  best: number
  record: boolean
  why: string
  passes: number
  gathered: number
  rides: number
}

const ARROWS: Record<string, [number, number]> = {
  ArrowUp: [0, 1],
  KeyW: [0, 1],
  ArrowDown: [0, -1],
  KeyS: [0, -1],
  ArrowLeft: [-1, 0],
  KeyA: [-1, 0],
  ArrowRight: [1, 0],
  KeyD: [1, 0],
}

export default function Perihelion({ onLeave }: { onLeave: () => void }) {
  const [phase, setPhase] = useState<Phase>('menu')
  const [paused, setPaused] = useState(false)
  const [sound, setSound] = useState(() => read(SOUND) !== 'off')
  const [best, setBest] = useState(() => Number(read(HI)) || 0)
  const [ui, setUi] = useState<Ui>({ score: 0, combo: 1, lives: 3 })
  const [note, setNote] = useState<Note | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [failed, setFailed] = useState(false)
  const glRef = useRef<HTMLCanvasElement>(null)
  const padRef = useRef<HTMLCanvasElement>(null)
  const fuelRef = useRef<HTMLElement>(null)
  const live = useRef({ phase, paused, sound, leave: onLeave })
  live.current.leave = onLeave
  const api = useRef({ start: () => {}, sound: (_on: boolean) => {} })

  useEffect(() => {
    live.current.phase = phase
  }, [phase])
  useEffect(() => {
    live.current.paused = paused
  }, [paused])
  useEffect(() => {
    live.current.sound = sound
    api.current.sound(sound)
    write(SOUND, sound ? 'on' : 'off')
  }, [sound])

  useEffect(() => {
    const gl = glRef.current
    const pad = padRef.current
    if (!gl || !pad) return
    let field: Field
    try {
      field = new Field(gl)
    } catch {
      setFailed(true)
      return
    }
    const overlay = new Overlay(pad)
    const sfx = new Sfx()
    sfx.setOn(live.current.sound)
    let game = new Game(1, true)
    const cam: Cam = { x: 0, y: 0, view: 900 }
    const pointer = { x: innerWidth * 0.7, y: innerHeight * 0.4, seen: false, down: false }
    const keys = new Set<string>()
    const inp = blankInput()
    const near: { bodies: Body[]; motes: Mote[] } = { bodies: [], motes: [] }
    let raf = 0
    let last = performance.now()
    let time = 0
    let acc = 0
    let uiAt = 0
    let noteId = 0
    let overAt = -1
    let hurt = 0
    let shown: Ui = { score: 0, combo: 1, lives: 3 }
    let warps = 0
    const still = matchMedia('(prefers-reduced-motion: reduce)')

    const start = () => {
      game = new Game(1 + Math.floor(Math.random() * 1e6))
      cam.x = game.x
      cam.y = game.y
      warps = 0
      overAt = -1
      noteId = 0
      shown = { score: 0, combo: 1, lives: 3 }
      setUi(shown)
      setNote(null)
      setResult(null)
      sfx.start()
      game.events.push('start')
      setPaused(false)
      setPhase('play')
    }
    api.current.start = start
    api.current.sound = on => sfx.setOn(on)

    const input = () => {
      let kx = 0
      let ky = 0
      for (const k of keys) {
        const d = ARROWS[k]
        if (d) {
          kx += d[0]
          ky += d[1]
        }
      }
      if (kx || ky) {
        const l = Math.hypot(kx, ky)
        inp.dir = [kx / l, ky / l]
        inp.burn = true
        return
      }
      // toward the pointer, from where the comet sits on screen
      const k = innerHeight / cam.view
      const cx = innerWidth / 2 + (game.x - cam.x) * k
      const cy = innerHeight / 2 - (game.y - cam.y) * k
      const dx = pointer.x - cx
      const dy = cy - pointer.y
      const l = Math.hypot(dx, dy)
      if (l > 1) inp.dir = [dx / l, dy / l]
      inp.burn = (pointer.down || keys.has('Space')) && l > 4
    }

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      const dt = Math.min(1 / 20, (now - last) / 1000)
      last = now
      const L = live.current
      const playing = L.phase !== 'menu'
      const run = !L.paused && !document.hidden
      if (run) {
        time += dt
        input()
        if (L.phase === 'menu') inp.burn = false
        acc += dt
        const h = 1 / 120
        while (acc >= h) {
          game.step(h, inp)
          acc -= h
        }
      }

      // the camera leads the comet a little and draws back as it gathers speed
      const asp = innerWidth / Math.max(1, innerHeight)
      const base = asp < 1 ? 1500 : 1150
      if (playing) {
        const v = game.speed()
        const f = game.fall
        // the view leans in as the comet sinks into a hole's well, and closes on the hole for the last fall
        let view = base * (1 + Math.min(1, v / 900) * 0.55) * (1 - 0.5 * game.slow)
        if (f) view = Math.max(320, f.b.r * 16)
        const lead = f ? 0 : 0.32
        const tx = f ? f.b.x : game.x + game.vx * lead
        const ty = f ? f.b.y : game.y + game.vy * lead
        const e = Math.min(1, dt * 3)
        if (game.warps !== warps) {
          // out of a wormhole: cut, do not pan across the gap
          warps = game.warps
          cam.x = tx
          cam.y = ty
        }
        cam.x += (tx - cam.x) * e
        cam.y += (ty - cam.y) * e
        cam.view += (view - cam.view) * Math.min(1, dt * (f ? 2.5 : 1.5))
      } else {
        // the title sits to the left, the home world and its comet to the right
        cam.view = base * 0.8
        cam.x = asp > 1 ? -cam.view * asp * 0.2 : 0
        cam.y = asp > 1 ? 0 : -cam.view * 0.12
      }

      const dpr = dprCap(2)
      const cw = Math.round(gl.clientWidth * Math.min(dpr, 1.5))
      const ch = Math.round(gl.clientHeight * Math.min(dpr, 1.5))
      const pw = Math.round(pad.clientWidth * dpr)
      const ph = Math.round(pad.clientHeight * dpr)
      if (pad.width !== pw || pad.height !== ph) {
        pad.width = pw
        pad.height = ph
      }
      hurt = Math.max(game.hitT * 2, hurt - dt * 2)
      game.gather(cam.x, cam.y, cam.view * asp > 2400 ? 2 : 1, near)
      // the edge of the dark shakes the view a little, more the closer the ride
      const sk = game.skim
      const shake = playing && run && sk && !still.matches ? sk.k * sk.k * 5 : 0
      const view = shake ? { ...cam, x: cam.x + (Math.random() - 0.5) * shake, y: cam.y + (Math.random() - 0.5) * shake } : cam
      if (cw && ch) {
        field.draw(cw, ch, view, near.bodies, game, time, Math.min(1, hurt), run ? dt : 0)
        overlay.draw(game, view, near.motes, playing && pointer.seen && !L.paused ? pointer : null, playing && !L.paused, time)
      }

      if (fuelRef.current) {
        fuelRef.current.style.transform = `scaleX(${game.fuel.toFixed(3)})`
        fuelRef.current.classList.toggle('pf-low', game.fuel < 0.2)
      }
      sfx.engineAt(playing && run ? Math.min(1, game.speed() / 900) : 0, game.burning && run ? 1 : 0)
      sfx.deepAt(playing && run ? game.slow : 0, playing && run && sk ? sk.k : 0)
      if (game.events.length) {
        if (playing) sfx.play(game.events, game.combo)
        game.events.length = 0
      }

      if (L.phase === 'play') {
        if (now - uiAt > 120) {
          uiAt = now
          if (shown.score !== game.score || shown.combo !== game.combo || shown.lives !== game.lives) {
            shown = { score: game.score, combo: game.combo, lives: game.lives }
            setUi(shown)
          }
        }
        const n = game.notes[game.notes.length - 1]
        if (n && n.id !== noteId) {
          noteId = n.id
          setNote(n)
        }
        if (game.over) {
          if (overAt < 0) overAt = time
          if (time - overAt > 1.1) {
            const was = Number(read(HI)) || 0
            const record = game.score > was
            if (record) write(HI, String(game.score))
            setBest(Math.max(was, game.score))
            setResult({ score: game.score, best: Math.max(was, game.score), record, why: game.why, passes: game.passes, gathered: game.gathered, rides: game.rides })
            setUi({ score: game.score, combo: 1, lives: 0 })
            setPhase('over')
          }
        }
      }
    }
    raf = requestAnimationFrame(frame)

    const move = (e: PointerEvent) => {
      pointer.x = e.clientX
      pointer.y = e.clientY
      pointer.seen = true
    }
    const down = (e: PointerEvent) => {
      if (live.current.phase !== 'play' || live.current.paused) return
      if ((e.target as HTMLElement).closest('button')) return
      move(e)
      pointer.down = true
      ;(e.target as HTMLElement).setPointerCapture?.(e.pointerId)
    }
    const up = () => {
      pointer.down = false
    }
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const L = live.current
      if (e.code === 'KeyN') return setSound(s => !s)
      if (e.code === 'Escape') {
        e.preventDefault()
        if (L.phase === 'play') return setPaused(p => !p)
        return L.leave()
      }
      if (L.phase !== 'play') {
        if (e.code === 'Enter' || (e.code === 'Space' && !(e.target as HTMLElement).closest('button'))) {
          e.preventDefault()
          start()
        }
        return
      }
      if (e.code === 'KeyP') return setPaused(p => !p)
      if (L.paused) return
      if (e.code in ARROWS || e.code === 'Space') {
        e.preventDefault()
        keys.add(e.code)
      }
    }
    const keyUp = (e: KeyboardEvent) => keys.delete(e.code)
    const blur = () => {
      keys.clear()
      pointer.down = false
      if (live.current.phase === 'play') setPaused(true)
    }
    const view = gl.parentElement!
    view.addEventListener('pointerdown', down)
    addEventListener('pointermove', move, { passive: true })
    addEventListener('pointerup', up)
    addEventListener('pointercancel', up)
    addEventListener('keydown', key)
    addEventListener('keyup', keyUp)
    addEventListener('blur', blur)
    const dbg = window as unknown as Record<string, unknown>
    dbg.__perihelion = { game: () => game, cam, pointer, keys, start }

    return () => {
      cancelAnimationFrame(raf)
      view.removeEventListener('pointerdown', down)
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
      removeEventListener('pointercancel', up)
      removeEventListener('keydown', key)
      removeEventListener('keyup', keyUp)
      removeEventListener('blur', blur)
      delete dbg.__perihelion
      sfx.stop()
      field.dispose()
    }
  }, [])

  const playing = phase === 'play'
  return (
    <div className={`pf${playing && !paused ? ' pf-playing' : ''}`}>
      <div className="pf-view">
        <canvas ref={glRef} aria-hidden />
        <canvas ref={padRef} aria-hidden />
      </div>

      {phase === 'menu' && (
        <section className="pf-menu" aria-labelledby="pf-title">
          <h1 id="pf-title">Perihelion</h1>
          <p className="pf-lede">
            A comet loose among worlds, suns, pulsars and black holes. Fall close, let the pull fling you on, ride the edge of the dark, and gather the light on the way.
          </p>
          <div className="pf-go">
            <button type="button" className="pf-b pf-b-main" onClick={() => api.current.start()} autoFocus>
              Fly <kbd>Enter</kbd>
            </button>
            <button type="button" className="pf-b" onClick={onLeave}>
              Back to the labs
            </button>
          </div>
          <dl className="pf-keys">
            <dt>Hold the mouse</dt>
            <dd>burn toward the pointer</dd>
            <dt>Arrows or WASD</dt>
            <dd>burn that way</dd>
            <dt>The gold dots</dt>
            <dd>where you coast if you let go</dd>
            <dt>Coast across a world</dt>
            <dd>near its speed and it holds you in orbit</dd>
            <dt>A black hole</dt>
            <dd>skim just outside its edge for the most points</dd>
            <dt>P, N, Esc</dt>
            <dd>pause, sound, leave</dd>
          </dl>
          {best > 0 && <p className="pf-best-menu">Your best: {best.toLocaleString()}</p>}
        </section>
      )}

      {phase !== 'menu' && (
        <>
          <div className="pf-top">
            <span className="pf-score">{ui.score.toLocaleString()}</span>
            {ui.combo > 1 && (
              <span className="pf-combo" key={ui.combo}>
                ×{ui.combo}
              </span>
            )}
            {best > 0 && <span className="pf-best">best {best.toLocaleString()}</span>}
          </div>
          <div className="pf-corner">
            <button type="button" className="pf-b pf-b-small" onClick={() => setSound(s => !s)} aria-pressed={sound}>
              {sound ? 'Sound on' : 'Sound off'}
            </button>
            {playing && (
              <button type="button" className="pf-b pf-b-small" onClick={() => setPaused(p => !p)}>
                {paused ? 'Resume' : 'Pause'}
              </button>
            )}
          </div>
          {playing && (
            <div className="pf-foot" aria-hidden>
              <span className="pf-lives">
                {[0, 1, 2].map(i => (
                  <i key={i} className={i < ui.lives ? 'on' : ''} />
                ))}
              </span>
              <span className="pf-fuel">
                <i ref={fuelRef} />
              </span>
            </div>
          )}
          {playing && note && (
            <p className="pf-note" key={note.id} role="status">
              {note.text}
            </p>
          )}
        </>
      )}

      {playing && paused && (
        <div className="pf-pause">
          <h2>Paused</h2>
          <div className="pf-go">
            <button type="button" className="pf-b pf-b-main" onClick={() => setPaused(false)} autoFocus>
              Resume <kbd>P</kbd>
            </button>
            <button type="button" className="pf-b" onClick={() => api.current.start()}>
              Start over
            </button>
            <button type="button" className="pf-b" onClick={onLeave}>
              Back to the labs
            </button>
          </div>
        </div>
      )}

      {phase === 'over' && result && (
        <div className="pf-over" role="dialog" aria-labelledby="pf-why">
          <h2 id="pf-why">{result.why}</h2>
          <p className="pf-final">{result.score.toLocaleString()}</p>
          <p className="pf-sum">
            {result.record ? 'A new best. ' : `Best ${result.best.toLocaleString()}. `}
            {result.passes} {result.passes === 1 ? 'slingshot' : 'slingshots'}, {result.gathered} {result.gathered === 1 ? 'light' : 'lights'} gathered
            {result.rides > 0 && `, ${result.rides} ${result.rides === 1 ? 'ride' : 'rides'} on the edge`}.
          </p>
          <div className="pf-go">
            <button type="button" className="pf-b pf-b-main" onClick={() => api.current.start()} autoFocus>
              Fly again <kbd>Enter</kbd>
            </button>
            <button type="button" className="pf-b" onClick={onLeave}>
              Back to the labs
            </button>
          </div>
        </div>
      )}

      {failed && <p className="pf-fail">This game needs WebGL 2, which this browser does not offer.</p>}
    </div>
  )
}

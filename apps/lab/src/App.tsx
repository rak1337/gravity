// The shell: the lab's title across the top with its modes beside it, the drawing on the left, a
// column on the right (inputs, the engine's results, a plot), and every lab listed along the foot.
// The longer explanation is a printed sheet that slides over the column when asked. Escape goes back
// to the list of labs.

import { InkSky } from './shell/InkSky.tsx'
import { type ComponentType, type LazyExoticComponent, type MouseEvent, Suspense, lazy, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { reducedMotion } from './lib/hooks.ts'
import { Index, markSeen } from './shell/Index.tsx'
import { GuideSlot, InsetSlot, ModeSlot, ReadoutSlot, ToolSlot } from './shell/kit.tsx'
import { WorldNotes } from './shell/context.tsx'
import { WORLDS, byId, type World } from './shell/worlds.ts'
import type { Score } from './film/score.ts'

type Route = string // a world id, or 'home'

/** Worlds whose code has arrived, rendered directly (a lazy component suspends once even when loaded). */
const ready: Record<string, ComponentType> = {}
const fetchWorld = (w: World) =>
  w.load().then((m) => {
    ready[w.id] = m.default
    return m
  })
const views = Object.fromEntries(WORLDS.map((w) => [w.id, lazy(() => fetchWorld(w))])) as Record<string, LazyExoticComponent<ComponentType>>

/** Full-window views, fetched ahead of the crossing so it never cuts to a blank screen. */
type Full = ComponentType<{ onLeave: () => void }>
const loaders: Record<string, () => Promise<{ default: Full }>> = {
  film: () => import('./film/Film.tsx'),
  space: () => import('./sky/Sky.tsx'),
  fly: () => import('./game/Game.tsx'),
  move: () => import('./move/Move.tsx'),
}
const readyFull: Record<string, Full> = {}
const fetchFull = (id: string) =>
  loaders[id]!().then((m) => {
    readyFull[id] = m.default
    return m
  })
const Film = lazy(() => fetchFull('film'))
const Space = lazy(() => fetchFull('space'))
const Fly = lazy(() => fetchFull('fly'))
const Move = lazy(() => fetchFull('move'))
const FULL = new Set(Object.keys(loaders))
/** Old addresses for what is now Space. */
const MOVED: Record<string, string> = { galaxy: 'space', game: 'fly' }

const TITLES: Record<string, string> = {
  film: 'Gravity: The film',
  space: 'Gravity: Space',
  fly: 'Gravity: Perihelion',
  move: 'Gravity: How we move',
}

const fromHash = (): Route => {
  const raw = location.hash.replace(/^#\/?/, '').split('?')[0] ?? ''
  const id = MOVED[raw] ?? raw
  if (MOVED[raw]) history.replaceState(null, '', `#/${id}`)
  if (FULL.has(id)) return id
  return byId(id) ? id : 'home'
}

const IN = 'cubic-bezier(.77,0,.175,1)'
const SETTLE = 'cubic-bezier(.32,.72,0,1)'
let crossings = 0

/** Waits briefly for a lazily loaded world to replace its spinner, polling with timers (no frames run mid-transition). */
function settled(ms = 400) {
  const end = performance.now() + ms
  return new Promise<void>((done) => {
    const check = () => (!document.querySelector('.gx-loading') || performance.now() > end ? done() : setTimeout(check, 8))
    setTimeout(check, 0)
  })
}

function portal(apply: () => Promise<void>, x: number, y: number, entering: boolean) {
  if (!document.startViewTransition || reducedMotion()) {
    void apply()
    return
  }
  const far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))
  const shut = `circle(0px at ${x}px ${y}px)`
  const open = `circle(${far}px at ${x}px ${y}px)`
  const crossing = ++crossings
  document.documentElement.classList.toggle('leaving', !entering)
  const t = document.startViewTransition(apply)
  void t.ready
    .then(() => {
      const play = (pseudo: string, frames: Keyframe[], duration: number, easing: string) =>
        document.documentElement.animate(frames, { pseudoElement: pseudo, duration, easing, fill: 'both' })
      const o = `${x}px ${y}px`
      // the new view opens out of what was clicked and settles; the old one recedes a little behind it
      if (entering) {
        play('::view-transition-new(root)', [{ clipPath: shut, transform: 'scale(.98)', transformOrigin: o }, { clipPath: open, transform: 'none', transformOrigin: o }], 520, SETTLE)
        play('::view-transition-old(root)', [{ transform: 'none', opacity: 1, transformOrigin: o }, { transform: 'scale(1.06)', opacity: 0.4, transformOrigin: o }], 520, SETTLE)
      } else {
        play('::view-transition-old(root)', [{ clipPath: open, transform: 'none', transformOrigin: o }, { clipPath: shut, transform: 'scale(.98)', transformOrigin: o }], 340, IN)
        play('::view-transition-new(root)', [{ transform: 'scale(1.03)', opacity: 0.6, transformOrigin: o }, { transform: 'none', opacity: 1, transformOrigin: o }], 340, IN)
      }
    })
    .catch(() => {})
  void t.finished.finally(() => {
    if (crossing === crossings) document.documentElement.classList.remove('leaving')
  })
}

const GUIDE = 'gravity:guide'
const guideWasOpen = () => {
  try {
    return localStorage.getItem(GUIDE) === 'open'
  } catch {
    return false
  }
}

export function App() {
  const [route, setRoute] = useState<Route>(fromHash)
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const [modes, setModes] = useState<HTMLElement | null>(null)
  const [readout, setReadout] = useState<HTMLElement | null>(null)
  const [inset, setInset] = useState<HTMLElement | null>(null)
  const [guideEl, setGuideEl] = useState<HTMLElement | null>(null)
  const [guide, setGuide] = useState(guideWasOpen)
  const [sound, setSound] = useState(false)
  const music = useRef<Score | null>(null)
  const world = route === 'home' || FULL.has(route) ? null : byId(route)!
  const routeRef = useRef(route)
  routeRef.current = route

  useEffect(() => {
    const on = () => setRoute(fromHash())
    addEventListener('hashchange', on)
    addEventListener('popstate', on)
    return () => {
      removeEventListener('hashchange', on)
      removeEventListener('popstate', on)
    }
  }, [])

  useEffect(() => {
    document.title = world
      ? `Gravity: ${world.name}`
      : (TITLES[routeRef.current] ?? 'Gravity')
    if (world) markSeen(world.id)
    if (world || FULL.has(routeRef.current)) return
    // Fetch every world once the map has settled, so the first crossing does not wait.
    const id = setTimeout(() => WORLDS.forEach((w) => void fetchWorld(w)), 1500)
    return () => clearTimeout(id)
  }, [world, route])

  // The film's score in its ambient mood, behind the labs, only when asked for. The film plays its own.
  const filming = FULL.has(route)
  useEffect(() => {
    if (!sound || filming) return
    let gone = false
    void import('./film/score.ts').then(({ Score }) => {
      if (gone) return
      try {
        const s = new Score()
        s.setVolume(0.45)
        void s.start('ambient')
        music.current = s
      } catch {
        setSound(false)
      }
    })
    return () => {
      gone = true
      music.current?.close()
      music.current = null
    }
  }, [sound, filming])

  useEffect(() => {
    try {
      localStorage.setItem(GUIDE, guide ? 'open' : 'closed')
    } catch {
      /* storage may be unavailable */
    }
  }, [guide])

  const go = (to: Route, x: number, y: number) => {
    const w = byId(to)
    const full = FULL.has(to)
    portal(
      async () => {
        if (w) await fetchWorld(w)
        if (full) await fetchFull(to)
        flushSync(() => {
          history.pushState(null, '', w || full ? `#/${to}` : '#/')
          setRoute(to)
        })
        if (w) await settled()
      },
      x,
      y,
      !!w || full,
    )
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.('input,textarea,select,[contenteditable]')) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === '?') {
        e.preventDefault()
        setGuide((g) => !g)
      } else if (e.key === 'Escape') {
        if (document.querySelector('.gx-guide[data-open="true"]')) setGuide(false)
        // Space, How we move and Perihelion use Escape themselves, and leave when they are done with it.
        else if (!['home', 'space', 'move', 'fly'].includes(routeRef.current)) go('home', innerWidth / 2, innerHeight / 2)
      }
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  })

  const home = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
    e.preventDefault()
    if (world) go('home', e.clientX, e.clientY)
  }

  const FilmView = readyFull.film ?? Film
  const SpaceView = readyFull.space ?? Space
  const FlyView = readyFull.fly ?? Fly
  const MoveView = readyFull.move ?? Move
  const View = world ? (ready[world.id] ?? views[world.id]!) : null
  const guided = !!world && !world.legacy
  const open = guided && guide
  const loading = <div className="gx-loading" aria-label="Loading" />

  if (route === 'film')
    return (
      <Suspense fallback={<div className="film" />}>
        <FilmView onLeave={() => go('home', innerWidth / 2, innerHeight / 2)} />
      </Suspense>
    )
  if (route === 'space')
    return (
      <Suspense fallback={<div style={{ position: 'fixed', inset: 0, background: '#02040e' }} />}>
        <SpaceView onLeave={() => go('home', innerWidth / 2, innerHeight / 2)} />
      </Suspense>
    )
  if (route === 'fly')
    return (
      <Suspense fallback={<div style={{ position: 'fixed', inset: 0, background: '#07060d' }} />}>
        <FlyView onLeave={() => go('home', innerWidth / 2, innerHeight / 2)} />
      </Suspense>
    )
  if (route === 'move')
    return (
      <Suspense fallback={<div style={{ position: 'fixed', inset: 0, background: '#03051a' }} />}>
        <MoveView onLeave={() => go('home', innerWidth / 2, innerHeight / 2)} />
      </Suspense>
    )

  return (
    <div className="gx" data-view={!world ? 'index' : world.legacy ? 'legacy' : 'deck'}>
      <InkSky live={!world} />
      <header className="gx-bar">
        <a className="gx-brand" href="#/" onClick={home} aria-label="Gravity: all labs" title="All labs  Esc">
          <img className="gx-mark" src={`${import.meta.env.BASE_URL}mark.svg`} alt="" width={24} height={24} />
          gravity
        </a>
        <div className="gx-modes" ref={setModes} />
        <div className="gx-end">
          <a className="gx-key-btn gx-home" href="https://rakshak.dev" title="Rakshak D S: more projects">rakshak.dev</a>
          <button type="button" className="gx-key-btn gx-sound" aria-pressed={sound} onClick={() => setSound((v) => !v)} title={sound ? 'Stop the music' : 'Play quiet music'}>
            {sound ? 'Music on' : 'Music off'}
          </button>
          {guided && (
            <button type="button" className="gx-key-btn" aria-expanded={guide} onClick={() => setGuide((g) => !g)} title="Explain this  ?">
              {guide ? 'Hide the explanation' : 'How this works'}
            </button>
          )}
        </div>
        {world && (
          <div className="gx-crumb">
            <h1>{world.name}</h1>
            <p>{world.blurb}</p>
          </div>
        )}
      </header>

      <ModeSlot.Provider value={modes}>
        <ToolSlot.Provider value={slot}>
          <ReadoutSlot.Provider value={readout}>
            <InsetSlot.Provider value={inset}>
              <GuideSlot.Provider value={open ? guideEl : null}>
                <main className="gx-portal" key={route} data-guide={open ? 'open' : undefined}>
                  {!world || !View ? (
                    <Index onEnter={(id, x, y) => go(id, x, y)} />
                  ) : world.legacy ? (
                    <div className="gx-legacy">
                      <Suspense fallback={loading}>
                        <View />
                      </Suspense>
                    </div>
                  ) : (
                    <>
                      <div className="gx-deck">
                        <Suspense fallback={loading}>
                          <View />
                        </Suspense>
                      </div>
                      <aside className="gx-rail" aria-label="Notes">
                        <section className="gx-sec">
                          <h2>Inputs</h2>
                          <div className="gx-sec-body" ref={setSlot} />
                        </section>
                        <section className="gx-sec">
                          <h2>Results</h2>
                          <div className="gx-sec-body" ref={setReadout} />
                        </section>
                        <section className="gx-sec">
                          <h2>Plot</h2>
                          <div className="gx-sec-body" ref={setInset} />
                        </section>
                      </aside>
                      <aside className="gx-guide" data-open={open} aria-label="How this lab works" inert={!open}>
                        <div className="gx-guide-head">
                          <button type="button" className="gx-x" aria-label="Hide the explanation" onClick={() => setGuide(false)}>
                            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
                              <path d="M2 2.4c3 3.2 6.4 6 9.8 9.4M11.6 2.2C8.4 5.6 5.4 8.6 2.4 11.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" fill="none" />
                            </svg>
                          </button>
                        </div>
                        <div className="gx-guide-slot">
                          <div ref={setGuideEl} />
                          {world && <WorldNotes id={world.id} />}
                        </div>
                      </aside>
                    </>
                  )}
                </main>
              </GuideSlot.Provider>
            </InsetSlot.Provider>
          </ReadoutSlot.Provider>
        </ToolSlot.Provider>
      </ModeSlot.Provider>

      <Ledge current={world?.id ?? null} onGo={go} />
    </div>
  )
}

/** Every lab, listed along the foot of the screen. */
function Ledge({ current, onGo }: { current: string | null; onGo: (id: string, x: number, y: number) => void }) {
  return (
    <nav className="gx-ledge" aria-label="Labs">
      {WORLDS.map((w, i) => (
        <a
          key={w.id}
          href={`#/${w.id}`}
          className="gx-stick"
          aria-current={current === w.id ? 'page' : undefined}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
            e.preventDefault()
            if (current === w.id) return
            const r = e.currentTarget.getBoundingClientRect()
            onGo(w.id, r.left + r.width / 2, r.top + r.height / 2)
          }}
        >
          {w.name}
        </a>
      ))}
    </nav>
  )
}

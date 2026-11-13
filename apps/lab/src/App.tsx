import { type ComponentType, type LazyExoticComponent, type MouseEvent, Suspense, lazy, useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { Home } from './Home.tsx'
import { reducedMotion } from './lib/hooks.ts'
import { setHome } from './lib/nav.ts'

const LABS = [
  { id: 'atlas', name: 'Clock ladder', blurb: 'Every clock, one scale', glyph: '◎', load: () => import('./labs/Atlas.tsx') },
  { id: 'speed', name: 'Speed', blurb: 'Lorentz factor, light clocks, the sky at 0.99c', glyph: '➝', load: () => import('./labs/Speed.tsx') },
  { id: 'journey', name: 'Journeys', blurb: 'Rockets, twins and spacetime diagrams', glyph: '⟋', load: () => import('./labs/Journey.tsx') },
  { id: 'gravity', name: 'Gravity wells', blurb: 'Clocks near stars, planets and dead stars', glyph: '◡', load: () => import('./labs/Gravity.tsx') },
  { id: 'hole', name: 'Black holes', blurb: 'Ray-traced hole, orbits, spin and Miller’s planet', glyph: '●', stage: true, load: () => import('./labs/BlackHole.tsx') },
  { id: 'horizon', name: 'Event horizon', blurb: 'Fall through the horizon and watch the light', glyph: '◐', load: () => import('./labs/Horizon.tsx') },
  { id: 'earth', name: 'Earth & GPS', blurb: 'Satellites, altitude, flights, optical clocks', glyph: '⊕', load: () => import('./labs/Earth.tsx') },
  { id: 'cosmos', name: 'Cosmos', blurb: 'Redshift, the age of light, stretched supernovae', glyph: '✦', load: () => import('./labs/Cosmos.tsx') },
  { id: 'frontiers', name: 'Frontiers', blurb: 'Warp drives, wormholes, Hawking light, chirps, tests of GR', glyph: '∞', load: () => import('./labs/Frontiers.tsx') },
  { id: 'bench', name: 'Workbench', blurb: 'Sweeps, exports, raw protocol', glyph: '⌗', load: () => import('./labs/Bench.tsx') },
] as const

type LabId = (typeof LABS)[number]['id']
type Route = LabId | 'home'

/**
 * Labs whose code has arrived. A `lazy` component suspends once on first render even when its module
 * is already loaded, and React holds a revealed fallback for up to 300 ms, so a loaded lab is rendered
 * directly instead.
 */
const ready: Partial<Record<LabId, ComponentType>> = {}
const fetchLab = (l: (typeof LABS)[number]) =>
  l.load().then((m) => {
    ready[l.id] = m.default as ComponentType
    return m
  })
const views = Object.fromEntries(LABS.map((l) => [l.id, lazy(() => fetchLab(l))])) as unknown as Record<LabId, LazyExoticComponent<ComponentType>>

const fromHash = (): Route => {
  const id = location.hash.replace(/^#\/?/, '').split('?')[0]
  return (LABS.find((l) => l.id === id)?.id ?? 'home') as Route
}

const IN = 'cubic-bezier(.77,0,.175,1)'
const SETTLE = 'cubic-bezier(.32,.72,0,1)'
let crossings = 0

/**
 * Waits (briefly) until a lazily loaded lab has replaced its loading spinner. It polls with timers,
 * not animation frames: the browser renders nothing while a view transition's update runs, so a
 * frame callback would never fire and the transition would hang until the browser aborts it.
 */
function settled(ms = 400) {
  const end = performance.now() + ms
  return new Promise<void>((done) => {
    const check = () => (!document.querySelector('.loading') || performance.now() > end ? done() : setTimeout(check, 8))
    setTimeout(check, 0)
  })
}

/** A circular portal from the point that was clicked: opening into a lab, closing back home. */
function portal(apply: () => Promise<void>, x: number, y: number, entering: boolean) {
  if (!document.startViewTransition || reducedMotion()) {
    void apply()
    return
  }
  const far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))
  const open = [`circle(0px at ${x}px ${y}px)`, `circle(${far}px at ${x}px ${y}px)`]
  const crossing = ++crossings
  document.documentElement.classList.toggle('leaving', !entering)
  const t = document.startViewTransition(apply)
  void t.ready
    .then(() => {
      const play = (pseudo: string, frames: Keyframe[], duration: number, easing: string) =>
        document.documentElement.animate(frames, { pseudoElement: pseudo, duration, easing, fill: 'both' })
      const from = `${x}px ${y}px`
      const OLD = '::view-transition-old(root)'
      const NEW = '::view-transition-new(root)'
      if (entering) {
        play(NEW, [{ clipPath: open[0], transform: 'scale(.94)', transformOrigin: from }, { clipPath: open[1], transform: 'none', transformOrigin: from }], 620, IN)
        play(OLD, [{ transform: 'none', opacity: 1, transformOrigin: from }, { transform: 'scale(1.35)', opacity: 0.3, transformOrigin: from }], 620, IN)
      } else {
        play(OLD, [{ clipPath: open[1], transform: 'none', transformOrigin: from }, { clipPath: open[0], transform: 'scale(.92)', transformOrigin: from }], 420, SETTLE)
        play(NEW, [{ transform: 'scale(1.08)', opacity: 0.5, transformOrigin: from }, { transform: 'none', opacity: 1, transformOrigin: from }], 420, SETTLE)
      }
    })
    .catch(() => {})
  void t.finished.finally(() => {
    if (crossing === crossings) document.documentElement.classList.remove('leaving')
  })
}

export function App() {
  const [route, setRoute] = useState<Route>(fromHash)
  useEffect(() => {
    const on = () => setRoute(fromHash())
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  useEffect(() => {
    const l = LABS.find((x) => x.id === route)
    document.title = l ? `${l.name} · Gravity` : 'Gravity · time, light and curved spacetime'
    document.querySelector('main')?.scrollTo({ top: 0 })
    if (route !== 'home') return
    // Fetch every lab once the landing has settled, so the first crossing does not wait.
    const id = setTimeout(() => LABS.forEach((x) => void fetchLab(x)), 1500)
    return () => clearTimeout(id)
  }, [route])

  const go = (to: Route, x: number, y: number) => {
    const lab = LABS.find((l) => l.id === to)
    portal(
      async () => {
        if (lab) await fetchLab(lab)
        flushSync(() => {
          history.pushState(null, '', to === 'home' ? '#/' : `#/${to}`)
          setRoute(to)
        })
        if (lab) await settled()
      },
      x,
      y,
      to !== 'home',
    )
  }
  setHome((x, y) => go('home', x, y))
  const home = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
    e.preventDefault()
    go('home', e.clientX, e.clientY)
  }

  if (route === 'home') return <Home doors={LABS} onEnter={(id, x, y) => go(id as LabId, x, y)} />
  const lab = route
  const View = ready[lab] ?? views[lab]
  // Stage labs fill the window and carry their own way back to the map.
  if (LABS.find((l) => l.id === lab && 'stage' in l))
    return (
      <Suspense fallback={<div className="loading" aria-label="Loading" />}>
        <View />
      </Suspense>
    )
  return (
    <div className="app">
      <nav className="rail" aria-label="Labs">
        <a className="brand" href="#/" onClick={home}>
          <img src="/mark.svg" width="28" height="28" alt="" />
          <span>
            <b>Gravity</b>
            <small>math · engine · light</small>
          </span>
        </a>
        <ul>
          {LABS.map((l) => (
            <li key={l.id}>
              <a href={`#/${l.id}`} aria-current={l.id === lab ? 'page' : undefined}>
                <span className="glyph" aria-hidden>
                  {l.glyph}
                </span>
                <span className="rail-text">
                  <span>{l.name}</span>
                  <small>{l.blurb}</small>
                </span>
              </a>
            </li>
          ))}
        </ul>
        <p className="rail-foot">
          Computed in your browser by a Rust engine compiled to WebAssembly. Every number says how it was obtained:{' '}
          <span className="tag tag-exact">exact</span> <span className="tag tag-pn">1PN</span> <span className="tag tag-leading">leading</span>{' '}
          <span className="tag tag-numerical">numerical</span>
        </p>
      </nav>
      <main>
        <Suspense fallback={<div className="loading" aria-label="Loading" />}>
          <View />
        </Suspense>
      </main>
    </div>
  )
}

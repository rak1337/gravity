import { type ComponentType, type LazyExoticComponent, Suspense, lazy, useEffect, useState } from 'react'

const LABS = [
  { id: 'atlas', name: 'Clock ladder', blurb: 'Every clock, one scale', glyph: '◎', load: () => import('./labs/Atlas.tsx') },
  { id: 'speed', name: 'Speed', blurb: 'Lorentz factor, light clocks, the sky at 0.99c', glyph: '➝', load: () => import('./labs/Speed.tsx') },
  { id: 'journey', name: 'Journeys', blurb: 'Rockets, twins and spacetime diagrams', glyph: '⟋', load: () => import('./labs/Journey.tsx') },
  { id: 'gravity', name: 'Gravity wells', blurb: 'Clocks near stars, planets and dead stars', glyph: '◡', load: () => import('./labs/Gravity.tsx') },
  { id: 'hole', name: 'Black holes', blurb: 'Ray-traced hole, orbits, spin and Miller’s planet', glyph: '●', load: () => import('./labs/BlackHole.tsx') },
  { id: 'earth', name: 'Earth & GPS', blurb: 'Satellites, altitude, flights, optical clocks', glyph: '⊕', load: () => import('./labs/Earth.tsx') },
  { id: 'cosmos', name: 'Cosmos', blurb: 'Redshift, the age of light, stretched supernovae', glyph: '✦', load: () => import('./labs/Cosmos.tsx') },
  { id: 'bench', name: 'Workbench', blurb: 'Sweeps, exports, raw protocol', glyph: '⌗', load: () => import('./labs/Bench.tsx') },
] as const

type LabId = (typeof LABS)[number]['id']

const views = Object.fromEntries(LABS.map((l) => [l.id, lazy(l.load)])) as unknown as Record<LabId, LazyExoticComponent<ComponentType>>

const fromHash = (): LabId => {
  const id = location.hash.replace(/^#\/?/, '').split('?')[0]
  return (LABS.find((l) => l.id === id)?.id ?? 'atlas') as LabId
}

export function App() {
  const [lab, setLab] = useState<LabId>(fromHash)
  useEffect(() => {
    const on = () => setLab(fromHash())
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  useEffect(() => {
    const l = LABS.find((x) => x.id === lab)!
    document.title = lab === 'atlas' ? 'Proper Time' : `${l.name} · Proper Time`
    document.querySelector('main')?.scrollTo({ top: 0 })
  }, [lab])
  const View = views[lab]
  return (
    <div className="app">
      <nav className="rail" aria-label="Labs">
        <a className="brand" href="#/atlas">
          <img src="/mark.svg" width="28" height="28" alt="" />
          <span>
            <b>Proper Time</b>
            <small>a relativity laboratory</small>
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
          <span className="tag tag-exact">exact</span> <span className="tag tag-pn">1PN</span>{' '}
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

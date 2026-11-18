// Every world, in the order the index lists them (motion first, then gravity, horizons and the
// universe), with which worlds share mathematics with it.
// `legacy` worlds still render their old page inside the new shell until they are rebuilt.

import type { ComponentType } from 'react'

export interface World {
  id: string
  name: string
  /** The index section it sits in. */
  group: 'Motion' | 'Gravity' | 'Horizons' | 'Universe' | 'Engine'
  /** One line on the index. Words only: no number here is a result. */
  blurb: string
  legacy?: boolean
  load: () => Promise<{ default: ComponentType }>
}

export const WORLDS: readonly World[] = [
  { id: 'speed', name: 'Speed', group: 'Motion', blurb: 'Fly a light clock past one at rest and watch the sky crowd forward.', load: () => import('../worlds/Speed.tsx') },
  { id: 'journey', name: 'Journeys', group: 'Motion', blurb: 'Thrust out, flip, come home. The traveller is the one who aged less.', load: () => import('../worlds/Journey.tsx') },
  { id: 'earth', name: 'Earth & GPS', group: 'Gravity', blurb: 'Height makes a satellite clock fast, speed makes it slow. Which wins?', load: () => import('../worlds/Earth.tsx') },
  { id: 'atlas', name: 'Clock ladder', group: 'Gravity', blurb: 'Every clock on one ladder, from a lifted tabletop to a quasar.', load: () => import('../worlds/Atlas.tsx') },
  { id: 'gravity', name: 'Gravity wells', group: 'Gravity', blurb: 'Lower a clock into a curved well and see what depth does to it.', load: () => import('../worlds/Gravity.tsx') },
  { id: 'hole', name: 'Black holes', group: 'Horizons', blurb: 'A ray-traced spinning hole. Fly round it, fall in, shoot light at it.', load: () => import('../worlds/Hole.tsx') },
  { id: 'horizon', name: 'Event horizon', group: 'Horizons', blurb: 'Fall through the horizon to the singularity, photon by photon.', load: () => import('../worlds/Horizon.tsx') },
  { id: 'cosmos', name: 'Cosmos', group: 'Universe', blurb: 'Stretched light: the distant universe plays in slow motion.', load: () => import('../worlds/Cosmos.tsx') },
  { id: 'frontiers', name: 'Frontiers', group: 'Universe', blurb: 'Warp bubbles, evaporating holes, chirps, and the tests that box them in.', load: () => import('../worlds/Frontiers.tsx') },
  { id: 'bench', name: 'Workbench', group: 'Engine', blurb: 'Sweep any operation of the engine and export the table.', load: () => import('../worlds/Bench.tsx') },
]

/** Worlds that share a piece of mathematics. */
export const EDGES: readonly (readonly [string, string])[] = [
  ['speed', 'journey'],
  ['speed', 'earth'],
  ['earth', 'atlas'],
  ['atlas', 'gravity'],
  ['earth', 'cosmos'],
  ['gravity', 'hole'],
  ['hole', 'horizon'],
  ['gravity', 'horizon'],
  ['hole', 'frontiers'],
  ['cosmos', 'frontiers'],
  ['journey', 'atlas'],
  ['bench', 'atlas'],
  ['bench', 'journey'],
]

export const byId = (id: string) => WORLDS.find((w) => w.id === id)

/** "06": a world's place on the index. */
export const code = (id: string) => String(WORLDS.findIndex((w) => w.id === id) + 1).padStart(2, '0')

export const neighbours = (id: string) =>
  EDGES.flatMap(([a, b]) => (a === id ? [b] : b === id ? [a] : []))
    .map(byId)
    .filter((w): w is World => !!w)
    .sort((a, b) => WORLDS.indexOf(a) - WORLDS.indexOf(b))

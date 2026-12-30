// Every world, in the order the index lists them (motion first, then gravity, horizons and the
// universe), with which worlds share mathematics with it.

import type { ComponentType } from 'react'

export interface World {
  id: string
  name: string
  /** One line on the index. Words only: no number here is a result. */
  blurb: string
  load: () => Promise<{ default: ComponentType }>
}

export const WORLDS: readonly World[] = [
  { id: 'speed', name: 'Speed', blurb: 'Fly a light clock past one at rest and watch the sky crowd forward.', load: () => import('../worlds/Speed.tsx') },
  { id: 'journey', name: 'Journeys', blurb: 'Thrust out, flip, come home. The traveller is the one who aged less.', load: () => import('../worlds/Journey.tsx') },
  { id: 'earth', name: 'Earth & GPS', blurb: 'Height makes a satellite clock fast, speed makes it slow. Which wins?', load: () => import('../worlds/Earth.tsx') },
  { id: 'atlas', name: 'Clock ladder', blurb: 'Every clock on one ladder, from a lifted tabletop to a quasar.', load: () => import('../worlds/Atlas.tsx') },
  { id: 'gravity', name: 'Gravity wells', blurb: 'Lower a clock into a curved well and see what depth does to it.', load: () => import('../worlds/Gravity.tsx') },
  { id: 'hole', name: 'Black holes', blurb: 'A ray-traced spinning hole. Fly round it, fall in, shoot light at it.', load: () => import('../worlds/Hole.tsx') },
  { id: 'horizon', name: 'Event horizon', blurb: 'Fall through the horizon to the singularity, photon by photon.', load: () => import('../worlds/Horizon.tsx') },
  { id: 'cosmos', name: 'Cosmos', blurb: 'Stretched light: the distant universe plays in slow motion.', load: () => import('../worlds/Cosmos.tsx') },
  { id: 'frontiers', name: 'Frontiers', blurb: 'Warp bubbles, evaporating holes, chirps, and the tests that box them in.', load: () => import('../worlds/Frontiers.tsx') },
  { id: 'bench', name: 'Workbench', blurb: 'Sweep any operation of the engine and export the table.', load: () => import('../worlds/Bench.tsx') },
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

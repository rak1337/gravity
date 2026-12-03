// The film's shots, smallest first, and the words for each. A shot frames one engine stage at one
// size; neighbouring shots on the same stage zoom without a cut. Every number in the words is a
// fact the engine returned for that stage, read through `f`.

import type { ZoomStage, ZoomStageId } from '@gravity/engine'
import { sci } from '../lib/format.ts'
import { PRINT, type Rgb } from '../lib/ink2d.ts'

export interface Shot {
  key: string
  stage: ZoomStageId
  /** Short name on the scale ladder. */
  name: string
  /** View radius, in the stage's length unit. */
  view: number
  /** Stage time per second of film. */
  rate: number
  /** How much of the past each body trails behind it in the carried (3D) view, stage time. */
  trail: number
  /** Time shown up the spacetime (4D) view, stage time. */
  window: number
  /** Seconds the film holds here before moving out. */
  hold: number
  /** A planet the shot is framed on, by track id, instead of the stage's centre. */
  aim?: string
  title: string
  line: (s: ZoomStage, f: Facts) => string
}

/** A moon's period as the engine gives it, days. */
const days = (s: ZoomStage, id: string): string => {
  const m = s.moons?.find((x) => x.id === id)
  return m ? sci(Math.abs(m.period_d), 3) : '?'
}

export type Facts = (id: string | null, key: string, digits?: number) => string

export const SHOTS: Shot[] = [
  {
    key: 'moon',
    stage: 'earth',
    name: 'The Moon',
    view: 5.4e5,
    rate: 1.6,
    trail: 1.2,
    window: 29.6,
    hold: 14,
    title: 'The Earth and the Moon',
    line: (_, f) =>
      `The Moon goes round once every ${f(null, 'moon_period_d')} days at about ${f('moon', 'speed_kms')} km/s. Both swing round a shared centre that stays inside the Earth, and the pair moves on round the Sun as one.`,
  },
  {
    key: 'jupiter',
    stage: 'planets',
    name: "Jupiter's moons",
    aim: 'jupiter',
    view: 0.0108,
    rate: 0.0024,
    trail: 0.0006,
    window: 0.05,
    hold: 14,
    title: 'Jupiter and its moons',
    line: (s) =>
      `Io goes round Jupiter every ${days(s, 'io')} days, Europa every ${days(s, 'europa')}, Ganymede every ${days(s, 'ganymede')} and Callisto every ${days(s, 'callisto')}. Jupiter carries all four round the Sun, and the Sun carries them all through the galaxy.`,
  },
  {
    key: 'saturn',
    stage: 'planets',
    name: "Saturn's moons",
    aim: 'saturn',
    view: 0.0105,
    rate: 0.004,
    trail: 0.0008,
    window: 0.08,
    hold: 14,
    title: 'Saturn and its moons',
    line: (s) =>
      `Titan, larger than Mercury, takes ${days(s, 'titan')} days to go round Saturn; Mimas, just outside the rings, takes ${days(s, 'mimas')}. Each orbit lies in Saturn's equator, tipped with the planet.`,
  },
  {
    key: 'inner',
    stage: 'planets',
    name: 'Inner planets',
    view: 2.1,
    rate: 0.24,
    trail: 1.6,
    window: 6,
    hold: 13,
    title: 'Round the Sun',
    line: (_, f) =>
      `The Sun is not standing still. It carries every planet through the galaxy at ${f(null, 'sun_speed_kms')} km/s, ${f(null, 'sun_au_per_yr')} AU a year, so each orbit is stretched into a long spiral behind it.`,
  },
  {
    key: 'outer',
    stage: 'planets',
    name: 'Outer planets',
    view: 36,
    rate: 0.9,
    trail: 9,
    window: 12,
    hold: 12,
    title: 'The whole planetary system',
    line: (_, f) =>
      `The planets' plane is tipped ${f(null, 'ecliptic_tilt_deg')}° to the galaxy's disc. Neptune barely moves in twelve years, but the Sun drags it ${f(null, 'sun_au_per_yr')} AU on every year.`,
  },
  {
    key: 'neighbours',
    stage: 'neighbours',
    name: 'Nearby stars',
    view: 7.5,
    rate: 42,
    trail: 28,
    window: 1560,
    hold: 20,
    title: 'Among the neighbouring stars',
    line: (_, f) =>
      `Against its neighbours the Sun drifts at ${f(null, 'sun_lsr_kms')} km/s toward Hercules. They are all moving too, so the nearest star keeps changing: Gliese 710 will pass ${f('gliese_710', 'closest_pc')} pc from us in ${f('gliese_710', 'closest_kyr')} thousand years.`,
  },
  {
    key: 'galaxy',
    stage: 'galaxy',
    name: 'The galaxy',
    view: 11,
    rate: 17,
    trail: 240,
    window: 500,
    hold: 18,
    title: 'Round the Milky Way',
    line: (_, f) =>
      `One lap round the centre takes ${f(null, 'period_azimuthal_myr')} million years, and the Sun has made about ${f(null, 'orbits_since_birth', 2)} of them. On the way it bobs through the disc, rising ${f(null, 'z_max_pc')} pc above the midplane, once every ${f(null, 'period_vertical_myr')} million years.`,
  },
  {
    key: 'local_group',
    stage: 'local_group',
    name: 'Andromeda',
    view: 820,
    rate: 0.55,
    trail: 4,
    window: 10,
    hold: 16,
    title: 'The Milky Way and Andromeda',
    line: (_, f) =>
      `Andromeda is ${f(null, 'separation_now_kpc')} kpc away and closing. The two galaxies first swing past each other in ${f(null, 'first_pericentre_gyr')} billion years, ${f(null, 'pericentre_kpc')} kpc apart, then fall back together.`,
  },
  {
    key: 'flow',
    stage: 'flow',
    name: 'The flow',
    view: 115,
    rate: 0.6,
    trail: 10,
    window: 10,
    hold: 14,
    title: 'Falling toward the Great Attractor',
    line: (_, f) =>
      `The Local Group moves at ${f(null, 'lg_cmb_kms')} km/s against the cosmic background, ${f(null, 'towards_norma_kms')} km/s of it toward the Norma Cluster. Yet Norma recedes at ${f(null, 'norma_recession_kms')} km/s with the expansion, so ${f(null, 'end_gyr', 2)} billion years from now it is ${f(null, 'norma_end_mpc')} Mpc away. We fall toward it and never arrive.`,
  },
  {
    key: 'universe',
    stage: 'universe',
    name: 'Expansion',
    view: 11,
    rate: 1.1,
    trail: 2.5,
    window: 30,
    hold: 22,
    title: 'Everything moving apart',
    line: (_, f) =>
      `The galaxies keep their places while the space between them grows. The expansion has been speeding up since ${f(null, 't_accelerate_gyr')} billion years after the Big Bang. Today is ${f(null, 'age_now_gyr')} billion years after it.`,
  },
]

export const DIMS = [
  { key: 1, name: 'Distance', hint: 'How far each thing is from the centre, on one line' },
  { key: 2, name: 'Held still', hint: 'Seen from above, with the centre held still' },
  { key: 3, name: 'Carried', hint: 'In depth, with the centre carried along: every orbit becomes a spiral' },
  { key: 4, name: 'Spacetime', hint: 'Time runs up the page: each body draws its worldline' },
] as const
export type Dim = 1 | 2 | 3 | 4

/** Row names and the words for each label on the timeline. */
export const ROWS: Record<string, string> = {
  you: 'Your sky',
  moon: 'The Moon',
  earth: 'Earth to the Sun',
  closest: 'Closest passes',
  nearest: 'Nearest star',
  sun: 'The Sun',
  orbit: 'Distance to the centre',
  pair: 'Andromeda',
  expansion: 'Expansion',
}

const WORDS: Record<string, string> = {
  day: 'Day',
  night: 'Night',
  sunward: 'Sunward half',
  nightward: 'Night half',
  new_moon: 'New moon',
  full_moon: 'Full moon',
  perigee: 'Moon nearest',
  apogee: 'Moon farthest',
  perihelion: 'Nearest the Sun',
  aphelion: 'Farthest from the Sun',
  north: 'North of the plane',
  south: 'South of the plane',
  midplane: 'Through the midplane',
  pericentre: 'Nearest pass',
  apocentre: 'Farthest out',
  closing: 'Closing',
  separating: 'Moving apart',
  decelerating: 'Slowing',
  accelerating: 'Speeding up',
  today: 'Today',
}

export function word(id: string, stage: ZoomStage): string {
  if (WORDS[id]) {
    if (stage.id === 'universe' && id === 'accelerating') return 'Speeding up'
    if (stage.id === 'planets' && (id === 'north' || id === 'south')) return id === 'north' ? 'Above the Sun' : 'Below the Sun'
    return WORDS[id]
  }
  return stage.tracks.find((t) => t.id === id)?.name ?? id
}

/** A stage time as words: days from now, years, or years after the Big Bang. */
export function when(stage: ZoomStage, t: number): string {
  const d = t - stage.now
  if (stage.id === 'universe') return `${sci(t, 3)} billion years after the Big Bang`
  const unit: Record<string, [string, string]> = {
    d: ['day', 'days'],
    yr: ['year', 'years'],
    kyr: ['thousand years', 'thousand years'],
    Myr: ['million years', 'million years'],
    Gyr: ['billion years', 'billion years'],
  }
  const [one, many] = unit[stage.t_unit] ?? ['', '']
  if (Math.abs(d) < 1e-9) return 'Now'
  const n = sci(Math.abs(d), 3)
  const u = n === '1.00' ? one : many
  return d > 0 ? `${n} ${u} from now` : `${n} ${u} ago`
}

/** A span of stage time as words. */
export function long(stage: ZoomStage, dt: number): string {
  const unit: Record<string, string> = { d: 'days', yr: 'years', kyr: 'thousand years', Myr: 'million years', Gyr: 'billion years' }
  if (stage.t_unit === 'd' && dt < 1) return `${sci(dt * 24, 3)} hours`
  if (stage.t_unit === 'yr' && dt < 1) return `${sci(dt * 365.25, 3)} days`
  return `${sci(dt, 3)} ${unit[stage.t_unit] ?? ''}`
}

/** Each body's ink. Decoration only. */
const C: Record<string, Rgb> = {
  sun: PRINT.gold,
  earth: PRINT.azure,
  moon: PRINT.foam,
  you: PRINT.vermilion,
  mercury: [190, 180, 170],
  venus: [255, 226, 160],
  mars: PRINT.vermilion,
  jupiter: [255, 182, 120],
  saturn: [236, 206, 140],
  uranus: PRINT.teal,
  neptune: PRINT.cobalt,
  pluto: [214, 190, 168],
  milky_way: PRINT.foam,
  andromeda: PRINT.violet,
  local_group: PRINT.gold,
  centre: PRINT.magenta,
}
/** Rough photosphere temperatures for the nearby stars' colours. */
export const STAR_T: Record<string, number> = {
  proxima: 3040,
  alpha_cen: 5790,
  barnard: 3130,
  wolf_359: 2800,
  lalande_21185: 3550,
  sirius: 9940,
  eps_eridani: 5080,
  ross_248: 2800,
  procyon: 6530,
  tau_ceti: 5340,
  gliese_445: 3400,
  altair: 7550,
  gliese_710: 4250,
}
export const inkOf = (id: string, stage: ZoomStageId): Rgb => {
  if (stage === 'universe' && id === 'galaxy') return PRINT.foam
  if (stage === 'flow' && id !== 'local_group') return id === 'norma' ? PRINT.magenta : PRINT.violet
  return C[id] ?? PRINT.foam
}

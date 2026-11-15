// The film's script: chapters on one timeline, each with its narration, its scene for the
// shader (as a function of how far through the chapter we are), its overlay and its music.
// The narration carries no numbers. Numbers come only from the engine, through `readings`.
import { ask } from '../lib/engine.ts'
import { duration, fix } from '../lib/format.ts'
import { REST, type Scene } from './voyage.ts'

export type Overlay = 'none' | 'open' | 'sheet' | 'ticks' | 'clocks' | 'orbits' | 'well' | 'wave' | 'hole' | 'fall' | 'home'

export interface Line {
  at: number
  until: number
  text: string
}

export interface Chapter {
  id: string
  title: string
  start: number
  end: number
  mood: string
  overlay: Overlay
  lines: Line[]
  scene: (u: number) => Scene
  /** Key into the readings, shown in the second half of the chapter. */
  reading?: string
}

const ease = (u: number) => u * u * (3 - 2 * u)
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const at = (u: number, a: number, b: number) => ease(clamp((u - a) / (b - a)))

const s = (o: Partial<Scene>): Scene => ({ ...REST, ...o })

// Lines are timed relative to the chapter start; `chain` lays the chapters end to end.
type Def = Omit<Chapter, 'start' | 'end' | 'lines'> & { len: number; lines: [number, number, string][] }
const lines = (...ls: [number, number, string][]) => ls

function chain(defs: Def[]): Chapter[] {
  let t = 0
  return defs.map(({ len, lines: ls, ...d }) => {
    const start = t
    t += len
    return { ...d, start, end: t, lines: ls.map(([a, b, text]) => ({ at: start + a, until: start + b, text })) }
  })
}

/** When the ship drops out of the light-speed tunnel, in seconds from the start. The score lands its
 *  first chord on the same moment. */
export const ARRIVAL = 8.6

export const CHAPTERS: Chapter[] = chain([
  {
    // Black, one point of light, a rush down a tunnel of streaks, and the sky opening around it.
    id: 'open',
    title: 'Spacetime',
    len: 18,
    mood: 'open',
    overlay: 'open',
    lines: lines(),
    scene: (u) => {
      const t = u * 18
      const run = at(t, 1.6, 7.6)
      const out = at(t, ARRIVAL - 0.25, ARRIVAL + 5.5)
      return s({
        speed: 0.2 + run * 3.2 - out * 3.1,
        warp: run * 0.95 - out * 0.95,
        beta: run * 0.55 - out * 0.55,
        neb: 0.9,
        hue: 0.12,
        exposure: 1 + (1 - out) * run * 0.25,
        fade: 1 - at(t, 1.8, 6) * 0.7 - out * 0.3,
        roll: run * 0.3 - out * 0.3 + at(t, ARRIVAL, 18) * 0.02,
      })
    },
  },
  {
    // Space: the stage itself, wide and still-looking, which turns out to stretch and bend.
    id: 'space',
    title: 'Space',
    len: 30,
    mood: 'space',
    overlay: 'sheet',
    lines: lines([2, 9.5, 'Space looks like an empty stage. It is not.'], [11, 19, 'It stretches. It bends. It carries everything inside it along.'], [20.5, 28, 'And it is woven together with time.']),
    scene: (u) => s({ speed: 0.18 + u * 0.12, neb: 0.75, hue: 0.4 - u * 0.25, gal: 0.55 - u * 0.4, roll: 0.02 + u * 0.06 }),
  },
  {
    id: 'time',
    title: 'Time',
    len: 30,
    mood: 'time',
    overlay: 'ticks',
    lines: lines([2, 9.5, 'Every clock you have ever owned has kept its own time.'], [11, 18.5, 'Nobody notices, because where we live the differences are tiny.'], [20, 27.5, 'Leave home, and they stop being tiny.']),
    scene: (u) => s({ speed: 0.25 + u * 0.15, neb: 0.9, hue: 0.12 + u * 0.05, roll: 0.08 - u * 0.04 }),
  },
  {
    id: 'wells',
    title: 'Gravity',
    len: 42,
    mood: 'wells',
    overlay: 'well',
    reading: 'sun',
    lines: lines([3, 11, 'Every mass bends space and time into a well.'], [12, 21, 'The deeper a clock sits, the slower it ticks, and light climbing out loses colour.'], [22, 31, 'At the surface of the Sun the slowing is small, and it has been measured.'], [32, 40, 'Now imagine a well with no floor.']),
    scene: (u) => s({ speed: 0.16, neb: 0.55, hue: 0.65, body: [1 - at(u, 0.93, 0.99), -0.05, 0.05 - u * 0.02, (0.2 + u * 0.05) * (1 - 0.94 * at(u, 0.8, 0.92))], bodyKind: 1, exposure: 0.85, roll: 0.1 + u * 0.06 }),
  },
  {
    id: 'hole',
    title: 'The hole',
    len: 50,
    mood: 'hole',
    overlay: 'hole',
    reading: 'hover',
    lines: lines([4, 12, 'Squeeze enough mass into a small enough space and the well has no bottom.'], [13, 22, 'Light orbits it. The far side of the disk is lifted into view above and below.'], [23, 32, 'The side rushing toward you blazes. The side moving away fades.'], [34, 44, 'A clock held just above the edge almost stops, as seen from far away.']),
    scene: (u) => s({ speed: 0.08, neb: 0.5, hue: 0.5, hole: [1, 34 - u * 12, 0.1 + u * 0.06, 1], roll: 0.16 - u * 0.1 }),
  },
  {
    id: 'falling',
    title: 'Falling',
    len: 42,
    mood: 'falling',
    overlay: 'fall',
    reading: 'fall',
    lines: lines([3, 11, 'Fall in, and nothing marks the moment you cross.'], [12, 21, 'Your own watch ticks on as normal. Outside, they see you slow, redden and freeze.'], [22, 31, 'The outside universe crowds into a shrinking circle above you.'], [32, 40, 'From the edge to the centre takes moments, on your own watch.']),
    scene: (u) => s({ speed: 0.1, neb: 0.5, hue: 0.55, hole: [1, Math.exp(Math.log(22) + (Math.log(1.7) - Math.log(22)) * ease(u)), 0.16 + u * 0.3, 1], roll: 0.06 + u * 0.7, fade: at(u, 0.86, 1) }),
  },
  {
    // Time dilation: out of the dark and up to speed.
    id: 'speed',
    title: 'Time dilation',
    len: 46,
    mood: 'speed',
    overlay: 'clocks',
    reading: 'gamma',
    lines: lines([3, 11, 'Gravity is one way to slow a clock. Speed is the other.'], [12, 21, 'Inside a moving clock, light has a longer, slanted path to run.'], [24, 33, 'Close to the speed of light, the sky crowds ahead of you and turns blue.'], [35, 44, 'Nothing is wrong with the clock. Time itself is being shared differently.']),
    scene: (u) =>
      s({
        speed: 0.35 + at(u, 0.1, 0.7) * 1.6,
        warp: at(u, 0.45, 0.8) * 0.75 - at(u, 0.9, 1) * 0.5,
        beta: at(u, 0.15, 0.75) * 0.8,
        neb: 0.7,
        hue: 0.2 + u * 0.1,
        fade: 1 - at(u, 0, 0.1),
        roll: 0.05 + u * 0.12,
      }),
  },
  {
    id: 'earth',
    title: 'Home',
    len: 46,
    mood: 'earth',
    overlay: 'orbits',
    reading: 'gps',
    lines: lines([4, 12, 'At home, both happen at once. Clocks on the ground are held down by Earth.'], [13, 22, 'Satellites sit higher, so they run fast, and move quickly, so they run slow.'], [23, 32, 'Higher wins. Each satellite clock pulls ahead a little every day.'], [33, 43, 'Your phone’s map corrects for it, all the time, without telling you.']),
    scene: (u) => s({ speed: 0.12, neb: 0.45, hue: 0.0, body: [1, 0.12 - u * 0.04, -0.1, 0.36 + u * 0.03], bodyKind: 0, roll: 0.17 - u * 0.05 }),
  },
  {
    id: 'cosmos',
    title: 'Cosmos',
    len: 44,
    mood: 'cosmos',
    overlay: 'wave',
    reading: 'cosmos',
    lines: lines([4, 12, 'Step back far enough and space itself is stretching.'], [13, 22, 'Light from distant galaxies is drawn out on its way to us.'], [23, 32, 'We watch their clocks run slow, and their colours slide toward red.'], [33, 42, 'The further we look, the further back, the slower they seem.']),
    scene: (u) => s({ speed: 0.3 + u * 0.4, warp: 0.1, neb: 0.35, hue: 0.4 + u * 0.15, gal: 0.4 + at(u, 0, 0.5) * 0.8, red: at(u, 0.2, 0.9) * 0.55, fade: 1 - at(u, 0, 0.12), roll: -u * 0.1 }),
  },
  {
    id: 'return',
    title: 'Return',
    len: 34,
    mood: 'home',
    overlay: 'home',
    lines: lines([4, 12, 'Time is not one river we all float down together.'], [13, 21, 'Each of us carries our own, and they drift apart wherever we go.'], [22, 30, 'Go and measure yours.']),
    scene: (u) => s({ speed: 0.25 - u * 0.15, neb: 0.85, hue: 0.12, red: 0.3 - at(u, 0, 0.4) * 0.3, gal: 0.4 - u * 0.4, fade: at(u, 0.82, 1), roll: -0.1 + u * 0.1 }),
  },
])

export const LENGTH = CHAPTERS[CHAPTERS.length - 1]!.end

export const chapterAt = (t: number) => CHAPTERS.find((c) => t < c.end) ?? CHAPTERS[CHAPTERS.length - 1]!

/** A reading from the engine, as it should appear on screen: the sentence and where it came from. */
export interface Reading {
  text: string
  source: string
  /** Raw values the overlays need (for example the Lorentz factor for the light clocks). */
  value?: number
}

/** The speed the film flies at in the Speed chapter: an input, not a result. */
export const BETA = 0.8

/** Asks the engine for every number the film shows. Missing answers simply leave a gap. */
export async function readings(): Promise<Record<string, Reading>> {
  const out: Record<string, Reading> = {}
  const src = (model: string, kind: string) => `${model}, ${kind}`
  const [kin, scen, bodies, cosmo] = await Promise.all([ask('sr.kinematics', { beta: BETA }), ask('scenarios', {}), ask('bodies', {}), ask('cosmo.at', { z: 1 })])
  if (kin.ok) {
    const k = kin.result
    out.gamma = { text: `At eight tenths of light speed, a moving clock ticks once for every ${fix(k.gamma, 3)} ticks of yours.`, source: src(k.model, k.kind), value: k.gamma }
  }
  if (scen.ok) {
    const by = (id: string) => scen.result.find((x) => x.id === id)
    const gps = by('gps')
    if (gps) out.gps = { text: `A GPS clock gains ${duration(gps.per_day_s)} a day against one on the ground.`, source: src(gps.model, gps.kind) }
    const sun = by('sun-surface')
    if (sun) out.sun = { text: `A clock on the Sun’s surface loses ${duration(Math.abs(sun.per_day_s))} a day against one far away.`, source: src(sun.model, sun.kind) }
  }
  if (bodies.ok) {
    const sgr = bodies.result.find((b) => b.id === 'sgr-a')
    if (sgr) {
      const [hover, fall] = await Promise.all([ask('clock.rate', { body: 'sgr-a', r_over_rs: 1.05, motion: 'static' }), ask('horizon.fall', { mass_solar: sgr.mass_solar })])
      if (hover.ok) {
        const h = hover.result
        out.hover = { text: `Held at five per cent above the horizon of ${sgr.name}, a clock runs at ${fix(h.rate, 3)} of the rate of one far away.`, source: src(h.model, h.kind), value: h.rate }
      }
      if (fall.ok) {
        const f = fall.result
        out.fall = { text: `Falling into ${sgr.name}, the trip from the horizon to the centre takes ${duration(f.tau_horizon_to_singularity * f.time_unit_s)} on your own watch.`, source: src(f.model, f.kind) }
      }
    }
  }
  if (cosmo.ok) {
    const c = cosmo.result
    out.cosmos = { text: `Light that left a galaxy at redshift one shows its clocks running ${fix(c.dilation, 2)} times slower, sent ${fix(c.lookback_gyr, 1)} billion years ago.`, source: src(c.model, c.kind), value: c.dilation }
  }
  return out
}

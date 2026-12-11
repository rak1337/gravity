// Space: fly through a universe the engine builds galaxy by galaxy, with the real ones where they
// are seen (the Milky Way and its Sun, Andromeda, Triangulum, the Magellanic Clouds, M87) and an
// endless field of drawn ones round them. The galaxy you are in is drawn star by star; the rest are
// drawn from their shapes. Fall into a black hole and the engine's rule sends you somewhere else.
// Every number on screen is the engine's; the picture is the renderer's (render.ts).
import { useEffect, useMemo, useRef, useState } from 'react'
import type { GalaxyInfo, GalaxySystem, ResultOf, StarKind } from '@gravity/engine'
import { ask, channel, inline } from '../lib/engine.ts'
import { reducedMotion, useEngine, useFrame, useLatest, useSize } from '../lib/hooks.ts'
import { cross, dot, norm, rotate, type Reproj, type V3 } from '../lib/gl.ts'
import { SpacetimeRenderer, kerrGeometry } from '../lib/spacetime.ts'
import { duration, length, sci } from '../lib/format.ts'
import { GalaxyRenderer, type Body, type Other, type Shape, type View } from './render.ts'
import Motion from './Motion.tsx'
import { MotionScene } from './motionGL.ts'
import './galaxy.css'
import { dprCap } from '../lib/quality.ts'

type Mode = 'fly' | 'map' | 'trip' | 'system' | 'hole' | 'fall' | 'jump' | 'motion'
type Rocket = ResultOf<'sr.rocket'>
type Flight = ResultOf<'ship.step'>
type Warp = ResultOf<'ship.trip'>
type Infall = ResultOf<'kerr.infall'>
type System = GalaxySystem & { distance_ly?: number }
interface Target {
  id: string
  name: string
  kind: StarKind | 'galaxy'
  /** Where it is, in the universe's frame. */
  world: V3
  /** The galaxy a star belongs to, or the galaxy itself. */
  gal: string
  galaxy?: GalaxyInfo
}

const AU = 1.495978707e11
const R_EARTH = 6.371e6
const YEAR_S = 365.25 * 86400
const SECTOR_R = 60
const SECTOR_MAX = 6000
const NEAR_R = 2e7
const KEY = 'gravity:space.ship'
/** Pass this close to a black hole in flight and the explorer catches you. */
const CAPTURE_LY = 0.01

const CAPS: { label: string; v: number | null }[] = [
  { label: 'Up to 0.9 c', v: 0.9 },
  { label: '0.999 c', v: 0.999 },
  { label: 'No limit', v: null },
]
const SYS_WARPS = [
  { label: 'An hour a second', yr: 1 / 8766 },
  { label: 'A day', yr: 1 / 365.25 },
  { label: 'A month', yr: 1 / 12 },
]
/** The catalogued galaxies the places list can take you to. */
const GALAXIES: [string, string][] = [
  ['milky_way', 'The Milky Way'],
  ['lmc', 'Large Magellanic Cloud'],
  ['smc', 'Small Magellanic Cloud'],
  ['m31', 'Andromeda'],
  ['m33', 'Triangulum'],
  ['m87', 'M87'],
]
const FINDS: { kind: 'black_hole' | 'pulsar' | 'temperate' | 'white_dwarf'; label: string }[] = [
  { kind: 'black_hole', label: 'Black hole' },
  { kind: 'pulsar', label: 'Pulsar' },
  { kind: 'temperate', label: 'Temperate world' },
  { kind: 'white_dwarf', label: 'White dwarf' },
]
/** Throttle settings. Flight runs on the explorer's warp, which scales with the space round you. */
const GEARS = [
  { label: 'Stop', thr: 0 },
  { label: 'Drift', thr: 0.3 },
  { label: 'Cruise', thr: 0.65 },
  { label: 'Warp', thr: 1 },
]
/** The engine's full-throttle share of the local scale a second, and the decades the throttle sweeps. */
const TOP = 0.12
const DECADES = 4
const smooth = (u: number) => u * u * u * (u * (u * 6 - 15) + 10)
const KIND_CODE: StarKind[] = ['star', 'white_dwarf', 'neutron_star', 'black_hole']
const PLANET_CODE: Record<string, number> = { lava: 0, rocky: 1, ocean: 2, ice: 3, ice_giant: 4, gas_giant: 5 }
const PLANET_WORD: Record<string, string> = {
  lava: 'a lava world',
  rocky: 'a rocky world',
  ocean: 'an ocean world',
  ice: 'an ice world',
  ice_giant: 'an ice giant',
  gas_giant: 'a gas giant',
}
const SHAPE_WORD = { spiral: 'A spiral galaxy', elliptical: 'An elliptical galaxy', irregular: 'An irregular galaxy' }
const cap1 = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const COUNT = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine']

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
const len = (a: V3) => Math.hypot(a[0], a[1], a[2])
const lerp = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
const ease = (t: number) => t * t * (3 - 2 * t)
const sstep = (a: number, b: number, x: number) => ease(Math.max(0, Math.min(1, (x - a) / (b - a))))

// A galaxy's own frame: e1 and e2 span its disk, the normal is its axis.
const toWorld = (g: GalaxyInfo, p: V3): V3 => [
  g.pos[0] + g.e1[0] * p[0] + g.e2[0] * p[1] + g.normal[0] * p[2],
  g.pos[1] + g.e1[1] * p[0] + g.e2[1] * p[1] + g.normal[1] * p[2],
  g.pos[2] + g.e1[2] * p[0] + g.e2[2] * p[1] + g.normal[2] * p[2],
]
const dirWorld = (g: GalaxyInfo, v: V3): V3 => sub(toWorld(g, v), g.pos)
const dirLocal = (g: GalaxyInfo, v: V3): V3 => [dot(v, g.e1), dot(v, g.e2), dot(v, g.normal)]
const toLocal = (g: GalaxyInfo, w: V3): V3 => dirLocal(g, sub(w, g.pos))

function seedOf(id: string) {
  if (id === 'milky_way') return 0
  let h = 2166136261
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  return ((h >>> 0) % 999983) + 1
}
const shapeOf = (g: GalaxyInfo): Shape => ({
  scale_length_ly: g.scale_length_ly,
  scale_height_ly: g.scale_height_ly,
  radius_ly: g.radius_ly,
  bulge_ly: g.bulge_ly,
  bulge_boost: g.bulge_boost,
  arms: g.arms,
  pitch_deg: g.pitch_deg,
  arm_contrast: g.arm_contrast,
  r0_ly: g.r0_ly,
  shape: g.shape,
  seed: seedOf(g.id),
})

function interp(xs: number[], ys: number[], x: number) {
  if (x <= xs[0]!) return ys[0]!
  const n = xs.length - 1
  if (x >= xs[n]!) return ys[n]!
  let lo = 0
  let hi = n
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1
    if (xs[m]! <= x) lo = m
    else hi = m
  }
  const u = (x - xs[lo]!) / (xs[hi]! - xs[lo]! || 1)
  return ys[lo]! + u * (ys[hi]! - ys[lo]!)
}

const years = (yr: number) => duration(yr * YEAR_S)
const ly = (d: number) =>
  d >= 1e6 ? `${sci(d / 1e6, 3)} million light years` : d >= 1000 ? `${sci(d / 1000, 3)} thousand light years` : `${sci(d, 3)} light years`
const isTemperate = (s: System, i: number) => s.planets.temperature_k[i]! >= 240 && s.planets.temperature_k[i]! <= 320 && s.planets.mass_earth[i]! < 10

function describe(s: System): string {
  const m = sci(s.mass_solar, 3)
  if (s.id === 'core') return `The black hole at the centre of the galaxy, ${sci(s.mass_solar, 3)} solar masses, spin ${sci(s.spin, 2)}`
  if (s.id === 'sol') return `The Sun, a G-type star of ${m} solar mass, ${sci(s.age_gyr, 3)} billion years old`
  if (s.star_kind === 'black_hole') return `A black hole of ${m} solar masses, spin ${sci(s.spin, 2)}${s.accreting ? ', pulling gas off a companion' : ''}`
  if (s.star_kind === 'neutron_star')
    return s.pulsar ? `A pulsar of ${m} solar masses, turning once every ${duration(s.period_s)}` : `A neutron star of ${m} solar masses`
  if (s.star_kind === 'white_dwarf') return `A white dwarf of ${m} solar masses at ${Math.round(s.temperature_k)} K`
  return `${/^[OAFM]/.test(s.class) ? 'An' : 'A'} ${s.class}-type star of ${m} solar masses, ${sci(s.age_gyr, 2)} billion years old`
}

function describeGalaxy(g: GalaxyInfo): string {
  const core = g.core_known ? `a central black hole of ${sci(g.core_mass_solar, 2)} solar masses` : `a central black hole the model assumes, ${sci(g.core_mass_solar, 2)} solar masses`
  return `${SHAPE_WORD[g.shape]} about ${ly(2 * g.radius_ly)} across, with ${core}`
}

function planetLine(s: System): string | null {
  const n = s.planets.name.length
  if (!n) return s.star_kind === 'star' ? 'No planets.' : null
  const t = s.planets.name.filter((_, i) => isTemperate(s, i)).length
  return `${COUNT[n] ?? n} planet${n > 1 ? 's' : ''}${t ? `, ${t === 1 ? 'one' : COUNT[t]!.toLowerCase()} temperate` : ''}.`
}

function where(region: string, home: GalaxyInfo) {
  const of = home.id === 'milky_way' ? '' : ` of ${home.name}`
  return region.startsWith('beyond') || region.startsWith('between') ? `You are ${region}${of}` : `You are in ${region}${of}`
}

interface Saved {
  home: string
  world: V3
  fwd: V3
  up: V3
}
function loadShip(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null
    if (s && typeof s.home === 'string' && [s.world, s.fwd, s.up].every((v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite))) return s
  } catch {
    /* storage may be unavailable */
  }
  // just off the Sun, looking in toward the centre of the Milky Way (its frame is the universe's)
  return { home: 'milky_way', world: [26700.002, 0, 67.8], fwd: norm([-1, 0.12, -0.02]), up: [0, 0, 1] }
}

export default function Galaxy({ onLeave }: { onLeave: () => void }) {
  const first = useMemo(loadShip, [])
  const [mode, setMode] = useState<Mode>('fly')
  const [home, setHome] = useState<GalaxyInfo | null>(null)
  const [galaxies, setGalaxies] = useState<GalaxyInfo[]>([])
  const [target, setTarget] = useState<Target | null>(null)
  const [visit, setVisit] = useState<System | null>(null)
  const [captured, setCaptured] = useState(false)
  const [focus, setFocus] = useState(0)
  const [sysWarp, setSysWarp] = useState(SYS_WARPS[1]!.yr)
  const [cap, setCap] = useState<number | null>(0.999)
  const [note, setNote] = useState<{ text: string; sub?: string } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [flash, setFlash] = useState(0)
  const [tunnel, setTunnel] = useState(0)
  // overlays clear themselves when their animation ends; the timers cover a page whose animations are paused
  useEffect(() => {
    if (!flash) return
    const t = setTimeout(() => setFlash(0), 1200)
    return () => clearTimeout(t)
  }, [flash])
  useEffect(() => {
    if (!tunnel) return
    const t = setTimeout(() => setTunnel(0), 3000)
    return () => clearTimeout(t)
  }, [tunnel])
  const [gear, setGear] = useState(0)
  const [here, setHere] = useState<V3 | null>(null)
  const [holeCam, setHoleCam] = useState({ r: 30, theta: 80 })
  const [tripLog, setTripLog] = useState<{ ship: number; galaxy: number } | null>(null)

  const gid = home?.id ?? null
  const model = useEngine('galaxy.model', gid ? { galaxy: gid } : null)
  const place = useEngine('galaxy.where', gid && here ? { galaxy: gid, x_ly: here[0], y_ly: here[1], z_ly: here[2] } : null)
  const starT = target && target.kind !== 'galaxy' ? target : null
  const galT = target && target.kind === 'galaxy' ? target : null
  const hereW = here && home ? toWorld(home, here).map((v) => Math.round(v)) : null
  const info = useEngine('galaxy.system', starT && here ? { galaxy: starT.gal, id: starT.id, from_x_ly: here[0], from_y_ly: here[1], from_z_ly: here[2] } : null)
  const gInfo = useEngine('universe.galaxy', galT && hereW ? { id: galT.id, from_x_ly: hereW[0]!, from_y_ly: hereW[1]!, from_z_ly: hereW[2]! } : null)
  const dist =
    starT && info.data && info.data.id === starT.id
      ? info.data.distance_ly
      : galT && gInfo.data && gInfo.data.id === galT.id
        ? Math.max(0, gInfo.data.distance_ly - 1.4 * gInfo.data.radius_ly)
        : undefined
  const plan = useEngine(
    'sr.rocket',
    dist && dist > 0.01 && mode !== 'trip' ? { distance_ly: Number(dist.toPrecision(4)), accel_g: 1, max_beta: cap, round_trip: false, n: 240 } : null,
  )
  const holeSys = mode === 'hole' ? visit : null
  const holeRate = useEngine('kerr.rate', holeSys ? { spin: holeSys.spin, r: holeCam.r, theta_deg: holeCam.theta, observer: 'zamo' } : null)
  const holeOn = mode === 'hole' || mode === 'fall'
  const holeDisk = useEngine('kerr.disk', holeOn && visit?.accreting ? { spin: visit.spin, r_out: 26, n: 48, mass_solar: visit.mass_solar } : null)
  const planet = visit && focus > 0 ? focus - 1 : -1
  const orbitClock = useEngine(
    'clock.rate',
    visit && planet >= 0 ? { mass_solar: visit.mass_solar, radius_m: visit.radius_m, r_m: visit.planets.a_au[planet]! * AU, motion: 'circular' } : null,
  )

  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const holeCanvas = useRef<HTMLCanvasElement>(null)
  const rt = useRef<GalaxyRenderer | null>(null)
  /** The film's renderer, which owns `rt`: the photographed sky, its grade, its averaging. */
  const scene = useRef<MotionScene | null>(null)
  const warm = useRef(false)
  /** The galactic axes in the Milky Way's own frame, and where the Sun is in it: the photographed sky
   * is the sky seen from the Sun, so it is shown near the Sun and fades out away from it. */
  const skyAxes = useRef<{ sun: V3; gx: V3; gy: V3; gz: V3 } | null>(null)
  const hole = useRef<SpacetimeRenderer | null>(null)
  const still = useMemo(reducedMotion, [])

  const ship = useRef({ world: first.world, vel: [0, 0, 0] as V3, fwd: first.fwd, up: first.up, eta: 0, thr: 0, thrGoal: 0, boost: 0, tau: 0, t: 0, fly: null as Flight | null })
  // the chase camera trails the ship's heading; bank and fov follow the turn and the speed
  const cam = useRef({ fwd: first.fwd, up: first.up, bank: 0, fovK: 0, prevFwd: first.fwd, show: 1 })
  const homeRef = useRef<GalaxyInfo | null>(null)
  const gals = useRef<GalaxyInfo[]>([])
  const keys = useRef(new Set<string>())
  /** Turn rates, eased toward what the keys ask, and drag still to be turned through. */
  const steer = useRef({ yaw: 0, pitch: 0, roll: 0, dragYaw: 0, dragPitch: 0 })
  /** The picture fades in once the galaxy and the stars round you are in. */
  const fade = useRef(0)
  /** The autopilot's place in its round of sights, and how long it lingers before the next. */
  const tour = useRef<{ i: number; wait: number; list: string[] } | null>(null)
  const [touring, setTouring] = useState(false)
  const mapK = useRef(0)
  const mapYaw = useRef(0)
  const mapD = useRef({ d: 1.3e5, goal: 1.3e5 })
  const orbit = useRef({ dist: 5, goal: 5, yaw: 0.6, pitch: 0.25 })
  const holeOrbit = useRef({ r: 30, goal: 30, theta: 80, phi: 0.6, yaw: 0, pitch: 0 })
  const simT = useRef(0)
  const clock = useRef(0)
  const trip = useRef<{ start: V3; dir: V3; D: number; warp: Warp | null; began: number; to: Target; plan: Rocket | null; sys: ReturnType<typeof ask<'galaxy.system'>> | null } | null>(null)
  const fall = useRef<{ R: Infall; began: number; wall: number; tauEnd: number; phi0: number; tau0: number; t0: number } | null>(null)
  const sector = useRef<{ center: V3; radius: number; gal: string; res: ResultOf<'galaxy.sector'> } | null>(null)
  const lastAsk = useRef({ at: 0, pos: [NaN, NaN, NaN] as V3 })
  const lastNear = useRef({ at: 0, pos: [NaN, NaN, NaN] as V3 })
  const lastHere = useRef(0)
  const lastSave = useRef(0)
  const lastHome = useRef(0)
  const lastView = useRef<View | null>(null)
  const pick = useRef(-1)
  const left = useRef<{ id: string; at: V3 } | null>(null)
  const conv = useRef({
    n: 0,
    fwd: [0, 0, 0] as V3,
    up: [0, 0, 0] as V3,
    pos: [NaN, NaN, NaN] as V3,
    eta: -1,
    sys: false,
    cut: true,
    cam: null as Reproj['cur'] | null,
  })
  const live = useRef<HTMLDivElement>(null)
  const marker = useRef<HTMLDivElement>(null)
  const youMark = useRef<HTMLDivElement>(null)
  const labels = useRef(new Map<string, HTMLButtonElement>())

  const st = useLatest({ mode, target, visit, focus, sysWarp, size, holeDisk: holeDisk.data, captured, model: model.data })

  // The catalogue of nearby stars and the galaxies round the ship, refetched as it moves.
  const askSector = useMemo(
    () =>
      channel('galaxy.sector', (o, a) => {
        if (!o.ok || a.galaxy !== homeRef.current?.id) return
        const r = o.result
        const c = r.center as unknown as V3
        sector.current = { center: c, radius: r.radius_ly, gal: a.galaxy ?? 'milky_way', res: r }
        rt.current?.setPoints(c, r.x, r.y, r.z, r.temp, r.lum, r.kind, r.flags)
      }),
    [],
  )
  const askNear = useMemo(
    () =>
      channel('universe.near', (o) => {
        if (!o.ok) return
        gals.current = o.result.galaxies
        setGalaxies(o.result.galaxies)
      }),
    [],
  )

  // the galaxy the ship starts in
  useEffect(() => {
    let gone = false
    void ask('universe.galaxy', { id: first.home }).then(async (o) => {
      const g = o.ok ? o.result : await ask('universe.galaxy', { id: 'milky_way' }).then((m) => (m.ok ? m.result : null))
      if (gone || !g) return
      homeRef.current = g
      setHome(g)
      setHere(toLocal(g, ship.current.world))
      mapYaw.current = Math.atan2(dirLocal(g, ship.current.fwd)[1], dirLocal(g, ship.current.fwd)[0])
    })
    return () => {
      gone = true
    }
  }, [first])

  const hasHome = !!home
  useEffect(() => {
    const h = homeRef.current
    if (!canvas.current || !h) return
    let sc: MotionScene
    try {
      sc = new MotionScene(canvas.current, shapeOf(h))
    } catch (e) {
      setErr((e as Error).message)
      return
    }
    const r = sc.gr
    scene.current = sc
    rt.current = r
    warm.current = false
    const s = sector.current
    if (s) r.setPoints(s.center, s.res.x, s.res.y, s.res.z, s.res.temp, s.res.lum, s.res.kind, s.res.flags)
    return () => {
      sc.dispose()
      if (scene.current === sc) scene.current = null
      if (rt.current === r) rt.current = null
    }
    // the renderer is made once; a new home galaxy only changes its shape
  }, [hasHome])
  // the galactic axes from the engine: toward the centre from the Sun, and the north pole on the side
  // away from the Large Magellanic Cloud, which lies 33° south of the plane
  useEffect(() => {
    let gone = false
    void Promise.all([ask('galaxy.system', { galaxy: 'milky_way', id: 'sol' }), ask('universe.galaxy', { id: 'milky_way' }), ask('universe.galaxy', { id: 'lmc' })]).then(([so, mo, lo]) => {
      if (gone || !so.ok || !mo.ok || !lo.ok) return
      const sun: V3 = [so.result.x, so.result.y, so.result.z]
      const toC = norm([-sun[0], -sun[1], 0])
      const lmc = norm(sub(toLocal(mo.result, lo.result.pos), sun))
      const gz: V3 = lmc[2] < 0 ? [0, 0, 1] : [0, 0, -1]
      const gy = cross(gz, toC)
      skyAxes.current = { sun, gx: toC, gy, gz }
    })
    return () => {
      gone = true
    }
  }, [])
  if (import.meta.env.DEV) (globalThis as Record<string, unknown>).__galaxy = { rt, ship, lastView, sector, st, clock, homeRef, gals }

  useEffect(() => {
    if (!holeOn || !holeCanvas.current) return
    try {
      hole.current = new SpacetimeRenderer(holeCanvas.current)
    } catch (e) {
      setErr((e as Error).message)
    }
    return () => {
      hole.current?.dispose()
      hole.current = null
    }
  }, [holeOn])

  useEffect(() => {
    if (!note) return
    const id = setTimeout(() => setNote(null), note.sub ? 9000 : 5200)
    return () => clearTimeout(id)
  }, [note])

  const save = () => {
    const s = ship.current
    const h = homeRef.current
    if (!h) return
    try {
      localStorage.setItem(KEY, JSON.stringify({ home: h.id, world: s.world, fwd: s.fwd, up: s.up } satisfies Saved))
    } catch {
      /* storage may be unavailable */
    }
  }
  useEffect(() => () => save(), [])

  /** Make another galaxy the one drawn star by star. */
  const rehome = (g: GalaxyInfo) => {
    if (homeRef.current?.id === g.id) return
    homeRef.current = g
    setHome(g)
    sector.current = null
    lastAsk.current = { at: 0, pos: [NaN, NaN, NaN] }
    const r = rt.current
    if (r) {
      r.setShape(shapeOf(g))
      r.setPoints([0, 0, 0], [], [], [], [], [], [], [])
    }
    conv.current.n = 0
    conv.current.cut = true
  }

  // ── the frame ──
  const shipView = (h: GalaxyInfo) => {
    const s = ship.current
    const c = cam.current
    const fwd = norm(dirLocal(h, c.fwd))
    const up = norm(dirLocal(h, c.up))
    const right = norm(cross(fwd, up))
    return { pos: toLocal(h, s.world), fwd, up: cross(right, fwd), right }
  }
  const mapView = () => {
    const D = mapD.current.d
    const el = (58 * Math.PI) / 180
    const yw = mapYaw.current
    const pos: V3 = [-Math.cos(yw) * D * Math.cos(el), -Math.sin(yw) * D * Math.cos(el), D * Math.sin(el)]
    const fwd = norm([-pos[0], -pos[1], -pos[2]])
    const right = norm(cross(fwd, [0, 0, 1]))
    return { pos, fwd, up: cross(right, fwd), right }
  }

  const systemScene = (V: System, dt: number) => {
    const P = V.planets
    simT.current += still ? 0 : dt * st.current.sysWarp
    const T = simT.current
    const starR = V.radius_m / AU
    const at = P.name.map((_, i): V3 => {
      const ang = P.phase[i]! + (2 * Math.PI * T) / P.period_yr[i]!
      return [P.a_au[i]! * Math.cos(ang), P.a_au[i]! * Math.sin(ang), 0]
    })
    const f = st.current.focus
    const fi = f - 1
    const fc: V3 = f > 0 && at[fi] ? at[fi] : [0, 0, 0]
    const fr = f > 0 && at[fi] ? (P.radius_earth[fi]! * R_EARTH) / AU : starR
    const o = orbit.current
    o.dist += (o.goal - o.dist) * (1 - Math.exp(-dt * 4))
    // round a planet, the orbit angle is measured from the direction of its star, so the view keeps its phase as it orbits
    const yaw = o.yaw + (f > 0 ? Math.atan2(-fc[1], -fc[0]) : 0)
    const off: V3 = [Math.cos(o.pitch) * Math.cos(yaw), Math.cos(o.pitch) * Math.sin(yaw), Math.sin(o.pitch)]
    const cam = add(fc, off, fr * o.dist)
    const fwd = norm([-off[0], -off[1], -off[2]])
    const right = norm(cross(fwd, [0, 0, 1]))
    const up = cross(right, fwd)
    const u = fr
    const rel = (p: V3): V3 => [(p[0] - cam[0]) / u, (p[1] - cam[1]) / u, (p[2] - cam[2]) / u]
    const sR = starR / u
    const lightK = f === 0 ? 4 * sR * sR : 1.5 * (len(fc) / u) ** 2
    const bodies: Body[] = P.name.map((_, i) => {
      const tilt = (P.tilt_deg[i]! * Math.PI) / 180
      return {
        c: rel(at[i]!),
        r: (P.radius_earth[i]! * R_EARTH) / AU / u,
        kind: PLANET_CODE[P.kind[i]!] ?? 1,
        seed: (P.seed[i]! % 1000) / 1000,
        rings: P.rings[i]!,
        axis: [0, Math.sin(tilt), Math.cos(tilt)],
        spin: ((2 * Math.PI * T * 8766) / Math.max(P.day_h[i]!, 1)) % (2 * Math.PI),
        temp: P.temperature_k[i]!,
      }
    })
    return {
      scene: {
        star: rel([0, 0, 0]),
        starR: sR,
        starT: V.temperature_k,
        starKind: V.star_kind === 'white_dwarf' ? 1 : V.star_kind === 'neutron_star' ? 2 : 0,
        pulsar: V.pulsar,
        beam: still ? 0.6 : (clock.current * 2 * Math.PI) / Math.max(V.period_s, 1.2),
        light: lightK,
        glow: Math.min(lightK / (sR * sR), 3e4),
        bodies,
      },
      fwd,
      right,
      up,
    }
  }

  /** The galaxies to draw from outside, nearest in look first, centred on the camera in the home frame. */
  const othersFor = (h: GalaxyInfo, cam: V3, withHome: boolean): Other[] => {
    const list = gals.current.filter((g) => g.id !== h.id)
    if (withHome) list.push(h)
    const camW = toWorld(h, cam)
    return list
      .map((g) => ({ g, size: g.radius_ly / Math.max(len(sub(g.pos, camW)), 1) }))
      .sort((a, b) => b.size - a.size)
      .slice(0, 16)
      .map(({ g }) => ({ c: sub(toLocal(h, g.pos), cam), normal: dirLocal(h, g.normal), e1: dirLocal(h, g.e1), shape: shapeOf(g), bright: 1 }))
  }

  /** Which galaxy the ship is in: the one it sits deepest inside, in units of each one's size. */
  const pickHome = () => {
    const h = homeRef.current
    if (!h) return
    const w = ship.current.world
    const score = (g: GalaxyInfo) => len(sub(w, g.pos)) / g.radius_ly
    let best = h
    let bs = score(h)
    for (const g of gals.current) {
      const s = score(g)
      if (s < bs * 0.85) {
        best = g
        bs = s
      }
    }
    if (best.id !== h.id) rehome(best)
  }

  useFrame((_t, dt) => {
    const r = rt.current
    const S = st.current
    const h = homeRef.current
    if (!S.size.w || S.mode === 'motion' || !h) return
    clock.current += dt
    const s = ship.current
    // the autopilot: once a sight has been looked at long enough, on to the next
    const TT = tour.current
    if (TT && S.mode !== 'trip' && S.mode !== 'jump' && S.mode !== 'fall' && S.mode !== 'map') {
      TT.wait -= dt
      if (TT.wait <= 0) void tourNext()
      // and while it lingers, the view turns slowly round what it came to see
      if (S.mode === 'system') orbit.current.yaw += dt * 0.07
      else if (S.mode === 'hole') holeOrbit.current.phi += dt * 0.05
      else if (S.mode === 'fly') s.fwd = norm(rotate(s.fwd, s.up, dt * 0.025))
    }
    const dpr = dprCap(2)
    const cw = Math.round(S.size.w * dpr)
    const ch = Math.round(S.size.h * dpr)

    if (S.mode === 'hole' || S.mode === 'fall') {
      renderHole(dt, cw, ch)
      return
    }
    if (!r) return

    // fade in once the stars round you are in, rather than popping out of black
    if (!warm.current && scene.current) warm.current = scene.current.warm()
    const ready = (warm.current || clock.current > 2.5) && (!!sector.current || len(toLocal(h, s.world)) > h.radius_ly * 1.5)
    fade.current = ready ? Math.min(1, fade.current + (still ? 1 : dt / 1.6)) : 0
    const before = toLocal(h, s.world)
    // steering and throttle
    const k = keys.current
    if (S.mode === 'fly') {
      // the turn rates ease in and out, so a tap is a nudge and a hold a smooth swing
      const st0 = steer.current
      const ease = 1 - Math.exp(-dt * 6)
      const on = (a: string, b?: string) => (k.has(a) || (b ? k.has(b) : false) ? 1 : 0)
      st0.yaw += ((on('arrowleft', 'a') - on('arrowright', 'd')) * 0.9 - st0.yaw) * ease
      st0.pitch += ((on('arrowup') - on('arrowdown')) * 0.75 - st0.pitch) * ease
      st0.roll += ((on('e') - on('q')) * 1.1 - st0.roll) * ease
      // a drag is turned through over a few frames rather than at once
      const take = still ? 1 : 1 - Math.exp(-dt * 12)
      const dy = st0.dragYaw * take
      const dp = st0.dragPitch * take
      st0.dragYaw -= dy
      st0.dragPitch -= dp
      const yaw = st0.yaw * dt + dy
      const pitch = st0.pitch * dt + dp
      const right = norm(cross(s.fwd, s.up))
      if (yaw) s.fwd = norm(rotate(s.fwd, s.up, yaw))
      if (pitch) {
        s.fwd = norm(rotate(s.fwd, right, pitch))
        s.up = norm(rotate(s.up, right, pitch))
      }
      if (st0.roll) s.up = norm(rotate(s.up, s.fwd, st0.roll * dt))
      if (k.has('w')) s.thrGoal = Math.min(1, s.thrGoal + dt * 0.45)
      if (k.has('s')) s.thrGoal = Math.max(0, s.thrGoal - dt * 0.6)
    }
    s.boost += ((S.mode === 'fly' && k.has('shift') && s.thrGoal > 0 ? 1 : 0) - s.boost) * (1 - Math.exp(-dt * 3))

    let vdirW: V3 = s.fwd
    // how fast the dust and the engines show the ship going, 0 to 1
    let vis = 0
    if (S.mode === 'trip' && trip.current) {
      const T = trip.current
      // the engine's path: one smooth zoom and pan, played at its own pace
      const Wp = T.warp
      // until the engine's path is in, the ship only turns to the heading
      const u = still ? 1 : Wp ? Math.min(1, (performance.now() - T.began) / (Wp.duration_s * 1000)) : 0
      s.fwd = norm(lerp(s.fwd, T.dir, 1 - Math.exp(-dt * 6)))
      const kk = dot(s.up, s.fwd)
      s.up = norm(add(s.up, s.fwd, -kk))
      let x = Wp || still ? T.D : 0
      if (Wp && u < 1) {
        const f = u * (Wp.x.length - 1)
        const i = Math.min(Wp.x.length - 2, Math.floor(f))
        x = Wp.x[i]! + (Wp.x[i + 1]! - Wp.x[i]!) * (f - i)
        // how fast it looks: the speed against the scale it is flown at
        const vw = Wp.v[i]! / Math.max(1e-30, Wp.w[i]!)
        vis = Math.min(1, vw * 0.9)
      }
      s.world = add(T.start, T.dir, x)
      s.vel = [0, 0, 0]
      vdirW = T.dir
      if (live.current) {
        const togo = T.D - x
        const Pl = T.plan
        live.current.innerHTML =
          `<div class="gy-big">${T.to.name}</div>` +
          `<div>${u < 0.08 ? 'Turning to the heading' : u < 0.9 ? 'Under warp' : 'Dropping out'}</div>` +
          `<div class="gy-dim">${ly(Math.max(0, togo))} to go</div>` +
          (Pl ? `<div class="gy-dim">At a steady 1 g the same trip takes <b>${years(Pl.ship_time_yr)}</b> on your clock and <b>${years(Pl.earth_time_yr)}</b> outside.</div>` : '')
      }
      if (u >= 1) void arrive()
    } else if (S.mode === 'fly' || S.mode === 'map' || S.mode === 'jump') {
      // the lever moves smoothly; the ship's speed and drift are the engine's
      s.thr += (s.thrGoal - s.thr) * (1 - Math.exp(-dt * 6))
      if (Math.abs(s.thr - s.thrGoal) < 1e-3) s.thr = s.thrGoal
      const g = Math.round(s.thrGoal * 100)
      if (g !== gear) setGear(g)
      const E = inline()
      if (E && S.mode !== 'jump' && dt > 0) {
        try {
          const f = E.request('ship.step', {
            x_ly: s.world[0],
            y_ly: s.world[1],
            z_ly: s.world[2],
            vx: s.vel[0],
            vy: s.vel[1],
            vz: s.vel[2],
            fx: s.fwd[0],
            fy: s.fwd[1],
            fz: s.fwd[2],
            throttle: Math.min(1, Math.max(0, s.thr)),
            boost: Math.min(1, Math.max(0, s.boost)),
            dt: Math.min(dt, 0.25),
          })
          s.world = [f.x_ly, f.y_ly, f.z_ly]
          s.vel = [f.vx, f.vy, f.vz]
          s.fly = f
        } catch {
          s.vel = [0, 0, 0]
        }
      }
      const f = s.fly
      if (f && f.speed_ly_s > 0) {
        vdirW = norm(s.vel)
        // how fast it looks: decades below full speed for the space round you
        if (S.mode === 'fly') vis = Math.min(1, Math.max(0, 1 + Math.log10(f.speed_ly_s / (TOP * f.scale_ly)) / DECADES) ** 1.4 + 0.5 * s.boost)
      }
    }
    // the sky shows a little of the aberration and blue shift of speed, for the feel of it
    s.eta += (0.18 * vis - s.eta) * (1 - Math.exp(-dt * 3))
    {
      const c = cam.current
      const lag = still ? 1 : 1 - Math.exp(-dt * 5.5)
      c.fwd = norm(lerp(c.fwd, s.fwd, lag))
      c.up = norm(lerp(c.up, s.up, lag))
      // bank into the turn: roll with the yaw rate round the ship's up
      const yaw = dt > 0 ? Math.asin(Math.max(-1, Math.min(1, dot(cross(c.prevFwd, s.fwd), s.up)))) / dt : 0
      c.prevFwd = s.fwd
      const bankGoal = still ? 0 : Math.max(-0.9, Math.min(0.9, -yaw * 0.55))
      c.bank += (bankGoal - c.bank) * (1 - Math.exp(-dt * 4))
      c.fovK += (vis - c.fovK) * (1 - Math.exp(-dt * 2.5))
      const showGoal = S.mode === 'fly' || S.mode === 'trip' ? 1 : 0
      c.show += (showGoal - c.show) * (still ? 1 : 1 - Math.exp(-dt * 6))
      if (Math.abs(c.show - showGoal) < 1e-3) c.show = showGoal
    }
    // too close to a black hole: caught
    if (S.mode === 'fly' && sector.current && sector.current.gal === h.id) {
      const after = toLocal(h, s.world)
      const R = sector.current.res
      const seg = sub(after, before)
      const sl = len(seg)
      const lv = left.current
      if (lv && len(sub(after, lv.at)) > 0.2) left.current = null
      for (let i = 0; i < R.kind.length; i++) {
        if (R.kind[i] !== 3) continue
        if (left.current && R.id[i] === left.current.id) continue
        const p: V3 = [R.x[i]!, R.y[i]!, R.z[i]!]
        const rel = sub(p, before)
        const u = sl > 0 ? Math.max(0, Math.min(1, dot(rel, seg) / (sl * sl))) : 0
        if (len(sub(rel, [seg[0] * u, seg[1] * u, seg[2] * u])) < CAPTURE_LY) {
          s.world = toWorld(h, p)
          void arrive({ id: R.id[i]!, name: R.name[i]!, kind: 'black_hole', world: s.world, gal: h.id }, true)
          break
        }
      }
    }

    // which galaxy we are in, and the ones round us
    const now = performance.now()
    if (now - lastHome.current > 400 && S.mode !== 'jump') {
      lastHome.current = now
      pickHome()
    }
    const H = homeRef.current!

    // where the camera is
    const toMap = S.mode === 'map' ? 1 : 0
    mapK.current += (toMap - mapK.current) * (still ? 1 : 1 - Math.exp(-dt * 2.2))
    if (Math.abs(mapK.current - toMap) < 1e-3) mapK.current = toMap
    const md = mapD.current
    md.d = Math.exp(Math.log(md.d) + (Math.log(md.goal) - Math.log(md.d)) * (still ? 1 : 1 - Math.exp(-dt * 4)))
    let view: View
    const base = {
      fov: ((64 + 22 * cam.current.fovK) * Math.PI) / 180,
      vdir: norm(dirLocal(H, vdirW)),
      eta: S.mode === 'system' ? 0 : s.eta,
      near: sector.current?.radius ?? SECTOR_R,
      gain: 0.011,
      exposure: fade.current * fade.current,
      adapt: 0.2,
      dt,
      points: true,
      system: null,
      pick: pick.current,
      time: clock.current,
      steps: 56,
      frame: 0,
    }
    if (S.mode === 'system' && S.visit) {
      const sc = systemScene(S.visit, dt)
      view = { ...base, pos: toLocal(H, s.world), right: sc.right, up: sc.up, fwd: sc.fwd, fov: (55 * Math.PI) / 180, system: sc.scene, adapt: 0.55, pick: -1 }
    } else {
      const a = shipView(H)
      const m = ease(mapK.current)
      if (m > 0) {
        const b = mapView()
        const fwd = norm(lerp(a.fwd, b.fwd, m))
        const up0 = norm(lerp(a.up, b.up, m))
        const right = norm(cross(fwd, up0))
        // travel out along a log curve, so a long way out does not rush past the near part
        const la = len(a.pos) + 1
        const lb = len(b.pos) + 1
        const dir = norm(lerp(norm(a.pos[0] || a.pos[1] || a.pos[2] ? a.pos : [1, 0, 0]), norm(b.pos), m))
        const pos: V3 = m >= 1 ? b.pos : (add([0, 0, 0], dir, Math.exp(Math.log(la) + (Math.log(lb) - Math.log(la)) * m ** 1.3) - 1) as V3)
        view = { ...base, pos, fwd, right, up: cross(right, fwd), points: m < 0.4, near: m > 0.4 ? 2 : base.near, eta: s.eta * (1 - m) }
      } else view = { ...base, ...a }
    }
    // Inside a galaxy it is drawn as a volume; well outside, as a shape like the rest.
    const depth = len(view.pos) / H.radius_ly
    const volume = depth < 6
    view = {
      ...view,
      volume,
      inside: 1 - sstep(1, 2.4, depth),
      others: othersFor(H, view.pos, !volume),
      points: view.points && depth < 1.5,
    }
    // Average the sky over frames while the view holds, so it converges clean; any turn starts afresh.
    {
      const c = conv.current
      const pxAng = (2 * Math.tan(view.fov / 2)) / ch
      const turned = Math.max(Math.acos(Math.min(1, dot(view.fwd, c.fwd))), Math.acos(Math.min(1, dot(view.up, c.up))))
      const moved = len(sub(view.pos, c.pos)) / Math.max(view.near, 1, volume ? 0 : len(view.pos) * 1e-3)
      const sys = !!view.system
      const deta = Math.abs(view.eta - c.eta)
      const held = turned < pxAng * 0.25 && moved < 0.05 && deta <= 0.02
      // a cut (a new home, a system, a jump across the frame) starts the picture afresh
      const cut = sys !== c.sys || !(moved < 6) || c.cut
      if (!held || cut) c.n = 0
      c.fwd = view.fwd
      c.up = view.up
      c.pos = view.pos
      c.eta = view.eta
      c.sys = sys
      c.cut = false
      c.n++
      const ty = Math.tan(view.fov / 2)
      const here = { r: view.right, u: view.up, f: view.fwd, tx: ty * (cw / ch), ty }
      // in motion, each frame is blended into the last one turned to the new view: the sky is
      // carried through a turn, and what streams past smears a little, as a long exposure would
      const reproj = !cut && !sys && c.cam ? { cur: here, prev: c.cam } : undefined
      c.cam = here
      let accum: number
      if (sys || cut) accum = sys && held ? Math.max(1 / c.n, 0.5) : 1
      else if (held) accum = c.n >= 360 ? 0 : 1 / c.n
      else accum = Math.min(0.6, 0.2 + moved * 3 + deta * 8)
      view = { ...view, frame: c.n, accum, reproj, steps: held ? 56 : 44 }
    }
    lastView.current = view

    // keep the catalogue round the ship, and the galaxies round the camera
    if (view.points) {
      const sc = sector.current
      const p = toLocal(H, s.world)
      const far = !sc || sc.gal !== H.id || len(sub(p, sc.center)) > sc.radius * 0.35
      const moved = len(sub(p, lastAsk.current.pos))
      if (far && now - lastAsk.current.at > 120 && !(moved < 0.5)) {
        lastAsk.current = { at: now, pos: p }
        askSector({ galaxy: H.id, x_ly: Number(p[0].toFixed(1)), y_ly: Number(p[1].toFixed(1)), z_ly: Number(p[2].toFixed(1)), radius_ly: SECTOR_R, max: SECTOR_MAX })
      }
    }
    {
      const camW = toWorld(H, view.pos)
      const moved = len(sub(camW, lastNear.current.pos))
      if (!(moved < NEAR_R * 0.2) && now - lastNear.current.at > 300) {
        lastNear.current = { at: now, pos: camW }
        askNear({ x_ly: Math.round(camW[0]), y_ly: Math.round(camW[1]), z_ly: Math.round(camW[2]), radius_ly: NEAR_R, max: 400 })
      }
    }

    // in motion the picture changes every frame anyway, so draw it smaller and let it sharpen once you stop
    const inMotion = conv.current.n < 4 && S.mode !== 'system'
    r.governor.setMax(Math.min(1, 1.25 / dpr) * (inMotion ? 0.86 : 1))
    const t0 = performance.now()
    const sc = scene.current
    // near the Sun the sky is the photograph, as in the film; it gives way to the drawn volume as you leave
    const ax = skyAxes.current
    const photo = ax && H.id === 'milky_way' && S.mode !== 'map' ? 1 - sstep(400, 3500, len(sub(view.pos, ax.sun))) : 0
    try {
      if (sc) {
        sc.render({
          cw,
          ch,
          cssH: S.size.h,
          cam: { eye: [0, 0, 0], right: view.right, up: view.up, fwd: view.fwd, fov: view.fov },
          galaxy: {
            pos: view.pos,
            B: [1, 0, 0, 0, 1, 0, 0, 0, 1],
            // the volume gives the glow of the band, smooth even drawn small; its own sparkle of
            // unresolved stars would be blocky at that size, so near the Sun the stars are the
            // photograph's and the catalogue's, drawn sharp at full size
            gain: view.gain / 0.03,
            volume: view.volume !== false,
            // the sparkle also gives way while the picture is drawn small, so it never turns to blocks
            inside: (view.inside ?? 0) * (1 - photo) * Math.min(1, Math.max(0.25, (r.governor.scale - 0.3) / 0.4)),
            others: view.others,
            system: view.system,
            near: view.near,
            points: view.points,
            // the photograph already holds the nearby stars; the catalogue's stay faint over it, for depth
            pointGain: 300 * (1 - 0.8 * photo),
            pick: view.pick,
            eta: view.eta,
            vdir: view.vdir,
            // the glow is smooth, so fewer samples do, averaged over frames; the picture stays larger
            steps: [40, 28],
            post: { adapt: view.system ? 0.55 : 0.2 * (1 - photo), bloom: 0.5, threshold: 1.2 },
          },
          neb: 0,
          nebTint: [0.4, 0.42, 0.85],
          photo: ax && photo > 0 ? { a: photo, gain: 2.4, gx: ax.gx, gy: ax.gy, gz: ax.gz } : undefined,
          exposure: view.exposure,
          cursor: 1,
          ghost: 0,
          scaleA: 1,
          scaleH: 1,
          nowZ: 0,
          ribbons: 0,
          sprites: 0,
          stars: 0,
          disks: { scale: 1, flat: 0, alpha: 0, minPx: 2 },
          time: clock.current,
          dt,
          still: conv.current.n > 1,
        })
      } else r.render(view, cw, ch, r.governor.scale)
    } catch (e) {
      setErr((e as Error).message)
      rt.current = null
      return
    }
    r.governor.tick(Math.max(dt * 1000, performance.now() - t0))

    // labels over the picture
    const tg = S.target
    const mk = marker.current
    if (mk) {
      const p = tg && S.mode !== 'system' ? GalaxyRenderer.project(view, sub(toLocal(H, tg.world), view.pos), S.size.w, S.size.h) : null
      if (p) {
        mk.style.opacity = '1'
        mk.style.transform = `translate(${p[0]}px, ${p[1]}px)`
      } else mk.style.opacity = '0'
    }
    const ym = youMark.current
    if (ym) {
      const p = mapK.current > 0.5 ? GalaxyRenderer.project(view, sub(toLocal(H, s.world), view.pos), S.size.w, S.size.h) : null
      if (p) {
        ym.style.opacity = '1'
        ym.style.transform = `translate(${p[0]}px, ${p[1]}px)`
      } else ym.style.opacity = '0'
    }
    {
      const camW = toWorld(H, view.pos)
      const px = S.size.h / (2 * Math.tan(view.fov / 2))
      const onMap = mapK.current > 0.5
      const want: { el: HTMLButtonElement; p: [number, number]; rank: number }[] = []
      for (const g of gals.current) {
        const el = labels.current.get(g.id)
        if (!el) continue
        const d = len(sub(g.pos, camW))
        const big = (g.radius_ly / Math.max(d, 1)) * px
        // the real ones are always named; drawn ones once they are big enough to see
        const show = g.id !== H.id || depth > 2.5 ? (g.real ? big > 0.6 || onMap : big > (onMap ? 3 : 14)) && big < S.size.h * 0.6 : false
        const p = show && tg?.id !== g.id ? GalaxyRenderer.project(view, sub(toLocal(H, g.pos), view.pos), S.size.w, S.size.h) : null
        if (p) want.push({ el, p: [p[0], p[1]], rank: (g.real ? 1e6 : 0) + big })
        else {
          el.style.opacity = '0'
          el.style.pointerEvents = 'none'
        }
      }
      // name the biggest first, and leave out any name that would sit on one already placed
      want.sort((a, b) => b.rank - a.rank)
      const placed: [number, number][] = []
      for (const w of want) {
        const free = placed.every(([x, y]) => Math.abs(w.p[1] - y) > 18 || Math.abs(w.p[0] - x) > 130)
        if (free) {
          placed.push(w.p)
          w.el.style.opacity = '1'
          w.el.style.pointerEvents = 'auto'
          w.el.style.transform = `translate(${w.p[0]}px, ${w.p[1]}px)`
        } else {
          w.el.style.opacity = '0'
          w.el.style.pointerEvents = 'none'
        }
      }
    }

    if (now - lastHere.current > 300) {
      lastHere.current = now
      const pl = toLocal(H, s.world)
      const hh: V3 = [Math.round(pl[0] * 10) / 10, Math.round(pl[1] * 10) / 10, Math.round(pl[2] * 10) / 10]
      if (!here || hh[0] !== here[0] || hh[1] !== here[1] || hh[2] !== here[2]) setHere(hh)
    }
    if (now - lastSave.current > 2000) {
      lastSave.current = now
      save()
    }
  })

  const renderHole = (dt: number, cw: number, ch: number) => {
    const hr = hole.current
    const S = st.current
    const V = S.visit
    if (!hr || !V) return
    const c = holeOrbit.current
    const F = fall.current
    let r: number
    let phi: number
    if (S.mode === 'fall' && F) {
      const u = Math.min(1, (performance.now() - F.began) / (F.wall * 1000))
      const tau = F.R.tau[0]! + u * (F.tauEnd - F.R.tau[0]!)
      r = interp(F.R.tau, F.R.r, tau)
      phi = F.phi0 + interp(F.R.tau, F.R.phi, tau)
      c.r = r
      c.goal = r
      if (live.current) {
        const left = Math.max(0, F.R.tau_to_horizon - tau)
        const rate = interp(F.R.tau, F.R.rate, tau)
        live.current.innerHTML =
          `<div class="gy-big">Falling into ${V.name}</div>` +
          `<div><b>r = ${sci(r, 3)} M</b>, ${length((r * V.rs_m) / 2)} out</div>` +
          `<div>On your clock, <b>${duration(left * F.R.time_unit_s)}</b> to the horizon</div>` +
          `<div>Your clock runs at <b>${sci(rate, 4)}</b> of a far one's</div>` +
          `<div class="gy-dim">Seen from far away you redden and slow, and never quite cross.</div>`
      }
      if (u >= 1) {
        fall.current = null
        void jump()
      }
    } else {
      // caught: the explorer draws you in until the fall begins
      if (S.captured && !still) c.goal = Math.max(5, c.goal * Math.exp(-dt * 0.22))
      c.r = Math.exp(Math.log(c.r) + (Math.log(c.goal) - Math.log(c.r)) * (1 - Math.exp(-dt * 3)))
      if (!still) c.phi += dt * 0.03
      r = c.r
      phi = c.phi
      if ((S.captured && c.r < 6) || c.goal < 4.5) void fallIn()
    }
    const D = S.holeDisk
    const t0 = performance.now()
    try {
      hr.render(
        {
          metric: 'kerr', spin: V.spin, r, theta: (c.theta * Math.PI) / 180, phi,
          yaw: c.yaw, pitch: c.pitch, fov: (52 * Math.PI) / 180, beta: [0, 0, 0], lens: [0, 0],
          disk: V.accreting, rOut: 26, tMax: 9000, doppler: true, beaming: true, mode: 'light',
          sky: 'stars', hotspot: false, hotspotR: 7, throat: 1, exposure: 1, bloom: 0.6, adapt: 0, dt, step: 0.06,
          profile: D ? Float32Array.from(D.temperature_rel) : undefined,
        },
        clock.current, cw, ch, hr.governor.scale,
      )
    } catch (e) {
      setErr((e as Error).message)
      hole.current = null
      return
    }
    hr.governor.tick(Math.max(dt * 1000, performance.now() - t0))
    const now = performance.now()
    if (S.mode === 'hole' && now - lastHere.current > 200) {
      lastHere.current = now
      const rr = Number(c.r.toPrecision(3))
      const th = Math.round(c.theta)
      if (rr !== holeCam.r || th !== holeCam.theta) setHoleCam({ r: rr, theta: th })
    }
  }

  // ── actions ──
  const choose = (t: Target) => {
    setTarget(t)
    pick.current = -1
  }
  const starTarget = (f: { id: string; name: string; star_kind: StarKind; x: number; y: number; z: number }, h: GalaxyInfo): Target => ({
    id: f.id,
    name: f.name,
    kind: f.star_kind,
    world: toWorld(h, [f.x, f.y, f.z]),
    gal: h.id,
  })
  const galaxyTarget = (g: GalaxyInfo): Target => ({ id: g.id, name: g.name, kind: 'galaxy', world: g.pos, gal: g.id, galaxy: g })

  const find = async (kind: (typeof FINDS)[number]['kind'], go = false) => {
    const h = homeRef.current
    if (!h) return
    let p = toLocal(h, ship.current.world)
    // from outside the galaxy, look from the part of it nearest you
    const r = len(p)
    const outside = r > h.radius_ly * 0.95
    if (outside) p = [(p[0] * h.radius_ly * 0.5) / r, (p[1] * h.radius_ly * 0.5) / r, Math.max(-300, Math.min(300, (p[2] * h.radius_ly * 0.5) / r))]
    setBusy(kind)
    const o = await ask('galaxy.find', { galaxy: h.id, x_ly: p[0], y_ly: p[1], z_ly: p[2], kind, max_radius_ly: 2000, exclude: target?.id })
    setBusy(null)
    if (!o.ok) return setNote({ text: o.error.message })
    const f = o.result
    if (!f.found) return setNote({ text: outside ? `Nothing of that kind on the near side of ${h.name}.` : `Nothing of that kind within ${ly(2000)} of here.` })
    const t = starTarget({ id: f.id, name: f.name, star_kind: f.star_kind, x: f.x, y: f.y, z: f.z }, h)
    choose(t)
    if (go) engage(t)
    else if (st.current.mode === 'system' || st.current.mode === 'hole') leaveSystem()
  }
  const toStar = async (id: string, go = false) => {
    const h = homeRef.current
    if (!h) return
    const o = await ask('galaxy.system', { galaxy: h.id, id })
    if (!o.ok) return setNote({ text: o.error.message })
    const t = starTarget(o.result, h)
    choose(t)
    if (go) engage(t)
    else if (st.current.mode === 'system' || st.current.mode === 'hole') leaveSystem()
  }
  /** A catalogued galaxy by its id, flown to at once. */
  const toNamed = async (id: string) => {
    const g = id === homeRef.current?.id ? homeRef.current : await ask('universe.galaxy', { id }).then((o) => (o.ok ? o.result : null))
    if (!g) return setNote({ text: 'The engine does not know that galaxy.' })
    const t = galaxyTarget(g)
    choose(t)
    engage(t)
  }
  const toGalaxy = (go = false) => {
    const h = homeRef.current
    if (!h) return
    const w = ship.current.world
    // well outside the galaxy you belong to, the way back comes first
    const back = len(sub(h.pos, w)) > 2 * h.radius_ly && target?.id !== h.id
    const g = back ? h : gals.current.filter((x) => x.id !== h.id && x.id !== target?.id).sort((a, b) => len(sub(a.pos, w)) - len(sub(b.pos, w)))[0]
    if (!g) return setNote({ text: 'No other galaxy in reach yet.' })
    const t = galaxyTarget(g)
    choose(t)
    if (go) engage(t)
  }

  /** Where the places list and the tour can take you, in the galaxy you are in and beyond it. */
  const places = (): { key: string; label: string; go: () => unknown }[] => {
    const h = homeRef.current
    const core = model.data?.core_id
    const out: { key: string; label: string; go: () => unknown }[] = []
    if (h?.id === 'milky_way') out.push({ key: 'sol', label: 'The Sun', go: () => toStar('sol', true) })
    if (core) out.push({ key: core, label: 'The core', go: () => toStar(core, true) })
    for (const f of FINDS) out.push({ key: f.kind, label: f.label === 'Black hole' ? 'A black hole' : f.label === 'Pulsar' ? 'A pulsar' : f.label === 'White dwarf' ? 'A white dwarf' : 'A temperate world', go: () => find(f.kind, true) })
    for (const [id, label] of GALAXIES) if (id !== h?.id) out.push({ key: id, label, go: () => toNamed(id) })
    out.push({ key: 'next', label: 'The nearest galaxy', go: () => toGalaxy(true) })
    return out
  }
  const stopTour = () => {
    if (!tour.current) return
    tour.current = null
    setTouring(false)
  }
  const toggleTour = () => {
    if (tour.current) return stopTour()
    // the round is fixed when it starts, from the galaxy you start in
    const mw = homeRef.current?.id === 'milky_way'
    const list = mw ? ['sol', 'temperate', 'pulsar', 'core', 'lmc', 'm31', 'm33', 'milky_way'] : ['temperate', 'black_hole', 'core', 'milky_way', 'sol']
    tour.current = { i: 0, wait: 0.4, list }
    setTouring(true)
  }
  /** The next sight on the round: the Sun, a world, the core, a black hole, then out to the neighbours and home. */
  const tourNext = async () => {
    const T = tour.current
    if (!T) return
    const h = homeRef.current
    let key = T.list[T.i % T.list.length]!
    // the Sun is only reachable from the Milky Way
    if (key === 'sol' && h?.id !== 'milky_way') key = 'milky_way'

    T.i++
    T.wait = 1e9
    const core = model.data?.core_id
    if (key === 'sol') await toStar('sol', true)
    else if (key === 'core' && core) await toStar(core, true)
    else if (key === 'temperate' || key === 'pulsar' || key === 'black_hole') await find(key, true)
    else await toNamed(key)
    // linger once there: the countdown runs only while not under warp
    if (tour.current === T) T.wait = 11
  }

  const engage = (pick?: Target) => {
    const tg = pick ?? target
    const m = st.current.mode
    if (!tg || m === 'trip' || m === 'jump' || m === 'fall') return
    if (m === 'system' || m === 'hole') leaveSystem()
    const s = ship.current
    let to = tg
    let D: number
    if (to.kind === 'galaxy' && to.galaxy) {
      // stop short of a galaxy, where all of it is in view
      const g = to.galaxy
      D = Math.max(0, len(sub(g.pos, s.world)) - 1.4 * g.radius_ly)
      to = { ...to, world: add(s.world, norm(sub(g.pos, s.world)), D) }
    } else D = len(sub(to.world, s.world))
    const rel = sub(to.world, s.world)
    if (len(rel) < 0.05 || D < 0.05) return void arrive(to)
    // go at once; what the engine has to say about the trip fills in as it comes
    const sys = to.kind === 'galaxy' ? null : ask('galaxy.system', { galaxy: to.gal, id: to.id })
    // the engine plots the way: from the scale of the space round you to the scale of where you stop
    const from = s.fly?.scale_ly ?? homeRef.current?.radius_ly ?? 5e4
    const toScale = to.kind === 'galaxy' && to.galaxy ? to.galaxy.radius_ly : 0.05
    const args = { distance_ly: D, from_scale_ly: from, to_scale_ly: toScale, n: 400 }
    const T = { start: s.world, dir: norm(rel), D, warp: null as Warp | null, began: performance.now(), to, plan: null as Rocket | null, sys }
    try {
      T.warp = inline()?.request('ship.trip', args) ?? null
    } catch {
      /* the worker below tries too */
    }
    if (!T.warp)
      void ask('ship.trip', args).then((o) => {
        if (o.ok && trip.current === T) {
          T.warp = o.result
          T.began = performance.now()
        } else if (!o.ok && trip.current === T) void arrive()
      })
    trip.current = T
    void ask('sr.rocket', { distance_ly: Number(D.toPrecision(4)), accel_g: 1, max_beta: cap, round_trip: false, n: 240 }).then((R) => {
      if (R.ok && trip.current === T) T.plan = R.result
    })
    s.thrGoal = 0
    setMode('trip')
  }

  const arrive = async (to: Target | null = trip.current?.to ?? null, caught = false) => {
    if (!to) return
    const T = trip.current
    trip.current = null
    const s = ship.current
    s.world = to.world
    s.thr = 0
    s.thrGoal = 0
    // the trip's clocks are the engine's, for the same trip at a steady 1 g
    if (T?.plan) {
      s.tau += T.plan.ship_time_yr
      s.t += T.plan.earth_time_yr
      setTripLog({ ship: s.tau, galaxy: s.t })
    }
    if (to.kind === 'galaxy' && to.galaxy) {
      s.fwd = norm(sub(to.galaxy.pos, s.world))
      s.up = norm(add(to.galaxy.normal, s.fwd, -dot(to.galaxy.normal, s.fwd)))
      setFlash((f) => f + 1)
      setTarget(null)
      setMode('fly')
      setNote({ text: `${to.galaxy.name}. ${to.galaxy.what}` })
      return
    }
    const o = await (T?.sys ?? ask('galaxy.system', { galaxy: to.gal, id: to.id }))
    if (!o.ok) {
      setMode('fly')
      return setNote({ text: o.error.message })
    }
    setVisit(o.result)
    setFocus(0)
    setCaptured(caught)
    simT.current = 0
    orbit.current = { dist: 7, goal: 5, yaw: 0.6, pitch: 0.22 }
    holeOrbit.current = caught ? { r: 90, goal: 40, theta: 78, phi: 0.6, yaw: 0, pitch: 0 } : { r: 60, goal: 32, theta: 82, phi: 0.6, yaw: 0, pitch: 0 }
    setFlash((f) => f + 1)
    setMode(o.result.star_kind === 'black_hole' ? 'hole' : 'system')
    if (caught) setNote({ text: `Caught by ${o.result.name}.`, sub: 'The explorer pulls you in once you pass this close; at this distance the real pull would only bend your path.' })
  }

  const falling = useRef(false)
  const fallIn = async () => {
    const V = st.current.visit
    if (!V || falling.current || st.current.mode !== 'hole') return
    falling.current = true
    const c = holeOrbit.current
    const R = await ask('kerr.infall', { spin: Math.min(Math.abs(V.spin), 0.998), r_start: Math.max(c.r, 2.6), n: 240, mass_solar: V.mass_solar })
    if (!R.ok) {
      falling.current = false
      c.goal = 8
      return setNote({ text: R.error.message })
    }
    // stop the picture just outside the horizon, where the renderer's camera can still stand
    const rh = Math.max(R.result.horizon_outer, kerrGeometry(Math.min(Math.abs(V.spin), 0.998)).rh)
    let iEnd = R.result.r.findIndex((x) => x < rh * 1.12)
    if (iEnd < 1) iEnd = R.result.r.length - 1
    const s = ship.current
    fall.current = { R: R.result, began: performance.now(), wall: still ? 1.2 : 3.6, tauEnd: R.result.tau[iEnd]!, phi0: c.phi, tau0: s.tau, t0: s.t }
    setMode('fall')
  }

  const jump = async () => {
    const V = st.current.visit
    const h = homeRef.current
    if (!V || !h) return
    // into the tunnel at once; where it comes out is the engine's, and arrives while you are in it
    const began = performance.now()
    setTunnel((n) => n + 1)
    setMode('jump')
    const o = await ask('universe.exit', { galaxy: h.id, id: V.id })
    falling.current = false
    setCaptured(false)
    if (!o.ok) {
      setMode('hole')
      holeOrbit.current.goal = 30
      return setNote({ text: o.error.message })
    }
    const e = o.result
    setTimeout(
      () => {
        const g = e.galaxy
        const s = ship.current
        const local: V3 = [e.x_ly, e.y_ly, e.z_ly]
        s.world = toWorld(g, local)
        // face along the disk, round the galaxy's centre
        const inward = norm(sub([0, 0, 0], local))
        s.fwd = norm(dirWorld(g, norm(add(inward, [-local[1], local[0], 0], 0.6 / Math.max(len(local), 1)))))
        s.up = norm(add(g.normal, s.fwd, -dot(g.normal, s.fwd)))
        s.thr = 0
        s.thrGoal = 0
        cam.current.fwd = s.fwd
        cam.current.up = s.up
        rehome(g)
        gals.current = []
        lastNear.current = { at: 0, pos: [NaN, NaN, NaN] }
        setTarget(null)
        setVisit(null)
        setMode('fly')
        setNote({ text: `You came out in ${g.name}, ${ly(e.jump_ly)} from where you fell in.`, sub: e.model })
        save()
      },
      Math.max(0, (still ? 200 : 900) - (performance.now() - began)),
    )
  }

  const leaveSystem = () => {
    const s = ship.current
    const h = homeRef.current
    const V = st.current.visit
    if (h && V && V.star_kind === 'black_hole') left.current = { id: V.id, at: toLocal(h, s.world) }
    // step back a little, so the star is ahead and not under the camera
    s.world = add(s.world, s.fwd, -0.03)
    setCaptured(false)
    setMode('fly')
  }

  const focusOn = (i: number) => {
    setFocus(i)
    orbit.current.goal = i === 0 ? 5 : 3.2
    orbit.current.dist = orbit.current.goal * 1.6
    if (i > 0) orbit.current.yaw = 0.95
  }

  // ── input ──
  const drag = useRef<{ x: number; y: number; moved: number } | null>(null)
  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return
    drag.current = { x: e.clientX, y: e.clientY, moved: 0 }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    d.x = e.clientX
    d.y = e.clientY
    d.moved += Math.abs(dx) + Math.abs(dy)
    const s = ship.current
    if (mode === 'system') {
      const o = orbit.current
      o.yaw -= dx * 0.006
      o.pitch = Math.max(-1.45, Math.min(1.45, o.pitch + dy * 0.005))
    } else if (mode === 'hole') {
      const c = holeOrbit.current
      c.phi -= dx * 0.006
      c.theta = Math.max(3, Math.min(177, c.theta + dy * 0.25))
    } else if (mode === 'map') {
      mapYaw.current -= dx * 0.005
    } else if (mode === 'fly') {
      steer.current.dragYaw += dx * 0.0032
      steer.current.dragPitch += dy * 0.0032
    }
    if (d.moved > 6) stopTour()
  }
  const onUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    drag.current = null
    if (!d || d.moved > 6) return
    const v = lastView.current
    if (!v) return
    const rect = e.currentTarget.getBoundingClientRect()
    const px = e.clientX - rect.left
    const py = e.clientY - rect.top
    if (mode === 'map') void pickOnMap(v, px, py, rect.width, rect.height)
    else if (mode === 'fly') pickStar(v, px, py, rect.width, rect.height)
  }
  const pickStar = (v: View, px: number, py: number, w: number, h: number) => {
    const sc = sector.current
    const H = homeRef.current
    if (!sc || !H || sc.gal !== H.id || !v.points) return
    const R = sc.res
    let best = -1
    let score = Infinity
    for (let i = 0; i < R.x.length; i++) {
      const rel: V3 = [R.x[i]! - v.pos[0], R.y[i]! - v.pos[1], R.z[i]! - v.pos[2]]
      const p = GalaxyRenderer.project(v, rel, w, h)
      if (!p) continue
      const dd = Math.hypot(p[0] - px, p[1] - py)
      if (dd > 18) continue
      const r2 = rel[0] ** 2 + rel[1] ** 2 + rel[2] ** 2
      const bright = R.kind[i] === 3 ? 0.5 / r2 : R.lum[i]! / r2
      const sc2 = dd - 4 * Math.log10(bright + 1e-12)
      if (sc2 < score) {
        score = sc2
        best = i
      }
    }
    if (best < 0) return
    choose({ id: R.id[best]!, name: R.name[best]!, kind: KIND_CODE[R.kind[best]!] ?? 'star', world: toWorld(H, [R.x[best]!, R.y[best]!, R.z[best]!]), gal: H.id })
    pick.current = best
  }
  const pickOnMap = async (v: View, px: number, py: number, w: number, h: number) => {
    const H = homeRef.current
    if (!H || mapD.current.d > 6 * H.radius_ly) return
    const t = Math.tan(v.fov / 2)
    const nx = (px / w) * 2 - 1
    const ny = 1 - (py / h) * 2
    const d = norm(add(add(v.fwd, v.right, nx * t * (w / h)), v.up, ny * t))
    if (d[2] >= 0) return
    const k = -v.pos[2] / d[2]
    const p = add(v.pos, d, k)
    if (Math.hypot(p[0], p[1]) > H.radius_ly * 1.1) return setNote({ text: `That is outside ${H.name}.` })
    setBusy('map')
    const o = await ask('galaxy.find', { galaxy: H.id, x_ly: p[0], y_ly: p[1], z_ly: 0, kind: 'star', max_radius_ly: 400 })
    setBusy(null)
    if (o.ok && o.result.found) choose(starTarget({ id: o.result.id, name: o.result.name, star_kind: o.result.star_kind, x: o.result.x, y: o.result.y, z: o.result.z }, H))
    else setNote({ text: 'No star close to that spot.' })
  }

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.('input,textarea,select,[contenteditable]')) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const k = e.key.toLowerCase()
      if (mode === 'motion') {
        if (k === 'escape') {
          e.stopImmediatePropagation()
          setMode('fly')
        }
        return
      }
      if (k === 'escape') {
        e.stopImmediatePropagation()
        if (mode === 'system' || mode === 'hole') leaveSystem()
        else if (mode === 'map') setMode('fly')
        else if (mode === 'fly') {
          save()
          onLeave()
        }
        return
      }
      if (k === 'm' && (mode === 'fly' || mode === 'map')) setMode(mode === 'map' ? 'fly' : 'map')
      else if (k === 'enter' && target && (mode === 'fly' || mode === 'map')) engage()
      else if (k === 't' && (mode === 'fly' || mode === 'system' || mode === 'hole')) toggleTour()
      else if (k === 'x' && mode === 'trip') {
        // drop out of warp where you are
        trip.current = null
        setMode('fly')
      } else if (k === 'x') ship.current.thrGoal = 0
      else if (k >= '1' && k <= '4' && mode === 'fly') ship.current.thrGoal = GEARS[Number(k) - 1]!.thr
      else if (['w', 's', 'a', 'd', 'q', 'e', 'shift', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(k)) {
        if (k.startsWith('arrow')) e.preventDefault()
        keys.current.add(k)
        if (k !== 'shift') stopTour()
      }
    }
    const up = (e: KeyboardEvent) => keys.current.delete(e.key.toLowerCase())
    const blur = () => keys.current.clear()
    addEventListener('keydown', down, true)
    addEventListener('keyup', up)
    addEventListener('blur', blur)
    return () => {
      removeEventListener('keydown', down, true)
      removeEventListener('keyup', up)
      removeEventListener('blur', blur)
    }
  })

  const onWheel = (e: React.WheelEvent) => {
    const f = Math.exp(e.deltaY * 0.0015)
    if (mode === 'system') orbit.current.goal = Math.max(1.4, Math.min(4e4, orbit.current.goal * f))
    else if (mode === 'hole') {
      const c = holeOrbit.current
      c.goal = Math.max(4, Math.min(200, c.goal * f))
    } else if (mode === 'map') {
      const H = homeRef.current
      mapD.current.goal = Math.max((H?.radius_ly ?? 5e4) * 1.2, Math.min(5e7, mapD.current.goal * f))
    } else if (mode === 'fly') {
      // in flight the wheel is the throttle
      const s = ship.current
      s.thrGoal = Math.min(1, Math.max(0, s.thrGoal - e.deltaY * 0.0009))
      if (s.thrGoal < 0.02) s.thrGoal = 0
    }
  }

  // ── what is on screen ──
  const W = place.data
  const I = starT && info.data && info.data.id === starT.id ? info.data : null
  const G = galT && gInfo.data && gInfo.data.id === galT.id ? gInfo.data : null
  const Pl = plan.data
  const V = visit
  const flying = mode === 'fly' || mode === 'map'
  const moving = flying && gear > 0
  const [speedC, setSpeedC] = useState(0)
  useEffect(() => {
    if (!moving) return
    const t = setInterval(() => setSpeedC(ship.current.fly?.speed_c ?? 0), 500)
    return () => clearInterval(t)
  }, [moving])
  const outside = !!W && W.region === 'intergalactic space'
  const shown = useMemo(() => galaxies.slice(0, 160), [galaxies])

  return (
    <div className="gy" data-mode={mode}>
      <div
        className="gy-view"
        ref={ref}
        tabIndex={0}
        role="img"
        aria-label="Space to fly through, galaxy to galaxy. Drag to steer; scroll or W and S change the throttle."
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => (drag.current = null)}
        onWheel={onWheel}
      >
        <canvas ref={canvas} hidden={holeOn} />
        {holeOn && <canvas ref={holeCanvas} />}
        <div className="gy-mark" ref={marker} aria-hidden>
          <span>{target?.name}</span>
        </div>
        <div className="gy-you" ref={youMark} aria-hidden>
          <span>You</span>
        </div>
        {!holeOn &&
          shown.map((g) => (
            <button
              type="button"
              key={g.id}
              className="gy-gal"
              data-real={g.real || undefined}
              ref={(el) => {
                if (el) labels.current.set(g.id, el)
                else labels.current.delete(g.id)
              }}
              onClick={() => choose(galaxyTarget(g))}
            >
              <span>{g.name}</span>
            </button>
          ))}
        {flash > 0 && <div className="gy-flash" key={`f${flash}`} aria-hidden onAnimationEnd={() => setFlash(0)} />}
        {mode === 'fall' && <div className="gy-dark" aria-hidden />}
        {tunnel > 0 && <div className="gy-tunnel" key={`t${tunnel}`} aria-hidden onAnimationEnd={(e) => e.target === e.currentTarget && setTunnel(0)} />}
        {err && <p className="gy-err">This view needs WebGL 2 with float render targets. {err}</p>}
        {!home && !err && <p className="gy-wait">Building the universe…</p>}
      </div>

      <button type="button" className="gy-b gy-leave" onClick={() => (save(), onLeave())} title="All labs  Esc">
        All labs
      </button>

      <aside className="gy-read" aria-live="polite">
        {mode === 'trip' || mode === 'fall' ? (
          <div ref={live} />
        ) : mode === 'jump' ? (
          <div className="gy-big">Through</div>
        ) : mode === 'system' && V ? (
          <>
            <div className="gy-big">{V.name}</div>
            <div>{describe(V)}</div>
            {planet < 0 ? (
              <>
                {V.surface && (
                  <div>
                    A clock on its surface loses <b>{duration(-V.surface.per_year_s)}</b> a year against one far away
                  </div>
                )}
                <div className="gy-dim">
                  {sci(V.luminosity_solar, 3)} times the Sun's light, {sci(V.radius_solar, 3)} solar radii, {length(V.radius_m)}
                </div>
                {V.pulsar && (
                  <div className="gy-dim">
                    Its beams are shown turning once every {duration(Math.max(V.period_s, 1.2))}; the real star turns once every {duration(V.period_s)}.
                  </div>
                )}
                <div className="gy-dim">{planetLine(V)}</div>
              </>
            ) : (
              <>
                <div className="gy-big gy-sub">{V.planets.name[planet]}</div>
                <div>
                  {cap1(PLANET_WORD[V.planets.kind[planet]!] ?? '')}, {sci(V.planets.mass_earth[planet]!, 3)} Earth masses, {Math.round(V.planets.temperature_k[planet]!)} K
                </div>
                <div className="gy-dim">
                  {sci(V.planets.a_au[planet]!, 3)} AU out, a year of {years(V.planets.period_yr[planet]!)}, a day of {duration(V.planets.day_h[planet]! * 3600)}
                </div>
                {orbitClock.data && (
                  <div>
                    A clock in its orbit loses <b>{duration(-orbitClock.data.per_year_s)}</b> a year to the star's gravity and its own speed
                  </div>
                )}
              </>
            )}
            {tripLog && (
              <div className="gy-dim">
                Since you set out, {years(tripLog.ship)} on your clock and {years(tripLog.galaxy)} outside.
              </div>
            )}
          </>
        ) : mode === 'hole' && V ? (
          <>
            <div className="gy-big">{V.name}</div>
            <div>{describe(V)}</div>
            <div>
              <b>r = {sci(holeCam.r, 3)} M</b>, {length((holeCam.r * V.rs_m) / 2)} out, {holeCam.theta}° from the spin axis
            </div>
            {holeRate.data ? (
              <div>
                Hovering here, your clock runs at <b>{sci(holeRate.data.rate, 5)}</b> of a distant one
              </div>
            ) : (
              <div className="gy-dim">Too close to hover here</div>
            )}
            <div className="gy-dim">
              {captured ? 'Being drawn in. Burn away now, or let it take you.' : 'Scroll in past 4.5 M, or fall in, and it takes you.'} The horizon's radius is{' '}
              {length(V.radius_m)}.
            </div>
          </>
        ) : (
          <>
            {W && home && (
              <div>
                {outside
                  ? `You are outside ${home.name}, ${ly(W.r_core_ly)} from its centre.`
                  : `${where(W.region, home)}, ${ly(W.r_core_ly)} from the core and ${sci(Math.abs(W.z_ly), 3)} light years ${W.z_ly >= 0 ? 'above' : 'below'} the plane.`}
              </div>
            )}
            {moving ? (
              <div className="gy-dim">
                Under warp{speedC ? `, ${sci(speedC, 3)} times the speed of light` : ''}. It is the explorer's shortcut: nothing real outruns light, so no clock is kept on the way.
              </div>
            ) : (
              <div className="gy-dim">Standing still.</div>
            )}
            {tripLog && (
              <div className="gy-dim">
                Since you set out, {years(tripLog.ship)} on your clock and {years(tripLog.galaxy)} outside.
              </div>
            )}
          </>
        )}
        <div className="gy-prov">
          {mode === 'system'
            ? 'Drag to orbit, scroll to move closer.'
            : mode === 'hole' || mode === 'fall'
              ? 'Kerr metric, exact. What lies past the horizon is the explorer’s rule, not physics.'
              : mode === 'map'
                ? 'Scroll to zoom out to the galaxies round you; pick one, or a place in this galaxy to find a star there. M or Esc goes back.'
                : mode === 'trip'
                  ? 'Warp is the explorer’s; the 1 g figures are the engine’s, for the same trip flown for real.'
                  : 'Drag to steer, scroll for the throttle (or W and S), Shift to boost. Pick a place on the right to go there, or take the tour (T). M for the map.'}{' '}
          {W && (mode === 'fly' || mode === 'map') ? `Galaxy: ${W.model}, ${W.kind}.` : ''}
        </div>
      </aside>

      {target && flying && (
        <section className="gy-target" aria-label="Target">
          <div className="gy-big">{target.name}</div>
          {I && <div>{describe(I)}</div>}
          {I?.distance_ly !== undefined && <div>{ly(I.distance_ly)} away</div>}
          {I && planetLine(I) && <div className="gy-dim">{planetLine(I)}</div>}
          {G && (
            <>
              <div>{describeGalaxy(G)}</div>
              <div>{ly(G.distance_ly)} away</div>
              <div className="gy-dim">{G.real ? `${G.what} ${G.source}` : G.what}</div>
            </>
          )}
          {Pl && (
            <div className="gy-plan">
              At a steady 1 g, <b>{years(Pl.ship_time_yr)}</b> on your clock and <b>{years(Pl.earth_time_yr)}</b> outside, peaking at γ {sci(Pl.peak_gamma, 3)}.
            </div>
          )}
          <div className="gy-row">
            <div className="gy-seg" role="group" aria-label="Top speed">
              {CAPS.map((c) => (
                <button type="button" className="gy-b" key={c.label} aria-pressed={cap === c.v} onClick={() => setCap(c.v)}>
                  {c.label}
                </button>
              ))}
            </div>
            <button type="button" className="gy-b gy-go" onClick={() => engage()}>
              {I?.distance_ly !== undefined && I.distance_ly < 0.05 ? 'Visit' : 'Travel there'}
            </button>
          </div>
        </section>
      )}

      {note && (
        <p className="gy-note" role="status">
          {note.text}
          {note.sub && <span className="gy-note-sub">{note.sub}</span>}
        </p>
      )}

      {(mode === 'fly' || mode === 'system' || mode === 'hole' || mode === 'trip') && home && (
        <nav className="gy-places" aria-label="Places to go">
          <button type="button" className="gy-tour" aria-pressed={touring} onClick={toggleTour} title="T">
            {touring ? 'Stop the tour' : 'Take the tour'}
          </button>
          {places().map((p) => {
            const here = target?.id === p.key || ((mode === 'system' || mode === 'hole') && visit?.id === p.key)
            return (
              <button
                type="button"
                key={p.key}
                className="gy-rung"
                aria-current={here ? 'location' : undefined}
                aria-busy={busy === p.key}
                disabled={mode === 'trip'}
                onClick={() => {
                  stopTour()
                  void p.go()
                }}
              >
                <span>{p.key === 'next' && outside && target?.id !== home.id ? `Back to ${home.name}` : p.label}</span>
                <i aria-hidden />
              </button>
            )
          })}
        </nav>
      )}

      <div className="gy-dock">
        {flying && (
          <>
            <span className="gy-speed" aria-live="off">
              {moving && speedC > 0 ? (
                <>
                  <b>{sci(speedC, 2)}</b> c
                </>
              ) : (
                'At rest'
              )}
            </span>
            <div className="gy-seg" role="group" aria-label="Throttle">
              {GEARS.map((g, i) => (
                <button
                  type="button"
                  className="gy-b"
                  key={g.label}
                  title={`${i + 1}`}
                  aria-pressed={Math.abs(gear / 100 - g.thr) < 0.01}
                  onClick={() => (ship.current.thrGoal = g.thr)}
                >
                  {g.label}
                </button>
              ))}
            </div>
            <button type="button" className="gy-b gy-map" aria-pressed={mode === 'map'} onClick={() => setMode(mode === 'map' ? 'fly' : 'map')}>
              Map
            </button>
            {home?.id === 'milky_way' && (
              <button type="button" className="gy-b gy-map" onClick={() => setMode('motion')}>
                Motion
              </button>
            )}
          </>
        )}
        {mode === 'system' && V && (
          <>
            <div className="gy-seg" role="group" aria-label="Look at">
              <button type="button" className="gy-b" aria-pressed={focus === 0} onClick={() => focusOn(0)}>
                {V.name}
              </button>
              {V.planets.name.map((n, i) => (
                <button type="button" className="gy-b" key={n} aria-pressed={focus === i + 1} onClick={() => focusOn(i + 1)}>
                  {n}
                </button>
              ))}
            </div>
            <div className="gy-seg" role="group" aria-label="Time per second">
              {SYS_WARPS.map((w) => (
                <button type="button" className="gy-b" key={w.label} aria-pressed={sysWarp === w.yr} onClick={() => setSysWarp(w.yr)}>
                  {w.label}
                </button>
              ))}
            </div>
          </>
        )}
        {mode === 'hole' && (
          <button type="button" className="gy-b gy-go" onClick={() => void fallIn()}>
            Fall in
          </button>
        )}
        {(mode === 'system' || mode === 'hole') && (
          <button type="button" className="gy-b" onClick={leaveSystem}>
            {mode === 'hole' && captured ? 'Burn away' : 'Back to space'}
          </button>
        )}
        {mode === 'trip' && (
          <button type="button" className="gy-b" onClick={() => ((trip.current = null), setMode('fly'))} title="X">
            Drop out
          </button>
        )}
      </div>
      {mode === 'motion' && <Motion shape={model.data} onBack={() => setMode('fly')} />}
    </div>
  )
}

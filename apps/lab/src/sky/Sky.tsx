// Space: the real sky, photographed. Drag to look around, scroll to look closer, or pick a picture
// and be taken to where it was taken. The pictures come from the surveys named in hips.ts; where each
// one is, how far and how wide comes from the engine (sky.sights).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ResultOf } from '@gravity/engine'
import { ask } from '../lib/engine.ts'
import { hashParam, reducedMotion, useLatest, usePersist } from '../lib/hooks.ts'
import { ARCHIVE, type Pic, PhotoSky, angle, cross, dot, kOf, lookAt, norm, project, radec, turn, unproject, type V3, type View } from './hips.ts'
import { Score } from '../film/score.ts'
import { SkyMusic } from './music.ts'
import { Organ } from './organ.ts'
import './sky.css'
import { dprCap } from '../lib/quality.ts'

type Sights = ResultOf<'sky.sights'>
type Sight = Sights['sights'][number] & { dir: V3; up: V3 }

const RAD = Math.PI / 180
const WIDE = 100 * RAD
const MAX_FOV = 150 * RAD
const SAVE_W = 3840
const SAVE_H = 2160
const WANDER_S = 45

/** The site's own score, a calmer one written for this screen, or neither. */
const SONGS = { song: 'Space Song', film: 'Film song', organ: 'Organ', calm: 'Calm', off: 'Off' }
type Music = keyof typeof SONGS
const AFTER: Record<Music, Music> = { film: 'organ', organ: 'calm', calm: 'off', off: 'song', song: 'film' }
// Beach House, slowed and reverbed. It plays in YouTube's own player, which has to stay in view.
const SONG = 'QCIGciNcCbU'

const GROUPS: [string, string][] = [
  ['all', 'Everything'],
  ['nebula', 'Nebulae'],
  ['remnant', 'Dying stars'],
  ['cluster', 'Clusters'],
  ['galaxy', 'Galaxies'],
  ['collision', 'Collisions'],
  ['lens', 'Bent light'],
  ['deep', 'Deep views'],
]

const count = (x: number) => {
  const n = (y: number) => Number(y.toPrecision(3)).toLocaleString('en-GB')
  return x >= 1e9 ? `${n(x / 1e9)} billion` : x >= 1e6 ? `${n(x / 1e6)} million` : n(x)
}

const thumb = (s: Sight) =>
  s.by === 'survey'
    ? `https://alasky.cds.unistra.fr/hips-image-services/hips2fits?hips=${encodeURIComponent(s.width_deg > 9 ? 'CDS/P/DM/flux-color-Rp-G-Bp/I/355/gaiadr3' : 'CDS/P/DSS2/color')}&width=320&height=200&fov=${s.width_deg}&projection=TAN&coordsys=icrs&ra=${s.ra_deg}&dec=${s.dec_deg}&format=jpg`
    : `${ARCHIVE[s.by]}/thumb300y/${s.id}.jpg`

// ---------------------------------------------------------------------------- travelling
// A picture is never flown to. The view leans towards it while its pieces load, then one melts into
// the other, both still moving the same way.
const MELT_S = 2.6
interface Next {
  s: Sight | null
  id?: string
  v: View
  t: number
  /** The most pieces it has lacked. */
  most: number
  /** A part of the picture, not its resting view. */
  part: boolean
}
/** The picture that fills the window for a sight, or null for a stretch of the sky itself. */
const picOf = (s: Sight | null) => (s && s.by !== 'survey' ? s.id : null)
interface Leaving {
  v: View
  t: number
  /** Where the view is heading, when that is on screen. */
  to: V3 | null
  out: boolean
}

/** Turn the whole view so that what was at `a` is at `b`. */
function carry(v: View, a: V3, b: V3): View {
  const x = cross(a, b)
  const s = Math.hypot(...x)
  if (s < 1e-14) return v
  const k: V3 = [x[0] / s, x[1] / s, x[2] / s]
  const t = Math.atan2(s, dot(a, b))
  return lookAt(norm(turn(v.c, k, t)), turn(v.up, k, t), v.fov)
}

export default function Sky({ onLeave }: { onLeave: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const marks = useRef<HTMLDivElement>(null)
  const strip = useRef<HTMLDivElement>(null)
  const sky = useRef<PhotoSky | null>(null)
  const S = useRef({
    v: lookAt([1, 0, 0], [0, 0, 1], WIDE) as View,
    next: null as Next | null,
    hint: null as { v: View; id: string | null } | null,
    /** How far past the end of its range the view has been pushed, in natural logs. */
    push: 0,
    /** The gesture that just opened or left a picture is still going on: it has had its effect. */
    deaf: false,
    wheelAt: 0,
    grabbed: false,
    old: null as Leaving | null,
    /** How fast the view is leaning in, in natural logs of its field a second. */
    pace: 0,
    open: 0,
    zoom: null as { fov: number; x: number; y: number; k?: number } | null,
    spin: null as { k: V3; w: number } | null,
    rest: null as { s: Sight; v: View; t: number } | null,
    idle: 0,
    busy: false,
    w: 1,
    h: 1,
    dpr: 1,
  })
  const [data, setData] = useState<Sights | null>(null)
  const [at, setAt] = useState<Sight | null>(null)
  const [going, setGoing] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [tune, setMusic] = usePersist<Music>('gravity:space.song', 'film')
  const music = tune in SONGS ? tune : 'film' // a song may have left the list
  const [lens, setLens] = useState<string | null>(null)
  const [group, setGroup] = useState('all')
  const [quiet, setQuiet] = useState(false)
  const [bare, setBare] = useState(false)
  const [wander, setWander] = useState(false)
  const [saving, setSaving] = useState<string | null>(null)
  const [trouble, setTrouble] = useState<string | null>(null)
  const [seen, setSeen] = usePersist<string[]>('gravity:space.seen', [])

  const all = useMemo<Sight[]>(
    () =>
      (data?.sights ?? []).map((s) => {
        const dir = radec(s.ra_deg, s.dec_deg)
        const east = norm(cross([0, 0, 1], dir))
        const north = cross(dir, east)
        const a = s.rotation_deg * RAD
        return { ...s, dir, up: [0, 1, 2].map((i) => north[i]! * Math.cos(a) - east[i]! * Math.sin(a)) as V3 }
      }),
    [data],
  )
  const sights = useMemo(() => all.filter((s) => !s.of), [all])
  const shown = useMemo(() => sights.filter((s) => group === 'all' || s.kind === group), [sights, group])

  const home = useCallback((): View | null => (data ? lookAt(data.galaxy_centre as V3, data.galaxy_north as V3, WIDE) : null), [data])

  /** The view that fills the window with a picture. */
  const frameOf = useCallback((s: Sight): View => {
    const { w, h } = S.current
    const fov = Math.min(s.width_deg, (s.height_deg * w) / h) * RAD * (s.by === 'survey' ? 1 : 0.94)
    // a tall picture opens above its middle, where its subject usually is, and drifts down from there
    const high = s.by === 'survey' ? 0 : Math.max(0, s.height_deg * RAD - (fov * h) / w) * 0.25
    return lookAt(norm([0, 1, 2].map((i) => s.dir[i]! + s.up[i]! * high) as V3), s.up, fov)
  }, [])

  const go = useCallback(
    (s: Sight | null, view?: View) => {
      const c = S.current
      const to = view ?? (s ? frameOf(s) : home())
      if (!to) return
      c.zoom = c.spin = c.rest = null
      c.push = 0
      c.next = { s, id: s?.id, v: to, t: 0, most: 1, part: !!view }
      setGoing(s?.of ?? s?.id ?? 'sky')
    },
    [frameOf, home],
  )
  /** Out of a picture: to a wider one around it, or to the sky it is in. */
  const leave = useCallback(
    (from: Sight) => {
      if (!data) return
      const wide = (x: Sight) => Math.min(x.width_deg, x.height_deg)
      const around = all
        .filter((x) => !x.of && x.by !== 'survey' && wide(x) > 2 * from.width_deg && angle(x.dir, from.dir) < (wide(x) / 2) * RAD * 0.9)
        .sort((x, y) => wide(x) - wide(y))[0]
      if (around) go(around, lookAt(from.dir, around.up, Math.min(frameOf(around).fov, frameOf(from).fov * 3.4)))
      else go(null, lookAt(from.dir, data.galaxy_north as V3, 42 * RAD))
    },
    [all, data, go, frameOf],
  )

  // ------------------------------------------------------------------ the engine's list of places
  useEffect(() => {
    let live = true
    ask('sky.sights', {}).then((o) => {
      if (!live) return
      if (o.ok) setData(o.result)
      else setTrouble('The engine did not answer.')
    })
    return () => {
      live = false
    }
  }, [])
  const started = useRef(false)
  useEffect(() => {
    if (started.current || !data) return
    started.current = true
    const s = sights.find((x) => x.id === hashParam('at'))
    S.current.v = (s ? frameOf(s) : home())!
    if (sky.current) sky.current.show = picOf(s ?? null)
    if (s) {
      S.current.rest = { s, v: S.current.v, t: 0 }
      setAt(s)
      setLens(s.id)
    }
  }, [data, sights, frameOf, home])

  useEffect(() => {
    const r = sky.current
    if (!r) return
    r.pics = new Map(
      all
        .filter((s) => s.by !== 'survey')
        .map((s) => [s.id, { id: s.id, by: s.by as Pic['by'], c: s.dir, right: lookAt(s.dir, s.up, 1).right, up: s.up, px: (s.width_deg * RAD) / s.width_px, w: s.width_px, h: s.height_px }]),
    )
  }, [all])
  useEffect(() => {
    if (!started.current) return // the address still says where to begin
    history.replaceState(null, '', at ? `#/space?at=${at.id}` : '#/space')
  }, [at])

  // ------------------------------------------------------------------ music
  const score = useRef<{ close(): void; arrive?(kind: string): void } | null>(null)
  useEffect(() => {
    if (music === 'off' || music === 'song') return
    let gone = false
    const ctx = new AudioContext({ latencyHint: 'playback' })
    // a page opened directly may not sound until it has been touched
    const wake = () => void ctx.resume().catch(() => {})
    wake()
    addEventListener('pointerdown', wake)
    addEventListener('pointerup', wake)
    addEventListener('keydown', wake)
    const on = () => {
      if (gone || score.current || ctx.state !== 'running') return
      if (music === 'calm' || music === 'organ') {
        const m = music === 'calm' ? new SkyMusic(ctx) : new Organ(ctx)
        m.start()
        score.current = m
      } else {
        const m = new Score(ctx)
        m.setVolume(0.45)
        void m.start('ambient')
        score.current = m
      }
    }
    ctx.addEventListener('statechange', on)
    on()
    return () => {
      gone = true
      removeEventListener('pointerdown', wake)
      removeEventListener('pointerup', wake)
      removeEventListener('keydown', wake)
      if (score.current) score.current.close()
      else void ctx.close()
      score.current = null
    }
  }, [music])

  // Have the next picture along ready before it is asked for.
  const follow = (at && shown[shown.indexOf(at) + 1]) || null
  const hint = useCallback((s: Sight | null) => void (S.current.hint = s && { v: frameOf(s), id: picOf(s) }), [frameOf])
  useEffect(() => hint(follow), [hint, follow])

  // ------------------------------------------------------------------ the loop
  const wandering = useLatest(wander)
  const arrive = (s: Sight | null) => {
    const main = s?.of ? (all.find((x) => x.id === s.of) ?? s) : s
    setAt(main)
    setLens(s?.id ?? null)
    setGoing(null)
    if (main) setSeen((x) => (x.includes(main.id) ? x : [...x, main.id]))
    score.current?.arrive?.(s?.kind ?? 'sky')
  }
  const latest = useLatest({ sights, shown, seen, at, go, arrive, north: data?.galaxy_north as V3 | undefined })
  useEffect(() => {
    const c = canvas.current!
    let r: PhotoSky
    try {
      r = new PhotoSky(c)
    } catch (e) {
      setTrouble((e as Error).message)
      return
    }
    sky.current = r
    const s = S.current
    const size = () => {
      s.w = innerWidth
      s.h = innerHeight
      s.dpr = dprCap(2.5)
      c.width = Math.round(s.w * s.dpr)
      c.height = Math.round(s.h * s.dpr)
    }
    size()
    addEventListener('resize', size)
    if (import.meta.env.DEV) (globalThis as Record<string, unknown>).__sky = { r, s }
    let raf = 0,
      last = performance.now(),
      wait = 0,
      frames = 0
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      if (s.busy || !started.current) return
      s.idle += dt
      const before = s.v
      const still = reducedMotion()
      // lean towards what is coming
      const lean = (v: View, to: V3 | null, out: boolean, pace: number) => {
        s.pace += (pace - s.pace) * (1 - Math.exp(-dt * 1.6))
        if (still || out) return v
        const nv = { ...v, fov: Math.min(MAX_FOV, v.fov * Math.exp(-s.pace * dt)) }
        const p = to && project(v, kOf(v.fov, s.w), to)
        return p ? carry(nv, unproject(nv, kOf(nv.fov, s.w), p[0], p[1]), to) : nv
      }
      if (s.next) {
        const n = s.next
        n.t += dt
        const p = project(s.v, kOf(s.v.fov, s.w), n.v.c)
        const to = n.s && n.v.fov < s.v.fov * 0.5 && p && Math.abs(p[0]) < s.w / 2 && Math.abs(p[1]) < s.h / 2 ? n.v.c : null
        const out = !n.s
        s.v = lean(s.v, to, out, 0.05)
        const lack = r.ahead
        n.most = Math.max(n.most, lack)
        // one slow piece is no reason to wait: it can come in later
        const here = lack === 0 || (n.t > 1.8 && lack <= n.most * 0.2) || (n.t > 3.5 && lack <= n.most * 0.5)
        if (!s.old && ((n.t > 0.3 && here) || n.t > 7)) {
          s.old = { v: s.v, t: 0, to, out }
          r.turn(picOf(n.s))
          s.next = null
          s.v = n.v
          s.rest = n.s && !n.part ? { s: n.s, v: n.v, t: 0 } : null
          if (!n.s && !still) {
            s.v = { ...n.v, fov: n.v.fov * 0.82 }
            s.zoom = { fov: n.v.fov, x: s.w / 2, y: s.h / 2, k: 0.7 }
          }
          wait = 0
          latest.current.arrive(n.s)
        }
      }
      if (s.old) {
        s.old.t += dt * (s.next ? 2 : 1)
        s.old.v = lean(s.old.v, s.old.to, s.old.out, s.old.to ? 0.75 : 0.16)
        if (s.old.t >= MELT_S) {
          s.old = null
          s.pace = 0
        }
      }
      {
        if (s.zoom) {
          const z = s.zoom
          const K = kOf(s.v.fov, s.w)
          const p = unproject(s.v, K, z.x - s.w / 2, s.h / 2 - z.y)
          const f = Math.exp(Math.log(s.v.fov) + Math.log(z.fov / s.v.fov) * (1 - Math.exp(-dt * (z.k ?? 7))))
          const nv = { ...s.v, fov: f }
          s.v = carry(nv, unproject(nv, kOf(f, s.w), z.x - s.w / 2, s.h / 2 - z.y), p)
          if (Math.abs(Math.log(f / z.fov)) < 1e-3) s.zoom = null
        }
        if (s.spin) {
          s.v = lookAt(norm(turn(s.v.c, s.spin.k, s.spin.w * dt)), turn(s.v.up, s.spin.k, s.spin.w * dt), s.v.fov)
          s.spin.w *= Math.exp(-dt * 3.2)
          if (s.spin.w < s.v.fov * 2e-4) s.spin = null
        }
        // at rest on a picture, the view drifts slowly along it and back
        if (s.rest && !reducedMotion()) {
          const q = s.rest
          q.t += dt
          const A = s.h / s.w
          const spareX = Math.max(0, q.s.width_deg * RAD - q.v.fov) / 2,
            spareY = Math.max(0, q.s.height_deg * RAD - q.v.fov * A) / 2
          const e = Math.sin((q.t * 2 * Math.PI) / 110) * Math.min(1, q.t / 8)
          // it goes on leaning in for a while, then breathes
          const near = 1 - 0.07 * (1 - Math.exp(-q.t / 3.5)) - 0.025 * (1 - Math.cos((q.t * 2 * Math.PI) / 140))
          const dx = Math.min(spareX * 0.7, q.v.fov * 0.5) * e,
            dy = 0.6 * spareY * (1 - Math.cos((q.t * 2 * Math.PI) / 110))
          const d = norm([0, 1, 2].map((i) => q.v.c[i]! + q.v.right[i]! * dx - q.v.up[i]! * dy) as V3)
          s.v = lookAt(d, q.v.up, q.v.fov * near)
        }
        if (wandering.current && !s.next) {
          wait += dt
          if (wait > WANDER_S || !latest.current.at) {
            wait = 0
            const L = latest.current
            const fresh = L.shown.filter((x) => x.id !== L.at?.id && !L.seen.includes(x.id))
            const pool = fresh.length ? fresh : L.shown.filter((x) => x.id !== L.at?.id)
            const pick = pool[Math.floor(Math.random() * pool.length)]
            if (pick) L.go(pick)
          }
        }
      }
      const north = latest.current.north
      // seen wide, the sky keeps the Milky Way in the window: away from it there is only dark
      if (north && !r.show) {
        const wide = Math.min(1, Math.max(0, (s.v.fov - 45 * RAD) / (40 * RAD)))
        const most = (90 - 90 * wide) * RAD + wide * 0.3 * s.v.fov * Math.min(1, s.h / s.w)
        const b = Math.asin(Math.max(-1, Math.min(1, dot(s.v.c, north))))
        if (Math.abs(b) > most) {
          const flat = norm([0, 1, 2].map((i) => s.v.c[i]! - north[i]! * Math.sin(b)) as V3)
          const to = most * Math.sign(b)
          const c = [0, 1, 2].map((i) => flat[i]! * Math.cos(to) + north[i]! * Math.sin(to)) as V3
          s.v = carry(s.v, s.v.c, c)
        }
      }
      // let go of, it settles level with it
      if (north && !r.show && !s.grabbed && !s.old && Math.abs(dot(s.v.c, north)) < 0.97) {
        const level = lookAt(s.v.c, north, s.v.fov)
        const roll = Math.atan2(dot(s.v.up, level.right), dot(s.v.up, level.up))
        if (Math.abs(roll) > 1e-3) {
          const a = roll * Math.exp(-dt * 1.6)
          s.v = lookAt(s.v.c, [0, 1, 2].map((i) => level.up[i]! * Math.cos(a) + level.right[i]! * Math.sin(a)) as V3, s.v.fov)
        }
      }
      // a picture being looked at fills the window until it is zoomed out of
      s.v = r.within(s.v, c.width, c.height)
      const lack = r.frame(s.v, dt, s.next ? { v: s.next.v, id: picOf(s.next.s), soon: true } : s.old ? null : s.hint, s.old && { v: s.old.v, k: s.old.t / MELT_S })
      // the curtain goes up once there is a sky to see
      if (s.open < 9) {
        s.open += dt
        if (lack === 0 || s.open > 4) {
          s.open = 9
          setOpen(true)
        }
      }
      if (before !== s.v || ++frames % 12 === 0) label()
    }
    raf = requestAnimationFrame(tick)
    const look = setInterval(() => {
      setQuiet(s.idle > 7)
      setTrouble((t) => (r.offline ? 'The sky surveys cannot be reached. The pictures need a connection.' : t?.startsWith('The sky') ? null : t))
    }, 600)
    return () => {
      cancelAnimationFrame(raf)
      clearInterval(look)
      removeEventListener('resize', size)
      r.dispose()
      sky.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ------------------------------------------------------------------ marks on the sky
  const label = () => {
    const box = marks.current
    if (!box) return
    const s = S.current
    const K = kOf(s.v.fov, s.w)
    const taken: [number, number, number][] = []
    const els = box.children
    const list = latest.current.sights
    for (let i = 0; i < els.length; i++) {
      const el = els[i] as HTMLElement
      const q = list[i]
      const p = q && project(s.v, K, q.dir)
      const size = q ? (q.width_deg * RAD) / K : 0
      const x = p ? s.w / 2 + p[0] : -99,
        y = p ? s.h / 2 - p[1] : -99
      const off = !q || x < 8 || y < 8 || x > s.w - 8 || y > s.h - 8 || size > s.w * 0.3
      el.style.visibility = off ? 'hidden' : 'visible'
      if (off) continue
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`
      const wide = q.name.length * 7 + 24
      const clash = taken.some(([a, b, c]) => Math.abs(b - y) < 20 && x < a + c && a < x + wide)
      el.dataset.named = clash ? '' : 'yes'
      if (!clash) taken.push([x, y, wide])
    }
  }

  // ------------------------------------------------------------------ hands
  const keep = useLatest({ at, now: all.find((x) => x.id === lens) ?? at, wander, go, leave, sights, shown, frameOf, onLeave })
  useEffect(() => {
    const c = canvas.current!,
      box = root.current!
    const s = S.current
    const fingers = new Map<number, { x: number; y: number }>()
    let moved = 0,
      lastT = 0
    const wake = () => {
      s.idle = 0
      setQuiet(false)
    }
    const stay = () => {
      if (s.next) setGoing(null)
      s.next = null
    }
    const take = () => {
      s.zoom = s.spin = s.rest = null
      stay()
      if (keep.current.wander) setWander(false)
    }
    const under = (x: number, y: number) => unproject(s.v, kOf(s.v.fov, s.w), x - s.w / 2, s.h / 2 - y)
    /** Zoom to a field of view about a point of the window. Past the ends of the range lie other pictures. */
    const zoomTo = (f: number, x: number, y: number, now = false) => {
      const r = sky.current,
        k = keep.current
      if (!r) return
      const [lo, hi] = r.range(s.v, c.width, c.height)
      const most = Math.min(hi, MAX_FOV)
      const d = under(x, y)
      const was = s.zoom?.fov ?? s.v.fov
      const open = (q: Sight) => {
        s.deaf = true
        k.go(q)
      }
      if (r.show) {
        // a smaller picture lies here: go on into it
        const q = f < was && k.now && k.sights.find((q) => picOf(q) && q.width_deg < k.now!.width_deg * 0.5 && f < k.frameOf(q).fov * 2.2 && angle(d, q.dir) < (Math.min(q.width_deg, q.height_deg) / 2) * RAD)
        if (q) return open(q)
        s.push = f > most ? s.push + Math.log(f / most) : 0
        if (s.push > 0.4 && k.now) {
          s.deaf = true
          return k.leave(k.now)
        }
      } else {
        s.push = f < lo ? s.push + Math.log(lo / f) : 0
        if (s.push > 0.25) {
          // the nearest picture to the pointer
          s.push = 0
          const q = k.sights.filter(picOf).reduce<Sight | null>((b, q) => (!b || angle(d, q.dir) < angle(d, b.dir) ? q : b), null)
          if (q && angle(d, q.dir) < s.v.fov * 0.2) return open(q)
        }
      }
      const fov = Math.min(most, Math.max(lo, f))
      if (now) {
        const at = under(x, y)
        const nv = { ...s.v, fov }
        s.v = carry(nv, unproject(nv, kOf(fov, s.w), x - s.w / 2, s.h / 2 - y), at)
      } else s.zoom = { fov, x, y }
    }
    const down = (e: PointerEvent) => {
      wake()
      take()
      moved = 0
      lastT = performance.now()
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      s.grabbed = true
      c.setPointerCapture(e.pointerId)
    }
    const move = (e: PointerEvent) => {
      wake()
      const f = fingers.get(e.pointerId)
      if (!f) return
      const others = [...fingers.entries()].filter(([id]) => id !== e.pointerId)
      if (others.length) {
        // two fingers: the sky between them stretches
        const o = others[0]![1]
        const d0 = Math.hypot(f.x - o.x, f.y - o.y),
          d1 = Math.hypot(e.clientX - o.x, e.clientY - o.y)
        const mid = under((f.x + o.x) / 2, (f.y + o.y) / 2)
        const mx = (e.clientX + o.x) / 2,
          my = (e.clientY + o.y) / 2
        s.v = carry(s.v, under(mx, my), mid)
        if (!s.deaf) zoomTo((s.v.fov * d0) / Math.max(20, d1), mx, my, true)
      } else {
        const a = under(e.clientX, e.clientY),
          b = under(f.x, f.y)
        const now = performance.now(),
          t = Math.max(8, now - lastT) / 1000
        lastT = now
        moved += Math.hypot(e.clientX - f.x, e.clientY - f.y)
        s.v = carry(s.v, a, b)
        const x = cross(a, b),
          n = Math.hypot(...x)
        s.spin = n > 1e-13 ? { k: [x[0] / n, x[1] / n, x[2] / n], w: Math.min(s.v.fov * 2, n / t) } : null
        if (s.spin && moved) s.rest = null
      }
      f.x = e.clientX
      f.y = e.clientY
    }
    const up = (e: PointerEvent) => {
      if (!fingers.delete(e.pointerId)) return
      s.grabbed = fingers.size > 0
      if (!s.grabbed) s.deaf = false
      if (performance.now() - lastT > 70 || fingers.size) s.spin = null
    }
    const wheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement).closest('.sk-strip')) return
      e.preventDefault()
      wake()
      const t = performance.now(),
        on = t - s.wheelAt < 220
      s.wheelAt = t
      if (s.deaf && (on || s.next)) return
      s.deaf = false
      s.spin = s.rest = null
      stay()
      if (keep.current.wander) setWander(false)
      const dy = Math.max(-120, Math.min(120, e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY))
      const f = (s.zoom?.fov ?? s.v.fov) * Math.exp(dy * (e.ctrlKey ? 0.012 : 0.0024))
      zoomTo(f, e.clientX, e.clientY)
    }
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.target instanceof HTMLSelectElement) return
      wake()
      const k = keep.current
      const step = (n: number) => {
        const i = k.shown.findIndex((x) => x.id === (s.next?.s?.of ?? s.next?.id ?? k.at?.id))
        // From the whole sky, right opens the first picture and left the last.
        const t = k.shown[((i < 0 && n < 0 ? k.shown.length : i) + n + k.shown.length) % k.shown.length]
        if (t) k.go(t)
      }
      if (e.key === 'Escape') {
        if (k.at) k.go(null)
        else k.onLeave()
      } else if (e.key === 'ArrowRight') step(1)
      else if (e.key === 'ArrowLeft') step(-1)
      else if (e.key === 'h') setBare((x) => !x)
      else if (e.key === 'w') setWander((x) => !x)
      else if (e.key === 'm') setMusic((x) => AFTER[x] ?? 'film')
      else if (e.key === '+' || e.key === '=' || e.key === '-') {
        s.rest = null
        stay()
        zoomTo((s.zoom?.fov ?? s.v.fov) * (e.key === '-' ? 1.5 : 1 / 1.5), s.w / 2, s.h / 2)
      } else return
      e.preventDefault()
    }
    c.addEventListener('pointerdown', down)
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
    addEventListener('pointercancel', up)
    box.addEventListener('wheel', wheel, { passive: false })
    addEventListener('keydown', key)
    return () => {
      c.removeEventListener('pointerdown', down)
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
      removeEventListener('pointercancel', up)
      box.removeEventListener('wheel', wheel)
      removeEventListener('keydown', key)
    }
  }, [keep])

  useEffect(() => {
    strip.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' })
  }, [at, going])

  const save = async () => {
    const r = sky.current,
      s = S.current
    if (!r || saving) return
    s.busy = true
    setSaving('Gathering the sharpest tiles')
    try {
      // the same height of sky, in a 16:9 frame
      const K = (kOf(s.v.fov, s.w) * s.h) / SAVE_H
      const fov = 4 * Math.atan((K * SAVE_W) / 4)
      const blob = await r.picture({ ...s.v, fov }, SAVE_W, SAVE_H, (p) => setSaving(`Gathering the sharpest tiles, ${Math.round(p * 100)}%`))
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `${at?.id ?? 'sky'}-4k.png`
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 5000)
      setSaving(null)
    } catch (e) {
      setSaving((e as Error).message)
      setTimeout(() => setSaving(null), 4000)
    } finally {
      s.busy = false
    }
  }

  const views = at ? all.filter((s) => s.id === at.id || s.of === at.id) : []
  const now = views.find((s) => s.id === lens) ?? at

  return (
    <div ref={root} className="sk" data-quiet={quiet || undefined} data-bare={bare || undefined} data-open={open || undefined} data-going={going ?? undefined}>
      <canvas ref={canvas} className="sk-canvas" role="img" aria-label={at ? `${at.name}. ${at.what}` : 'The whole sky, with the Milky Way across it'} />
      <div className="sk-shade" aria-hidden />
      <div ref={marks} className="sk-marks">
        {sights.map((s) => (
          <button key={s.id} type="button" tabIndex={-1} onClick={() => go(s)} data-seen={seen.includes(s.id) || undefined}>
            <span>{s.name}</span>
          </button>
        ))}
      </div>

      <header className="sk-top">
        <button type="button" onClick={onLeave}>
          All labs
        </button>
        <span>
          {at ? (
            <button type="button" onClick={() => go(null)}>
              Whole sky
            </button>
          ) : null}
          <button type="button" aria-pressed={wander} onClick={() => setWander((x) => !x)} title="Drift from picture to picture (W)">
            {wander ? 'Stop wandering' : 'Wander'}
          </button>
          <label title="Change the song (M)">
            <i>Music: </i>
            <select value={music} aria-label="Music" onChange={(e) => setMusic(e.target.value as Music)}>
              {Object.entries(SONGS).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <button type="button" onClick={save} disabled={!!saving}>
            {saving ?? (
              <>
                Save<i> in 4K</i>
              </>
            )}
          </button>
          <button type="button" onClick={() => setBare(true)} title="H brings everything back">
            Hide
          </button>
        </span>
      </header>
      {bare ? <button type="button" className="sk-back" onClick={() => setBare(false)} aria-label="Show the controls" /> : null}

      {music === 'song' ? (
        <iframe
          className="sk-song"
          title="Space Song by Beach House, slowed, on YouTube"
          src={`https://www.youtube-nocookie.com/embed/${SONG}?autoplay=1&loop=1&playlist=${SONG}&playsinline=1`}
          allow="autoplay; encrypted-media"
          referrerPolicy="strict-origin-when-cross-origin"
        />
      ) : null}

      <section className="sk-low">
        <div className="sk-about" key={at?.id ?? 'sky'}>
          <h1>{at?.name ?? 'The whole sky'}</h1>
          <p>{at?.what ?? 'Every point of this band is made of stars. Pick a picture, or scroll into anything that catches your eye.'}</p>
          {at?.distance_ly ? (
            <p className="sk-far">
              This light set out {count(at.distance_ly)} years ago.
              {at.across_ly ? ` The picture is ${count(at.across_ly)} light years wide.` : ''}
            </p>
          ) : null}
          {views.length > 1 ? (
            <div className="sk-lens" role="group" aria-label="Telescope">
              {views.map((s) => (
                <button key={s.id} type="button" aria-pressed={s.id === lens} onClick={() => go(s)}>
                  {s.by === 'hubble' ? 'Hubble, visible light' : 'Webb, infrared'}
                </button>
              ))}
            </div>
          ) : null}
          <small>{now ? `Image: ${now.credit}` : 'Image: ESA/Gaia/DPAC, CDS'}</small>
          {trouble ? <p role="alert">{trouble}</p> : null}
        </div>
        <nav className="sk-strip" aria-label="Pictures">
          <div className="sk-groups">
            {GROUPS.map(([id, name]) => (
              <button key={id} type="button" aria-pressed={group === id} onClick={() => setGroup(id)}>
                {name}
              </button>
            ))}
          </div>
          <div className="sk-film" ref={strip}>
            {shown.map((s) => (
              <button key={s.id} type="button" onClick={() => go(s)} onPointerEnter={() => hint(s)} aria-current={(going ?? at?.id) === s.id} aria-label={s.name} title={s.name}>
                <img src={thumb(s)} alt="" loading="lazy" referrerPolicy="no-referrer" draggable={false} />
              </button>
            ))}
          </div>
        </nav>
      </section>
    </div>
  )
}

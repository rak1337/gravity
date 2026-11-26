// Perihelion: a comet loose in a field of planets, suns, pulsars, wormholes and black holes. Their pull bends
// its path; a short burn at the right moment slings it round one and on to the next. Light lies in rings round
// the bodies and in loose streams between them, and the hottest of it rides in the black holes' discs. Near a
// hole time drags, the comet stretches toward the dark, and riding the edge just outside the horizon pays more
// the closer you dare. An arcade game with its own softened pull: none of it is a measurement.

export type Kind = 'planet' | 'star' | 'hole' | 'pulsar' | 'worm'
export type Ev = 'mote' | 'lap' | 'hot' | 'sling' | 'graze' | 'skim' | 'beam' | 'jet' | 'warp' | 'hit' | 'fall' | 'start' | 'over'

export interface Body {
  id: number
  x: number
  y: number
  r: number
  /** Strength of the pull: acceleration mu / d² far out. */
  mu: number
  kind: Kind
  /** 0 cold ink, 1 fire ink, between for the mixed worlds. */
  hue: number
  /** A ring round a planet, 0 for none. */
  ring: number
  tilt: number
  /** A hole's jets or a pulsar's beams: 0 for none. */
  beam: number
  /** How fast the beams turn (a pulsar) or nod (a hole's jets), radians a second. */
  spin: number
  /** Where a wormhole lets out, as an offset from its mouth. */
  to: [number, number] | null
}

export interface Mote {
  id: string
  x: number
  y: number
  ph: number
  /** Light caught in a hole's disc: it circles, and it is worth more. */
  orb?: { cx: number; cy: number; R: number; w: number; a0: number }
}

export interface Spark {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  max: number
  /** 0 the comet's cold ink, 1 gold light, 2 fire. */
  ink: number
  r: number
}

export interface Pop {
  x: number
  y: number
  text: string
  t: number
  gold: boolean
}

export interface Note {
  id: number
  text: string
  t: number
}

interface Cell {
  bodies: Body[]
  motes: Mote[]
}

export const CELL = 1600
const THRUST = 460
const DRAIN = 0.32
const REFILL = 0.05
const FAST = 820
const COMET = 7
/** How long the last fall past a horizon takes, in the slowed time there. */
export const FALL = 1.2
const HOME: Body = { id: 0, x: 0, y: 0, r: 74, mu: 1150 * 74 * 74, kind: 'planet', hue: 0.08, ring: 1, tilt: 0.42, beam: 0, spin: 0, to: null }
/** The edge of the dark: the horizon, and how far out a ride along it still counts, in hole radii. */
export const HORIZON = 1.08
const EDGE = 2.4
/** The few cells round home that always hold one of the rarer bodies, so a run meets them early. */
const SHOWN: [number, number][] = [
  [1, 1],
  [-2, 1],
  [1, -2],
  [-2, -2],
  [2, 0],
  [-3, 0],
  [0, 2],
  [0, -3],
]

/** A fixed hash of three integers to [0, 1). */
export const hash = (a: number, b: number, c = 0) => {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

const soft = (b: Body) => b.r * 0.55

/** The pull on a point from one body (Plummer-softened so a graze never blows up). */
function pull(b: Body, x: number, y: number, out: [number, number]) {
  const dx = b.x - x
  const dy = b.y - y
  const s = soft(b)
  const q = dx * dx + dy * dy + s * s
  const k = b.mu / (q * Math.sqrt(q))
  out[0] += dx * k
  out[1] += dy * k
}

/** How far out, in radii, a body will catch a comet that is moving near its orbital speed. */
const CATCH: Record<Kind, number> = { planet: 5, star: 4.6, hole: 7, pulsar: 16, worm: 0 }

/**
 * The body the comet is circling, if any: the strongest pull within its catch, with the comet's speed
 * across the line to it within reach of a circle. Returns the circle's speed too.
 */
function orbiting(bodies: Body[], x: number, y: number, vx: number, vy: number): { b: Body; vc: number; d: number; vt: number; vr: number } | null {
  let best: Body | null = null
  let bestA = 0
  let bestD = 0
  for (const b of bodies) {
    const d = Math.hypot(x - b.x, y - b.y)
    if (d > b.r * CATCH[b.kind]) continue
    const s = soft(b)
    const q = d * d + s * s
    const a = (b.mu * d) / (q * Math.sqrt(q))
    if (a > bestA) {
      best = b
      bestA = a
      bestD = d
    }
  }
  if (!best || bestD < 1) return null
  const ux = (x - best.x) / bestD
  const uy = (y - best.y) / bestD
  const vr = vx * ux + vy * uy
  const vt = -vx * uy + vy * ux
  const vc = Math.sqrt(bestA * bestD)
  const f = Math.abs(vt) / vc
  // too slow across to be circling, or fast enough to be passing through: leave it be
  if (f < 0.5 || f > 1.7 || Math.abs(vr) > vc * 0.9) return null
  return { b: best, vc, d: bestD, vt, vr }
}

/**
 * The orbit's helping hand: ease the comet toward a clean circle round the body it is circling, firmer the
 * closer it already is. A black hole's circles sink, so its edge is held, never given.
 */
function settle(bodies: Body[], x: number, y: number, v: [number, number], dt: number) {
  const o = orbiting(bodies, x, y, v[0], v[1])
  if (!o) return null
  const { b, vc, d, vt, vr } = o
  const ux = (x - b.x) / d
  const uy = (y - b.y) / d
  const fit = 1 - Math.min(1, Math.abs(Math.abs(vt) / vc - 1) / 0.7)
  const k = 1 - Math.exp(-dt * (0.6 + 2.2 * fit))
  const sink = b.kind === 'hole' ? -vc * 0.05 * Math.max(0, 1 - (d / b.r - 1.08) / 4) : 0
  const nr = vr + (sink - vr) * k
  const nt = vt + (Math.sign(vt) * vc - vt) * k
  v[0] = nr * ux - nt * uy
  v[1] = nr * uy + nt * ux
  return o
}

export interface Input {
  /** Burn toward dir. */
  burn: boolean
  /** Unit direction of the burn, in world axes (y up). */
  dir: [number, number]
}
export const blankInput = (): Input => ({ burn: false, dir: [1, 0] })

export class Game {
  seed: number
  demo: boolean
  time = 0
  x = 0
  y = 0
  vx = 0
  vy = 0
  fuel = 1
  lives = 3
  inv = 0
  burning = false
  alive = true
  over = false
  /** Falling into a hole: which, and for how long. */
  fall: { b: Body; t: number; x0: number; y0: number } | null = null
  score = 0
  combo = 1
  comboT = 0
  passes = 0
  /** Why the run ended. */
  why = ''
  gathered = 0
  /** The comet's recent path, oldest first, for the tail. */
  trail: { x: number; y: number }[] = []
  sparks: Spark[] = []
  pops: Pop[] = []
  notes: Note[] = []
  events: Ev[] = []
  /** Seconds since the comet last took light, for the gold flash on the head. */
  glow = 0
  hitT = 0
  /** How deep in a hole's well the comet sits, 0 clear to 1 at the horizon. Time runs slow there. */
  slow = 0
  /** The nearest hole and how hard its tide stretches the comet toward it, 0 to 1. */
  tide: { b: Body | null; k: number } = { b: null, k: 0 }
  /** A ride along a hole's edge in progress: points pile up and are banked on the way out. */
  skim: { b: Body; pts: number; t: number; k: number } | null = null
  rides = 0
  warps = 0
  private beamSide = new Map<number, number>()
  private beamCool = new Map<number, number>()
  private inJet = 0
  private warpT = 0
  private told = new Set<string>()
  private freeT = 0
  private noteId = 0
  private cells = new Map<string, Cell>()
  private taken = new Set<string>()
  private near = new Map<number, number>()
  private trailAcc = 0
  private around: Body[] = []
  private aroundKey = ''

  constructor(seed: number, demo = false) {
    this.seed = seed
    this.demo = demo
    // start on a low circular orbit round home, moving anticlockwise
    const d = HOME.r * 2.5
    this.x = 0
    this.y = -d
    const a = [0, 0] as [number, number]
    pull(HOME, this.x, this.y, a)
    const v = Math.sqrt(Math.hypot(a[0], a[1]) * d)
    this.vx = v
    this.vy = 0
    if (!demo) this.note('Gather the light. Hold to burn.')
  }

  note(text: string) {
    this.notes.push({ id: ++this.noteId, text, t: this.time })
    if (this.notes.length > 3) this.notes.shift()
  }

  speed() {
    return Math.hypot(this.vx, this.vy)
  }

  /** Where a body's beams point now: a hole's jets stand across its disc and nod; a pulsar's sweep round. */
  beamAt(b: Body) {
    return b.kind === 'hole' ? b.tilt + Math.PI / 2 + 0.38 * Math.sin(this.time * b.spin) : b.tilt + this.time * b.spin
  }

  private once(key: string, text: string) {
    if (this.told.has(key)) return
    this.told.add(key)
    this.note(text)
  }

  /** The cell at (i, j), made the first time it is asked for. */
  cell(i: number, j: number): Cell {
    const key = `${i},${j}`
    const hit = this.cells.get(key)
    if (hit) return hit
    const c: Cell = { bodies: [], motes: [] }
    const R = (k: number) => hash(i * 7 + this.seed, j * 13 - this.seed * 3, k)
    const x0 = i * CELL
    const y0 = j * CELL
    if (i === 0 && j === 0) {
      c.bodies.push(HOME)
      this.ringOf(c, HOME, 14, 2.5, key, 0)
    } else {
      const far = Math.hypot(x0 + CELL / 2, y0 + CELL / 2)
      const at = Math.floor(hash(this.seed, 5) * SHOWN.length)
      const show = (o: number) => SHOWN[(at + o) % SHOWN.length]!.join() === key
      const forced: Kind | null = show(0) || show(4) ? 'hole' : show(2) ? 'pulsar' : show(5) ? 'worm' : null
      const n = forced ? Math.max(1, R(2) < 0.55 ? 1 : 2) : R(1) < 0.18 ? 0 : R(2) < 0.55 ? 1 : 2
      for (let k = 0; k < n; k++) {
        const x = x0 + 330 + R(10 + k) * (CELL - 660)
        const y = y0 + 330 + R(20 + k) * (CELL - 660)
        if (Math.hypot(x, y) < 1500) continue
        const roll = R(30 + k)
        const odds: [Kind, number][] = [
          ['hole', Math.min(0.3, 0.08 + far / 45000)],
          ['pulsar', 0.07],
          ['worm', far > 2500 ? 0.06 : 0],
          ['star', 0.17],
        ]
        let kind: Kind = 'planet'
        let sum = 0
        for (const [kk, p] of odds) {
          sum += p
          if (roll < sum) {
            kind = kk
            break
          }
        }
        if (k === 0 && forced) kind = forced
        const u = R(40 + k)
        const r = { hole: 24 + u * 14, star: 66 + u * 46, planet: 38 + u * 70, pulsar: 13 + u * 5, worm: 42 + u * 16 }[kind]
        if (c.bodies.some(b => Math.hypot(b.x - x, b.y - y) < (b.r + r) * 3.6 + (b.kind === 'pulsar' || kind === 'pulsar' ? 260 : 0))) continue
        const mu = { hole: 7600, star: 1350, planet: 1150, pulsar: 15000, worm: 500 }[kind] * r * r
        const hue = kind === 'planet' ? (R(50 + k) < 0.62 ? R(51 + k) * 0.3 : 0.55 + R(52 + k) * 0.45) : 1
        const b: Body = { id: 1 + ((i + 4096) * 8192 + (j + 4096)) * 4 + k, x, y, r, mu, kind, hue, ring: 0, tilt: R(60 + k) * Math.PI, beam: 0, spin: 0, to: null }
        if (kind === 'planet' && R(61 + k) < 0.34) b.ring = 1
        if (kind === 'hole' && (R(62 + k) < 0.5 || forced === 'hole')) {
          b.beam = 1
          b.spin = 0.3 + R(63 + k) * 0.35
        }
        if (kind === 'pulsar') {
          b.beam = 1
          b.spin = (R(63 + k) < 0.5 ? -1 : 1) * (0.9 + R(64 + k) * 0.8)
        }
        if (kind === 'worm') {
          const a = R(65 + k) * Math.PI * 2
          const l = 4200 + R(66 + k) * 3200
          b.to = [Math.cos(a) * l, Math.sin(a) * l]
        }
        c.bodies.push(b)
        // light on the orbits: round most planets, closer in round the holes, and hottest of all in their discs
        if (kind === 'hole') {
          this.ringOf(c, b, 12, 4.2, key, k)
          this.hotOf(c, b, key, k)
        } else if (kind === 'pulsar') this.ringOf(c, b, 8, 5.5, key, k)
        else if (kind === 'worm') this.ringOf(c, b, 8, 2.2, key, k)
        else if (R(70 + k) < 0.7) this.ringOf(c, b, 10 + Math.floor(R(71 + k) * 6), 2.1 + R(72 + k) * 0.7, key, k)
      }
      // a loose stream of light across the cell
      if (R(80) < 0.65) {
        const a = R(81) * Math.PI * 2
        const cx = x0 + CELL * (0.25 + R(82) * 0.5)
        const cy = y0 + CELL * (0.25 + R(83) * 0.5)
        const bend = (R(84) - 0.5) * 0.004
        for (let m = 0; m < 9; m++) {
          const s = (m - 4) * 70
          const x = cx + Math.cos(a) * s - Math.sin(a) * s * s * bend
          const y = cy + Math.sin(a) * s + Math.cos(a) * s * s * bend
          if (c.bodies.some(b => Math.hypot(b.x - x, b.y - y) < b.r * 1.6)) continue
          c.motes.push({ id: `${key}:s${m}`, x, y, ph: R(90 + m) * 6.28 })
        }
      }
    }
    this.cells.set(key, c)
    return c
  }

  private ringOf(c: Cell, b: Body, n: number, k: number, key: string, tag: number) {
    const a0 = hash(b.id, n, tag) * Math.PI * 2
    for (let m = 0; m < n; m++) {
      const a = a0 + (m / n) * Math.PI * 2
      c.motes.push({ id: `${key}:r${tag}:${m}`, x: b.x + Math.cos(a) * b.r * k, y: b.y + Math.sin(a) * b.r * k, ph: a })
    }
  }

  /** Light caught in a hole's disc, circling just outside the edge of the dark. */
  private hotOf(c: Cell, b: Body, key: string, tag: number) {
    const n = 5
    const R = b.r * (1.65 + hash(b.id, 7) * 0.3)
    const w = (hash(b.id, 8) < 0.5 ? -1 : 1) * (1.5 + hash(b.id, 9) * 0.8)
    for (let m = 0; m < n; m++) {
      const a0 = (m / n) * Math.PI * 2
      c.motes.push({ id: `${key}:h${tag}:${m}`, x: b.x + Math.cos(a0) * R, y: b.y + Math.sin(a0) * R, ph: a0, orb: { cx: b.x, cy: b.y, R, w, a0 } })
    }
  }

  /** Bodies and light within `reach` cells of a point. */
  gather(x: number, y: number, reach: number, out: { bodies: Body[]; motes: Mote[] }) {
    const ci = Math.floor(x / CELL)
    const cj = Math.floor(y / CELL)
    out.bodies.length = 0
    out.motes.length = 0
    for (let i = ci - reach; i <= ci + reach; i++)
      for (let j = cj - reach; j <= cj + reach; j++) {
        const c = this.cell(i, j)
        for (const b of c.bodies) out.bodies.push(b)
        for (const m of c.motes) {
          if (this.taken.has(m.id)) continue
          const o = m.orb
          if (o) {
            const a = o.a0 + o.w * this.time
            m.x = o.cx + Math.cos(a) * o.R
            m.y = o.cy + Math.sin(a) * o.R
          }
          out.motes.push(m)
        }
      }
    return out
  }

  /** The body being circled and how far round it the comet has gone, for the lap count. */
  orbit: { b: Body; sweep: number; ang: number; laps: number } | null = null

  private hold(bodies: Body[], dt: number) {
    const v: [number, number] = [this.vx, this.vy]
    const o = settle(bodies, this.x, this.y, v, dt)
    this.vx = v[0]
    this.vy = v[1]
    return o?.b ?? null
  }

  /** Each whole turn round a body pays, less each time round the same one, so moving on pays best. */
  private laps(b: Body | null) {
    if (!b) {
      this.orbit = null
      return
    }
    const ang = Math.atan2(this.y - b.y, this.x - b.x)
    if (!this.orbit || this.orbit.b.id !== b.id) {
      this.orbit = { b, sweep: 0, ang, laps: 0 }
      this.once('orbit', 'Caught in orbit. Burn to break away.')
      return
    }
    let da = ang - this.orbit.ang
    if (da > Math.PI) da -= Math.PI * 2
    if (da < -Math.PI) da += Math.PI * 2
    this.orbit.ang = ang
    this.orbit.sweep += da
    if (Math.abs(this.orbit.sweep) < Math.PI * 2) return
    this.orbit.sweep = 0
    this.orbit.laps++
    const base = { hole: 260, pulsar: 220, star: 120, planet: 80, worm: 0 }[b.kind]
    const pts = Math.round((base * this.combo) / 2 ** (this.orbit.laps - 1))
    if (pts < 5) return
    this.score += pts
    this.comboT = Math.max(this.comboT, 4)
    this.fuel = Math.min(1, this.fuel + 0.1)
    this.pops.push({ x: this.x, y: this.y, text: `+${pts}`, t: 0, gold: true })
    if (this.orbit.laps === 1) this.note(b.kind === 'hole' ? 'Once round the dark.' : b.kind === 'pulsar' ? 'Once round the pulsar.' : 'Once round.')
    this.events.push('lap')
  }

  /** The bodies whose pull counts, refreshed when the comet changes cell. */
  bodies(): Body[] {
    if (this.demo) return [HOME]
    const key = `${Math.floor(this.x / CELL)},${Math.floor(this.y / CELL)}`
    if (key !== this.aroundKey) {
      this.aroundKey = key
      this.around = this.gather(this.x, this.y, 2, { bodies: [], motes: [] }).bodies
    }
    return this.around
  }

  accel(x: number, y: number, bodies: Body[], out: [number, number]) {
    out[0] = 0
    out[1] = 0
    for (const b of bodies) pull(b, x, y, out)
    return out
  }

  /**
   * Where the comet will coast with no burn, as x, y pairs every `dt` seconds. Stops at a body;
   * `end` says which kind stopped it.
   */
  predict(steps: number, dt: number, out: Float32Array): { n: number; end: Kind | null } {
    const bodies = this.bodies()
    let x = this.x
    let y = this.y
    let vx = this.vx
    let vy = this.vy
    const a: [number, number] = [0, 0]
    const sv: [number, number] = [0, 0]
    const sub = 3
    const h = dt / sub
    for (let s = 0; s < steps; s++) {
      for (let k = 0; k < sub; k++) {
        this.accel(x, y, bodies, a)
        vx += a[0] * h
        vy += a[1] * h
        if (!this.demo) {
          sv[0] = vx
          sv[1] = vy
          settle(bodies, x, y, sv, h)
          vx = sv[0]
          vy = sv[1]
        }
        x += vx * h
        y += vy * h
      }
      out[s * 2] = x
      out[s * 2 + 1] = y
      for (const b of bodies) {
        const d = Math.hypot(b.x - x, b.y - y)
        const lim = b.kind === 'hole' ? b.r * HORIZON : b.kind === 'worm' ? b.r * 0.7 : b.r + COMET
        if (d < lim) return { n: s + 1, end: b.kind }
      }
    }
    return { n: steps, end: null }
  }

  step(dt0: number, inp: Input) {
    // deep in a hole's well time drags, and the whole world with it, so the edge stays in hand
    const dt = dt0 * (1 - 0.55 * this.slow)
    this.time += dt
    this.warpT = Math.max(0, this.warpT - dt)
    this.glow += dt
    this.hitT = Math.max(0, this.hitT - dt)
    this.inv = Math.max(0, this.inv - dt)
    this.sparkStep(dt)
    for (const p of this.pops) p.t += dt
    this.pops = this.pops.filter(p => p.t < 1.2)
    if (this.over) {
      this.slow = Math.max(0, this.slow - dt0 * 1.5)
      return
    }
    if (this.fall) {
      this.slow += (1 - this.slow) * Math.min(1, dt0 * 4)
      return this.falling(dt)
    }

    const bodies = this.bodies()
    const a = this.accel(this.x, this.y, bodies, [0, 0])
    if (!this.demo) this.jets(bodies, a)
    this.burning = inp.burn && this.fuel > 0.005 && !this.demo
    if (this.burning) {
      a[0] += inp.dir[0] * THRUST
      a[1] += inp.dir[1] * THRUST
      this.fuel = Math.max(0, this.fuel - DRAIN * dt)
      // the burn throws cold sparks back the other way
      if (Math.random() < dt * 70) {
        const j = (Math.random() - 0.5) * 0.7
        const c = Math.cos(j)
        const s = Math.sin(j)
        const bx = -(inp.dir[0] * c - inp.dir[1] * s)
        const by = -(inp.dir[0] * s + inp.dir[1] * c)
        const v = 120 + Math.random() * 160
        this.spark(this.x + bx * 6, this.y + by * 6, this.vx * 0.5 + bx * v, this.vy * 0.5 + by * v, 0.35 + Math.random() * 0.3, 0, 1.6)
      }
    } else this.fuel = Math.min(1, this.fuel + REFILL * dt)

    this.vx += a[0] * dt
    this.vy += a[1] * dt
    // a moment after a burn the hand lets go, so a push can always break an orbit
    this.freeT = this.burning ? 0.45 : Math.max(0, this.freeT - dt)
    this.laps(this.demo || this.freeT > 0 ? null : this.hold(bodies, dt))
    // past a brisk pace, space grows thick so the comet stays in hand
    const v = this.speed()
    if (v > FAST) {
      const k = Math.exp(-((v - FAST) / FAST) * dt * 3)
      this.vx *= k
      this.vy *= k
    }
    this.x += this.vx * dt
    this.y += this.vy * dt

    this.trailAcc += dt
    if (this.trailAcc >= 1 / 60) {
      this.trailAcc = 0
      this.trail.push({ x: this.x, y: this.y })
      if (this.trail.length > 110) this.trail.shift()
    }

    this.edge(bodies, dt, dt0)
    if (!this.demo) {
      this.touch(bodies)
      if (this.fall || this.over) return
      this.passes2(bodies)
      this.beams(bodies)
      this.take()
      if (this.comboT > 0) {
        this.comboT -= dt
        if (this.comboT <= 0 && this.combo > 1) this.combo = 1
      }
    }
  }

  private touch(bodies: Body[]) {
    for (const b of bodies) {
      const dx = this.x - b.x
      const dy = this.y - b.y
      const d = Math.hypot(dx, dy)
      if (b.kind === 'hole') {
        if (d < b.r * HORIZON) {
          const lost = this.skim && this.skim.pts > 200
          this.skim = null
          this.fall = { b, t: 0, x0: this.x, y0: this.y }
          this.events.push('fall')
          this.note(lost ? 'Lost past the horizon, and the ride with it.' : 'Lost past the horizon.')
          this.combo = 1
          return
        }
        continue
      }
      if (b.kind === 'worm') {
        if (d < b.r * 0.7 && this.warpT <= 0) return this.warp(b)
        continue
      }
      if (d > b.r + COMET || this.inv > 0) continue
      const nx = dx / d
      const ny = dy / d
      const vn = this.vx * nx + this.vy * ny
      if (vn < 0) {
        this.vx -= 1.7 * vn * nx
        this.vy -= 1.7 * vn * ny
      }
      this.vx *= 0.62
      this.vy *= 0.62
      this.x = b.x + nx * (b.r + COMET + 2)
      this.y = b.y + ny * (b.r + COMET + 2)
      this.lives--
      this.inv = 1.4
      this.hitT = 0.5
      this.combo = 1
      this.comboT = 0
      this.events.push('hit')
      for (let i = 0; i < 26; i++) {
        const t = Math.random() * Math.PI * 2
        const v = 60 + Math.random() * 200
        this.spark(this.x, this.y, nx * 80 + Math.cos(t) * v, ny * 80 + Math.sin(t) * v, 0.5 + Math.random() * 0.6, b.kind === 'star' ? 2 : 0, 2)
      }
      if (this.lives <= 0) this.end(b.kind === 'star' ? 'Burned up in a sun.' : b.kind === 'pulsar' ? 'Shattered on a pulsar.' : 'The comet broke apart.')
      else this.note(b.kind === 'star' ? 'Scorched. Keep clear of the suns.' : b.kind === 'pulsar' ? 'Struck the pulsar. It is small, and very hard.' : 'A glancing blow.')
    }
  }

  /** A close pass round a body, judged as the comet climbs back out. */
  private passes2(bodies: Body[]) {
    for (const b of bodies) {
      if (b.kind === 'worm') continue
      const d = Math.hypot(this.x - b.x, this.y - b.y)
      const inner = b.kind === 'hole' ? b.r * 5 : b.kind === 'pulsar' ? b.r * 7 : b.r * 2.6
      const min = this.near.get(b.id)
      if (d < inner) {
        this.near.set(b.id, min === undefined ? d : Math.min(min, d))
      } else if (min !== undefined && d > inner * 1.15) {
        this.near.delete(b.id)
        const floor = b.kind === 'hole' ? b.r * HORIZON : b.r + COMET
        const close = Math.max(0, Math.min(1, 1 - (min - floor) / (inner - floor)))
        if (close < 0.08) continue
        const base = { hole: 160, pulsar: 130, star: 90, planet: 60, worm: 0 }[b.kind]
        const pts = Math.round(base * (1 + close * 3)) * this.combo
        this.score += pts
        this.passes++
        const graze = close > 0.72
        this.pops.push({ x: this.x, y: this.y, text: `+${pts}`, t: 0, gold: true })
        this.note(
          b.kind === 'hole'
            ? graze
              ? 'A hair from the dark.'
              : 'Round the black hole.'
            : b.kind === 'pulsar'
              ? graze
                ? 'Close enough to hear it tick.'
                : 'Round the pulsar.'
              : graze
                ? 'A grazing slingshot.'
                : b.kind === 'star'
                  ? 'Round the sun.'
                  : 'Slingshot.',
        )
        this.combo = Math.min(8, this.combo + 1)
        this.comboT = 8
        this.fuel = Math.min(1, this.fuel + 0.12 + close * 0.18)
        this.events.push(graze ? 'graze' : 'sling')
      }
    }
  }

  private take() {
    const out = this.gather(this.x, this.y, 1, { bodies: [], motes: [] })
    for (const m of out.motes) {
      if (Math.hypot(m.x - this.x, m.y - this.y) > (m.orb ? 30 : 26)) continue
      this.taken.add(m.id)
      const pts = (m.orb ? 60 : 10) * this.combo
      this.score += pts
      this.gathered++
      this.glow = 0
      this.fuel = Math.min(1, this.fuel + (m.orb ? 0.12 : 0.06))
      this.comboT = Math.max(this.comboT, 5)
      this.pops.push({ x: m.x, y: m.y, text: `+${pts}`, t: 0, gold: !!m.orb })
      this.events.push(m.orb ? 'hot' : 'mote')
      if (m.orb) this.once('hot', 'Light from the disc. It burns brighter this close.')
      for (let i = 0; i < 10; i++) {
        const t = Math.random() * Math.PI * 2
        const v = 40 + Math.random() * 90
        this.spark(m.x, m.y, this.vx * 0.3 + Math.cos(t) * v, this.vy * 0.3 + Math.sin(t) * v, 0.4 + Math.random() * 0.4, 1, 1.4)
      }
    }
  }

  private falling(dt: number) {
    const f = this.fall!
    f.t += dt
    this.tide.b = f.b
    this.tide.k = 1
    // drawn in on a tightening spiral, stretched thin along the way
    const k = Math.min(1, f.t / FALL)
    const a0 = Math.atan2(f.y0 - f.b.y, f.x0 - f.b.x)
    const r0 = Math.hypot(f.x0 - f.b.x, f.y0 - f.b.y)
    const a = a0 + k * k * 5
    const r = r0 * (1 - k) ** 1.6
    this.x = f.b.x + Math.cos(a) * r
    this.y = f.b.y + Math.sin(a) * r
    this.trail.push({ x: this.x, y: this.y })
    if (this.trail.length > 110) this.trail.shift()
    if (Math.random() < dt * 40) this.spark(this.x, this.y, -Math.sin(a) * 200, Math.cos(a) * 200, 0.4, 2, 1.4)
    if (k >= 1) this.end('Lost past the horizon.', false)
  }

  /**
   * The edge of the dark. Near a hole time slows and the tide stretches the comet; between the horizon and a
   * little over twice the hole's size, a ride piles up points, faster the closer it runs, banked on the way out.
   */
  private edge(bodies: Body[], dt: number, dt0: number) {
    let best: Body | null = null
    let bd = Infinity
    for (const b of bodies) {
      if (b.kind !== 'hole') continue
      const d = Math.hypot(this.x - b.x, this.y - b.y) / b.r
      if (d < bd) {
        bd = d
        best = b
      }
    }
    const deep = best ? Math.max(0, Math.min(1, 1 - (bd - HORIZON) / (4 - HORIZON))) ** 1.4 : 0
    this.slow += (deep - this.slow) * Math.min(1, dt0 * 5)
    this.tide.b = best && bd < 6 ? best : null
    this.tide.k = best ? Math.max(0, Math.min(1, 1 - (bd - 1) / 3)) ** 2 : 0
    if (this.demo) return
    if (this.slow > 0.35) this.once('slow', 'Time runs slow this close to the dark.')
    if (best && bd < EDGE) {
      const close = 1 - (bd - HORIZON) / (EDGE - HORIZON)
      if (this.skim && this.skim.b !== best) this.bank()
      if (!this.skim) {
        this.skim = { b: best, pts: 0, t: 0, k: 0 }
        this.once('edge', 'Ride the edge. Do not touch it.')
      }
      this.skim.t += dt
      this.skim.k = close
      this.skim.pts += dt * 540 * close * close * this.combo
      this.comboT = Math.max(this.comboT, 3)
      // the comet sheds itself into the disc as it goes
      if (Math.random() < dt * 60 * close) {
        const dx = best.x - this.x
        const dy = best.y - this.y
        const l = Math.hypot(dx, dy)
        const v = 90 + Math.random() * 120
        this.spark(this.x, this.y, this.vx * 0.6 + (dx / l) * v, this.vy * 0.6 + (dy / l) * v, 0.5 + Math.random() * 0.4, 2, 1.3)
      }
    } else if (this.skim && bd > EDGE + 0.2) this.bank()
  }

  private bank() {
    const s = this.skim
    if (!s) return
    this.skim = null
    const pts = Math.round(s.pts)
    if (pts < 15) return
    this.score += pts
    this.rides++
    this.combo = Math.min(8, this.combo + 1)
    this.comboT = 8
    this.fuel = Math.min(1, this.fuel + 0.22)
    this.pops.push({ x: this.x, y: this.y, text: `+${pts}`, t: 0, gold: true })
    this.note(s.t > 2.2 ? 'A long ride on the edge of the dark.' : pts > 400 ? 'Rode the edge.' : 'Along the edge.')
    this.events.push('skim')
  }

  /** A hole's jets throw anything caught in them out along the beam. */
  private jets(bodies: Body[], a: [number, number]) {
    let inside = 0
    for (const b of bodies) {
      if (b.kind !== 'hole' || !b.beam) continue
      const A = this.beamAt(b)
      const ux = Math.cos(A)
      const uy = Math.sin(A)
      const px = this.x - b.x
      const py = this.y - b.y
      const along = px * ux + py * uy
      const L = Math.abs(along)
      const perp = Math.abs(px * uy - py * ux)
      if (L < b.r * 1.6 || L > b.r * 12 || perp > b.r * 0.4 + L * 0.09) continue
      const s = Math.sign(along)
      const k = 0.35 + 0.65 * (1 - L / (b.r * 12))
      a[0] += ux * s * 3000 * k
      a[1] += uy * s * 3000 * k
      inside = b.id
      if (this.inJet !== b.id) {
        const pts = 220 * this.combo
        this.score += pts
        this.combo = Math.min(8, this.combo + 1)
        this.comboT = 8
        this.pops.push({ x: this.x, y: this.y, text: `+${pts}`, t: 0, gold: true })
        this.note('Flung down the jet.')
        this.events.push('jet')
      }
      if (Math.random() < 0.5) this.spark(this.x, this.y, ux * s * 500, uy * s * 500, 0.4, 0, 1.5)
    }
    this.inJet = inside
  }

  /** A pulsar's two beams sweep round; each time one crosses the comet it leaves light and fuel behind. */
  private beams(bodies: Body[]) {
    for (const b of bodies) {
      if (b.kind !== 'pulsar') continue
      const px = this.x - b.x
      const py = this.y - b.y
      const d = Math.hypot(px, py)
      const reach = b.r * 70
      if (d > reach || d < b.r * 2) {
        this.beamSide.delete(b.id)
        continue
      }
      // which side of the beam's line the comet sits; it flips each time either beam goes by
      const side = Math.sin(Math.atan2(py, px) - this.beamAt(b))
      const prev = this.beamSide.get(b.id)
      this.beamSide.set(b.id, side)
      if (prev === undefined || Math.sign(prev) === Math.sign(side) || Math.abs(side - prev) > 1) continue
      if ((this.beamCool.get(b.id) ?? -9) > this.time - 0.4) continue
      this.beamCool.set(b.id, this.time)
      const pts = Math.round(30 + 170 * (1 - d / reach)) * this.combo
      this.score += pts
      this.fuel = Math.min(1, this.fuel + 0.16)
      this.comboT = Math.max(this.comboT, 5)
      this.glow = 0
      this.pops.push({ x: this.x, y: this.y, text: `+${pts}`, t: 0, gold: false })
      this.events.push('beam')
      this.once(`beam`, 'Caught in the pulsar\'s beam.')
      for (let i = 0; i < 8; i++) {
        const t = Math.random() * Math.PI * 2
        const v = 60 + Math.random() * 120
        this.spark(this.x, this.y, Math.cos(t) * v, Math.sin(t) * v, 0.35 + Math.random() * 0.3, 0, 1.3)
      }
    }
  }

  /** Into one mouth of a wormhole and out of the other, far off, going just as fast. */
  private warp(b: Body) {
    const burst = (x: number, y: number) => {
      for (let i = 0; i < 30; i++) {
        const t = Math.random() * Math.PI * 2
        const v = 80 + Math.random() * 260
        this.spark(x, y, Math.cos(t) * v, Math.sin(t) * v, 0.5 + Math.random() * 0.6, 0, 1.8)
      }
    }
    burst(this.x, this.y)
    let tx = b.x + b.to![0]
    let ty = b.y + b.to![1]
    // come out clear of anything waiting there
    const out = { bodies: [] as Body[], motes: [] as Mote[] }
    for (let t = 0; t < 12; t++) {
      this.gather(tx, ty, 1, out)
      if (!out.bodies.some(o => Math.hypot(o.x - tx, o.y - ty) < o.r * 5 + 160)) break
      tx += 430
      ty += 270
    }
    this.x = tx
    this.y = ty
    this.trail = []
    this.warps++
    this.warpT = 1.2
    this.inv = Math.max(this.inv, 0.8)
    this.aroundKey = ''
    this.near.clear()
    this.beamSide.clear()
    this.skim = null
    this.orbit = null
    const pts = 300 * this.combo
    this.score += pts
    this.combo = Math.min(8, this.combo + 1)
    this.comboT = 8
    this.fuel = Math.min(1, this.fuel + 0.3)
    this.pops.push({ x: tx, y: ty, text: `+${pts}`, t: 0, gold: true })
    this.note(this.warps === 1 ? 'Through the wormhole, and out somewhere else.' : 'Through the wormhole.')
    this.events.push('warp')
    burst(tx, ty)
  }

  private end(why: string, say = true) {
    this.alive = false
    this.over = true
    this.burning = false
    if (say) this.note(why)
    this.why = why
    this.events.push('over')
  }

  private spark(x: number, y: number, vx: number, vy: number, life: number, ink: number, r: number) {
    if (this.sparks.length > 400) return
    this.sparks.push({ x, y, vx, vy, life, max: life, ink, r })
  }

  private sparkStep(dt: number) {
    for (const s of this.sparks) {
      s.life -= dt
      s.x += s.vx * dt
      s.y += s.vy * dt
      s.vx *= 1 - dt * 1.6
      s.vy *= 1 - dt * 1.6
    }
    this.sparks = this.sparks.filter(s => s.life > 0)
  }
}

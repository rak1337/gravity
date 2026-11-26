// Perihelion: a comet loose in a field of planets, suns and black holes. Their pull bends its path; a short
// burn at the right moment slings it round one and on to the next. Light lies in rings round the bodies and
// in loose streams between them. An arcade game with its own softened pull: none of it is a measurement.

export type Kind = 'planet' | 'star' | 'hole'
export type Ev = 'mote' | 'sling' | 'graze' | 'hit' | 'fall' | 'start' | 'over'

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
}

export interface Mote {
  id: string
  x: number
  y: number
  ph: number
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
const HOME: Body = { id: 0, x: 0, y: 0, r: 74, mu: 1150 * 74 * 74, kind: 'planet', hue: 0.08, ring: 1, tilt: 0.42 }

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
      const n = R(1) < 0.18 ? 0 : R(2) < 0.55 ? 1 : 2
      for (let k = 0; k < n; k++) {
        const x = x0 + 330 + R(10 + k) * (CELL - 660)
        const y = y0 + 330 + R(20 + k) * (CELL - 660)
        if (Math.hypot(x, y) < 1500) continue
        const roll = R(30 + k)
        const holeOdds = Math.min(0.26, 0.05 + far / 60000)
        const kind: Kind = roll < holeOdds ? 'hole' : roll < holeOdds + 0.17 ? 'star' : 'planet'
        const r = kind === 'hole' ? 24 + R(40 + k) * 14 : kind === 'star' ? 66 + R(40 + k) * 46 : 38 + R(40 + k) * 70
        if (c.bodies.some(b => Math.hypot(b.x - x, b.y - y) < (b.r + r) * 3.6)) continue
        const mu = kind === 'hole' ? 7600 * r * r : kind === 'star' ? 1350 * r * r : 1150 * r * r
        const hue = kind === 'planet' ? (R(50 + k) < 0.62 ? R(51 + k) * 0.3 : 0.55 + R(52 + k) * 0.45) : 1
        const b: Body = { id: 1 + Math.floor(hash(i, j, k + 99) * 2 ** 31), x, y, r, mu, kind, hue, ring: 0, tilt: R(60 + k) * Math.PI }
        if (kind === 'planet' && R(61 + k) < 0.34) b.ring = 1
        c.bodies.push(b)
        // light on the orbits: round most planets, and closer in round the holes, where it is worth the risk
        if (kind === 'hole') this.ringOf(c, b, 12, 4.2, key, k)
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
        for (const m of c.motes) if (!this.taken.has(m.id)) out.motes.push(m)
      }
    return out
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
    const sub = 3
    const h = dt / sub
    for (let s = 0; s < steps; s++) {
      for (let k = 0; k < sub; k++) {
        this.accel(x, y, bodies, a)
        vx += a[0] * h
        vy += a[1] * h
        x += vx * h
        y += vy * h
      }
      out[s * 2] = x
      out[s * 2 + 1] = y
      for (const b of bodies) {
        const d = Math.hypot(b.x - x, b.y - y)
        if (d < b.r + COMET) return { n: s + 1, end: b.kind }
      }
    }
    return { n: steps, end: null }
  }

  step(dt: number, inp: Input) {
    this.time += dt
    this.glow += dt
    this.hitT = Math.max(0, this.hitT - dt)
    this.inv = Math.max(0, this.inv - dt)
    this.sparkStep(dt)
    for (const p of this.pops) p.t += dt
    this.pops = this.pops.filter(p => p.t < 1.2)
    if (this.over) return
    if (this.fall) return this.falling(dt)

    const bodies = this.bodies()
    const a = this.accel(this.x, this.y, bodies, [0, 0])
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

    if (!this.demo) {
      this.touch(bodies)
      this.passes2(bodies)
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
        if (d < b.r * 1.08) {
          this.fall = { b, t: 0, x0: this.x, y0: this.y }
          this.events.push('fall')
          this.note('Lost past the horizon.')
          this.combo = 1
        }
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
      if (this.lives <= 0) this.end(b.kind === 'star' ? 'Burned up in a sun.' : 'The comet broke apart.')
      else this.note(b.kind === 'star' ? 'Scorched. Keep clear of the suns.' : 'A glancing blow.')
    }
  }

  /** A close pass round a body, judged as the comet climbs back out. */
  private passes2(bodies: Body[]) {
    for (const b of bodies) {
      const d = Math.hypot(this.x - b.x, this.y - b.y)
      const inner = b.kind === 'hole' ? b.r * 5 : b.r * 2.6
      const min = this.near.get(b.id)
      if (d < inner) {
        this.near.set(b.id, min === undefined ? d : Math.min(min, d))
      } else if (min !== undefined && d > inner * 1.15) {
        this.near.delete(b.id)
        const floor = b.kind === 'hole' ? b.r * 1.1 : b.r + COMET
        const close = Math.max(0, Math.min(1, 1 - (min - floor) / (inner - floor)))
        if (close < 0.08) continue
        const base = b.kind === 'hole' ? 160 : b.kind === 'star' ? 90 : 60
        const pts = Math.round(base * (1 + close * 3)) * this.combo
        this.score += pts
        this.passes++
        const graze = close > 0.72
        this.pops.push({ x: this.x, y: this.y, text: `+${pts}`, t: 0, gold: true })
        this.note(
          b.kind === 'hole' ? (graze ? 'A hair from the dark.' : 'Round the black hole.') : graze ? 'A grazing slingshot.' : b.kind === 'star' ? 'Round the sun.' : 'Slingshot.',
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
      if (Math.hypot(m.x - this.x, m.y - this.y) > 26) continue
      this.taken.add(m.id)
      const pts = 10 * this.combo
      this.score += pts
      this.gathered++
      this.glow = 0
      this.fuel = Math.min(1, this.fuel + 0.06)
      this.comboT = Math.max(this.comboT, 5)
      this.pops.push({ x: m.x, y: m.y, text: `+${pts}`, t: 0, gold: false })
      this.events.push('mote')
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
    // drawn in on a tightening spiral, stretched thin along the way
    const k = Math.min(1, f.t / 1.4)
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

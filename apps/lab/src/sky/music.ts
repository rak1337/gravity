// Music for looking at the sky: slow strings, a soft piano and a great deal of room. It is written as
// it plays, so it never loops. Every chord belongs to D major, so a new picture can change the
// harmony at any moment without a wrong note.
import { hall } from '../film/score.ts'

/** Each kind of picture has its own four chords: a bass note, then the strings (MIDI). */
const CHORDS: Record<string, number[][]> = {
  sky: [
    [38, 57, 62, 64, 69],
    [31, 57, 59, 62, 69],
    [35, 57, 61, 64, 66],
    [33, 57, 59, 64, 69],
  ],
  nebula: [
    [38, 57, 61, 64, 66],
    [35, 57, 61, 62, 66],
    [31, 57, 59, 62, 66],
    [33, 57, 59, 62, 64],
  ],
  remnant: [
    [35, 57, 61, 62, 66],
    [40, 55, 59, 62, 66],
    [31, 54, 59, 62, 69],
    [42, 57, 61, 64, 69],
  ],
  galaxy: [
    [38, 57, 61, 66, 69],
    [38, 55, 59, 62, 66],
    [38, 55, 59, 64, 67],
    [38, 57, 61, 64, 69],
  ],
}
const KIN: Record<string, string> = { cluster: 'galaxy', collision: 'remnant', lens: 'sky', deep: 'sky' }

/** The piano keeps to five notes of the key: D E F♯ A B. */
const FIVE = [2, 4, 6, 9, 11]
const KEYS = Array.from({ length: 48 }, (_, i) => i + 48).filter((m) => FIVE.includes(m % 12))
/** Little tunes, as steps along those keys with lengths in beats. One is kept for a while and varied. */
const TUNES: [number, number][][] = [
  [[0, 2], [2, 1], [1, 3], [-1, 4]],
  [[0, 1], [1, 1], [3, 3], [2, 4]],
  [[2, 3], [1, 1], [0, 4]],
  [[0, 1.5], [2, 0.5], [4, 2], [3, 1], [1, 4]],
  [[3, 2], [2, 2], [0, 1], [1, 4]],
]
const BEAT = 1.05
const BARS = 16
const hz = (m: number) => 440 * 2 ** ((m - 69) / 12)
const any = <T>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)]!

export class SkyMusic {
  private out: GainNode
  private room: GainNode
  private dry: GainNode
  private felt: PeriodicWave
  private bed: GainNode | null = null
  private kind = 'sky'
  private turn = 0
  private tune = TUNES[0]!
  private kept = 0
  private next: number
  private timer = 0

  constructor(readonly ctx: BaseAudioContext) {
    this.next = ctx.currentTime + 0.1
    this.out = ctx.createGain()
    this.out.gain.value = 0
    const soft = ctx.createDynamicsCompressor()
    soft.threshold.value = -18
    soft.ratio.value = 2
    soft.attack.value = 0.05
    soft.release.value = 0.6
    soft.connect(this.out).connect(ctx.destination)
    this.dry = ctx.createGain()
    this.dry.gain.value = 0.6
    this.dry.connect(soft)
    this.room = ctx.createGain()
    const low = ctx.createBiquadFilter()
    low.type = 'highpass'
    low.frequency.value = 160
    const verb = ctx.createConvolver()
    verb.buffer = hall(ctx, 9)
    this.room.connect(low).connect(verb).connect(soft)
    this.felt = ctx.createPeriodicWave(new Float32Array(8), new Float32Array([0, 1, 0.42, 0.2, 0.09, 0.05, 0.02, 0.01]))
  }

  start() {
    this.out.gain.setTargetAtTime(0.8, this.ctx.currentTime, 1.5)
    this.write()
    this.timer = window.setInterval(() => this.write(), 700)
  }

  /** A new picture: let the strings go and bring in its own harmony. */
  arrive(kind: string) {
    this.kind = KIN[kind] ?? kind
    this.turn = 0
    const now = this.ctx.currentTime
    this.bed?.gain.setTargetAtTime(0, now + 0.4, 1.8)
    this.next = now + 0.5
    this.write()
  }

  close() {
    clearInterval(this.timer)
    this.out.gain.cancelScheduledValues(this.ctx.currentTime)
    this.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.35)
    setTimeout(() => void (this.ctx as AudioContext).close().catch(() => {}), 1800)
  }

  /** Write whatever starts in the next few seconds. */
  write(until = this.ctx.currentTime + 3) {
    while (this.next < until) {
      const at = Math.max(this.next, this.ctx.currentTime + 0.02)
      const set = CHORDS[this.kind] ?? CHORDS.sky!
      this.chord(at, set[this.turn++ % set.length]!)
      this.next = at + BARS * BEAT
    }
  }

  private chord(at: number, [bass, ...notes]: number[]) {
    const len = BARS * BEAT
    this.bed = this.ctx.createGain()
    this.bed.connect(this.dry)
    this.bed.connect(this.room)
    notes.forEach((m, i) => this.string(at + i * 0.35, m, len, (i / 3) * 1.2 - 0.6))
    this.deep(at, bass!, len)
    // the left hand opens the chord, then a tune or two, with silence left between them
    for (const [i, m] of [bass! + 12, notes[0]!, notes[2]!].entries()) this.key(at + 0.3 + i * BEAT, m, 0.32 - i * 0.04, -0.25)
    if (Math.random() < 0.85) this.phrase(at + 4 * BEAT, notes[3]!)
    if (Math.random() < 0.45) this.phrase(at + 11 * BEAT, notes[2]! + 12)
  }

  private phrase(at: number, near: number) {
    if (--this.kept < 0) {
      this.tune = any(TUNES)
      this.kept = 4
    }
    const home = KEYS.reduce((b, m, i) => (Math.abs(m - near) < Math.abs(KEYS[b]! - near) ? i : b), 0)
    const up = Math.random() < 0.3 ? 5 : 0
    let t = at
    this.tune.forEach(([step, beats], i) => {
      const m = KEYS[Math.min(KEYS.length - 1, home + step + up)]!
      const last = i === this.tune.length - 1
      this.key(t + (Math.random() - 0.5) * 0.05, m, 0.5 + Math.random() * 0.16 - (last ? 0.12 : 0), 0.2)
      if (last && Math.random() < 0.4) this.key(t + 0.06, m - 12, 0.25, -0.1)
      t += beats * BEAT
    })
  }

  /** A felt piano: two strings a hair apart, the tone closing as the note dies. */
  private key(at: number, m: number, vel: number, pan: number) {
    const c = this.ctx
    const ring = 2.6 * 2 ** ((60 - m) / 24)
    const end = at + ring * 5
    const f = c.createBiquadFilter()
    f.type = 'lowpass'
    f.frequency.setValueAtTime(hz(m) * 2 + 2600 * vel, at)
    f.frequency.setTargetAtTime(hz(m) * 1.4 + 150, at, ring * 0.45)
    const g = c.createGain()
    g.gain.setValueAtTime(0, at)
    g.gain.linearRampToValueAtTime(0.16 * vel, at + 0.012)
    g.gain.setTargetAtTime(0, at + 0.012, ring * 0.7)
    const p = c.createStereoPanner()
    p.pan.value = pan + (m - 66) / 60
    for (const cents of [-1.6, 1.6]) {
      const o = c.createOscillator()
      o.setPeriodicWave(this.felt)
      o.frequency.value = hz(m)
      o.detune.value = cents
      o.connect(f)
      o.start(at)
      o.stop(end)
    }
    f.connect(g).connect(p)
    p.connect(this.dry)
    const send = c.createGain()
    send.gain.value = 0.9
    p.connect(send).connect(this.room)
  }

  /** Strings that take five seconds to arrive and as long to leave. */
  private string(at: number, m: number, len: number, pan: number) {
    const c = this.ctx
    const end = at + len + 12
    const f = c.createBiquadFilter()
    f.type = 'lowpass'
    f.Q.value = 0.3
    f.frequency.setValueAtTime(420, at)
    f.frequency.linearRampToValueAtTime(1150 + Math.random() * 350, at + len * 0.55)
    f.frequency.linearRampToValueAtTime(420, at + len + 5)
    const g = c.createGain()
    g.gain.setValueAtTime(0, at)
    g.gain.linearRampToValueAtTime(0.02, at + 5)
    g.gain.setValueAtTime(0.02, at + len - 1)
    g.gain.setTargetAtTime(0, at + len - 1, 2.2)
    const p = c.createStereoPanner()
    p.pan.value = pan
    for (const cents of [-7, 0, 6]) {
      const o = c.createOscillator()
      o.type = 'sawtooth'
      o.frequency.value = hz(m)
      o.detune.value = cents
      o.connect(f)
      o.start(at)
      o.stop(end)
    }
    f.connect(g).connect(p).connect(this.bed!)
  }

  private deep(at: number, m: number, len: number) {
    const c = this.ctx
    const g = c.createGain()
    g.gain.setValueAtTime(0, at)
    g.gain.linearRampToValueAtTime(0.1, at + 4)
    g.gain.setValueAtTime(0.1, at + len - 1)
    g.gain.setTargetAtTime(0, at + len - 1, 1.6)
    // an octave above as well, for speakers that cannot reach the bottom one
    for (const [n, v] of [
      [m, 1],
      [m + 12, 0.35],
    ] as const) {
      const o = c.createOscillator()
      o.frequency.value = hz(n)
      const a = c.createGain()
      a.gain.value = v
      o.connect(a).connect(g)
      o.start(at)
      o.stop(at + len + 10)
    }
    g.connect(this.bed!)
  }
}

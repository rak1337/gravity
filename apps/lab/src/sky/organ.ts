// The pipe organ from the old vortex road: a pedal note under a held chord, a running figure over it
// and a bell now and then. Every new picture moves it to another key at the next bar. Played live
// through WebAudio; nothing here is a recording.

const BPM = 96
const STEP = 60 / BPM / 4 // a sixteenth
const BAR = STEP * 16

// A minor: Am F C/E G | Am F Dm/F E, voiced close so the hands barely move
const CHORDS = [
  [57, 60, 64],
  [57, 60, 65],
  [55, 60, 64],
  [55, 59, 62],
  [57, 60, 64],
  [57, 60, 65],
  [57, 62, 65],
  [56, 59, 64],
]
const ROOTS = [33, 29, 28, 31, 33, 29, 26, 28]
const RUN = [0, 2, 4, 2, 1, 3, 5, 3, 0, 2, 4, 5, 3, 2, 1, 2]
/** The keys it moves through, in semitones from A minor. */
const KEYS = [0, -2, 3, 5, -4, 0]

const hz = (m: number) => 440 * 2 ** ((m - 69) / 12)

export class Organ {
  private bus: GainNode
  private tone: BiquadFilterNode
  private wet: ConvolverNode
  private organ: PeriodicWave
  private flute: PeriodicWave
  private timer = 0
  private next = 0
  private step = 0
  private bar = 0
  private shift = 0
  private want = 0
  private key = 0

  constructor(private ctx: AudioContext) {
    // drawbars: the fundamental and its octaves strong, the fifths softer
    const im = new Float32Array(9)
    im[1] = 1
    im[2] = 0.62
    im[3] = 0.34
    im[4] = 0.3
    im[6] = 0.14
    im[8] = 0.12
    this.organ = ctx.createPeriodicWave(new Float32Array(9), im)
    const fl = new Float32Array(5)
    fl[1] = 1
    fl[2] = 0.18
    fl[4] = 0.06
    this.flute = ctx.createPeriodicWave(new Float32Array(5), fl)

    // a long stone hall, made from decaying noise
    const len = Math.round(ctx.sampleRate * 4.2)
    const ir = ctx.createBuffer(2, len, ctx.sampleRate)
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c)
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3.2
    }
    this.wet = ctx.createConvolver()
    this.wet.buffer = ir

    this.bus = ctx.createGain()
    this.bus.gain.value = 0
    this.tone = ctx.createBiquadFilter()
    this.tone.type = 'lowpass'
    this.tone.frequency.value = 3300
    this.tone.Q.value = 0.4
    const dry = ctx.createGain()
    dry.gain.value = 0.7
    const send = ctx.createGain()
    send.gain.value = 0.55
    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -16
    comp.ratio.value = 3
    this.tone.connect(dry).connect(comp)
    this.tone.connect(send).connect(this.wet).connect(comp)
    comp.connect(this.bus).connect(ctx.destination)
  }

  start() {
    const now = this.ctx.currentTime
    this.bus.gain.cancelScheduledValues(now)
    this.bus.gain.setTargetAtTime(0.7, now, 0.8)
    this.next = now + 0.1
    this.step = 0
    this.timer = window.setInterval(() => this.schedule(), 200)
  }

  /** A new picture: the key changes at the next bar. */
  arrive() {
    this.want = KEYS[++this.key % KEYS.length]!
  }

  close() {
    clearInterval(this.timer)
    const now = this.ctx.currentTime
    this.bus.gain.cancelScheduledValues(now)
    this.bus.gain.setTargetAtTime(0, now, 0.15)
    const ctx = this.ctx
    setTimeout(() => void ctx.close(), 700)
  }

  private voice(m: number, t: number, dur: number, gain: number, attack: number, release: number, wave: PeriodicWave | 'sine', detune = 0) {
    const ctx = this.ctx
    const o = ctx.createOscillator()
    if (wave === 'sine') o.type = 'sine'
    else o.setPeriodicWave(wave)
    o.frequency.value = hz(m)
    o.detune.value = detune
    const g = ctx.createGain()
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(gain, t + attack)
    g.gain.setValueAtTime(gain, t + Math.max(attack, dur))
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(attack, dur) + release)
    o.connect(g).connect(this.tone)
    o.start(t)
    o.stop(t + Math.max(attack, dur) + release + 0.05)
  }

  private schedule() {
    const ctx = this.ctx
    while (this.next < ctx.currentTime + 1.2) {
      const t = this.next
      const s = this.step % 16
      if (s === 0) {
        this.shift = this.want
        this.bar = Math.floor(this.step / 16) % CHORDS.length
        const k = this.shift
        const chord = CHORDS[this.bar]!
        // the pedal, and the chord held across the bar, doubled a hair apart so it breathes
        this.voice(ROOTS[this.bar]! + k, t, BAR * 0.92, 0.2, 0.25, 1.2, this.organ)
        this.voice(ROOTS[this.bar]! + k + 12, t, BAR * 0.92, 0.08, 0.3, 1.2, this.organ)
        for (const n of chord) {
          this.voice(n + k - 12, t, BAR * 0.95, 0.06, 0.7, 1.6, this.organ, -5)
          this.voice(n + k - 12, t, BAR * 0.95, 0.06, 0.7, 1.6, this.organ, 5)
        }
        // a bell on the first bar of every phrase
        if (this.bar % 4 === 0) {
          const top = chord[2]! + k + 12
          this.voice(top, t, 0.05, 0.06, 0.005, 3.2, 'sine')
          this.voice(top + 19, t, 0.05, 0.02, 0.005, 1.6, 'sine')
        }
      }
      // the running figure, in eighths
      if (s % 2 === 0) {
        const chord = CHORDS[this.bar]!
        const tones = [chord[0]!, chord[1]!, chord[2]!, chord[0]! + 12, chord[1]! + 12, chord[2]! + 12]
        this.voice(tones[RUN[s]!]! + this.shift, t, STEP * 1.7, 0.055 * (s % 4 === 0 ? 1.25 : 1), 0.012, 0.25, this.flute)
      }
      this.next += STEP
      this.step++
    }
  }
}

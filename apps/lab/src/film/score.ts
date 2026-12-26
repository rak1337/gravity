// The film's score, synthesised live with Web Audio, in the spirit of slowed-and-reverb dream pop:
// a warm wobbling organ holding the chords, a rolling arpeggio echoing across the stereo field, a
// singing slide lead with a deep vibrato, a soft steady drum machine, a round bass, all pitched a
// little low and drowned in a huge hall. Original material. Each chapter's mood opens and closes
// the layers; the opening plays the same loop through a closed filter that opens as the ship arrives.

type Layer = 'organ' | 'arp' | 'bass' | 'lead' | 'drums' | 'air'

export interface Mood {
  layers: Partial<Record<Layer, number>>
  /** Lowpass cutoff on the whole mix, in hertz. */
  cutoff: number
  /** How much of the mix goes to the hall. */
  wet: number
}

export const MOODS: Record<string, Mood> = {
  ambient: { layers: { organ: 0.7, arp: 0.5, bass: 0.5, lead: 0.45, air: 0.4 }, cutoff: 2600, wet: 0.95 },
  open: { layers: { organ: 0.85, arp: 0.75, bass: 0.65, air: 0.35 }, cutoff: 3600, wet: 1 },
  space: { layers: { organ: 0.85, arp: 0.7, bass: 0.6, lead: 0.75, air: 0.35 }, cutoff: 3400, wet: 1 },
  time: { layers: { organ: 0.85, arp: 0.8, bass: 0.75, lead: 0.7, drums: 0.55, air: 0.25 }, cutoff: 4200, wet: 0.95 },
  wells: { layers: { organ: 0.95, arp: 0.6, bass: 0.9, lead: 0.65, drums: 0.7, air: 0.3 }, cutoff: 3000, wet: 0.95 },
  hole: { layers: { organ: 1, arp: 0.8, bass: 1, lead: 0.8, drums: 0.85, air: 0.3 }, cutoff: 4200, wet: 0.95 },
  falling: { layers: { organ: 1, arp: 0.35, bass: 0.9, lead: 0.5, air: 0.55 }, cutoff: 1100, wet: 1 },
  speed: { layers: { organ: 0.85, arp: 1, bass: 0.95, lead: 0.75, drums: 1, air: 0.2 }, cutoff: 5600, wet: 0.85 },
  earth: { layers: { organ: 0.9, arp: 0.85, bass: 0.85, lead: 0.85, drums: 0.85, air: 0.25 }, cutoff: 5000, wet: 0.9 },
  cosmos: { layers: { organ: 0.95, arp: 0.9, bass: 0.9, lead: 1, drums: 0.9, air: 0.3 }, cutoff: 5200, wet: 0.95 },
  home: { layers: { organ: 0.85, arp: 0.6, bass: 0.6, lead: 0.8, drums: 0.3, air: 0.45 }, cutoff: 3000, wet: 1 },
}

// Semitones from D, played a little more than a semitone flat, the way a slowed record sits.
const ROOT = 146.83 * Math.pow(2, -1.2 / 12)
const hz = (semi: number) => ROOT * Math.pow(2, semi / 12)
const mod = (n: number, m: number) => ((n % m) + m) % m

/** Four chords, one bar each: D major nine, B minor nine, G major nine, and G minor six for the ache. */
const CHORDS = [
  { bass: -12, organ: [4, 7, 11, 14] },
  { bass: -15, organ: [-3, 0, 4, 7] },
  { bass: -19, organ: [-5, -3, 0, 4] },
  { bass: -19, organ: [-4, 0, 2, 7] },
]
const BPM = 64
export const BEAT = 60 / BPM
const BAR = BEAT * 4

/** The arpeggio's walk through each chord, one step per eighth note. */
const ARP = [0, 2, 1, 3, 2, 0, 3, 1]

/** The lead's two phrases over eight bars each: bar, beat, pitch, length in beats, and whether it slides in. */
type Note = [number, number, number, number, boolean?]
const PHRASES: Note[][] = [
  [
    [0, 0, 19, 2],
    [0, 2, 23, 1, true],
    [0, 3, 21, 1],
    [1, 0, 19, 3, true],
    [1, 3, 16, 1],
    [2, 0, 24, 2, true],
    [2, 2, 21, 2, true],
    [3, 0, 19, 2],
    [3, 2, 20, 1],
    [3, 3, 19, 1],
    [4, 0, 28, 2, true],
    [4, 2, 26, 1],
    [4, 3, 23, 1],
    [5, 0, 24, 3, true],
    [5, 3, 21, 1],
    [6, 0, 19, 2],
    [6, 2, 21, 1],
    [6, 3, 24, 1],
    [7, 0, 26, 3, true],
    [7, 3, 24, 1, true],
  ],
  [
    [0, 0, 16, 1.5],
    [0, 1.5, 19, 0.5],
    [0, 2, 26, 2, true],
    [1, 0, 24, 2, true],
    [1, 2, 23, 1],
    [1, 3, 21, 1],
    [2, 0, 21, 3],
    [2, 3, 19, 1],
    [3, 0, 20, 2, true],
    [3, 2, 19, 2, true],
    [4, 0, 19, 1],
    [4, 1, 24, 3, true],
    [5, 0, 28, 2, true],
    [5, 2, 26, 2],
    [6, 0, 24, 2],
    [6, 2, 21, 2, true],
    [7, 0, 19, 4, true],
  ],
]

/** A huge dark hall: decorrelated noise in each ear, after a short pause, decaying and darkening. */
export function hall(ctx: BaseAudioContext, seconds: number, pre = 0.06) {
  const sr = ctx.sampleRate
  const n = Math.round(sr * seconds)
  const lead = Math.round(sr * pre)
  const b = ctx.createBuffer(2, n, sr)
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch)
    let lp = 0
    let lp2 = 0
    for (let i = lead; i < n; i++) {
      const t = (i - lead) / sr
      const k = 0.45 * Math.exp(-t * 0.7) + 0.035
      lp += (Math.random() * 2 - 1 - lp) * k
      lp2 += (lp - lp2) * k
      const fadeIn = Math.min(1, (i - lead) / (sr * 0.12))
      d[i] = lp2 * Math.exp((-6.9 * t) / (seconds * 0.85)) * fadeIn * 2.2
    }
  }
  return b
}

function noise(ctx: BaseAudioContext, seconds: number) {
  const n = Math.round(ctx.sampleRate * seconds)
  const b = ctx.createBuffer(1, n, ctx.sampleRate)
  const d = b.getChannelData(0)
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1
  return b
}

/** A gentle tape curve, so the sum warms rather than clips. */
function warmth(ctx: BaseAudioContext) {
  const w = ctx.createWaveShaper()
  const c = new Float32Array(1024)
  for (let i = 0; i < c.length; i++) {
    const x = (i / (c.length - 1)) * 2 - 1
    c[i] = Math.tanh(x * 1.5) / Math.tanh(1.5)
  }
  w.curve = c
  w.oversample = '2x'
  return w
}

export class Score {
  readonly ctx: AudioContext
  private out: GainNode
  private tone: BiquadFilterNode
  private wet: GainNode
  private echo: GainNode
  private wow: GainNode
  private vib: GainNode
  private pump: GainNode
  private bus: Record<Layer, GainNode>
  private fx: GainNode
  private noiseBuf: AudioBuffer
  private timer = 0
  private next = 0
  private step = 0
  private volume = 0.8
  private started = false
  private drums = 0
  private lastLead: number | undefined
  /** When the opening lands, in audio-clock seconds; 0 once it has. */
  private landAt = 0
  mood = 'space'

  constructor(given?: AudioContext) {
    const ctx = given ?? new AudioContext({ latencyHint: 'playback' })
    this.ctx = ctx

    // Master: tape warmth, a low cut, a gentle glue compressor, a ceiling, then the volume.
    this.out = ctx.createGain()
    this.out.gain.value = 0
    const glue = ctx.createDynamicsCompressor()
    glue.threshold.value = -20
    glue.knee.value = 14
    glue.ratio.value = 2.5
    glue.attack.value = 0.04
    glue.release.value = 0.4
    const ceiling = ctx.createDynamicsCompressor()
    ceiling.threshold.value = -3
    ceiling.knee.value = 0
    ceiling.ratio.value = 20
    ceiling.attack.value = 0.002
    ceiling.release.value = 0.1
    const lowCut = ctx.createBiquadFilter()
    lowCut.type = 'highpass'
    lowCut.frequency.value = 30
    const sum = ctx.createGain()
    sum.gain.value = 0.82
    sum.connect(warmth(ctx)).connect(lowCut).connect(glue).connect(ceiling).connect(this.out).connect(ctx.destination)

    this.tone = ctx.createBiquadFilter()
    this.tone.type = 'lowpass'
    this.tone.frequency.value = 3000
    this.tone.Q.value = 0.6
    const dry = ctx.createGain()
    dry.gain.value = 0.55
    this.tone.connect(dry).connect(sum)

    // The hall: high-passed going in so the low end stays clean, darkened coming out.
    const sendHp = ctx.createBiquadFilter()
    sendHp.type = 'highpass'
    sendHp.frequency.value = 200
    const verb = ctx.createConvolver()
    verb.buffer = hall(ctx, 8)
    const verbLp = ctx.createBiquadFilter()
    verbLp.type = 'lowpass'
    verbLp.frequency.value = 4800
    this.wet = ctx.createGain()
    this.wet.gain.value = 1
    this.tone.connect(sendHp).connect(verb).connect(verbLp).connect(this.wet).connect(sum)

    // A ping-pong echo in dotted eighths, each repeat darker, bouncing left and right.
    this.echo = ctx.createGain()
    const dl = ctx.createDelay(2)
    const dr = ctx.createDelay(2)
    dl.delayTime.value = BEAT * 0.75
    dr.delayTime.value = BEAT * 0.75
    const darkL = ctx.createBiquadFilter()
    darkL.type = 'lowpass'
    darkL.frequency.value = 2400
    const fbL = ctx.createGain()
    fbL.gain.value = 0.42
    const fbR = ctx.createGain()
    fbR.gain.value = 0.42
    const merge = ctx.createChannelMerger(2)
    this.echo.connect(dl)
    dl.connect(darkL).connect(fbL).connect(dr)
    dr.connect(fbR).connect(dl)
    darkL.connect(merge, 0, 0)
    dr.connect(merge, 0, 1)
    const echoOut = ctx.createGain()
    echoOut.gain.value = 0.6
    merge.connect(echoOut).connect(this.tone)

    // A slow, wide wow and a little flutter, in cents, shared by every pitched voice.
    this.wow = ctx.createGain()
    for (const [rate, cents] of [
      [0.21, 7],
      [3.7, 1.2],
    ] as const) {
      const l = ctx.createOscillator()
      l.frequency.value = rate
      const a = ctx.createGain()
      a.gain.value = cents
      l.connect(a).connect(this.wow)
      l.start()
    }
    // The organ's own vibrato, like a slow rotating speaker.
    this.vib = ctx.createGain()
    const vl = ctx.createOscillator()
    vl.frequency.value = 5.4
    const va = ctx.createGain()
    va.gain.value = 6
    vl.connect(va).connect(this.vib)
    vl.start()

    const mk = (to: AudioNode = this.tone): GainNode => {
      const g = ctx.createGain()
      g.gain.value = 0
      g.connect(to)
      return g
    }

    // The organ breathes with the kick, and passes through a slow stereo chorus.
    this.pump = ctx.createGain()
    const chorusIn = ctx.createGain()
    this.pump.connect(chorusIn)
    chorusIn.connect(this.tone)
    const cm = ctx.createChannelMerger(2)
    for (let ch = 0; ch < 2; ch++) {
      const d = ctx.createDelay(0.1)
      d.delayTime.value = 0.016 + ch * 0.009
      const lfo = ctx.createOscillator()
      lfo.frequency.value = 0.31 + ch * 0.09
      const depth = ctx.createGain()
      depth.gain.value = 0.005
      lfo.connect(depth).connect(d.delayTime)
      lfo.start()
      const lvl = ctx.createGain()
      lvl.gain.value = 0.8
      chorusIn.connect(d).connect(lvl).connect(cm, 0, ch)
    }
    cm.connect(this.tone)

    this.bus = { organ: mk(this.pump), arp: mk(), bass: mk(), lead: mk(), drums: mk(), air: mk() }
    this.fx = ctx.createGain()
    this.fx.gain.value = 1
    this.fx.connect(this.tone)
    this.noiseBuf = noise(ctx, 2)

    // Air: slow breathing noise, very low, panned wide.
    for (let ch = 0; ch < 2; ch++) {
      const air = ctx.createBufferSource()
      air.buffer = this.noiseBuf
      air.loop = true
      const f = ctx.createBiquadFilter()
      f.type = 'bandpass'
      f.frequency.value = 900
      f.Q.value = 0.8
      const lfo = ctx.createOscillator()
      lfo.frequency.value = 0.04 + ch * 0.017
      const amt = ctx.createGain()
      amt.gain.value = 500
      lfo.connect(amt).connect(f.frequency)
      const g = ctx.createGain()
      g.gain.value = 0.03
      const pan = ctx.createStereoPanner()
      pan.pan.value = ch ? 0.75 : -0.75
      air.connect(f).connect(g).connect(pan).connect(this.bus.air)
      air.start(0, ch * 0.7)
      lfo.start()
    }
  }

  private osc(type: OscillatorType, f: number, at: number, end: number, detune = 0, vib = false) {
    const o = this.ctx.createOscillator()
    o.type = type
    o.frequency.value = f
    o.detune.value = detune
    this.wow.connect(o.detune)
    if (vib) this.vib.connect(o.detune)
    o.start(at)
    o.stop(end + 0.05)
    o.onended = () => {
      this.wow.disconnect(o.detune)
      if (vib) this.vib.disconnect(o.detune)
      o.disconnect()
    }
    return o
  }

  private pan(from: AudioNode, p: number) {
    const s = this.ctx.createStereoPanner()
    s.pan.value = p
    from.connect(s)
    return s
  }

  /** A warm combo organ: a hollow square, a soft saw an octave down and a sine, with its own vibrato. */
  private organ(at: number, notes: number[], len: number, peak = 0.014, out: AudioNode = this.bus.organ, attack = 0.18) {
    const end = at + len + 3
    const f = this.ctx.createBiquadFilter()
    f.type = 'lowpass'
    f.Q.value = 0.4
    f.frequency.setValueAtTime(1300, at)
    f.frequency.linearRampToValueAtTime(1900, at + len * 0.6)
    f.frequency.linearRampToValueAtTime(1100, at + len + 1)
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0, at)
    g.gain.linearRampToValueAtTime(peak, at + attack)
    g.gain.setValueAtTime(peak, at + len - 0.05)
    g.gain.setTargetAtTime(0, at + len - 0.05, 0.5)
    f.connect(g).connect(out)
    notes.forEach((n, i) => {
      const into = this.ctx.createGain()
      this.pan(into, ((i / Math.max(1, notes.length - 1)) * 2 - 1) * 0.55).connect(f)
      this.osc('square', hz(n), at, end, -4, true).connect(into)
      const lo = this.ctx.createGain()
      lo.gain.value = 0.45
      this.osc('sawtooth', hz(n - 12), at, end, 5, true).connect(lo).connect(into)
      const sine = this.ctx.createGain()
      sine.gain.value = 1.4
      this.osc('sine', hz(n + 12), at, end, 0, true).connect(sine).connect(into)
    })
  }

  /** A soft plucked note for the arpeggio: the filter closes fast, the tail rings into the echo. */
  private pluck(at: number, semi: number, vel: number, pan: number) {
    const f0 = hz(semi)
    const len = 1.6
    const f = this.ctx.createBiquadFilter()
    f.type = 'lowpass'
    f.Q.value = 2
    f.frequency.setValueAtTime(600 + 3200 * vel, at)
    f.frequency.setTargetAtTime(520, at, 0.14)
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0, at)
    g.gain.linearRampToValueAtTime(0.06 * vel, at + 0.005)
    g.gain.setTargetAtTime(0, at + 0.005, 0.38)
    this.osc('triangle', f0, at, at + len).connect(f)
    const sw = this.ctx.createGain()
    sw.gain.value = 0.35
    this.osc('sawtooth', f0, at, at + len, 7).connect(sw).connect(f)
    f.connect(g)
    const p = this.pan(g, pan)
    p.connect(this.bus.arp)
    const s = this.ctx.createGain()
    s.gain.value = 0.55
    p.connect(s).connect(this.echo)
  }

  /** The lead: a singing slide tone that glides in from its last note, its vibrato blooming as it holds. */
  private lead(at: number, semi: number, beats: number, slide: boolean) {
    const f0 = hz(semi)
    const len = beats * BEAT
    const end = at + len + 3
    const from = slide && this.lastLead !== undefined ? hz(this.lastLead) : undefined
    this.lastLead = semi
    const tri = this.osc('triangle', f0, at, end)
    const saw = this.osc('sawtooth', f0, at, end, 3)
    for (const o of [tri, saw])
      if (from) {
        o.frequency.setValueAtTime(from, at)
        o.frequency.exponentialRampToValueAtTime(f0, at + 0.2)
      }
    const v = this.ctx.createOscillator()
    v.frequency.value = 5.1
    const vd = this.ctx.createGain()
    vd.gain.setValueAtTime(0, at)
    vd.gain.linearRampToValueAtTime(0, at + 0.25)
    vd.gain.linearRampToValueAtTime(24, at + Math.min(1.2, len))
    v.connect(vd)
    vd.connect(tri.detune)
    vd.connect(saw.detune)
    v.start(at)
    v.stop(end)
    const f = this.ctx.createBiquadFilter()
    f.type = 'lowpass'
    f.Q.value = 0.8
    f.frequency.value = 1700
    const sw = this.ctx.createGain()
    sw.gain.value = 0.3
    tri.connect(f)
    saw.connect(sw).connect(f)
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0, at)
    g.gain.linearRampToValueAtTime(0.085, at + (from ? 0.04 : 0.1))
    g.gain.setValueAtTime(0.085, at + len - 0.02)
    g.gain.setTargetAtTime(0, at + len - 0.02, 0.28)
    f.connect(g)
    const p = this.pan(g, 0.08)
    p.connect(this.bus.lead)
    const s = this.ctx.createGain()
    s.gain.value = 0.45
    p.connect(s).connect(this.echo)
  }

  private bassNote(at: number, semi: number, len: number, v = 1) {
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0, at)
    g.gain.linearRampToValueAtTime(0.24 * v, at + 0.05)
    g.gain.setTargetAtTime(0.16 * v, at + 0.05, 0.6)
    g.gain.setTargetAtTime(0, at + len - 0.15, 0.18)
    g.connect(this.bus.bass)
    this.osc('sine', hz(semi), at, at + len + 1).connect(g)
    // A touch of the octave so it speaks on small speakers.
    const h2 = this.ctx.createGain()
    h2.gain.value = 0.16
    this.osc('triangle', hz(semi + 12), at, at + len + 1).connect(h2).connect(g)
  }

  /** A glass bell, for the arrival. */
  private bell(at: number, semi: number, beats: number, out: AudioNode) {
    const f = hz(semi)
    const len = beats * BEAT + 3
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0, at)
    g.gain.linearRampToValueAtTime(0.05, at + 0.01)
    g.gain.setTargetAtTime(0, at + 0.01, beats * BEAT * 0.45 + 0.4)
    const car = this.osc('sine', f, at, at + len)
    const m = this.osc('sine', f * 3.5, at, at + len)
    const idx = this.ctx.createGain()
    idx.gain.setValueAtTime(f * 1.2, at)
    idx.gain.setTargetAtTime(f * 0.05, at, 0.4)
    m.connect(idx).connect(car.frequency)
    car.connect(g)
    const p = this.pan(g, Math.sin(semi * 1.7) * 0.4)
    p.connect(out)
    const s = this.ctx.createGain()
    s.gain.value = 0.6
    p.connect(s).connect(this.echo)
  }

  /** A soft drum machine: a round kick, a roomy snare, quiet hats. */
  private kick(at: number, v = 1) {
    const o = this.osc('sine', 60, at, at + 0.7)
    o.frequency.setValueAtTime(120, at)
    o.frequency.exponentialRampToValueAtTime(50, at + 0.08)
    o.frequency.exponentialRampToValueAtTime(42, at + 0.5)
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0, at)
    g.gain.linearRampToValueAtTime(0.5 * v, at + 0.004)
    g.gain.setTargetAtTime(0, at + 0.03, 0.15)
    o.connect(g).connect(this.bus.drums)
    // The organ gives way under the kick, then swells back.
    this.pump.gain.setTargetAtTime(1 - 0.3 * Math.min(1, this.drums) * v, at, 0.01)
    this.pump.gain.setTargetAtTime(1, at + 0.08, 0.3)
  }

  private snare(at: number, v = 1) {
    const s = this.ctx.createBufferSource()
    s.buffer = this.noiseBuf
    const f = this.ctx.createBiquadFilter()
    f.type = 'bandpass'
    f.frequency.value = 1700
    f.Q.value = 0.7
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0, at)
    g.gain.linearRampToValueAtTime(0.12 * v, at + 0.004)
    g.gain.setTargetAtTime(0, at + 0.01, 0.12)
    const body = this.osc('triangle', 185, at, at + 0.3)
    body.frequency.setValueAtTime(185, at)
    body.frequency.exponentialRampToValueAtTime(150, at + 0.12)
    const bg = this.ctx.createGain()
    bg.gain.setValueAtTime(0.08 * v, at)
    bg.gain.setTargetAtTime(0, at, 0.06)
    s.connect(f).connect(g).connect(this.bus.drums)
    body.connect(bg).connect(this.bus.drums)
    s.start(at, Math.random() * 1.5)
    s.stop(at + 0.8)
  }

  private hat(at: number, v: number, open = false) {
    const s = this.ctx.createBufferSource()
    s.buffer = this.noiseBuf
    const f = this.ctx.createBiquadFilter()
    f.type = 'highpass'
    f.frequency.value = 7000
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0, at)
    g.gain.linearRampToValueAtTime(0.022 * v, at + 0.003)
    g.gain.setTargetAtTime(0, at + 0.005, open ? 0.16 : 0.03)
    s.connect(f).connect(g)
    this.pan(g, 0.3).connect(this.bus.drums)
    s.start(at, Math.random() * 1.5)
    s.stop(at + (open ? 0.9 : 0.2))
  }

  /** A swell of air into the next phrase, and a soft wash of cymbal when it lands. */
  private lift(at: number, land: number, out: AudioNode = this.bus.drums) {
    const s = this.ctx.createBufferSource()
    s.buffer = this.noiseBuf
    s.loop = true
    const f = this.ctx.createBiquadFilter()
    f.type = 'bandpass'
    f.Q.value = 1.4
    f.frequency.setValueAtTime(700, at)
    f.frequency.exponentialRampToValueAtTime(7000, land)
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0, at)
    g.gain.linearRampToValueAtTime(0.05, land - 0.03)
    g.gain.linearRampToValueAtTime(0, land + 0.02)
    s.connect(f).connect(g).connect(out)
    s.start(at)
    s.stop(land + 0.1)
    this.wash(land, 0.05, out)
  }

  private wash(at: number, v: number, out: AudioNode) {
    const c = this.ctx.createBufferSource()
    c.buffer = this.noiseBuf
    const f = this.ctx.createBiquadFilter()
    f.type = 'highpass'
    f.frequency.value = 4500
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0, at)
    g.gain.linearRampToValueAtTime(v, at + 0.01)
    g.gain.setTargetAtTime(0, at + 0.01, 0.7)
    c.connect(f).connect(g).connect(out)
    c.start(at, 0.2)
    c.stop(at + 2)
  }

  /** Schedules eighth notes a little ahead of the audio clock. */
  private schedule = () => {
    const ahead = this.ctx.currentTime + 0.4
    while (this.next < ahead) {
      const at = this.next
      const s = this.step
      const bar = Math.floor(s / 8)
      const e = mod(s, 8)
      const chord = CHORDS[mod(bar, CHORDS.length)]!
      // A lazy swing on the off-beats and a breath of looseness everywhere.
      const t = at + (e % 2 === 1 ? BEAT * 0.07 : 0) + (Math.random() - 0.5) * 0.008
      if (e === 0) this.organ(at, chord.organ, BAR)
      // The bass: the root on one, again on the and of three.
      if (e === 0) this.bassNote(at, chord.bass, BEAT * 2.6)
      if (e === 5) this.bassNote(t, chord.bass, BEAT * 1.4, 0.8)
      // The arpeggio, rolling through the chord an octave up, every eighth, swaying left and right.
      const n = chord.organ[ARP[e]!]! + 12
      const vel = e === 0 ? 1 : e % 2 ? 0.55 + Math.random() * 0.15 : 0.75
      this.pluck(t, n, vel, e % 2 ? 0.45 : -0.45)
      if (bar >= 0 && this.drums > 0.02) {
        if (e === 0 || e === 4) this.kick(t, e === 0 ? 1 : 0.85)
        if (e === 7 && bar % 2 === 1) this.kick(t, 0.5)
        if (e === 2 || e === 6) this.snare(t + BEAT * 0.02)
        this.hat(t, e % 2 ? 0.6 : 1, e === 7 && bar % 4 === 3)
        if (bar % 8 === 7 && e === 0) this.lift(at, at + BAR)
      }
      // The lead sings two phrases, then rests for one, so the arpeggio can carry the sky.
      if (bar >= 0) {
        const phrase = PHRASES[Math.floor(bar / 8) % 3]
        if (phrase)
          for (const [b, beat, semi, beats, slide] of phrase)
            if (b === bar % 8 && beat * 2 === e) this.lead(t, semi, beats, !!slide)
        if (!phrase && bar % 8 === 0 && e === 0) this.lastLead = undefined
      }
      this.step++
      this.next += BEAT / 2
    }
  }

  /** Starts the score. With `introIn`, it plays the opening first, and the music arrives `introIn()` seconds from then.
   *  The browser may hold the sound until a first touch, so the time left is asked for once it plays. */
  async start(mood = this.mood, introIn?: () => number) {
    if (this.started) return
    this.started = true
    this.mood = mood
    await this.ctx.resume().catch(() => {})
    this.next = this.ctx.currentTime + 0.1
    const left = introIn?.() ?? 0
    // The opening needs three seconds to build; with less, go straight to the music of the moment.
    const opens = left >= 3
    if (opens) this.intro(left, this.mood)
    else this.setMood(this.mood, 0.2)
    this.out.gain.setTargetAtTime(this.volume, this.ctx.currentTime, opens ? 0.05 : 1.2)
    this.timer = window.setInterval(this.schedule, 80)
    this.schedule()
  }

  /** The opening. The loop starts at once, faint and behind a closed filter, as if heard from far
   *  off; a rush of air rises with the tunnel; on arrival the filter throws open, a deep bloom and
   *  a wide chord ring out, and the music is simply there, in full, on its first downbeat. */
  private intro(inSeconds: number, mood: string) {
    const ctx = this.ctx
    const now = ctx.currentTime
    const land = now + Math.max(0.5, inSeconds)
    this.landAt = land
    this.mood = mood
    const bars = Math.max(0, Math.floor((land - now - 0.15) / BAR))
    this.next = land - bars * BAR
    this.step = -bars * 8

    // Far off: the organ and arpeggio only, muffled, growing as the tunnel takes hold.
    const pre: Partial<Record<Layer, number>> = { organ: 0.6, arp: 0.55, bass: 0.3, air: 0.5 }
    for (const k of Object.keys(this.bus) as Layer[]) {
      const g = this.bus[k].gain
      g.cancelScheduledValues(now)
      g.setValueAtTime(pre[k] ?? 0, now)
    }
    this.tone.frequency.cancelScheduledValues(now)
    this.tone.frequency.setValueAtTime(240, now)
    this.tone.frequency.exponentialRampToValueAtTime(900, land - 1.5)
    this.tone.frequency.exponentialRampToValueAtTime(2200, land - 0.05)
    this.wet.gain.setValueAtTime(1, now)
    this.apply(mood, land, 0.35)

    // The rush: noise swept up through a narrow band, swelling until the moment of arrival.
    const rush = ctx.createBufferSource()
    rush.buffer = this.noiseBuf
    rush.loop = true
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.Q.value = 2.2
    bp.frequency.setValueAtTime(200, now + 1.5)
    bp.frequency.exponentialRampToValueAtTime(6000, land)
    const rg = ctx.createGain()
    rg.gain.setValueAtTime(0, now + 1.5)
    rg.gain.linearRampToValueAtTime(0.035, land - 1.2)
    rg.gain.linearRampToValueAtTime(0.1, land - 0.05)
    rg.gain.linearRampToValueAtTime(0, land + 0.05)
    rush.connect(bp).connect(rg).connect(this.fx)
    rush.start(now + 1.5)
    rush.stop(land + 0.2)

    // Arrival: a deep bloom, a cymbal wash, a wide chord and two bells, left to ring in the hall.
    const boom = this.osc('sine', 70, land, land + 4)
    boom.frequency.setValueAtTime(88, land)
    boom.frequency.exponentialRampToValueAtTime(36, land + 1.4)
    const bg = ctx.createGain()
    bg.gain.setValueAtTime(0, land)
    bg.gain.linearRampToValueAtTime(0.4, land + 0.02)
    bg.gain.setTargetAtTime(0, land + 0.05, 0.7)
    boom.connect(bg).connect(this.fx)
    this.wash(land, 0.07, this.fx)
    this.organ(land, [-12, -5, 4, 7, 11, 14, 19], BAR * 2, 0.008, this.fx, 0.05)
    this.bell(land, 26, 6, this.fx)
    this.bell(land + BEAT * 0.75, 31, 4, this.fx)
  }

  /** Moves every layer, the filter and the hall toward a mood, starting at `at`. */
  private apply(name: string, at: number, ease: number) {
    const m = MOODS[name] ?? MOODS.ambient!
    this.drums = m.layers.drums ?? 0
    for (const k of Object.keys(this.bus) as Layer[]) this.bus[k].gain.setTargetAtTime(m.layers[k] ?? 0, at, ease)
    this.tone.frequency.setTargetAtTime(m.cutoff, at, ease)
    this.wet.gain.setTargetAtTime(m.wet, at, ease)
  }

  setMood(name: string, ease = 2.5) {
    const now = this.ctx.currentTime
    if (now < this.landAt) {
      // Still in the opening: the same mood waits for the arrival; any other cuts the opening short.
      if (name === this.mood) return
      for (const k of Object.keys(this.bus) as Layer[]) this.bus[k].gain.cancelScheduledValues(now)
      this.tone.frequency.cancelScheduledValues(now)
      this.wet.gain.cancelScheduledValues(now)
    }
    this.landAt = 0
    this.mood = name
    this.apply(name, now, ease)
  }

  // Cues the pictures call at the moment something happens on screen.

  /** One clock's tick: a short glass ping, placed left or right, into the echo. */
  tick(pan: number, semi: number, v = 1) {
    if (!this.started) return
    const at = this.ctx.currentTime + 0.01
    const f = hz(semi)
    const car = this.osc('sine', f, at, at + 1.6)
    const m = this.osc('sine', f * 2.01, at, at + 1.6)
    const idx = this.ctx.createGain()
    idx.gain.setValueAtTime(f * 0.9, at)
    idx.gain.setTargetAtTime(0, at, 0.05)
    m.connect(idx).connect(car.frequency)
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0, at)
    g.gain.linearRampToValueAtTime(0.03 * v, at + 0.004)
    g.gain.setTargetAtTime(0, at + 0.004, 0.22)
    car.connect(g)
    const p = this.pan(g, pan)
    p.connect(this.fx)
    const s = this.ctx.createGain()
    s.gain.value = 0.5
    p.connect(s).connect(this.echo)
  }

  /** Something heavy settling: a soft low bloom with a breath of air on top. */
  thud(v = 1) {
    if (!this.started) return
    const at = this.ctx.currentTime + 0.01
    const o = this.osc('sine', 60, at, at + 3)
    o.frequency.setValueAtTime(74, at)
    o.frequency.exponentialRampToValueAtTime(38, at + 1.2)
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0, at)
    g.gain.linearRampToValueAtTime(0.3 * v, at + 0.03)
    g.gain.setTargetAtTime(0, at + 0.06, 0.55)
    o.connect(g).connect(this.fx)
    this.wash(at, 0.035 * v, this.fx)
  }

  /** A wave of air that rises and passes over `seconds`. */
  swell(seconds = 3, v = 1) {
    if (!this.started) return
    const at = this.ctx.currentTime + 0.01
    const s = this.ctx.createBufferSource()
    s.buffer = this.noiseBuf
    s.loop = true
    const f = this.ctx.createBiquadFilter()
    f.type = 'bandpass'
    f.Q.value = 1.6
    f.frequency.setValueAtTime(300, at)
    f.frequency.exponentialRampToValueAtTime(3200, at + seconds * 0.6)
    f.frequency.exponentialRampToValueAtTime(900, at + seconds)
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0, at)
    g.gain.linearRampToValueAtTime(0.045 * v, at + seconds * 0.55)
    g.gain.linearRampToValueAtTime(0, at + seconds)
    s.connect(f).connect(g).connect(this.fx)
    s.start(at)
    s.stop(at + seconds + 0.1)
  }

  setVolume(v: number, ease = 0.4) {
    this.volume = v
    this.out.gain.setTargetAtTime(v, this.ctx.currentTime, ease)
  }

  /** Fades out over `s` seconds. */
  fade(s = 3) {
    this.out.gain.setTargetAtTime(0, this.ctx.currentTime, s / 4)
  }

  suspend() {
    return this.ctx.suspend()
  }
  resume() {
    return this.ctx.resume()
  }

  close() {
    clearInterval(this.timer)
    this.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.15)
    setTimeout(() => void this.ctx.close().catch(() => {}), 600)
  }
}

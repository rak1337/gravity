// Small synthesized sounds, kept quiet: a soft hiss while burning, a chime for each light gathered (rising with
// the run of passes), a sweep for a slingshot, a thud for a knock and a long fall for a black hole. Near a hole a
// low drone rises under it all, and a thin tone climbs while the comet rides the edge.

import type { Ev } from './comet.ts'

export class Sfx {
  private ctx: AudioContext | null = null
  private out: GainNode | null = null
  private noise: AudioBuffer | null = null
  private engine: { g: GainNode; f: BiquadFilterNode } | null = null
  private deep: { g: GainNode; o: OscillatorNode; w: GainNode; wo: OscillatorNode } | null = null
  private last: Partial<Record<Ev, number>> = {}
  on = true

  /** Needs a user gesture. */
  start() {
    if (this.ctx) {
      void this.ctx.resume()
      return
    }
    try {
      const ctx = new AudioContext()
      this.ctx = ctx
      this.out = ctx.createGain()
      this.out.gain.value = this.on ? 0.32 : 0
      this.out.connect(ctx.destination)
      const n = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
      const d = n.getChannelData(0)
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
      this.noise = n
      const src = ctx.createBufferSource()
      src.buffer = n
      src.loop = true
      const f = ctx.createBiquadFilter()
      f.type = 'lowpass'
      f.frequency.value = 220
      const g = ctx.createGain()
      g.gain.value = 0
      src.connect(f).connect(g).connect(this.out)
      src.start()
      this.engine = { g, f }
      // the drone of a deep well, two low tones a fifth apart, and the edge's whine over them
      const dg = ctx.createGain()
      dg.gain.value = 0
      dg.connect(this.out)
      const o = ctx.createOscillator()
      o.frequency.value = 46
      const o2 = ctx.createOscillator()
      o2.frequency.value = 69
      o.connect(dg)
      o2.connect(dg)
      o.start()
      o2.start()
      const w = ctx.createGain()
      w.gain.value = 0
      w.connect(this.out)
      const wo = ctx.createOscillator()
      wo.type = 'triangle'
      wo.frequency.value = 240
      wo.connect(w)
      wo.start()
      this.deep = { g: dg, o, w, wo }
    } catch {
      this.ctx = null
    }
  }

  setOn(on: boolean) {
    this.on = on
    if (this.out && this.ctx) this.out.gain.setTargetAtTime(on ? 0.32 : 0, this.ctx.currentTime, 0.05)
  }

  /** The bed under the flight: a low wind that rises with speed, brighter while burning. */
  engineAt(speed01: number, burn: number) {
    if (!this.engine || !this.ctx) return
    const t = this.ctx.currentTime
    this.engine.g.gain.setTargetAtTime(0.02 + speed01 * 0.03 + burn * 0.07, t, 0.12)
    this.engine.f.frequency.setTargetAtTime(140 + speed01 * 220 + burn * 900, t, 0.12)
  }

  /** How deep in a hole's well the comet sits, and how close it rides the edge (0 when it is not). */
  deepAt(slow: number, edge: number) {
    if (!this.deep || !this.ctx) return
    const t = this.ctx.currentTime
    this.deep.g.gain.setTargetAtTime(slow * slow * 0.16, t, 0.2)
    this.deep.o.frequency.setTargetAtTime(46 - slow * 10, t, 0.3)
    this.deep.w.gain.setTargetAtTime(edge > 0 ? 0.012 + edge * 0.03 : 0, t, 0.08)
    this.deep.wo.frequency.setTargetAtTime(240 + edge * 620, t, 0.1)
  }

  stop() {
    void this.ctx?.close()
    this.ctx = null
  }

  private blip(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, delay = 0) {
    const ctx = this.ctx!
    const t = ctx.currentTime + delay
    const o = ctx.createOscillator()
    o.type = type
    o.frequency.setValueAtTime(f0, t)
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur)
    const g = ctx.createGain()
    g.gain.setValueAtTime(vol, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    o.connect(g).connect(this.out!)
    o.start(t)
    o.stop(t + dur + 0.02)
  }
  private hiss(dur: number, vol: number, f0: number, f1: number, q = 0.8) {
    const ctx = this.ctx!
    const t = ctx.currentTime
    const s = ctx.createBufferSource()
    s.buffer = this.noise
    const f = ctx.createBiquadFilter()
    f.type = 'lowpass'
    f.Q.value = q
    f.frequency.setValueAtTime(f0, t)
    f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur)
    const g = ctx.createGain()
    g.gain.setValueAtTime(vol, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    s.connect(f).connect(g).connect(this.out!)
    s.start(t, Math.random() * 0.5)
    s.stop(t + dur + 0.02)
  }

  play(events: Ev[], combo = 1) {
    if (!this.ctx || !this.on || this.ctx.state !== 'running') return
    const now = this.ctx.currentTime
    // a pentatonic step for each light, climbing with the run
    const scale = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21]
    for (const e of events) {
      if ((this.last[e] ?? -1) > now - 0.035) continue
      this.last[e] = now
      switch (e) {
        case 'mote': {
          const f = 660 * 2 ** (scale[Math.min(scale.length - 1, combo - 1 + (this.chime++ % 3))]! / 12)
          this.blip('sine', f, f, 0.32, 0.07)
          this.blip('triangle', f * 2, f * 2, 0.12, 0.02)
          break
        }
        case 'hot': {
          const f = 990 * 2 ** (scale[Math.min(scale.length - 1, combo - 1)]! / 12)
          this.blip('sine', f, f, 0.4, 0.07)
          this.blip('sine', f * 1.5, f * 1.5, 0.3, 0.04, 0.06)
          break
        }
        case 'skim':
          this.blip('sine', 523, 523, 0.6, 0.06)
          this.blip('sine', 784, 784, 0.6, 0.05, 0.09)
          this.blip('sine', 1046, 1046, 0.8, 0.05, 0.18)
          this.hiss(1.2, 0.08, 2400, 300, 1.2)
          break
        case 'lap':
          this.blip('sine', 440, 440, 0.5, 0.06)
          this.blip('sine', 660, 660, 0.7, 0.05, 0.12)
          break
        case 'beam':
          this.blip('triangle', 1760, 1760, 0.07, 0.04)
          this.blip('sine', 1320, 1320, 0.25, 0.05)
          break
        case 'jet':
          this.hiss(1.1, 0.2, 200, 5200, 2)
          this.blip('sawtooth', 110, 440, 0.6, 0.03)
          break
        case 'warp':
          this.blip('sine', 180, 1400, 0.55, 0.08)
          this.hiss(0.9, 0.16, 3600, 200, 1.6)
          this.blip('sine', 1400, 700, 0.7, 0.05, 0.5)
          break
        case 'sling':
          this.hiss(0.8, 0.12, 400, 2400, 1.4)
          this.blip('sine', 330, 495, 0.5, 0.07)
          break
        case 'graze':
          this.hiss(1.0, 0.16, 300, 3200, 1.8)
          this.blip('sine', 392, 784, 0.6, 0.08)
          this.blip('sine', 588, 1176, 0.6, 0.04, 0.08)
          break
        case 'hit':
          this.hiss(0.35, 0.3, 900, 80)
          this.blip('sine', 120, 45, 0.35, 0.2)
          break
        case 'fall':
          this.blip('sine', 220, 28, 1.8, 0.22)
          this.hiss(1.6, 0.2, 1600, 40, 1.2)
          break
        case 'start':
          this.blip('sine', 392, 392, 0.4, 0.05)
          this.blip('sine', 588, 588, 0.5, 0.05, 0.12)
          break
        case 'over':
          this.blip('sine', 294, 196, 1.2, 0.07)
          break
      }
    }
    events.length = 0
  }
  private chime = 0
}

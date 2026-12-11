// The sky behind the whole shell. Where WebGL is available it is the film's own sky (stars, slow
// nebula, distant galaxies) drifting gently forward on the landing, at about thirty frames a second,
// and held still inside a lab so the lab's own drawing keeps the GPU. Without WebGL it falls back to
// three painted depths of stars that slide with the pointer.
// Decoration only: nothing here is a result, so it draws no number and never asks the engine.
import { useEffect, useRef, useState } from 'react'
import { REST, Voyage, type Scene } from '../film/voyage.ts'
import { dprCap } from '../lib/quality.ts'

type Layer = { img: HTMLCanvasElement; depth: number }

/** A small seeded generator, so the sky is the same on every visit. */
function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Star colours by temperature, hot blue-white to cool orange.
const TINTS = ['#ccf4ec', '#e8eeff', '#fff8ee', '#ffe9c8', '#ffd2a1']

function paint(w: number, h: number, dpr: number, depth: number, seed: number): HTMLCanvasElement {
  const pad = 60 * depth
  const c = document.createElement('canvas')
  c.width = Math.round((w + pad * 2) * dpr)
  c.height = Math.round((h + pad * 2) * dpr)
  const g = c.getContext('2d')!
  g.scale(dpr, dpr)
  const r = rng(seed)
  const W = w + pad * 2
  const H = h + pad * 2

  if (depth < 0.3) {
    // The far layer carries the galaxy band: soft clouds along a tilted line, with dark lanes.
    g.save()
    g.translate(W * 0.5, H * 0.5)
    g.rotate(-0.42)
    const L = Math.hypot(W, H)
    for (let i = 0; i < 70; i++) {
      const x = (r() - 0.5) * L
      const y = (r() - 0.5) * H * 0.16 * (1 + Math.cos((x / L) * Math.PI))
      const rad = 40 + r() * 140
      const warm = r() < 0.5
      const grd = g.createRadialGradient(x, y, 0, x, y, rad)
      grd.addColorStop(0, warm ? 'rgba(255, 214, 170, 0.035)' : 'rgba(170, 190, 255, 0.03)')
      grd.addColorStop(1, 'rgba(0, 0, 0, 0)')
      g.fillStyle = grd
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2)
    }
    for (let i = 0; i < 900; i++) {
      const x = (r() - 0.5) * L
      const y = (r() - 0.5 + (r() - 0.5)) * H * 0.12
      g.fillStyle = `rgba(230, 236, 255, ${0.08 + r() * 0.25})`
      g.fillRect(x, y, 0.7, 0.7)
    }
    g.restore()

    // A few galaxies far away: tilted ellipses with a bright core.
    for (let i = 0; i < 4; i++) {
      const x = W * (0.1 + r() * 0.8)
      const y = H * (0.1 + r() * 0.8)
      const size = 8 + r() * 16
      g.save()
      g.translate(x, y)
      g.rotate(r() * Math.PI)
      g.scale(1, 0.25 + r() * 0.35)
      const grd = g.createRadialGradient(0, 0, 0, 0, 0, size)
      grd.addColorStop(0, 'rgba(255, 240, 220, 0.5)')
      grd.addColorStop(0.25, 'rgba(220, 210, 255, 0.16)')
      grd.addColorStop(1, 'rgba(0, 0, 0, 0)')
      g.fillStyle = grd
      g.beginPath()
      g.arc(0, 0, size, 0, Math.PI * 2)
      g.fill()
      g.restore()
    }
  }

  // Stars: many faint ones far away, few bright ones near.
  const n = Math.round(((W * H) / 1e6) * (depth < 0.3 ? 900 : depth < 0.7 ? 260 : 60))
  for (let i = 0; i < n; i++) {
    const x = r() * W
    const y = r() * H
    const m = r() ** 3
    const size = (depth < 0.3 ? 0.5 : depth < 0.7 ? 0.7 : 1) + m * (depth < 0.3 ? 0.5 : 1.3)
    const a = (depth < 0.3 ? 0.25 : 0.4) + m * 0.6
    g.globalAlpha = a
    g.fillStyle = TINTS[Math.floor(r() * TINTS.length)]!
    g.beginPath()
    g.arc(x, y, size, 0, Math.PI * 2)
    g.fill()
    if (depth > 0.7 && m > 0.55) {
      // The brightest near stars get a glow and a faint cross.
      const grd = g.createRadialGradient(x, y, 0, x, y, size * 7)
      grd.addColorStop(0, 'rgba(220, 230, 255, 0.22)')
      grd.addColorStop(1, 'rgba(0, 0, 0, 0)')
      g.fillStyle = grd
      g.fillRect(x - size * 7, y - size * 7, size * 14, size * 14)
      g.globalAlpha = a * 0.35
      g.fillStyle = '#e8eeff'
      g.fillRect(x - size * 6, y - 0.35, size * 12, 0.7)
      g.fillRect(x - 0.35, y - size * 6, 0.7, size * 12)
    }
  }
  g.globalAlpha = 1
  return c
}

function PaintedSky() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current!
    const g = c.getContext('2d')!
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    let layers: Layer[] = []
    let w = 0
    let h = 0
    let dpr = 1
    // Where the pointer is, from -1 to 1, and where the view has eased to.
    const aim = { x: 0, y: 0 }
    const at = { x: 0, y: 0 }
    let raf = 0
    let t0 = performance.now()

    const build = () => {
      dpr = dprCap(2)
      w = innerWidth
      h = innerHeight
      c.width = Math.round(w * dpr)
      c.height = Math.round(h * dpr)
      layers = [0.15, 0.5, 1].map((depth, i) => ({ depth, img: paint(w, h, dpr, depth, 11 + i * 97) }))
    }
    const draw = (now: number) => {
      const dt = Math.min(0.1, (now - t0) / 1000)
      t0 = now
      at.x += (aim.x - at.x) * Math.min(1, dt * 2.2)
      at.y += (aim.y - at.y) * Math.min(1, dt * 2.2)
      g.setTransform(1, 0, 0, 1, 0, 0)
      g.fillStyle = '#000'
      g.fillRect(0, 0, c.width, c.height)
      for (const L of layers) {
        const pad = 60 * L.depth
        const x = -pad + at.x * pad * 0.8
        const y = -pad + at.y * pad * 0.8
        g.drawImage(L.img, x * dpr, y * dpr)
      }
      const settling = Math.abs(aim.x - at.x) + Math.abs(aim.y - at.y) > 0.002
      if (settling && !document.hidden) raf = requestAnimationFrame(draw)
      else raf = 0
    }
    const kick = () => {
      if (!raf) {
        t0 = performance.now()
        raf = requestAnimationFrame(draw)
      }
    }
    const move = (e: PointerEvent) => {
      if (still || e.pointerType === 'touch') return
      aim.x = (e.clientX / w) * 2 - 1
      aim.y = (e.clientY / h) * 2 - 1
      kick()
    }
    let timer = 0
    const resize = () => {
      clearTimeout(timer)
      timer = window.setTimeout(() => {
        build()
        draw(performance.now())
      }, 120)
    }
    build()
    draw(performance.now())
    addEventListener('pointermove', move, { passive: true })
    addEventListener('resize', resize)
    return () => {
      cancelAnimationFrame(raf)
      clearTimeout(timer)
      removeEventListener('pointermove', move)
      removeEventListener('resize', resize)
    }
  }, [])
  return <canvas ref={ref} className="gx-sky" aria-hidden />
}

const AMBIENT: Scene = { ...REST, speed: 0.04, neb: 0.8, hue: 0.12, gal: 0.25, exposure: 0.62, roll: 0 }

/** The shell's sky: live on the landing, still inside a lab. */
export function Sky({ live }: { live: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [painted, setPainted] = useState(false)
  const liveRef = useRef(live)
  liveRef.current = live
  const wake = useRef<() => void>(() => {})

  useEffect(() => {
    const c = ref.current
    if (!c) return
    let v: Voyage
    try {
      v = new Voyage(c, true)
    } catch {
      setPainted(true)
      return
    }
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const aim = { x: 0, y: 0 }
    const at = { x: 0, y: 0 }
    let raf = 0
    let last = performance.now()
    let t = 40
    let acc = 0
    const frame = (now: number) => {
      raf = 0
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      acc += dt
      const moving = liveRef.current && !still && !document.hidden
      const settling = Math.abs(aim.x - at.x) + Math.abs(aim.y - at.y) > 0.0005
      // Thirty frames a second is plenty for a drift this slow.
      if (acc >= 1 / 31 || !moving) {
        const step = moving ? acc : 0
        acc = 0
        t += step
        at.x += (aim.x - at.x) * Math.min(1, dt * 2)
        at.y += (aim.y - at.y) * Math.min(1, dt * 2)
        v.draw(AMBIENT, t, step, [at.x * 0.04, at.y * 0.03])
      }
      if ((moving || settling) && !document.hidden) raf = requestAnimationFrame(frame)
    }
    const kick = () => {
      if (!raf) {
        last = performance.now()
        raf = requestAnimationFrame(frame)
      }
    }
    wake.current = kick
    const move = (e: PointerEvent) => {
      if (still || e.pointerType === 'touch') return
      aim.x = (e.clientX / innerWidth) * 2 - 1
      aim.y = (e.clientY / innerHeight) * 2 - 1
      kick()
    }
    let timer = 0
    const resize = () => {
      clearTimeout(timer)
      timer = window.setTimeout(kick, 120)
    }
    const vis = () => !document.hidden && kick()
    kick()
    addEventListener('pointermove', move, { passive: true })
    addEventListener('resize', resize)
    document.addEventListener('visibilitychange', vis)
    return () => {
      cancelAnimationFrame(raf)
      clearTimeout(timer)
      removeEventListener('pointermove', move)
      removeEventListener('resize', resize)
      document.removeEventListener('visibilitychange', vis)
      wake.current = () => {}
      v.dispose()
    }
  }, [])

  useEffect(() => wake.current(), [live])

  return painted ? <PaintedSky /> : <canvas ref={ref} className="gx-sky" aria-hidden />
}

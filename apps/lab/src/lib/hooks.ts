import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { EngineErrorShape, Op, RequestOf, ResultOf } from '@gravity/engine'
import { channel } from './engine.ts'
import { dprCap } from './quality.ts'

export interface Size {
  w: number
  h: number
}

/** Tracks an element's content size. */
export function useSize<T extends HTMLElement>(): [RefObject<T | null>, Size] {
  const ref = useRef<T>(null)
  const [size, setSize] = useState<Size>({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    // Measure once now, so the first frames have a size before the observer reports.
    const b = el.getBoundingClientRect()
    if (b.width > 0) setSize({ w: Math.floor(el.clientWidth), h: Math.floor(el.clientHeight) })
    const ro = new ResizeObserver(([e]) => {
      const r = e!.contentRect
      const w = Math.floor(r.width)
      const h = Math.floor(r.height)
      setSize((s) => (s.w === w && s.h === h ? s : { w, h }))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, size]
}

/** Sizes a canvas for the device pixel ratio and returns a context in CSS pixels. */
export function fit(c: HTMLCanvasElement, w: number, h: number, cap = 2): CanvasRenderingContext2D {
  const dpr = dprCap(cap)
  const W = Math.max(1, Math.round(w * dpr))
  const H = Math.max(1, Math.round(h * dpr))
  if (c.width !== W) c.width = W
  if (c.height !== H) c.height = H
  const g = c.getContext('2d')!
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  return g
}

export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

export function useLatest<T>(v: T) {
  const r = useRef(v)
  r.current = v
  return r
}

/** requestAnimationFrame loop; `cb` gets seconds since start and seconds since the last frame. */
export function useFrame(cb: (t: number, dt: number) => void, on = true) {
  const fn = useLatest(cb)
  useEffect(() => {
    if (!on) return
    let id = 0
    const start = performance.now()
    let last = start
    const tick = () => {
      const now = performance.now()
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      if (!document.hidden) fn.current((now - start) / 1000, dt)
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [on, fn])
}

export interface Live<T> {
  data: T | null
  error: EngineErrorShape | null
  ms: number
}

/**
 * Asks the engine whenever `args` changes (by value), through a latest-wins channel.
 * Keeps the last good answer on screen while a new one is computed or after an error.
 */
export function useEngine<O extends Op>(op: O, args: RequestOf<O> | null): Live<ResultOf<O>> {
  const [state, setState] = useState<Live<ResultOf<O>>>({ data: null, error: null, ms: 0 })
  const send = useMemo(
    () =>
      channel(op, (o) => {
        setState((s) => (o.ok ? { data: o.result, error: null, ms: o.ms } : { data: s.data, error: o.error, ms: o.ms }))
      }),
    [op],
  )
  const key = args === null ? null : JSON.stringify(args)
  useEffect(() => {
    if (key !== null) send(JSON.parse(key))
  }, [key, send])
  return state
}

/** A piece of state kept in localStorage, so a lab reopens as it was left. */
export function usePersist<T>(key: string, initial: T): [T, (v: T | ((p: T) => T)) => void] {
  const [v, setV] = useState<T>(() => {
    try {
      const s = localStorage.getItem(`gravity:${key}`)
      return s ? (JSON.parse(s) as T) : initial
    } catch {
      return initial
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem(`gravity:${key}`, JSON.stringify(v))
    } catch {
      /* storage may be unavailable */
    }
  }, [key, v])
  return [v, setV]
}

/** A value passed after the route in the address, as in #/gravity?body=sirius-b. */
export const hashParam = (name: string) => new URLSearchParams(location.hash.split('?')[1] ?? '').get(name)

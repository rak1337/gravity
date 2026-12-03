// Client side of the engine worker: typed requests, and a latest-wins channel for live inputs.
import { loadEngine, type Engine, type EngineErrorShape, type Op, type RequestOf, type ResultOf } from '@gravity/engine'

type Reply = { id: number; ok: true; result: unknown; ms: number } | { id: number; ok: false; error: EngineErrorShape; ms: number }

export type Outcome<T> = { ok: true; result: T; ms: number } | { ok: false; error: EngineErrorShape; ms: number }

let worker: Worker | null = null
const pending = new Map<number, (r: Reply) => void>()
let next = 0

function get(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<Reply>) => {
      pending.get(e.data.id)?.(e.data)
      pending.delete(e.data.id)
    }
  }
  return worker
}

export function ask<O extends Op>(op: O, args: RequestOf<O>): Promise<Outcome<ResultOf<O>>> {
  const id = next++
  return new Promise((resolve) => {
    pending.set(id, (r) => resolve(r as Outcome<ResultOf<O>>))
    get().postMessage({ id, op, args })
  })
}

/** Sends a raw JSON string straight to the protocol and returns the envelope string. */
export function raw(json: string): Promise<{ text: string; ms: number }> {
  const id = next++
  return new Promise((resolve) => {
    pending.set(id, (r) => resolve({ text: (r as unknown as { text: string }).text, ms: r.ms }))
    get().postMessage({ id, raw: json })
  })
}

/**
 * Latest-wins channel: while one request is in flight, newer requests replace the queued one,
 * so a fast drag costs at most one stale computation.
 */
export function channel<O extends Op>(op: O, onResult: (o: Outcome<ResultOf<O>>, args: RequestOf<O>) => void) {
  let busy = false
  let queued: RequestOf<O> | null = null
  const run = async (args: RequestOf<O>) => {
    busy = true
    const out = await ask(op, args)
    busy = false
    const q = queued
    queued = null
    if (!q || out.ok) onResult(out, args)
    if (q) void run(q)
  }
  return (args: RequestOf<O>) => {
    if (busy) queued = args
    else void run(args)
  }
}

let here: Engine | null = null
let loading: Promise<Engine> | null = null
/**
 * The engine on this thread, for the few per-frame steps that cannot wait a round trip to the
 * worker (the explorer's ship). Null until it has loaded; it starts loading on the first call.
 */
export function inline(): Engine | null {
  if (!loading) {
    loading = loadEngine()
    loading.then(
      (e) => (here = e),
      () => (loading = null),
    )
  }
  return here
}

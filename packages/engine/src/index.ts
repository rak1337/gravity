// The engine as a typed function call. Works in browsers, workers and Node with no
// bindings: the wasm exposes a four-function C ABI around one JSON request handler.

import type { EngineErrorShape, Op, RequestOf, ResultOf } from './protocol.ts'

export type * from './protocol.ts'

export class EngineError extends Error {
  readonly kind: EngineErrorShape['kind']
  constructor(e: EngineErrorShape) {
    super(e.message)
    this.name = 'EngineError'
    this.kind = e.kind
  }
}

interface Exports {
  memory: WebAssembly.Memory
  td_alloc(len: number): number
  td_free(ptr: number, len: number): void
  td_request(ptr: number, len: number): number
  td_last_len(): number
}

export interface Engine {
  /** Runs one operation; throws `EngineError` for an invalid, domain, budget or unsupported request. */
  request<O extends Op>(op: O, args: RequestOf<O>): ResultOf<O>
  /** Raw protocol access: a JSON request string in, the JSON envelope string out. */
  raw(json: string): string
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()

/** Builds an engine from compiled wasm. A trap (which should never happen) re-instantiates. */
export async function createEngine(module: WebAssembly.Module): Promise<Engine> {
  let ex = (await WebAssembly.instantiate(module, {})).exports as unknown as Exports
  const reset = async () => {
    ex = (await WebAssembly.instantiate(module, {})).exports as unknown as Exports
  }
  const raw = (json: string): string => {
    const bytes = encoder.encode(json)
    try {
      const ptr = ex.td_alloc(bytes.length)
      new Uint8Array(ex.memory.buffer, ptr, bytes.length).set(bytes)
      const out = ex.td_request(ptr, bytes.length)
      const len = ex.td_last_len()
      const text = decoder.decode(new Uint8Array(ex.memory.buffer, out, len))
      ex.td_free(out, len)
      return text
    } catch (e) {
      void reset()
      throw e
    }
  }
  return {
    raw,
    request(op, args) {
      const env = JSON.parse(raw(JSON.stringify({ ...args, op })))
      if (env.ok) return env.result
      throw new EngineError(env.error)
    },
  }
}

let shared: Promise<Engine> | undefined

/** The default engine, compiled once from the wasm that ships beside this module. */
export function loadEngine(): Promise<Engine> {
  shared ??= (async () => {
    const url = new URL('../gravity.wasm', import.meta.url)
    if (url.protocol === 'file:') {
      const { readFile } = await import('node:fs/promises')
      return createEngine(await WebAssembly.compile(await readFile(url)))
    }
    const res = await fetch(url)
    if (!res.ok) throw new Error(`Could not load the engine (${res.status})`)
    return createEngine(await WebAssembly.compileStreaming(res))
  })()
  shared.catch(() => (shared = undefined))
  return shared
}

// Runs the engine off the main thread so dragging never waits on computation.
import { EngineError, loadEngine } from '@gravity/engine'

const ready = loadEngine()

self.onmessage = async (e: MessageEvent<{ id: number; op?: string; args?: object; raw?: string }>) => {
  const { id, op, args, raw } = e.data
  const t0 = performance.now()
  try {
    const engine = await ready
    if (raw !== undefined) {
      const text = engine.raw(raw)
      self.postMessage({ id, ok: true, text, ms: performance.now() - t0 })
      return
    }
    const result = engine.request(op as 'capabilities', args ?? {})
    self.postMessage({ id, ok: true, result, ms: performance.now() - t0 })
  } catch (err) {
    const error =
      err instanceof EngineError
        ? { kind: err.kind, message: err.message }
        : { kind: 'unsupported', message: String((err as Error)?.message ?? err) }
    self.postMessage({ id, ok: false, error, ms: performance.now() - t0 })
  }
}

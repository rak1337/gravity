// Proves the wasm build is consumable headlessly and that headline physics survives the bridge.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EngineError, loadEngine } from '../src/index.ts'

const engine = await loadEngine()
const close = (a: number, b: number, rel: number) => assert.ok(Math.abs(a / b - 1) < rel, `${a} vs ${b}`)

test('GPS satellite clocks gain about 38.6 µs a day on TT', () => {
  const r = engine.request('earth.orbit', { a_m: 26_561_750 })
  close(r.per_day_s * 1e6, 38.58, 2e-3)
  assert.equal(r.kind, '1PN')
})

test('ultra-relativistic speeds keep their digits', () => {
  const k = engine.request('sr.kinematics', { gamma: 3.4e11 })
  close(k.one_minus_beta, 1 / (2 * 3.4e11 ** 2), 1e-9)
})

test("Miller's planet needs a spin within ~1e-14 of extremal", () => {
  const s = engine.request('kerr.solve', { hours_per_years: 7 })
  assert.ok(s.one_minus_spin > 1e-18 && s.one_minus_spin < 1e-10)
})

test('domain errors come back typed', () => {
  assert.throws(
    () => engine.request('sr.kinematics', { beta: 1.2 }),
    (e: unknown) => e instanceof EngineError && e.kind === 'domain',
  )
})

test('batch runs many requests and isolates failures', () => {
  const out = engine.request('batch', {
    requests: [{ op: 'cosmo.at', z: 1 }, { op: 'nope' }],
  })
  assert.equal(out[0]!.ok, true)
  assert.equal(out[1]!.ok, false)
})

test('every scenario is finite and labelled', () => {
  for (const s of engine.request('scenarios', {})) {
    assert.ok(Number.isFinite(s.ln_rate), s.id)
    assert.ok(['exact', '1PN', 'numerical'].includes(s.kind), s.id)
  }
})

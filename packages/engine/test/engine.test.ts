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

test('light aimed inside the photon ring falls through to the inner horizon', () => {
  const t0 = performance.now()
  const rays: [number, number, number][] = Array.from({ length: 24 }, (_, i) => [30, -12 + i, 180])
  const r = engine.request('kerr.rays', { spin: 0.7, rays, n: 300 })
  const ms = performance.now() - t0
  assert.equal(r.kind, 'numerical')
  assert.ok(r.rays.some((x) => x.fate === 'escaped') && r.rays.some((x) => x.fate === 'inner_horizon'))
  assert.ok(r.max_constraint_error < 1e-6, String(r.max_constraint_error))
  assert.ok(ms < 1500, `${ms.toFixed(0)} ms`)
  console.log(`24 rays in ${ms.toFixed(0)} ms`)
})

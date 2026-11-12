# Proper Time

A relativity laboratory for learning about time dilation and for researching it. The physics engine
is written in Rust with no dependencies and runs in the browser as WebAssembly. The interface is
React and TypeScript, with canvas and WebGL2 visuals. Every number the interface shows comes from
the engine, and the engine also runs from the command line, so any figure can be rebuilt in a script.

## Labs

| Lab | What it covers |
| --- | --- |
| Clock ladder | Worked comparisons from the engine on one logarithmic scale |
| Speed | Lorentz factor dense near c, light clocks, velocity addition, Doppler colour and aberration of the sky |
| Journeys | 1 g rockets, the twin paradox and spacetime diagrams |
| Gravity wells | Exact Schwarzschild clocks for static, orbiting, falling and moving observers, plus nested weak-field budgets |
| Black holes | WebGL2 ray-traced shadow and accretion disk; Kerr spin, ergosphere and ISCO; Miller's planet; lensing; precessing orbits |
| Earth & GPS | Satellite clocks against altitude, height and latitude on the geoid, Hafele–Keating flights with editable legs |
| Cosmos | Redshift, age and lookback time, distances, and supernova light curves stretched by 1 + z |
| Workbench | Parameter sweeps over any operation, CSV and JSON export, a raw protocol console, constants and operations |

## Running it

Requirements: Node 24 or newer, and Rust (the toolchain in `rust-toolchain.toml` installs itself
with rustup, including the `wasm32-unknown-unknown` target).

```bash
npm install
```

```bash
npm run dev
```

`npm run dev` builds the engine to `packages/engine/td.wasm` and starts Vite. Other scripts:

| Script | Does |
| --- | --- |
| `npm run build` | Production build of the lab into `apps/lab/dist` |
| `npm test` | Rust tests, a wasm build, and the TypeScript engine tests |
| `npm run typecheck` | TypeScript, no emit |
| `npm run check` | rustfmt, clippy with warnings as errors, tests and typecheck |

## The engine from the command line

Requests are JSON objects with an `op` and its arguments:

```bash
echo '{"op":"kerr.solve","hours_per_years":7}' | cargo run -q -p td-cli
```

Every response is `{"ok": true, "result": {...}}` or
`{"ok": false, "error": {"kind": "...", "message": "..."}}`. Results state the `model` used and
its `kind`: `exact` (closed form in the stated metric), `1PN` (first post-Newtonian) or `numerical`
(integrated, with an error estimate). Use `{"op":"capabilities"}` for the list of operations and
`{"op":"batch","requests":[...]}` to run up to 512 requests in one call.

## Precision

Clock rates are carried as ln(dτ/dt) and offsets are recovered with `expm1`, so an offset of 1e-20
keeps its digits. Near-extremal Kerr spins are passed as ε = 1 − a so that ε ≈ 1e-14 still works.
Constants are the 2019 SI exact values, CODATA 2022 and IAU 2015 nominal values; gravitational
parameters come from JPL DE440. Earth clocks follow chronometric geodesy relative to Terrestrial
Time, on the geoid or on the ellipsoid.

## Layout

```
crates/td-core   physics and the JSON protocol (no dependencies)
crates/td-wasm   C-ABI bridge for wasm32
crates/td-cli    stdin/stdout front end
packages/engine  @td/engine: loads td.wasm in a Web Worker
apps/lab         the React labs
scripts          wasm build
```

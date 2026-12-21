# Gravity

How fast does time go? A relativity laboratory where every number comes from one physics engine.

**Live:** [gravity.rakshak.dev](https://gravity.rakshak.dev)

<img src="docs/images/landing.jpg" alt="The Gravity landing page: How fast does time go? A map of labs (Speed, Earth &amp; GPS, Gravity wells, Black holes, Event horizon, Cosmos, the film) over a contoured spacetime" width="900">

Gravity is a set of interactive labs about time dilation, from a GPS satellite to the edge of a
spinning black hole. The physics engine is written in Rust with no dependencies and runs in the
browser as WebAssembly. The interface is React and TypeScript, drawn on canvas and WebGL2. The
interface never computes a clock rate itself: every figure it shows comes from the engine, and
says which model produced it and whether it is exact, first post-Newtonian or numerical. The same
engine runs from the command line, so any number in the labs can be reproduced in a script.

## Quick start

Open [gravity.rakshak.dev](https://gravity.rakshak.dev). To run it locally you need Node 24 or newer and
[rustup](https://rustup.rs); the pinned Rust toolchain and the `wasm32-unknown-unknown` target install themselves on
the first build.

```bash
npm install
npm run dev
```

Then open http://127.0.0.1:5190. The first run compiles the engine to WebAssembly before Vite starts.

## Features

<table>
<tr>
<td width="50%"><img src="docs/images/hole.jpg" alt="Black holes lab: a full-screen ray-traced Kerr black hole with its lensed accretion disk and the engine's live readout"></td>
<td width="50%"><img src="docs/images/earth.jpg" alt="Earth & GPS lab: the GPS constellation around Earth with satellite clock gain against the ground"></td>
</tr>
<tr>
<td>Black holes: a ray-traced Kerr hole to fly round and fall into, with the shadow size checked against the Event Horizon Telescope.</td>
<td>Earth & GPS: why satellite clocks run 38.6 µs a day fast, and what happens if nobody corrects them.</td>
</tr>
</table>

### The labs

| Lab | What it covers |
| --- | --- |
| Speed | Lorentz factor dense near c, light clocks, velocity addition, Doppler colour and aberration of the sky |
| Journeys | 1 g rockets, the twin paradox and spacetime diagrams |
| Earth & GPS | Satellite clocks against altitude, height and latitude on the geoid, Hafele–Keating flights with editable legs |
| Clock ladder | Worked comparisons from the engine on one logarithmic scale, from a lifted tabletop to a quasar |
| Gravity wells | Exact Schwarzschild clocks for static, orbiting, falling and moving observers, plus nested weak-field budgets |
| Black holes | An explorable WebGL2 ray-traced hole you fly round and fall into; shadow and accretion disk; Kerr spin, ergosphere and ISCO; Miller's planet; lensing; infall |
| Event horizon | A fall through the horizon to the singularity, with the beacons, flashes and light cones the infaller sees |
| Cosmos | Redshift, age and lookback time, distances, and supernova light curves stretched by 1 + z |
| Frontiers | Warp bubbles, wormhole time machines, evaporating holes, Unruh temperature, gravitational-wave chirps, and the PPN tests that constrain them |
| Workbench | Parameter sweeps over any operation, CSV and JSON export, a raw protocol console, constants and operations |

Each lab has a "How this works" sheet (press `?`) with the reasoning and its sources. `Esc` goes
back to the map.

### Spacetime, the guided film


<img src="docs/images/spacetime.jpg" alt="The Spacetime film at the black hole chapter: a lensed accretion disk with the caption about the blazing and fading sides" width="900">

The node in the middle of the map opens Spacetime, a guided film that runs through space, time,
gravity, a black hole, falling in, time dilation, home and the cosmos, with live scenes and an
original synthesised score. Link to any moment with `#/spacetime?t=<seconds>`, for example
http://127.0.0.1:5190/#/spacetime?t=150.

## Usage

### The labs

Press `?` in any lab for its "How this works" sheet, and `Esc` to go back to the map. Link to any moment of the film
with `#/spacetime?t=<seconds>`.

### The engine from the command line

A request is a JSON object with an `op` and its arguments. Pass it as an argument, or pipe
newline-delimited requests on stdin:

```bash
cargo run -q -p gravity-cli '{"op":"earth.orbit","altitude_m":20200000}'
```

```bash
echo '{"op":"kerr.solve","hours_per_years":7}' | cargo run -q -p gravity-cli
```

The first gives a GPS clock gaining about 38.6 µs a day on Terrestrial Time (`kind: "1PN"`). The
second finds the spin a black hole needs for one hour on Miller's planet to equal seven years far
away: within about 1.3e-14 of extremal (`kind: "numerical"`).

Every response is either `{"ok": true, "result": {...}}` or
`{"ok": false, "error": {"kind": "...", "message": "..."}}`. Each result states the `model` used and
its `kind`:

- `exact`: closed form in the stated metric
- `1PN`: first post-Newtonian
- `numerical`: integrated, with an error estimate

`{"op":"capabilities"}` lists the protocol version and all operations.
`{"op":"batch","requests":[...]}` runs up to 512 requests in one call.

<details>
<summary>All operations (protocol 1.0)</summary>

| Area | Operations |
| --- | --- |
| Protocol | `capabilities`, `batch`, `constants`, `bodies`, `scenarios` |
| Special relativity | `sr.kinematics`, `sr.curve`, `sr.doppler`, `sr.compose`, `sr.boost`, `sr.rocket`, `sr.twin` |
| Clocks | `clock.rate`, `clock.profile`, `clock.nested`, `clock.compare` |
| Earth | `earth.clock`, `earth.height_profile`, `earth.orbit`, `earth.altitude_sweep`, `earth.trip` |
| Kerr | `kerr.properties`, `kerr.rate`, `kerr.solve`, `kerr.shadow`, `kerr.disk`, `kerr.infall`, `kerr.rays` |
| Horizon | `horizon.fall`, `horizon.beacon`, `horizon.flash`, `horizon.lightcones` |
| Light | `geodesic.schwarzschild`, `lensing.deflection` |
| Cosmology | `cosmo.at`, `cosmo.curve`, `cosmo.lightcone` |
| Frontiers | `ppn.tests`, `warp.alcubierre`, `wormhole.timemachine`, `hawking.evaporate`, `unruh.temperature`, `gw.chirp` |

The argument and result types for each are in
[`packages/engine/src/protocol.ts`](packages/engine/src/protocol.ts).

</details>

### The engine from TypeScript


`@gravity/engine` wraps the wasm build in a typed call. It works in browsers, workers and Node, and
needs `npm run build:wasm` first.

```ts
import { loadEngine } from '@gravity/engine'

const engine = await loadEngine()
const gps = engine.request('earth.orbit', { altitude_m: 20_200_000 })
console.log(gps.per_day_s * 1e6, gps.kind) // 38.58… "1PN"
```

`request` throws an `EngineError` with a typed `kind` for invalid, domain, budget or unsupported
requests. `raw(json)` takes and returns the JSON strings directly. `createEngine(module)` builds an
engine from a `WebAssembly.Module` you compiled yourself. The package is private to this workspace
and is not published to npm.

## How it works

```mermaid
flowchart LR
  core["gravity-core<br/>physics + JSON protocol<br/>(Rust, no dependencies)"]
  wasm["gravity-wasm<br/>C ABI for wasm32"]
  cli["gravity-cli<br/>stdin / argv"]
  engine["@gravity/engine<br/>typed wrapper"]
  worker["Web Worker"]
  lab["apps/lab<br/>React labs"]

  core --> wasm --> engine --> worker --> lab
  core --> cli
```

The engine is one function: a JSON request in, a JSON envelope out. `gravity-wasm` exposes it
through four C functions (`td_alloc`, `td_free`, `td_request`, `td_last_len`), so there are no
generated bindings. In the lab the engine runs in a Web Worker. Components ask for results with
`useEngine(op, args)` from `apps/lab/src/lib/hooks.ts`.

```
crates/gravity-core   physics and the JSON protocol (no dependencies)
crates/gravity-wasm   C ABI bridge for wasm32
crates/gravity-cli    command-line front end
packages/engine       @gravity/engine: loads gravity.wasm, typed protocol
apps/lab              the React labs, the map and the Spacetime film
apps/lab/src/worlds   one entry file per lab
apps/lab/src/labs     the lab views, canvases and WebGL
apps/lab/src/film     the Spacetime film, its scenes and score
scripts               the wasm build
docs                  the logo and screenshots for this README
```

## Precision


- Clock rates are carried as ln(dτ/dt) and offsets are recovered with `expm1`, so an offset of
  1e-20 keeps its digits.
- Near-extremal Kerr spins are passed as ε = 1 − a, so ε ≈ 1e-14 still works.
- Constants are the 2019 SI exact values, CODATA 2022 and IAU 2015 nominal values. Gravitational
  parameters come from JPL DE440.
- Earth clocks follow chronometric geodesy relative to Terrestrial Time, on the geoid or on the
  ellipsoid.

## Troubleshooting

**"Could not load the engine" or a missing `gravity.wasm`.** The wasm file is built, not checked
in. Run `npm run build:wasm` (`npm run dev`, `npm run build` and `npm test` do this for you).

**Port 5190 is already in use.** The dev server binds to 127.0.0.1:5190 with a strict port, so it
fails rather than moving to another one. Stop the other process first.

**`cargo` cannot find the wasm target.** Install Rust through rustup so that `rust-toolchain.toml`
is honoured. It installs Rust 1.94.0 with `wasm32-unknown-unknown`, rustfmt and clippy.

**Errors from `node --test` about TypeScript.** The engine tests run `.ts` files directly and need
Node 24 or newer.

**No sound in the film.** Browsers start audio only after a click or key press. Use the play
control in the film, or "Music off" in the labs.

## Development

| Script | What it does |
| --- | --- |
| `npm run dev` | Builds the engine, then starts the lab at http://127.0.0.1:5190 |
| `npm run build` | Builds the engine, then a production build of the lab into `apps/lab/dist` |
| `npm run preview` | Serves that build at http://127.0.0.1:5190 |
| `npm run build:wasm` | Compiles `gravity-wasm` in release mode and copies it to `packages/engine/gravity.wasm` |
| `npm test` | Rust tests, a wasm build, then the TypeScript engine tests in Node |
| `npm run typecheck` | TypeScript, no emit |
| `npm run check` | rustfmt, clippy with warnings as errors, all tests and the typecheck |

## Releases and deployment

- The version is in `Cargo.toml` and releases are tagged `vX.Y.Z`; each is described in [CHANGELOG.md](CHANGELOG.md).
- `npm run build` writes a static site to `apps/lab/dist` that any static host can serve. Production is
https://gravity.rakshak.dev, a Cloudflare Worker (`apps/lab/wrangler.toml`) built on every push to
`main` by Cloudflare Workers Builds with `scripts/cloudflare-build.sh`, served over HTTPS only. Local
development and preview stay on plain HTTP at 127.0.0.1.

## Contributing

Run `npm run check` before opening a pull request; CI runs the same command. The full guide is in
[`CONTRIBUTING.md`](CONTRIBUTING.md), and the important rules are these:

- All physics lives in `crates/gravity-core`. The interface never computes a clock rate; it asks
  the engine.
- `gravity-core` has no dependencies and carries its own JSON parser. Keep it that way.
- Carry rates as ln(dτ/dt). Never form `1 - x` for a small offset.
- A new operation needs a handler in `protocol.rs`, an entry in `capabilities`, a Rust test and a
  type in `packages/engine/src/protocol.ts`. Rebuild the wasm after any Rust change.
- Every result states its `model` and `kind`. Don't show a number in the interface that the engine
  did not produce.

## License

MIT, see [LICENSE](LICENSE). Built by [Rakshak D S](https://rakshak.dev).

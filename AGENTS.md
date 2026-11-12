# Agent notes

## Rules

- All physics lives in `crates/gravity-core`. The interface never computes a clock rate itself; it asks
  the engine through `@gravity/engine` (`useEngine(op, args)` or `raw(json)` in `apps/lab/src/lib`).
- gravity-core has no dependencies. Keep it that way; it carries its own JSON in `json.rs`.
- Carry rates as ln(dτ/dt) (`num::Rate`). Never form `1 - x` for a small offset.
- A new operation needs: a handler in `protocol.rs`, an entry in `capabilities`, a Rust test, and a
  type in `packages/engine/src/protocol.ts`. Rebuild the wasm (`npm run build:wasm`) after any Rust
  change.
- Every result states its `model` and `kind` (`exact`, `1PN`, `numerical`). Do not quote a number
  in the interface that the engine did not produce.
- Local dev and preview run on plain HTTP at 127.0.0.1. Production (gravity.rakshak.dev, not yet
  deployed) must be HTTPS only; enforce it there, not locally. Never install a CA or touch the
  trust store for the user.
- Before handing off: `npm run check`.
- No AI attribution in commits, PRs, tags or release notes.

## Skills

Selected with skill-hub from agent-skills on 2026-11-11. Re-run skill-hub when the work changes.

| Skill | Why it is here |
| --- | --- |
| api-and-interface-design | The versioned JSON protocol is the only boundary between engine and labs. |
| performance-optimization | Sweeps, geodesic integration and per-frame canvas and WebGL drawing must stay fast. |
| frontend-design | Each lab is a visual explanation; layout and hierarchy carry the teaching. |
| emil-design-eng | Animation and interaction polish on the canvases and controls. |
| react-best-practices | React 19 labs with workers, effects and animation loops. |
| web-design-guidelines | Accessibility and responsive checks across the labs. |

Plugins to install: none.
Missing setup: none.

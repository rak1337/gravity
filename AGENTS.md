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
- While editing: `npm run check:quick`, which skips the wasm build and the engine's TypeScript tests.
  Before handing off: `npm run check`.
- No AI attribution in commits, PRs, tags or release notes.

## Skills

Selected with skill-hub from agent-skills on 2026-11-18 for the visual design overhaul. Re-run
skill-hub when the work changes.

| Skill | Why it is here |
| --- | --- |
| frontend-design | The overhaul needs a real point of view for a space theme, not a component-kit default. |
| web-design-guidelines | Accessibility, keyboard and responsive checks across ten labs, the map and the film. |
| react-best-practices | React 19 labs with workers, effects and animation loops. |
| performance-optimization | Per-frame canvas and WebGL drawing must stay fast through the restyle. |
| react-view-transitions | Moving between the map, the labs and the film should animate natively. |
| review-animations | A strict pass on every new transition before it merges. |

emil-design-eng is installed globally, so it is not repeated here. api-and-interface-design is left
out for this phase because the protocol is not changing.

Plugins to install: none.
Missing setup: none.

## Merging and CI

- Merge only when every check on the pull request's latest commit has finished and passed. A check that is already red
  on `main` still blocks the merge. If the cause is a clear bug that you can fix and verify, fix it in its own pull
  request first. If the fix would change design, dependencies or anything else nobody asked for, leave this one open
  and say which check is red and what you would change. Do not loosen or skip a check to get there.
- In cloud sessions `gh pr`, `gh issue` and `gh release list` can fail because they need GraphQL. Use REST:
  `gh api repos/{owner}/{repo}/pulls -f title=... -f head=... -f base=main -f body=...`.
- To wait for CI, follow the run itself (`gh run watch <id>`) instead of sleeping for a fixed time.

# Handoff

State on 2026-12-07, release v0.3.0. The README covers setup, scripts, the engine and the layout;
CONTRIBUTING.md covers the rules. This file only records what is done and what is open.

## Done

- gravity-core: special relativity, exact Schwarzschild clocks and nested 1PN budgets, Earth clocks on
  the geoid and ellipsoid, Kerr properties and rates (near-extremal safe), Schwarzschild geodesics
  (Dormand–Prince), light deflection, FLRW cosmology, horizon crossings, frontier physics (warp,
  wormholes, Hawking, Unruh, chirps, PPN), a body catalogue and worked scenarios. Protocol 1.0, 43
  operations.
- The JSON protocol with batching, the wasm bridge, the CLI and the Web Worker client.
- Ten labs on one space-themed shell (`apps/lab/src/App.tsx`, `apps/lab/src/shell`), each with
  inputs, engine results and a plot in the right column and a sourced "How this works" sheet.
  Readouts are matched against published values: GPS +38.6 µs/day, Hafele–Keating eastward
  −52.8 ns predicted (−59 ± 10 measured), Planck 2018 ages and distances at z = 1, Miller's planet
  spin, the Sgr A* shadow against the EHT.
- Heroes: a GPU ray tracer of the exact Kerr geometry (Black holes), the GPS constellation to scale
  (Earth & GPS), the `sr.rocket` worldline flown to scale (Journeys), a log ladder of every scenario
  (Clock ladder).
- The landing is a calm map of live lab glyphs (`apps/lab/src/shell/Index.tsx`,
  `apps/lab/src/glyphs.ts`). Opening a lab is a circular view transition; loaded labs render without
  `lazy`, so nothing suspends mid-transition.
- Spacetime, a guided film (`apps/lab/src/film`) with live scenes per chapter, a WebGL voyage shader
  and an original synthesised score. `#/spacetime?t=N` deep-links to second N.
- The slowed-dial mark (`apps/lab/public/mark.svg`, copied to `docs/logo.svg`): ticks crowd toward
  the bottom of the dial, where the well is deeper and time runs slower.
- MIT license, CONTRIBUTING.md, and CI (`.github/workflows/check.yml`) running `npm run check` and
  the production build.

## Open

- Lab state persists in localStorage; shareable URLs for a lab's setup are not done.
- Kerr geodesics (non-equatorial orbits) are not integrated.
- Production is gravity.rakshak.dev on a Cloudflare Worker (`apps/lab/wrangler.toml`), built by Cloudflare Workers Builds with `scripts/cloudflare-build.sh`, which installs the pinned Rust toolchain. HTTPS only (Always Use HTTPS on the zone, HSTS in `apps/lab/public/_headers`). Each build writes `/version.json`, and `update-notice.js` offers a reload when a new version is live.
- Sound and fullscreen in the film are untested under automation (they need a real user gesture).

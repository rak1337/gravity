# Handoff

State on 2026-11-12. The first build is commit d20434d; the visual upgrade below is uncommitted.

## Done

- gravity-core: special relativity, exact Schwarzschild clocks and nested 1PN budgets, Earth clocks on
  the geoid and ellipsoid, Kerr properties and rates (near-extremal safe), Schwarzschild geodesics
  (Dormand–Prince), light deflection, FLRW cosmology, a body catalogue and worked scenarios.
- The JSON protocol with batching, the wasm bridge, the CLI and the Web Worker client.
- Eight labs, all checked in the browser with readouts matched against published values: GPS
  +38.6 µs/day, Hafele–Keating eastward −52.8 ns predicted (−59 ± 10 measured), Planck 2018 ages and
  distances at z = 1, Miller's planet spin.
- Visual upgrade (uncommitted):
  - Black-hole observatory: GPU ray tracer of the exact Kerr geometry and the Ellis wormhole,
    with orbit, dive and wormhole scenes.
  - Speed lab flight: aberration, Doppler shift and searchlight effect.
  - Frontiers lab: Alcubierre warp and its time machine, the Ellis wormhole, Hawking and Unruh
    temperatures, the inspiral chirp, and PPN tests of GR against Brans–Dicke.
  - Cosmos light-cone diagram (`cosmo.lightcone`): proper, comoving and conformal views.
  - Event horizon lab: a rain observer falls through a Schwarzschild horizon (`horizon.fall`).
  - Renamed to Gravity. The landing (`apps/lab/src/Home.tsx`) is a live ray-traced black hole
    with every lab orbiting it, linked by the equations they share. Each lab shows an engine fact.
    Opening a lab is a circular view transition from the click.

## Open

- Journey, Atlas and Earth still use the first build's plots; they have no hero visual yet.
- Lab state persists in localStorage; shareable URLs for a lab's setup are not done.
- Kerr geodesics (non-equatorial orbits) are not integrated.
- No deployment is set up. Production will be gravity.rakshak.dev, served over HTTPS only.

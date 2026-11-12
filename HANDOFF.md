# Handoff

State on 2026-11-12. The first build is d20434d and the visual upgrade is e09d2b3; the Earth, Journeys and Atlas heroes are uncommitted.

## Done

- gravity-core: special relativity, exact Schwarzschild clocks and nested 1PN budgets, Earth clocks on
  the geoid and ellipsoid, Kerr properties and rates (near-extremal safe), Schwarzschild geodesics
  (Dormand–Prince), light deflection, FLRW cosmology, a body catalogue and worked scenarios.
- The JSON protocol with batching, the wasm bridge, the CLI and the Web Worker client.
- Eight labs, all checked in the browser with readouts matched against published values: GPS
  +38.6 µs/day, Hafele–Keating eastward −52.8 ns predicted (−59 ± 10 measured), Planck 2018 ages and
  distances at z = 1, Miller's planet spin.
- Visual upgrade (e09d2b3):
  - Black-hole observatory: GPU ray tracer of the exact Kerr geometry and the Ellis wormhole,
    with orbit, dive and wormhole scenes.
  - Speed lab flight: aberration, Doppler shift and searchlight effect.
  - Frontiers lab: Alcubierre warp and its time machine, the Ellis wormhole, Hawking and Unruh
    temperatures, the inspiral chirp, and PPN tests of GR against Brans–Dicke.
  - Cosmos light-cone diagram (`cosmo.lightcone`): proper, comoving and conformal views.
  - Event horizon lab: a rain observer falls through a Schwarzschild horizon (`horizon.fall`).
  - Renamed to Gravity. The landing (`apps/lab/src/Home.tsx`, uncommitted redesign) is a calm map:
    each lab is a node with its own small live picture (`apps/lab/src/glyphs.ts`), joined by thin
    links labelled with the mathematics they share. Hovering shows the lab's equation and one engine
    fact with its tag. Opening a lab is a circular view transition from the click. `App.tsx` polls
    with timers inside the transition (frames never fire there) and renders already-loaded labs
    without `lazy`, so nothing suspends: the freeze on opening a lab went from ~4 s to under 80 ms.
- Earth & GPS hero (`apps/lab/src/labs/earth/Constellation.tsx`, uncommitted): the 24-satellite GPS
  constellation to scale around a sunlit, turning Earth in time-lapse, with signals to a receiver at
  40° N and the ISS. The HUD multiplies the engine's `earth.orbit` rates by simulated time.
- Journeys hero (`apps/lab/src/labs/journey/Voyage.tsx`, uncommitted): the ship flies the engine's
  `sr.rocket` worldline from Earth to the destination, to scale. Light pulses leave Earth every Earth
  interval and the ship every ship interval, all at c, so Doppler bunching and the age gap are visible.
  Worldline helpers moved to `labs/journey/track.ts`.
- Atlas hero (`apps/lab/src/labs/atlas/Ladder.tsx`, uncommitted): every engine scenario is a labelled
  point on a vertical log ladder of |ln dτ/dt|, with Earth and motion on one side and the universe on
  the other on wide screens, and one column on narrow ones. The chosen one runs as a clock beside its
  reference in time-lapse at the engine's rate. Small effects show as a gap of t·offset, and
  large ones as the clock's own elapsed time. Hover or tap a light, or step through the clocks by size.

## Open

- Lab state persists in localStorage; shareable URLs for a lab's setup are not done.
- Kerr geodesics (non-equatorial orbits) are not integrated.
- No deployment is set up. Production will be gravity.rakshak.dev, served over HTTPS only.

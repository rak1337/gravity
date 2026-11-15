// The wider picture under every lab's explanation: worked examples, cause and effect, what it
// changes in the world, and the papers it rests on. Shared by every scene of a world.
// Prose only: no number here is an engine result, and measured values are attributed to their source.

import type { ReactNode } from 'react'

interface Source {
  who: string
  year: number
  title: string
  where: string
  /** A DOI, or a full URL when there is no DOI. */
  doi?: string
  url?: string
}

interface Notes {
  examples: { title: string; body: ReactNode }[]
  effects: [cause: ReactNode, effect: ReactNode][]
  world: ReactNode[]
  sources: Source[]
}

const S = {
  einstein1905: { who: 'Einstein, A.', year: 1905, title: 'Zur Elektrodynamik bewegter Körper', where: 'Annalen der Physik 17, 891–921', doi: '10.1002/andp.19053221004' },
  einstein1911: { who: 'Einstein, A.', year: 1911, title: 'Über den Einfluß der Schwerkraft auf die Ausbreitung des Lichtes', where: 'Annalen der Physik 35, 898–908', doi: '10.1002/andp.19113401005' },
  rossi: { who: 'Rossi, B. and Hall, D. B.', year: 1941, title: 'Variation of the rate of decay of mesotrons with momentum', where: 'Physical Review 59, 223', doi: '10.1103/PhysRev.59.223' },
  ives: { who: 'Ives, H. E. and Stilwell, G. R.', year: 1938, title: 'An experimental study of the rate of a moving atomic clock', where: 'Journal of the Optical Society of America 28, 215', doi: '10.1364/JOSA.28.000215' },
  bailey: { who: 'Bailey, J. et al.', year: 1977, title: 'Measurements of relativistic time dilatation for positive and negative muons in a circular orbit', where: 'Nature 268, 301–305', doi: '10.1038/268301a0' },
  chou: { who: 'Chou, C. W., Hume, D. B., Rosenband, T. and Wineland, D. J.', year: 2010, title: 'Optical clocks and relativity', where: 'Science 329, 1630–1633', doi: '10.1126/science.1192720' },
  bradley: { who: 'Bradley, J.', year: 1727, title: 'An account of a new discovered motion of the fix’d stars', where: 'Philosophical Transactions of the Royal Society 35, 637–661', doi: '10.1098/rstl.1727.0064' },
  terrell: { who: 'Terrell, J.', year: 1959, title: 'Invisibility of the Lorentz contraction', where: 'Physical Review 116, 1041', doi: '10.1103/PhysRev.116.1041' },
  penrose1959: { who: 'Penrose, R.', year: 1959, title: 'The apparent shape of a relativistically moving sphere', where: 'Proceedings of the Cambridge Philosophical Society 55, 137', doi: '10.1017/S0305004100033776' },
  hk1: { who: 'Hafele, J. C. and Keating, R. E.', year: 1972, title: 'Around-the-world atomic clocks: predicted relativistic time gains', where: 'Science 177, 166–168', doi: '10.1126/science.177.4044.166' },
  hk2: { who: 'Hafele, J. C. and Keating, R. E.', year: 1972, title: 'Around-the-world atomic clocks: observed relativistic time gains', where: 'Science 177, 168–170', doi: '10.1126/science.177.4044.168' },
  langevin: { who: 'Langevin, P.', year: 1911, title: 'L’évolution de l’espace et du temps', where: 'Scientia 10, 31–54' },
  ashby: { who: 'Ashby, N.', year: 2003, title: 'Relativity in the Global Positioning System', where: 'Living Reviews in Relativity 6, 1', doi: '10.12942/lrr-2003-1' },
  pound: { who: 'Pound, R. V. and Rebka, G. A.', year: 1960, title: 'Apparent weight of photons', where: 'Physical Review Letters 4, 337', doi: '10.1103/PhysRevLett.4.337' },
  vessot: { who: 'Vessot, R. F. C. et al.', year: 1980, title: 'Test of relativistic gravitation with a space-borne hydrogen maser', where: 'Physical Review Letters 45, 2081', doi: '10.1103/PhysRevLett.45.2081' },
  delva: { who: 'Delva, P. et al.', year: 2018, title: 'Gravitational redshift test using eccentric Galileo satellites', where: 'Physical Review Letters 121, 231101', doi: '10.1103/PhysRevLett.121.231101' },
  bothwell: { who: 'Bothwell, T. et al.', year: 2022, title: 'Resolving the gravitational redshift across a millimetre-scale atomic sample', where: 'Nature 602, 420–424', doi: '10.1038/s41586-021-04349-7' },
  takamoto: { who: 'Takamoto, M. et al.', year: 2020, title: 'Test of general relativity by a pair of transportable optical lattice clocks', where: 'Nature Photonics 14, 411–415', doi: '10.1038/s41566-020-0619-8' },
  grotti: { who: 'Grotti, J. et al.', year: 2018, title: 'Geodesy and metrology with a transportable optical clock', where: 'Nature Physics 14, 437–441', doi: '10.1038/s41567-017-0042-3' },
  lewisBrewer: { who: 'Lewis, G. F. and Brewer, B. J.', year: 2023, title: 'Detection of the cosmological time dilation of high-redshift quasars', where: 'Nature Astronomy 7, 1265–1269', doi: '10.1038/s41550-023-02029-2' },
  adams: { who: 'Adams, W. S.', year: 1925, title: 'The relativity displacement of the spectral lines in the companion of Sirius', where: 'Proceedings of the National Academy of Sciences 11, 382–387', doi: '10.1073/pnas.11.7.382' },
  schwarzschild: { who: 'Schwarzschild, K.', year: 1916, title: 'Über das Gravitationsfeld eines Massenpunktes nach der Einsteinschen Theorie', where: 'Sitzungsberichte der Königlich Preußischen Akademie der Wissenschaften, 189–196; English translation arXiv:physics/9905030', url: 'https://arxiv.org/abs/physics/9905030' },
  shapiro: { who: 'Shapiro, I. I.', year: 1964, title: 'Fourth test of general relativity', where: 'Physical Review Letters 13, 789', doi: '10.1103/PhysRevLett.13.789' },
  gravityS2: { who: 'GRAVITY Collaboration', year: 2018, title: 'Detection of the gravitational redshift in the orbit of the star S2 near the Galactic centre massive black hole', where: 'Astronomy & Astrophysics 615, L15', doi: '10.1051/0004-6361/201833718' },
  kerr: { who: 'Kerr, R. P.', year: 1963, title: 'Gravitational field of a spinning mass as an example of algebraically special metrics', where: 'Physical Review Letters 11, 237', doi: '10.1103/PhysRevLett.11.237' },
  bpt: { who: 'Bardeen, J. M., Press, W. H. and Teukolsky, S. A.', year: 1972, title: 'Rotating black holes: locally nonrotating frames, energy extraction, and scalar synchrotron radiation', where: 'The Astrophysical Journal 178, 347', doi: '10.1086/151796' },
  novikov: { who: 'Novikov, I. D. and Thorne, K. S.', year: 1973, title: 'Astrophysics of black holes', where: 'In Black Holes (Les Astres Occlus), eds. DeWitt and DeWitt, Gordon and Breach, 343–450' },
  thorne1974: { who: 'Thorne, K. S.', year: 1974, title: 'Disk-accretion onto a black hole. II. Evolution of the hole', where: 'The Astrophysical Journal 191, 507', doi: '10.1086/152991' },
  luminet: { who: 'Luminet, J.-P.', year: 1979, title: 'Image of a spherical black hole with thin accretion disk', where: 'Astronomy & Astrophysics 75, 228–235', url: 'https://ui.adsabs.harvard.edu/abs/1979A%26A....75..228L' },
  eht2019: { who: 'Event Horizon Telescope Collaboration', year: 2019, title: 'First M87 Event Horizon Telescope results. I. The shadow of the supermassive black hole', where: 'The Astrophysical Journal Letters 875, L1', doi: '10.3847/2041-8213/ab0ec7' },
  eht2022: { who: 'Event Horizon Telescope Collaboration', year: 2022, title: 'First Sagittarius A* Event Horizon Telescope results. I. The shadow of the supermassive black hole in the center of the Milky Way', where: 'The Astrophysical Journal Letters 930, L12', doi: '10.3847/2041-8213/ac6674' },
  johnson: { who: 'Johnson, M. D. et al.', year: 2020, title: 'Universal interferometric signatures of a black hole’s photon ring', where: 'Science Advances 6, eaaz1310', doi: '10.1126/sciadv.aaz1310' },
  james: { who: 'James, O., von Tunzelmann, E., Franklin, P. and Thorne, K. S.', year: 2015, title: 'Gravitational lensing by spinning black holes in astrophysics, and in the movie Interstellar', where: 'Classical and Quantum Gravity 32, 065001', doi: '10.1088/0264-9381/32/6/065001' },
  poisson: { who: 'Poisson, E. and Israel, W.', year: 1990, title: 'Internal structure of black holes', where: 'Physical Review D 41, 1796', doi: '10.1103/PhysRevD.41.1796' },
  oppenheimer: { who: 'Oppenheimer, J. R. and Snyder, H.', year: 1939, title: 'On continued gravitational contraction', where: 'Physical Review 56, 455', doi: '10.1103/PhysRev.56.455' },
  finkelstein: { who: 'Finkelstein, D.', year: 1958, title: 'Past-future asymmetry of the gravitational field of a point particle', where: 'Physical Review 110, 965', doi: '10.1103/PhysRev.110.965' },
  kruskal: { who: 'Kruskal, M. D.', year: 1960, title: 'Maximal extension of Schwarzschild metric', where: 'Physical Review 119, 1743', doi: '10.1103/PhysRev.119.1743' },
  penrose1965: { who: 'Penrose, R.', year: 1965, title: 'Gravitational collapse and space-time singularities', where: 'Physical Review Letters 14, 57', doi: '10.1103/PhysRevLett.14.57' },
  river: { who: 'Hamilton, A. J. S. and Lisle, J. P.', year: 2008, title: 'The river model of black holes', where: 'American Journal of Physics 76, 519', doi: '10.1119/1.2830526' },
  lewisKwan: { who: 'Lewis, G. F. and Kwan, J.', year: 2007, title: 'No way back: maximizing survival time below the Schwarzschild event horizon', where: 'Publications of the Astronomical Society of Australia 24, 46–52', doi: '10.1071/AS07012' },
  hawking1975: { who: 'Hawking, S. W.', year: 1975, title: 'Particle creation by black holes', where: 'Communications in Mathematical Physics 43, 199–220', doi: '10.1007/BF02345020' },
  hawking1974: { who: 'Hawking, S. W.', year: 1974, title: 'Black hole explosions?', where: 'Nature 248, 30–31', doi: '10.1038/248030a0' },
  hubble: { who: 'Hubble, E.', year: 1929, title: 'A relation between distance and radial velocity among extra-galactic nebulae', where: 'Proceedings of the National Academy of Sciences 15, 168–173', doi: '10.1073/pnas.15.3.168' },
  leibundgut: { who: 'Leibundgut, B. et al.', year: 1996, title: 'Time dilation in the light curve of the distant type Ia supernova SN 1995K', where: 'The Astrophysical Journal Letters 466, L21', doi: '10.1086/310164' },
  goldhaber: { who: 'Goldhaber, G. et al.', year: 2001, title: 'Timescale stretch parameterization of type Ia supernova B-band light curves', where: 'The Astrophysical Journal 558, 359', doi: '10.1086/322460' },
  riess: { who: 'Riess, A. G. et al.', year: 1998, title: 'Observational evidence from supernovae for an accelerating universe and a cosmological constant', where: 'The Astronomical Journal 116, 1009', doi: '10.1086/300499' },
  perlmutter: { who: 'Perlmutter, S. et al.', year: 1999, title: 'Measurements of Ω and Λ from 42 high-redshift supernovae', where: 'The Astrophysical Journal 517, 565', doi: '10.1086/307221' },
  penzias: { who: 'Penzias, A. A. and Wilson, R. W.', year: 1965, title: 'A measurement of excess antenna temperature at 4080 Mc/s', where: 'The Astrophysical Journal 142, 419', doi: '10.1086/148307' },
  alcubierre: { who: 'Alcubierre, M.', year: 1994, title: 'The warp drive: hyper-fast travel within general relativity', where: 'Classical and Quantum Gravity 11, L73', doi: '10.1088/0264-9381/11/5/001' },
  pfenning: { who: 'Pfenning, M. J. and Ford, L. H.', year: 1997, title: 'The unphysical nature of “warp drive”', where: 'Classical and Quantum Gravity 14, 1743', doi: '10.1088/0264-9381/14/7/011' },
  morris: { who: 'Morris, M. S. and Thorne, K. S.', year: 1988, title: 'Wormholes in spacetime and their use for interstellar travel: a tool for teaching general relativity', where: 'American Journal of Physics 56, 395', doi: '10.1119/1.15620' },
  ligo: { who: 'LIGO Scientific Collaboration and Virgo Collaboration', year: 2016, title: 'Observation of gravitational waves from a binary black hole merger', where: 'Physical Review Letters 116, 061102', doi: '10.1103/PhysRevLett.116.061102' },
  bertotti: { who: 'Bertotti, B., Iess, L. and Tortora, P.', year: 2003, title: 'A test of general relativity using radio links with the Cassini spacecraft', where: 'Nature 425, 374–376', doi: '10.1038/nature01997' },
  will: { who: 'Will, C. M.', year: 2014, title: 'The confrontation between general relativity and experiment', where: 'Living Reviews in Relativity 17, 4', doi: '10.12942/lrr-2014-4' },
  steinhauer: { who: 'Steinhauer, J.', year: 2016, title: 'Observation of quantum Hawking radiation and its entanglement in an analogue black hole', where: 'Nature Physics 12, 959–965', doi: '10.1038/nphys3863' },
} satisfies Record<string, Source>

const NOTES: Record<string, Notes> = {
  speed: {
    examples: [
      {
        title: 'Muons that should not reach the ground',
        body: (
          <>
            Cosmic rays make muons high in the atmosphere. At rest they decay far too quickly to cross that much air, yet detectors at sea level catch
            them in large numbers. Their clocks run slow in our frame; in theirs, the atmosphere is contracted. Rossi and Hall (1941) measured how the
            surviving fraction depends on momentum.
          </>
        ),
      },
      {
        title: 'Clocks in a storage ring',
        body: (
          <>
            At CERN, muons circling a storage ring near the speed of light lived longer by exactly the factor γ, even under enormous centripetal
            acceleration (Bailey et al. 1977). Acceleration does not set the rate; speed does.
          </>
        ),
      },
      {
        title: 'A bench-top clock on a cart',
        body: (
          <>
            Chou and colleagues (2010) moved one aluminium-ion clock at walking pace relative to another and saw it fall behind. Time dilation is not
            only for spaceships: it is measurable at the speed of a bicycle.
          </>
        ),
      },
    ],
    effects: [
      ['You move faster relative to a clock', 'Its ticks, and yours as it sees them, stretch by γ'],
      ['γ grows', 'Unstable particles live longer, so accelerators and cosmic rays deliver them further'],
      ['Light reaches you from a moving frame', 'Directions crowd towards the motion and the forward sky brightens and blues'],
      ['You add two speeds near c', 'The result stays below c, because each observer’s clocks and rulers differ'],
    ],
    world: [
      <>Particle accelerators are designed around time dilation: the beams of short-lived particles at the LHC and in proposed muon colliders only survive because their clocks run slow in the lab.</>,
      <>Satellite navigation corrects for the speed of every satellite. Without it, positions would drift by kilometres a day (Ashby 2003).</>,
      <>Starlight aberration was the first measurement of Earth’s motion through space (Bradley 1727); spacecraft star trackers still correct for it.</>,
    ],
    sources: [S.einstein1905, S.bradley, S.ives, S.rossi, S.terrell, S.penrose1959, S.bailey, S.chou],
  },
  journey: {
    examples: [
      {
        title: 'Atomic clocks flown round the world',
        body: (
          <>
            Hafele and Keating (1972) flew caesium clocks on airliners east and west. Compared with the clock at the US Naval Observatory, the eastbound
            clocks lost time and the westbound ones gained it, matching the sum of the speed and height effects.
          </>
        ),
      },
      {
        title: 'The twin in orbit',
        body: (
          <>
            Every astronaut on the International Space Station comes home very slightly younger than if they had stayed: there, the orbital speed beats
            the height. Earth &amp; GPS shows the same competition for any orbit.
          </>
        ),
      },
      {
        title: 'Muons that come back',
        body: <>The CERN storage-ring muons are a twin paradox run millions of times: they leave a point, go round, return, and have aged less (Bailey et al. 1977).</>,
      },
    ],
    effects: [
      ['The traveller turns round', 'Their notion of “now” at home swings forward, which is where the missing years go'],
      ['The trip is longer or faster', 'The age gap grows; the traveller always ages less, never more'],
      ['Both twins see each other’s clock run slow while coasting', 'There is no contradiction, because only one of them changes frames'],
      ['You thrust at a steady 1 g', 'Your own time to cross the galaxy grows only logarithmically with distance'],
    ],
    world: [
      <>Mission planners for any future relativistic probe would have to budget for the probe’s clock and the ground’s disagreeing.</>,
      <>The twin paradox is how relativity is checked against intuition: Langevin (1911) introduced the travelling observer to show that the effect is real and asymmetric, not a trick of perspective.</>,
    ],
    sources: [S.einstein1905, S.langevin, S.hk1, S.hk2, S.bailey],
  },
  earth: {
    examples: [
      {
        title: 'GPS',
        body: (
          <>
            Each GPS satellite clock runs fast from being higher in Earth’s well and slow from its speed, and the height wins. The clocks are tuned
            before launch so that they tick at the right rate once in orbit, and receivers apply a further correction for the slightly eccentric orbits
            (Ashby 2003).
          </>
        ),
      },
      {
        title: 'Galileo satellites on the wrong orbits',
        body: (
          <>
            Two Galileo satellites were left on eccentric orbits by a faulty launch in 2014. Their clocks speed up and slow down as they climb and fall,
            and two teams turned the accident into one of the best tests of the gravitational redshift (Delva et al. 2018).
          </>
        ),
      },
      {
        title: 'A maser on a rocket',
        body: <>Gravity Probe A carried a hydrogen maser up to 10 000 km in 1976 and compared it with one on the ground throughout the flight (Vessot et al. 1980).</>,
      },
    ],
    effects: [
      ['A clock is lifted', 'It runs faster, because it sits higher in Earth’s gravity well'],
      ['A clock orbits faster', 'It runs slower, because of its speed'],
      ['The orbit is low', 'Speed wins: low satellites and the ISS lose time against the ground'],
      ['The orbit is high', 'Height wins: GPS clocks gain time against the ground'],
      ['A receiver ignores relativity', 'Its position error grows every hour, because ranging is timing at the speed of light'],
    ],
    world: [
      <>Every phone that shows your position relies on these corrections. So do the time signals that synchronise power grids, mobile networks and financial exchanges.</>,
      <>International Atomic Time is averaged from clocks across the world, each corrected for its height above the geoid.</>,
    ],
    sources: [S.pound, S.hk2, S.vessot, S.ashby, S.delva],
  },
  atlas: {
    examples: [
      {
        title: 'Lifting a clock by a third of a metre',
        body: <>Chou and colleagues (2010) raised one optical clock a little over 30 cm above another and saw it run faster. Your head ages faster than your feet.</>,
      },
      {
        title: 'A millimetre of height',
        body: <>Bothwell and colleagues (2022) measured the redshift across a single cloud of strontium atoms a millimetre tall.</>,
      },
      {
        title: 'Clocks up a tower',
        body: <>Takamoto and colleagues (2020) put transportable optical clocks at the bottom and top of the Tokyo Skytree and read the tower’s height from their rates.</>,
      },
      {
        title: 'Quasars in slow motion',
        body: <>The flickering of distant quasars is slowed by the expansion of the universe by exactly the factor 1 + z (Lewis and Brewer 2023), the top of this ladder.</>,
      },
    ],
    effects: [
      ['You go deeper in any gravity well', 'Your clock runs slower against one far away'],
      ['You move faster', 'Your clock runs slower against one at rest'],
      ['Light crosses an expanding universe', 'Everything at the source appears slowed by 1 + z'],
      ['Clocks become more precise', 'Smaller height differences become visible, until a clock is also a gravity sensor'],
    ],
    world: [
      <>Optical clocks are now precise enough to measure height differences of centimetres. That is chronometric geodesy: mapping the shape of Earth’s gravity by comparing clocks (Grotti et al. 2018).</>,
      <>The definition of the second will likely move to optical clocks, and their comparison across continents must correct for every rung of this ladder.</>,
    ],
    sources: [S.pound, S.chou, S.grotti, S.takamoto, S.bothwell, S.lewisBrewer],
  },
  gravity: {
    examples: [
      {
        title: 'Light climbing a tower',
        body: <>Pound and Rebka (1960) sent gamma rays up and down a tower at Harvard and found them shifted in frequency by the height, the first lab test of the gravitational redshift.</>,
      },
      {
        title: 'A white dwarf’s heavy light',
        body: <>Adams (1925) measured light from Sirius B, a white dwarf, arriving redder than its spectral lines at rest: a clock deep in a far stronger well than the Sun’s.</>,
      },
      {
        title: 'A star round the Milky Way’s black hole',
        body: <>When the star S2 swung closest to Sgr A* in 2018, its light arrived redshifted by both its speed and its depth in the hole’s well, as general relativity predicts (GRAVITY Collaboration 2018).</>,
      },
      {
        title: 'Radar echoes from Venus',
        body: <>Shapiro (1964) predicted that radar passing the Sun would be delayed by its well. The delay was measured, and Cassini later pinned it down to a few parts in a hundred thousand (Bertotti et al. 2003).</>,
      },
    ],
    effects: [
      ['A mass is more compact', 'Its well is deeper at the surface, and clocks there run slower'],
      ['Light climbs out of a well', 'It arrives redder, because the clock that made it ran slow'],
      ['The well gets deep enough', 'At r = 2M the redshift of a resting clock becomes infinite: a horizon'],
      ['Clocks run at different rates at different heights', 'Things fall: in general relativity, that gradient is gravity'],
    ],
    world: [
      <>Neutron-star and white-dwarf spectra are read through their redshift, which tells astronomers how compact those stars are.</>,
      <>Deep-space navigation includes the delay of radio signals passing the Sun.</>,
    ],
    sources: [S.einstein1911, S.schwarzschild, S.adams, S.pound, S.shapiro, S.vessot, S.bertotti, S.gravityS2],
  },
  hole: {
    examples: [
      {
        title: 'The first images',
        body: <>The Event Horizon Telescope imaged the ring around M87* (2019) and then Sgr A* (2022). Both rings match the shadow size general relativity predicts for their masses.</>,
      },
      {
        title: 'The first picture, drawn by hand',
        body: <>Luminet (1979) computed and drew by hand what a thin disk round a black hole would look like, with the far side lifted over the top. The images in this lab, and the EHT’s, share that shape.</>,
      },
      {
        title: 'A film’s black hole',
        body: <>The black hole in Interstellar was rendered from the Kerr geometry, and the work produced a paper on lensing by spinning holes (James et al. 2015).</>,
      },
    ],
    effects: [
      ['The hole spins faster', 'The innermost stable orbit moves in, so gas falls further and shines more before it plunges'],
      ['Gas shines more efficiently', 'Quasars can outshine their galaxies, and their radiation and jets shape how those galaxies grow'],
      ['The disk sends light into the hole', 'Spin-up stalls a little short of the maximum (Thorne 1974)'],
      ['Light passes close to the photon orbit', 'It circles before escaping, making nested rings inside the image'],
    ],
    world: [
      <>Spinning holes may power the jets of radio galaxies by tapping their rotational energy, as the Penrose process first showed was possible.</>,
      <>Measuring the photon ring’s subrings from space would test the Kerr geometry directly (Johnson et al. 2020).</>,
    ],
    sources: [S.kerr, S.bpt, S.novikov, S.thorne1974, S.luminet, S.poisson, S.eht2019, S.eht2022, S.johnson, S.james],
  },
  horizon: {
    examples: [
      {
        title: 'Collapse to a black hole',
        body: <>Oppenheimer and Snyder (1939) showed that a dust star collapses through its horizon in a finite time on its own clocks, while a distant observer sees it freeze and fade: the two stories in this lab.</>,
      },
      {
        title: 'The horizon is not a wall',
        body: <>Finkelstein (1958) found coordinates in which the horizon is smooth, a one-way surface rather than a singularity. Kruskal (1960) extended them to the whole eternal hole, with its white hole and second universe.</>,
      },
      {
        title: 'Trying to stay alive inside',
        body: <>Lewis and Kwan (2007) worked out how a rocket inside the horizon should burn to live longest. The best strategy is to stop firing and fall freely.</>,
      },
    ],
    effects: [
      ['You cross the horizon', 'Nothing local changes, but every future direction now leads to smaller r'],
      ['The hole is heavier', 'Tides at the horizon are weaker, so you can cross a big hole intact'],
      ['A beacon nears the horizon', 'Its light is redshifted exponentially in the observer’s time and the image fades'],
      ['Space flows in faster than light can swim', 'Light aimed outward is swept inward: that is the horizon'],
      ['Matter collapses far enough', 'A singularity must form, whatever the details (Penrose 1965)'],
    ],
    world: [
      <>Penrose’s singularity theorem, the 2020 Nobel Prize, says general relativity predicts its own breakdown inside every black hole.</>,
      <>The same exponential stretching of light at the horizon underlies Hawking radiation and the black hole information problem.</>,
    ],
    sources: [S.schwarzschild, S.oppenheimer, S.finkelstein, S.kruskal, S.penrose1965, S.hawking1975, S.lewisKwan, S.river],
  },
  cosmos: {
    examples: [
      {
        title: 'Supernovae that fade slowly',
        body: <>A type Ia supernova far away brightens and fades more slowly than a nearby one, by exactly 1 + z (Leibundgut et al. 1996; Goldhaber et al. 2001).</>,
      },
      {
        title: 'Quasars in slow motion',
        body: <>Lewis and Brewer (2023) found the same stretch in quasars back to when the universe was a tenth of its present age.</>,
      },
      {
        title: 'The oldest light',
        body: <>The cosmic microwave background left as visible and infrared light, and the expansion has stretched it to microwaves (Penzias and Wilson 1965).</>,
      },
    ],
    effects: [
      ['Space expands while light travels', 'Its wavelength, and every interval it carries, stretches by 1 + z'],
      ['A source is further away', 'Its light is older and more stretched'],
      ['Distant supernovae look fainter than expected', 'The expansion is accelerating (Riess et al. 1998; Perlmutter et al. 1999)'],
    ],
    world: [
      <>Time dilation in supernova light curves is one of the cleanest checks that redshift is expansion, not light getting tired along the way.</>,
      <>Every galaxy survey corrects observed durations, rates and luminosities for this stretch.</>,
    ],
    sources: [S.hubble, S.penzias, S.leibundgut, S.riess, S.perlmutter, S.goldhaber, S.lewisBrewer],
  },
  frontiers: {
    examples: [
      {
        title: 'Hearing two black holes merge',
        body: <>LIGO’s first detection, GW150914, was the chirp of two black holes spiralling together, the wave stretching the detector’s arms by far less than a proton’s width (LIGO and Virgo 2016).</>,
      },
      {
        title: 'Hawking radiation in a lab',
        body: <>A real hole’s Hawking glow is too faint to see, so Steinhauer (2016) made a sonic horizon in a flowing Bose–Einstein condensate and saw its analogue.</>,
      },
      {
        title: 'Cassini and the bending of light',
        body: <>Radio links to Cassini passing behind the Sun measured the bending parameter γ to agree with general relativity to a few parts in a hundred thousand (Bertotti et al. 2003).</>,
      },
    ],
    effects: [
      ['A warp bubble is built', 'It needs negative energy, in amounts no known physics allows (Pfenning and Ford 1997)'],
      ['A wormhole is held open', 'It too needs exotic matter at its throat (Morris and Thorne 1988)'],
      ['A black hole is smaller', 'It is hotter and evaporates faster'],
      ['Two compact objects orbit', 'They radiate gravitational waves, spiral in and chirp up in frequency'],
    ],
    world: [
      <>Gravitational-wave astronomy now catalogues mergers, weighs neutron stars and measured the speed of gravity against light.</>,
      <>Every alternative theory of gravity has to fit inside the bounds of solar-system and lab tests (Will 2014).</>,
    ],
    sources: [S.hawking1974, S.morris, S.alcubierre, S.pfenning, S.bertotti, S.will, S.ligo, S.steinhauer],
  },
}

const link = (s: Source) => (s.doi ? `https://doi.org/${s.doi}` : s.url)

/** The shared notes at the foot of a world's explanation. */
export function WorldNotes({ id }: { id: string }) {
  const n = NOTES[id]
  if (!n) return null
  return (
    <div className="gx-guide-body gx-notes">
      <section>
        <h3>Examples</h3>
        {n.examples.map((e) => (
          <p key={e.title}>
            <b>{e.title}.</b> {e.body}
          </p>
        ))}
      </section>
      <section>
        <h3>Cause and effect</h3>
        <ul className="gx-effects">
          {n.effects.map(([c, e], i) => (
            <li key={i}>
              <span className="gx-cause">{c}</span>
              <span className="gx-effect">{e}</span>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h3>In the world</h3>
        {n.world.map((w, i) => (
          <p key={i}>{w}</p>
        ))}
      </section>
      <section>
        <h3>Notable work</h3>
        <ul className="gx-sources">
          {n.sources.map((s) => {
            const href = link(s)
            return (
              <li key={s.who + s.year + s.title}>
                {s.who} ({s.year}). {href ? <a href={href} target="_blank" rel="noreferrer">{s.title}</a> : <i>{s.title}</i>}. {s.where}.
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}

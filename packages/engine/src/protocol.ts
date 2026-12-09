// Typed view of the engine's JSON protocol (crates/gravity-core/src/protocol.rs).
// `kind` says how a number was obtained: exact (closed form in the stated metric),
// 1PN (first post-Newtonian, weak field) or numerical (integrated, with an error check).

export type Evidence = 'exact' | '1PN' | 'leading' | 'numerical'

export interface EngineErrorShape {
  kind: 'invalid' | 'domain' | 'budget' | 'unsupported'
  message: string
}

/** Every clock-rate answer carries these. `offset` = 1 − dτ/dt, positive when the clock runs slow. */
export interface RateInfo {
  rate: number
  ln_rate: number
  offset: number
  per_day_s: number
  per_year_s: number
  redshift: number
}

export type Speed =
  | { beta: number }
  | { speed_mps: number }
  | { gamma: number }
  | { one_minus_beta: number }
  | { rapidity: number }
  | { kinetic_over_rest: number }

export type BodyRef = { body: string } | { mass_solar: number; radius_m?: number }

export interface Body {
  id: string
  name: string
  kind: string
  gm: number
  mass_kg: number
  mass_solar: number
  radius_m: number
  rs_m: number
  horizon_m: number | null
  spin: number
  rotation_s: number
  surface_speed: number
  compactness: number
  surface: RateInfo | null
  host: string | null
  note: string
}

export interface Scenario extends RateInfo {
  id: string
  name: string
  group: string
  clock: string
  reference: string
  span_s: number
  accumulated_s: number
  model: string
  kind: Evidence
  measured: string
  cause: string
}

export interface Leg {
  hours: number
  height_m?: number
  lat_deg?: number
  speed_mps?: number
  heading_deg?: number
}

type Labelled = { model: string; kind: Evidence }

/** A galaxy: place and axes in the Milky Way's frame (ly), and the shape of its model. */
export interface GalaxyInfo {
  id: string
  name: string
  shape: 'spiral' | 'elliptical' | 'irregular'
  /** Catalogued, or drawn by the generator. */
  real: boolean
  pos: [number, number, number]
  e1: [number, number, number]
  e2: [number, number, number]
  normal: [number, number, number]
  distance_ly: number
  scale_length_ly: number
  scale_height_ly: number
  radius_ly: number
  bulge_ly: number
  bulge_boost: number
  arms: number
  pitch_deg: number
  arm_contrast: number
  r0_ly: number
  n0_per_ly3: number
  core_mass_solar: number
  core_spin: number
  /** Whether that central black hole is measured; otherwise the model assumes one. */
  core_known: boolean
  what: string
  source: string
}

export interface Ops {
  capabilities: [{}, { version: string; ops: { op: string; about: string }[] }]
  constants: [{}, { key: string; value: number; unit: string; note: string }[]]
  bodies: [{}, Body[]]
  units: [{}, { ly_m: number; year_s: number; day_s: number; c: number }]
  scenarios: [{}, Scenario[]]
  batch: [{ requests: object[] }, ({ ok: true; result: unknown } | { ok: false; error: EngineErrorShape })[]]

  'sr.kinematics': [
    Speed & { rest_energy_ev?: number },
    RateInfo &
      Labelled & {
        beta: number
        one_minus_beta: number
        speed_mps: number
        gamma: number
        gamma_minus_one: number
        rapidity: number
        momentum_over_mc: number
        energy_ev: number | null
        length_contraction: number
        doppler_approach: number
        doppler_recede: number
      },
  ]
  'sr.curve': [
    { n?: number; min_one_minus_beta?: number },
    { beta: number[]; one_minus_beta: number[]; gamma: number[]; rate: number[]; kind: Evidence },
  ]
  'sr.doppler': [
    { beta: number; n?: number },
    { theta: number[]; doppler: number[]; aberrated: number[] } & Labelled,
  ]
  'sr.compose': [{ u: number; v: number }, { result: number; galilean: number; rapidity_sum: number; kind: Evidence }]
  'sr.boost': [{ beta: number; events: [number, number][] }, { events: [number, number][]; gamma: number; kind: Evidence }]
  'sr.rocket': [
    { distance_ly: number; accel_g?: number; max_beta?: number | null; round_trip?: boolean; n?: number },
    Labelled & {
      earth_time_yr: number
      ship_time_yr: number
      difference_yr: number
      peak_beta: number
      peak_gamma: number
      one_minus_peak_beta: number
      coast_yr: number
      phases: { phase: string; ship_yr: number; earth_yr: number }[]
      t: number[]
      x: number[]
      tau: number[]
      beta: number[]
      gamma: number[]
    },
  ]
  'sr.twin': [
    Speed & { distance_ly: number },
    Labelled & {
      earth_time_yr: number
      ship_time_yr: number
      difference_yr: number
      beta: number
      gamma: number
      simultaneity_jump_yr: number
      signals_out: number
      signals_back: number
    },
  ]

  'clock.rate': [
    BodyRef & {
      r_m?: number
      altitude_m?: number
      r_over_rs?: number
      motion?: 'static' | 'circular' | 'moving' | 'freefall'
      speed_mps?: number
    },
    RateInfo &
      Labelled & {
        body: string
        r_m: number
        rs_m: number
        r_over_rs: number
        local_beta: number
        gravity_only: RateInfo
        weak_field_estimate: number
        escape_beta: number
        g_local: number
      },
  ]
  'clock.profile': [
    BodyRef & { from_r_over_rs?: number; to_r_over_rs?: number; n?: number },
    {
      r_over_rs: number[]
      static: number[]
      circular: number[]
      static_offset: number[]
      circular_offset: number[]
      rs_m: number
      kind: Evidence
    },
  ]
  'clock.nested': [
    { body?: string; altitude_m?: number; speed_mps?: number; no_hosts?: boolean },
    RateInfo & Labelled & { terms: { label: string; value: number }[] },
  ]
  'clock.compare': [{ a: object; b: object }, RateInfo & { a: Ops['clock.rate'][1]; b: Ops['clock.rate'][1]; kind: Evidence }]

  'earth.clock': [
    { lat_deg?: number; height_m?: number; east_mps?: number; north_mps?: number; surface?: 'geoid' | 'ellipsoid' },
    RateInfo &
      Labelled & {
        gravity: number
        motion: number
        potential: number
        speed_inertial: number
        normal_gravity: number
        reference: string
      },
  ]
  'earth.height_profile': [
    { lat_deg?: number; max_height_m?: number; n?: number },
    { height_m: number[]; offset: number[]; linear: number[]; kind: Evidence },
  ]
  'earth.orbit': [
    { a_m?: number; altitude_m?: number; e?: number },
    RateInfo &
      Labelled & {
        gravity: number
        motion: number
        periodic_amplitude_s: number
        period_s: number
        speed_mps: number
        reference: string
      },
  ]
  'earth.altitude_sweep': [
    { from_altitude_m?: number; to_altitude_m?: number; n?: number },
    { altitude_m: number[]; total: number[]; gravity: number[]; motion: number[]; crossover_altitude_m: number; kind: Evidence },
  ]
  'earth.trip': [
    { legs: Leg[]; home_lat_deg?: number; home_height_m?: number },
    Labelled & {
      total_s: number
      gravity_s: number
      motion_s: number
      legs: { total_s: number; gravity_s: number; motion_s: number }[]
    },
  ]

  'kerr.properties': [
    ({ spin: number } | { one_minus_spin: number; spin_sign?: number }) & { n?: number },
    {
      spin: number
      one_minus_spin: number
      horizon_outer: number
      horizon_inner: number
      ergosphere_equator: number
      isco_prograde: number
      isco_retrograde: number
      photon_prograde: number
      photon_retrograde: number
      isco_rate_prograde: RateInfo
      isco_rate_retrograde: RateInfo
      horizon_omega: number
      ergo_shape: number[]
      r: number[]
      zamo: number[]
      static: number[]
      prograde: number[]
      retrograde: number[]
      frame_dragging: number[]
      units: string
      kind: Evidence
    },
  ]
  'kerr.rate': [
    ({ spin: number } | { one_minus_spin: number }) & {
      r: number
      theta_deg?: number
      observer?: 'prograde' | 'retrograde' | 'zamo' | 'static'
    },
    RateInfo & { frame_dragging: number; kind: Evidence },
  ]
  'kerr.solve': [
    { rate: number } | { hours_per_years: number },
    Labelled & { one_minus_spin: number; isco: number; rate: number; years_per_hour: number },
  ]

  'kerr.shadow': [
    ({ spin: number } | { one_minus_spin: number; spin_sign?: number }) & {
      inclination_deg?: number
      n?: number
    },
    Labelled & {
      spin: number
      inclination_deg: number
      alpha: number[]
      beta: number[]
      width: number
      height: number
      shift: number
      area_diameter: number
      schwarzschild_diameter: number
      targets: {
        name: string
        mass_solar: number
        distance_m: number
        theta_g_uas: number
        predicted_uas: number
        eht_ring_uas: number
        eht_error_uas: number
      }[]
      units: string
    },
  ]
  /** Novikov–Thorne thin disk. Flux in Ṁ/M² per face, gas frame; `temperature_rel` = (F/F_peak)^¼. */
  'kerr.disk': [
    ({ spin: number } | { one_minus_spin: number; spin_sign?: number }) & {
      r_out?: number
      n?: number
      mass_solar?: number
      eddington?: number
    },
    Labelled & {
      spin: number
      r_in: number
      efficiency: number
      r: number[]
      flux: number[]
      temperature_rel: number[]
      r_peak: number
      flux_peak: number
      r_half: number
      mass_solar: number
      eddington: number
      luminosity_w: number
      mdot_kg_s: number
      t_peak_k: number
      peak_photon_kev: number
      units: string
    },
  ]
  'kerr.infall': [
    ({ spin: number } | { one_minus_spin: number; spin_sign?: number }) & {
      r_start?: number
      n?: number
      mass_solar?: number
    },
    Labelled & {
      spin: number
      r_start: number
      r: number[]
      tau: number[]
      t: number[]
      phi: number[]
      rate: number[]
      v_zamo: number[]
      tau_to_horizon: number
      tau_to_inner_horizon: number
      tau_to_singularity: number
      horizon_outer: number
      horizon_inner: number
      mass_solar: number
      time_unit_s: number
      units: string
    },
  ]

  /**
   * Equatorial Kerr geodesics in ingoing Kerr coordinates, launched in the local ZAMO frame
   * and followed through the outer horizon to the inner one. Positions are Kerr–Schild
   * x + iy = (r + ia)e^{iφ̃}. `zamo_energy` is null inside the horizon.
   */
  'kerr.rays': [
    ({ spin: number } | { one_minus_spin: number; spin_sign?: number }) & {
      /** [x, y, direction in degrees from +x] per ray, up to 64. */
      rays: [number, number, number][]
      body?: 'light' | 'matter'
      /** Launch speed for matter, fraction of c, measured by the local ZAMO. */
      speed?: number
      n?: number
      r_escape?: number
      max_lambda?: number
      mass_solar?: number
    },
    Labelled & {
      spin: number
      body: 'light' | 'matter'
      horizon_outer: number
      horizon_inner: number
      horizon_radius_drawn: number
      inner_radius_drawn: number
      rays: {
        fate: 'escaped' | 'inner_horizon' | 'singularity' | 'orbiting'
        x: number[]
        y: number[]
        r: number[]
        lambda: number[]
        zamo_energy: (number | null)[]
        horizon_index: number | null
        lambda_horizon: number | null
        turns: number
        energy: number
        ang_mom: number
      }[]
      max_constraint_error: number
      mass_solar: number
      time_unit_s: number
      units: string
    },
  ]

  /** Rain-frame fall through the Schwarzschild horizon. `t` is null inside the horizon. */
  'horizon.fall': [
    { r_start?: number; r_end?: number; n?: number; mass_solar?: number; body_m?: number },
    Labelled & {
      r_start: number
      r: number[]
      tau: number[]
      tau_left: number[]
      beta: number[]
      out_light: number[]
      in_light: number[]
      sky_up: number[]
      t: (number | null)[]
      tidal_g: number[]
      tau_to_horizon: number
      tau_horizon_to_singularity: number
      tidal_g_at_horizon: number
      r_tidal_10g: number
      r_tidal_1000g: number
      body_m: number
      mass_solar: number
      time_unit_s: number
      units: string
    },
  ]

  'horizon.beacon': [
    { r_start?: number; r_obs?: number; n?: number; mass_solar?: number },
    Labelled & {
      r_start: number
      r_obs: number
      tau: number[]
      r: number[]
      t_obs: number[]
      ln_g: number[]
      efold: number
      tau_to_horizon: number
      t_g_0p1: number | null
      t_g_1em3: number | null
      t_g_1em6: number | null
      mass_solar: number
      time_unit_s: number
      units: string
    },
  ]

  /** `xy[frame]` interleaves x, y per ray; null once the ray has reached the singularity. */
  'horizon.flash': [
    { x: number; y: number; n_rays?: number; t_max?: number; n_t?: number },
    Labelled & {
      n_rays: number
      t: number[]
      xy: (number | null)[][]
      shift: (number | null)[][]
      null_error: number
      river_r: number[]
      river_beta: number[]
      units: string
    },
  ]

  'horizon.lightcones': [
    { r_max?: number; t_max?: number; n?: number },
    Labelled & {
      starts: number[]
      outgoing: { r: number[]; t: number[] }[]
      ingoing: { r: number[]; t: number[] }[]
      rain: { r: number[]; t: number[] }[]
      grid_r: number[]
      slope_out: number[]
      slope_in: number[]
      units: string
    },
  ]

  'geodesic.schwarzschild': [
    {
      kind?: 'timelike' | 'null'
      r: number
      beta_r?: number
      beta_phi?: number
      periapsis?: number
      apoapsis?: number
      max_tau?: number
      r_max?: number
      n?: number
      tol?: number
      mass_solar?: number
    },
    Labelled & {
      energy: number
      angular_momentum: number
      fate: 'bound' | 'captured' | 'escaped' | 'budget'
      steps: number
      max_constraint_error: number
      tau: number[]
      t: number[]
      r: number[]
      phi: number[]
      precession_per_orbit: number[]
      m_seconds: number
      m_meters: number
      units: string
    },
  ]
  'lensing.deflection': [
    { from_b?: number; to_b?: number; n?: number },
    { b: number[]; alpha: number[]; weak: number[]; b_critical: number; units: string; kind: Evidence },
  ]

  'cosmo.at': [CosmoArgs & { z: number }, CosmoPoint]
  'cosmo.curve': [
    CosmoArgs & { z_max?: number; n?: number },
    {
      z: number[]
      age_gyr: number[]
      lookback_gyr: number[]
      luminosity_mpc: number[]
      comoving_mpc: number[]
      age_now_gyr: number
      kind: Evidence
    },
  ]

  /** Davis–Lineweaver diagram. Distances in Gly, times in Gyr (c = 1). */
  'cosmo.lightcone': [
    CosmoArgs & { a_max?: number; n?: number; z_marks?: number[] },
    Labelled & {
      a: number[]
      t_gyr: number[]
      /** Conformal time, Gyr; equal to the comoving particle horizon in Gly. */
      eta_gyr: number[]
      hubble_proper_gly: number[]
      hubble_comoving_gly: number[]
      particle_proper_gly: number[]
      /** Empty when the model has no event horizon. */
      event_comoving_gly: number[]
      event_proper_gly: number[]
      /** Our past light cone covers the first `cone_n` grid points, ending at a = 1. */
      cone_n: number
      cone_comoving_gly: number[]
      cone_proper_gly: number[]
      age_now_gyr: number
      eta_now_gyr: number
      eta_end_gyr: number | null
      galaxies: {
        z: number
        comoving_gly: number
        t_emit_gyr: number
        eta_emit_gyr: number
        proper_emit_gly: number
        proper_gly: number[]
      }[]
    },
  ]

  'ppn.tests': [
    { gamma?: number; beta?: number; omega_bd?: number },
    Labelled & {
      gamma: number
      beta: number
      theory: string
      deflection_arcsec: number
      shapiro_us: number
      perihelion_arcsec_cy: number
      nordtvedt_eta: number
      llr_range_m: number
      gr: { deflection_arcsec: number; shapiro_us: number; perihelion_arcsec_cy: number }
      bounds: PpnBound[]
    },
  ]
  'warp.alcubierre': [
    { v?: number; sigma?: number; n?: number; extent?: number; radius_m?: number },
    Labelled & {
      x: number[]
      rho: number[]
      /** Row-major [rho][x]. */
      york: number[]
      energy: number[]
      total_energy: number
      total_energy_error: number
      total_energy_j: number
      mass_equivalent_kg: number
      mass_equivalent_suns: number
      horizon: [number, number] | null
      ship: RateInfo
      units: string
    },
  ]
  'wormhole.timemachine': [
    { beta?: number; trip_yr?: number; separation_ly?: number; n?: number; embed_n?: number },
    Labelled & {
      gamma: number
      offset_yr: number
      reach_back_yr: number
      time_machine: boolean
      chronology_horizon_yr: number | null
      t: number[]
      x: number[]
      tau: number[]
      embed_l: number[]
      embed_r: number[]
      embed_z: number[]
      moving_mouth: RateInfo
    },
  ]
  'hawking.evaporate': [
    { mass_kg?: number; mass_solar?: number; n?: number },
    Labelled & {
      mass_kg: number
      temperature_k: number
      lifetime_s: number
      lifetime_yr: number
      luminosity_w: number
      surface_gravity: number
      horizon_m: number
      unruh_check_k: number
      cmb_k: number
      cmb_balance_kg: number
      evaporating_now_kg: number
      age_universe_s: number
      curve_mass: number[]
      curve_temperature: number[]
      curve_lifetime: number[]
      history_t: number[]
      /** Lifetime still to run at each history point, s (exact near the end). */
      history_left: number[]
      history_m: number[]
    },
  ]
  'unruh.temperature': [{ accel: number }, Labelled & { accel: number; temperature_k: number }]
  'gw.chirp': [
    { m1?: number; m2?: number; f_low?: number; distance_mpc?: number; cycles?: number },
    Labelled & {
      chirp_mass_solar: number
      f_isco: number
      time_in_band_s: number
      cycles_in_band: number
      peak_strain: number
      arm_change_m: number
      t: number[]
      h_plus: number[]
      freq: number[]
    },
  ]
  'galaxy.model': [
    { galaxy?: string },
    Labelled & {
      seed: number
      cell_ly: number
      scale_length_ly: number
      scale_height_ly: number
      radius_ly: number
      bulge_ly: number
      bulge_boost: number
      arms: number
      pitch_deg: number
      arm_contrast: number
      r0_ly: number
      n0_per_ly3: number
      core_id: string
      core_mass_solar: number
      core_spin: number
      density_here: number
    },
  ]
  'galaxy.where': [
    { galaxy?: string; x_ly: number; y_ly: number; z_ly?: number },
    Labelled & { r_core_ly: number; radius_ly: number; z_ly: number; per_ly3: number; arm: number; region: string },
  ]
  'galaxy.sector': [
    { galaxy?: string; x_ly: number; y_ly: number; z_ly?: number; radius_ly?: number; max?: number },
    Labelled & {
      count: number
      truncated: boolean
      center: number[]
      /** The radius used: smaller than asked where stars are dense. */
      radius_ly: number
      asked_radius_ly: number
      id: string[]
      name: string[]
      x: number[]
      y: number[]
      z: number[]
      /** 0 star, 1 white dwarf, 2 neutron star, 3 black hole. */
      kind: number[]
      /** Bit 1: pulsar. Bit 2: accreting. */
      flags: number[]
      mass: number[]
      temp: number[]
      lum: number[]
      radius: number[]
      kinds: string
    },
  ]
  'galaxy.landmarks': [
    Record<string, never>,
    Labelled & {
      /** The Sun's place in the model's frame, ly. */
      sun: number[]
      landmarks: {
        id: string
        name: string
        kind: 'star' | 'white_dwarf' | 'neutron_star' | 'black_hole' | 'cluster' | 'nebula'
        what: string
        l_deg: number
        b_deg: number
        distance_ly: number
        x: number
        y: number
        z: number
        r_core_ly: number
        region: string
        mass_solar: number | null
        /** An id in the bodies catalogue, where there is one. */
        body: string | null
        source: string
      }[]
    },
  ]
  'galaxy.system': [{ galaxy?: string; id: string; from_x_ly?: number; from_y_ly?: number; from_z_ly?: number }, GalaxySystem & { distance_ly?: number }]
  'galaxy.find': [
    {
      galaxy?: string
      x_ly: number
      y_ly: number
      z_ly?: number
      kind?: StarKind | 'any' | 'star' | 'pulsar' | 'temperate'
      max_radius_ly?: number
      exclude?: string
    },
    Labelled &
      (
        | { found: false }
        | {
            found: true
            id: string
            name: string
            star_kind: StarKind
            x: number
            y: number
            z: number
            distance_ly: number
            cubes_searched: number
          }
      ),
  ]
  /** One frame of the explorer's ship under its warp rule: speed set by the nearest galaxy's edge. */
  'ship.step': [
    { x_ly: number; y_ly: number; z_ly: number; vx?: number; vy?: number; vz?: number; fx: number; fy: number; fz: number; throttle?: number; boost?: number; dt: number },
    Labelled & {
      x_ly: number
      y_ly: number
      z_ly: number
      vx: number
      vy: number
      vz: number
      speed_ly_s: number
      /** The same speed as a multiple of c. */
      speed_c: number
      cruise_ly_s: number
      scale_ly: number
      inside: boolean
      /** The galaxy that sets the scale, or '' far from every galaxy. */
      galaxy: string
      galaxy_name: string
      /** Distance from that galaxy's centre, or -1. */
      centre_ly: number
    },
  ]
  /** The explorer's warp to a target: a smooth zoom and pan from one scale to another, sampled. */
  'ship.trip': [
    { distance_ly: number; from_scale_ly: number; to_scale_ly: number; n?: number },
    Labelled & { distance_ly: number; duration_s: number; path: number; t: number[]; x: number[]; w: number[]; v: number[] },
  ]
  /** Real pictures of the sky: where each one is, how it is framed, how far its subject is. */
  'sky.sights': [
    Record<string, never>,
    Labelled & {
      /** Unit vectors, ICRS. */
      galaxy_centre: number[]
      galaxy_north: number[]
      sights: {
        id: string
        name: string
        kind: 'nebula' | 'cluster' | 'remnant' | 'galaxy' | 'collision' | 'lens' | 'deep'
        what: string
        ra_deg: number
        dec_deg: number
        l_deg: number
        b_deg: number
        width_deg: number
        height_deg: number
        /** How far north lies to the left of the picture's vertical. */
        rotation_deg: number
        /** How long the light has travelled, where it is published. */
        distance_ly: number | null
        /** Width at the subject, where flat space is good enough. */
        across_ly: number | null
        by: 'hubble' | 'webb' | 'eso' | 'survey'
        credit: string
        /** The original's size; 0 for a survey field. */
        width_px: number
        height_px: number
        /** The picture this is another telescope's view of. */
        of: string | null
      }[]
    },
  ]
  'universe.near': [
    { x_ly: number; y_ly: number; z_ly?: number; radius_ly?: number; max?: number },
    Labelled & { count: number; truncated: boolean; center: number[]; radius_ly: number; galaxies: GalaxyInfo[] },
  ]
  'universe.galaxy': [{ id: string; from_x_ly?: number; from_y_ly?: number; from_z_ly?: number }, GalaxyInfo]
  'universe.exit': [
    { galaxy?: string; id: string },
    Labelled & {
      galaxy: GalaxyInfo
      /** Landing point in the new galaxy's own frame. */
      x_ly: number
      y_ly: number
      z_ly: number
      jump_ly: number
      /** Always true: the exit is a rule of the explorer, not physics. */
      invented: true
    },
  ]
  'motion.path': [
    {
      level: MotionLevel
      /** Start and end of the window, in the level's time unit (years, Myr or Gyr from now; Gyr after the Big Bang for the universe). */
      from?: number
      to?: number
      n?: number
      /** Planets only: carry the orbits along the Sun's motion through the galaxy. */
      galactic?: boolean
      /** The Sun only: carry the galaxy along its fall towards Andromeda, so the centre moves too. */
      moving?: boolean
      now_yr?: number
      z_marks?: number[]
    },
    Labelled & MotionPath,
  ]
  'motion.zoom': [
    CosmoArgs & {
      /** Calendar year for "now"; default 2026.9. */
      now_yr?: number
      /** Latitude of the point on the ground that starts the zoom; default 45. */
      lat_deg?: number
    },
    Labelled & { stages: ZoomStage[] },
  ]
}

export type MotionLevel = 'planets' | 'sun' | 'local_group' | 'universe'

export interface MotionTrack {
  id: string
  name: string
  x: number[]
  y: number[]
  z: number[]
  /** Distance from the level's centre. */
  r: number[]
  facts: Record<string, number | null>
  series: Record<string, number[]>
}

export interface MotionPath {
  level: MotionLevel
  t: number[]
  t_unit: 'yr' | 'Myr' | 'Gyr'
  len_unit: 'AU' | 'kpc' | 'Gly'
  frame: string
  tracks: MotionTrack[]
  facts: Record<string, number | null>
  series: Record<string, number[]>
  /** H0 across the system, its orbital speed, and their ratio; null for the universe itself. */
  hubble: { flow_kms: number; orbit_kms: number; ratio: number } | null
}

export type ZoomStageId = 'earth' | 'planets' | 'neighbours' | 'galaxy' | 'local_group' | 'flow' | 'universe'

/** One scale of the zoom: a path in its own units, plus who holds each stretch of time. */
export interface ZoomStage extends Omit<MotionPath, 'level' | 't_unit' | 'len_unit'> {
  id: ZoomStageId
  level: ZoomStageId
  t_unit: 'd' | 'yr' | 'kyr' | 'Myr' | 'Gyr'
  len_unit: 'km' | 'AU' | 'pc' | 'kpc' | 'Mpc' | 'Gly'
  /** Track the camera rides with; null is the frame's origin. */
  centre: string | null
  /** Track that stands for the previous, smaller stage; null is the origin. */
  focus: string | null
  /** Metres per length unit, years per time unit. */
  unit_m: number
  unit_yr: number
  /** Today, in this stage's time. */
  now: number
  spans: { row: string; id: string; from: number; to: number }[]
  marks: { row: string; id: string; t: number }[]
  /** Major moons on circular orbits (planets stage only): place = planet + a·(cos θ·e1 + sin θ·e2),
   *  θ = phase + rate·(t − now). Starting phases are spread out, not ephemeris positions. */
  moons: ZoomMoon[]
  model: string
  kind: Evidence
}

export interface ZoomMoon {
  id: string
  name: string
  parent: string
  /** Orbit radius, moon radius and planet radius, in the stage's length unit. */
  a: number
  radius: number
  parent_radius: number
  period_d: number
  /** Radians per stage time unit. */
  rate: number
  phase: number
  e1: [number, number, number]
  e2: [number, number, number]
  /** The planet's spin pole, a unit vector: it turns anticlockwise about it, as its regular moons go. */
  pole: [number, number, number]
}

/** A measurement of a·(γ − 1) + b·(β − 1) = value ± sigma. */
export interface PpnBound {
  name: string
  a: number
  b: number
  value: number
  sigma: number
  source: string
  predicted: number
  /** (predicted − value)/sigma. */
  pull: number
}

export interface CosmoArgs {
  h0?: number
  omega_m?: number
  omega_l?: number
  omega_r?: number
  flat?: boolean
}

export interface CosmoPoint extends Labelled {
  z: number
  dilation: number
  age_gyr: number
  lookback_gyr: number
  age_now_gyr: number
  comoving_mpc: number
  luminosity_mpc: number
  angular_mpc: number
  hubble: number
}

export type Op = keyof Ops
export type RequestOf<O extends Op> = Ops[O][0]
export type ResultOf<O extends Op> = Ops[O][1]

export type StarKind = 'star' | 'white_dwarf' | 'neutron_star' | 'black_hole'
export type PlanetKind = 'lava' | 'rocky' | 'ocean' | 'ice' | 'ice_giant' | 'gas_giant'

export interface GalaxySystem {
  model: string
  kind: Evidence
  id: string
  name: string
  star_kind: StarKind
  class: string
  x: number
  y: number
  z: number
  mass_solar: number
  initial_mass_solar: number
  age_gyr: number
  temperature_k: number
  luminosity_solar: number
  radius_solar: number
  radius_m: number
  rs_m: number
  spin: number
  accreting: boolean
  pulsar: boolean
  period_s: number
  seed: number
  surface: RateInfo | null
  planets: {
    name: string[]
    kind: PlanetKind[]
    a_au: number[]
    period_yr: number[]
    phase: number[]
    mass_earth: number[]
    radius_earth: number[]
    albedo: number[]
    temperature_k: number[]
    rings: boolean[]
    tilt_deg: number[]
    day_h: number[]
    seed: number[]
  }
}

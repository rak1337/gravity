// The galaxy, drawn. One full-screen shader marches the Milky Way's light and dust along every
// pixel's ray, using the same density model as the engine (galaxy.rs): an exponential disk, a
// bulge and four logarithmic spiral arms, plus the things a density alone does not show (young
// blue stars and glowing gas along the arms, dust lanes on their inner edges). Nearby stars are
// the engine's own catalogue, drawn as points over it. Inside a star system the same shader also
// draws the star and its planets.
//
// The camera may move at a large fraction of c: every direction is aberrated, tan(θ/2) =
// e^η tan(θ′/2), and every source is Doppler shifted, D = e^η cos²(θ/2) + e^−η sin²(θ/2), with
// θ measured from the direction of motion in the galaxy's frame. These are picture effects;
// the clock numbers on screen come from the engine.

import { GLSL_COMMON, Governor, Stage, type Post, type Program, type Reproj, type V3 } from '../lib/gl.ts'

/** The galaxy model's shape, from the engine's galaxy.model (lengths in light years). */
export interface Shape {
  scale_length_ly: number
  scale_height_ly: number
  radius_ly: number
  bulge_ly: number
  bulge_boost: number
  arms: number
  pitch_deg: number
  arm_contrast: number
  r0_ly: number
  /** spiral, elliptical or irregular; spiral when left out. */
  shape?: 'spiral' | 'elliptical' | 'irregular'
  /** A number that makes this galaxy's clouds and knots its own. */
  seed?: number
}

/** A galaxy drawn from outside: centre relative to the camera (ly), axes in the camera's frame. */
export interface Other {
  c: V3
  normal: V3
  e1: V3
  shape: Shape
  /** Brightness relative to the default. */
  bright: number
}

const MAX_OTHERS = 16

/** One body of a star system, centred relative to the camera, in units of the body in focus. */
export interface Body {
  /** Centre relative to the camera. */
  c: V3
  r: number
  /** 0 lava, 1 rocky, 2 ocean, 3 ice, 4 ice giant, 5 gas giant; the Solar System's own looks: 6 Mars,
   * 7 Venus, 8 the Moon, 9 Saturn, 10 Neptune, 11 icy moon, 12 Io, 13 Titan, 14 Jupiter, 15 Mercury. */
  kind: number
  seed: number
  rings: boolean
  /** Spin axis (unit) and rotation angle, radians. */
  axis: V3
  spin: number
  temp: number
  /** A baked face (worlds.ts TEX layer): drawn sharp over the scene instead of inside it. */
  tex?: number
  /** Albedo tint on the baked face. */
  tint?: V3
  /** How wide its shadow falls on the others, as a share of its drawn radius (a moon drawn larger than life). */
  shade?: number
}

export interface SystemScene {
  /** Star centre relative to the camera, radius, temperature, and what it is: 0 star, 1 white dwarf, 2 neutron star. */
  star: V3
  starR: number
  starT: number
  starKind: number
  pulsar: boolean
  /** Rotation angle of the pulsar's beams. */
  beam: number
  /** Brightness of a surface lit face on, so the body in focus reads well whatever its distance. */
  light: number
  /** Star surface radiance in the same units. */
  glow: number
  bodies: Body[]
  /** Faint fill light on the night side, as a share of the lit face. Decoration; 0 by default. */
  fill?: number
  /** Power of distance the starlight falls off with: 2, the inverse square, unless a view softens it. */
  falloff?: number
}

export interface View {
  /** Camera position in light years, galactic coordinates (the core at the origin, z toward the north galactic pole). */
  pos: V3
  /** Camera axes: right, up, forward. */
  right: V3
  up: V3
  fwd: V3
  fov: number
  /** Direction of motion and rapidity η = artanh β. */
  vdir: V3
  eta: number
  /** Light years around the camera left to the resolved stars. */
  near: number
  /** The diffuse galaxy's brightness. */
  gain: number
  exposure: number
  adapt: number
  dt: number
  /** Draw resolved stars. */
  points: boolean
  system: SystemScene | null
  /** Index of the highlighted point star, or −1. */
  pick: number
  time: number
  /** Samples along each ray this frame. */
  steps: number
  /** Brightness of the catalogued stars; 300 by default. */
  pointGain?: number
  /** Frame number since the view last changed, for the progressive jitter. */
  frame: number
  /** Weight of this frame in the running average (1 starts afresh); undefined to skip averaging. */
  accum?: number
  /** Reprojects the averaged history through a turn of the camera; the sky is at infinity. */
  reproj?: Reproj
  /** Draws more geometry into the HDR scene after the stars, before bloom. */
  overlay?: (w: number, h: number) => void
  /** Post settings that replace the galaxy's own. */
  post?: Partial<Post>
  /** Draw the home galaxy as a volume; false far outside it, where it is one of the others. */
  volume?: boolean
  /** 1 inside the home galaxy, 0 out in intergalactic space: thins the unresolved stars. */
  inside?: number
  /** Galaxies drawn from outside. */
  others?: Other[]
}

const halton = (i: number, b: number) => {
  let f = 1
  let r = 0
  while (i > 0) {
    f /= b
    r += f * (i % b)
    i = Math.floor(i / b)
  }
  return r
}

const MAX_BODIES = 32

const kindOf = (s: Shape) => (s.shape === 'elliptical' ? 1 : s.shape === 'irregular' ? 2 : 0)
const seedVec = (seed: number): V3 => (seed ? [(seed % 1009) * 0.731, (seed % 2003) * 0.377, (seed % 503) * 1.13] : [0, 0, 0])

const FRAG = `#version 300 es
precision highp float;
in vec2 uv;
uniform vec2 res;
uniform mat3 look;
uniform float tanHalf;
uniform vec3 cam;      // kly
uniform vec3 vdir;
uniform float eta;
uniform float t0;      // kly: inner edge of the diffuse march
uniform float gain;
uniform float time;
uniform int steps;     // samples along each ray this frame
uniform float frameN;  // frame number, for the progressive jitter
uniform vec2 sub;      // sub-pixel offset this frame, for antialiasing
// model
uniform float Rd, zd, Rmax, bR, bBoost, armsN, tanP, armC, r0;
uniform float slabH, gasK, ellK, inside;
uniform vec3 gs;
uniform int vol;
uniform int ng;
uniform vec4 gc[${MAX_OTHERS}];  // centre (kly, camera-relative), radius
uniform vec4 gn[${MAX_OTHERS}];  // normal, scale length
uniform vec4 ge[${MAX_OTHERS}];  // major axis, height over length
uniform vec4 gp[${MAX_OTHERS}];  // arms, tan pitch, arm contrast, shape (0 spiral, 1 elliptical, 2 irregular)
uniform vec4 gq[${MAX_OTHERS}];  // bulge over length, bulge boost, brightness, seed
// system
uniform int sys;
uniform vec3 starC; uniform float starR; uniform float starT; uniform int starKind; uniform float pulsar; uniform float beam;
uniform float lightK; uniform float glowK; uniform float fillK; uniform float fallK;
uniform int nb;
uniform vec4 bc[${MAX_BODIES}];   // centre, radius
uniform vec4 bk[${MAX_BODIES}];   // kind, seed, rings, temp
uniform vec4 ba[${MAX_BODIES}];   // axis, spin
out vec4 o;
${GLSL_COMMON}

// ------------------------------------------------------------------ the diffuse galaxy
float smooth01(float a, float b, float x){ return clamp((x - a) / (b - a), 0.0, 1.0); }
float sstep(float a, float b, float x){ float t = smooth01(a, b, x); return t * t * (3.0 - 2.0 * t); }

// Colours of each kind of light for this ray, set once per ray since the Doppler factor is fixed along it.
vec3 cOld, cBulge, cYoung, cHa, cO3, cRef;
// Dust dims blue light most, so the edges of dark clouds redden.
const vec3 EXT = vec3(0.62, 0.86, 1.3);

// Emission and dust at a point (kly). Returns radiance from stars, the light the eye resolves as
// haze at distance far (0 near, 1 far); dust opacity goes to kap.
vec3 field(vec3 p, float dt, float far, out float kap){
  float rc = length(p.xy) + 1e-3;
  float az = abs(p.z);
  float phi = atan(p.y, p.x);
  float psi = phi - log(rc / r0) / tanP;
  float ph = armsN * psi;
  float arm = pow(0.5 + 0.5 * cos(ph), 3.0);
  float inner = sstep(0.8 * bR, 2.5 * bR, rc);
  float edge = 1.0 - sstep(0.85 * Rmax, Rmax, rc);
  // most of the disk's light is in a thin disk a third as high as the model's; the rest is the thick disk
  float disk = exp(-(rc - r0) / Rd) * mix(2.6 * exp(-az / (0.3 * zd)) + 0.015 * exp(-az / zd), 0.6 * exp(-sqrt(rc * rc + pow(az * Rd / zd, 2.0)) / Rd + rc / Rd), ellK) * edge;
  // the arms are a thin-disk pattern; the thick disk above them is smooth
  float aw = armC * inner * exp(-az / 0.45);
  float shaped = disk * (1.0 - aw + aw * arm * 2.2);
  float bulge = bBoost * exp(-(rc * rc + 4.0 * p.z * p.z) / (bR * bR));
  kap = 0.0;
  vec3 e = vec3(0.0);
  float young = 0.0;
  if (gasK > 0.0 && az < 1.4 * max(1.0, zd) && rc < Rmax) {
    // Noise in coordinates that wind with the arms, so features stretch along them and nothing seams at φ = ±π.
    float s = rc * 0.9;
    vec3 q = vec3(cos(psi) * s, sin(psi) * s, log(rc) * 7.0 + p.z * 5.0) + gs;
    bool detail = dt < 6.0;
    float f = fbm3(q * 1.7);
    float g = detail ? vnoise3(q * 9.0 + 3.1) : 0.5;
    // star clouds: the old disk is lumpy too, on scales of a few hundred light years
    float cloud = detail ? fbm3(vec3(p.xy * 2.6, p.z * 12.0) + 17.0 + gs) : 0.5;
    // only the thin disk is clumpy; the thick disk stays smooth, or clouds smear into columns above the plane
    shaped *= mix(1.0, 0.3 + 1.6 * cloud * cloud + 0.6 * f, exp(-az / 0.3));
    float thin = exp(-az / 0.12) * edge * inner;
    float lane = pow(0.5 + 0.5 * cos(ph + 0.65), 4.0);
    // arms come and go along their length, with spurs and gaps, rather than running as clean rings
    float along = vnoise3(vec3(psi * 2.0, log(rc) * 6.0, 1.7));
    float patchy = sstep(0.25, 0.75, along * 0.7 + f * 0.6);
    shaped *= mix(1.0, 0.35 + 1.3 * patchy, aw / max(armC, 1e-3));
    young = thin * arm * arm * patchy * (0.15 + 3.0 * f * f) * exp(-(rc - r0) / (Rd * 1.3));
    // Star-forming regions: knots along the arms, glowing in hydrogen red with oxygen teal at their hearts.
    float kn = detail ? vnoise3(q * 3.2 + 11.0) : 0.4;
    float knot = sstep(0.66, 0.9, kn * 0.75 + f * 0.25 + g * 0.12);
    float hii = exp(-az / 0.1) * arm * patchy * inner * edge * exp(-(rc - r0) / (Rd * 1.5));
    float fineDust = 1.0;
    if (hii > 1e-4) {
      float shape = knot, core = knot * knot;
      if (dt < 0.09) {
        // close by, the knots open into nebulae: warped, wispy shells tens of light years across
        vec3 w = vec3(p.xy * 11.0, p.z * 16.0) + gs;
        float a1 = fbm3(w + 2.3);
        float b1 = fbm3(w * 2.2 + vec3(a1 * 2.6, a1 * 1.7, 0.0) + 7.1);
        float sh = sstep(0.42, 0.78, b1 * 0.85 + a1 * 0.45 + knot * 0.25 - 0.1);
        float k = sstep(0.0, 0.09, 0.09 - dt);
        shape = mix(knot, sh * knot * 0.8, k);
        core = mix(core, sh * sh * sstep(0.55, 0.85, a1 + 0.2 * knot), k);
        fineDust = mix(1.0, sstep(0.35, 0.75, b1 + 0.1), k);
      }
      e += hii * gasK * (cHa * shape * 60.0 + cO3 * core * 18.0);
    }
    // reflection haze: young starlight scattered off dust in the arms
    e += cRef * young * cloud * 0.6;
    // Dust: lanes on the arms' inner edges, broken into filaments and dark clouds on every scale.
    float fil = 0.2 + 1.6 * sstep(0.32, 0.72, f);
    float clump = detail ? sstep(0.42, 0.78, fbm3(vec3(p.xy * 5.5, p.z * 14.0) + 3.7 + gs)) : 0.4;
    float fine = detail ? sstep(0.45, 0.8, vnoise3(p * 22.0 + 9.1 + gs)) : 0.4;
    float bigN = detail ? fbm3(vec3(p.xy * 1.3, p.z * 7.0) + 5.0 + gs) : 0.5;
    // clouds are sparse and dense, with clear sky between them, and they billow out of the plane
    float big = sstep(0.42, 0.7, bigN);
    float azd = abs(p.z + 0.09 * (bigN - 0.5) + 0.05 * (clump - 0.5));
    kap = 0.8 * exp(-(rc - r0) / (Rd * 1.6) - azd / 0.12) * (0.12 + 2.8 * lane * inner) * fil * (0.03 + 3.0 * big * (0.25 + 1.75 * clump) + 1.2 * fine * clump * big) * edge;
    // dark globules and filaments threading the nearby nebulae
    kap += hii * 6.0 * (1.0 - fineDust) * sstep(0.0, 0.09, 0.09 - dt);
    // the central molecular zone and the dust ring round the bar
    kap += 2.5 * exp(-az / 0.08) * exp(-pow((rc - 0.45 * Rd / 2.6) / (0.35 * Rd / 2.6), 2.0));
    kap *= gasK;
    young *= gasK;
  }
  // light from the nearer stars is drawn as stars, not haze
  e += far * (cOld * shaped + cBulge * bulge * 0.9) + mix(far, 1.0, 0.25) * cYoung * young * 12.0;
  return e;
}

// Distance into the volume along a ray: a slab |z| < H inside the disk's cylinder.
vec2 slab(vec3 ro, vec3 rd){
  float H = slabH;
  float R = Rmax * 1.08;
  float ta = 0.0, tb = 1e6;
  if (abs(rd.z) > 1e-6) {
    float a = (-H - ro.z) / rd.z, b = (H - ro.z) / rd.z;
    ta = max(ta, min(a, b)); tb = min(tb, max(a, b));
  } else if (abs(ro.z) > H) return vec2(1.0, 0.0);
  float A = dot(rd.xy, rd.xy);
  if (A > 1e-10) {
    float B = dot(ro.xy, rd.xy), C = dot(ro.xy, ro.xy) - R * R;
    float disc = B * B - A * C;
    if (disc < 0.0) return vec2(1.0, 0.0);
    float sq = sqrt(disc);
    ta = max(ta, (-B - sq) / A); tb = min(tb, (-B + sq) / A);
  } else if (dot(ro.xy, ro.xy) > R * R) return vec2(1.0, 0.0);
  return vec2(ta, tb);
}

// Rest-frame direction of the light that arrives along d in the moving frame, and its Doppler factor.
vec3 restDir(vec3 d, out float D){
  D = 1.0;
  if (eta < 1e-5) return d;
  float c1 = clamp(dot(d, vdir), -1.0, 1.0);
  float th1 = acos(c1);
  float th = 2.0 * atan(exp(eta) * tan(th1 * 0.5));
  vec3 perp = d - vdir * c1;
  float pl = length(perp);
  vec3 e = pl > 1e-6 ? perp / pl : vec3(0.0);
  float ch = cos(th * 0.5), sh = sin(th * 0.5);
  D = exp(eta) * ch * ch + exp(-eta) * sh * sh;
  return normalize(vdir * cos(th) + e * sin(th));
}

float lum(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float boost(float D){ float d4 = D * D * D * D; return d4 / (1.0 + d4 / 300.0); }

// The galaxy's light along a rest-frame ray, how much of the far sky gets through, and how much
// starlight lies along it (to crowd the unresolved stars where the band is bright).
vec3 galaxy(vec3 ro, vec3 rd, float D, out vec3 trans, out float band){
  cOld = bb(5400.0 * D);
  cBulge = bb(3700.0 * D);
  cYoung = bb(22000.0 * D);
  cRef = bb(30000.0 * D) * vec3(0.7, 0.85, 1.0);
  // Hα and [O III]: the lines shift with the rest, red into infrared on the receding side
  float lg = log(D);
  cHa = mix(vec3(1.0, 0.18, 0.32), vec3(0.9, 0.4, 1.0), clamp(lg * 1.2, 0.0, 1.0));
  cO3 = mix(vec3(0.18, 0.95, 0.85), vec3(0.3, 0.45, 1.0), clamp(lg * 1.2, 0.0, 1.0));
  if (D < 1.0) { float k = clamp(-lg * 1.5, 0.0, 1.0); cHa = mix(cHa, vec3(0.5, 0.02, 0.01), k); cO3 = mix(cO3, vec3(1.0, 0.3, 0.12), k); }
  vec2 seg = slab(ro, rd);
  trans = vec3(1.0); band = 0.0;
  vec3 acc = vec3(0.0);
  if (seg.y > seg.x) {
    bool inside = seg.x <= 0.0;
    float ta = max(seg.x, inside ? t0 : seg.x);
    float tb = seg.y;
    if (tb > ta) {
      // a different offset into each step every frame, so the average over frames is smooth
      float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      float jit = fract(ign + frameN * 0.6180339);
      float N = float(steps);
      float ratio = tb / ta;
      for (int i = 1; i <= 160; i++) {
        if (i > steps) break;
        float s = (float(i) - jit) / N;
        float t = inside ? ta * pow(ratio, s) : mix(ta, tb, s);
        float dt = inside ? t * log(ratio) / N : (tb - ta) / N;
        vec3 p = ro + rd * t;
        float kap;
        float far = inside ? sstep(0.6, 5.0, t) : 1.0;
        vec3 e = field(p, dt, far, kap);
        // emission and absorption within the step, so a thick step does not glow through its own dust
        vec3 tau = kap * dt * EXT;
        vec3 tr = exp(-tau);
        vec3 w = kap > 1e-5 ? (1.0 - tr) / max(kap * EXT, vec3(1e-6)) : vec3(dt);
        acc += trans * e * w;
        band += trans.g * lum(e) * dt;
        trans *= tr;
        if (trans.b < 0.003) break;
      }
    }
  }
  return acc * gain * boost(D);
}

// Stars too far to list, scattered over the sky, denser where the galaxy's light is. Each is a
// point spread over about a pixel, so they stay sharp at any render resolution.
vec3 starLayer(vec3 d, float sc, float dens, float gainS, float D, float seed){
  vec3 q = d * sc;
  vec3 cell = floor(q);
  float h = hash13(cell + seed);
  if (h < 1.0 - dens) return vec3(0.0);
  vec3 ctr = cell + 0.5 + 0.7 * (vec3(hash13(cell + 1.3 + seed), hash13(cell + 2.7 + seed), hash13(cell + 4.1 + seed)) - 0.5);
  vec3 r = q - ctr;
  float ang2 = dot(r - d * dot(r, d), r - d * dot(r, d)) / (sc * sc);
  float px = 2.0 * tanHalf / res.y;
  float br = pow(hash13(cell + 9.1 + seed), 7.0) * gainS;
  float T = 2600.0 * pow(10.0, 1.15 * hash13(cell + 5.5 + seed));
  return bb(T * D) * br * exp(-ang2 / (px * px * 0.45));
}

// Other galaxies, beyond ours: small tilted spirals and ellipticals.
vec3 farGalaxies(vec3 d, float D){
  vec3 q = d * 26.0;
  vec3 cell = floor(q);
  float h = hash13(cell + 71.0);
  if (h < 0.83) return vec3(0.0);
  vec3 ctr = cell + 0.5 + 0.6 * (vec3(hash13(cell + 7.1), hash13(cell + 8.3), hash13(cell + 9.7)) - 0.5);
  vec3 n = normalize(vec3(hash13(cell + 1.7), hash13(cell + 2.9), hash13(cell + 3.3)) - 0.5);
  vec3 r = q - ctr;
  float size = 0.04 + 0.12 * pow(hash13(cell + 4.4), 3.0);
  vec3 ax = normalize(cross(n, d));
  vec3 ay = cross(ax, n);
  vec2 pp = vec2(dot(r, ax), dot(r, ay) / max(abs(dot(n, d)), 0.18)) / size;
  float rr = length(pp);
  float spiral = hash13(cell + 5.5) > 0.4 ? 1.0 : 0.0;
  float arm = 0.5 + 0.5 * cos(2.0 * atan(pp.y, pp.x) - 4.0 * log(rr + 0.05));
  float body = exp(-rr * 2.6) * mix(1.0, 0.35 + 0.9 * arm, spiral) + 1.6 * exp(-rr * rr * 30.0);
  vec3 col = mix(bb(4600.0 * D), bb(9000.0 * D), spiral * 0.5 * arm);
  return col * body * 0.035 * smoothstep(3.0, 0.0, rr);
}

// Galaxies seen from outside, drawn from their shapes in one pass: a face-on disk's light read where
// the ray crosses its plane, an edge-on one's along its closest approach, an elliptical's as a
// soft ellipsoid. Too small to resolve, a galaxy is spread over a few pixels with its light kept.
vec3 others(vec3 d, float D){
  vec3 acc = vec3(0.0);
  float px = 2.0 * tanHalf / res.y;
  vec3 cDisk = bb(5600.0 * D), cArm = bb(16000.0 * D), cCore = bb(4300.0 * D);
  vec3 cKnot = mix(vec3(1.0, 0.25, 0.45), vec3(0.6, 0.4, 1.0), clamp(log(D) * 1.2, 0.0, 1.0));
  for (int i = 0; i < ${MAX_OTHERS}; i++) {
    if (i >= ng) break;
    vec3 c = gc[i].xyz;
    float along = dot(c, d);
    if (along <= 0.0) continue;
    float dist = length(c);
    float Lr = gn[i].w;
    float k = max(1.0, 2.2 * px * dist / Lr);
    float R = gc[i].w * k;
    vec3 q = d * along - c;
    if (dot(q, q) > R * R) continue;
    float L = Lr * k;
    vec3 n = gn[i].xyz, e1 = ge[i].xyz, e2 = cross(n, e1);
    float fl = ge[i].w;
    float arms = gp[i].x, tp = gp[i].y, ac = gp[i].z, kind = gp[i].w;
    float bR = gq[i].x * L, bB = gq[i].y, seed = gq[i].w;
    float fade = 1.0 - sstep(0.6 * R, R, length(q));
    vec3 col;
    if (kind > 0.5 && kind < 1.5) {
      float x = dot(q, e1), y = dot(q, e2), z = dot(q, n) / max(fl, 0.2);
      float sr = sqrt(x * x + y * y + z * z) / L;
      col = cCore * (6.0 * exp(-3.2 * sqrt(sr)) + bB * 0.08 * exp(-sr * sr * 40.0));
    } else {
      float mu = abs(dot(d, n));
      // where the ray crosses the disk's plane
      float t = dot(c, n) / max(mu, 1e-4) * sign(dot(d, n));
      vec3 P = d * t - c;
      float x = dot(P, e1), y = dot(P, e2);
      float r = length(vec2(x, y)) + 1e-4 * L;
      float psi = atan(y, x) - log(r / (3.14 * L)) / max(tp, 0.05);
      float arm = pow(0.5 + 0.5 * cos(arms * psi), 3.0);
      float inner = sstep(0.8 * bR, 2.5 * bR, r);
      float lump = vnoise3(vec3(cos(psi) * r / L * 3.0, sin(psi) * r / L * 3.0, seed));
      float clump = kind > 1.5 ? 0.3 + 1.4 * vnoise3(vec3(x, y, 0.0) / L * 2.5 + seed) : 1.0;
      float sig = exp(-r / L) * clump;
      float armL = ac * inner * (arm * 2.2 - 1.0);
      float dust = 1.0 - 0.55 * ac * inner * pow(0.5 + 0.5 * cos(arms * psi + 0.65), 4.0);
      vec3 face = (cDisk * sig * (1.0 + armL) * dust + cArm * sig * arm * ac * inner * 1.6
                + cKnot * sig * arm * inner * sstep(0.62, 0.85, lump) * ac * 4.0) / max(mu, 0.12);
      face *= 1.0 - sstep(0.8 * R, R, r);
      // edge on: the disk's light along the closest approach, split by its dust lane
      float h = dot(q, n);
      float rho = length(q - n * h);
      float hz = fl * L;
      float lane = 1.0 - 0.8 * ac * exp(-h * h / (0.08 * hz * hz));
      vec3 edge = cDisk * exp(-rho / L) * exp(-abs(h) / hz) * lane * 3.0;
      col = mix(edge, face, sstep(0.06, 0.3, mu));
      col += cCore * bB * 0.05 * exp(-dot(q, q) / (bR * bR));
    }
    acc += col * fade * gq[i].z / (k * k);
  }
  return acc;
}

vec3 space(vec3 dShip, out float aOut){
  float D;
  vec3 d = restDir(dShip, D);
  vec3 trans;
  float band;
  vec3 c = vec3(0.0);
  trans = vec3(1.0);
  band = 0.0;
  if (vol == 1) c = galaxy(cam, d, D, trans, band);
  float b = boost(D);
  float crowd = clamp(band * 0.18, 0.0, 1.0);
  float base = inside;
  vec3 st = starLayer(d, 90.0, 0.05 * base + 0.10 * crowd, 3.0, D, 0.0)
          + starLayer(d, 190.0, 0.07 * base + 0.25 * crowd, 1.2, D, 11.0)
          + starLayer(d, 420.0, 0.05 * base + 0.45 * crowd, 0.5, D, 23.0)
          + starLayer(d, 900.0, 0.02 * base + 0.55 * crowd * crowd, 0.25, D, 37.0);
  c += st * b * trans * (0.05 * base + 0.9 * crowd * sqrt(crowd));
  c += others(d, D) * b * trans * 0.5;
  c += farGalaxies(d, D) * b * trans * 0.5;
  aOut = 0.0;
  return c;
}

// ------------------------------------------------------------------ star systems
float sphere(vec3 ro, vec3 rd, vec3 c, float r){
  vec3 oc = ro - c;
  float b = dot(oc, rd);
  float h = b * b - dot(oc, oc) + r * r;
  if (h < 0.0) return -1.0;
  h = sqrt(h);
  float t = -b - h;
  return t > 0.0 ? t : (-b + h > 0.0 ? 0.0 : -1.0);
}

vec3 rotAxis(vec3 v, vec3 k, float a){ float c = cos(a), s = sin(a); return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c); }

// Body-fixed coordinates of a surface normal: latitude from the spin axis, longitude turning with the day.
vec3 bodyFrame(vec3 n, vec3 axis, float spin){
  vec3 ref = abs(axis.z) < 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
  vec3 ex = normalize(cross(ref, axis));
  vec3 ey = cross(axis, ex);
  vec3 m = rotAxis(n, axis, -spin);
  return vec3(dot(m, ex), dot(m, ey), dot(m, axis));
}

vec3 palette(float seed, float k){
  return 0.5 + 0.5 * cos(6.2831 * (vec3(0.0, 0.33, 0.67) * 0.35 + seed * 0.71 + k));
}

// Albedo colour and emission of a planet's surface at body-fixed point m.
vec3 surface(int kind, float seed, vec3 m, float temp, out vec3 emit, out float clouds, out float spec){
  emit = vec3(0.0); clouds = 0.0; spec = 0.0;
  float lat = m.z;
  vec3 sp = m * 2.2 + seed * 13.7;
  float lon = atan(m.y, m.x);
  if (kind == 14 || kind == 9) {
    // belts and zones with turbulent edges; Jupiter's Great Red Spot, Saturn's softer gold
    float w = fbm3(vec3(m.xy * 3.0, lat * 14.0) + seed * 3.0);
    float w2 = fbm3(vec3(m.xy * 9.0, lat * 30.0) + 7.0);
    float b = lat * (kind == 14 ? 11.0 : 15.0) + w * 2.4 + w2 * 0.6;
    float bands = sin(b) * 0.5 + 0.5;
    float fine = sin(lat * 60.0 + w * 6.0) * 0.5 + 0.5;
    vec3 zone = kind == 14 ? vec3(0.93, 0.87, 0.76) : vec3(0.93, 0.85, 0.66);
    vec3 belt = kind == 14 ? vec3(0.62, 0.42, 0.28) : vec3(0.78, 0.64, 0.42);
    vec3 a = mix(belt, zone, smoothstep(0.25, 0.75, bands));
    a *= 0.9 + 0.12 * fine;
    if (kind == 14) {
      vec2 q = vec2((lon - 1.3) * 1.1, (lat + 0.37) * 4.2);
      float r = length(q);
      float swirl = fbm3(vec3(q * 4.0, 2.0) + vec3(cos(r * 9.0), sin(r * 9.0), 0.0));
      float spot = smoothstep(0.22, 0.12, r + 0.05 * swirl);
      a = mix(a, vec3(0.75, 0.36, 0.22) * (0.85 + 0.3 * swirl), spot);
      a = mix(a, vec3(0.88, 0.9, 0.92), 0.25 * smoothstep(0.85, 0.97, abs(lat)));
    } else {
      a = mix(a, vec3(0.6, 0.66, 0.7), 0.35 * smoothstep(0.8, 0.95, lat));
    }
    return a;
  }
  if (kind == 10) {
    float w = fbm3(vec3(m.xy * 2.0, lat * 7.0) + seed);
    vec3 a = mix(vec3(0.16, 0.3, 0.75), vec3(0.3, 0.48, 0.9), sin(lat * 7.0 + w * 2.5) * 0.5 + 0.5);
    float spot = smoothstep(0.2, 0.1, length(vec2((lon - 0.5) * 1.2, (lat + 0.3) * 4.0)));
    float streak = smoothstep(0.03, 0.0, abs(lat + 0.15 + 0.03 * sin(lon * 3.0))) * smoothstep(0.4, 0.7, w);
    a = mix(a, vec3(0.06, 0.1, 0.35), spot * 0.8);
    return mix(a, vec3(0.92, 0.95, 1.0), streak * 0.8);
  }
  if (kind == 7) {
    // a world of cloud: cream with faint chevrons
    float w = fbm3(vec3(m.xy * 2.5 + vec2(time * 0.02, 0.0), lat * 5.0));
    float chev = sin(lon * 2.0 + abs(lat) * 6.0 + w * 3.0) * 0.5 + 0.5;
    return mix(vec3(0.88, 0.78, 0.58), vec3(0.98, 0.93, 0.8), chev * 0.6 + w * 0.4);
  }
  if (kind == 6) {
    float h = fbm3(sp * 1.3) + 0.4 * vnoise3(sp * 6.0);
    vec3 a = mix(vec3(0.42, 0.18, 0.09), vec3(0.78, 0.43, 0.24), smoothstep(0.45, 0.85, h));
    float dark = smoothstep(0.5, 0.62, fbm3(sp * 0.8 + 3.0)) * step(abs(lat), 0.6);
    a = mix(a, vec3(0.3, 0.16, 0.1), dark * 0.6);
    return mix(a, vec3(0.95, 0.94, 0.92), smoothstep(0.86, 0.92, abs(lat) + 0.05 * h));
  }
  if (kind == 12) {
    float h = fbm3(sp * 1.8);
    vec3 a = mix(vec3(0.85, 0.75, 0.3), vec3(0.95, 0.9, 0.6), h);
    float vents = smoothstep(0.7, 0.75, vnoise3(sp * 5.0));
    a = mix(a, vec3(0.45, 0.2, 0.1), vents);
    return mix(a, vec3(0.7, 0.5, 0.3), smoothstep(0.7, 0.95, abs(lat)) * 0.6);
  }
  if (kind == 13) {
    float w = fbm3(vec3(m.xy, lat * 3.0) * 2.0 + seed);
    return mix(vec3(0.78, 0.5, 0.2), vec3(0.9, 0.66, 0.32), w);
  }
  if (kind == 11) {
    // ice with long cracks, tinted by the seed: white, grey or faintly pink
    float h = fbm3(sp * 1.5);
    float crack = smoothstep(0.03, 0.0, abs(fbm3(sp * 2.2 + 9.0) - 0.5));
    vec3 tint = mix(vec3(0.9, 0.92, 0.95), vec3(0.88, 0.78, 0.74), fract(seed * 3.7));
    vec3 a = tint * (0.7 + 0.35 * h);
    return mix(a, vec3(0.55, 0.42, 0.35), crack * 0.6);
  }
  if (kind == 8 || kind == 15) {
    // grey highlands, dark maria, bright young craters with rays
    float maria = smoothstep(0.52, 0.6, fbm3(sp * 0.6 + 2.0)) * (kind == 8 ? 1.0 : 0.3);
    float h = fbm3(sp * 2.0) + 0.5 * vnoise3(sp * 9.0);
    vec3 hi = kind == 8 ? vec3(0.68, 0.66, 0.63) : vec3(0.62, 0.58, 0.54);
    vec3 a = mix(hi, vec3(0.28, 0.28, 0.3), maria) * (0.8 + 0.3 * h);
    float cr = vnoise3(sp * 14.0);
    a *= 1.0 + 0.35 * smoothstep(0.08, 0.0, abs(cr - 0.7)) - 0.2 * smoothstep(0.72, 0.85, cr);
    return a * (0.6 + 0.4 * fract(seed * 7.0 + 0.6));
  }
  if (kind == 5) {
    float w = fbm3(vec3(m.xy * 2.0, lat * 9.0) + seed * 3.0);
    float bands = sin(lat * (14.0 + seed * 6.0) + w * 3.2) * 0.5 + 0.5;
    vec3 a = mix(vec3(0.78, 0.66, 0.5), vec3(0.95, 0.88, 0.76), bands);
    a = mix(a, palette(seed, 0.1) * vec3(0.9, 0.75, 0.6), 0.25);
    float storm = smoothstep(0.08, 0.0, length(vec2(atan(m.y, m.x) - seed * 6.0, (lat + 0.35) * 3.0)) - 0.02);
    return mix(a, vec3(0.85, 0.45, 0.3), storm * 0.8);
  }
  if (kind == 4) {
    float w = fbm3(vec3(m.xy * 1.5, lat * 6.0) + seed);
    vec3 a = mix(vec3(0.45, 0.72, 0.85), vec3(0.62, 0.85, 0.92), sin(lat * 8.0 + w * 2.0) * 0.5 + 0.5);
    return mix(a, palette(seed, 0.5) * vec3(0.6, 0.8, 1.0), 0.15);
  }
  float h = fbm3(sp) + 0.5 * vnoise3(sp * 4.3);
  if (kind == 0) {
    float crack = smoothstep(0.035, 0.0, abs(fbm3(sp * 1.6) - 0.5));
    emit = bb(clamp(temp * 1.4, 900.0, 2200.0)) * crack * 0.9 * (0.6 + 0.4 * sin(time * 0.7 + h * 9.0));
    return mix(vec3(0.07, 0.06, 0.06), vec3(0.22, 0.17, 0.14), h);
  }
  if (kind == 3) {
    vec3 a = mix(vec3(0.72, 0.78, 0.85), vec3(0.95, 0.97, 1.0), smoothstep(0.4, 0.8, h));
    return a * (0.85 + 0.15 * vnoise3(sp * 12.0));
  }
  if (kind == 2) {
    float land = smoothstep(0.62, 0.66, h);
    float ice = smoothstep(0.78, 0.86, abs(lat) + 0.08 * h);
    vec3 sea = vec3(0.02, 0.08, 0.2);
    vec3 ground = mix(vec3(0.12, 0.26, 0.09), vec3(0.42, 0.35, 0.22), smoothstep(0.66, 0.85, h));
    vec3 a = mix(sea, ground, land);
    a = mix(a, vec3(0.92), ice);
    spec = (1.0 - land) * (1.0 - ice);
    clouds = smoothstep(0.5, 0.75, fbm3(m * 3.0 + vec3(time * 0.01, 0.0, seed)));
    return a;
  }
  // rocky
  // dark lava plains, pale highlands, crater rims and rays
  float plains = smoothstep(0.42, 0.62, fbm3(sp * 0.7 + 5.0));
  vec3 a = mix(vec3(0.5, 0.44, 0.38), vec3(0.2, 0.18, 0.17), plains);
  a *= 0.75 + 0.5 * smoothstep(0.25, 0.85, h);
  a = mix(a, palette(seed, 0.2) * 0.7, 0.22);
  float cr = vnoise3(sp * 7.0);
  float rimc = 0.5 * smoothstep(0.1, 0.0, abs(cr - 0.62)) - 0.35 * smoothstep(0.64, 0.8, cr);
  return a * (0.94 + 0.25 * rimc);
}

// The system along a ray; alpha 1 where something solid is hit.
vec3 systemRay(vec3 rd, float D, inout float alpha, inout float tHit){
  vec3 col = vec3(0.0);
  vec3 ro = vec3(0.0);
  vec3 tostar = starC;
  // the star
  float ts = sphere(ro, rd, starC, starR);
  if (ts >= 0.0) {
    vec3 p = rd * ts;
    vec3 n = normalize(p - starC);
    float mu = max(dot(n, -rd), 0.0);
    float limb = 0.3 + 0.7 * pow(mu, 0.55);
    vec3 m = n * 26.0;
    float gran = starKind == 0 ? 0.7 + 0.5 * fbm3(m + time * 0.04) * (0.8 + 0.4 * vnoise3(n * 5.0 - time * 0.01)) : 1.0;
    float spots = starKind == 0 ? 1.0 - 0.6 * smoothstep(0.72, 0.8, fbm3(n * 2.5 + 4.0)) * step(abs(n.z), 0.5) : 1.0;
    // the surface is drawn below white so its colour and texture survive the tone curve
    float Is = glowK / (1.0 + glowK / 1.4);
    col = bb(starT * D) * Is * limb * gran * spots;
    alpha = 1.0; tHit = ts;
  }
  // corona and glare, round the star and over everything in front of it, fading out smoothly well
  // before the star is behind the eye, so the haze never ends on a straight line across the sky
  vec3 oc = starC;
  float tc = max(dot(oc, rd), 0.0);
  float hd = length(oc - rd * tc) / starR;
  float corona = exp(-max(hd - 1.0, 0.0) * 3.0) * 0.6 + 0.08 / (1.0 + hd * hd * 0.02);
  float Ic = glowK / (1.0 + glowK / 1.4);
  col += bb(starT * D) * (Ic * 0.35 + glowK * 0.004) * corona * (ts >= 0.0 ? 0.0 : 1.0) * smoothstep(-0.1, 0.7, dot(normalize(oc), rd));

  // pulsar beams: two narrow cones about a magnetic axis tilted from the spin axis
  if (pulsar > 0.5) {
    vec3 axis = normalize(rotAxis(normalize(vec3(sin(0.5), 0.0, cos(0.5))), vec3(0.0, 0.0, 1.0), beam));
    // closest approach between the ray and the beam line through the star
    vec3 w0 = -starC;
    float b = dot(rd, axis), dd = dot(rd, w0), e = dot(axis, w0);
    float den = 1.0 - b * b;
    if (den > 1e-5) {
      float tr = (b * e - dd) / den;
      float sl = (e - b * dd) / den;
      if (tr > 0.0) {
        vec3 pr = rd * tr, pl = starC + axis * sl;
        float h = length(pr - pl);
        float s = abs(sl) / starR;
        float w = 0.6 + s * 0.06;
        float beamI = exp(-pow(h / starR / w, 2.0)) * 1.0 / (1.0 + s * 0.002);
        col += vec3(0.55, 0.7, 1.0) * beamI * glowK * 0.004 * (1.0 + 0.2 * sin(s * 0.05 - time * 6.0));
      }
    }
  }

  // planets
  for (int i = 0; i < ${MAX_BODIES}; i++) {
    if (i >= nb) break;
    vec3 c = bc[i].xyz; float r = bc[i].w;
    int kind = int(bk[i].x + 0.5);
    float seed = bk[i].y;
    float t = sphere(ro, rd, c, r);
    vec3 L = normalize(starC - c);
    // illumination falls as the inverse square from the star, in units of the light at the body in focus
    float dl = length(starC - c);
    float E = lightK / max(pow(dl, fallK), 1e-30);
    if (t >= 0.0 && t < tHit) {
      vec3 p = rd * t;
      vec3 n = normalize(p - c);
      vec3 m = bodyFrame(n, ba[i].xyz, ba[i].w);
      vec3 emit; float cl; float spec;
      vec3 a = surface(kind, seed, m, bk[i].w, emit, cl, spec);
      float ndl = dot(n, L);
      // the star's own shadow test is not needed: the star is the only light
      float lit = max(ndl, 0.0);
      float term = smoothstep(-0.05, 0.12, ndl);
      vec3 sun = bb(starT) * E;
      // a faint fill so the night side keeps its shape against the dark
      vec3 c1 = a * sun * (lit + fillK * (0.35 + 0.65 * max(dot(n, -rd), 0.0)) * (1.0 - term));
      if (kind == 2) {
        vec3 hv = normalize(L - rd);
        c1 += sun * spec * pow(max(dot(n, hv), 0.0), 60.0) * 0.6 * term;
        vec3 cloud = vec3(0.95) * sun * lit;
        c1 = mix(c1, cloud, cl * 0.85);
        // city lights on the night side of temperate worlds
        float city = smoothstep(0.7, 0.9, vnoise3(m * 40.0 + seed)) * (1.0 - spec) * (1.0 - cl);
        c1 += vec3(1.0, 0.7, 0.35) * city * (1.0 - term) * 0.02 * E;
      }
      c1 += emit * (1.0 - term * 0.6) * E * 0.5;
      // the star's light passing through any planet's rings onto this one is left out
      col = c1;
      alpha = 1.0; tHit = t;
    }
    // atmosphere and haze rim on worlds that keep one
    if (kind == 2 || kind == 4 || kind == 5 || kind == 6 || kind == 7 || kind == 9 || kind == 10 || kind == 13 || kind == 14) {
      vec3 oc2 = -c;
      float tb2 = -dot(oc2, rd);
      if (tb2 > 0.0 && tb2 < tHit + r) {
        float h2 = length(oc2 + rd * tb2) / r;
        float rim = kind == 2 ? 1.045 : (kind == 6 ? 1.012 : (kind == 13 || kind == 7 ? 1.05 : 1.02));
        if (h2 < rim) {
          float thick = h2 < 1.0 ? smoothstep(0.85, 1.0, h2) : smoothstep(rim, 1.0, h2);
          vec3 pn = normalize(rd * tb2 - c);
          float day = smoothstep(-0.25, 0.4, dot(pn, L));
          vec3 sky = kind == 2 ? vec3(0.3, 0.55, 1.0) : (kind == 4 || kind == 10 ? vec3(0.4, 0.75, 1.0) : (kind == 6 ? vec3(0.9, 0.55, 0.4) : (kind == 13 ? vec3(0.95, 0.6, 0.25) : vec3(0.9, 0.75, 0.55))));
          col += sky * thick * day * E * bb(starT) * 0.5;
        }
      }
    }
    // rings in the equatorial plane
    if (bk[i].z > 0.5) {
      vec3 ax = ba[i].xyz;
      float den = dot(rd, ax);
      if (abs(den) > 1e-5) {
        float tr = dot(c, ax) / den;
        if (tr > 0.0 && tr < tHit) {
          vec3 q = rd * tr - c;
          float rr = length(q) / r;
          if (rr > 1.25 && rr < 2.35) {
            float bandsR = 0.55 + 0.45 * sin(rr * 41.0 + seed * 7.0) * sin(rr * 13.0 + seed);
            float gap = smoothstep(0.0, 0.03, abs(rr - 1.95)) * smoothstep(1.25, 1.35, rr) * smoothstep(2.35, 2.2, rr);
            float dens = clamp(bandsR * gap, 0.0, 1.0) * 0.85;
            // the planet's shadow across the rings
            vec3 pw = rd * tr;
            float sh = sphere(pw, L, c, r) >= 0.0 ? 0.08 : 1.0;
            vec3 rc = mix(vec3(0.75, 0.66, 0.55), vec3(0.9, 0.86, 0.8), bandsR) * E * bb(starT) * (0.25 + 0.6 * abs(dot(ax, L))) * sh;
            col = mix(col, rc, dens);
            alpha = max(alpha, dens);
          }
        }
      }
    }
    // a body too small to see as a disk still shows as a point of reflected light
    if (t < 0.0) {
      vec3 oc3 = c;
      float tb3 = dot(oc3, rd);
      if (tb3 > 0.0) {
        float px = 2.0 * tanHalf / res.y;
        float ang = length(oc3 - rd * tb3) / tb3;
        float apparent = r / tb3;
        if (apparent < px * 2.0) {
          float phase = 0.5 + 0.5 * dot(normalize(-c), L);
          float f = E * phase * (apparent / px) * (apparent / px) * 0.6 + E * 0.0008;
          col += vec3(1.0, 0.95, 0.9) * f * exp(-pow(ang / (px * 1.2), 2.0)) * step(tb3, tHit);
        }
      }
    }
  }
  return col;
}

void main(){
  vec2 ndc = (gl_FragCoord.xy + sub) / res * 2.0 - 1.0;
  vec3 dl = normalize(vec3(ndc.x * tanHalf * res.x / res.y, ndc.y * tanHalf, 1.0));
  vec3 d = normalize(look * dl);
  float a;
  vec3 col = space(d, a);
  if (sys == 1) {
    float alpha = 0.0, tHit = 1e30;
    vec3 s = systemRay(d, 1.0, alpha, tHit);
    col = col * (1.0 - alpha) + s;
    a = alpha;
  }
  o = vec4(max(col, vec3(0.0)), a);
}`

const POINT_V = `#version 300 es
precision highp float;
layout(location = 0) in vec3 pos;      // ly, relative to the sector centre
layout(location = 1) in vec4 info;     // temperature, luminosity, kind, flags
uniform vec3 camRel;
uniform mat3 lookT;
uniform float tanHalf, aspect, eta, gainP, pxH, time;
uniform vec3 vdir;
uniform int pick;
out vec3 vCol;
out float vSize;
out float vRing;
${GLSL_COMMON}
void main(){
  vec3 rel = pos - camRel;
  float d = length(rel);
  vRing = 0.0;
  if (d < 1e-3) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vCol = vec3(0.0); vSize = 1.0; return; }
  vec3 dir = rel / d;
  float D = 1.0;
  if (eta > 1e-5) {
    float c0 = clamp(dot(dir, vdir), -1.0, 1.0);
    float th = acos(c0);
    float th1 = 2.0 * atan(exp(-eta) * tan(th * 0.5));
    vec3 perp = dir - vdir * c0;
    float pl = length(perp);
    vec3 e = pl > 1e-6 ? perp / pl : vec3(0.0);
    float ch = cos(th * 0.5), sh = sin(th * 0.5);
    D = exp(eta) * ch * ch + exp(-eta) * sh * sh;
    dir = normalize(vdir * cos(th1) + e * sin(th1));
  }
  vec3 v = lookT * dir;
  if (v.z <= 1e-4) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vCol = vec3(0.0); vSize = 1.0; return; }
  vec2 ndc = vec2(v.x / (v.z * tanHalf * aspect), v.y / (v.z * tanHalf));
  float kind = info.z;
  float flags = info.w;
  float L = info.y;
  float T = info.x;
  float d4 = D * D * D * D;
  float b = d4 / (1.0 + d4 / 300.0);
  float I = gainP * L / (d * d) * b;
  vec3 col = bb(T * D);
  if (kind > 2.5) {
    // black holes: dark, but an accreting one glows hot and blue-white; a quiet one shows only as a faint ring when near
    bool acc = mod(floor(flags / 2.0), 2.0) > 0.5;
    I = acc ? gainP * 0.6 / (d * d) * b : 0.0;
    col = acc ? bb(22000.0 * D) : vec3(0.0);
    if (d < 6.0) { vRing = 1.0; I = max(I, 0.0); }
  } else if (kind > 1.5) {
    bool pul = mod(flags, 2.0) > 0.5;
    I = gainP * (pul ? 0.08 : 0.002) / (d * d) * b * (pul ? 0.7 + 0.3 * sin(time * 9.0 + pos.x) : 1.0);
    col = pul ? vec3(0.6, 0.75, 1.0) : bb(300000.0);
  }
  float size = clamp(2.0 + 3.0 * log(1.0 + I), 2.0, 40.0) * pxH;
  if (vRing > 0.5) size = max(size, (14.0 / max(d, 0.4)) * pxH);
  bool hot = gl_VertexID == pick;
  if (hot) size = max(size, 18.0 * pxH);
  vCol = col * I / (1.0 + I / 60.0);
  vRing += hot ? 2.0 : 0.0;
  vSize = size;
  gl_Position = vec4(ndc, 0.0, 1.0);
  gl_PointSize = size;
}`

const POINT_F = `#version 300 es
precision highp float;
in vec3 vCol;
in float vSize;
in float vRing;
out vec4 o;
void main(){
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = length(q);
  if (r > 1.0) discard;
  float core = exp(-r * r * 9.0);
  float halo = exp(-r * 4.0) * 0.25;
  vec3 c = vCol * (core + halo);
  if (vRing >= 2.0) c += vec3(1.0, 0.86, 0.6) * smoothstep(0.08, 0.0, abs(r - 0.82)) * 0.9;
  else if (vRing > 0.5) c += vec3(0.9, 0.75, 0.55) * smoothstep(0.1, 0.0, abs(r - 0.6)) * 0.35;
  o = vec4(c, 0.0);
}`

/** A star catalogue on the GPU: positions relative to `center`, in light years. */
export interface Points {
  center: V3
  count: number
}

export class GalaxyRenderer {
  readonly stage: Stage
  readonly governor = new Governor(1, 0.3, 20)
  private prog: Program
  private pp: WebGLProgram
  private pvao: WebGLVertexArrayObject
  private pbuf: [WebGLBuffer, WebGLBuffer]
  private ploc = new Map<string, WebGLUniformLocation | null>()
  points: Points = { center: [0, 0, 0], count: 0 }
  constructor(
    canvas: HTMLCanvasElement,
    private shape: Shape,
  ) {
    this.stage = new Stage(canvas)
    this.prog = this.stage.program(FRAG)
    const gl = this.stage.gl
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!
      gl.shaderSource(s, src)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader error')
      return s
    }
    const p = gl.createProgram()!
    const v = sh(gl.VERTEX_SHADER, POINT_V)
    const f = sh(gl.FRAGMENT_SHADER, POINT_F)
    gl.attachShader(p, v)
    gl.attachShader(p, f)
    gl.linkProgram(p)
    gl.deleteShader(v)
    gl.deleteShader(f)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link error')
    this.pp = p
    this.pvao = gl.createVertexArray()!
    this.pbuf = [gl.createBuffer()!, gl.createBuffer()!]
    gl.bindVertexArray(this.pvao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.pbuf[0])
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.pbuf[1])
    gl.enableVertexAttribArray(1)
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0)
    gl.bindVertexArray(null)
  }

  /** Changes which galaxy is drawn as the volume. */
  setShape(shape: Shape) {
    this.shape = shape
  }

  /** Uploads a catalogue: xyz in light years (absolute), with temperature, luminosity, kind and flags per star. */
  setPoints(center: V3, x: number[], y: number[], z: number[], temp: number[], lum: number[], kind: number[], flags: number[]) {
    const gl = this.stage.gl
    const n = x.length
    const pos = new Float32Array(n * 3)
    const info = new Float32Array(n * 4)
    for (let i = 0; i < n; i++) {
      pos[i * 3] = x[i]! - center[0]
      pos[i * 3 + 1] = y[i]! - center[1]
      pos[i * 3 + 2] = z[i]! - center[2]
      info[i * 4] = temp[i]!
      info[i * 4 + 1] = lum[i]!
      info[i * 4 + 2] = kind[i]!
      info[i * 4 + 3] = flags[i]!
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.pbuf[0])
    gl.bufferData(gl.ARRAY_BUFFER, pos, gl.DYNAMIC_DRAW)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.pbuf[1])
    gl.bufferData(gl.ARRAY_BUFFER, info, gl.DYNAMIC_DRAW)
    this.points = { center, count: n }
  }

  private u(name: string) {
    if (!this.ploc.has(name)) this.ploc.set(name, this.stage.gl.getUniformLocation(this.pp, name))
    return this.ploc.get(name)!
  }

  render(v: View, cw: number, ch: number, scale: number) {
    const m = this.shape
    const look = [...v.right, ...v.up, ...v.fwd]
    const tanHalf = Math.tan(v.fov / 2)
    const s = v.system
    this.stage.frame(
      cw,
      ch,
      scale,
      this.prog,
      (p, w, h) => {
        p.set('res', [w, h])
          .set('look', look)
          .set('tanHalf', tanHalf)
          .set('cam', [v.pos[0] / 1000, v.pos[1] / 1000, v.pos[2] / 1000])
          .set('vdir', v.vdir)
          .set('eta', v.eta)
          .set('t0', Math.max(v.near / 1000, 0.002))
          .set('gain', v.gain)
          .set('time', v.time)
          .int('steps', v.steps)
          .set('frameN', v.frame % 4096)
          .set('sub', v.accum === undefined ? [0, 0] : [halton((v.frame % 64) + 1, 2) - 0.5, halton((v.frame % 64) + 1, 3) - 0.5])
          .set('Rd', m.scale_length_ly / 1000)
          .set('zd', m.scale_height_ly / 1000)
          .set('Rmax', m.radius_ly / 1000)
          .set('bR', m.bulge_ly / 1000)
          .set('bBoost', m.bulge_boost)
          .set('armsN', m.arms)
          .set('tanP', Math.tan((m.pitch_deg * Math.PI) / 180))
          .set('armC', m.arm_contrast)
          .set('r0', m.r0_ly / 1000)
          .set('slabH', Math.max(4, (3 * m.bulge_ly) / 1000, (4 * m.scale_height_ly) / 1000))
          .set('gasK', kindOf(m) === 1 ? 0 : kindOf(m) === 2 ? 0.6 : 1)
          .set('ellK', kindOf(m) === 1 ? 1 : 0)
          .set('gs', seedVec(m.seed ?? 0))
          .set('inside', v.inside ?? 1)
          .int('vol', v.volume === false ? 0 : 1)
          .int('sys', s ? 1 : 0)
        const o = (v.others ?? []).slice(0, MAX_OTHERS)
        const gc = new Float32Array(MAX_OTHERS * 4)
        const gn = new Float32Array(MAX_OTHERS * 4)
        const ge = new Float32Array(MAX_OTHERS * 4)
        const gp = new Float32Array(MAX_OTHERS * 4)
        const gq = new Float32Array(MAX_OTHERS * 4)
        o.forEach((g, i) => {
          const sh = g.shape
          const L = sh.scale_length_ly / 1000
          gc.set([g.c[0] / 1000, g.c[1] / 1000, g.c[2] / 1000, sh.radius_ly / 1000], i * 4)
          gn.set([...g.normal, L], i * 4)
          ge.set([...g.e1, sh.scale_height_ly / sh.scale_length_ly], i * 4)
          gp.set([sh.arms, Math.tan((sh.pitch_deg * Math.PI) / 180), sh.arm_contrast, kindOf(sh)], i * 4)
          gq.set([sh.bulge_ly / sh.scale_length_ly, sh.bulge_boost, g.bright, ((sh.seed ?? 0) % 997) * 0.37], i * 4)
        })
        p.int('ng', o.length)
        {
          const gl = this.stage.gl
          const loc = (n: string) => gl.getUniformLocation(p.p, n)
          gl.uniform4fv(loc('gc'), gc)
          gl.uniform4fv(loc('gn'), gn)
          gl.uniform4fv(loc('ge'), ge)
          gl.uniform4fv(loc('gp'), gp)
          gl.uniform4fv(loc('gq'), gq)
        }
        if (s) {
          p.set('starC', s.star)
            .set('starR', s.starR)
            .set('starT', s.starT)
            .int('starKind', s.starKind)
            .set('pulsar', s.pulsar ? 1 : 0)
            .set('beam', s.beam)
            .set('lightK', s.light)
            .set('glowK', s.glow)
            .set('fillK', s.fill ?? 0)
            .set('fallK', s.falloff ?? 2)
            .int('nb', Math.min(s.bodies.length, MAX_BODIES))
          const bc = new Float32Array(MAX_BODIES * 4)
          const bk = new Float32Array(MAX_BODIES * 4)
          const ba = new Float32Array(MAX_BODIES * 4)
          s.bodies.slice(0, MAX_BODIES).forEach((b, i) => {
            bc.set([b.c[0], b.c[1], b.c[2], b.r], i * 4)
            bk.set([b.kind, b.seed, b.rings ? 1 : 0, b.temp], i * 4)
            ba.set([b.axis[0], b.axis[1], b.axis[2], b.spin], i * 4)
          })
          const gl = this.stage.gl
          const loc = (n: string) => gl.getUniformLocation(p.p, n)
          gl.uniform4fv(loc('bc'), bc)
          gl.uniform4fv(loc('bk'), bk)
          gl.uniform4fv(loc('ba'), ba)
        }
      },
      { exposure: v.exposure, bloom: 0.14, threshold: 2.5, vignette: 0.32, adapt: v.adapt, dt: v.dt, key: 0.035, black: 0.012, ...v.post },
      v.time,
      (v.points && this.points.count > 0) || v.overlay
        ? (w, h) => {
            if (v.points && this.points.count > 0) this.drawPoints(v, look, tanHalf, w, h)
            v.overlay?.(w, h)
          }
        : undefined,
      v.accum,
      v.reproj,
    )
  }

  private drawPoints(v: View, look: number[], tanHalf: number, w: number, h: number) {
    const gl = this.stage.gl
    gl.useProgram(this.pp)
    const c = this.points.center
    gl.uniform3f(this.u('camRel'), v.pos[0] - c[0], v.pos[1] - c[1], v.pos[2] - c[2])
    // transpose(look): rows are the camera axes, so lookT * dir gives camera coordinates
    gl.uniformMatrix3fv(this.u('lookT'), true, look)
    gl.uniform1f(this.u('tanHalf'), tanHalf)
    gl.uniform1f(this.u('aspect'), w / h)
    gl.uniform1f(this.u('eta'), v.eta)
    gl.uniform3f(this.u('vdir'), v.vdir[0], v.vdir[1], v.vdir[2])
    gl.uniform1f(this.u('gainP'), v.pointGain ?? 300.0)
    gl.uniform1f(this.u('pxH'), h / 900)
    gl.uniform1f(this.u('time'), v.time)
    gl.uniform1i(this.u('pick'), v.pick)
    gl.enable(gl.BLEND)
    // add light only where the scene left alpha 0, so planets and stars in a system hide the stars behind them
    gl.blendFunc(gl.ONE_MINUS_DST_ALPHA, gl.ONE)
    gl.bindVertexArray(this.pvao)
    gl.drawArrays(gl.POINTS, 0, this.points.count)
  }

  /**
   * Screen position (CSS pixels) of a direction from the camera, after aberration, or null when
   * it is behind. Used to pick stars and to place labels.
   */
  static project(v: View, rel: V3, w: number, h: number): [number, number] | null {
    const d = Math.hypot(rel[0], rel[1], rel[2])
    if (!(d > 0)) return null
    let dir: V3 = [rel[0] / d, rel[1] / d, rel[2] / d]
    if (v.eta > 1e-5) {
      const c0 = Math.max(-1, Math.min(1, dir[0] * v.vdir[0] + dir[1] * v.vdir[1] + dir[2] * v.vdir[2]))
      const th = Math.acos(c0)
      const th1 = 2 * Math.atan(Math.exp(-v.eta) * Math.tan(th / 2))
      const perp: V3 = [dir[0] - v.vdir[0] * c0, dir[1] - v.vdir[1] * c0, dir[2] - v.vdir[2] * c0]
      const pl = Math.hypot(perp[0], perp[1], perp[2])
      const e: V3 = pl > 1e-9 ? [perp[0] / pl, perp[1] / pl, perp[2] / pl] : [0, 0, 0]
      dir = [v.vdir[0] * Math.cos(th1) + e[0] * Math.sin(th1), v.vdir[1] * Math.cos(th1) + e[1] * Math.sin(th1), v.vdir[2] * Math.cos(th1) + e[2] * Math.sin(th1)]
    }
    const x = dir[0] * v.right[0] + dir[1] * v.right[1] + dir[2] * v.right[2]
    const y = dir[0] * v.up[0] + dir[1] * v.up[1] + dir[2] * v.up[2]
    const z = dir[0] * v.fwd[0] + dir[1] * v.fwd[1] + dir[2] * v.fwd[2]
    if (z <= 1e-4) return null
    const t = Math.tan(v.fov / 2)
    const nx = x / (z * t * (w / h))
    const ny = y / (z * t)
    return [(nx * 0.5 + 0.5) * w, (0.5 - ny * 0.5) * h]
  }

  dispose() {
    const gl = this.stage.gl
    gl.deleteProgram(this.pp)
    gl.deleteBuffer(this.pbuf[0])
    gl.deleteBuffer(this.pbuf[1])
    gl.deleteVertexArray(this.pvao)
    this.stage.dispose()
  }
}

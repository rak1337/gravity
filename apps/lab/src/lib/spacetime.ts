// GPU ray tracer for curved spacetimes, rendered through the shared HDR post chain.
//
// Kerr (rotating black hole), units G = c = M = 1, Boyer–Lindquist coordinates.
// Each pixel's photon is traced backwards from the camera in Mino time σ (dλ = Σ dσ). There
// the radial and polar motions decouple and become smooth second-order equations,
//   d²r/dσ² = R'(r)/2,   d²θ/dσ² = Θ'(θ)/2,
//   R = (E(r²+a²) − aL)² − Δ(Q + (L − aE)²),   Θ = Q + cos²θ (a²E² − L²/sin²θ),
// which pass through turning points without sign bookkeeping. E, L and Q (Carter's constant)
// come from the pixel's direction in the camera's frame: a zero-angular-momentum observer
// (ZAMO), optionally boosted to a moving or falling observer, so aberration and Doppler shift
// of the whole sky are exact.
//
// Light reaching the equatorial disk is coloured by the gas temperature shifted by
// g = ν_obs/ν_emit = 1/(uᵗ (E − ΩL)): time dilation of the orbiting gas, its Doppler shift
// and the camera's own motion together. Light from the sky arrives shifted by g = 1/E.
//
// Ellis wormhole: ds² = −dt² + dl² + (l² + b²) dΩ². Rays bend in a plane with
// d²l/dλ² = h² l / (l² + b²)², and a ray that crosses l = 0 ends in the other universe's sky.

import { GLSL_COMMON, Governor, Stage, cross, norm, rotate, type Program, type V3 } from './gl.ts'

/** Star field, galactic band and the other universe's sky; needs `uniform int skyMode` and GLSL_COMMON. */
export const GLSL_SKY = `
// -------------------------------------------------------------------- skies
vec3 starLayer(vec3 d, float sc, float dens, float gain, float g, float seed){
  vec3 q = d * sc;
  vec3 cell = floor(q);
  float h = hash13(cell + seed);
  if (h < 1.0 - dens) return vec3(0.0);
  vec3 ctr = cell + 0.5 + 0.7 * (vec3(hash13(cell + 1.3 + seed), hash13(cell + 2.7 + seed), hash13(cell + 4.1 + seed)) - 0.5);
  float r2 = dot(q - ctr, q - ctr);
  float br = pow(hash13(cell + 9.1 + seed), 7.0) * gain;
  float T = 2600.0 * pow(12.0, hash13(cell + 5.5 + seed));
  float shift = clamp(g, 0.02, 60.0);
  float boost = pow(shift, 4.0);
  // I ∝ g⁴ is exact, but a blueshifted sky spans ten decades; compress the gain so the colour shift stays readable.
  return bb(T * shift) * br * boost / (1.0 + boost / 24.0) * exp(-r2 * 16.0 * min(1.0, sc / 140.0));
}

vec3 sky(vec3 d, int world, float g){
  if (skyMode == 1){
    float th = acos(clamp(d.z, -1.0, 1.0));
    float ph = atan(d.y, d.x);
    float lt = abs(fract(th / 0.1745329 + 0.5) - 0.5) * 0.1745329;
    float lp = abs(fract(ph / 0.1745329 + 0.5) - 0.5) * 0.1745329 * sin(th);
    float w = fwidth(th) * 1.2 + 0.0015;
    float line = max(smoothstep(w, 0.0, lt), smoothstep(w, 0.0, lp));
    vec3 base = world == 0 ? (d.z > 0.0 ? vec3(0.08, 0.05, 0.03) : vec3(0.02, 0.04, 0.08)) : vec3(0.06, 0.02, 0.07);
    vec3 ink = world == 0 ? (d.z > 0.0 ? vec3(1.0, 0.55, 0.25) : vec3(0.35, 0.6, 1.0)) : vec3(0.9, 0.4, 1.0);
    float meridian = smoothstep(w * 2.0, 0.0, abs(ph) * sin(th));
    return (base + ink * line * 0.9 + vec3(1.0) * meridian * 0.8) * 0.6;
  }
  vec3 c = vec3(0.0);
  float s = world == 0 ? 0.0 : 37.0;
  bool film = skyMode == 2;
  if (film){
    // the film's sky: no big stars, a fine dust of faint ones, so the disk carries the frame
    c += starLayer(d, 170.0, 0.06, 1.6, g, s);
    c += starLayer(d, 360.0, 0.11, 0.55, g, s + 11.0);
    c += starLayer(d, 720.0, 0.16, 0.22, g, s + 23.0);
  } else {
    c += starLayer(d, 70.0, 0.07, 6.0, g, s);
    c += starLayer(d, 150.0, 0.10, 2.2, g, s + 11.0);
    c += starLayer(d, 320.0, 0.14, 0.8, g, s + 23.0);
  }
  // a galactic band of dust and glow
  vec3 n = world == 0 ? normalize(vec3(0.25, 0.35, 0.9)) : normalize(vec3(-0.6, 0.7, 0.2));
  float lat = dot(d, n);
  float band = exp(-lat * lat * 14.0);
  vec3 q = d * 3.0;
  float neb = fbm3(q + vec3(0.0, 0.0, s));
  float dust = smoothstep(0.45, 0.75, fbm3(q * 2.3 + 5.0 + s));
  float shift = clamp(g, 0.05, 20.0);
  float tint = clamp(log(shift) * 0.8, -1.0, 1.0);
  vec3 glow = world == 0 ? mix(vec3(0.55, 0.42, 0.62), vec3(0.95, 0.72, 0.45), neb) : mix(vec3(0.15, 0.55, 0.65), vec3(0.95, 0.35, 0.55), neb);
  if (film) { glow = mix(vec3(0.22, 0.13, 0.08), vec3(0.85, 0.55, 0.3), neb * neb) * 0.7; dust = max(dust, 0.4); }
  glow = tint > 0.0 ? mix(glow, vec3(0.45, 0.6, 1.2), tint) : mix(glow, vec3(1.1, 0.35, 0.15), -tint);
  c += glow * band * (0.05 + 0.22 * neb * neb) * (1.0 - 0.75 * dust * band) * (pow(shift, 3.0) / (1.0 + pow(shift, 3.0) / 12.0));
  if (world == 1){
    // the other universe has a bright spiral galaxy close by
    vec3 gc = normalize(vec3(0.4, -0.3, 0.86));
    float dd = acos(clamp(dot(d, gc), -1.0, 1.0));
    vec3 tx = normalize(cross(gc, vec3(0.0, 0.0, 1.0)));
    vec3 ty = cross(gc, tx);
    vec2 pp = vec2(dot(d, tx), dot(d, ty) * 2.2) / 0.22;
    float rr = length(pp);
    float arm = 0.5 + 0.5 * cos(2.0 * atan(pp.y, pp.x) - 5.0 * log(rr + 0.05));
    float gal = exp(-rr * 2.4) * (0.4 + 0.6 * arm) + 2.5 * exp(-rr * rr * 60.0);
    c += vec3(1.0, 0.82, 0.62) * gal * 1.6 * (pow(shift, 3.0) / (1.0 + pow(shift, 3.0) / 12.0)) * step(dd, 1.2);
  }
  return c;
}

`

const FRAG = `#version 300 es
precision highp float;
in vec2 uv;
uniform vec2 res;
uniform vec2 lens;   // off-axis shift of the image centre, in units of half the height
uniform float time;
uniform int metric;      // 0 Kerr, 1 Ellis wormhole
uniform float a;         // spin a/M
uniform float rh;        // outer horizon
uniform float r0;        // camera radius r (Kerr) or l (wormhole)
uniform float th0;       // camera polar angle from the spin axis
uniform float ph0;       // camera azimuth
uniform mat3 look;       // screen right, up, forward in the local frame (r, θ, φ)
uniform float tanHalf;
uniform vec3 beta;       // camera velocity relative to the ZAMO / static frame, local (r, θ, φ)
uniform float rIn;
uniform float rOut;
uniform float tMax;
uniform float disk;
uniform float doppler;
uniform float beaming;
uniform int mode;        // 0 light, 1 frequency shift g, 2 image order, 3 film grade
uniform int skyMode;     // 0 stars, 1 coordinate grid, 2 the film's fine dust
uniform float hotspot;
uniform float hsR;
uniform float throat;
uniform float steps;     // accuracy: step size in units of the local scale
uniform float tprof[48]; // engine's Novikov–Thorne (F/F_peak)^¼, log-spaced from rIn to rOut
uniform float useProf;
out vec4 o;
${GLSL_COMMON}

${GLSL_SKY}
// -------------------------------------------------------------------- disk
vec3 diskLight(float rc, float pc, float E, float L, int order, out float alpha){
  float sq = sqrt(rc);
  float x15 = rc * sq;
  float Om = 1.0 / (x15 + a);
  float den = x15 - 3.0 * sq + 2.0 * a;
  if (den <= 0.0) { alpha = 0.0; return vec3(0.0); }
  float ut = (x15 + a) / (pow(rc, 0.75) * sqrt(den));
  float g = doppler > 0.5 ? 1.0 / (ut * (E - Om * L)) : 1.0 / (ut * E);
  float x = rIn / rc;
  // Thin-disk profile T ∝ r^(-3/4) (1 − √(r_in/r))^(1/4), normalised at √(6 r_in) so the outer disk
  // looks alike for every spin while the inner edge of a fast hole runs hotter, as it should.
  float T;
  if (useProf > 0.5){
    float u = clamp(log(rc / rIn) / log(rOut / rIn), 0.0, 1.0) * 47.0;
    int i0 = int(floor(u));
    int i1 = min(i0 + 1, 47);
    T = tMax * mix(tprof[i0], tprof[i1], fract(u));
  } else {
    T = tMax * 2.05 * pow(sqrt(6.0 * rIn) / rc, 0.75) * pow(max(0.0, 1.0 - sqrt(x)), 0.25);
  }
  // turbulence carried round at the local orbital rate, cross-faded so it never winds up
  float per = 60.0;
  float ph1 = fract(time / per);
  float ph2 = fract(time / per + 0.5);
  float lr = log(rc);
  // Sampled on a circle in φ so the pattern is periodic: rays that wind past the pole land on
  // the same gas whichever way round they went.
  float q1 = pc - Om * per * ph1;
  float q2 = pc - Om * per * ph2;
  float w1 = fbm3(vec3(cos(q1) * 0.95, sin(q1) * 0.95, lr * 9.0));
  float w2 = fbm3(vec3(cos(q2) * 0.95 + 7.3, sin(q2) * 0.95, lr * 9.0));
  float wt = abs(ph1 - 0.5) * 2.0;
  float w = mix(w1, w2, wt);
  float lanes = 0.6 + 0.4 * smoothstep(0.2, 0.8, fbm(vec2(lr * 30.0, w * 3.0)));
  w = (0.35 + 1.1 * w * w) * lanes;
  float edge = smoothstep(rIn, rIn * 1.06, rc) * (1.0 - smoothstep(rOut * 0.7, rOut, rc));
  alpha = clamp(0.25 + 0.75 * w, 0.0, 1.0) * edge;
  if (mode == 1){
    float k = clamp(log(g) / log(2.5), -1.0, 1.0);
    vec3 e = k < 0.0 ? mix(vec3(0.85, 0.85, 0.8), vec3(1.0, 0.3, 0.12), -k) : mix(vec3(0.85, 0.85, 0.8), vec3(0.25, 0.5, 1.0), k);
    return e * (0.4 + 0.6 * w) * 0.9;
  }
  if (mode == 2){
    vec3 e = order == 0 ? vec3(1.0, 0.72, 0.35) : (order == 1 ? vec3(0.45, 0.95, 0.85) : vec3(0.75, 0.55, 1.0));
    return e * (0.4 + 0.6 * w) * (order == 0 ? 0.8 : 1.3);
  }
  float I = pow(T / tMax, 4.0) * (beaming > 0.5 ? pow(g, 4.0) : 1.0) * w;
  if (mode == 3){
    // The film's grade: the same intensity, coloured from deep amber where it is faint to white
    // where it is hottest, with fine filaments wound along the orbits.
    float fil = 0.72 + 0.28 * fbm(vec2(lr * 90.0, w * 2.5 + lr * 7.0));
    float ww = pow(w, 1.25) * fil;
    float Ig = pow(T / tMax, 4.0) * (beaming > 0.5 ? pow(g, 4.0) : 1.0);
    float x = clamp(pow(Ig, 0.55), 0.0, 1.0);
    alpha = clamp(0.1 + 0.9 * ww, 0.0, 1.0) * edge;
    return bb(mix(1250.0, 6800.0, x * x)) * Ig * ww * (1.2 + 2.6 * x);
  }
  return bb(T * g) * I * 2.2;
}

vec3 spotLight(float rc, float pc, float E, float L, out float alpha){
  float sq = sqrt(hsR);
  float Om = 1.0 / (hsR * sq + a);
  float phs = Om * time;
  float dx = rc * cos(pc) - hsR * cos(phs);
  float dy = rc * sin(pc) - hsR * sin(phs);
  float d2 = dx * dx + dy * dy;
  float k = exp(-d2 / 0.9);
  alpha = 0.9 * k;
  if (k < 1e-3) return vec3(0.0);
  float ut = (hsR * sq + a) / (pow(hsR, 0.75) * sqrt(max(hsR * sq - 3.0 * sq + 2.0 * a, 1e-6)));
  float g = 1.0 / (ut * (E - Om * L));
  if (mode == 1) { float kk = clamp(log(g) / log(2.5), -1.0, 1.0); return (kk < 0.0 ? vec3(1.0, 0.3, 0.12) : vec3(0.25, 0.5, 1.0)) * k * 3.0; }
  return bb(9000.0 * g) * k * 9.0 * (beaming > 0.5 ? pow(g, 4.0) : 1.0);
}

// -------------------------------------------------------------------- Kerr
float E_, L_, Q_;

void kerrF(vec4 y, out vec4 dy, out float dph){
  float r = y.x;
  float s = sin(y.y);
  float c = cos(y.y);
  s = abs(s) < 1e-4 ? (s < 0.0 ? -1e-4 : 1e-4) : s;
  float a2 = a * a;
  float K = E_ * (r * r + a2) - a * L_;
  float Rp = 4.0 * E_ * r * K - (2.0 * r - 2.0) * (Q_ + (L_ - a * E_) * (L_ - a * E_));
  float Tp = 2.0 * c * (L_ * L_ / (s * s * s) - a2 * E_ * E_ * s);
  dy = vec4(y.z, y.w, 0.5 * Rp, 0.5 * Tp);
  float Del = r * r - 2.0 * r + a2;
  dph = -(a * K / Del - a * E_ + L_ / (s * s));
}

vec3 traceKerr(vec3 d, float Eloc){
  float a2 = a * a;
  float r = r0;
  float s = sin(th0), c = cos(th0);
  float Sig = r * r + a2 * c * c;
  float Del = r * r - 2.0 * r + a2;
  float Aa = (r * r + a2) * (r * r + a2) - a2 * Del * s * s;
  float alpha = sqrt(Sig * Del / Aa);
  float om = 2.0 * a * r / Aa;
  float varpi = sqrt(Aa / Sig) * s;
  E_ = Eloc * (alpha - om * varpi * d.z);
  L_ = -varpi * d.z * Eloc;
  // A ray with L ≈ 0 runs through the coordinate pole, where Boyer–Lindquist φ is singular and
  // the integration loses it. Rays within ~2.5 pixels of that column take their neighbour's L.
  float Lmin = varpi * Eloc * 5.0 * tanHalf / res.y;
  if (abs(L_) < Lmin) L_ = L_ < 0.0 ? -Lmin : Lmin;
  float pth = -sqrt(Sig) * d.y * Eloc;
  Q_ = pth * pth + c * c * (L_ * L_ / (s * s) - a2 * E_ * E_);
  vec4 y = vec4(r, th0, sqrt(Sig * Del) * d.x * Eloc, sqrt(Sig) * d.y * Eloc);
  float ph = ph0;
  float rEsc = max(r0 * 1.6, 160.0);
  vec3 col = vec3(0.0);
  float trans = 1.0;
  int order = 0;
  for (int i = 0; i < 900; i++){
    vec4 k1; float p1;
    kerrF(y, k1, p1);
    float scale = max(max(abs(k1.x) / y.x, abs(k1.y)), max(sqrt(abs(k1.w)), abs(p1)));
    scale = max(scale, abs(k1.x) / max(y.x - rh, 1e-3) * 0.25);
    float h = steps / max(scale, 1e-6);
    vec4 k2; float p2; kerrF(y + 0.5 * h * k1, k2, p2);
    vec4 k3; float p3; kerrF(y + 0.5 * h * k2, k3, p3);
    vec4 k4; float p4; kerrF(y + h * k3, k4, p4);
    vec4 yn = y + h * (k1 + 2.0 * k2 + 2.0 * k3 + k4) / 6.0;
    float phn = ph + h * (p1 + 2.0 * p2 + 2.0 * p3 + p4) / 6.0;
    // Mino-time second-order equations conserve r'² = R and θ'² = Θ only to truncation
    // error, and R ~ r⁴ is huge far out, so a tiny relative error there would flip infalling
    // rays near the hole. Projecting back onto the constraints keeps every ray on its geodesic.
    {
      float rr = yn.x, sn = sin(yn.y), cn = cos(yn.y);
      float Kp = E_ * (rr * rr + a2) - a * L_;
      float Rv = Kp * Kp - (rr * rr - 2.0 * rr + a2) * (Q_ + (L_ - a * E_) * (L_ - a * E_));
      float Tv = Q_ + cn * cn * (a2 * E_ * E_ - L_ * L_ / max(sn * sn, 1e-8));
      if (Rv > 0.0 && yn.z != 0.0) yn.z = sign(yn.z) * sqrt(Rv);
      if (Tv > 0.0 && yn.w != 0.0) yn.w = sign(yn.w) * sqrt(Tv);
    }
    float c0 = cos(y.y), c1 = cos(yn.y);
    if (c0 * c1 < 0.0){
      float f = c0 / (c0 - c1);
      float rc = mix(y.x, yn.x, f);
      float pc = mix(ph, phn, f);
      if (disk > 0.5 && rc > rIn && rc < rOut){
        float al;
        vec3 e = diskLight(rc, pc, E_, L_, order, al);
        col += trans * e * al;
        trans *= 1.0 - al;
      }
      if (hotspot > 0.5 && abs(rc - hsR) < 3.0){
        float al;
        vec3 e = spotLight(rc, pc, E_, L_, al);
        col += trans * e;
        trans *= 1.0 - al;
      }
      order++;
      if (trans < 0.01) return col;
    }
    y = yn; ph = phn;
    if (y.x < rh * 1.004 + 1e-3) return col;
    if (y.x > rEsc && y.z > 0.0) break;
  }
  if (y.x < rEsc) return col;
  float st = sin(y.y), ct = cos(y.y), cp = cos(ph), sp = sin(ph);
  vec4 k; float dph;
  kerrF(y, k, dph);
  vec3 dir = normalize(vec3(
    k.x * st * cp + y.x * ct * k.y * cp - y.x * st * sp * dph,
    k.x * st * sp + y.x * ct * k.y * sp + y.x * st * cp * dph,
    k.x * ct - y.x * st * k.y));
  if (E_ <= 0.0) return col;
  return col + trans * sky(dir, 0, 1.0 / E_);
}

// -------------------------------------------------------------------- wormhole
vec3 traceWorm(vec3 d, float Eloc){
  float b2 = throat * throat;
  vec3 e0 = vec3(sin(th0) * cos(ph0), sin(th0) * sin(ph0), cos(th0));
  vec3 eth = vec3(cos(th0) * cos(ph0), cos(th0) * sin(ph0), -sin(th0));
  vec3 eph = vec3(-sin(ph0), cos(ph0), 0.0);
  vec3 t = d.y * eth + d.z * eph;
  float st = length(t);
  vec3 that = st > 1e-6 ? t / st : eth;
  float l = r0;
  float rr = sqrt(l * l + b2);
  float hh = rr * st;
  float v = d.x;
  float psi = 0.0;
  float lEsc = max(abs(r0) * 1.6, 120.0);
  for (int i = 0; i < 700; i++){
    float r2 = l * l + b2;
    float dl = steps * 1.2 * sqrt(r2);
    float acc = hh * hh * l / (r2 * r2);
    float ln = l + v * dl + 0.5 * acc * dl * dl;
    float r2n = ln * ln + b2;
    float accn = hh * hh * ln / (r2n * r2n);
    v += 0.5 * (acc + accn) * dl;
    psi += 0.5 * (hh / r2 + hh / r2n) * dl;
    l = ln;
    if (abs(l) > lEsc && l * v > 0.0) break;
  }
  float r = sqrt(l * l + b2);
  float drdl = l * v / r;
  vec3 rhat = cos(psi) * e0 + sin(psi) * that;
  vec3 phat = -sin(psi) * e0 + cos(psi) * that;
  vec3 dir = normalize(drdl * rhat + (hh / r) * phat);
  return sky(dir, l > 0.0 ? 0 : 1, 1.0 / Eloc);
}

void main(){
  vec2 p = (2.0 * gl_FragCoord.xy - res) / res.y - lens;
  vec3 dl = normalize(look * vec3(p * tanHalf, 1.0));
  float Eloc = 1.0;
  vec3 d = dl;
  float b2 = dot(beta, beta);
  if (b2 > 1e-12){
    float gam = 1.0 / sqrt(1.0 - b2);
    float bm = sqrt(b2);
    vec3 bh = beta / bm;
    vec3 k = -dl;
    float E = gam * (1.0 + dot(beta, k));
    vec3 pz = k + ((gam - 1.0) * dot(k, bh) + gam * bm) * bh;
    Eloc = E;
    d = -pz / E;
  }
  vec3 col = metric == 0 ? traceKerr(d, Eloc) : traceWorm(d, Eloc);
  o = vec4(max(col, vec3(0.0)), 1.0);
}`

export type Metric = 'kerr' | 'wormhole'
export type ColourMode = 'light' | 'shift' | 'order' | 'film'

export interface SpacetimeView {
  metric: Metric
  /** Spin a/M, 0 ≤ a < 1. */
  spin: number
  /** Camera radius r/M (Kerr) or proper distance l/b from the throat (wormhole; may be negative). */
  r: number
  /** Polar angle of the camera from the spin axis (radians). */
  theta: number
  /** Azimuth of the camera (radians). */
  phi: number
  /** Look direction offsets relative to facing the hole (radians). */
  yaw: number
  pitch: number
  fov: number
  /** Camera velocity relative to the local ZAMO (Kerr) or static observer, components along (r, θ, φ), in c. */
  beta: V3
  /** Off-axis shift of the image centre (x right, y up), in units of half the height. */
  lens?: [number, number]
  disk: boolean
  rOut: number
  tMax: number
  doppler: boolean
  beaming: boolean
  mode: ColourMode
  sky: 'stars' | 'grid'
  hotspot: boolean
  hotspotR: number
  throat: number
  exposure: number
  bloom: number
  /** Eye adaptation strength 0..1 (see `Post.adapt`); leave 0 where brightness ratios matter. */
  adapt?: number
  /** Seconds since the previous frame, for the adaptation's easing. */
  dt?: number
  /** Integration step in units of the local scale; smaller is more accurate. */
  step: number
  /** 48 samples of the engine's disk temperature profile (F/F_peak)^¼, log-spaced from the ISCO to rOut. */
  profile?: Float32Array
}

/** Horizon and prograde ISCO of a Kerr hole (BPT 1972), for the renderer's own geometry. */
export function kerrGeometry(a: number) {
  const rh = 1 + Math.sqrt(Math.max(0, 1 - a * a))
  const z1 = 1 + Math.cbrt(1 - a * a) * (Math.cbrt(1 + a) + Math.cbrt(1 - a))
  const z2 = Math.sqrt(3 * a * a + z1 * z1)
  const isco = 3 + z2 - Math.sqrt(Math.max(0, (3 - z1) * (3 + z1 + 2 * z2)))
  return { rh, isco }
}

export class SpacetimeRenderer {
  readonly stage: Stage
  private prog: Program
  readonly governor: Governor
  constructor(canvas: HTMLCanvasElement) {
    this.stage = new Stage(canvas)
    this.prog = this.stage.program(FRAG)
    this.governor = new Governor(1, 0.3, 34)
  }
  render(v: SpacetimeView, time: number, cw: number, ch: number, scale: number) {
    const worm = v.metric === 'wormhole'
    const { rh, isco } = kerrGeometry(v.spin)
    // Local frame (r, θ, φ): facing the hole is −e_r, up is −e_θ (towards the north pole).
    let fwd: V3 = worm && v.r < 0 ? [1, 0, 0] : [-1, 0, 0]
    let up: V3 = [0, -1, 0]
    const right0 = norm(cross(fwd, up))
    fwd = rotate(fwd, right0, v.pitch)
    up = rotate(up, right0, v.pitch)
    fwd = rotate(fwd, up, -v.yaw)
    const right = norm(cross(fwd, up))
    const look = [right[0], right[1], right[2], up[0], up[1], up[2], fwd[0], fwd[1], fwd[2]]
    this.stage.frame(
      cw,
      ch,
      scale,
      this.prog,
      (p, w, h) => {
        p.set('res', [w, h])
          .set('lens', v.lens ?? [0, 0])
          .set('time', time)
          .int('metric', worm ? 1 : 0)
          .set('a', v.spin)
          .set('rh', rh)
          .set('r0', v.r)
          .set('th0', v.theta)
          .set('ph0', v.phi)
          .set('look', look)
          .set('tanHalf', Math.tan(v.fov / 2))
          .set('beta', v.beta)
          .set('rIn', isco)
          .set('rOut', v.rOut)
          .set('tMax', v.tMax)
          .set('disk', v.disk && !worm ? 1 : 0)
          .set('doppler', v.doppler ? 1 : 0)
          .set('beaming', v.beaming ? 1 : 0)
          .int('mode', v.mode === 'shift' ? 1 : v.mode === 'order' ? 2 : v.mode === 'film' ? 3 : 0)
          .int('skyMode', v.sky === 'grid' ? 1 : v.mode === 'film' ? 2 : 0)
          .set('hotspot', v.hotspot && !worm ? 1 : 0)
          .set('hsR', Math.max(v.hotspotR, isco))
          .set('throat', v.throat)
          .set('steps', v.step)
          .set('useProf', v.profile ? 1 : 0)
        if (v.profile) p.floats('tprof', v.profile)
      },
      v.mode === 'film'
        ? { exposure: v.exposure, bloom: v.bloom * 1.5, threshold: 0.9, vignette: 0.6, adapt: v.adapt ?? 0, dt: v.dt, black: 0.015, grade: 1 }
        : { exposure: v.exposure, bloom: v.bloom, threshold: 1.1, vignette: 0.3, adapt: v.adapt ?? 0, dt: v.dt },
      time,
    )
  }
  dispose() {
    this.stage.dispose()
  }
}

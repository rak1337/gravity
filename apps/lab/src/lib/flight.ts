// First-person relativistic flight through a static world, ray traced per pixel on the GPU.
//
// The world (a cubic lattice of glowing rods with blinking beacons at its corners, rings to fly
// through, a banded moon and the star sky with the CMB behind it) is at rest. The ship moves
// along +z at βc. Because nothing in the world moves, the exact image is found by taking each
// pixel's direction in the ship frame, undoing the aberration to get the direction in the world
// frame, and tracing a straight ray there. Terrell rotation, the bending of straight rods and
// the forward crowding of the sky all come out of that one step.
//
// Every surface is a blackbody of temperature T, with a brightness at rest chosen for display. A photon seen at angle θ′
// from the bow has its frequency multiplied by D = 1/(γ(1 − β cos θ′)), and a Planck spectrum at
// T becomes a Planck spectrum at D·T, so the colour on screen is the colour of D·T and the
// brightness scales by the ratio of visible-band radiances at D·T and T. That is exact for thermal light, and it is
// why the CMB, invisible at rest, glows ahead of a fast enough ship.
//
// Beacon flashes are timed by the moment the light left them, t_e = t − distance, so the
// beacons ahead are seen blinking fast and those behind slowly: the Doppler effect on a clock.
import { GLSL_COMMON, Governor, Stage, cross, norm, rotate, type Program, type V3 } from './gl.ts'

const FRAG = `#version 300 es
precision highp float;
in vec2 uv;
uniform vec2 res;
uniform mat3 look;
uniform float tanHalf;
uniform float beta;     // v/c
uniform float omb;      // 1 − β, carried separately so γ up to 1e12 keeps its digits
uniform float gamma;
uniform float camZ;     // ship position along the lattice, wrapped
uniform float tw;       // world time, wrapped
uniform float aberr;
uniform float doppler;
uniform float beaming;
uniform float lattice;
uniform float gates;
uniform float moon;
out vec4 o;
${GLSL_COMMON}

const float S = 4.0;                 // lattice spacing; c = 1, so one unit is one light-unit
const vec2 C = vec2(2.0, 1.35);      // the ship's line through the lattice
const float VREF = 0.011632;         // visible radiance of a 5800 K blackbody, the unit of brightness

// Visible-band (≈555 nm) radiance of a blackbody at T, up to a constant: 1/(e^(hc/λkT) − 1).
float visL(float T){
  float x = 25900.0 / max(T, 1e-3);
  return x < 1e-3 ? 1.0 / x : 1.0 / (exp(min(x, 80.0)) - 1.0);
}
// A blackbody surface at rest temperature T, of brightness B at rest, seen with its light shifted
// by D: the colour is that of D·T and the brightness scales by the exact ratio visL(D·T)/visL(T).
vec3 emit(float T, float B, float D){
  float Tc = doppler > 0.5 ? T * D : T;
  float k = beaming > 0.5 ? visL(T * D) / visL(T) : 1.0;
  return bb(Tc) * min(B * k, 6e4);
}
// The cosmic microwave background, 2.725 K, on an absolute scale where a 5800 K surface is 0.05.
vec3 cmb(float D){
  if (beaming < 0.5) return vec3(0.0);
  return bb(doppler > 0.5 ? 2.725 * D : 2.725) * min(0.05 * visL(2.725 * D) / VREF, 6e4);
}

float pixR;   // angular size of a pixel in the world frame along this ray
float Dg;     // Doppler factor along this ray

void lineHit(vec2 oo, vec2 dd, vec2 P, float tE, float tX, float tStop, float T, float eps, inout vec3 col, inout float trans){
  float dd2 = dot(dd, dd);
  if (dd2 < 1e-12) return;
  float t = dot(P - oo, dd) / dd2;
  if (t < tE || t >= tX || t <= 0.0 || t > tStop) return;
  float dist = length(oo + t * dd - P);
  float fp = max(t * pixR, 1e-4);
  float w = 0.022;
  float cov = min(1.0, w / fp);
  float core = exp(-dist * dist / max(w * w, fp * fp));
  float halo = 0.04 * exp(-dist / (4.0 * max(w, fp)));
  float fog = exp(-t / 90.0);
  float a = cov * (core + halo) * fog;
  col += trans * a * emit(T, eps, Dg);
  trans *= 1.0 - min(0.9, cov * core * fog * 0.6);
}

void beacon(vec3 oo, vec3 d, vec3 P, vec3 id, float tE, float tX, float tStop, inout vec3 col, inout float trans){
  float t = dot(P - oo, d);
  if (t < tE || t >= tX || t <= 0.0 || t > tStop) return;
  vec3 q = oo + t * d - P;
  float dist = length(q);
  float fp = max(t * pixR, 1e-4);
  float rb = 0.11;
  float h = hash13(vec3(id.xy, mod(id.z, 20.0)) + 3.7);
  float h2 = hash13(vec3(id.xy, mod(id.z, 20.0)) + 9.1);
  float T = h2 < 0.45 ? 2600.0 : (h2 < 0.8 ? 6500.0 : 16000.0);
  // the flash this light carries left the beacon at t_e = t_now − distance
  float ph = fract((tw - t) * 0.5 + h);
  float flash = 0.1 + 2.0 * exp(-ph * 9.0);
  float cov = min(1.0, (rb * rb) / (fp * fp));
  float core = exp(-dist * dist / max(rb * rb, fp * fp));
  float halo = 0.12 * exp(-dist / (3.0 * max(rb, fp)));
  float fog = exp(-t / 90.0);
  col += trans * cov * (core + halo) * fog * emit(T, 1.2 * flash, Dg);
  trans *= 1.0 - min(0.95, cov * core * fog);
}

vec3 traceLattice(vec3 oo, vec3 d, float tStop, inout float trans){
  vec3 col = vec3(0.0);
  vec3 dd = vec3(abs(d.x) < 1e-7 ? 1e-7 : d.x, abs(d.y) < 1e-7 ? 1e-7 : d.y, abs(d.z) < 1e-7 ? 1e-7 : d.z);
  vec3 cell = floor(oo / S);
  vec3 stp = sign(dd);
  vec3 tM = ((cell + max(stp, 0.0)) * S - oo) / dd;
  vec3 tD = S / abs(dd);
  float tE = 0.0;
  for (int i = 0; i < 48; i++){
    float tX = min(tM.x, min(tM.y, tM.z));
    vec3 c0 = cell * S;
    for (int a = 0; a < 2; a++) for (int b = 0; b < 2; b++){
      vec2 ab = vec2(a, b) * S;
      // rods along z (the direction of travel), along x and along y, each a different temperature
      lineHit(oo.xy, d.xy, c0.xy + ab, tE, tX, tStop, 6800.0, 0.35, col, trans);
      lineHit(oo.yz, d.yz, c0.yz + ab, tE, tX, tStop, 3600.0, 0.45, col, trans);
      lineHit(oo.xz, d.xz, c0.xz + ab, tE, tX, tStop, 11000.0, 0.35, col, trans);
    }
    for (int k = 0; k < 8; k++){
      vec3 off = vec3(k & 1, (k >> 1) & 1, (k >> 2) & 1);
      beacon(oo, d, c0 + off * S, cell + off, tE, tX, tStop, col, trans);
    }
    if (tX > tStop || trans < 0.02) break;
    tE = tX;
    if (tM.x < tM.y && tM.x < tM.z){ cell.x += stp.x; tM.x += tD.x; }
    else if (tM.y < tM.z){ cell.y += stp.y; tM.y += tD.y; }
    else { cell.z += stp.z; tM.z += tD.z; }
  }
  return col;
}

// Rings at z = 40k + 20, centred on the ship's line. Returns the hit distance, or 1e9.
float gateHit(vec3 oo, vec3 d, out vec3 c){
  c = vec3(0.0);
  if (abs(d.z) < 1e-6) return 1e9;
  float k0 = d.z > 0.0 ? ceil((oo.z - 20.0) / 40.0) : floor((oo.z - 20.0) / 40.0);
  for (int j = 0; j < 4; j++){
    float zp = 40.0 * (k0 + sign(d.z) * float(j)) + 20.0;
    float t = (zp - oo.z) / d.z;
    if (t <= 0.0) continue;
    vec3 p = oo + t * d;
    vec2 q = p.xy - C;
    float rr = length(q);
    if (rr < 1.05 || rr > 1.55) continue;
    float ang = atan(q.y, q.x);
    float seg = fract(ang / 6.2831853 * 24.0);
    float lamp = smoothstep(0.32, 0.18, abs(seg - 0.5)) * smoothstep(0.06, 0.0, abs(rr - 1.3) - 0.06);
    float idx = floor(ang / 6.2831853 * 24.0 + 24.0);
    // a clock hand that sweeps once every 12 time units, read at the moment its light left
    float hand = fract((tw - t) / 12.0);
    float da = abs(fract(ang / 6.2831853 + 0.25 - hand + 0.5) - 0.5);
    float lit = smoothstep(0.03, 0.0, da) * step(1.12, rr) * step(rr, 1.5);
    vec3 col = emit(4800.0, 0.04 + 0.03 * step(abs(rr - 1.3), 0.2), Dg);
    col += lamp * emit(mod(idx, 2.0) < 1.0 ? 14000.0 : 2300.0, 1.6, Dg);
    col += lit * emit(3400.0, 4.0, Dg);
    float edge = smoothstep(0.03, 0.0, min(abs(rr - 1.05), abs(rr - 1.55)));
    col += edge * emit(9000.0, 0.5, Dg);
    c = col;
    return t;
  }
  return 1e9;
}

// A banded moon every 80 units, off to the side, lit by a distant sun in the world frame.
float moonHit(vec3 oo, vec3 d, out vec3 c){
  c = vec3(0.0);
  float best = 1e9;
  float k0 = floor((oo.z - 50.0) / 80.0);
  for (int j = -1; j < 3; j++){
    vec3 M = vec3(C.x + 7.0, C.y - 1.0, 80.0 * (k0 + float(j)) + 50.0);
    float R = 2.6;
    vec3 L = oo - M;
    float b = dot(L, d);
    float cc = dot(L, L) - R * R;
    float h = b * b - cc;
    if (h < 0.0) continue;
    float t = -b - sqrt(h);
    if (t <= 0.0 || t >= best) continue;
    best = t;
    vec3 n = normalize(oo + t * d - M);
    float lat = asin(clamp(n.y, -1.0, 1.0));
    float lon = atan(n.x, n.z);
    float grid = max(smoothstep(0.035, 0.0, abs(fract(lon / 0.5235988 + 0.5) - 0.5) * 0.5235988 * cos(lat)),
                     smoothstep(0.035, 0.0, abs(fract(lat / 0.5235988 + 0.5) - 0.5) * 0.5235988));
    float terrain = 0.55 + 0.45 * fbm3(n * 3.2 + 7.0);
    vec3 tint = lon > 0.0 ? vec3(1.0, 0.72, 0.45) : vec3(0.55, 0.75, 1.0);
    float sun = max(dot(n, normalize(vec3(-0.6, 0.55, -0.35))), 0.0);
    float albedo = terrain * (1.0 - 0.7 * grid);
    // reflected sunlight is a 5800 K spectrum; the tint is applied as a broad-band filter
    c = emit(5800.0, (0.03 + 0.9 * sun) * albedo, Dg) * tint;
    // the prime meridian, painted white, makes the apparent rotation easy to see
    c += emit(6500.0, 1.2 * smoothstep(0.06, 0.0, abs(lon)) * (0.3 + sun), Dg);
  }
  return best;
}

vec3 stars(vec3 n){
  vec3 col = vec3(0.0);
  for (int l = 0; l < 2; l++){
    float sc = l == 0 ? 60.0 : 140.0;
    vec3 q = n * sc;
    vec3 cell = floor(q);
    float h = hash13(cell + float(l) * 17.0);
    if (h < (l == 0 ? 0.9 : 0.86)) continue;
    vec3 ctr = cell + 0.5 + 0.6 * (vec3(hash13(cell + 1.3), hash13(cell + 2.7), hash13(cell + 4.1)) - 0.5);
    // angular distance in the world frame, then on the ship's screen (aberration scales it by 1/D)
    float ang = length(q - ctr) / sc / max(pixR, 1e-7);
    float shape = exp(-ang * ang * 0.9);
    float T = 2800.0 * pow(10.0, hash13(cell + 5.5) * 1.1);
    float eps = (0.03 + 1.6 * pow(hash13(cell + 9.1), 8.0)) * (l == 0 ? 1.0 : 0.5);
    col += emit(T, eps * shape, Dg);
  }
  return col;
}

void main(){
  vec2 p = (uv * res - 0.5 * res) / (0.5 * res.y);
  vec3 dl = normalize(look * vec3(p * tanHalf, 1.0));
  // aberration: ship direction dl → world direction n, using 1 − cos θ′ without cancellation
  float s2 = dl.z > 0.0 ? dot(dl.xy, dl.xy) / (1.0 + dl.z) : 1.0 - dl.z;
  float q = omb + beta * s2;              // 1 − β cos θ′
  Dg = 1.0 / (gamma * q);
  vec3 n = aberr > 0.5 ? vec3(dl.xy * Dg, (omb - s2) / q) : dl;
  n = normalize(n);
  pixR = 2.0 * tanHalf / res.y * (aberr > 0.5 ? Dg : 1.0);
  vec3 oo = vec3(C, camZ);

  vec3 gc, mc;
  float tg = gates > 0.5 ? gateHit(oo, n, gc) : 1e9;
  float tm = moon > 0.5 ? moonHit(oo, n, mc) : 1e9;
  float tStop = min(min(tg, tm), 400.0);
  float trans = 1.0;
  vec3 col = lattice > 0.5 ? traceLattice(oo, n, tStop, trans) : vec3(0.0);
  if (tg < 1e8 || tm < 1e8) col += trans * (tg < tm ? gc : mc);
  else col += trans * (stars(n) + cmb(Dg));
  if (any(isnan(col)) || any(isinf(col))) col = vec3(0.0);
  o = vec4(min(col, vec3(6e4)), 1.0);
}`

export interface FlightView {
  beta: number
  /** 1 − β, exact for speeds near c. */
  omb: number
  gamma: number
  camZ: number
  worldTime: number
  yaw: number
  pitch: number
  fov: number
  aberration: boolean
  doppler: boolean
  beaming: boolean
  lattice: boolean
  gates: boolean
  moon: boolean
  exposure: number
  bloom: number
  adapt: number
  dt: number
}

export class FlightRenderer {
  readonly stage: Stage
  readonly governor = new Governor(1, 0.3, 30)
  private prog: Program
  constructor(canvas: HTMLCanvasElement) {
    this.stage = new Stage(canvas)
    this.prog = this.stage.program(FRAG)
  }
  render(v: FlightView, cw: number, ch: number, scale: number) {
    // Ship frame: forward +z, up +y. Yaw turns about up, pitch about the right-hand axis.
    let fwd: V3 = [0, 0, 1]
    let up: V3 = [0, 1, 0]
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
          .set('look', look)
          .set('tanHalf', Math.tan(v.fov / 2))
          .set('beta', v.beta)
          .set('omb', v.omb)
          .set('gamma', v.gamma)
          .set('camZ', v.camZ)
          .set('tw', v.worldTime)
          .set('aberr', v.aberration ? 1 : 0)
          .set('doppler', v.doppler ? 1 : 0)
          .set('beaming', v.beaming ? 1 : 0)
          .set('lattice', v.lattice ? 1 : 0)
          .set('gates', v.gates ? 1 : 0)
          .set('moon', v.moon ? 1 : 0)
      },
      { exposure: v.exposure, bloom: v.bloom, threshold: 1.2, vignette: 0.25, adapt: v.adapt, dt: v.dt },
    )
  }
  dispose() {
    this.stage.dispose()
  }
}

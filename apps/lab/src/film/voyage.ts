// The film's sky: one full-screen shader that flies through space. It draws a star field and a
// slowly flowing nebula in direction space, dust and streaks that rush past when the ship moves,
// the sky as a fast ship sees it (aberration and Doppler tint), a planet or a star in front of the
// camera, a ray-traced black hole with its disk, and a field of distant reddened galaxies.
// Decoration only: no number on screen comes from this file. The engine supplies those.
import { GLSL_COMMON, Governor, type Program, Stage } from '../lib/gl.ts'
import { dprCap } from '../lib/quality.ts'

export interface Scene {
  /** How fast the dust rushes past, in arbitrary units. */
  speed: number
  /** Streak length of the warp tunnel, 0 to 1. */
  warp: number
  /** Ship speed as a fraction of light, for aberration and Doppler tint of the sky. */
  beta: number
  /** Camera roll, radians. */
  roll: number
  /** Nebula strength and its palette position, 0 to 1. */
  neb: number
  hue: number
  /** Planet or star: alpha, centre x, centre y (screen units, height = 1), radius. */
  body: [number, number, number, number]
  /** 0 is Earth, 1 is a star like the Sun. */
  bodyKind: number
  /** Black hole: alpha, camera distance in horizon radii, inclination (radians), disk brightness. */
  hole: [number, number, number, number]
  /** Distant galaxies and the cosmic reddening of everything, 0 to 1. */
  gal: number
  red: number
  /** Fade to black, 0 to 1. */
  fade: number
  exposure: number
}

export const REST: Scene = {
  speed: 0.25,
  warp: 0,
  beta: 0,
  roll: 0,
  neb: 0.8,
  hue: 0.15,
  body: [0, 0, 0, 0.3],
  bodyKind: 0,
  hole: [0, 30, 0.12, 1],
  gal: 0,
  red: 0,
  fade: 0,
  exposure: 1,
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k
const lerpN = <T extends number[]>(a: T, b: T, k: number) => a.map((x, i) => lerp(x, b[i]!, k)) as T

export function mix(a: Scene, b: Scene, k: number): Scene {
  return {
    speed: lerp(a.speed, b.speed, k),
    warp: lerp(a.warp, b.warp, k),
    beta: lerp(a.beta, b.beta, k),
    roll: lerp(a.roll, b.roll, k),
    neb: lerp(a.neb, b.neb, k),
    hue: lerp(a.hue, b.hue, k),
    // The body slides in from where it would be, rather than fading in place.
    body: lerpN(a.body, b.body, k),
    bodyKind: k < 0.5 ? a.bodyKind : b.bodyKind,
    hole: [lerp(a.hole[0], b.hole[0], k), Math.exp(lerp(Math.log(a.hole[1]), Math.log(b.hole[1]), k)), lerp(a.hole[2], b.hole[2], k), lerp(a.hole[3], b.hole[3], k)],
    gal: lerp(a.gal, b.gal, k),
    red: lerp(a.red, b.red, k),
    fade: lerp(a.fade, b.fade, k),
    exposure: lerp(a.exposure, b.exposure, k),
  }
}

const FRAG = (cheap: boolean) => `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform vec2 res; uniform float time; uniform float travel; uniform float warp; uniform float beta;
uniform float roll; uniform float neb; uniform float hue; uniform vec4 body; uniform float bodyKind;
uniform vec4 hole; uniform float gal; uniform float red; uniform float fade; uniform vec2 look; uniform float px;
${GLSL_COMMON}
#define CHEAP ${cheap ? 1 : 0}

mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }

// The nebula palette: deep teal, violet, a hydrogen pink and a dusty gold, walked by hue.
vec3 palette(float t){
  t = fract(t);
  vec3 a = vec3(0.10, 0.55, 0.62), b = vec3(0.42, 0.22, 0.85), c = vec3(0.95, 0.32, 0.55), d = vec3(0.95, 0.70, 0.35);
  float s = t * 4.0;
  return s < 1.0 ? mix(a, b, s) : s < 2.0 ? mix(b, c, s - 1.0) : s < 3.0 ? mix(c, d, s - 2.0) : mix(d, a, s - 3.0);
}

// Stars on the faces of a cube around the camera, so they stay put as the view turns.
vec3 stars(vec3 d, float scale, float density){
  vec3 a = abs(d);
  vec2 f; float face;
  if (a.x > a.y && a.x > a.z) { f = d.yz / a.x; face = d.x > 0.0 ? 1.0 : 2.0; }
  else if (a.y > a.z) { f = d.xz / a.y; face = d.y > 0.0 ? 3.0 : 4.0; }
  else { f = d.xy / a.z; face = d.z > 0.0 ? 5.0 : 6.0; }
  vec2 g = f * scale;
  vec2 cell = floor(g);
  vec3 col = vec3(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 c = cell + vec2(i, j);
    float h = hash13(vec3(c, face * 17.0 + scale));
    if (h > density) continue;
    vec2 p = c + vec2(hash12(c + face), hash12(c.yx + face * 3.1));
    // Distance in pixels, so every star is a point of light whatever the cell size.
    float r = length(g - p) / scale / px;
    float m = pow(hash12(c * 1.7 + 4.0), 14.0);
    float T = mix(3000.0, 15000.0, pow(hash12(c + 9.0), 0.7));
    float tw = 0.8 + 0.2 * sin(time * (0.7 + h * 2.5) + h * 40.0);
    col += bb(T) * (0.035 + m * 7.0) * tw * exp(-r * r * 1.4);
  }
  return col;
}

vec3 nebula(vec3 d){
  float flow = time * 0.018;
  vec3 p = d * 2.2;
  // Domain warp: the cloud folds through itself slowly, like smoke in still air.
  vec3 q = vec3(fbm3(p + vec3(0.0, flow, 0.0)), fbm3(p + vec3(5.2, -flow, 1.3)), fbm3(p + vec3(1.7, 9.2, flow)));
  float n = fbm3(p + 2.4 * q + vec3(flow * 0.5));
  float band = exp(-pow(dot(d, normalize(vec3(0.25, 1.0, 0.18))) / 0.42, 2.0));
  float dens = pow(smoothstep(0.34, 0.86, n), 1.5) * (0.12 + band);
  float lanes = smoothstep(0.5, 0.72, fbm3(p * 2.3 + q * 3.0));
  vec3 c = palette(hue + q.x * 0.9 - q.z * 0.4 + n * 0.3) * dens * (1.0 - 0.85 * lanes);
  // Bright filaments where the warp folds tightest.
  c += palette(hue + 0.6 + q.y * 0.3) * pow(smoothstep(0.45, 0.8, n), 5.0) * 0.8;
  return c * 0.6;
}

vec3 galaxies(vec3 d){
  vec2 f = vec2(atan(d.x, d.z), asin(clamp(d.y, -1.0, 1.0))) * 9.0;
  vec2 c = floor(f);
  vec3 col = vec3(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 k = c + vec2(i, j);
    if (hash12(k + 3.3) > 0.55) continue;
    vec2 p = k + vec2(hash12(k), hash12(k + 7.0));
    vec2 q = (f - p) * rot(hash12(k + 1.0) * 6.28);
    q.y /= mix(0.25, 0.8, hash12(k + 2.0));
    float s = mix(0.06, 0.2, pow(hash12(k + 5.0), 2.0));
    float r = length(q) / s;
    float arms = 0.6 + 0.4 * sin(atan(q.y, q.x) * 2.0 - r * 3.0);
    col += mix(vec3(1.0, 0.85, 0.7), vec3(0.6, 0.7, 1.0), hash12(k + 8.0)) * (exp(-r * r * 6.0) * 1.2 + exp(-r * 1.6) * arms * 0.25);
  }
  return col * 0.5;
}

// The sky at rest, in a rest-frame direction.
vec3 sky(vec3 d){
  vec3 c = stars(d, 70.0, 0.15) * 0.8 + stars(d, 180.0, 0.08) * 0.4;
#if !CHEAP
  c += stars(d, 28.0, 0.12) * 1.4;
#endif
  c += nebula(d) * neb;
  if (gal > 0.001) c += galaxies(d) * gal;
  return c;
}

// The sky as a ship moving along +z at beta sees it: directions crowd forward, and the light
// ahead is shifted blue and brightened while the light behind dims and reddens.
vec3 shipSky(vec3 d){
  if (beta < 1e-3) return sky(d);
  float g = 1.0 / sqrt(1.0 - beta * beta);
  float cp = d.z;
  float cr = (cp - beta) / (1.0 - beta * cp);
  vec2 t = d.xy / max(length(d.xy), 1e-5);
  float sr = sqrt(max(0.0, 1.0 - cr * cr));
  vec3 r = vec3(t * sr, cr);
  float D = g * (1.0 + beta * cp);
  vec3 c = sky(r);
  float l = log2(D);
  c *= vec3(exp2(-l * 0.9), 1.0, exp2(l * 1.3));
  return c * clamp(D * D, 0.0, 2.2);
}

// Dust and streaks rushing past the camera: points in a cylinder around the path, by depth.
vec3 dust(vec2 p){
  vec3 col = vec3(0.0);
  float r = length(p);
  float a = atan(p.y, p.x);
  for (int k = 0; k < ${cheap ? 2 : 4}; k++) {
    float fk = float(k);
    float n = 34.0 + fk * 23.0;
    float u = a / 6.2831853 * n;
    float cu = floor(u);
    float h = hash12(vec2(cu, fk * 13.0));
    float depth = 1.0 / max(r, 0.02);
    float v = depth * 0.35 + travel * (0.6 + h * 0.8) + h * 50.0;
    float cv = floor(v);
    float hv = hash12(vec2(cu, cv + fk * 31.0));
    if (hv > 0.25) continue;
    float du = abs(fract(u) - 0.5) / n * 6.2831853 * r;
    float len = mix(0.04, 0.9, warp);
    float dv = fract(v) - 0.5;
    float along = smoothstep(len * 0.5, 0.0, abs(dv)) * (1.0 - smoothstep(0.0, 0.5, dv / (len + 0.05)));
    float across = exp(-du * du * 9e4 / (1.0 + warp * 3.0));
    float near = smoothstep(0.02, 0.35, r);
    col += mix(vec3(0.75, 0.85, 1.0), palette(hue + h * 0.4), 0.4) * along * across * near * (0.6 + warp * 2.0);
  }
  return col;
}

// A planet or a star, drawn as a sphere in screen space with its own lighting.
vec4 drawBody(vec2 p){
  vec2 q = (p - body.yz) / body.w;
  float r2 = dot(q, q);
  float rr = sqrt(r2);
  if (bodyKind > 0.5) {
    // A star: granulated surface, darker limb, a soft corona and streamers.
    vec3 hot = bb(5800.0);
    float halo = exp(-max(rr - 1.0, 0.0) * 3.0) * 0.6 + exp(-max(rr - 1.0, 0.0) * 0.9) * 0.18;
    float stream = pow(fbm(vec2(atan(q.y, q.x) * 3.0, rr * 1.2 - time * 0.05)), 3.0) * exp(-max(rr - 1.0, 0.0) * 1.6);
    if (r2 > 1.0) return vec4(hot * (halo + stream * 0.8) * vec3(1.0, 0.9, 0.75), 0.0);
    float z = sqrt(1.0 - r2);
    vec3 n = vec3(q, z);
    // Cells and the dark lanes between them, under the tonemap's shoulder so the texture survives.
    float gran = fbm3(n * 30.0 + vec3(0.0, 0.0, time * 0.08));
    float cells = smoothstep(0.3, 0.75, gran);
    float spots = smoothstep(0.7, 0.78, fbm3(n * 3.0 + 11.0)) * 0.6;
    float limb = pow(z, 0.75);
    vec3 c = hot * mix(vec3(1.0, 0.42, 0.12), vec3(1.0, 0.82, 0.55), limb) * limb * (0.4 + cells * 1.1) * (1.0 - spots) * 1.25;
    return vec4(c, 1.0);
  }
  // Earth: oceans, land, clouds, a terminator, night lights and a thin blue rim.
  vec3 L = normalize(vec3(-0.75, 0.35, 0.55));
  float rim = exp(-max(rr - 1.0, 0.0) * 22.0) * smoothstep(0.92, 1.0, rr);
  if (r2 > 1.0) {
    float lit = clamp(dot(normalize(vec3(q, 0.0)), L) * 0.6 + 0.5, 0.0, 1.0);
    return vec4(vec3(0.3, 0.55, 1.0) * rim * lit * 0.9, 0.0);
  }
  float z = sqrt(1.0 - r2);
  vec3 n = vec3(q, z);
  float spin = time * 0.02;
  vec3 m = vec3(n.x * cos(spin) + n.z * sin(spin), n.y, -n.x * sin(spin) + n.z * cos(spin));
  float land = smoothstep(0.52, 0.56, fbm3(m * 2.4 + 3.0));
  float cloud = smoothstep(0.5, 0.78, fbm3(m * 4.5 + vec3(time * 0.004, 0.0, 0.0)));
  float diff = max(dot(n, L), 0.0);
  vec3 ocean = vec3(0.01, 0.05, 0.14) + vec3(0.02, 0.10, 0.22) * diff;
  vec3 ground = mix(vec3(0.07, 0.10, 0.05), vec3(0.22, 0.18, 0.11), fbm3(m * 9.0));
  vec3 c = mix(ocean, ground, land) * diff * 1.6;
  c = mix(c, vec3(0.9) * diff, cloud * 0.8);
  float spec = pow(max(dot(reflect(-L, n), vec3(0, 0, 1)), 0.0), 40.0) * (1.0 - land) * (1.0 - cloud);
  c += vec3(1.0, 0.9, 0.8) * spec * 0.6;
  float night = smoothstep(0.12, -0.1, dot(n, L));
  float cities = smoothstep(0.62, 0.75, fbm3(m * 22.0)) * land * (1.0 - cloud);
  c += vec3(1.0, 0.7, 0.35) * cities * night * 0.9;
  c += vec3(0.3, 0.55, 1.0) * pow(1.0 - z, 3.0) * (0.15 + diff) * 0.7;
  return vec4(c, 1.0);
}

// A Schwarzschild black hole, horizon radius 1, traced by stepping each ray along the exact
// orbit equation for light, x'' = -1.5 h^2 x / r^5, with a thin glowing disk in the plane y = 0.
vec3 drawHole(vec3 dir){
  float D = hole.y, inc = hole.z;
  vec3 cam = D * vec3(0.0, sin(inc), -cos(inc));
  vec3 fw = normalize(-cam), rt = normalize(cross(vec3(0, 1, 0), fw)), up = cross(fw, rt);
  vec3 v = normalize(rt * dir.x + up * dir.y + fw * dir.z);
  vec3 x = cam;
  vec3 h = cross(x, v);
  float h2 = dot(h, h);
  vec3 col = vec3(0.0);
  float trans = 1.0;
  float far = max(D * 1.3, 24.0);
  for (int i = 0; i < ${cheap ? 80 : 160}; i++) {
    float r = length(x);
    if (r < 1.0) return col;
    float dt = clamp(0.06 * r, 0.02, 1.2);
    vec3 a = -1.5 * h2 * x / pow(r, 5.0);
    vec3 nv = v + a * dt;
    vec3 nx = x + nv * dt;
    if (x.y * nx.y < 0.0) {
      vec3 p = mix(x, nx, x.y / (x.y - nx.y));
      float pr = length(p);
      if (pr > 3.0 && pr < 14.0) {
        float w = sqrt(0.5 / pr);
        vec3 vel = normalize(vec3(-p.z, 0.0, p.x)) * w;
        float gam = 1.0 / sqrt(1.0 - w * w);
        float g = sqrt(max(1.0 - 1.5 / pr, 0.0)) / (gam * (1.0 - dot(vel, -normalize(nv))));
        float T = 9000.0 * pow(pr / 3.0, -0.75) * g;
        float ang = atan(p.z, p.x) + time * 0.6 / pow(pr, 1.5);
        float swirl = 0.55 + 0.75 * fbm(vec2(ang * 3.0, log(pr) * 8.0));
        float edge = smoothstep(3.0, 3.6, pr) * smoothstep(14.0, 8.0, pr);
        float I = edge * swirl * pow(g, 4.0) * pow(3.0 / pr, 2.2) * 1.6 * hole.w;
        col += trans * bb(T) * I;
        trans *= 1.0 - clamp(edge * 0.8, 0.0, 0.95);
      }
    }
    x = nx; v = nv;
    if (r > far && dot(x, v) > 0.0) break;
  }
  // Escaped: the lensed sky, seen from the camera's frame.
  vec3 d = normalize(v);
  vec3 bd = vec3(dot(d, rt), dot(d, up), dot(d, fw));
  return col + trans * sky(bd);
}

void main(){
  vec2 p = (gl_FragCoord.xy - 0.5 * res) / res.y;
  p = rot(roll) * p;
  vec3 dir = normalize(vec3(p, 1.25));
  dir.xz = rot(look.x) * dir.xz;
  dir.yz = rot(look.y) * dir.yz;
  vec3 c;
  if (hole.x > 0.999) c = drawHole(dir);
  else {
    c = shipSky(dir);
    if (hole.x > 0.001) c = mix(c, drawHole(dir), hole.x);
  }
  c += dust(p) * (0.15 + warp * 0.55) * (1.0 - hole.x * 0.8);
  if (body.x > 0.001) {
    vec4 b = drawBody(p);
    c = mix(c, b.rgb, b.a * body.x) + b.rgb * (1.0 - b.a) * body.x;
  }
  // Cosmic stretching: everything dims and reddens as red rises.
  c *= mix(vec3(1.0), vec3(1.25, 0.62, 0.38), red) * (1.0 - red * 0.35);
  c *= 1.0 - fade;
  o = vec4(c, 1.0);
}`

export class Voyage {
  private stage: Stage
  private prog: Program
  private gov: Governor
  private travel = 0
  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly cheap = false,
  ) {
    this.stage = new Stage(canvas)
    this.prog = this.stage.program(FRAG(cheap))
    this.gov = cheap ? new Governor(1, 0.5, 22) : new Governor(1, 0.35, 24)
  }
  /** Draws one frame of scene `s` at time `t` seconds; `dt` advances the dust. */
  draw(s: Scene, t: number, dt: number, look: [number, number] = [0, 0]) {
    const c = this.canvas
    const dpr = dprCap(this.cheap ? 1 : 2)
    const cw = Math.max(16, Math.round(c.clientWidth * dpr))
    const ch = Math.max(16, Math.round(c.clientHeight * dpr))
    const scale = this.gov.tick(dt * 1000)
    this.travel += s.speed * dt * (1 + s.warp * 6)
    this.stage.frame(
      cw,
      ch,
      scale,
      this.prog,
      (p, w, h) => {
        p.set('res', [w, h])
          .set('time', t)
          .set('travel', this.travel)
          .set('warp', s.warp)
          .set('beta', s.beta)
          .set('roll', s.roll)
          .set('neb', s.neb)
          .set('hue', s.hue)
          .set('body', s.body)
          .set('bodyKind', s.bodyKind)
          .set('hole', s.hole)
          .set('gal', s.gal)
          .set('red', s.red)
          .set('fade', s.fade)
          .set('look', look)
          .set('px', 1 / (1.25 * h))
      },
      { exposure: s.exposure * 1.1, bloom: 0.9, threshold: 0.8, vignette: 0.5, tonemap: true },
      t,
    )
  }
  dispose() {
    this.stage.dispose()
  }
}

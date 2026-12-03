// The planets and moons up close, drawn sharp at full resolution over the scene. Each world's face is
// baked once into a texture array (albedo and relief, 1024 x 512, mipmapped), so a disc of a hundred
// pixels shows real belts, maria, craters and clouds instead of noise evaluated per pixel at a third of
// the resolution. Then every body is ray-traced as a sphere in its own scissor box: antialiased limb,
// relief lighting, limb darkening, atmosphere, Saturn's rings, and the shadows bodies cast on each other.
// Everything here is decoration: the positions are the engine's, the looks are pictures.

import { GLSL_COMMON, Program } from '../lib/gl.ts'
import type { Body, SystemScene } from './render.ts'

/** Texture layers, one per world's face. */
export const TEX = {
  mercury: 0,
  venus: 1,
  earth: 2,
  // 3 holds the Earth's clouds and city lights
  moon: 4,
  mars: 5,
  jupiter: 6,
  saturn: 7,
  uranus: 8,
  neptune: 9,
  io: 10,
  europa: 11,
  ganymede: 12,
  callisto: 13,
  titan: 14,
  icy: 15,
  rock: 16,
  iapetus: 17,
} as const
const LAYERS = 18

/** Photographic maps (public/maps) that replace a baked face once they load, and the relief drawn from
 * their brightness. Solar System Scope textures, CC BY 4.0. The baked face shows until then, and stays for
 * the moons without one. */
const PHOTO: Partial<Record<number, { file: string; bump: number }>> = {
  [TEX.mercury]: { file: 'mercury.jpg', bump: 0.035 },
  [TEX.venus]: { file: 'venus.jpg', bump: 0 },
  [TEX.earth]: { file: 'earth.jpg', bump: 0 },
  [TEX.moon]: { file: 'moon.jpg', bump: 0.035 },
  [TEX.mars]: { file: 'mars.jpg', bump: 0.02 },
  [TEX.jupiter]: { file: 'jupiter.jpg', bump: 0 },
  [TEX.saturn]: { file: 'saturn.jpg', bump: 0 },
  [TEX.uranus]: { file: 'uranus.jpg', bump: 0 },
  [TEX.neptune]: { file: 'neptune.jpg', bump: 0 },
}
const MAPS = `${import.meta.env.BASE_URL}maps/`
const TW = 1024
const TH = 512

/** How each face is lit: 0 dusty regolith, 1 ice, 2 the Earth, 3 a giant's clouds, 4 a hazy world, 5 Mars. */
interface Look {
  type: number
  bump: number
  /** Atmosphere colour, scale height (radii) and strength. */
  atm?: [number, number, number, number, number]
}
const LOOKS: Look[] = []
const look = (l: number, v: Look) => (LOOKS[l] = v)
look(TEX.mercury, { type: 0, bump: 0.05 })
look(TEX.venus, { type: 4, bump: 0.004, atm: [1, 0.9, 0.72, 0.03, 0.8] })
look(TEX.earth, { type: 2, bump: 0.05, atm: [0.3, 0.56, 1, 0.02, 1] })
look(3, { type: 2, bump: 0 })
look(TEX.moon, { type: 0, bump: 0.05 })
look(TEX.mars, { type: 5, bump: 0.05, atm: [0.95, 0.62, 0.45, 0.01, 0.45] })
look(TEX.jupiter, { type: 3, bump: 0.012, atm: [0.9, 0.82, 0.72, 0.014, 0.35] })
look(TEX.saturn, { type: 3, bump: 0.008, atm: [0.92, 0.84, 0.66, 0.014, 0.35] })
look(TEX.uranus, { type: 3, bump: 0.002, atm: [0.62, 0.9, 1, 0.018, 0.55] })
look(TEX.neptune, { type: 3, bump: 0.006, atm: [0.4, 0.62, 1, 0.018, 0.6] })
look(TEX.io, { type: 1, bump: 0.03 })
look(TEX.europa, { type: 1, bump: 0.025 })
look(TEX.ganymede, { type: 1, bump: 0.04 })
look(TEX.callisto, { type: 0, bump: 0.05 })
look(TEX.titan, { type: 4, bump: 0, atm: [0.95, 0.66, 0.32, 0.06, 1] })
look(TEX.icy, { type: 1, bump: 0.05 })
look(TEX.rock, { type: 0, bump: 0.07 })
look(TEX.iapetus, { type: 1, bump: 0.05 })

const BAKE = `#version 300 es
precision highp float;
precision highp int;
in vec2 uv;
uniform int layer;
layout(location = 0) out vec4 oA;
layout(location = 1) out vec4 oH;
const float PI = 3.14159265359;

vec3 h33(vec3 p){ p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx) * 2.0 - 1.0; }
float h31(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float ss(float a, float b, float x){ float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
// gradient noise, about -1..1
float gn(vec3 p){
  vec3 i = floor(p); vec3 f = p - i;
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = dot(h33(i), f);
  float b = dot(h33(i + vec3(1, 0, 0)), f - vec3(1, 0, 0));
  float c = dot(h33(i + vec3(0, 1, 0)), f - vec3(0, 1, 0));
  float d = dot(h33(i + vec3(1, 1, 0)), f - vec3(1, 1, 0));
  float e = dot(h33(i + vec3(0, 0, 1)), f - vec3(0, 0, 1));
  float g = dot(h33(i + vec3(1, 0, 1)), f - vec3(1, 0, 1));
  float h = dot(h33(i + vec3(0, 1, 1)), f - vec3(0, 1, 1));
  float k = dot(h33(i + vec3(1, 1, 1)), f - vec3(1, 1, 1));
  return 1.6 * mix(mix(mix(a, b, u.x), mix(c, d, u.x), u.y), mix(mix(e, g, u.x), mix(h, k, u.x), u.y), u.z);
}
const mat3 RM = mat3(0.00, 0.80, 0.60, -0.80, 0.36, -0.48, -0.60, -0.48, 0.64);
float fbmS(vec3 p, int oct){ float s = 0.0, a = 0.5; for (int i = 0; i < 9; i++){ if (i >= oct) break; s += a * gn(p); p = RM * p * 2.03 + 0.17; a *= 0.5; } return s; }
float ridged(vec3 p, int oct){ float s = 0.0, a = 0.5, w = 1.0;
  for (int i = 0; i < 8; i++){ if (i >= oct) break; float n = 1.0 - abs(gn(p)); n *= n; s += a * n * w; w = clamp(n * 1.6, 0.0, 1.0); p = RM * p * 2.1 + 0.31; a *= 0.5; }
  return s; }
float wrapD(float x){ return x - 360.0 * floor(x / 360.0 + 0.5); }
vec3 dirOf(float la, float lo){ la = radians(la); lo = radians(lo); return vec3(cos(la) * cos(lo), cos(la) * sin(lo), sin(la)); }
float adeg(vec3 p, vec3 c){ return degrees(acos(clamp(dot(p, c), -1.0, 1.0))); }
float basin(vec3 p, float la, float lo, float r, float wob){
  float d = adeg(p, dirOf(la, lo));
  float e = r * (1.0 + wob * fbmS(p * 4.0 + la * 0.13, 4));
  return 1.0 - ss(e * 0.82, e * 1.06, d);
}
// bright streaks thrown out from a young crater at c, falling off over len radians
float rays(vec3 p, vec3 c, float len, float seed){
  float d = acos(clamp(dot(p, c), -1.0, 1.0));
  vec3 t1 = normalize(cross(c, abs(c.z) < 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0)));
  vec3 t2 = cross(c, t1);
  float az = atan(dot(p, t2), dot(p, t1));
  float s = gn(vec3(cos(az) * 11.0, sin(az) * 11.0, seed)) + 0.6 * gn(vec3(cos(az) * 33.0, sin(az) * 33.0, seed + 4.0));
  float streak = ss(0.15, 0.95, s) * (0.7 + 0.3 * gn(p * 40.0 + seed));
  return streak * exp(-d / len) * ss(0.004, 0.03, d) + 0.7 * exp(-pow(d / (len * 0.1), 2.0));
}
// one octave of craters: bowls, raised rims, central peaks, ejecta; y is the brightness of the fresh ones
vec2 craters(vec3 p, float freq, float dens, float seed){
  vec3 q = p * freq + seed * 7.31;
  vec3 i = floor(q); vec3 f = q - i;
  float h = 0.0, b = 0.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(float(x), float(y), float(z));
    vec3 id = i + g;
    if (h31(id + 3.7) > dens) continue;
    vec3 ctr = g + 0.5 + 0.32 * h33(id);
    float rad = mix(0.15, 0.46, pow(h31(id + 9.1), 1.7));
    float d = length(f - ctr) / rad;
    if (d > 2.6) continue;
    float fade = 1.0 - ss(2.0, 2.6, d);
    float bowl = d < 1.0 ? (d * d - 1.0) * 0.85 : 0.0;
    float big = ss(0.28, 0.44, rad);
    float floorF = d < 1.0 ? big * 0.45 * ss(0.75, 0.2, d) : 0.0;
    float peak = d < 1.0 ? 0.4 * big * exp(-d * d * 40.0) : 0.0;
    float rim = 0.42 * exp(-pow((d - 1.0) * 3.4, 2.0));
    float ej = d > 1.0 ? 0.1 * exp(-(d - 1.0) * 2.5) : 0.0;
    h += (bowl + floorF + peak + rim + ej) * rad * fade;
    float fresh = step(h31(id + 5.5), 0.14);
    b += fresh * (d < 1.0 ? 0.3 : 0.6 * exp(-(d - 1.0) * 1.7)) * fade;
  }
  return vec2(h * 4.0 / freq, b);
}
vec2 field(vec3 p, float dens, float seed){
  vec2 s = craters(p, 3.0, dens * 0.5, seed);
  s += craters(p, 7.0, dens * 0.75, seed + 1.0);
  s += craters(p, 15.0, dens, seed + 2.0);
  s += craters(p, 32.0, dens, seed + 3.0) * vec2(0.9, 0.8);
  return s;
}
float band(float x, float c, float hw){ return 1.0 - ss(hw - 0.8, hw + 1.2, abs(x - c)); }

vec3 gA; float gX; float gH;

void moon(vec3 p, float la, float lo){
  float m = 0.0;
  m = max(m, basin(p, 33.0, -18.0, 17.0, 0.18));
  m = max(m, basin(p, 28.0, 17.5, 9.5, 0.15));
  m = max(m, basin(p, 8.5, 31.0, 11.0, 0.25));
  m = max(m, basin(p, 17.0, 59.0, 7.0, 0.1));
  m = max(m, basin(p, -7.8, 51.3, 8.0, 0.3));
  m = max(m, basin(p, -15.2, 35.5, 5.0, 0.15));
  m = max(m, basin(p, -21.3, -16.6, 9.0, 0.3));
  m = max(m, basin(p, -24.4, -38.6, 5.0, 0.15));
  m = max(m, basin(p, 15.0, -57.0, 21.0, 0.4));
  m = max(m, basin(p, -3.0, -24.0, 7.0, 0.35));
  m = max(m, basin(p, 56.0, -12.0, 5.5, 0.3));
  m = max(m, basin(p, 57.0, 18.0, 5.0, 0.3));
  m = max(m, basin(p, 2.0, 86.0, 4.5, 0.2));
  m = max(m, basin(p, -20.0, -95.0, 3.5, 0.1));
  m = max(m, basin(p, 27.0, 147.0, 3.0, 0.2) * 0.8);
  m = max(m, basin(p, -40.0, 165.0, 9.0, 0.5) * 0.35);
  float n1 = fbmS(p * 3.0, 6);
  float n2 = fbmS(p * 14.0 + 5.0, 4);
  vec3 hi = vec3(0.62, 0.6, 0.57) * (0.86 + 0.2 * n1 + 0.08 * n2);
  vec3 ma = mix(vec3(0.15, 0.155, 0.165), vec3(0.23, 0.205, 0.17), clamp(0.5 + 0.9 * fbmS(p * 5.0 + 2.0, 5), 0.0, 1.0));
  vec2 cr = field(p, 0.62, 1.0) * (1.0 - 0.75 * m);
  vec3 a = mix(hi, ma, m);
  a += vec3(0.3) * cr.y;
  float ry = rays(p, dirOf(-43.3, -11.2), 0.6, 1.0) + 0.7 * rays(p, dirOf(9.6, -20.1), 0.25, 2.0) + 0.5 * rays(p, dirOf(8.1, -38.0), 0.16, 3.0)
    + 0.7 * rays(p, dirOf(23.7, -47.4), 0.08, 4.0) + 0.5 * rays(p, dirOf(-8.9, 61.1), 0.12, 5.0) + 0.5 * rays(p, dirOf(-5.0, 120.0), 0.3, 6.0);
  a += vec3(0.32, 0.315, 0.3) * ry;
  gA = a; gX = 0.0;
  gH = cr.x - 0.2 * m + 0.02 * n1 + 0.004 * n2;
}

void mercury(vec3 p, float la, float lo){
  float n1 = fbmS(p * 2.5 + 3.0, 6);
  float pl = ss(0.05, 0.25, fbmS(p * 1.5 + 8.0, 4));
  vec2 cr = field(p, 0.88, 7.0) * (1.0 - 0.5 * pl);
  vec3 a = vec3(0.44, 0.41, 0.38) * (0.84 + 0.25 * n1);
  a = mix(a, vec3(0.33, 0.31, 0.28), pl * 0.6);
  float cal = basin(p, 31.0, 160.0, 14.0, 0.1);
  a = mix(a, vec3(0.52, 0.46, 0.38), cal * 0.7);
  a += vec3(0.36, 0.37, 0.39) * cr.y;
  a += vec3(0.3) * (rays(p, dirOf(-58.0, -20.0), 0.35, 11.0) + 0.8 * rays(p, dirOf(15.0, -140.0), 0.25, 12.0) + 0.7 * rays(p, dirOf(-12.0, 80.0), 0.2, 13.0));
  gA = a; gX = 0.0;
  gH = cr.x + 0.03 * n1 - 0.05 * cal;
}

void venus(vec3 p, float la, float lo){
  float t = fbmS(vec3(p.xy * 2.0, p.z * 6.0) + 2.0, 6);
  float fine = fbmS(vec3(p.xy * 5.0, p.z * 25.0) + t, 5);
  float s = radians(lo) - 1.2 * sin(abs(radians(la))) + t * 1.4;
  float dark = ss(0.35, 1.0, 0.5 + 0.5 * cos(s)) * (1.0 - ss(50.0, 72.0, abs(la)));
  vec3 a = mix(vec3(0.93, 0.85, 0.63), vec3(0.7, 0.58, 0.38), dark * 0.5 + 0.14 * fine);
  a = mix(a, vec3(0.96, 0.92, 0.8), ss(58.0, 75.0, abs(la)) * 0.5);
  gA = a; gX = 0.0; gH = 0.05 * fine;
}

float earthC(vec3 p, out vec3 q){
  vec3 w = vec3(fbmS(p * 1.2 + 1.7, 4), fbmS(p * 1.2 + 9.2, 4), fbmS(p * 1.2 + 4.4, 4));
  q = p + 0.6 * w;
  float c = fbmS(q * 1.7 + 0.3, 7) + 0.3 * fbmS(q * 0.6 + 3.0, 3);
  float la = degrees(asin(p.z));
  c -= 0.18 * ss(72.0, 86.0, la);
  c = max(c, ss(-66.0, -74.0, la) * (0.2 + 0.05 * fbmS(p * 6.0, 3)));
  return c - 0.07;
}
void earthBiome(vec3 p, float la, vec3 q, float e, out float T, out float M, out float mt){
  mt = ridged(q * 3.5 + 2.0, 6) * ss(0.0, 0.22, e);
  T = 1.0 - pow(abs(la) / 90.0, 1.3) * 1.25 - max(e, 0.0) * 1.2 - mt * 0.45 + 0.08 * fbmS(p * 3.0, 3);
  M = 0.5 + 0.6 * fbmS(q * 2.5 + 7.0, 5) - 0.5 * exp(-pow((abs(la) - 24.0) / 10.0, 2.0)) + 0.25 * exp(-pow(la / 10.0, 2.0)) + 0.18 * ss(0.12, 0.0, e);
}
void earth(vec3 p, float la, float lo){
  vec3 q; float e = earthC(p, q);
  float T, M, mt; earthBiome(p, la, q, e, T, M, mt);
  float land = ss(-0.004, 0.004, e);
  vec3 desert = mix(vec3(0.5, 0.38, 0.24), vec3(0.44, 0.27, 0.15), ss(-0.2, 0.3, fbmS(q * 4.0 + 1.0, 4)));
  vec3 g = mix(desert, vec3(0.2, 0.18, 0.1), ss(0.12, 0.32, M));
  g = mix(g, vec3(0.1, 0.13, 0.055), ss(0.3, 0.5, M));
  g = mix(g, vec3(0.04, 0.075, 0.03), ss(0.5, 0.75, M) * ss(0.3, 0.6, T));
  g = mix(g, vec3(0.2, 0.19, 0.16), ss(0.42, 0.26, T));
  g = mix(g, vec3(0.24, 0.21, 0.18), ss(0.3, 0.6, mt) * 0.6);
  g *= 0.82 + 0.35 * fbmS(p * 30.0, 3);
  g = mix(g, vec3(0.86, 0.89, 0.93), ss(0.14, 0.04, T));
  vec3 sea = mix(vec3(0.006, 0.022, 0.06), vec3(0.02, 0.085, 0.11), ss(-0.12, 0.0, e) * (0.6 + 0.4 * ss(25.0, 5.0, abs(la))));
  float ice = ss(0.12, 0.04, T + 0.06 * gn(p * 12.0)) * (1.0 - land);
  sea = mix(sea, vec3(0.72, 0.78, 0.84), ice);
  gA = mix(sea, g, land);
  gX = (1.0 - land) * (1.0 - ice);
  gH = land * (max(e, 0.0) * 0.4 + mt * 0.3 + 0.01 * fbmS(p * 40.0, 3));
}
void earthAux(vec3 p, float la, float lo){
  // clouds wound round a few storms
  vec3 q = p;
  vec3 cs[6] = vec3[6](dirOf(52.0, -32.0), dirOf(-50.0, 60.0), dirOf(-56.0, -120.0), dirOf(47.0, 150.0), dirOf(17.0, -62.0), dirOf(-14.0, 95.0));
  float sz[6] = float[6](14.0, 16.0, 13.0, 12.0, 5.0, 4.5);
  for (int k = 0; k < 6; k++) {
    float d = adeg(q, cs[k]) / sz[k];
    if (d < 1.0) {
      float sgn = cs[k].z > 0.0 ? 1.0 : -1.0;
      float ang = sgn * 5.0 * pow(1.0 - d, 2.0);
      vec3 c = cs[k];
      q = q * cos(ang) + cross(c, q) * sin(ang) + c * dot(c, q) * (1.0 - cos(ang));
    }
  }
  float n = fbmS(vec3(q.x * 2.6, q.y * 2.6, q.z * 4.5) + 3.0, 7);
  float det = fbmS(q * 22.0 + 1.0, 4);
  float lat = la;
  float bandK = 0.32 * exp(-pow((lat - 5.0) / 7.0, 2.0)) - 0.28 * exp(-pow((abs(lat) - 24.0) / 9.0, 2.0)) + 0.22 * exp(-pow((abs(lat) - 55.0) / 12.0, 2.0)) + 0.12 * ss(62.0, 80.0, abs(lat));
  float eye = 0.0;
  for (int k = 0; k < 6; k++) { float d = adeg(p, cs[k]) / sz[k]; bandK += 0.25 * ss(1.0, 0.25, d); eye = max(eye, ss(0.06, 0.0, d) * step(sz[k], 6.0)); }
  float cover = ss(0.02, 0.42, n + bandK + 0.12 * det - 0.02) * (1.0 - eye);
  // city lights: temperate, wet land, crowded on the coasts
  vec3 qq; float e = earthC(p, qq);
  float T, M, mt; earthBiome(p, la, qq, e, T, M, mt);
  float land = ss(0.0, 0.01, e);
  float hab = ss(0.3, 0.55, T) * ss(0.15, 0.4, M) * (1.0 - ss(0.2, 0.45, mt));
  float coast = 0.35 + ss(0.15, 0.0, e);
  float clump = pow(clamp(fbmS(p * 9.0 + 3.0, 4) + 0.35, 0.0, 1.0), 2.0);
  float pts = ss(0.25, 0.75, gn(p * 140.0) + 0.6 * gn(p * 47.0));
  float city = clamp(land * hab * coast * clump * (0.3 + pts) * 2.2, 0.0, 1.0);
  gA = vec3(cover, city, 0.0); gX = 0.0; gH = 0.0;
}

void mars(vec3 p, float la, float lo){
  float n1 = fbmS(p * 2.0 + 1.0, 7);
  float n2 = fbmS(p * 6.0 + 4.0, 5);
  float dk = ss(0.0, 0.25, fbmS(p * 1.6 + 11.0, 6)) * exp(-pow((la + 18.0) / 15.0, 2.0)) * 1.3;
  dk = max(dk, basin(p, 9.0, 69.0, 10.0, 0.45));
  dk = max(dk, basin(p, 46.0, -30.0, 13.0, 0.4) * 0.85);
  dk = max(dk, basin(p, -25.0, -40.0, 12.0, 0.5) * 0.8);
  dk = max(dk, basin(p, -20.0, 130.0, 13.0, 0.5) * 0.7);
  dk = max(dk, basin(p, -8.0, 10.0, 10.0, 0.5) * 0.75);
  dk = max(dk, basin(p, -15.0, -95.0, 6.0, 0.6) * 0.5);
  dk = clamp(dk * ss(-0.35, 0.15, n2), 0.0, 1.0);
  vec3 a = mix(vec3(0.72, 0.4, 0.2) * (0.9 + 0.2 * n2), vec3(0.3, 0.18, 0.11) * (0.9 + 0.3 * n1), dk);
  float hel = basin(p, -42.0, 70.0, 17.0, 0.1);
  float arg = basin(p, -50.0, -42.0, 8.0, 0.1);
  a = mix(a, vec3(0.8, 0.52, 0.32), max(hel * 0.6, arg * 0.4));
  float th = exp(-pow(adeg(p, dirOf(2.0, -110.0)) / 22.0, 2.0));
  float om = adeg(p, dirOf(18.6, -134.0));
  float olymp = exp(-pow(om / 5.5, 2.0)) - 0.3 * exp(-pow(om / 0.9, 2.0));
  float cones = exp(-pow(adeg(p, dirOf(-8.3, -120.5)) / 2.8, 2.0)) + exp(-pow(adeg(p, dirOf(1.5, -113.0)) / 2.6, 2.0)) + exp(-pow(adeg(p, dirOf(11.9, -104.5)) / 2.6, 2.0));
  float dl = la - (-8.0 + 2.5 * sin((lo + 75.0) * 0.08)) + 1.2 * fbmS(p * 9.0, 3);
  float wv = 0.9 + 1.4 * ss(-95.0, -75.0, lo) * ss(-40.0, -60.0, lo);
  float vm = ss(wv, wv * 0.25, abs(dl)) * ss(-115.0, -102.0, lo) * ss(-32.0, -45.0, lo);
  a = mix(a, vec3(0.34, 0.2, 0.13), vm * 0.55);
  a = mix(a, vec3(0.78, 0.5, 0.3), olymp * 0.3);
  float south = ss(25.0, -15.0, la + 18.0 * sin(radians(lo) + 0.6));
  vec2 cr = field(p, 0.55, 21.0) * mix(0.3, 1.0, south) * (1.0 - hel * 0.6);
  a += vec3(0.12, 0.08, 0.06) * cr.y;
  float capN = ss(76.0, 80.0, la + 3.0 * n2 + 2.0 * sin(radians(lo) * 3.0));
  float capS = ss(7.5, 4.5, adeg(p, dirOf(-87.0, -45.0)) + 2.0 * n2);
  a = mix(a, vec3(0.92, 0.9, 0.87), max(capN, capS));
  gA = a; gX = 0.0;
  gH = 0.06 * n1 + 0.4 * th + 1.2 * olymp + 0.45 * cones - 0.35 * vm - 0.3 * hel - 0.15 * arg + 0.12 * south + cr.x + 0.05 * max(capN, capS);
}

void jupiter(vec3 p, float la, float lo){
  float t1 = fbmS(vec3(p.xy * 3.0, p.z * 13.0) + 3.0, 6);
  float t2 = fbmS(vec3(p.xy * 7.0, p.z * 45.0) + t1 * 1.5, 5);
  float Lw = la + 2.6 * t1 + 0.7 * t2;
  float belt = 0.0;
  belt = max(belt, band(Lw, 12.5, 5.2));
  belt = max(belt, band(Lw, -13.5, 6.2));
  belt = max(belt, band(Lw, 27.5, 3.0) * 0.7);
  belt = max(belt, band(Lw, -31.0, 3.8) * 0.65);
  belt = max(belt, band(Lw, 37.0, 2.2) * 0.5);
  belt = max(belt, band(Lw, -41.5, 2.6) * 0.55);
  belt = max(belt, band(Lw, 44.5, 1.6) * 0.45);
  belt = max(belt, band(Lw, -49.0, 2.0) * 0.45);
  belt = max(belt, band(Lw, 0.0, 1.1) * 0.25);
  // the Great Red Spot, its hollow in the south belt, and its pale collar
  float dx = wrapD(lo - 40.0) * cos(radians(la));
  float dy = la + 22.5;
  float d0 = length(vec2(dx / 7.5, dy / 4.6));
  float ang = 2.6 * ss(1.3, 0.0, d0);
  vec2 sw = mat2(cos(ang), sin(ang), -sin(ang), cos(ang)) * vec2(dx, dy);
  float sn = fbmS(vec3(sw * 0.35, 4.0), 5);
  float spot = ss(1.04, 0.85, d0 + 0.07 * sn);
  belt *= 1.0 - 0.85 * ss(2.0, 1.15, length(vec2(dx / 9.5, dy / 5.5)));
  vec3 zone = vec3(0.86, 0.8, 0.68) * (0.9 + 0.12 * t2);
  vec3 bc = mix(vec3(0.42, 0.25, 0.15), vec3(0.62, 0.42, 0.28), clamp(0.5 + 0.9 * t2, 0.0, 1.0));
  vec3 a = mix(zone, bc, belt);
  // the equatorial zone's tawny haze and the dark blue-grey festoons on the north belt's edge
  a = mix(a, vec3(0.8, 0.66, 0.48), band(Lw, 0.0, 6.0) * 0.35);
  float fest = ss(0.55, 1.0, sin(radians(lo) * 13.0 + t1 * 3.0)) * exp(-pow((la - 6.5) / 2.2, 2.0)) * ss(-0.2, 0.4, t2);
  a = mix(a, vec3(0.28, 0.3, 0.36), fest * 0.7);
  float pol = ss(46.0, 64.0, abs(Lw));
  a = mix(a, vec3(0.5, 0.46, 0.42) * (0.85 + 0.3 * t1), pol);
  vec3 red = mix(vec3(0.6, 0.27, 0.14), vec3(0.76, 0.43, 0.26), clamp(0.5 + sn, 0.0, 1.0));
  a = mix(a, vec3(0.9, 0.86, 0.78), exp(-pow((d0 - 1.12) / 0.14, 2.0)) * 0.6);
  a = mix(a, red, spot);
  // white ovals in the south temperate belt, dark barges in the north belt
  for (int k = 0; k < 4; k++) {
    float lk = -120.0 + 70.0 * float(k) + 15.0 * float(k * k % 3);
    float de = length(vec2(wrapD(lo - lk) * cos(radians(la)) / 2.8, (la + 33.5) / 1.9));
    a = mix(a, vec3(0.94, 0.92, 0.88), ss(1.0, 0.5, de + 0.15 * t2));
    float db = length(vec2(wrapD(lo - lk - 30.0) * cos(radians(la)) / 3.2, (la - 16.5) / 1.2));
    a = mix(a, vec3(0.32, 0.18, 0.12), ss(1.0, 0.4, db) * 0.8);
  }
  gA = a; gX = 0.0;
  gH = dot(a, vec3(0.33)) * 0.5 + 0.08 * t2;
}

void saturn(vec3 p, float la, float lo){
  float t1 = fbmS(vec3(p.xy * 2.5, p.z * 14.0) + 7.0, 5);
  float t2 = fbmS(vec3(p.xy * 6.0, p.z * 50.0) + 2.0, 4);
  float Lw = la + 1.6 * t1;
  float belt = 0.0;
  belt = max(belt, band(Lw, 19.0, 5.0) * 0.8);
  belt = max(belt, band(Lw, -20.0, 5.5) * 0.8);
  belt = max(belt, band(Lw, 34.0, 3.0) * 0.55);
  belt = max(belt, band(Lw, -36.0, 3.5) * 0.55);
  belt = max(belt, band(Lw, 46.0, 2.2) * 0.45);
  belt = max(belt, band(Lw, -48.0, 2.5) * 0.45);
  belt = max(belt, band(Lw, 60.0, 3.0) * 0.4);
  belt = max(belt, band(Lw, -62.0, 3.0) * 0.4);
  vec3 a = mix(vec3(0.88, 0.78, 0.56), vec3(0.7, 0.56, 0.35), belt);
  a *= 0.94 + 0.08 * t2 + 0.03 * sin(radians(Lw) * 60.0);
  a = mix(a, vec3(0.94, 0.88, 0.7), band(Lw, 0.0, 8.0) * 0.4);
  float rr = 90.0 - la;
  float ph = mod(radians(lo) + 0.5236, 1.0472) - 0.5236;
  float hx = 13.0 / cos(ph);
  float inside = ss(hx + 0.6, hx - 0.6, rr);
  a = mix(a, vec3(0.5, 0.55, 0.58) * (0.9 + 0.2 * t1), inside * 0.8);
  a = mix(a, vec3(0.42, 0.38, 0.32), exp(-pow((rr - hx) / 0.7, 2.0)) * 0.6);
  a = mix(a, vec3(0.3, 0.32, 0.35), ss(2.5, 0.5, rr));
  a = mix(a, vec3(0.6, 0.56, 0.48), ss(68.0, 85.0, -la) * 0.6);
  gA = a; gX = 0.0;
  gH = dot(a, vec3(0.33)) * 0.4 + 0.05 * t2;
}

void uranus(vec3 p, float la, float lo){
  float t = fbmS(vec3(p.xy * 2.0, p.z * 10.0) + 4.0, 4);
  vec3 a = vec3(0.6, 0.83, 0.86) * (0.97 + 0.03 * sin(radians(la) * 9.0 + t));
  a = mix(a, vec3(0.74, 0.92, 0.93), ss(38.0, 70.0, la) * 0.8);
  a = mix(a, vec3(0.52, 0.76, 0.82), ss(-20.0, -60.0, la) * 0.4);
  gA = a; gX = 0.0; gH = 0.02 * t;
}

void neptune(vec3 p, float la, float lo){
  float t1 = fbmS(vec3(p.xy * 2.0, p.z * 8.0) + 1.0, 6);
  float Lw = la + 4.0 * t1;
  vec3 a = mix(vec3(0.17, 0.3, 0.8), vec3(0.26, 0.44, 0.9), 0.5 + 0.5 * sin(radians(Lw) * 7.0));
  a = mix(a, vec3(0.1, 0.17, 0.5), band(Lw, -65.0, 6.0) * 0.6);
  a = mix(a, vec3(0.3, 0.5, 0.92), band(Lw, 0.0, 10.0) * 0.3);
  vec2 q = vec2(wrapD(lo - 40.0) * cos(radians(la)), la + 22.0);
  float d = length(q / vec2(9.0, 4.5));
  a = mix(a, vec3(0.05, 0.09, 0.36), ss(1.05, 0.78, d + 0.12 * t1));
  float d2 = length((q - vec2(4.0, -6.0)) / vec2(8.0, 1.3));
  a = mix(a, vec3(0.92, 0.95, 1.0), ss(1.0, 0.35, d2 + 0.3 * t1) * 0.9);
  float s = ss(0.2, 0.55, fbmS(vec3(p.xy * 3.0, p.z * 28.0) + 5.0, 5)) * (band(Lw, 27.0, 6.0) + band(Lw, -40.0, 4.0) * 0.7);
  a = mix(a, vec3(0.92, 0.95, 1.0), s * 0.85);
  float d3 = length(vec2(wrapD(lo - 150.0) * cos(radians(la)) / 3.0, (la + 42.0) / 1.5));
  a = mix(a, vec3(0.9, 0.93, 1.0), ss(1.0, 0.3, d3));
  gA = a; gX = 0.0; gH = s * 0.15 + 0.03 * t1;
}

vec2 volc(vec3 p){
  vec3 q = p * 5.0 + 3.3; vec3 i = floor(q); vec3 f = q - i;
  float dk = 0.0, halo = 0.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(float(x), float(y), float(z));
    vec3 id = i + g;
    if (h31(id + 1.3) > 0.6) continue;
    vec3 c = g + 0.5 + 0.3 * h33(id);
    float d = length(f - c);
    float s = mix(0.025, 0.07, h31(id + 2.1));
    dk = max(dk, ss(s, s * 0.5, d));
    halo = max(halo, exp(-pow((d - s * 3.5) / (s * 1.3), 2.0)) * step(h31(id + 4.4), 0.45) + 0.45 * ss(s * 4.0, s, d));
  }
  return vec2(dk, halo);
}
void io(vec3 p, float la, float lo){
  float n1 = fbmS(p * 2.5 + 1.0, 6);
  float n2 = fbmS(p * 7.0 + 4.0, 5);
  vec3 a = mix(vec3(0.82, 0.72, 0.3), vec3(0.74, 0.46, 0.17), ss(-0.1, 0.35, n1));
  a = mix(a, vec3(0.9, 0.88, 0.74), ss(0.15, 0.45, n2) * 0.7);
  a = mix(a, vec3(0.55, 0.58, 0.34), ss(0.3, 0.5, fbmS(p * 4.0 + 9.0, 4)) * 0.4);
  a = mix(a, vec3(0.42, 0.27, 0.16) * (0.9 + 0.2 * n2), ss(48.0, 72.0, abs(la) + 8.0 * n1));
  vec2 v = volc(p);
  a = mix(a, vec3(0.64, 0.3, 0.12), v.y * 0.55);
  a = mix(a, vec3(0.05, 0.04, 0.03), v.x);
  float pd = adeg(p, dirOf(-18.7, -105.0));
  a = mix(a, vec3(0.62, 0.22, 0.1), exp(-pow((pd - 6.0) / 1.3, 2.0)) * 0.75 + 0.25 * ss(6.0, 2.0, pd));
  a = mix(a, vec3(0.05, 0.04, 0.03), ss(2.5, 1.5, adeg(p, dirOf(13.0, -50.0)) + 0.6 * n2));
  gA = a; gX = 0.0; gH = 0.05 * n1 + 0.02 * n2 - 0.05 * v.x;
}

void europa(vec3 p, float la, float lo){
  float n1 = fbmS(p * 2.0 + 3.0, 6);
  vec3 a = vec3(0.8, 0.76, 0.68) * (0.9 + 0.12 * n1);
  float ch = ss(0.1, 0.32, fbmS(p * 3.0 + 8.0, 6));
  a = mix(a, vec3(0.55, 0.42, 0.3) * (0.9 + 0.3 * fbmS(p * 20.0, 3)), ch * 0.6);
  float l1 = 1.0 - ss(0.0, 0.025, abs(gn(p * 2.5 + 1.0)));
  float l2 = 1.0 - ss(0.0, 0.022, abs(gn(p * 5.0 + 7.0)));
  float l3 = 1.0 - ss(0.0, 0.018, abs(gn(p * 11.0 + 3.0)));
  float gc = 0.0;
  for (int k = 0; k < 7; k++) {
    vec3 nk = normalize(h33(vec3(float(k), 1.0, 2.0)));
    gc = max(gc, 1.0 - ss(0.0, 0.007, abs(dot(p, nk) + 0.03 * gn(p * 3.0 + float(k)))));
  }
  float lin = clamp(max(max(l1, l2 * 0.8), max(l3 * 0.5, gc * 0.9)), 0.0, 1.0);
  a = mix(a, vec3(0.45, 0.28, 0.17), lin * 0.75);
  a *= mix(vec3(1.0), vec3(0.86, 0.78, 0.68), ss(-0.2, 0.8, dot(p, dirOf(0.0, -90.0))));
  a += vec3(0.25) * rays(p, dirOf(-25.0, -89.0), 0.2, 7.0);
  gA = a; gX = 0.0; gH = 0.04 * lin + 0.01 * n1 - 0.01 * ch;
}

void ganymede(vec3 p, float la, float lo){
  float reg = fbmS(p * 2.2 + 5.0, 6);
  float dark = max(ss(0.0, 0.08, reg), basin(p, 35.0, -145.0, 30.0, 0.3));
  vec3 gd = normalize(vec3(fbmS(p * 1.5, 3), fbmS(p * 1.5 + 3.0, 3), fbmS(p * 1.5 + 6.0, 3)));
  float gr = 0.5 + 0.5 * sin(dot(p, gd) * 160.0 + fbmS(p * 6.0, 3) * 4.0);
  vec3 a = mix(vec3(0.56, 0.54, 0.5) * (0.85 + 0.2 * gr), vec3(0.26, 0.23, 0.2) * (0.85 + 0.3 * fbmS(p * 10.0, 4)), dark);
  a = mix(a, vec3(0.78, 0.78, 0.78), ss(40.0, 70.0, abs(la)) * 0.5);
  vec2 cr = field(p, 0.45, 31.0);
  a += vec3(0.35) * cr.y;
  a += vec3(0.3) * rays(p, dirOf(-35.0, -20.0), 0.12, 31.0);
  gA = a; gX = 0.0; gH = cr.x * 0.8 + 0.05 * gr * (1.0 - dark) + 0.04 * dark;
}

void callisto(vec3 p, float la, float lo){
  float n1 = fbmS(p * 3.0 + 2.0, 6);
  vec3 a = vec3(0.17, 0.15, 0.12) * (0.85 + 0.3 * n1);
  vec2 cr = field(p, 0.96, 41.0);
  a += vec3(0.45, 0.44, 0.42) * cr.y + vec3(0.25) * clamp(cr.x * 8.0, 0.0, 1.0);
  float d = adeg(p, dirOf(15.0, -56.0));
  a += vec3(0.35) * exp(-pow(d / 6.0, 2.0)) + vec3(0.08) * ss(0.6, 1.0, cos(d * 0.9)) * exp(-d / 25.0);
  gA = a; gX = 0.0; gH = cr.x + 0.02 * n1;
}

void titan(vec3 p, float la, float lo){
  float t = fbmS(vec3(p.xy * 2.0, p.z * 5.0) + 1.0, 5);
  vec3 a = mix(vec3(0.72, 0.48, 0.2), vec3(0.8, 0.56, 0.26), clamp(0.5 + 0.6 * t, 0.0, 1.0));
  a = mix(a, vec3(0.52, 0.34, 0.17), ss(52.0, 74.0, la) * 0.6);
  a *= 0.96 + 0.04 * sin(radians(la) * 6.0);
  gA = a; gX = 0.0; gH = 0.0;
}

void icy(vec3 p, float la, float lo){
  float n1 = fbmS(p * 3.0 + 5.0, 6);
  vec2 cr = field(p, 0.78, 51.0);
  vec3 a = vec3(0.8, 0.8, 0.79) * (0.85 + 0.2 * n1) + vec3(0.12) * cr.y;
  float ws = (1.0 - ss(0.0, 0.05, abs(gn(p * 4.0 + 2.0)))) * ss(0.1, 0.8, dot(p, dirOf(0.0, -90.0)));
  a = mix(a, vec3(0.97), ws * 0.5);
  float hd = adeg(p, dirOf(0.0, 105.0));
  float her = hd < 13.0 ? ((hd * hd) / 169.0 - 1.0) * 0.25 + 0.1 * exp(-hd * hd / 4.0) : 0.0;
  her += 0.08 * exp(-pow((hd - 13.0) / 1.5, 2.0));
  gA = a; gX = 0.0; gH = cr.x + 0.02 * n1 + her;
}

void rock(vec3 p, float la, float lo){
  float n1 = fbmS(p * 3.0 + 9.0, 6);
  vec2 cr = field(p, 0.92, 61.0);
  float sd = adeg(p, dirOf(0.0, 50.0));
  float stick = sd < 22.0 ? ((sd * sd) / 484.0 - 1.0) * 0.5 : 0.0;
  stick += 0.12 * exp(-pow((sd - 22.0) / 3.0, 2.0));
  float gro = (0.5 + 0.5 * sin(sd * 1.6)) * ss(30.0, 50.0, sd) * ss(120.0, 80.0, sd);
  vec3 a = vec3(0.12, 0.11, 0.1) * (0.8 + 0.4 * n1) + vec3(0.06) * cr.y;
  gA = a; gX = 0.0; gH = cr.x + 0.04 * n1 + stick + 0.02 * gro;
}

void iapetus(vec3 p, float la, float lo){
  float n1 = fbmS(p * 3.0 + 4.0, 6);
  float dk = ss(-0.15, 0.25, dot(p, dirOf(0.0, 90.0)) + 0.12 * fbmS(p * 4.0, 5) - 0.15 * ss(30.0, 70.0, abs(la)));
  vec2 cr = field(p, 0.8, 71.0);
  vec3 a = mix(vec3(0.72, 0.7, 0.66), vec3(0.08, 0.06, 0.045), dk) * (0.88 + 0.2 * n1) + vec3(0.15) * cr.y * (1.0 - dk);
  float ridge = 0.1 * exp(-pow(la / 1.5, 2.0)) * ss(-60.0, 0.0, wrapD(lo - 90.0)) * ss(80.0, 20.0, wrapD(lo - 90.0));
  gA = a; gX = 0.0; gH = cr.x + 0.02 * n1 + ridge;
}

void main(){
  float lo = (uv.x - 0.5) * 360.0;
  float la = (uv.y - 0.5) * 180.0;
  vec3 p = dirOf(la, lo);
  gA = vec3(0.5); gX = 0.0; gH = 0.0;
  if (layer == 0) mercury(p, la, lo);
  else if (layer == 1) venus(p, la, lo);
  else if (layer == 2) earth(p, la, lo);
  else if (layer == 3) earthAux(p, la, lo);
  else if (layer == 4) moon(p, la, lo);
  else if (layer == 5) mars(p, la, lo);
  else if (layer == 6) jupiter(p, la, lo);
  else if (layer == 7) saturn(p, la, lo);
  else if (layer == 8) uranus(p, la, lo);
  else if (layer == 9) neptune(p, la, lo);
  else if (layer == 10) io(p, la, lo);
  else if (layer == 11) europa(p, la, lo);
  else if (layer == 12) ganymede(p, la, lo);
  else if (layer == 13) callisto(p, la, lo);
  else if (layer == 14) titan(p, la, lo);
  else if (layer == 15) icy(p, la, lo);
  else if (layer == 16) rock(p, la, lo);
  else iapetus(p, la, lo);
  oA = vec4(clamp(gA, 0.0, 1.0), clamp(gX, 0.0, 1.0));
  oH = vec4(gH, 0.0, 0.0, 1.0);
}`

const DRAW = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2DArray;
uniform vec2 res; uniform mat3 look; uniform float tanHalf; uniform float time;
uniform vec3 starC; uniform float starR; uniform float starT; uniform float lightK; uniform float fallK; uniform float fillK;
uniform vec3 uC; uniform float uR; uniform vec3 uAxis; uniform float uSpin; uniform float uLayer; uniform vec3 uTint;
uniform int uType; uniform float uBump; uniform vec4 uAtm; uniform float uAtmK; uniform int uRings; uniform int uSelf; uniform float uHmax;
uniform vec4 occ[32]; uniform int nOcc;
uniform sampler2DArray albT; uniform sampler2DArray hgtT; uniform sampler2D ringT;
uniform sampler2D photoT; uniform sampler2D nightT; uniform sampler2D cloudT; uniform int uPhoto; uniform float uPBump;
out vec4 o;
${GLSL_COMMON}
float sphere(vec3 ro, vec3 rd, vec3 c, float r){
  vec3 oc = ro - c; float b = dot(oc, rd); float h = b * b - dot(oc, oc) + r * r;
  if (h < 0.0) return -1.0;
  h = sqrt(h); float t = -b - h;
  return t > 0.0 ? t : (-b + h > 0.0 ? 0.0 : -1.0);
}
vec3 rotAxis(vec3 v, vec3 k, float a){ float c = cos(a), s = sin(a); return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c); }
vec3 bodyFrame(vec3 n, vec3 axis, float spin){
  vec3 ref = abs(axis.z) < 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
  vec3 ex = normalize(cross(ref, axis)); vec3 ey = cross(axis, ex);
  vec3 m = rotAxis(n, axis, -spin);
  return vec3(dot(m, ex), dot(m, ey), dot(m, axis));
}
vec4 ringS(float rn, float lod){
  vec4 t = textureLod(ringT, vec2((rn - 1.11) / 1.24, 0.5), lod);
  return vec4(pow(t.rgb, vec3(2.2)), t.a * step(1.11, rn) * step(rn, 2.35));
}
// the share of the star's disc left uncovered by the other bodies, seen from x
float shadowF(vec3 x){
  vec3 toS = starC - x; float ds = length(toS); vec3 sd = toS / ds;
  float as = starR / ds;
  float f = 1.0;
  for (int i = 0; i < 32; i++) {
    if (i >= nOcc) break;
    if (i == uSelf) continue;
    vec3 oc = occ[i].xyz - x;
    float dO = dot(oc, sd);
    if (dO <= 0.0 || dO > ds) continue;
    float lo = length(oc);
    float ao = occ[i].w / lo;
    float sep = length(cross(oc / lo, sd));
    float k = clamp((as + ao - sep) / max(2.0 * min(as, ao), 1e-9), 0.0, 1.0);
    k = k * k * (3.0 - 2.0 * k);
    f *= 1.0 - 0.92 * k * min(1.0, (ao * ao) / (as * as));
  }
  return f;
}
void main(){
  vec2 ndc = gl_FragCoord.xy / res * 2.0 - 1.0;
  vec3 dl = normalize(vec3(ndc.x * tanHalf * res.x / res.y, ndc.y * tanHalf, 1.0));
  vec3 rd = normalize(look * dl);
  float pxA = 2.0 * tanHalf / res.y;
  vec3 c = uC;
  float dist = length(c);
  // a world smaller than a pixel is drawn a pixel wide, as dim as its true size
  float rr = max(uR, 0.8 * pxA * dist);
  float boost = (uR / rr) * (uR / rr);
  float tb = dot(c, rd);
  vec3 cp = rd * tb - c;
  float hd = length(cp);
  float pw = max(pxA * max(tb, 0.0), 1e-30);
  float cov = clamp((rr - hd) / pw + 0.5, 0.0, 1.0) * step(0.0, tb);
  float tp;
  vec3 hit;
  if (hd < rr) { tp = tb - sqrt(rr * rr - hd * hd); hit = rd * tp; }
  else { hit = c + cp / max(hd, 1e-30) * rr; tp = tb; }
  vec3 n = normalize(hit - c);
  vec3 L = normalize(starC - c);
  float E = lightK / max(pow(length(starC - c), fallK), 1e-30);
  vec3 sun = bb(starT) * E;
  vec3 m = bodyFrame(n, uAxis, uSpin);
  vec3 Lb = bodyFrame(L, uAxis, uSpin);
  vec3 Vb = bodyFrame(-rd, uAxis, uSpin);
  float lat = asin(clamp(m.z, -1.0, 1.0));
  float lon = atan(m.y, m.x);
  vec2 uv = vec2(lon / 6.2831853 + 0.5, lat / 3.14159265 + 0.5);
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  dx.x -= round(dx.x); dy.x -= round(dy.x);
  // a photographic map runs north to south down the image
  vec2 pg = vec2(uv.x, 1.0 - uv.y);
  vec2 pdx = vec2(dx.x, -dx.y), pdy = vec2(dy.x, -dy.y);
  bool photo = uPhoto == 1;
  vec4 A;
  if (photo) {
    A = textureGrad(photoT, pg, pdx, pdy);
    // the sea, for the Earth's glint: dark and bluer than it is green or red
    float lum0 = dot(A.rgb, vec3(0.3, 0.5, 0.2));
    A.a = smoothstep(0.002, 0.012, A.b - max(A.r, A.g) * 1.15) * (1.0 - smoothstep(0.05, 0.12, lum0));
  } else A = textureGrad(albT, vec3(uv, uLayer), dx, dy);
  vec3 alb = A.rgb * uTint;
  // relief, from the baked heights, or a photograph's brightness
  vec2 tsz = photo ? vec2(textureSize(photoT, 0)) : vec2(${TW}.0, ${TH}.0);
  float du = max(1.0 / tsz.x, max(abs(dx.x), abs(dy.x)));
  float dv = max(1.0 / tsz.y, max(abs(dx.y), abs(dy.y)));
  float h0, hE, hN;
  if (photo) {
    const vec3 Y = vec3(0.3, 0.5, 0.2);
    h0 = sqrt(dot(A.rgb, Y));
    hE = sqrt(dot(textureGrad(photoT, pg + vec2(du, 0.0), pdx, pdy).rgb, Y));
    hN = sqrt(dot(textureGrad(photoT, pg - vec2(0.0, dv), pdx, pdy).rgb, Y));
  } else {
    h0 = textureGrad(hgtT, vec3(uv, uLayer), dx, dy).r;
    hE = textureGrad(hgtT, vec3(uv + vec2(du, 0.0), uLayer), dx, dy).r;
    hN = textureGrad(hgtT, vec3(uv + vec2(0.0, dv), uLayer), dx, dy).r;
  }
  float bumpK = photo ? uPBump : uBump;
  float cl = max(cos(lat), 0.06);
  float gE = (hE - h0) / (du * 6.2831853) / cl;
  float gN = (hN - h0) / (dv * 3.14159265);
  vec3 eE = vec3(-sin(lon), cos(lon), 0.0);
  vec3 eN = vec3(-sin(lat) * cos(lon), -sin(lat) * sin(lon), cos(lat));
  vec3 mb = normalize(m - bumpK * (gE * eE + gN * eN));
  float mu0g = dot(m, Lb);
  float mu0 = max(dot(mb, Lb), 0.0);
  float mu = max(dot(mb, Vb), 0.03);
  float vg = max(dot(m, Vb), 0.0);
  float term = smoothstep(-0.02, 0.1, mu0g);
  float f;
  if (uType == 3) f = pow(mu0, 0.9) * pow(max(vg, 0.05), -0.1);
  else {
    float lw = uType == 0 ? 0.75 : (uType == 1 ? 0.45 : (uType == 5 ? 0.4 : (uType == 4 ? 0.3 : 0.1)));
    f = mix(mu0, 2.0 * mu0 / (mu0 + mu), lw);
  }
  float sh = nOcc > 0 ? shadowF(hit) : 1.0;
  if (uRings == 1) {
    float dn = dot(L, uAxis);
    if (abs(dn) > 1e-4) {
      float ts = dot(c - hit, uAxis) / dn;
      if (ts > 0.0) sh *= 1.0 - 0.9 * ringS(length(hit + L * ts - c) / uR, 2.0).a;
    }
  }
  vec3 col = alb * sun * f * term * sh;
  col += alb * sun * fillK * (0.35 + 0.65 * vg) * (1.0 - term);
  if (uType == 2) {
    vec2 cuv = uv + vec2(time * 0.0015, 0.0);
    vec2 off = vec2(dot(Lb, eE) / (cl * 6.2831853), dot(Lb, eN) / 3.14159265) * 0.004;
    float cloud, city, cs;
    vec3 cityC = vec3(1.0, 0.6, 0.26);
    if (photo) {
      vec2 cg = vec2(cuv.x, 1.0 - cuv.y);
      // the map's haze is thin; only its decks read as white
      cloud = smoothstep(0.12, 0.95, textureGrad(cloudT, cg, pdx, pdy).r) * 0.9;
      cs = smoothstep(0.12, 0.95, textureGrad(cloudT, cg + vec2(off.x, -off.y), pdx, pdy).r);
      vec3 nl = textureGrad(nightT, pg, pdx, pdy).rgb;
      city = clamp(dot(nl, vec3(0.4, 0.4, 0.2)) * 2.2, 0.0, 1.5);
      cityC = mix(cityC, nl / max(max(nl.r, max(nl.g, nl.b)), 1e-4), 0.35);
    } else {
      cloud = textureGrad(albT, vec3(cuv, uLayer + 1.0), dx, dy).r;
      city = textureGrad(albT, vec3(uv, uLayer + 1.0), dx, dy).g;
      cs = textureGrad(albT, vec3(cuv + off, uLayer + 1.0), dx, dy).r;
    }
    col *= 1.0 - 0.5 * cs * term;
    float ocean = A.a * (1.0 - cloud);
    vec3 hv = normalize(Lb + Vb);
    float fr = 0.25 + 0.75 * pow(1.0 - max(dot(hv, Vb), 0.0), 5.0);
    float nh = max(dot(m, hv), 0.0);
    col += sun * ocean * (pow(nh, 160.0) * 1.6 + pow(nh, 18.0) * 0.1) * fr * term * sh;
    float cf = mix(max(mu0g, 0.0), 2.0 * max(mu0g, 0.0) / (max(mu0g, 0.0) + vg + 1e-3), 0.3);
    vec3 cc = vec3(0.9, 0.91, 0.93) * sun * cf * term * sh + vec3(0.9) * sun * fillK * 0.5 * (1.0 - term);
    col = mix(col, cc, clamp(cloud * 0.95, 0.0, 1.0));
    col += cityC * city * (1.0 - smoothstep(-0.12, 0.04, mu0g)) * (1.0 - 0.85 * cloud) * E * 0.06;
  }
  float day = smoothstep(-0.2, 0.35, mu0g);
  if (uAtmK > 0.0) {
    float fres = pow(1.0 - vg, 2.5);
    col = mix(col, uAtm.rgb * sun * 0.5 * day, fres * 0.6 * uAtmK * day);
    col += uAtm.rgb * sun * 0.03 * uAtmK * max(mu0g, 0.0);
  }
  col *= boost;
  // the glow of the air just beyond the limb, brighter when the star is behind
  vec3 rim = vec3(0.0);
  if (uAtmK > 0.0 && tb > 0.0 && hd > rr * 0.995) {
    float x = (hd / rr - 1.0) / uAtm.w;
    float dayR = smoothstep(-0.25, 0.3, dot(n, L));
    float fw = 1.0 + 3.0 * pow(max(dot(rd, L), 0.0), 8.0);
    rim = uAtm.rgb * sun * exp(-max(x, 0.0)) * dayR * fw * 0.35 * uAtmK * boost;
  }
  // rings in the equatorial plane
  float den = dot(rd, uAxis);
  float trr = abs(den) > 1e-6 ? dot(c, uAxis) / den : -1.0;
  vec3 rp = rd * trr;
  float rn = length(rp - c) / uR;
  float rlod = log2(max(fwidth(rn) / (1.24 / 2048.0), 1.0));
  vec4 ring = vec4(0.0);
  float tr = 1e30;
  if (uRings == 1 && trr > 0.0 && rn > 1.11 && rn < 2.35) {
    vec4 rs = ringS(rn, rlod);
    float mu0r = abs(dot(uAxis, L));
    bool lit = dot(uAxis, L) * dot(uAxis, -rd) > 0.0;
    float psh = sphere(rp, L, c, uR) >= 0.0 ? 0.02 : 1.0;
    vec3 rc = lit ? rs.rgb * (0.2 + 0.8 * sqrt(mu0r)) : rs.rgb * (1.0 - rs.a) * 2.0 * sqrt(mu0r);
    ring = vec4(rc * sun * psh, rs.a);
    tr = trr;
  }
  float ts = sphere(vec3(0.0), rd, starC, starR);
  if (ts >= 0.0 && ts < tp) { cov = 0.0; rim = vec3(0.0); }
  if (ts >= 0.0 && ts < tr) ring.a = 0.0;
  vec4 P = vec4(col * cov, cov);
  vec4 R = vec4(ring.rgb * ring.a, ring.a);
  vec4 res4 = (tr < tp || cov <= 0.0) ? R + (1.0 - R.a) * P : P + (1.0 - P.a) * R;
  res4.rgb += rim * (1.0 - ring.a) * (1.0 - cov);
  if (res4.a <= 0.0 && dot(res4.rgb, res4.rgb) <= 0.0) discard;
  o = res4;
}`

/** Saturn's rings across 1.11 to 2.35 planet radii: colour (sRGB) and opacity. A picture of the main features. */
function ringProfile(n: number): Uint8Array {
  const d = new Uint8Array(n * 4)
  let seed = 11
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
  const waves = Array.from({ length: 40 }, () => ({ f: 40 + rnd() * 900, ph: rnd() * 6.283, a: rnd() }))
  const lets = (r: number, k: number) => waves.slice(0, k).reduce((s, w) => s + w.a * Math.sin(r * w.f + w.ph), 0) / Math.sqrt(k)
  const sm = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)
  }
  for (let i = 0; i < n; i++) {
    const r = 1.11 + ((i + 0.5) / n) * 1.24
    const w = lets(r, 40)
    let op = 0
    let col = [0.6, 0.55, 0.5]
    if (r < 1.239) op = 0.03 + 0.02 * w
    else if (r < 1.527) {
      op = 0.1 + 0.05 * w + 0.07 * sm(0.4, 0.9, Math.sin(r * 160))
      col = [0.55, 0.5, 0.45]
    } else if (r < 1.95) {
      const u = (r - 1.527) / 0.423
      op = 0.62 + 0.3 * sm(0, 0.35, u) + 0.12 * w
      col = [0.86 + 0.05 * w, 0.78 + 0.04 * w, 0.64]
    } else if (r < 2.025) {
      op = r < 1.96 ? 0.01 : 0.06 + 0.03 * w
      col = [0.55, 0.52, 0.5]
    } else if (r < 2.27) {
      op = 0.5 + 0.1 * w + 0.08 * sm(2.1, 2.2, r)
      if (Math.abs(r - 2.214) < 0.003) op = 0
      if (Math.abs(r - 2.263) < 0.0009) op = 0
      col = [0.78, 0.74, 0.68]
    } else if (Math.abs(r - 2.325) < 0.004) {
      op = 0.45
      col = [0.8, 0.76, 0.7]
    } else op = 0.008
    op = Math.min(1, Math.max(0, op))
    d.set([...col.map((c) => Math.round(255 * Math.min(1, Math.max(0, c)) ** (1 / 2.2))), Math.round(255 * op)], i * 4)
  }
  return d
}

export interface WorldsFrame {
  w: number
  h: number
  /** Camera axes as columns (right, up, forward), in the bodies' frame. */
  look: number[]
  tanHalf: number
  time: number
  sys: SystemScene
  bodies: Body[]
}

/** The spin that turns a body's longitude 0 toward `dir`: a tidally locked moon's face to its planet. */
export function faceSpin(axis: readonly number[], dir: readonly number[]): number {
  const [ax, ay, az] = axis as [number, number, number]
  const ref = Math.abs(az) < 0.9 ? [0, 0, 1] : [1, 0, 0]
  let ex = [ref[1]! * az - ref[2]! * ay, ref[2]! * ax - ref[0]! * az, ref[0]! * ay - ref[1]! * ax]
  const l = Math.hypot(ex[0]!, ex[1]!, ex[2]!) || 1
  ex = ex.map((v) => v / l)
  const ey = [ay * ex[2]! - az * ex[1]!, az * ex[0]! - ax * ex[2]!, ax * ex[1]! - ay * ex[0]!]
  return Math.atan2(dir[0]! * ey[0]! + dir[1]! * ey[1]! + dir[2]! * ey[2]!, dir[0]! * ex[0]! + dir[1]! * ex[1]! + dir[2]! * ex[2]!)
}

export class Worlds {
  private bake: Program
  private prog: Program
  private vao: WebGLVertexArrayObject
  private buf: WebGLBuffer
  private alb: WebGLTexture
  private hgt: WebGLTexture
  private ring: WebGLTexture
  private baked = false
  private occ = new Float32Array(32 * 4)
  /** Photographic maps by layer, the Earth's night and clouds, and a black stand-in for the unloaded. */
  private photos = new Map<number, WebGLTexture>()
  private night: WebGLTexture | null = null
  private clouds: WebGLTexture | null = null
  private blank: WebGLTexture
  /** Decoded images waiting to go up, one a frame so a big map never stalls the film. */
  private queue: { img: ImageBitmap; put: (t: WebGLTexture) => void; srgb: boolean }[] = []
  /** Maps still being fetched or decoded. */
  private pending = 0
  private dead = false

  constructor(
    private gl: WebGL2RenderingContext,
    private float: boolean,
  ) {
    this.bake = new Program(gl, BAKE)
    this.prog = new Program(gl, DRAW)
    this.vao = gl.createVertexArray()!
    gl.bindVertexArray(this.vao)
    this.buf = gl.createBuffer()!
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.bindVertexArray(null)
    const levels = Math.floor(Math.log2(TW)) + 1
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic')
    const arr = (fmt: number) => {
      const t = gl.createTexture()!
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, t)
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, levels, fmt, TW, TH, LAYERS)
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT)
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      if (aniso) gl.texParameterf(gl.TEXTURE_2D_ARRAY, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8)
      return t
    }
    this.alb = arr(gl.SRGB8_ALPHA8)
    this.hgt = arr(float ? gl.R16F : gl.R8)
    const RN = 2048
    this.ring = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, this.ring)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, RN, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, ringProfile(RN))
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    this.blank = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, this.blank)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
    this.load()
  }

  private load() {
    const get = (file: string, srgb: boolean, put: (t: WebGLTexture) => void) => {
      this.pending++
      return fetch(MAPS + file)
        .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(file))))
        .then((b) => createImageBitmap(b, { imageOrientation: 'none', colorSpaceConversion: 'none', premultiplyAlpha: 'none' }))
        .then((img) => {
          if (this.dead) img.close()
          else this.queue.push({ img, put, srgb })
        })
        .catch(() => {})
        .finally(() => this.pending--)
    }
    for (const [l, ph] of Object.entries(PHOTO)) get(ph!.file, true, (t) => this.photos.set(Number(l), t))
    get('earth_night.jpg', true, (t) => (this.night = t))
    get('earth_clouds.jpg', false, (t) => (this.clouds = t))
    fetch(MAPS + 'saturn_ring.png')
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error('ring'))))
      .then((b) => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }))
      .then((img) => {
        if (!this.dead) this.ringPhoto(img)
        img.close()
      })
      .catch(() => {})
  }

  /** The photographed ring (1.165 to 2.33 radii) resampled onto the profile's 1.11 to 2.35. */
  private ringPhoto(img: ImageBitmap) {
    const cv = new OffscreenCanvas(img.width, 1)
    const cx = cv.getContext('2d')
    if (!cx) return
    cx.drawImage(img, 0, 0, img.width, 1)
    const src = cx.getImageData(0, 0, img.width, 1).data
    const RN = 2048
    const out = new Uint8Array(RN * 4)
    for (let i = 0; i < RN; i++) {
      const r = 1.11 + ((i + 0.5) / RN) * 1.24
      const u = (r - 1.165) / 1.165
      if (u < 0 || u >= 1) continue
      const f = u * (img.width - 1)
      const a = Math.floor(f)
      const w = f - a
      const b = Math.min(img.width - 1, a + 1)
      for (let k = 0; k < 4; k++) {
        const v = src[a * 4 + k]! * (1 - w) + src[b * 4 + k]! * w
        // the photograph's ring is dim; lift its colour toward the sunlit ice
        out[i * 4 + k] = k < 3 ? Math.min(255, Math.round(v * 1.55 + 18)) : Math.round(v)
      }
    }
    const gl = this.gl
    gl.bindTexture(gl.TEXTURE_2D, this.ring)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, RN, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, out)
    gl.generateMipmap(gl.TEXTURE_2D)
  }

  /** Gets the faces and maps onto the GPU before the film starts, a map a call so the page stays
   * responsive. True once nothing is left to load, so the first moving frame never stalls. */
  warm(): boolean {
    if (!this.baked) {
      this.paint()
      return false
    }
    this.upload()
    return this.pending === 0 && this.queue.length === 0
  }

  /** Puts one decoded map on the GPU, mipmapped and sharp at a slant. */
  private upload() {
    const q = this.queue.shift()
    if (!q) return
    const gl = this.gl
    const t = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, t)
    const levels = Math.floor(Math.log2(Math.max(q.img.width, q.img.height))) + 1
    gl.texStorage2D(gl.TEXTURE_2D, levels, q.srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, q.img.width, q.img.height)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, q.img)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic')
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8)
    q.img.close()
    q.put(t)
  }

  /** Paints every face once; the caller's framebuffer and viewport are put back after. */
  private paint() {
    const gl = this.gl
    const fb0 = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null
    const vp = gl.getParameter(gl.VIEWPORT) as Int32Array
    const fbo = gl.createFramebuffer()!
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
    gl.viewport(0, 0, TW, TH)
    gl.disable(gl.BLEND)
    gl.disable(gl.SCISSOR_TEST)
    gl.bindVertexArray(this.vao)
    this.bake.use()
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1])
    for (let l = 0; l < LAYERS; l++) {
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, this.alb, 0, l)
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, this.hgt, 0, l)
      this.bake.int('layer', l)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.flush()
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb0)
    gl.deleteFramebuffer(fbo)
    gl.viewport(vp[0]!, vp[1]!, vp[2]!, vp[3]!)
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.alb)
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY)
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.hgt)
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY)
    this.baked = true
  }

  /** Draws the bodies over whatever is bound, far to near, each in its own scissor box. Leaves blending on, additive. */
  draw(F: WorldsFrame) {
    const gl = this.gl
    const B = F.bodies.filter((b) => b.tex !== undefined)
    if (!B.length) return
    if (!this.baked) this.paint()
    this.upload()
    const s = F.sys
    const p = this.prog.use()
    gl.bindVertexArray(this.vao)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.alb)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.hgt)
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, this.ring)
    gl.uniformMatrix3fv(gl.getUniformLocation(p.p, 'look'), false, F.look)
    p.set('res', [F.w, F.h])
      .set('tanHalf', F.tanHalf)
      .set('time', F.time)
      .set('starC', s.star)
      .set('starR', s.starR)
      .set('starT', s.starT)
      .set('lightK', s.light)
      .set('fallK', s.falloff ?? 2)
      .set('fillK', s.fill ?? 0)
      .int('albT', 0)
      .int('hgtT', 1)
      .int('ringT', 2)
      .int('photoT', 3)
      .int('nightT', 4)
      .int('cloudT', 5)
    const earthMaps = !!(this.night && this.clouds)
    gl.activeTexture(gl.TEXTURE4)
    gl.bindTexture(gl.TEXTURE_2D, this.night ?? this.blank)
    gl.activeTexture(gl.TEXTURE5)
    gl.bindTexture(gl.TEXTURE_2D, this.clouds ?? this.blank)
    gl.activeTexture(gl.TEXTURE3)
    const occ = this.occ
    occ.fill(0)
    B.slice(0, 32).forEach((b, i) => occ.set([b.c[0], b.c[1], b.c[2], b.r * (b.shade ?? 1)], i * 4))
    p.vec4s('occ', occ).int('nOcc', Math.min(32, B.length))
    const L = F.look
    const right = [L[0]!, L[1]!, L[2]!]
    const up = [L[3]!, L[4]!, L[5]!]
    const fwd = [L[6]!, L[7]!, L[8]!]
    const dp = (a: readonly number[], b: number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!
    const aspect = F.w / F.h
    const order = B.map((b, i) => ({ b, i, d: Math.hypot(b.c[0], b.c[1], b.c[2]) })).sort((a, b) => b.d - a.d)
    gl.enable(gl.SCISSOR_TEST)
    for (const { b, i, d } of order) {
      const lk = LOOKS[b.tex!] ?? { type: 1, bump: 0.03 }
      const atm = lk.atm
      const px = (2 * F.tanHalf) / F.h
      const bound = Math.max(b.r * (b.rings ? 2.4 : 1 + (atm ? atm[3] * 7 : 0) + 0.05), 4 * px * d)
      const x = dp(b.c, right)
      const y = dp(b.c, up)
      const z = dp(b.c, fwd)
      let x0 = 0
      let y0 = 0
      let x1 = F.w
      let y1 = F.h
      if (z > bound * 1.05) {
        let ax = Infinity
        let bx = -Infinity
        let ay = Infinity
        let by = -Infinity
        for (let k = 0; k < 8; k++) {
          const cx = x + (k & 1 ? bound : -bound)
          const cy = y + (k & 2 ? bound : -bound)
          const cz = z + (k & 4 ? bound : -bound)
          const sx = cx / (cz * F.tanHalf * aspect)
          const sy = cy / (cz * F.tanHalf)
          ax = Math.min(ax, sx)
          bx = Math.max(bx, sx)
          ay = Math.min(ay, sy)
          by = Math.max(by, sy)
        }
        x0 = Math.max(0, Math.floor((ax * 0.5 + 0.5) * F.w) - 2)
        x1 = Math.min(F.w, Math.ceil((bx * 0.5 + 0.5) * F.w) + 2)
        y0 = Math.max(0, Math.floor((ay * 0.5 + 0.5) * F.h) - 2)
        y1 = Math.min(F.h, Math.ceil((by * 0.5 + 0.5) * F.h) + 2)
      } else if (z < -bound) continue
      if (x1 <= x0 || y1 <= y0) continue
      gl.scissor(x0, y0, x1 - x0, y1 - y0)
      const ph = this.photos.get(b.tex!)
      // the Earth's photograph waits for its night side and clouds, so it never shows bare
      const usePh = !!ph && (b.tex !== TEX.earth || earthMaps)
      gl.bindTexture(gl.TEXTURE_2D, usePh ? ph! : this.blank)
      p.int('uPhoto', usePh ? 1 : 0).set('uPBump', PHOTO[b.tex!]?.bump ?? 0)
      p.set('uC', b.c)
        .set('uR', b.r)
        .set('uAxis', b.axis)
        .set('uSpin', b.spin % (2 * Math.PI))
        .set('uLayer', b.tex!)
        .set('uTint', b.tint ?? [1, 1, 1])
        .int('uType', lk.type)
        .set('uBump', lk.bump)
        .set('uAtm', atm ? [atm[0], atm[1], atm[2], atm[3]] : [0, 0, 0, 1])
        .set('uAtmK', atm ? atm[4] : 0)
        .int('uRings', b.rings ? 1 : 0)
        .int('uSelf', i < 32 ? i : -1)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    gl.disable(gl.SCISSOR_TEST)
    gl.blendFunc(gl.ONE, gl.ONE)
    gl.activeTexture(gl.TEXTURE0)
  }

  dispose() {
    const gl = this.gl
    this.dead = true
    for (const q of this.queue) q.img.close()
    this.queue = []
    for (const t of this.photos.values()) gl.deleteTexture(t)
    if (this.night) gl.deleteTexture(this.night)
    if (this.clouds) gl.deleteTexture(this.clouds)
    gl.deleteTexture(this.blank)
    this.bake.dispose()
    this.prog.dispose()
    gl.deleteTexture(this.alb)
    gl.deleteTexture(this.hgt)
    gl.deleteTexture(this.ring)
    gl.deleteBuffer(this.buf)
    gl.deleteVertexArray(this.vao)
  }
}

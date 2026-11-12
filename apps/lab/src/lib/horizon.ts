// GPU ray tracer for a camera falling through a Schwarzschild horizon.
//
// Units G = c = M = 1. The camera is a "rain" observer, falling from rest at infinity, and the
// picture is drawn in its own frame using Painlevé–Gullstrand coordinates,
//   ds² = −dT² + (dr + β dT)² + r² dΩ²,   β = √(2/r),
// whose constant-T slices are flat. The rain observer's spatial frame is the flat (r, θ, φ)
// triad itself, so a pixel's direction d in that frame needs no boost. A photon arriving along
// −d with unit local energy has
//   E = 1 + β d_r   (conserved, = −p_T),   L = r |d_⊥|,
// and traced backwards its radius obeys the Schwarzschild orbit equations in affine λ,
//   r'' = L² (r − 3) / r⁴,   r'² = E² − L² (1 − 2/r) / r²,   ψ' = L / r²,
// which stay regular at r = 2. Inside the horizon r'² > 0 everywhere, so every ray you see came
// from larger r. Rays that cross r = 2 outward came from our universe if E > 0; if E < 0 they
// came out of the white hole of the eternal (Kruskal) solution, from the other universe.
// Starlight arrives with g = 1/|E|; disk gas on circular orbits with g = 1/(uᵗ (E − Ω L_z)).
//
// The shader draws the picture only. Every number the lab quotes comes from the engine.

import { GLSL_COMMON, Governor, Stage, cross, norm, rotate, type Program, type V3 } from './gl.ts'
import { GLSL_SKY } from './spacetime.ts'

const FRAG = `#version 300 es
precision highp float;
in vec2 uv;
uniform vec2 res;
uniform float time;
uniform float r0;        // camera radius
uniform vec3 C;          // unit vector to the camera
uniform mat3 look;       // screen right, up, forward in world coordinates
uniform float tanHalf;
uniform float rIn;
uniform float rOut;
uniform float tMax;
uniform float disk;
uniform float eternal;   // 1: the other universe shines out of the white hole
uniform float grid;      // 1: draw a faint lattice on the horizon sphere
uniform float steps;
uniform int skyMode;
out vec4 o;
${GLSL_COMMON}
${GLSL_SKY}

vec3 diskLight(float rc, float pc, float E, float Lz, out float alpha){
  float Om = pow(rc, -1.5);
  float ut = 1.0 / sqrt(1.0 - 3.0 / rc);
  float g = 1.0 / (ut * (E - Om * Lz));
  float T = tMax * 2.05 * pow(sqrt(6.0 * rIn) / rc, 0.75) * pow(max(0.0, 1.0 - sqrt(rIn / rc)), 0.25);
  float per = 70.0;
  float ph1 = fract(time / per);
  float ph2 = fract(time / per + 0.5);
  float lr = log(rc);
  float w1 = fbm(vec2((pc - Om * per * ph1) * 3.0 / 3.14159, lr * 9.0));
  float w2 = fbm(vec2((pc - Om * per * ph2) * 3.0 / 3.14159 + 7.3, lr * 9.0));
  float w = mix(w1, w2, abs(ph1 - 0.5) * 2.0);
  float lanes = 0.6 + 0.4 * smoothstep(0.2, 0.8, fbm(vec2(lr * 30.0, w * 3.0)));
  w = (0.35 + 1.1 * w * w) * lanes;
  float edge = smoothstep(rIn, rIn * 1.06, rc) * (1.0 - smoothstep(rOut * 0.7, rOut, rc));
  alpha = clamp(0.25 + 0.75 * w, 0.0, 1.0) * edge;
  if (g <= 0.0) return vec3(0.0);
  float b4 = pow(g, 4.0);
  float I = pow(T / tMax, 4.0) * b4 / (1.0 + b4 / 40.0) * w;
  return bb(T * g) * I * 2.2;
}

// Lattice on the horizon sphere at the unit direction p: 12 meridians, 6 parallels.
float lattice(vec3 p){
  float th = acos(clamp(p.z, -1.0, 1.0));
  float ph = atan(p.y, p.x);
  float k = 3.14159265 / 6.0;
  float lt = abs(fract(th / k + 0.5) - 0.5) * k;
  float lp = abs(fract(ph / k + 0.5) - 0.5) * k * sin(th);
  float w = fwidth(th) * 1.5 + 0.004;
  return max(smoothstep(w, 0.0, lt), smoothstep(w, 0.0, lp));
}

vec3 trace(vec3 d){
  float r = r0;
  float b = sqrt(2.0 / r);
  float dr = dot(d, C);
  vec3 dp = d - dr * C;
  float s = length(dp);
  vec3 T = s > 1e-6 ? dp / s : normalize(cross(C, abs(C.z) < 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0)));
  float E = 1.0 + b * dr;
  float L = r * s;
  float Lz = -L * dot(cross(C, T), vec3(0.0, 0.0, 1.0));
  float rp = dr + b;           // backward dr/dλ
  float psi = 0.0;
  // 0 our universe, 1 the other one; inside the horizon it is decided where the ray leaves.
  int world = r > 2.0 ? 0 : -1;
  float rEsc = max(max(r0 * 1.6, rOut * 1.4), 60.0);
  vec3 col = vec3(0.0);
  float trans = 1.0;
  vec3 gold = vec3(1.0, 0.68, 0.32);
  for (int i = 0; i < 800; i++){
    float h = steps * r / (abs(rp) + L / r + 0.02);
    // RK4 on (r, r', ψ)
    float r1 = r, v1 = rp;
    float a1 = L * L * (r1 - 3.0) / (r1 * r1 * r1 * r1), w1 = L / (r1 * r1);
    float r2 = r + 0.5 * h * v1, v2 = rp + 0.5 * h * a1;
    float a2 = L * L * (r2 - 3.0) / (r2 * r2 * r2 * r2), w2 = L / (r2 * r2);
    float r3 = r + 0.5 * h * v2, v3 = rp + 0.5 * h * a2;
    float a3 = L * L * (r3 - 3.0) / (r3 * r3 * r3 * r3), w3 = L / (r3 * r3);
    float r4 = r + h * v3, v4 = rp + h * a3;
    float a4 = L * L * (r4 - 3.0) / (r4 * r4 * r4 * r4), w4 = L / (r4 * r4);
    float rn = r + h * (v1 + 2.0 * v2 + 2.0 * v3 + v4) / 6.0;
    float rpn = rp + h * (a1 + 2.0 * a2 + 2.0 * a3 + a4) / 6.0;
    float psin = psi + h * (w1 + 2.0 * w2 + 2.0 * w3 + w4) / 6.0;
    float Rv = E * E - L * L * (1.0 - 2.0 / rn) / (rn * rn);
    if (Rv > 0.0 && rpn != 0.0) rpn = sign(rpn) * sqrt(Rv);

    // Crossing the horizon outward, backwards in time: where did this light come from?
    if (r < 2.0 && rn >= 2.0){
      if (world < 0){
        if (E > 0.0) world = 0;
        else if (eternal > 0.5) world = 1;
        else return col;
      }
      if (grid > 0.5){
        float f = (2.0 - r) / (rn - r);
        float pc = mix(psi, psin, f);
        col += trans * gold * lattice(cos(pc) * C + sin(pc) * T) * 0.22;
      }
    }
    // Into the horizon from outside, backwards in time: the past horizon, the shadow.
    if (r >= 2.0 && rn < 2.0 && world >= 0){
      if (grid > 0.5){
        float f = (r - 2.0) / (r - rn);
        float pc = mix(psi, psin, f);
        col += trans * gold * lattice(cos(pc) * C + sin(pc) * T) * 0.35;
      }
      return col;
    }
    // Through the plane of the disk.
    vec3 P0 = cos(psi) * C + sin(psi) * T;
    vec3 P1 = cos(psin) * C + sin(psin) * T;
    if (world == 0 && disk > 0.5 && P0.z * P1.z < 0.0){
      float f = P0.z / (P0.z - P1.z);
      float rc = mix(r, rn, f);
      if (rc > rIn && rc < rOut){
        vec3 Pc = normalize(mix(P0, P1, f));
        float al;
        vec3 e = diskLight(rc, atan(Pc.y, Pc.x), E, Lz, al);
        col += trans * e * al;
        trans *= 1.0 - al;
        if (trans < 0.01) return col;
      }
    }
    r = rn; rp = rpn; psi = psin;
    if (r < 0.01) return col;
    if (r > rEsc && rp > 0.0) break;
  }
  if (r < rEsc || world < 0) return col;
  vec3 rh = cos(psi) * C + sin(psi) * T;
  vec3 ph = -sin(psi) * C + cos(psi) * T;
  vec3 dir = normalize(rp * rh + (L / r) * ph);
  return col + trans * sky(dir, world, 1.0 / abs(E));
}

void main(){
  vec2 p = (2.0 * gl_FragCoord.xy - res) / res.y;
  vec3 d = normalize(look * vec3(p * tanHalf, 1.0));
  o = vec4(max(trace(d), vec3(0.0)), 1.0);
}`

export interface HorizonView {
  /** Camera radius r/M; anywhere from far outside to just above the singularity. */
  r: number
  /** Polar angle of the fall line from the disk's axis (radians); π/2 is in the disk plane. */
  theta: number
  /** Look offsets from facing the centre (radians). */
  yaw: number
  pitch: number
  fov: number
  disk: boolean
  rOut: number
  eternal: boolean
  grid: boolean
  exposure: number
  bloom: number
  dt: number
  step: number
}

export class HorizonRenderer {
  readonly stage: Stage
  readonly governor: Governor
  private prog: Program
  constructor(canvas: HTMLCanvasElement) {
    this.stage = new Stage(canvas)
    this.prog = this.stage.program(FRAG)
    this.governor = new Governor(1, 0.3, 32)
  }
  render(v: HorizonView, time: number, cw: number, ch: number, scale: number) {
    const st = Math.sin(v.theta)
    const ct = Math.cos(v.theta)
    const C: V3 = [st, 0, ct]
    const eth: V3 = [ct, 0, -st]
    // Facing the centre (−e_r) with north (−e_θ) up; pitch about the right axis, then yaw.
    let fwd: V3 = [-C[0], -C[1], -C[2]]
    let up: V3 = [-eth[0], -eth[1], -eth[2]]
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
          .set('time', time)
          .set('r0', v.r)
          .set('C', C)
          .set('look', look)
          .set('tanHalf', Math.tan(v.fov / 2))
          .set('rIn', 6)
          .set('rOut', v.rOut)
          .set('tMax', 5200)
          .set('disk', v.disk ? 1 : 0)
          .set('eternal', v.eternal ? 1 : 0)
          .set('grid', v.grid ? 1 : 0)
          .set('steps', v.step)
          .int('skyMode', 0)
      },
      { exposure: v.exposure, bloom: v.bloom, threshold: 1.1, vignette: 0.32, adapt: 1, dt: v.dt, key: 0.07 },
      time,
    )
  }
  dispose() {
    this.stage.dispose()
  }
}

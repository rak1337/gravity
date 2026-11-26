// The ship you fly, seen from behind: an original twin-engine fighter drawn over the sky in its own small scene,
// with engine plumes, ion trails that swing as you turn, and dust that streams past at speed. None of it is physics.

import { cross, dot, norm, type V3 } from '../lib/gl.ts'

export interface JetFrame {
  /** CSS pixels and the device pixel ratio to draw at. */
  w: number
  h: number
  dpr: number
  /** Vertical field of view, radians, the same as the sky's. */
  fov: number
  /** The chase camera and the ship, as world directions. */
  camFwd: V3
  camUp: V3
  shipFwd: V3
  shipUp: V3
  /** Roll into a turn, radians. */
  bank: number
  /** 0 to 1: how hard the engines burn, and how fast the dust goes by. */
  thr: number
  boost: number
  /** 0 to 1: how much of the ship to show. */
  show: number
  dt: number
  time: number
  still: boolean
}

type P3 = [number, number, number]

// ── the hull, built from lofted rings with flat faces ──
// Model space: x to the right, y up, z out of the nose.
const HULL = 0
const DARK = 1
const GLASS = 2
const ACCENT = 3
const GLOW = 4
export const NOZZLES: P3[] = [
  [0.62, -0.04, -1.97],
  [-0.62, -0.04, -1.97],
]

export function buildHull(): Float32Array {
  const out: number[] = []
  const tri = (a: P3, b: P3, c: P3, m: number, inside: P3) => {
    const u: P3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const v: P3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
    let n = norm(cross(u, v))
    const mid: P3 = [(a[0] + b[0] + c[0]) / 3 - inside[0], (a[1] + b[1] + c[1]) / 3 - inside[1], (a[2] + b[2] + c[2]) / 3 - inside[2]]
    let [p, q, r] = [a, b, c]
    if (dot(n, mid) < 0) {
      n = [-n[0], -n[1], -n[2]]
      ;[q, r] = [r, q]
    }
    for (const x of [p, q, r]) out.push(x[0], x[1], x[2], n[0], n[1], n[2], m)
  }
  const centre = (ps: P3[]): P3 => {
    const c: P3 = [0, 0, 0]
    for (const p of ps) for (let i = 0; i < 3; i++) c[i]! += p[i]! / ps.length
    return c
  }
  /** Joins rings of equal size into a closed surface; each band faces away from its own axis. */
  const loft = (rings: P3[][], m: number, capA = m, capB = m) => {
    const cs = rings.map(centre)
    for (let i = 0; i + 1 < rings.length; i++) {
      const A = rings[i]!
      const B = rings[i + 1]!
      const mid = centre([cs[i]!, cs[i + 1]!])
      for (let j = 0; j < A.length; j++) {
        const k = (j + 1) % A.length
        tri(A[j]!, A[k]!, B[k]!, m, mid)
        tri(A[j]!, B[k]!, B[j]!, m, mid)
      }
    }
    const all = centre(cs)
    const cap = (R: P3[], c: P3, mm: number) => {
      for (let j = 0; j < R.length; j++) tri(c, R[j]!, R[(j + 1) % R.length]!, mm, all)
    }
    cap(rings[0]!, cs[0]!, capA)
    cap(rings[rings.length - 1]!, cs[cs.length - 1]!, capB)
  }
  const hex = (z: number, w: number, h: number, yc: number, x = 0): P3[] => [
    [x + w, yc, z],
    [x + w * 0.55, yc + h, z],
    [x - w * 0.55, yc + h, z],
    [x - w, yc, z],
    [x - w * 0.6, yc - h * 0.75, z],
    [x + w * 0.6, yc - h * 0.75, z],
  ]
  const tube = (x: number, y: number, z: number, r: number, n = 8): P3[] =>
    Array.from({ length: n }, (_, i): P3 => [x + r * Math.cos((2 * Math.PI * (i + 0.5)) / n), y + r * Math.sin((2 * Math.PI * (i + 0.5)) / n), z])
  /** An airfoil section across the span: lead and trail along z, thickness in y. */
  const foil = (x: number, y: number, zl: number, zt: number, t: number): P3[] => {
    const zm = zl * 0.35 + zt * 0.65
    return [
      [x, y, zl],
      [x, y + t, zm],
      [x, y, zt],
      [x, y - t, zm],
    ]
  }
  /** The same, standing upright: thickness in x. */
  const fin = (x: number, y: number, zl: number, zt: number, t: number): P3[] => {
    const zm = zl * 0.35 + zt * 0.65
    return [
      [x, y, zl],
      [x + t, y, zm],
      [x, y, zt],
      [x - t, y, zm],
    ]
  }

  // fuselage, a long faceted dart
  loft(
    [
      hex(2.6, 0.015, 0.012, 0),
      hex(2.1, 0.12, 0.07, 0),
      hex(1.4, 0.26, 0.15, 0.02),
      hex(0.5, 0.4, 0.24, 0.04),
      hex(-0.6, 0.46, 0.28, 0.04),
      hex(-1.5, 0.4, 0.26, 0.02),
      hex(-1.85, 0.3, 0.2, 0.02),
    ],
    HULL,
    HULL,
    DARK,
  )
  // a dark spine behind the canopy
  loft([hex(0.05, 0.1, 0.05, 0.27), hex(-0.8, 0.13, 0.06, 0.29), hex(-1.6, 0.1, 0.05, 0.25)], DARK)
  // canopy
  loft([hex(1.5, 0.02, 0.02, 0.17), hex(1.15, 0.13, 0.1, 0.2), hex(0.6, 0.17, 0.13, 0.26), hex(0.05, 0.13, 0.1, 0.28), hex(-0.3, 0.03, 0.03, 0.28)], GLASS)

  for (const sx of [1, -1]) {
    // swept wing with a little droop
    loft([foil(0.3 * sx, 0, 0.3, -1.6, 0.07), foil(1.3 * sx, -0.06, -0.55, -1.65, 0.05), foil(2.15 * sx, -0.12, -1.15, -1.72, 0.03)], HULL)
    // a dark leading strake
    loft([foil(0.32 * sx, 0.005, 0.3, -0.25, 0.075), foil(1.3 * sx, -0.055, -0.55, -0.85, 0.052)], DARK)
    // tip fin, turned down, in the accent colour
    loft([fin(2.15 * sx, -0.1, -1.12, -1.76, 0.03), fin(2.2 * sx, -0.72, -1.45, -1.84, 0.02)], ACCENT)
    // long cannon along each tip
    loft([tube(2.15 * sx, -0.12, 1.15, 0.018), tube(2.15 * sx, -0.12, 0.9, 0.04), tube(2.15 * sx, -0.12, -1.35, 0.05)], DARK)
    // engine nacelle, glowing at the back
    loft(
      [
        tube(0.62 * sx, -0.04, 0.1, 0.12, 10),
        tube(0.62 * sx, -0.04, -0.3, 0.2, 10),
        tube(0.62 * sx, -0.04, -1.7, 0.21, 10),
        tube(0.62 * sx, -0.04, -1.95, 0.18, 10),
      ],
      HULL,
      DARK,
      GLOW,
    )
    // canted tail fin
    loft([fin(0.28 * sx, 0.24, -0.7, -1.8, 0.03), fin(0.52 * sx, 0.86, -1.45, -1.95, 0.014)], HULL)
  }
  return new Float32Array(out)
}

const HULL_VS = `#version 300 es
in vec3 p; in vec3 n; in float m;
uniform mat4 P; uniform mat3 R; uniform vec3 T;
out vec3 vn; out vec3 vp; out vec3 op; flat out int mat;
void main() {
  vec3 c = R * p + T;
  vp = c; vn = R * n; op = p; mat = int(m + 0.5);
  gl_Position = P * vec4(c, 1.0);
}`

const HULL_FS = `#version 300 es
precision highp float;
in vec3 vn; in vec3 vp; in vec3 op; flat in int mat;
uniform vec3 L; uniform float thr; uniform float time; uniform float fade;
uniform vec3 noz0; uniform vec3 noz1;
out vec4 o;
void main() {
  vec3 N = normalize(vn);
  vec3 V = normalize(-vp);
  if (dot(N, V) < 0.0) N = -N;
  vec3 base = mat == 0 ? vec3(0.46, 0.48, 0.52) : mat == 1 ? vec3(0.07, 0.075, 0.09) : mat == 2 ? vec3(0.015, 0.02, 0.035) : mat == 3 ? vec3(0.72, 0.34, 0.1) : vec3(0.0);
  // panel seams on the hull plates
  if (mat == 0) {
    vec2 g = vec2(op.z * 3.1, (op.x + op.y * 0.6) * 2.3);
    vec2 fw = max(fwidth(g), vec2(1e-4));
    vec2 d = 0.5 - abs(fract(g) - 0.5);
    vec2 s = 1.0 - smoothstep(vec2(0.0), fw * 1.2, d);
    base *= 1.0 - 0.45 * max(s.x, s.y);
    base *= 0.92 + 0.08 * fract(sin(dot(floor(g), vec2(12.9898, 78.233))) * 43758.5453);
  }
  float k = max(dot(N, L), 0.0);
  vec3 col = base * (k * vec3(1.0, 0.93, 0.82) * 1.7 + (0.55 + 0.45 * N.y) * vec3(0.07, 0.09, 0.16) + (0.5 - 0.5 * N.y) * vec3(0.05, 0.03, 0.02));
  vec3 H = normalize(L + V);
  float sp = mat == 2 ? pow(max(dot(N, H), 0.0), 90.0) * 2.2 : pow(max(dot(N, H), 0.0), 28.0) * (mat == 1 ? 0.25 : 0.5);
  col += sp * vec3(1.0, 0.95, 0.88);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 4.0);
  col += fres * vec3(0.25, 0.38, 0.75) * (mat == 2 ? 0.9 : 0.5);
  // the engines light the hull round them
  float e = exp(-length(op - noz0) * 2.6) + exp(-length(op - noz1) * 2.6);
  col += e * vec3(0.2, 0.45, 1.0) * (0.12 + 0.3 * thr);
  if (mat == 4) col = vec3(0.55, 0.82, 1.0) * (1.2 + 1.4 * thr) * (0.94 + 0.06 * sin(time * 47.0));
  col = col / (1.0 + col * 0.6);
  o = vec4(col * fade, fade);
}`

const GLOW_VS = `#version 300 es
in vec3 p; in vec2 uv; in vec4 c;
uniform mat4 P;
out vec2 vuv; out vec4 vc;
void main() { vuv = uv; vc = c; gl_Position = P * vec4(p, 1.0); }`

const GLOW_FS = `#version 300 es
precision highp float;
in vec2 vuv; in vec4 vc;
uniform int radial;
out vec4 o;
void main() {
  float k;
  if (radial == 1) {
    vec2 q = vuv * 2.0 - 1.0;
    float r2 = dot(q, q);
    k = exp(-r2 * 5.0) + 0.35 * exp(-r2 * 1.4);
    k *= 1.0 - smoothstep(0.85, 1.0, r2);
  } else {
    float x = (vuv.x - 0.5) * 3.2;
    k = exp(-x * x) * pow(max(1.0 - vuv.y, 0.0), 1.6);
  }
  // added light: colour without coverage
  o = vec4(vc.rgb * vc.a * k, 0.0);
}`

function compile(gl: WebGL2RenderingContext, vs: string, fs: string) {
  const sh = (type: number, src: string) => {
    const s = gl.createShader(type)!
    gl.shaderSource(s, src)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader error')
    return s
  }
  const p = gl.createProgram()!
  gl.attachShader(p, sh(gl.VERTEX_SHADER, vs))
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs))
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link error')
  return p
}

const DUST = 320
const DUST_FAR = 110
const DUST_BOX = 16
const TRAIL_N = 48
const TRAIL_LIFE = 0.42

interface Trail {
  p: P3[]
  age: number[]
}

export class JetRenderer {
  private gl: WebGL2RenderingContext
  private hull: WebGLProgram
  private glow: WebGLProgram
  private hullVao: WebGLVertexArrayObject
  private hullN: number
  private glowVao: WebGLVertexArrayObject
  private glowBuf: WebGLBuffer
  private glowData = new Float32Array(9 * 6 * 1200)
  private dust: P3[] = []
  private trails: Trail[] = [
    { p: [], age: [] },
    { p: [], age: [] },
  ]
  private prev: { r: V3; u: V3; b: V3 } | null = null
  private loc = new Map<string, WebGLUniformLocation | null>()

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true, depth: true })
    if (!gl) throw new Error('no WebGL 2')
    this.gl = gl
    this.hull = compile(gl, HULL_VS, HULL_FS)
    this.glow = compile(gl, GLOW_VS, GLOW_FS)

    const mesh = buildHull()
    this.hullN = mesh.length / 7
    this.hullVao = gl.createVertexArray()!
    gl.bindVertexArray(this.hullVao)
    const hb = gl.createBuffer()!
    gl.bindBuffer(gl.ARRAY_BUFFER, hb)
    gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW)
    const attr = (prog: WebGLProgram, name: string, size: number, stride: number, off: number) => {
      const l = gl.getAttribLocation(prog, name)
      if (l < 0) return
      gl.enableVertexAttribArray(l)
      gl.vertexAttribPointer(l, size, gl.FLOAT, false, stride * 4, off * 4)
    }
    attr(this.hull, 'p', 3, 7, 0)
    attr(this.hull, 'n', 3, 7, 3)
    attr(this.hull, 'm', 1, 7, 6)

    this.glowVao = gl.createVertexArray()!
    gl.bindVertexArray(this.glowVao)
    this.glowBuf = gl.createBuffer()!
    gl.bindBuffer(gl.ARRAY_BUFFER, this.glowBuf)
    gl.bufferData(gl.ARRAY_BUFFER, this.glowData.byteLength, gl.DYNAMIC_DRAW)
    attr(this.glow, 'p', 3, 9, 0)
    attr(this.glow, 'uv', 2, 9, 3)
    attr(this.glow, 'c', 4, 9, 5)
    gl.bindVertexArray(null)

    for (let i = 0; i < DUST; i++) this.dust.push(this.spawn(Math.random() ** 1.5))
  }

  private spawn(depth: number): P3 {
    // keep a clear lane round the ship so the dust passes by, not through it
    let x = 0
    let y = 0
    while (Math.abs(x) < 2.6 && Math.abs(y) < 1.8) {
      x = (Math.random() * 2 - 1) * DUST_BOX
      y = (Math.random() * 2 - 1) * DUST_BOX * 0.7
    }
    return [x, y, -2 - depth * DUST_FAR]
  }

  private u(p: WebGLProgram, name: string) {
    const key = `${p === this.hull ? 'h' : 'g'}:${name}`
    if (!this.loc.has(key)) this.loc.set(key, this.gl.getUniformLocation(p, name))
    return this.loc.get(key)!
  }

  render(f: JetFrame) {
    const { gl, canvas } = this
    const dpr = Math.min(f.dpr, 2)
    const cw = Math.max(1, Math.round(f.w * dpr))
    const ch = Math.max(1, Math.round(f.h * dpr))
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw
      canvas.height = ch
    }
    gl.viewport(0, 0, cw, ch)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)

    // camera basis, in world directions; camera space looks down -z
    const cf = norm(f.camFwd)
    const cr = norm(cross(cf, f.camUp))
    const cu = cross(cr, cf)
    const cb: V3 = [-cf[0], -cf[1], -cf[2]]
    const inCam = (v: V3): V3 => [dot(v, cr), dot(v, cu), dot(v, cb)]
    // carry what floats in space (dust, trails) through the turn of the camera since last frame
    const pv = this.prev
    const M = pv ? [inCam(pv.r), inCam(pv.u), inCam(pv.b)] : null
    const carry = (p: P3): P3 => (M ? [M[0]![0] * p[0] + M[1]![0] * p[1] + M[2]![0] * p[2], M[0]![1] * p[0] + M[1]![1] * p[1] + M[2]![1] * p[2], M[0]![2] * p[0] + M[1]![2] * p[1] + M[2]![2] * p[2]] : p)
    this.prev = { r: cr, u: cu, b: cb }
    const dt = Math.min(f.dt, 0.1)

    if (f.show <= 0.001) {
      for (const t of this.trails) {
        t.p.length = 0
        t.age.length = 0
      }
      return
    }

    const aspect = cw / ch
    const fl = 1 / Math.tan(f.fov / 2)
    const near = 0.1
    const far = 400
    const P = new Float32Array([fl / aspect, 0, 0, 0, 0, fl, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0])

    // the ship, in camera space: where it points, rolled into the turn
    const sf = norm(inCam(f.shipFwd))
    let su = inCam(f.shipUp)
    su = norm([su[0] - sf[0] * dot(su, sf), su[1] - sf[1] * dot(su, sf), su[2] - sf[2] * dot(su, sf)])
    const sr0 = cross(sf, su)
    const cb2 = Math.cos(f.bank)
    const sb2 = Math.sin(f.bank)
    const upB: V3 = norm([su[0] * cb2 + sr0[0] * sb2, su[1] * cb2 + sr0[1] * sb2, su[2] * cb2 + sr0[2] * sb2])
    const rgt = cross(sf, upB)
    const bob = f.still ? 0 : Math.sin(f.time * 1.3) * 0.05
    const T: P3 = [sf[0] * 2.4, -1.45 + sf[1] * 1.8 + bob, -8.8]
    const R = new Float32Array([...rgt, ...upB, ...sf])
    const toCam = (p: P3): P3 => [
      rgt[0] * p[0] + upB[0] * p[1] + sf[0] * p[2] + T[0],
      rgt[1] * p[0] + upB[1] * p[1] + sf[1] * p[2] + T[1],
      rgt[2] * p[0] + upB[2] * p[1] + sf[2] * p[2] + T[2],
    ]

    // hull
    gl.enable(gl.DEPTH_TEST)
    gl.depthMask(true)
    gl.disable(gl.BLEND)
    gl.useProgram(this.hull)
    gl.uniformMatrix4fv(this.u(this.hull, 'P'), false, P)
    gl.uniformMatrix3fv(this.u(this.hull, 'R'), false, R)
    gl.uniform3f(this.u(this.hull, 'T'), T[0], T[1], T[2])
    const L = norm([-0.45, 0.8, 0.5])
    gl.uniform3f(this.u(this.hull, 'L'), L[0], L[1], L[2])
    gl.uniform1f(this.u(this.hull, 'thr'), f.thr)
    gl.uniform1f(this.u(this.hull, 'time'), f.time)
    gl.uniform1f(this.u(this.hull, 'fade'), f.show)
    gl.uniform3f(this.u(this.hull, 'noz0'), ...NOZZLES[0]!)
    gl.uniform3f(this.u(this.hull, 'noz1'), ...NOZZLES[1]!)
    gl.bindVertexArray(this.hullVao)
    gl.drawArrays(gl.TRIANGLES, 0, this.hullN)

    // light: dust, trails, plumes and nozzle glow, added over the picture
    const D = this.glowData
    let n = 0
    const vert = (p: P3, u: number, v: number, c: readonly [number, number, number, number]) => {
      if (n + 9 > D.length) return
      D[n++] = p[0]
      D[n++] = p[1]
      D[n++] = p[2]
      D[n++] = u
      D[n++] = v
      D[n++] = c[0]
      D[n++] = c[1]
      D[n++] = c[2]
      D[n++] = c[3]
    }
    const quad = (a: P3, b: P3, c: P3, d: P3, col: readonly [number, number, number, number], v0 = 0, v1 = 1) => {
      vert(a, 0, v0, col)
      vert(b, 1, v0, col)
      vert(c, 1, v1, col)
      vert(a, 0, v0, col)
      vert(c, 1, v1, col)
      vert(d, 0, v1, col)
    }
    /** A strip from a to b that faces the camera, w wide. */
    const ribbon = (a: P3, b: P3, wa: number, wb: number, col: readonly [number, number, number, number], v0: number, v1: number) => {
      const seg: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
      const mid: V3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]
      const side = norm(cross(seg, mid))
      const A1: P3 = [a[0] - side[0] * wa, a[1] - side[1] * wa, a[2] - side[2] * wa]
      const A2: P3 = [a[0] + side[0] * wa, a[1] + side[1] * wa, a[2] + side[2] * wa]
      const B2: P3 = [b[0] + side[0] * wb, b[1] + side[1] * wb, b[2] + side[2] * wb]
      const B1: P3 = [b[0] - side[0] * wb, b[1] - side[1] * wb, b[2] - side[2] * wb]
      quad(A1, A2, B2, B1, col, v0, v1)
    }

    const speed = f.still ? 0 : f.thr * 70 + f.boost * 110
    const px = (1.5 / ch) * (2 / fl)
    const heat = Math.min(1, f.thr + f.boost * 0.5)

    // dust, which streams past as you go and swings as you turn
    if (!f.still) {
      const len = 0.15 + speed * 0.045
      for (let i = 0; i < this.dust.length; i++) {
        let p = carry(this.dust[i]!)
        p = [p[0], p[1], p[2] + speed * dt]
        if (p[2] > -0.5 || p[2] < -2 - DUST_FAR * 1.2 || Math.abs(p[0]) > DUST_BOX * 1.3 || Math.abs(p[1]) > DUST_BOX) p = this.spawn(0.85 + Math.random() * 0.15)
        this.dust[i] = p
        const fadeIn = Math.min(1, (p[2] + 2 + DUST_FAR) / 25)
        const a = (0.08 + 0.6 * heat) * fadeIn * f.show
        if (a < 0.01) continue
        const tail: P3 = [p[0], p[1], p[2] - len]
        // about a pixel and a half wide at any depth
        const wd = Math.max(0.012, -p[2] * px)
        ribbon(p, tail, wd, wd, [0.75, 0.85, 1, a], 0, 1)
      }
    }

    // ion trails from the nozzles, left behind in space
    NOZZLES.forEach((nz, i) => {
      const t = this.trails[i]!
      for (let j = 0; j < t.p.length; j++) {
        const q = carry(t.p[j]!)
        t.p[j] = [q[0], q[1], q[2] + speed * dt * 0.55]
        t.age[j]! += dt
      }
      while (t.age.length && t.age[t.age.length - 1]! > TRAIL_LIFE) {
        t.age.pop()
        t.p.pop()
      }
      if (!f.still && heat > 0.02) {
        t.p.unshift(toCam(nz))
        t.age.unshift(0)
        if (t.p.length > TRAIL_N) {
          t.p.length = TRAIL_N
          t.age.length = TRAIL_N
        }
      }
      for (let j = 0; j + 1 < t.p.length; j++) {
        const a = t.p[j]!
        const b = t.p[j + 1]!
        if (a[2] > -0.4 || b[2] > -0.4) continue
        const fa = 1 - t.age[j]! / TRAIL_LIFE
        const fb = 1 - t.age[j + 1]! / TRAIL_LIFE
        const col = [0.35, 0.65, 1, 0.55 * heat * f.show * fa] as const
        ribbon(a, b, 0.05 + 0.08 * (1 - fa), 0.05 + 0.08 * (1 - fb), col, 0, 0.15)
      }
    })

    // plumes out of the back, two crossed blades each
    const back: V3 = [-sf[0], -sf[1], -sf[2]]
    const flick = f.still ? 1 : 0.9 + 0.1 * Math.sin(f.time * 61) * Math.sin(f.time * 23)
    const plumeL = (0.5 + 2.6 * heat) * flick
    for (const nz of NOZZLES) {
      const a = toCam(nz)
      const b: P3 = [a[0] + back[0] * plumeL, a[1] + back[1] * plumeL, a[2] + back[2] * plumeL]
      const wv = 0.17 + 0.05 * heat
      for (const ax of [rgt, upB]) {
        const A1: P3 = [a[0] - ax[0] * wv, a[1] - ax[1] * wv, a[2] - ax[2] * wv]
        const A2: P3 = [a[0] + ax[0] * wv, a[1] + ax[1] * wv, a[2] + ax[2] * wv]
        const B2: P3 = [b[0] + ax[0] * wv * 0.3, b[1] + ax[1] * wv * 0.3, b[2] + ax[2] * wv * 0.3]
        const B1: P3 = [b[0] - ax[0] * wv * 0.3, b[1] - ax[1] * wv * 0.3, b[2] - ax[2] * wv * 0.3]
        quad(A1, A2, B2, B1, [0.35, 0.62, 1, (0.3 + 0.45 * heat) * f.show])
      }
    }
    const lineEnd = n / 9

    // a glow over each nozzle, facing the camera
    for (const nz of NOZZLES) {
      const c = toCam([nz[0], nz[1], nz[2] - 0.05])
      const s = (0.3 + 0.22 * heat) * flick
      const A: P3 = [c[0] - s, c[1] - s, c[2]]
      const B: P3 = [c[0] + s, c[1] - s, c[2]]
      const C: P3 = [c[0] + s, c[1] + s, c[2]]
      const E: P3 = [c[0] - s, c[1] + s, c[2]]
      quad(A, B, C, E, [0.55, 0.8, 1, (0.4 + 0.45 * heat) * f.show])
    }
    const total = n / 9

    gl.useProgram(this.glow)
    gl.uniformMatrix4fv(this.u(this.glow, 'P'), false, P)
    gl.bindVertexArray(this.glowVao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.glowBuf)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, D, 0, n)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE)
    gl.depthMask(false)
    gl.uniform1i(this.u(this.glow, 'radial'), 0)
    gl.drawArrays(gl.TRIANGLES, 0, lineEnd)
    gl.uniform1i(this.u(this.glow, 'radial'), 1)
    gl.drawArrays(gl.TRIANGLES, lineEnd, total - lineEnd)
    gl.depthMask(true)
    gl.bindVertexArray(null)
  }

  dispose() {
    const { gl } = this
    gl.deleteProgram(this.hull)
    gl.deleteProgram(this.glow)
    gl.deleteVertexArray(this.hullVao)
    gl.deleteVertexArray(this.glowVao)
    gl.deleteBuffer(this.glowBuf)
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}

// The motion scene, drawn in light. Where it belongs, the backdrop is the galaxy's own ray-marched
// disk (render.ts); over it go glowing paths, bodies and galaxies, all drawn into the same HDR
// target before bloom and tone mapping, so they glow together. Motion.tsx hands over geometry in
// scene units, built from the engine's samples; this file only draws it.

import { GLSL_COMMON, Program, type Post, type Reproj, type V3 } from '../lib/gl.ts'
import { GalaxyRenderer, type Other, type Shape, type SystemScene } from './render.ts'
import { Worlds } from './worlds.ts'

export interface Cam {
  eye: V3
  right: V3
  up: V3
  fwd: V3
  fov: number
}

/** Ribbon vertex: pos 3, prev 3, next 3, colour 4 (rgb × intensity, alpha), meta 4 (side, s, width, mode), trail 1. */
export const RIB_FLOATS = 18
/** Sprite: pos 3, colour 4, info 4 (size in CSS px, kind, light x, light y). */
export const SPR_FLOATS = 11
/** Galaxy disk instance: centre 3, axis u 3, axis v 3, tint 4 (rgb, brightness), seed 2 (seed, type). */
export const DSK_FLOATS = 15

/** Ribbon modes, read by the vertex shader. */
export const MODE = { still: 0, trail: 1, dash: 2, comoving: 3, hubble: 4, now: 5 } as const
/** Sprite kinds. */
export const KIND = { star: 0, planet: 1, sun: 2, ring: 3, core: 4, grain: 5 } as const

const PROJ = `
uniform vec3 eye;
uniform mat3 lookT;
uniform float tanHalf, aspect, pxk;
uniform vec2 res;
vec4 proj(vec3 p){ vec3 v = lookT * (p - eye); return vec4(v.x / (tanHalf * aspect), v.y / tanHalf, 0.0, v.z); }
`

const RIB_V = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aPrev;
layout(location = 2) in vec3 aNext;
layout(location = 3) in vec4 aCol;
layout(location = 4) in vec4 aMeta;
layout(location = 5) in float aTrail;
${PROJ}
uniform float cursor, ghost, scaleA, scaleH, nowZ, alpha;
out vec3 vCol;
out float vSide;
out float vDash;
vec3 place(vec3 p, float mode){
  if (mode > 2.5 && mode < 3.5) return vec3(p.xy * scaleA, p.z);
  if (mode > 3.5 && mode < 4.5) return vec3(p.xy * scaleH, p.z);
  if (mode > 4.5) return vec3(p.xy, p.z + nowZ);
  return p;
}
void main(){
  float mode = aMeta.w;
  vec4 c = proj(place(aPos, mode));
  vec4 p = proj(place(aPrev, mode));
  vec4 n = proj(place(aNext, mode));
  if (c.w < 1e-3) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vCol = vec3(0.0); vSide = 0.0; vDash = -1.0; return; }
  p.w = max(p.w, 1e-3);
  n.w = max(n.w, 1e-3);
  vec2 h = res * 0.5;
  vec2 sc = c.xy / c.w * h, sp = p.xy / p.w * h, sn = n.xy / n.w * h;
  vec2 d1 = sc - sp, d2 = sn - sc;
  float l1 = length(d1), l2 = length(d2);
  vec2 dir = vec2(1.0, 0.0);
  if (l1 > 1e-4 && l2 > 1e-4) dir = normalize(d1 / l1 + d2 / l2 + 1e-6);
  else if (l1 > 1e-4) dir = d1 / l1;
  else if (l2 > 1e-4) dir = d2 / l2;
  vec2 nrm = vec2(-dir.y, dir.x);
  float k = 1.0;
  float wid = aMeta.z;
  if (mode > 0.5 && mode < 1.5) {
    // a comet: bright at the cursor, fading over the trail, a ghost of the rest
    float dt = cursor - aMeta.y;
    float f = dt < 0.0 ? 0.0 : clamp(1.0 - dt / max(aTrail, 1e-4), 0.0, 1.0);
    k = ghost + 1.6 * pow(f, 2.2);
    wid *= 0.65 + 0.75 * f;
  }
  c.xy += nrm * aMeta.x * wid * pxk * 0.5 / h * c.w;
  gl_Position = c;
  vCol = aCol.rgb * aCol.a * k * alpha;
  vSide = aMeta.x;
  vDash = (mode > 1.5 && mode < 2.5) || (mode > 3.5 && mode < 4.5) ? aMeta.y : -1.0;
}`

const RIB_F = `#version 300 es
precision highp float;
in vec3 vCol;
in float vSide;
in float vDash;
out vec4 o;
void main(){
  if (vDash >= 0.0 && fract(vDash) > 0.5) discard;
  float x = abs(vSide);
  float prof = exp(-x * x * 10.0) + 0.2 * exp(-x * x * 2.4);
  o = vec4(vCol * prof * smoothstep(1.0, 0.8, x), 0.0);
}`

const SPR_V = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec4 aCol;
layout(location = 2) in vec4 aInfo;
${PROJ}
uniform float inf, alpha;
out vec3 vCol;
out vec3 vInfo;
out float vSize;
void main(){
  vec3 v = inf > 0.5 ? lookT * aPos : lookT * (aPos - eye);
  vSize = 0.0;
  if (v.z < 1e-3) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vCol = vec3(0.0); vInfo = vec3(0.0); return; }
  gl_Position = vec4(v.x / (tanHalf * aspect), v.y / tanHalf, 0.0, v.z);
  // a grain is never smaller than a few device pixels, so its dot lands whole on the grid
  gl_PointSize = aInfo.y > 4.5 ? max(3.0, aInfo.x * pxk) : aInfo.x * pxk;
  vSize = gl_PointSize;
  vCol = aCol.rgb * aCol.a * alpha;
  vInfo = aInfo.yzw;
}`

const SPR_F = `#version 300 es
precision highp float;
in vec3 vCol;
in vec3 vInfo;
in float vSize;
out vec4 o;
void main(){
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  q.y = -q.y;
  float r = length(q);
  if (r > 1.0) discard;
  float kind = vInfo.x;
  vec3 c = vec3(0.0);
  float edge = smoothstep(1.0, 0.7, r);
  if (kind < 0.5) {
    // a star: a tight core, a soft halo and faint spikes
    c = vCol * (exp(-r * r * 30.0) + 0.1 * exp(-r * 6.0));
    float sp = exp(-abs(q.x) * 60.0) * exp(-abs(q.y) * 4.0) + exp(-abs(q.y) * 60.0) * exp(-abs(q.x) * 4.0);
    c += vCol * sp * 0.25;
  } else if (kind < 1.5) {
    // a planet: a sphere lit from the Sun's side, an atmosphere on the lit limb, a little glow
    float R = 0.36;
    vec2 L = vInfo.yz;
    if (r < R) {
      vec2 s = q / R;
      float z = sqrt(max(0.0, 1.0 - dot(s, s)));
      vec3 n = vec3(s, z);
      vec3 l = normalize(vec3(L, 0.35));
      float d = max(dot(n, l), 0.0);
      c = vCol * (0.015 + d * 1.1);
      c += vCol * pow(1.0 - z, 2.5) * 0.9 * smoothstep(-0.2, 0.4, dot(n, l));
      c *= smoothstep(R, R - 0.05, r);
    }
    c += vCol * 0.2 * exp(-r * r * 9.0);
  } else if (kind < 2.5) {
    // the Sun: a white-hot disc, a corona, long thin spikes
    c = vCol * (3.0 * smoothstep(0.13, 0.09, r) + 1.4 * exp(-r * r * 26.0) + 0.3 * exp(-r * 5.0));
    float sp = exp(-abs(q.x) * 90.0) * exp(-abs(q.y) * 2.0) + exp(-abs(q.y) * 90.0) * exp(-abs(q.x) * 2.0);
    c += vCol * sp * 0.6;
  } else if (kind < 3.5) {
    // the chosen body's ring
    c = vCol * smoothstep(0.06, 0.0, abs(r - 0.82));
  } else if (kind < 4.5) {
    // a galactic core or a point of reference: a soft glow without spikes
    c = vCol * (exp(-r * r * 14.0) + 0.25 * exp(-r * 4.0));
  } else {
    // a grain: a crisp dot about a device pixel across, measured in pixels so it survives being small
    float rp = r * vSize * 0.5;
    c = vCol * exp(-rp * rp * 1.1);
  }
  o = vec4(c * edge, 0.0);
}`

const DSK_V = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aC;
layout(location = 1) in vec3 aU;
layout(location = 2) in vec3 aV;
layout(location = 3) in vec4 aTint;
layout(location = 4) in vec2 aSeed;
${PROJ}
uniform float scaleC, flatZ, minPx, alpha;
out vec2 vQ;
out vec3 vTint;
out vec2 vSeed;
const vec2 Q[6] = vec2[6](vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(1.0, 1.0), vec2(-1.0, -1.0), vec2(1.0, 1.0), vec2(-1.0, 1.0));
void main(){
  vec2 q = Q[gl_VertexID];
  vec3 c = aC * vec3(scaleC, scaleC, scaleC * (1.0 - flatZ));
  vec3 vc = lookT * (c - eye);
  if (vc.z < 1e-3) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vQ = vec2(2.0); vTint = vec3(0.0); vSeed = vec2(0.0); return; }
  // a galaxy smaller than a few pixels grows to that size and dims to keep its light
  float rad = max(length(aU), length(aV));
  float px = rad / (vc.z * tanHalf) * res.y * 0.5;
  float g = max(1.0, minPx * pxk / max(px, 1e-6));
  vec3 u = aU * g, v = aV * g;
  vec3 zf = vec3(1.0, 1.0, 1.0 - flatZ);
  gl_Position = proj(c + (u * q.x + v * q.y) * zf);
  vQ = q;
  vTint = aTint.rgb * aTint.a * alpha / (g * g);
  vSeed = aSeed;
}`

const DSK_F = `#version 300 es
precision highp float;
in vec2 vQ;
in vec3 vTint;
in vec2 vSeed;
out vec4 o;
${GLSL_COMMON}
void main(){
  float r = length(vQ);
  if (r > 1.0) discard;
  float th = atan(vQ.y, vQ.x);
  float seed = vSeed.x;
  vec3 col;
  if (vSeed.y < 0.5) {
    // a spiral: an old yellow bulge and disk, young blue arms, pink knots, dust on the inner edges
    float psi = th - log(max(r, 0.015)) * 2.4 + seed * 6.2832;
    float arm = pow(0.5 + 0.5 * cos(2.0 * psi), 3.0);
    float lane = pow(0.5 + 0.5 * cos(2.0 * psi + 0.7), 10.0);
    float n = fbm(vQ * 7.0 + seed * 37.0);
    float fine = vnoise(vQ * 38.0 + seed * 11.0);
    float disk = exp(-r / 0.2);
    float bulge = exp(-r * r / 0.0045);
    float young = exp(-r / 0.3) * arm * (0.35 + 1.1 * n) * smoothstep(0.04, 0.2, r);
    float knots = young * smoothstep(0.72, 0.95, fine) * 3.0;
    float dust = lane * smoothstep(0.06, 0.25, r) * (0.4 + 0.8 * n);
    col = vec3(1.0, 0.8, 0.58) * (disk * 0.7 + bulge * 4.0) + vec3(0.55, 0.72, 1.0) * young * 1.5 + vec3(1.0, 0.45, 0.6) * knots;
    col *= 1.0 - 0.7 * clamp(dust, 0.0, 1.0);
  } else {
    // an elliptical: a smooth warm glow, bright to the centre
    float s = pow(max(r, 1e-3) / 0.35, 0.25);
    col = vec3(1.0, 0.82, 0.64) * 0.06 * exp(-7.67 * (s - 1.0));
  }
  o = vec4(col * vTint * smoothstep(1.0, 0.75, r), 0.0);
}`

const SKY_F = `#version 300 es
precision highp float;
in vec2 uv;
uniform mat3 look;
uniform float tanHalf;
uniform vec2 res;
uniform float neb;
uniform vec3 tint;
out vec4 o;
${GLSL_COMMON}
void main(){
  vec2 ndc = uv * 2.0 - 1.0;
  vec3 d = normalize(look * vec3(ndc.x * tanHalf * res.x / res.y, ndc.y * tanHalf, 1.0));
  float n = fbm3(d * 1.8 + 3.0);
  float m = fbm3(d * 4.5 - 7.0);
  vec3 c = tint * neb * pow(n, 5.0) * (0.4 + m) + vec3(0.002, 0.0025, 0.004) * neb;
  o = vec4(c, 0.0);
}`

/** The photographed sky (Solar System Scope's Milky Way, CC BY 4.0) at infinity. The picture is in
 * galactic longitude and latitude, longitude rising to the left and south at the top. Mipmaps are
 * sampled with the gradient of whichever side of the seam is smooth, so no line shows where it wraps. */
const PHOTO_F = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D sky;
uniform mat3 look;
uniform vec3 gx, gy, gz;
uniform float tanHalf, gain;
uniform vec2 res;
out vec4 o;
void main(){
  vec2 ndc = uv * 2.0 - 1.0;
  vec3 d = normalize(look * vec3(ndc.x * tanHalf * res.x / res.y, ndc.y * tanHalf, 1.0));
  float l = atan(dot(d, gy), dot(d, gx));
  float b = asin(clamp(dot(d, gz), -1.0, 1.0));
  vec2 t = vec2(0.5 - l / 6.2831853, 0.5 + b / 3.14159265);
  vec2 t2 = vec2(fract(t.x + 0.5), t.y);
  vec2 dx = dFdx(t), dy = dFdy(t);
  vec2 dx2 = dFdx(t2), dy2 = dFdy(t2);
  if (abs(dx2.x) + abs(dy2.x) < abs(dx.x) + abs(dy.x)) { dx = dx2; dy = dy2; }
  vec3 c = textureGrad(sky, t, dx, dy).rgb;
  // The glow of the band comes from a blurred level; the stars are what stands above it. Through a
  // long lens a star in the photograph would swell into a soft disc, so the further the picture is
  // magnified the more its stars are narrowed back to points.
  vec2 sz = vec2(textureSize(sky, 0));
  float lod = log2(max(1e-4, max(length(dx * sz), length(dy * sz))));
  vec3 bg = textureLod(sky, t, max(lod, 0.0) + 3.0).rgb;
  vec3 st = max(c - bg, 0.0);
  float pk = max(st.r, max(st.g, st.b));
  float p = 1.5 + clamp(-lod, 0.0, 3.0) * 0.9;
  st *= pk > 1e-5 ? pow(pk, p - 1.0) : 0.0;
  // keep the black between the stars black, and lift the faint band
  float L = dot(bg, vec3(0.2126, 0.7152, 0.0722));
  bg *= L / (L + 0.012) * 1.6;
  o = vec4((bg + st) * gain, 0.0);
}`

class GP {
  readonly p: WebGLProgram
  private loc = new Map<string, WebGLUniformLocation | null>()
  constructor(
    private gl: WebGL2RenderingContext,
    vs: string,
    fs: string,
  ) {
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!
      gl.shaderSource(s, src)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader error')
      return s
    }
    const p = gl.createProgram()!
    const v = sh(gl.VERTEX_SHADER, vs)
    const f = sh(gl.FRAGMENT_SHADER, fs)
    gl.attachShader(p, v)
    gl.attachShader(p, f)
    gl.linkProgram(p)
    gl.deleteShader(v)
    gl.deleteShader(f)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link error')
    this.p = p
  }
  u(name: string) {
    if (!this.loc.has(name)) this.loc.set(name, this.gl.getUniformLocation(this.p, name))
    return this.loc.get(name)!
  }
  f(name: string, ...v: number[]) {
    const { gl } = this
    const l = this.u(name)
    if (l === null) return this
    if (v.length === 1) gl.uniform1f(l, v[0]!)
    else if (v.length === 2) gl.uniform2f(l, v[0]!, v[1]!)
    else gl.uniform3f(l, v[0]!, v[1]!, v[2]!)
    return this
  }
}

interface Buf {
  vao: WebGLVertexArrayObject
  buf: WebGLBuffer
  n: number
}

function buffer(gl: WebGL2RenderingContext, sizes: number[], instanced = false): Buf {
  const vao = gl.createVertexArray()!
  const buf = gl.createBuffer()!
  gl.bindVertexArray(vao)
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  const stride = sizes.reduce((a, b) => a + b, 0) * 4
  let off = 0
  sizes.forEach((s, i) => {
    gl.enableVertexAttribArray(i)
    gl.vertexAttribPointer(i, s, gl.FLOAT, false, stride, off)
    if (instanced) gl.vertexAttribDivisor(i, 1)
    off += s * 4
  })
  gl.bindVertexArray(null)
  return { vao, buf, n: 0 }
}

/** What one frame needs beyond the geometry already uploaded. */
export interface Frame {
  /** Canvas size in device pixels and its CSS height, so widths and sizes stay in CSS pixels. */
  cw: number
  ch: number
  cssH: number
  cam: Cam
  /**
   * The galaxy as backdrop, or null for open space. `B` turns a scene direction into the
   * galaxy's frame (row-major 3 × 3); `pos` is the galaxy camera in light years.
   */
  galaxy: {
    pos: V3
    B: number[]
    gain: number
    /** false leaves out the home galaxy's volume, keeping the far sky and any others. */
    volume?: boolean
    /** How many unresolved stars to draw, 0 to 1. */
    inside?: number
    /** Galaxies seen from outside, centred relative to the camera in light years. */
    others?: Other[]
    /** A ray-traced star system, in its own units relative to the camera. */
    system?: SystemScene | null
    /** Nearest distance the volume is marched from, light years. */
    near?: number
    /** Post-processing overrides. */
    post?: Partial<Post>
    /** The catalogued stars round the camera, drawn sharp over the volume, and the one picked. */
    points?: boolean
    pointGain?: number
    pick?: number
    /** A touch of aberration toward the way of travel, for the feel of speed. */
    eta?: number
    vdir?: V3
    /** Samples along each ray while the view moves and once it holds. */
    steps?: [number, number]
  } | null
  /** Faint nebulosity in open space, 0 to 1, and its colour. */
  neb: number
  nebTint: V3
  /** The photographed sky: how much of it, its brightness, and the galactic axes in scene directions
   * (toward the centre, toward longitude 90°, the north pole). */
  photo?: { a: number; gain: number; gx: V3; gy: V3; gz: V3 }
  exposure: number
  /** Fraction of the window played, for the trails. */
  cursor: number
  ghost: number
  /** Scale factor applied to the comoving lattice, the Hubble sphere's radius and the height of now. */
  scaleA: number
  scaleH: number
  nowZ: number
  ribbons: number
  sprites: number
  stars: number
  disks: { scale: number; flat: number; alpha: number; minPx: number }
  time: number
  dt: number
  /** The view has not changed since the last frame, so the backdrop may converge. */
  still: boolean
}

export class MotionScene {
  readonly gr: GalaxyRenderer
  private gl: WebGL2RenderingContext
  private rib: GP
  private spr: GP
  private dsk: GP
  private sky: Program
  private bRib: Buf
  private bSpr: Buf
  private bStar: Buf
  private bDsk: Buf
  private n = 0
  private tick = 0
  private lastCam: Reproj['cur'] | null = null
  private lastPos: number[] | null = null
  private worlds: Worlds
  private photoP: Program
  private photoT: WebGLTexture | null = null
  private photoImg: ImageBitmap | null = null
  private photoDone = false

  constructor(canvas: HTMLCanvasElement, shape: Shape) {
    this.gr = new GalaxyRenderer(canvas, shape)
    const gl = (this.gl = this.gr.stage.gl)
    this.rib = new GP(gl, RIB_V, RIB_F)
    this.spr = new GP(gl, SPR_V, SPR_F)
    this.dsk = new GP(gl, DSK_V, DSK_F)
    this.sky = this.gr.stage.program(SKY_F)
    this.bRib = buffer(gl, [3, 3, 3, 4, 4, 1])
    this.bSpr = buffer(gl, [3, 4, 4])
    this.bStar = buffer(gl, [3, 4, 4])
    this.bDsk = buffer(gl, [3, 3, 3, 4, 2], true)
    this.worlds = new Worlds(gl, this.gr.stage.float)
    this.photoP = this.gr.stage.program(PHOTO_F)
    this.setStars()
    const max = Math.min(8192, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number)
    fetch(`${import.meta.env.BASE_URL}maps/sky.jpg`)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error('sky'))))
      .then((b) => createImageBitmap(b, { imageOrientation: 'none', colorSpaceConversion: 'none', premultiplyAlpha: 'none', resizeWidth: max, resizeHeight: max / 2, resizeQuality: 'high' }))
      .then((img) => (this.photoImg = img))
      .catch(() => (this.photoDone = true))
  }

  private photoUpload() {
    const img = this.photoImg
    if (!img) return
    const gl = this.gl
    const t = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(img.width)) + 1, gl.SRGB8_ALPHA8, img.width, img.height)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, img)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic')
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8)
    img.close()
    this.photoImg = null
    this.photoT = t
    this.photoDone = true
  }

  private upload(b: Buf, data: Float32Array, n: number, usage: number) {
    const gl = this.gl
    gl.bindBuffer(gl.ARRAY_BUFFER, b.buf)
    gl.bufferData(gl.ARRAY_BUFFER, data, usage)
    b.n = n
  }
  setRibbons(data: Float32Array, verts: number) {
    this.upload(this.bRib, data, verts, this.gl.DYNAMIC_DRAW)
  }
  setSprites(data: Float32Array, count: number) {
    this.upload(this.bSpr, data, count, this.gl.STREAM_DRAW)
  }
  setDisks(data: Float32Array, count: number) {
    this.upload(this.bDsk, data, count, this.gl.DYNAMIC_DRAW)
  }

  /** Background stars, a fixed pictorial field at infinity. */
  private setStars() {
    let seed = 7
    const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
    const N = 2600
    const d = new Float32Array(N * SPR_FLOATS)
    for (let i = 0; i < N; i++) {
      const z = rnd() * 2 - 1
      const ph = rnd() * Math.PI * 2
      const rr = Math.sqrt(1 - z * z)
      const T = 2800 + 9000 * rnd() ** 2
      const [r, g, b] = kelvin(T)
      const I = Math.min(6, 0.05 * rnd() ** -1.3)
      d.set([Math.cos(ph) * rr, Math.sin(ph) * rr, z, r * I, g * I, b * I, 1, 2.2 + 2.6 * Math.min(1, I / 3), KIND.star, 0, 0], i * SPR_FLOATS)
    }
    this.upload(this.bStar, d, N, this.gl.STATIC_DRAW)
  }

  /** Loads what the scene still needs, a step a call; true once the first moving frame cannot stall. */
  warm(): boolean {
    if (!this.worlds.warm()) return false
    if (this.photoImg) {
      this.photoUpload()
      return false
    }
    return this.photoDone
  }

  render(F: Frame) {
    const gr = this.gr
    const gl = this.gl
    const { cam } = F
    const tanHalf = Math.tan(cam.fov / 2)
    const look = [...cam.right, ...cam.up, ...cam.fwd]
    this.n = F.still ? this.n + 1 : 1
    this.tick++
    // The sky is ray-marched with jitter, so one frame alone is grainy. Its frames are averaged, each
    // pixel's history looked up where its direction fell in the last frame, which is exact for a sky
    // at infinity however the camera turns. Moving through the sky itself (parallax, in the outer
    // stages) still refreshes it faster, so nothing drags.
    const aspect = F.cw / F.ch
    const here = { r: [...cam.right] as V3, u: [...cam.up] as V3, f: [...cam.fwd] as V3, tx: tanHalf * aspect, ty: tanHalf }
    const reproj: Reproj | undefined = this.lastCam ? { cur: here, prev: this.lastCam } : undefined
    this.lastCam = here
    const gp = F.galaxy?.pos
    const lp = this.lastPos
    const rel = gp && lp ? Math.hypot(gp[0] - lp[0], gp[1] - lp[1], gp[2] - lp[2]) / Math.max(1e-9, Math.hypot(gp[0], gp[1], gp[2])) : 0
    this.lastPos = gp ? [...gp] : null
    const moving = !reproj ? 1 : rel < 2e-4 ? 0.14 : rel < 2e-3 ? 0.3 : rel < 1e-2 ? 0.6 : 1
    const accum = F.still ? (this.n > 40 ? 0 : 1 / this.n) : moving
    const post: Partial<Post> = { exposure: F.exposure, bloom: 0.55, threshold: 1.1, vignette: 0.42, adapt: 0, key: 0.035, black: 0.003 }

    const scale = gr.governor.scale
    const G = F.galaxy
    const B = G?.B
    const m = (v: V3): V3 => (B ? [B[0]! * v[0] + B[1]! * v[1] + B[2]! * v[2], B[3]! * v[0] + B[4]! * v[1] + B[5]! * v[2], B[6]! * v[0] + B[7]! * v[1] + B[8]! * v[2]] : v)
    const sys = G?.system ?? null
    const sharp = sys ? sys.bodies.filter((b) => b.tex !== undefined) : []
    const sysRest = sys && sharp.length ? { ...sys, bodies: sys.bodies.filter((b) => b.tex === undefined) } : sys

    const overlay = (w: number, h: number) => {
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE)
      const common = (p: GP) => {
        gl.useProgram(p.p)
        p.f('eye', ...cam.eye)
        gl.uniformMatrix3fv(p.u('lookT'), true, look)
        p.f('tanHalf', tanHalf).f('aspect', w / h).f('pxk', h / F.cssH).f('res', w, h)
      }
      const ph = F.photo
      if (ph && ph.a > 0 && this.photoT) {
        const st = gr.stage
        gl.bindVertexArray(st.vao)
        gl.activeTexture(gl.TEXTURE0)
        gl.bindTexture(gl.TEXTURE_2D, this.photoT)
        this.photoP
          .use()
          .set('look', look)
          .set('tanHalf', tanHalf)
          .set('res', [w, h])
          .set('gx', [...ph.gx])
          .set('gy', [...ph.gy])
          .set('gz', [...ph.gz])
          .set('gain', ph.a * ph.gain)
          .int('sky', 0)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
      }
      if (F.stars > 0 && this.bStar.n) {
        common(this.spr)
        this.spr.f('inf', 1).f('alpha', F.stars)
        gl.bindVertexArray(this.bStar.vao)
        gl.drawArrays(gl.POINTS, 0, this.bStar.n)
      }
      if (F.disks.alpha > 0 && this.bDsk.n) {
        common(this.dsk)
        this.dsk.f('scaleC', F.disks.scale).f('flatZ', F.disks.flat).f('minPx', F.disks.minPx).f('alpha', F.disks.alpha)
        gl.bindVertexArray(this.bDsk.vao)
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.bDsk.n)
      }
      if (F.ribbons > 0 && this.bRib.n) {
        common(this.rib)
        this.rib.f('cursor', F.cursor).f('ghost', F.ghost).f('scaleA', F.scaleA).f('scaleH', F.scaleH).f('nowZ', F.nowZ).f('alpha', F.ribbons)
        gl.bindVertexArray(this.bRib.vao)
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, this.bRib.n)
      }
      if (F.sprites > 0 && this.bSpr.n) {
        common(this.spr)
        this.spr.f('inf', 0).f('alpha', F.sprites)
        gl.bindVertexArray(this.bSpr.vao)
        gl.drawArrays(gl.POINTS, 0, this.bSpr.n)
      }
      // the worlds last, solid over the trails and glows that pass behind them
      if (sys && sharp.length) {
        this.worlds.draw({ w, h, look: [...m(cam.right), ...m(cam.up), ...m(cam.fwd)], tanHalf, time: F.time, sys, bodies: sharp })
        gl.blendFunc(gl.ONE, gl.ONE)
      }
      gl.bindVertexArray(null)
    }

    if (G && (G.gain > 1e-4 || G.others?.length || G.system || G.volume === false)) {
      gr.render(
        {
          pos: G.pos,
          right: m(cam.right),
          up: m(cam.up),
          fwd: m(cam.fwd),
          fov: cam.fov,
          vdir: G.vdir ?? [0, 0, 1],
          eta: G.eta ?? 0,
          near: G.near ?? 2,
          gain: 0.03 * G.gain,
          exposure: F.exposure,
          adapt: 0,
          dt: F.dt,
          points: G.points ?? false,
          pointGain: G.pointGain,
          system: sysRest,
          volume: G.volume,
          inside: G.inside,
          others: G.others,
          pick: G.pick ?? -1,
          time: F.time,
          steps: G.steps ? (this.n > 2 ? G.steps[1] : G.steps[0]) : this.n > 2 ? 40 : 56,
          frame: this.tick,
          accum,
          reproj,
          overlay,
          post: G.post ? { ...post, ...G.post } : post,
        },
        F.cw,
        F.ch,
        scale,
      )
    } else {
      gr.stage.frame(
        F.cw,
        F.ch,
        scale,
        this.sky,
        (p, w, h) => {
          p.set('look', look).set('tanHalf', tanHalf).set('res', [w, h]).set('neb', F.neb).set('tint', [...F.nebTint])
        },
        { exposure: F.exposure, bloom: 0.55, threshold: 1.1, vignette: 0.42, adapt: 0, key: 0.035, black: 0.003 },
        F.time,
        overlay,
        accum,
        reproj,
      )
    }
  }

  dispose() {
    const gl = this.gl
    for (const p of [this.rib, this.spr, this.dsk]) gl.deleteProgram(p.p)
    for (const b of [this.bRib, this.bSpr, this.bStar, this.bDsk]) {
      gl.deleteBuffer(b.buf)
      gl.deleteVertexArray(b.vao)
    }
    this.worlds.dispose()
    this.gr.dispose()
  }
}

/** Linear RGB of a blackbody, roughly, for the pictorial star field. */
export function kelvin(T: number): [number, number, number] {
  const t = T / 100
  const r = t <= 66 ? 1 : Math.min(1, 1.2929 * (t - 60) ** -0.1332)
  const g = t <= 66 ? Math.max(0, Math.min(1, 0.39 * Math.log(t) - 0.6318)) : Math.min(1, 1.1299 * (t - 60) ** -0.0755)
  const b = t >= 66 ? 1 : t <= 19 ? 0 : Math.max(0, Math.min(1, 0.5432 * Math.log(t - 10) - 1.1963))
  return [r ** 2.2, g ** 2.2, b ** 2.2]
}

/** A CSS hex colour as linear RGB. */
export function linear(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  const c = (v: number) => (v / 255) ** 2.2
  return [c((n >> 16) & 255), c((n >> 8) & 255), c(n & 255)]
}

/** Builds one triangle strip of screen-facing ribbons, joined by degenerate triangles. */
export class Ribbons {
  private d: Float32Array = new Float32Array(1 << 16)
  n = 0
  private push(p: number[], prev: number[], next: number[], col: number[], side: number, s: number, w: number, mode: number, trail: number) {
    if ((this.n + 1) * RIB_FLOATS > this.d.length) {
      const g = new Float32Array(this.d.length * 2)
      g.set(this.d)
      this.d = g
    }
    const o = this.n * RIB_FLOATS
    const d = this.d
    d[o] = p[0]!
    d[o + 1] = p[1]!
    d[o + 2] = p[2]!
    d[o + 3] = prev[0]!
    d[o + 4] = prev[1]!
    d[o + 5] = prev[2]!
    d[o + 6] = next[0]!
    d[o + 7] = next[1]!
    d[o + 8] = next[2]!
    d[o + 9] = col[0]!
    d[o + 10] = col[1]!
    d[o + 11] = col[2]!
    d[o + 12] = col[3]!
    d[o + 13] = side
    d[o + 14] = s
    d[o + 15] = w
    d[o + 16] = mode
    d[o + 17] = trail
    this.n++
  }
  /**
   * One line through `pts`. `col` is linear rgb × intensity and an alpha; `s` gives each point's
   * place along the window (for trails) or along the dashes.
   */
  line(pts: number[][], col: number[], width: number, mode: number = MODE.still, s?: number[], trail = 1) {
    const n = pts.length
    if (n < 2) return
    const first = this.n
    for (let i = 0; i < n; i++) {
      const p = pts[i]!
      const prev = pts[Math.max(0, i - 1)]!
      const next = pts[Math.min(n - 1, i + 1)]!
      const si = s ? s[i]! : i / (n - 1)
      if (i === 0 && first > 0) this.push(p, prev, next, col, -1, si, width, mode, trail)
      this.push(p, prev, next, col, -1, si, width, mode, trail)
      this.push(p, prev, next, col, 1, si, width, mode, trail)
    }
    // repeat the last vertex so the next line starts with a degenerate join
    const p = pts[n - 1]!
    this.push(p, pts[n - 2]!, p, col, 1, s ? s[n - 1]! : 1, width, mode, trail)
  }
  /** One line with its own colour (linear rgb × intensity, alpha) and width (CSS px) at every point. */
  strip(pts: number[][], cols: number[][], widths: number[]) {
    const n = pts.length
    if (n < 2) return
    const first = this.n
    for (let i = 0; i < n; i++) {
      const p = pts[i]!
      const prev = pts[Math.max(0, i - 1)]!
      const next = pts[Math.min(n - 1, i + 1)]!
      const c = cols[i]!
      const w = widths[i]!
      if (i === 0 && first > 0) this.push(p, prev, next, c, -1, 0, w, MODE.still, 1)
      this.push(p, prev, next, c, -1, 0, w, MODE.still, 1)
      this.push(p, prev, next, c, 1, 0, w, MODE.still, 1)
    }
    const p = pts[n - 1]!
    this.push(p, pts[n - 2]!, p, cols[n - 1]!, 1, 0, widths[n - 1]!, MODE.still, 1)
  }
  /** A circle of radius r about (cx, cy) at height z, in the plane. */
  circle(r: number, z: number, col: number[], width: number, mode: number = MODE.still, dashes = 0, segs = 160) {
    const pts: number[][] = []
    const s: number[] = []
    for (let k = 0; k <= segs; k++) {
      const th = (k / segs) * Math.PI * 2
      pts.push([Math.cos(th) * r, Math.sin(th) * r, z])
      s.push(dashes ? (k / segs) * dashes : k / segs)
    }
    this.line(pts, col, width, mode, s)
  }
  data() {
    return this.d.subarray(0, this.n * RIB_FLOATS)
  }
  clear() {
    this.n = 0
  }
}

// A small WebGL2 toolkit shared by the visual labs: full-screen shader programs, an HDR
// render target, and a filmic post chain (dual-filter bloom, ACES tone mapping, vignette and
// dither). Scenes render linear radiance; the post chain decides how it looks on screen.

const VERT = `#version 300 es
layout(location = 0) in vec2 p;
out vec2 uv;
void main(){ uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`

/** GLSL shared by scenes: hashing, value noise, fbm and a blackbody colour. */
export const GLSL_COMMON = `
float hash13(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float hash12(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vnoise(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash12(i), hash12(i+vec2(1,0)), f.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), f.x), f.y); }
float vnoise3(vec3 p){ vec3 i = floor(p); vec3 f = fract(p); f = f*f*(3.0-2.0*f);
  float a = mix(mix(hash13(i), hash13(i+vec3(1,0,0)), f.x), mix(hash13(i+vec3(0,1,0)), hash13(i+vec3(1,1,0)), f.x), f.y);
  float b = mix(mix(hash13(i+vec3(0,0,1)), hash13(i+vec3(1,0,1)), f.x), mix(hash13(i+vec3(0,1,1)), hash13(i+vec3(1,1,1)), f.x), f.y);
  return mix(a, b, f.z); }
float fbm(vec2 p){ float s = 0.0, w = 0.5; for (int i = 0; i < 5; i++){ s += w * vnoise(p); p = p * 2.03 + 17.1; w *= 0.5; } return s; }
float fbm3(vec3 p){ float s = 0.0, w = 0.5; for (int i = 0; i < 4; i++){ s += w * vnoise3(p); p = p * 2.07 + 11.3; w *= 0.5; } return s; }
// Normalised chromaticity of a blackbody at temperature T (kelvin), luminance about 1.
vec3 bb(float T){
  float t = clamp(T, 800.0, 40000.0) / 100.0;
  float r = t <= 66.0 ? 1.0 : clamp(1.2929362 * pow(t - 60.0, -0.1332048), 0.0, 1.0);
  float g = t <= 66.0 ? clamp(0.3900816 * log(t) - 0.6318414, 0.0, 1.0) : clamp(1.1298909 * pow(t - 60.0, -0.0755148), 0.0, 1.0);
  float b = t >= 66.0 ? 1.0 : (t <= 19.0 ? 0.0 : clamp(0.5432068 * log(t - 10.0) - 1.1962541, 0.0, 1.0));
  vec3 c = pow(vec3(r, g, b), vec3(2.2));
  return c / max(0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b, 1e-4);
}
`

const DOWN = `#version 300 es
precision highp float;
in vec2 uv; uniform sampler2D src; uniform vec2 texel; uniform float threshold; uniform float first; out vec4 o;
vec3 pre(vec3 c){ if (first < 0.5) return c;
  if (any(isnan(c)) || any(isinf(c))) return vec3(0.0); c = min(c, vec3(6e4)); float b = max(c.r, max(c.g, c.b));
  float k = max(b - threshold, 0.0); k = k * k / (b + 1e-4); return c * k / max(b, 1e-4) + c * 0.02; }
void main(){
  vec3 s = pre(texture(src, uv).rgb) * 4.0;
  s += pre(texture(src, uv - texel).rgb); s += pre(texture(src, uv + texel).rgb);
  s += pre(texture(src, uv + vec2(texel.x, -texel.y)).rgb); s += pre(texture(src, uv - vec2(texel.x, -texel.y)).rgb);
  o = vec4(min(s / 8.0, vec3(6e4)), 1.0);
}`

const UP = `#version 300 es
precision highp float;
in vec2 uv; uniform sampler2D src; uniform sampler2D add; uniform vec2 texel; uniform float addw; out vec4 o;
void main(){
  vec3 s = texture(src, uv + vec2(-texel.x * 2.0, 0.0)).rgb + texture(src, uv + vec2(texel.x * 2.0, 0.0)).rgb
    + texture(src, uv + vec2(0.0, -texel.y * 2.0)).rgb + texture(src, uv + vec2(0.0, texel.y * 2.0)).rgb;
  s += 2.0 * (texture(src, uv + texel).rgb + texture(src, uv - texel).rgb
    + texture(src, uv + vec2(texel.x, -texel.y)).rgb + texture(src, uv + vec2(-texel.x, texel.y)).rgb);
  o = vec4(s / 12.0 + addw * texture(add, uv).rgb, 1.0);
}`

// Eye adaptation: the mean luminance of a 16 x 16 grid over the scene (the mean, not the
// log-average, so a black shadow filling the view does not pull the exposure up), stored as
// (log2 L + 16) / 32 so it fits an 8-bit target too, eased toward the previous value.
const ADAPT = `#version 300 es
precision highp float;
in vec2 uv; uniform sampler2D src; uniform sampler2D prev; uniform float rate; out vec4 o;
void main(){
  float s = 0.0;
  for (int j = 0; j < 16; j++) for (int i = 0; i < 16; i++) {
    vec3 c = texture(src, (vec2(i, j) + 0.5) / 16.0).rgb;
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    if (isnan(l) || isinf(l)) l = 0.0;
    s += clamp(l, 0.0, 6e4);
  }
  float now = clamp((log2(max(s / 256.0, 1e-5)) + 16.0) / 32.0, 0.0, 1.0);
  float was = texture(prev, vec2(0.5)).r;
  o = vec4(mix(was, now, rate), 0.0, 0.0, 1.0);
}`

const COMPOSITE = `#version 300 es
precision highp float;
in vec2 uv; uniform sampler2D hdr; uniform sampler2D bloom; uniform float exposure; uniform float bloomk;
uniform float vignette; uniform float time; uniform float tonemap; uniform vec2 res;
uniform sampler2D eye; uniform float adapt; uniform float key; uniform float black; uniform float grade; out vec4 o;
vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main(){
  vec3 h = texture(hdr, uv).rgb;
  vec2 q0 = uv - 0.5;
  if (grade > 0.0) {
    // a lens's lateral colour: red and blue land a little apart toward the edges of the frame
    vec2 ca = q0 * dot(q0, q0) * 0.012 * grade;
    h = vec3(texture(hdr, uv - ca).r, h.g, texture(hdr, uv + ca).b);
  }
  if (any(isnan(h)) || any(isinf(h))) h = vec3(0.0);
  vec3 c = h + bloomk * texture(bloom, uv).rgb;
  if (adapt > 0.0) {
    float avg = exp2(texture(eye, vec2(0.5)).r * 32.0 - 16.0);
    c *= mix(1.0, clamp(key / avg, 1.0 / 8192.0, 2.0), adapt);
  }
  c *= exposure;
  // a soft black point: faint light rolls off to black instead of lifting the shadows to grey
  if (black > 0.0) c = c * c / (c + black);
  c = tonemap > 0.5 ? aces(c) : clamp(c, 0.0, 1.0);
  vec2 q = q0; q.x *= res.x / res.y;
  c *= mix(1.0, smoothstep(1.25, 0.25, length(q)), vignette);
  if (grade > 0.0) {
    // Film print: mids warmed toward amber, shadows pressed to a clean black, highlights left white.
    vec3 warm = pow(c, vec3(0.94, 1.02, 1.16));
    vec3 s = warm * warm * (3.0 - 2.0 * warm);
    c = mix(c, mix(warm, s, 0.45), grade);
  }
  c = pow(c, vec3(1.0 / 2.2));
  float n = fract(sin(dot(gl_FragCoord.xy + fract(time) * 61.0, vec2(12.9898, 78.233))) * 43758.5453);
  if (grade > 0.0) {
    // grain: strongest in the mid-tones, as in a print, and new every frame
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float m = fract(sin(dot(gl_FragCoord.xy * 0.71 + fract(time * 1.7) * 113.0, vec2(39.346, 11.135))) * 24634.6345);
    c += (m - 0.5) * 0.07 * grade * (0.25 + l * (1.0 - l) * 3.0);
  }
  o = vec4(c + (n - 0.5) / 255.0, 1.0);
}`

// History blend for progressive scenes: the new frame is mixed into the running average with
// weight w (1 starts afresh), and a plain copy for upsampling it to the present target.
const BLEND = `#version 300 es
precision highp float;
in vec2 uv; uniform sampler2D cur; uniform sampler2D prev; uniform float w; out vec4 o;
// reprojection for a scene at infinity: where this pixel's direction fell in the last frame's view
uniform int rp; uniform vec3 cR, cU, cF, pR, pU, pF; uniform vec2 cT, pT;
void main(){
  vec4 c = texture(cur, uv);
  if (any(isnan(c)) || any(isinf(c))) c = vec4(0.0);
  vec2 q = uv;
  float k = w;
  if (rp == 1 && k < 1.0) {
    vec2 n = uv * 2.0 - 1.0;
    vec3 d = cR * n.x * cT.x + cU * n.y * cT.y + cF;
    float z = dot(d, pF);
    if (z <= 1e-4) k = 1.0;
    else {
      q = vec2(dot(d, pR) / (z * pT.x), dot(d, pU) / (z * pT.y)) * 0.5 + 0.5;
      if (any(lessThan(q, vec2(0.0))) || any(greaterThan(q, vec2(1.0)))) k = 1.0;
    }
  }
  o = k >= 1.0 ? c : mix(texture(prev, q), c, k);
}`

const COPY = `#version 300 es
precision highp float;
in vec2 uv; uniform sampler2D src; out vec4 o;
void main(){ o = texture(src, uv); }`

type Uniform = number | readonly number[] | Float32Array

export class Program {
  readonly p: WebGLProgram
  private loc = new Map<string, WebGLUniformLocation | null>()
  constructor(private gl: WebGL2RenderingContext, frag: string) {
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!
      gl.shaderSource(s, src)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(s) ?? 'shader error'
        gl.deleteShader(s)
        throw new Error(log)
      }
      return s
    }
    const p = gl.createProgram()!
    const v = sh(gl.VERTEX_SHADER, VERT)
    const f = sh(gl.FRAGMENT_SHADER, frag)
    gl.attachShader(p, v)
    gl.attachShader(p, f)
    gl.linkProgram(p)
    gl.deleteShader(v)
    gl.deleteShader(f)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link error')
    this.p = p
  }
  use() {
    this.gl.useProgram(this.p)
    return this
  }
  private at(name: string) {
    if (!this.loc.has(name)) this.loc.set(name, this.gl.getUniformLocation(this.p, name))
    return this.loc.get(name)!
  }
  set(name: string, v: Uniform) {
    const { gl } = this
    const l = this.at(name)
    if (l === null) return this
    if (typeof v === 'number') gl.uniform1f(l, v)
    else if (v.length === 2) gl.uniform2f(l, v[0]!, v[1]!)
    else if (v.length === 3) gl.uniform3f(l, v[0]!, v[1]!, v[2]!)
    else if (v.length === 4) gl.uniform4f(l, v[0]!, v[1]!, v[2]!, v[3]!)
    else if (v.length === 9) gl.uniformMatrix3fv(l, false, v as Float32Array | number[])
    else if (v.length === 16) gl.uniformMatrix4fv(l, false, v as Float32Array | number[])
    return this
  }
  /** A `uniform float name[n]` array. */
  floats(name: string, v: Float32Array) {
    const l = this.at(name)
    if (l !== null) this.gl.uniform1fv(l, v)
    return this
  }
  /** A `uniform vec4 name[n]` array, four floats to an element. */
  vec4s(name: string, v: Float32Array) {
    const l = this.at(name)
    if (l !== null) this.gl.uniform4fv(l, v)
    return this
  }
  int(name: string, v: number) {
    const l = this.at(name)
    if (l !== null) this.gl.uniform1i(l, v)
    return this
  }
  dispose() {
    this.gl.deleteProgram(this.p)
  }
}

interface Target {
  tex: WebGLTexture
  fbo: WebGLFramebuffer
  w: number
  h: number
}

export interface Post {
  exposure: number
  bloom: number
  threshold?: number
  vignette?: number
  tonemap?: boolean
  /**
   * Eye adaptation strength, 0 to 1. At 1 the exposure follows the frame's log-average
   * luminance toward `key`, so a dive into a blinding blueshifted sky stays readable.
   */
  adapt?: number
  /** Seconds since the last frame, for the adaptation's easing. */
  dt?: number
  key?: number
  /** Soft black point after exposure; light well under it fades to black. 0 leaves the shadows alone. */
  black?: number
  /** Film grade, 0 to 1: warm print colour, deeper blacks, grain and a little lateral colour. */
  grade?: number
}

/** Two camera frames, for reprojecting a history of a scene at infinity: right, up and forward of
 * each, and tan of the half angles across and up. */
export interface Reproj {
  cur: { r: V3; u: V3; f: V3; tx: number; ty: number }
  prev: { r: V3; u: V3; f: V3; tx: number; ty: number }
}

/**
 * Owns a canvas's WebGL2 context: a full-screen triangle, an HDR scene target and the post
 * chain. `frame` renders a scene program into the HDR target at a chosen resolution scale,
 * then blooms, tone-maps and presents it.
 */
export class Stage {
  readonly gl: WebGL2RenderingContext
  readonly float: boolean
  readonly vao: WebGLVertexArrayObject
  private down: Program
  private up: Program
  private comp: Program
  private adaptP: Program
  private blendP: Program
  private copyP: Program
  private hist: [Target | null, Target | null] = [null, null]
  private present: Target | null = null
  private eye: [Target | null, Target | null] = [null, null]
  private eyeFresh = true
  private scene: Target | null = null
  private chainDown: Target[] = []
  private chainUp: Target[] = []
  private progs: Program[] = []
  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true, alpha: false })
    if (!gl) throw new Error('WebGL2 is not available in this browser')
    this.gl = gl
    this.float = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float')
    this.vao = gl.createVertexArray()!
    gl.bindVertexArray(this.vao)
    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    this.down = new Program(gl, DOWN)
    this.up = new Program(gl, UP)
    this.comp = new Program(gl, COMPOSITE)
    this.adaptP = new Program(gl, ADAPT)
    this.blendP = new Program(gl, BLEND)
    this.copyP = new Program(gl, COPY)
  }
  program(frag: string) {
    const p = new Program(this.gl, frag)
    this.progs.push(p)
    return p
  }
  private target(w: number, h: number, old: Target | null): Target {
    if (old && old.w === w && old.h === h) return old
    const { gl } = this
    if (old) {
      gl.deleteTexture(old.tex)
      gl.deleteFramebuffer(old.fbo)
    }
    const tex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, tex)
    if (this.float) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null)
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    const fbo = gl.createFramebuffer()!
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
    return { tex, fbo, w, h }
  }
  private bind(t: Target | null, w: number, h: number) {
    const { gl } = this
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fbo : null)
    gl.viewport(0, 0, w, h)
  }
  /**
   * Renders one frame. The canvas is sized to (cw, ch) device pixels; the scene renders at
   * `scale` of that and is upsampled by the post chain. `after`, if given, draws more into the
   * HDR scene (still bound) before the post chain, for geometry such as point stars.
   *
   * With `accum` (the new frame's weight, 0 to 1], the scene is averaged into a history that
   * persists between frames, so a noisy, jittered scene converges while the view holds still;
   * the average is then upsampled to a full-resolution target and `after` draws there, sharp.
   */
  frame(
    cw: number,
    ch: number,
    scale: number,
    scene: Program,
    setup: (p: Program, w: number, h: number) => void,
    post: Post,
    time = 0,
    after?: (w: number, h: number) => void,
    accum?: number,
    reproj?: Reproj,
  ) {
    const { gl } = this
    if (this.canvas.width !== cw || this.canvas.height !== ch) {
      this.canvas.width = cw
      this.canvas.height = ch
    }
    const w = Math.max(16, Math.round(cw * scale))
    const h = Math.max(16, Math.round(ch * scale))
    gl.bindVertexArray(this.vao)
    // a converged history (weight 0) is held as it is, and the scene is not drawn at all
    const hold = accum !== undefined && accum <= 0 && !!this.hist[0]
    if (!hold) {
      this.scene = this.target(w, h, this.scene)
      this.bind(this.scene, w, h)
      scene.use()
      setup(scene, w, h)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    let src: Target = this.scene!
    if (accum !== undefined) {
      if (!hold) {
        // the previous average may be at another resolution; it is resampled, not thrown away
        const prev = this.hist[0]
        const next = this.target(w, h, this.hist[1])
        this.bind(next, w, h)
        const bp = this.blendP.use().set('w', prev ? Math.min(1, Math.max(accum, 1e-3)) : 1).int('cur', 0).int('prev', 1).int('rp', reproj ? 1 : 0)
        if (reproj) {
          const { cur: c, prev: q } = reproj
          bp.set('cR', [...c.r]).set('cU', [...c.u]).set('cF', [...c.f]).set('cT', [c.tx, c.ty])
          bp.set('pR', [...q.r]).set('pU', [...q.u]).set('pF', [...q.f]).set('pT', [q.tx, q.ty])
        }
        gl.activeTexture(gl.TEXTURE0)
        gl.bindTexture(gl.TEXTURE_2D, this.scene!.tex)
        gl.activeTexture(gl.TEXTURE1)
        gl.bindTexture(gl.TEXTURE_2D, (prev ?? this.scene!).tex)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
        this.hist = [next, prev]
      }
      this.present = this.target(cw, ch, this.present)
      this.bind(this.present, cw, ch)
      this.copyP.use().int('src', 0)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, this.hist[0]!.tex)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      src = this.present
    }
    if (after) {
      after(src.w, src.h)
      gl.disable(gl.BLEND)
      gl.bindVertexArray(this.vao)
    }
    const sceneT = src

    // Bloom: a chain of half-resolution downsamples, then upsamples that add each level back.
    const levels = 5
    const W = sceneT.w
    const H = sceneT.h
    for (let i = 0; i < levels; i++) {
      const lw = Math.max(2, W >> (i + 1))
      const lh = Math.max(2, H >> (i + 1))
      this.chainDown[i] = this.target(lw, lh, this.chainDown[i] ?? null)
      this.chainUp[i] = this.target(lw, lh, this.chainUp[i] ?? null)
      this.bind(this.chainDown[i]!, lw, lh)
      this.down.use().set('texel', [0.5 / src.w, 0.5 / src.h]).set('threshold', post.threshold ?? 1).set('first', i === 0 ? 1 : 0).int('src', 0)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, src.tex)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      src = this.chainDown[i]!
    }
    let low = this.chainDown[levels - 1]!
    for (let i = levels - 2; i >= 0; i--) {
      const t = this.chainUp[i]!
      this.bind(t, t.w, t.h)
      this.up.use().set('texel', [0.5 / low.w, 0.5 / low.h]).set('addw', 1).int('src', 0).int('add', 1)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, low.tex)
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, this.chainDown[i]!.tex)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      low = t
    }

    const adapt = post.adapt ?? 0
    if (adapt > 0) {
      this.eye[0] = this.target(1, 1, this.eye[0])
      this.eye[1] = this.target(1, 1, this.eye[1])
      const [prev, next] = this.eye as [Target, Target]
      this.bind(next, 1, 1)
      const rate = this.eyeFresh ? 1 : 1 - Math.exp(-(post.dt ?? 1 / 60) * 2.5)
      this.adaptP.use().set('rate', rate).int('src', 0).int('prev', 1)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, sceneT.tex)
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, prev.tex)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      this.eye = [next, prev]
      this.eyeFresh = false
    } else this.eyeFresh = true

    this.bind(null, cw, ch)
    this.comp
      .use()
      .set('exposure', post.exposure)
      .set('bloomk', post.bloom / levels)
      .set('vignette', post.vignette ?? 0.35)
      .set('tonemap', post.tonemap === false ? 0 : 1)
      .set('time', time)
      .set('res', [cw, ch])
      .set('adapt', adapt)
      .set('key', post.key ?? 0.06)
      .set('black', post.black ?? 0)
      .set('grade', post.grade ?? 0)
      .int('hdr', 0)
      .int('bloom', 1)
      .int('eye', 2)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, sceneT.tex)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, low.tex)
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, (this.eye[0] ?? sceneT).tex)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  /** Frees programs and targets; the context stays usable, since React may mount again on the same canvas. */
  dispose() {
    const { gl } = this
    for (const p of [...this.progs, this.down, this.up, this.comp, this.adaptP, this.blendP, this.copyP]) p.dispose()
    for (const t of [this.scene, this.present, ...this.hist, ...this.chainDown, ...this.chainUp, ...this.eye]) {
      if (!t) continue
      gl.deleteTexture(t.tex)
      gl.deleteFramebuffer(t.fbo)
    }
    this.progs = []
    this.scene = null
    this.present = null
    this.hist = [null, null]
    this.chainDown = []
    this.chainUp = []
    this.eye = [null, null]
    this.eyeFresh = true
  }
}

/** Keeps the frame time near a budget by scaling the render resolution. */
export class Governor {
  scale: number
  private avg = 16
  private since = 0
  /** A scale that proved too slow, and how long until it may be tried again, ms. */
  private ceil = Infinity
  private ceilFor = 0
  constructor(
    private max = 1,
    private min = 0.35,
    private budget = 30,
  ) {
    this.scale = max * 0.75
  }
  /** Adjusts the resolution in steps of a few per cent, at most about once a second, so the
   * picture never visibly breathes while the frame time wanders. */
  tick(dtMs: number) {
    if (!(dtMs > 0 && dtMs < 500)) return this.scale
    this.avg = this.avg * 0.95 + dtMs * 0.05
    this.since += dtMs
    // a badly slow frame rate may step down sooner; growing back waits longer
    const slow = this.avg > this.budget * 1.25
    const fast = this.avg < this.budget * 0.9
    this.ceilFor -= dtMs
    if (this.ceilFor <= 0) this.ceil = Infinity
    if ((slow && this.since > 600) || (fast && this.since > 1800)) {
      // a step up that turned out too slow is not tried again for a while, so it cannot hunt
      if (slow && this.since < 4000) {
        this.ceil = this.scale * 0.99
        this.ceilFor = 30000
      }
      const next = slow ? Math.max(this.min, this.scale * 0.86) : Math.min(this.max, this.ceil, this.scale * 1.1)
      if (next > this.scale * 1.001 || next < this.scale * 0.999) {
        this.scale = next
        this.since = 0
      }
    }
    return this.scale
  }
  setMax(max: number) {
    this.max = max
    this.scale = Math.min(this.scale, max)
  }
}

export type V3 = readonly [number, number, number]
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
/** Rotates v about unit axis k by angle t (Rodrigues). */
export const rotate = (v: V3, k: V3, t: number): V3 => {
  const c = Math.cos(t)
  const s = Math.sin(t)
  const kv = cross(k, v)
  const d = dot(k, v) * (1 - c)
  return [v[0] * c + kv[0] * s + k[0] * d, v[1] * c + kv[1] * s + k[1] * d, v[2] * c + kv[2] * s + k[2] * d]
}

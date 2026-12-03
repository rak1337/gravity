// The photographed sky, at any depth.
//
// What fills the window is either the sky or one picture, never a patchwork. The sky is Gaia's map of
// every star, as HiPS (the sphere cut into HEALPix tiles, each order twice as sharp). The pictures are
// Hubble's, Webb's and ESO's originals, as Zoomify pyramids. Sharper pieces come in over coarser ones
// through one smooth field shared by neighbours, so no piece ever shows its outline.
//
// All directions are ICRS unit vectors. The projection is stereographic about the view's centre.

export type V3 = [number, number, number]
export interface View {
  c: V3
  right: V3
  up: V3
  /** Angular width of the frame, rad. */
  fov: number
}
/** An original picture and its place on the sky. `up` and `right` are the picture's own. */
export interface Pic {
  id: string
  by: 'hubble' | 'webb' | 'eso'
  c: V3
  right: V3
  up: V3
  /** rad per pixel of the original */
  px: number
  w: number
  h: number
}

const HOSTS = ['https://alasky.cds.unistra.fr', 'https://alaskybis.cds.unistra.fr']
const GAIA = 'ancillary/GaiaDR3/color-Rp-G-Bp-flux-map'
/** The order kept for the whole sky, and the sharpest one used. */
const BASE = 1
const SHARPEST = 6
/** The closest look at the sky itself, rad. Nearer than that, one opens a picture. */
export const SKY_MIN = (24 * Math.PI) / 180
// ESA's tiles have lost the colour profile of the original. Comparing them with the (managed)
// thumbnails shows which originals were not in sRGB.
const ADOBE = new Set(['potw1849a', 'carinanebula3', 'weic2426a', 'heic0506b', 'heic1907a', 'heic0910h', 'heic2018b'])
const PROPHOTO = new Set(['opo1438b', 'heic1509a', 'weic2415a', 'heic1608a', 'weic2417a', 'weic2216b'])

/** Where each picture's archive keeps its thumbnails and pyramids. */
export const ARCHIVE = {
  hubble: 'https://cdn.esahubble.org/archives/images',
  webb: 'https://cdn.esawebb.org/archives/images',
  eso: 'https://cdn.eso.org/images',
}

/** Width of an order-0 tile, rad, and the tile images' size. */
const TILE0 = 1.0227
const TILE_PX = 512
/** Bytes of pictures to keep on the graphics card. */
const MAX_HELD = 6e8
const MAX_LOADS = 16
const CELL = 256
const FADE_S = 0.6
const ARCSEC = Math.PI / 648000

// ------------------------------------------------------------------ vectors
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}
export const angle = (a: V3, b: V3) => Math.atan2(Math.hypot(...cross(a, b)), dot(a, b))
/** Turn `v` about the unit axis `k` by `t`. */
export const turn = (v: V3, k: V3, t: number): V3 => {
  const c = Math.cos(t),
    s = Math.sin(t),
    d = dot(k, v) * (1 - c),
    x = cross(k, v)
  return [v[0] * c + x[0] * s + k[0] * d, v[1] * c + x[1] * s + k[1] * d, v[2] * c + x[2] * s + k[2] * d]
}
export const radec = (ra: number, dec: number): V3 => {
  const a = (ra * Math.PI) / 180,
    d = (dec * Math.PI) / 180
  return [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)]
}
/** A view towards `c` with `up` as near the top of the screen as it can be. East is to the left. */
export const lookAt = (c: V3, up: V3, fov: number): View => {
  const right = norm(cross(c, up))
  return { c, right, up: cross(right, c), fov }
}

// ------------------------------------------------------------------ the projection
/** Plane units per pixel for a frame `w` pixels wide; near the centre, radians per pixel. */
export const kOf = (fov: number, w: number) => (4 * Math.tan(fov / 4)) / w
/** Pixels from the frame's centre, y up, or null behind the viewer. */
export function project(v: View, k: number, d: V3): [number, number] | null {
  const cz = dot(d, v.c)
  if (cz < -0.85) return null
  const s = 2 / (1 + cz) / k
  return [dot(d, v.right) * s, dot(d, v.up) * s]
}
export function unproject(v: View, k: number, x: number, y: number): V3 {
  const a = x * k,
    b = y * k,
    r = a * a + b * b,
    p = (4 - r) / (4 + r),
    q = 4 / (4 + r)
  return norm([0, 1, 2].map((i) => v.c[i]! * p + q * (a * v.right[i]! + b * v.up[i]!)) as V3)
}

// ------------------------------------------------------------------ HEALPix, nested
const JR = [2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4]
const JP = [1, 3, 5, 7, 0, 2, 4, 6, 1, 3, 5, 7]
/** The direction at (x, y) in [0, 1]² of a base face. */
function onFace(f: number, x: number, y: number): V3 {
  const jr = JR[f]! - x - y
  let nr: number, z: number, st: number
  if (jr < 1) {
    nr = jr
    const t = (nr * nr) / 3
    z = 1 - t
    st = Math.sqrt(t * (2 - t))
  } else if (jr > 3) {
    nr = 4 - jr
    const t = (nr * nr) / 3
    z = t - 1
    st = Math.sqrt(t * (2 - t))
  } else {
    nr = 1
    z = ((2 - jr) * 2) / 3
    st = Math.sqrt(1 - z * z)
  }
  const phi = nr < 1e-15 ? 0 : ((Math.PI / 4) * (JP[f]! * nr + x - y)) / nr
  return [st * Math.cos(phi), st * Math.sin(phi), z]
}
/** Bits of x and y woven together. Arithmetic, not shifts: deep tile numbers pass 2³¹. */
function weave(k: number, x: number, y: number) {
  let r = 0,
    p = 1
  for (let i = 0; i < k; i++) {
    r += (((x >> i) & 1) + 2 * ((y >> i) & 1)) * p
    p *= 4
  }
  return r
}
// ------------------------------------------------------------------ drawing
const VS = `#version 300 es
layout(location = 0) in vec2 p;
layout(location = 1) in vec2 t;
layout(location = 2) in float f;
out vec2 uv;
out float fine;
void main(){ uv = t; fine = f; gl_Position = vec4(p, 0.0, 1.0); }`
const FS = `#version 300 es
precision highp float;
in vec2 uv;
in float fine;
uniform sampler2D img;
uniform float gain, near, night;
uniform int layer;
out vec4 o;
vec3 srgb(vec3 v){
  v = clamp(v, 0.0, 1.0);
  return mix(12.92 * v, 1.055 * pow(v, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, v));
}
void main(){
  vec3 c = texture(img, uv).rgb;
  float k = smoothstep(0.0, 1.0, fine);
  if (layer == 0) {
    // the map is stretched to show the faintest stars; bring back the dark between them
    float l = max(dot(c, vec3(0.3, 0.55, 0.15)), 1e-3);
    float t = max(l - night, 0.0) / (1.0 - night);
    c = mix(vec3(l), c, 0.8) * (gain * mix(1.55, 2.6, near) * pow(t, mix(2.2, 2.6, near)) / l);
    c *= mix(vec3(0.72, 0.86, 1.2), vec3(1.0, 0.97, 0.94), smoothstep(0.02, mix(0.4, 0.75, near), t));
  } else {
    // the blank corners of a mosaic are left out
    k *= smoothstep(0.002, 0.016, max(c.r, max(c.g, c.b)));
    // back to sRGB, for originals made in a wider space
    if (layer == 3) c = srgb(mat3(1.3984, 0.0, 0.0, -0.3984, 1.0, -0.0429, 0.0, 0.0, 1.0429) * pow(c, vec3(2.2)));
    if (layer == 4) c = srgb(mat3(2.0344, -0.2288, -0.0086, -0.7276, 1.2318, -0.1533, -0.3067, -0.0029, 1.1618) * pow(c, vec3(1.8)));
  }
  if (layer > 1) c = pow(max(c, 0.0), vec3(gain));
  o = vec4(c * k, k);
}`

// One view melting into another: the stars and bright gas of the new one come first, the dark last.
const MELT_VS = `#version 300 es
out vec2 uv;
void main(){ uv = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0; gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0); }`
const MELT_FS = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D img;
uniform float k;
out vec4 o;
void main(){
  vec3 c = texture(img, uv).rgb;
  float l = sqrt(dot(c, vec3(0.3, 0.55, 0.15)));
  float a = smoothstep(0.0, 1.0, clamp(k * 1.45 - 0.45 * (1.0 - l), 0.0, 1.0));
  o = vec4(c * a, a);
}`
function link(gl: WebGL2RenderingContext, vs: string, fs: string) {
  const p = gl.createProgram()!
  for (const [t, src] of [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ] as const) {
    const s = gl.createShader(t)!
    gl.shaderSource(s, src)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader')
    gl.attachShader(p, s)
  }
  gl.linkProgram(p)
  return p
}

interface Tile {
  key: string
  urls: string[]
  state: 'wait' | 'load' | 'ready' | 'none'
  tex: WebGLTexture | null
  bmp: ImageBitmap | null
  a: number
  /** How bright it is on the whole, 0 to 1. */
  light: number
  bytes: number
  /** Frame it was last wanted in, and how soon it should load (lower first). */
  used: number
  rank: number
  tries: number
  retry: number
  stop: AbortController | null
}

const sstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

const tiny = new OffscreenCanvas(4, 4).getContext('2d', { willReadFrequently: true })!
tiny.imageSmoothingQuality = 'medium'
function brightness(b: ImageBitmap) {
  tiny.drawImage(b, 0, 0, 4, 4)
  const d = tiny.getImageData(0, 0, 4, 4).data
  let l = 0
  for (let i = 0; i < 64; i += 4) l += 0.3 * d[i]! + 0.55 * d[i + 1]! + 0.15 * d[i + 2]!
  return l / 16 / 255
}

/** A picture never shows its edges: the frame reaches at most this far across it. */
const INSIDE = 0.97

const NIGHT = 0.41

/** One piece of a layer: its texture and the grid of points it is drawn through. */
interface Cell {
  t: Tile
  g: number
  /** Names of its corners, shared with its neighbours: (0,0), (1,0), (0,1), (1,1). */
  ends: [string, string, string, string]
  at: (i: number, j: number) => [number, number] | null
  uv: (i: number, j: number) => [number, number]
}

export class PhotoSky {
  private gl: WebGL2RenderingContext
  private prog: WebGLProgram
  private uLayer: WebGLUniformLocation | null
  private uGain: WebGLUniformLocation | null
  private uNear: WebGLUniformLocation | null
  private uNight: WebGLUniformLocation | null
  private uMelt: WebGLUniformLocation | null
  private melter: WebGLProgram
  private vao: WebGLVertexArrayObject
  private buf: WebGLBuffer
  private aniso: EXT_texture_filter_anisotropic | null
  private tiles = new Map<string, Tile>()
  private frameN = 0
  private loads = 0
  private dirty = true
  private last = ''
  pics = new Map<string, Pic>()
  /** The picture filling the window, or null for the sky. */
  show: string | null = null
  /** What filled it in the view being left, while the next one melts in. */
  private held: { show: string | null } | null = null
  /** A pale stretch of a picture is deepened, like an eye getting used to the light: the exponent to use. */
  private glare = new Map<string, number>()
  private eye = new Map<string, number>()
  /** The level of the star map taken as black. Where stars are few it sinks, so they can still be seen. */
  private night = NIGHT
  private dusk = NIGHT
  private sheet: { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number } | null = null
  /** How many pieces the view being prepared still lacks. */
  ahead = 1
  /** The network could not be reached. */
  offline = false

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' })
    if (!gl) throw new Error('This browser has no WebGL2.')
    this.gl = gl
    this.aniso = gl.getExtension('EXT_texture_filter_anisotropic')
    const p = link(gl, VS, FS)
    this.melter = link(gl, MELT_VS, MELT_FS)
    this.prog = p
    this.uLayer = gl.getUniformLocation(p, 'layer')
    this.uGain = gl.getUniformLocation(p, 'gain')
    this.uNear = gl.getUniformLocation(p, 'near')
    this.uNight = gl.getUniformLocation(p, 'night')
    this.uMelt = gl.getUniformLocation(this.melter, 'k')
    this.vao = gl.createVertexArray()!
    this.buf = gl.createBuffer()!
    gl.bindVertexArray(this.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf)
    for (const [i, n] of [2, 2, 1].entries()) {
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i, n, gl.FLOAT, false, 20, i * 8)
    }
  }

  /** The narrowest and widest the view may be, rad. */
  range(v: View, w: number, h: number): [number, number] {
    const p = this.show && this.pics.get(this.show)
    if (!p) return [SKY_MIN, Infinity]
    const b = this.span(p, v, w, h)
    const most = b ? v.fov * Math.min((p.w * p.px * INSIDE) / (b[1] - b[0]), (p.h * p.px * INSIDE) / (b[3] - b[2])) : p.w * p.px * 0.5
    return [Math.min(most, p.px * 0.7 * w), most]
  }
  /** What the frame covers of a picture's plane: x from and to, y from and to. */
  private span(p: Pic, v: View, w: number, h: number): [number, number, number, number] | null {
    const K = kOf(v.fov, w)
    const b: [number, number, number, number] = [Infinity, -Infinity, Infinity, -Infinity]
    for (const x of [-0.5, 0, 0.5])
      for (const y of [-0.5, 0, 0.5]) {
        const d = unproject(v, K, x * w, y * h)
        const z = dot(d, p.c)
        if (z < 0.3) return null
        const a = dot(d, p.right) / z,
          c = dot(d, p.up) / z
        b[0] = Math.min(b[0], a)
        b[1] = Math.max(b[1], a)
        b[2] = Math.min(b[2], c)
        b[3] = Math.max(b[3], c)
      }
    return b
  }
  /** The view moved, if need be, so that the picture goes on filling the window. */
  within(v: View, w: number, h: number): View {
    const p = this.show && this.pics.get(this.show)
    if (!p) return v
    const most = this.range(v, w, h)[1]
    if (v.fov > most) v = { ...v, fov: most }
    const b = this.span(p, v, w, h)
    if (!b) return v
    const X = p.w * p.px * 0.5 * (INSIDE + 0.004),
      Y = p.h * p.px * 0.5 * (INSIDE + 0.004)
    const dx = Math.max(0, -X - b[0]) - Math.max(0, b[1] - X),
      dy = Math.max(0, -Y - b[2]) - Math.max(0, b[3] - Y)
    if (!dx && !dy) return v
    return lookAt(norm([0, 1, 2].map((i) => v.c[i]! + p.right[i]! * dx + p.up[i]! * dy) as V3), v.up, v.fov)
  }

  // ---------------------------------------------------------------- tiles
  private tile(key: string, urls: () => string[], rank: number): Tile {
    let t = this.tiles.get(key)
    if (!t) {
      t = { key, urls: urls(), state: 'wait', tex: null, bmp: null, a: 0, light: 0, bytes: 0, used: 0, rank, tries: 0, retry: 0, stop: null }
      this.tiles.set(key, t)
    }
    if (t.used !== this.frameN || rank < t.rank) t.rank = rank
    t.used = this.frameN
    return t
  }
  private load(t: Tile) {
    t.state = 'load'
    t.stop = new AbortController()
    this.loads++
    // a connection that hangs would hold up everything behind it
    let slow = false
    const late = setTimeout(() => {
      slow = true
      t.stop?.abort()
    }, 9000)
    fetch(t.urls[t.tries % t.urls.length]!, { signal: t.stop.signal, referrerPolicy: 'no-referrer' })
      .then(async (r) => {
        if (r.status === 404 || r.status === 403) {
          t.state = 'none'
          return
        }
        if (!r.ok) throw new Error(String(r.status))
        t.bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none' })
        t.light = brightness(t.bmp)
        this.offline = false
        this.dirty = true
      })
      .catch((e: Error) => {
        t.state = 'wait'
        if (e.name === 'AbortError' && !slow) return
        t.tries++
        t.retry = performance.now() + Math.min(30000, 1000 * 2 ** t.tries)
        if (t.tries > 2) this.offline = true
      })
      .finally(() => {
        clearTimeout(late)
        this.loads--
        t.stop = null
      })
  }
  private upload(t: Tile) {
    const gl = this.gl
    t.tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, t.tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, t.bmp!)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    if (this.aniso) gl.texParameterf(gl.TEXTURE_2D, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4)
    t.bytes = t.bmp!.width * t.bmp!.height * 5.4
    t.bmp!.close()
    t.bmp = null
    t.state = 'ready'
  }

  /** The star map's tiles of one order that meet the frame. */
  private leaves(k: number, v: View, K: number, w: number, h: number): { k: number; f: number; x: number; y: number }[] {
    const reach = 2 * Math.atan((Math.hypot(w, h) * K) / 4)
    const out: { k: number; f: number; x: number; y: number }[] = []
    const visit = (o: number, f: number, x: number, y: number) => {
      const n = 2 ** o
      const mid = onFace(f, (x + 0.5) / n, (y + 0.5) / n)
      if (angle(mid, v.c) > reach + 1.05 / n) return
      if (o >= 3) {
        // a tighter test: the tile's own corners against the frame
        let x0 = Infinity,
          x1 = -Infinity,
          y0 = Infinity,
          y1 = -Infinity,
          ok = true
        for (let i = 0; i < 4; i++) {
          const p = project(v, K, onFace(f, (x + (i & 1)) / n, (y + (i >> 1)) / n))
          if (!p) {
            ok = false
            break
          }
          x0 = Math.min(x0, p[0])
          x1 = Math.max(x1, p[0])
          y0 = Math.min(y0, p[1])
          y1 = Math.max(y1, p[1])
        }
        const m = ok ? 0.1 * Math.max(x1 - x0, y1 - y0) : 0
        if (ok && (x1 + m < -w / 2 || x0 - m > w / 2 || y1 + m < -h / 2 || y0 - m > h / 2)) return
      }
      if (o === k) {
        out.push({ k, f, x, y })
        return
      }
      for (let i = 0; i < 4; i++) visit(o + 1, f, 2 * x + (i & 1), 2 * y + (i >> 1))
    }
    for (let f = 0; f < 12; f++) visit(0, f, 0, 0)
    return out
  }

  /**
   * Draw one layer. How far each piece has come in is settled at its corners, where it can be no
   * further along than any piece that shares them, so the layer fades as one smooth sheet.
   */
  private layer(cells: Cell[], w: number, h: number, dt: number) {
    const gl = this.gl
    const ends = new Map<string, number>()
    for (const c of cells) {
      const t = c.t
      if (t.state === 'none') continue
      if (t.state === 'ready' && t.a < 1) {
        t.a = Math.min(1, t.a + dt / FADE_S)
        this.dirty = true
      }
      const a = t.state === 'ready' ? t.a : 0
      for (const e of c.ends) ends.set(e, Math.min(ends.get(e) ?? 1, a))
    }
    for (const { t, g, ends: e, at, uv } of cells) {
      if (t.state !== 'ready') continue
      const [a, b, c, f] = e.map((x) => ends.get(x)!) as [number, number, number, number]
      if (a + b + c + f === 0) continue
      const pts: ([number, number] | null)[] = []
      for (let j = 0; j <= g; j++) for (let i = 0; i <= g; i++) pts.push(at(i / g, j / g))
      const d: number[] = []
      const put = (i: number, j: number) => {
        const p = pts[j * (g + 1) + i]!
        const x = i / g,
          y = j / g
        d.push((p[0] * 2) / w, (p[1] * 2) / h, ...uv(x, y), (a * (1 - x) + b * x) * (1 - y) + (c * (1 - x) + f * x) * y)
      }
      for (let j = 0; j < g; j++)
        for (let i = 0; i < g; i++) {
          const n = j * (g + 1) + i
          if (!pts[n] || !pts[n + 1] || !pts[n + g + 1] || !pts[n + g + 2]) continue
          put(i, j)
          put(i + 1, j)
          put(i, j + 1)
          put(i + 1, j)
          put(i + 1, j + 1)
          put(i, j + 1)
        }
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STREAM_DRAW)
      gl.bindTexture(gl.TEXTURE_2D, t.tex)
      gl.drawArrays(gl.TRIANGLES, 0, d.length / 5)
    }
  }

  private star(o: number, id: number, rank: number) {
    return this.tile(`gaia/${o}/${id}`, () => HOSTS.map((x) => `${x}/${GAIA}/Norder${o}/Dir${Math.floor(id / 10000) * 10000}/Npix${id}.jpg`), rank)
  }

  /** The stars. Returns how many pieces of the coarse map the frame lacks: the rest may come in later. */
  private stars(v: View, K: number, w: number, h: number, dt: number, draw: boolean, rank: number) {
    let missing = 0,
      light = 0,
      lit = 0
    const k = Math.max(BASE, Math.min(SHARPEST, Math.ceil(Math.log2(TILE0 / (TILE_PX * K)) - 0.3)))
    for (const o of new Set([BASE, Math.max(BASE, k - 2), k])) {
      const n = 2 ** o
      const name = (f: number, x: number, y: number) =>
        onFace(f, x / n, y / n)
          .map((q) => Math.round(q * 1e5))
          .join()
      // a margin around the frame, so that what is about to be seen is already here
      const cells = this.leaves(o, v, K, w * 1.3, h * 1.3).map(({ f, x, y }): Cell => {
        const far = angle(onFace(f, (x + 0.5) / n, (y + 0.5) / n), v.c) / v.fov
        const t = this.star(o, f * 4 ** o + weave(o, x, y), rank + (o === BASE ? 0 : o === k ? 20 : 10) + far)
        if (o === k && t.state === 'ready') {
          light += t.light
          lit++
        }
        if (o === BASE && (t.state === 'wait' || t.state === 'load')) missing++
        return {
          t,
          g: o >= 5 ? 2 : o >= 3 ? 4 : 10,
          ends: [name(f, x, y), name(f, x + 1, y), name(f, x, y + 1), name(f, x + 1, y + 1)],
          at: (i, j) => project(v, K, onFace(f, (x + i) / n, (y + j) / n)),
          uv: (i, j) => [j, i], // in the tile's image, x runs down and y runs right
        }
      })
      if (draw) this.layer(cells, w, h, dt)
    }
    if (draw && lit) {
      const wide = sstep(0.6, 1.3, v.fov)
      this.dusk = NIGHT * wide + (1 - wide) * Math.max(0.1, Math.min(NIGHT, (light / lit) * 1.05 - 0.1))
    }
    return missing
  }

  private original(p: Pic, v: View, K: number, w: number, h: number, dt: number, draw: boolean, rank: number) {
    // the pyramid: halved until it fits one cell; its cells are numbered from the smallest tier up
    const tiers: [number, number][] = [[p.w, p.h]]
    while (tiers[0]![0] > CELL || tiers[0]![1] > CELL) tiers.unshift([tiers[0]![0] >> 1, tiers[0]![1] >> 1])
    const top = tiers.length - 1
    const z = Math.max(0, Math.min(top, top - Math.round(Math.log2(K / p.px) - 0.2)))
    const b = this.span(p, v, w, h)
    if (!b) return 0
    const W = p.w * p.px,
      H = p.h * p.px
    const x0 = 0.5 + b[0] / W,
      x1 = 0.5 + b[1] / W,
      y0 = 0.5 - b[3] / H,
      y1 = 0.5 - b[2] / H
    let missing = 0,
      light = 0,
      lit = 0
    for (const t of new Set([0, Math.max(0, z - 2), z])) {
      const [tw, th] = tiers[t]!
      const cols = Math.ceil(tw / CELL),
        rows = Math.ceil(th / CELL)
      let first = 0
      for (let i = 0; i < t; i++) first += Math.ceil(tiers[i]![0] / CELL) * Math.ceil(tiers[i]![1] / CELL)
      const c0 = Math.floor((x0 * tw) / CELL),
        c1 = Math.floor((x1 * tw) / CELL),
        r0 = Math.floor((y0 * th) / CELL),
        r1 = Math.floor((y1 * th) / CELL)
      const cells: Cell[] = []
      for (let r = Math.max(0, r0 - 1); r <= Math.min(rows - 1, r1 + 1); r++)
        for (let c = Math.max(0, c0 - 1); c <= Math.min(cols - 1, c1 + 1); c++) {
          const n = first + r * cols + c
          const seen = r >= r0 && r <= r1 && c >= c0 && c <= c1
          const q = this.tile(
            `${p.id}/${t}/${c}/${r}`,
            () => [`${ARCHIVE[p.by]}/zoomable/${p.id}/TileGroup${Math.floor(n / 256)}/${t}-${c}-${r}.jpg`],
            rank + (t === z ? 8 : t === 0 ? 0 : 4) + (seen ? 0 : 6) + Math.hypot(c - (c0 + c1) / 2, r - (r0 + r1) / 2) * 0.1,
          )
          if (seen && (q.state === 'wait' || q.state === 'load')) missing++
          if (seen && t === z && q.state === 'ready') {
            light += q.light
            lit++
          }
          const u0 = (c * CELL) / tw,
            v0 = (r * CELL) / th,
            u1 = Math.min(1, ((c + 1) * CELL) / tw),
            v1 = Math.min(1, ((r + 1) * CELL) / th)
          cells.push({
            t: q,
            g: t === z ? 2 : 8,
            ends: [`${c},${r}`, `${c + 1},${r}`, `${c},${r + 1}`, `${c + 1},${r + 1}`],
            at: (i, j) => {
              const dx = (u0 + (u1 - u0) * i - 0.5) * W,
                dy = (0.5 - v0 - (v1 - v0) * j) * H
              return project(v, K, norm([0, 1, 2].map((m) => p.c[m]! + p.right[m]! * dx + p.up[m]! * dy) as V3))
            },
            uv: (i, j) => [i, j],
          })
        }
      if (draw) this.layer(cells, w, h, dt)
    }
    if (lit) this.glare.set(p.id, Math.max(1, Math.min(3, Math.log(0.36) / Math.log(Math.min(0.95, Math.max(0.05, light / lit))))))
    return missing
  }

  /** Draw a view, or with `draw` false only ask for its pieces. Returns how many it cannot do without. */
  private paint(v: View, show: string | null, w: number, h: number, dt: number, draw: boolean, rank = 0): number {
    const gl = this.gl
    const K = kOf(v.fov, w)
    const deg = (v.fov * 180) / Math.PI
    const p = show && this.pics.get(show)
    if (draw) {
      gl.viewport(0, 0, w, h)
      gl.clearColor(0, 0, 0, 1)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.useProgram(this.prog)
      gl.bindVertexArray(this.vao)
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buf)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      gl.uniform1i(this.uLayer, !p ? 0 : PROPHOTO.has(p.id) ? 4 : ADOBE.has(p.id) ? 3 : 2)
      gl.uniform1f(this.uNight, this.night)
      gl.uniform1f(this.uNear, 1 - sstep(18, 80, deg))
      gl.uniform1f(this.uGain, p ? (this.eye.get(p.id) ?? this.glare.get(p.id) ?? 1) : 0.5 + 0.5 * sstep(16, 85, deg))
    }
    return p ? this.original(p, v, K, w, h, dt, draw, rank) : this.stars(v, K, w, h, dt, draw, rank)
  }

  private pump() {
    const now = performance.now()
    let up = 0
    const wait: Tile[] = []
    for (const t of this.tiles.values()) {
      if (t.bmp && up < 8) {
        this.upload(t)
        up++
        this.dirty = true
      } else if (t.state === 'wait' && t.used >= this.frameN - 1 && now > t.retry) wait.push(t)
      else if (t.state === 'load' && !t.bmp && t.stop && t.used < this.frameN - 40) t.stop.abort()
    }
    wait.sort((a, b) => a.rank - b.rank)
    // the star map's server is the slow one: it may not take every place in the queue
    const stars = (t: Tile) => t.key.startsWith('gaia/')
    let slow = 0
    for (const t of this.tiles.values()) if (t.stop && stars(t)) slow++
    for (const t of wait) {
      if (this.loads >= MAX_LOADS) break
      if (stars(t)) {
        if (slow >= 10) continue
        slow++
      }
      this.load(t)
    }
    let held = 0
    for (const t of this.tiles.values()) held += t.tex ? t.bytes : 0
    if (held > MAX_HELD)
      for (const t of [...this.tiles.values()].filter((x) => x.tex).sort((x, y) => x.used - y.used)) {
        if (held < MAX_HELD * 0.8 || t.used >= this.frameN - 2) break
        held -= t.bytes
        this.gl.deleteTexture(t.tex)
        this.tiles.delete(t.key)
      }
  }

  /** Show a picture, or the sky, melting in over what is on screen. */
  turn(show: string | null) {
    this.held = { show: this.show }
    this.show = show
    if (show) this.eye.delete(show)
  }

  /**
   * One frame. `next` is a view about to be shown, whose pieces should be on their way; `under` is the
   * one being left, with how far (0 to 1) `v` has melted in over it.
   */
  frame(v: View, dt: number, next?: { v: View; id: string | null; soon?: boolean } | null, under?: { v: View; k: number } | null): number {
    const gl = this.gl
    const { width: w, height: h } = this.canvas
    this.frameN++
    if (!under) this.held = null
    // the whole sky, coarsely, is always at hand
    for (let i = 0; i < 12 * 4 ** BASE; i++) this.star(BASE, i, 40)
    if (this.show) {
      const e = this.eye.get(this.show),
        g = this.glare.get(this.show)
      if (g !== undefined && e === undefined) this.eye.set(this.show, g)
      else if (g !== undefined && Math.abs(e! - g) > 0.003) {
        this.eye.set(this.show, e! + (g - e!) * (1 - Math.exp(-dt * 2)))
        this.dirty = true
      }
    }
    if (!this.show && Math.abs(this.night - this.dusk) > 0.001) {
      this.night += (this.dusk - this.night) * (1 - Math.exp(-dt * 1.5))
      this.dirty = true
    }
    const key = `${this.show},${v.c},${v.up},${v.fov},${w},${h}`
    const draw = this.dirty || key !== this.last || !!under
    this.last = key
    this.dirty = false
    let missing: number
    if (under && this.held) {
      this.paint(under.v, this.held.show, w, h, dt, true, 2)
      if (!this.sheet || this.sheet.w !== w || this.sheet.h !== h) {
        this.drop()
        const tex = gl.createTexture()!,
          fbo = gl.createFramebuffer()!
        gl.bindTexture(gl.TEXTURE_2D, tex)
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
        this.sheet = { tex, fbo, w, h }
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.sheet.fbo)
      // what is here already is shown whole: it is the melting that brings it in
      missing = this.paint(v, this.show, w, h, under.k < 0.15 ? 10 : dt, true)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.useProgram(this.melter)
      gl.bindTexture(gl.TEXTURE_2D, this.sheet.tex)
      gl.uniform1f(this.uMelt, under.k)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      this.dirty = true
    } else {
      this.drop()
      missing = this.paint(v, this.show, w, h, dt, draw)
    }
    if (next) this.ahead = this.paint(next.v, next.id, w, h, 0, false, next.soon ? -99 : 50)
    this.pump()
    return missing
  }
  private drop() {
    if (!this.sheet) return
    this.gl.deleteTexture(this.sheet.tex)
    this.gl.deleteFramebuffer(this.sheet.fbo)
    this.sheet = null
  }

  /** The view as a PNG of any size, once its own pieces have come in. */
  async picture(v: View, w: number, h: number, onProgress: (p: number) => void): Promise<Blob> {
    const gl = this.gl
    const began = performance.now()
    v = this.within(v, w, h) // a frame of another shape may reach past the picture's edge
    let first = 0
    for (;;) {
      this.frameN++
      this.paint(v, this.show, w, h, 0, false)
      // everything asked for, down to the sharpest
      const m = [...this.tiles.values()].filter((t) => t.used === this.frameN && (t.state === 'wait' || t.state === 'load')).length
      this.pump()
      first = Math.max(first, m)
      onProgress(first ? 1 - m / first : 1)
      const pending = [...this.tiles.values()].some((t) => t.bmp)
      if ((!m && !pending) || performance.now() - began > 40000) break
      await new Promise((ok) => setTimeout(ok, 40))
    }
    const tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h)
    const fbo = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
    this.paint(v, this.show, w, h, 10, true)
    const px = new Uint8ClampedArray(w * h * 4)
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.deleteFramebuffer(fbo)
    gl.deleteTexture(tex)
    this.dirty = true
    const out = new Uint8ClampedArray(px.length)
    for (let y = 0; y < h; y++) out.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4)
    for (let i = 3; i < out.length; i += 4) out[i] = 255
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    c.getContext('2d')!.putImageData(new ImageData(out, w, h), 0, 0)
    return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('The picture could not be made.'))), 'image/png'))
  }

  dispose() {
    for (const t of this.tiles.values()) {
      t.stop?.abort()
      t.bmp?.close()
      if (t.tex) this.gl.deleteTexture(t.tex)
    }
    this.tiles.clear()
    this.drop()
    this.gl.deleteProgram(this.prog)
    this.gl.deleteProgram(this.melter)
    this.gl.deleteBuffer(this.buf)
    this.gl.deleteVertexArray(this.vao)
  }
}

// A GPU ray tracer for a Schwarzschild black hole with a thin accretion disk.
// Each pixel's photon is traced backwards in the hole's field, in units G = c = M = 1.
// In these units a null geodesic obeys x'' = -(3/2) h² x / r⁵ (h = |x × x'|) when written
// in flat-looking Cartesian coordinates, which reproduces the exact Binet equation
// u'' + u = 3u² for the orbit's shape. Light that reaches the disk is coloured by the
// disk's temperature and shifted by g = ν_obs/ν_emit, which includes the orbiting gas's
// time dilation and its Doppler shift.

const VERT = `#version 300 es
in vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }`

const FRAG = `#version 300 es
precision highp float;
uniform vec2 res;
uniform float time;
uniform vec3 cam;
uniform mat3 rot;
uniform float tanHalf;
uniform float rIn;
uniform float rOut;
uniform float tMax;
uniform float disk;
uniform float doppler;
uniform float mode;      // 0 = light, 1 = g map
uniform float exposure;
out vec4 o;

float hash(vec3 p){ p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float hash2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash2(i), hash2(i+vec2(1,0)), f.x), mix(hash2(i+vec2(0,1)), hash2(i+vec2(1,1)), f.x), f.y); }

vec3 bb(float T){
  float t = clamp(T, 1000.0, 40000.0) / 100.0;
  float r = t <= 66.0 ? 1.0 : clamp(1.2929362 * pow(t - 60.0, -0.1332048), 0.0, 1.0);
  float g = t <= 66.0 ? clamp(0.3900816 * log(t) - 0.6318414, 0.0, 1.0) : clamp(1.1298909 * pow(t - 60.0, -0.0755148), 0.0, 1.0);
  float b = t >= 66.0 ? 1.0 : (t <= 19.0 ? 0.0 : clamp(0.5432068 * log(t - 10.0) - 1.1962541, 0.0, 1.0));
  return vec3(r, g, b);
}

vec3 sky(vec3 d){
  vec3 c = vec3(0.0);
  for (int k = 0; k < 2; k++){
    float sc = k == 0 ? 90.0 : 220.0;
    vec3 q = d * sc;
    vec3 cell = floor(q);
    float h = hash(cell + float(k) * 7.0);
    if (h > 0.9){
      vec3 ctr = cell + 0.5 + 0.35 * (vec3(hash(cell + 1.3), hash(cell + 2.7), hash(cell + 4.1)) - 0.5);
      float dist = length(q - ctr);
      float br = pow(hash(cell + 9.1), 6.0) * (k == 0 ? 2.2 : 0.9);
      float T = 3000.0 + 9000.0 * hash(cell + 5.5);
      c += bb(T) * br * exp(-dist * dist * (k == 0 ? 22.0 : 14.0));
    }
  }
  vec3 n = normalize(vec3(0.3, 0.9, 0.25));
  float band = exp(-pow(dot(d, n) * 5.0, 2.0));
  float cloud = noise(vec2(atan(d.z, d.x) * 6.0, d.y * 9.0)) * noise(vec2(atan(d.z, d.x) * 17.0, d.y * 23.0));
  c += vec3(0.32, 0.26, 0.40) * band * (0.08 + 0.22 * cloud);
  return c;
}

void main(){
  vec2 uv = (2.0 * gl_FragCoord.xy - res) / res.y;
  vec3 dir = normalize(rot * vec3(uv * tanHalf, 1.0));
  vec3 x = cam;
  vec3 v = dir;
  vec3 L = cross(x, v);
  float h2 = dot(L, L);
  float D = length(cam);
  // photon's conserved L_y / E, for the real (forward-going) photon
  float lam = -L.y / sqrt(1.0 - 2.0 / D);
  vec3 col = vec3(0.0);
  float trans = 1.0;
  bool done = false;
  for (int i = 0; i < 520; i++){
    float r = length(x);
    if (r < 2.0) { done = true; break; }
    if (r > D * 1.25 && dot(x, v) > 0.0) break;
    float dt = clamp(0.035 + 0.075 * (r - 2.0), 0.02, 1.6);
    vec3 a = -1.5 * h2 * x / pow(r, 5.0);
    vec3 xn = x + v * dt + 0.5 * a * dt * dt;
    float rn = length(xn);
    vec3 an = -1.5 * h2 * xn / pow(rn, 5.0);
    vec3 vn = v + 0.5 * (a + an) * dt;
    if (disk > 0.5 && x.y * xn.y < 0.0){
      float s = x.y / (x.y - xn.y);
      vec3 pc = mix(x, xn, s);
      float rr = length(pc.xz);
      if (rr > rIn && rr < rOut){
        float om = pow(rr, -1.5);
        float ut = 1.0 / sqrt(1.0 - 3.0 / rr);
        float g = doppler > 0.5 ? 1.0 / (ut * (1.0 + om * lam)) : 1.0 / ut;
        // Page–Thorne-like temperature profile, peaked near 1.36 r_in
        float T = tMax * 2.05 * pow(rIn / rr, 0.75) * pow(max(0.0, 1.0 - sqrt(rIn / rr)), 0.25);
        float ang = atan(pc.z, pc.x) + om * time * 6.0;
        float w = 0.55 + 0.45 * noise(vec2(ang * 9.0 / 3.14159, log(rr) * 14.0)) * noise(vec2(ang * 3.0, rr * 0.7));
        float edge = smoothstep(rIn, rIn * 1.08, rr) * (1.0 - smoothstep(rOut * 0.75, rOut, rr));
        vec3 e;
        if (mode > 0.5){
          float k = clamp(log(g) / log(2.2), -1.0, 1.0);
          e = k < 0.0 ? mix(vec3(0.9, 0.9, 0.86), vec3(1.0, 0.36, 0.2), -k) : mix(vec3(0.9, 0.9, 0.86), vec3(0.3, 0.55, 1.0), k);
          e *= 0.35 + 0.65 * w;
        } else {
          float Tobs = T * g;
          float I = pow(g, 4.0) * pow(T / tMax, 4.0) * w;
          e = bb(Tobs) * (1.0 - exp(-I * exposure * 3.0));
        }
        float al = 0.92 * edge;
        col += trans * e * al;
        trans *= 1.0 - al;
        if (trans < 0.02) { done = true; break; }
      }
    }
    x = xn; v = vn;
  }
  if (!done) col += trans * sky(normalize(v));
  col = pow(col, vec3(1.0 / 2.2));
  o = vec4(col, 1.0);
}`

export interface View {
  azimuth: number
  elevation: number
  distance: number
  fov: number
  rIn: number
  rOut: number
  tMax: number
  disk: boolean
  doppler: boolean
  mode: 'light' | 'shift'
  exposure: number
}

export class Raytracer {
  private gl: WebGL2RenderingContext
  private prog: WebGLProgram
  private u: Record<string, WebGLUniformLocation | null> = {}
  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true })
    if (!gl) throw new Error('WebGL2 is not available in this browser')
    this.gl = gl
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!
      gl.shaderSource(s, src)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader error')
      return s
    }
    const p = gl.createProgram()!
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VERT))
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FRAG))
    gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link error')
    this.prog = p
    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const loc = gl.getAttribLocation(p, 'p')
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
    for (const n of ['res', 'time', 'cam', 'rot', 'tanHalf', 'rIn', 'rOut', 'tMax', 'disk', 'doppler', 'mode', 'exposure'])
      this.u[n] = gl.getUniformLocation(p, n)
  }
  render(v: View, time: number, w: number, h: number) {
    const { gl, u } = this
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w
      this.canvas.height = h
    }
    gl.viewport(0, 0, w, h)
    gl.useProgram(this.prog)
    const ce = Math.cos(v.elevation)
    const cam = [v.distance * ce * Math.cos(v.azimuth), v.distance * Math.sin(v.elevation), v.distance * ce * Math.sin(v.azimuth)] as const
    const f = norm([-cam[0], -cam[1], -cam[2]])
    const r = norm(cross(f, [0, 1, 0]))
    const up = cross(r, f)
    // columns: right, up, forward (screen x to the right, y up)
    gl.uniformMatrix3fv(u.rot!, false, [-r[0], -r[1], -r[2], up[0], up[1], up[2], f[0], f[1], f[2]])
    gl.uniform2f(u.res!, w, h)
    gl.uniform1f(u.time!, time)
    gl.uniform3f(u.cam!, cam[0], cam[1], cam[2])
    gl.uniform1f(u.tanHalf!, Math.tan(v.fov / 2))
    gl.uniform1f(u.rIn!, v.rIn)
    gl.uniform1f(u.rOut!, v.rOut)
    gl.uniform1f(u.tMax!, v.tMax)
    gl.uniform1f(u.disk!, v.disk ? 1 : 0)
    gl.uniform1f(u.doppler!, v.doppler ? 1 : 0)
    gl.uniform1f(u.mode!, v.mode === 'shift' ? 1 : 0)
    gl.uniform1f(u.exposure!, v.exposure)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  /** Frees the program; the context stays usable, since React may mount again on the same canvas. */
  dispose() {
    this.gl.deleteProgram(this.prog)
  }
}

type V3 = readonly [number, number, number]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2])
  return [a[0] / l, a[1] / l, a[2] / l]
}

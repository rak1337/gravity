// How Perihelion is drawn. The field behind is a night print: the river of stars from the landing page, and
// over it each body's pull inked as stepped contour bands, cold round planets and fire round suns and holes,
// so the map you steer by is the well you fall through. Bodies are shaded in flat bands with a pen line at
// each step. The comet, its tail, the light and the coasting path are drawn sharp on a canvas above.

import { GLSL_COMMON, Stage, type Program } from '../lib/gl.ts'
import { GLSL_INK } from '../lib/ink.ts'
import { PRINT, mixInk, type Rgb } from '../lib/ink2d.ts'
import { FALL, HORIZON, type Body, type Game, type Kind, type Mote } from './comet.ts'

export const MAX_BODIES = 24

const FRAG = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform vec2 res; uniform float time; uniform float sim; uniform vec2 cam; uniform float view;
uniform vec4 bA[${MAX_BODIES}];
uniform vec4 bB[${MAX_BODIES}];
uniform vec4 bC[${MAX_BODIES}];
uniform int nb;
uniform float hurt; uniform float slow;
${GLSL_COMMON}
${GLSL_INK}
float stars(vec2 p, float scale, float keep){
  vec2 g = p * scale; vec2 i = floor(g); vec2 f = fract(g) - 0.5;
  float h = hash12(i);
  if (h > keep) return 0.0;
  vec2 j = vec2(hash12(i + 7.1), hash12(i + 3.3)) - 0.5;
  float d = length(f - j * 0.7);
  return smoothstep(0.09, 0.0, d) * (0.35 + 0.65 * hash12(i + 1.7));
}
mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
// a pen line wherever x crosses a whole number
float pen(float x, float k){ float w = max(fwidth(x), 1e-3); float f = fract(x); return 1.0 - smoothstep(0.0, w * k, min(f, 1.0 - f)); }
vec3 world(float t, float hue){ return mix(coldInk(t), fireInk(0.08 + t * 0.86), hue); }
bool is(float kind, float k){ return abs(kind - k) < 0.5; }

// the sky: a river of stars at two depths, drifting slower than the field
vec3 sky(vec2 sq, vec2 at){
  vec2 sp = (at * 0.25 + sq) / 900.0;
  vec2 dir = normalize(vec2(1.0, 0.62));
  float across = dot(sp, vec2(-dir.y, dir.x));
  float along = dot(sp, dir);
  float band = 0.5 + 0.5 * sin(across * 1.1);
  float lane = fbm(vec2(along * 2.2, across * 6.0));
  float river = pow(band, 6.0) * smoothstep(0.25, 0.75, lane);
  vec3 c = lin(vec3(0.016, 0.02, 0.055)) + lin(vec3(0.03, 0.045, 0.13)) * band * 0.7;
  c += lin(vec3(0.16, 0.24, 0.62)) * river * 0.5;
  c += lin(vec3(0.3, 0.55, 0.9)) * pow(river, 3.0) * 0.35;
  vec2 sp2 = (at * 0.1 + sq) / 900.0;
  float st = stars(sp, 46.0, 0.07) * 1.4 + stars(sp2 + 3.1, 90.0, 0.03 + 0.14 * river) * 0.8;
  float tw = 0.86 + 0.14 * sin(time * 1.3 + hash12(floor(sp * 46.0)) * 40.0);
  return c + vec3(0.85, 0.92, 1.0) * st * tw;
}

void main(){
  float asp = res.x / res.y;
  vec2 q = (uv - 0.5) * vec2(asp, 1.0) * view;
  vec2 sq = q;
  float phi = 0.0, hot = 0.0;
  for (int i = 0; i < ${MAX_BODIES}; i++) {
    if (i >= nb) break;
    vec2 d = q - bA[i].xy; float r = bA[i].z; float dd = length(d);
    float kind = bB[i].x;
    // a pulsar is tiny but deep: its well is drawn wider than the body
    float rw = is(kind, 3.0) ? r * 3.2 : r;
    // the well falls off as 1/d², so each body's contours close round it and the night shows between
    float s = rw * 1.2;
    float f = bA[i].w * rw * rw / (dd * dd + s * s);
    phi += f;
    if (is(kind, 1.0)) hot += f * 0.85;
    if (is(kind, 2.0)) {
      hot += f;
      // a hole bends the starlight round itself
      sq -= d / max(dd * dd, 1.0) * r * r * 2.2;
    }
  }

  vec3 c = sky(sq, cam);

  // the pull of every body, inked as a contour map that drifts like cloud
  vec2 w = cam + q;
  float lg = log(1.0 + phi);
  lg = lg < 0.7 ? lg : 0.7 + (lg - 0.7) * 0.45;
  float g = lg + 0.16 * (inkField(w / 760.0, time * 0.012) - 0.5);
  float heat = clamp(hot / max(phi, 1e-4), 0.0, 1.0);
  vec4 ink = inkShade(g, 0.12, 11.0, smoothstep(0.15, 0.85, heat));
  c = mix(c, ink.rgb * 0.8, ink.a * 0.9);

  // beams, under the bodies: a hole's two jets, knotted as they run, and a pulsar's two sweeping lights
  for (int i = 0; i < ${MAX_BODIES}; i++) {
    if (i >= nb) break;
    float bk = bC[i].y;
    if (bk < 0.5 || bk > 2.5) continue;
    vec2 d = q - bA[i].xy; float r = bA[i].z;
    vec2 u = vec2(cos(bC[i].x), sin(bC[i].x));
    float al = dot(d, u); float L = abs(al); float pp = abs(d.x * u.y - d.y * u.x);
    if (bk < 1.5) {
      float reach = r * 12.0;
      float wd = r * 0.4 + L * 0.09;
      float x = 1.0 - pp / wd;
      float k = smoothstep(r * 1.1, r * 2.2, L) * (1.0 - smoothstep(reach * 0.55, reach, L));
      if (x > 0.0 && k > 0.0) {
        float knot = 0.55 + 0.45 * sin(L / r * 1.4 - sim * 7.0 * sign(al));
        float lv = (x * 0.7 + knot * 0.3) * k * 4.0;
        vec3 jc = coldInk(0.5 + 0.12 * floor(lv)) * (1.0 - 0.45 * pen(lv, 1.1));
        jc = mix(jc, vec3(0.92, 0.98, 1.0), x * x * k * 0.55);
        c += jc * smoothstep(0.0, 0.2, x) * k * (0.6 + 0.9 * knot);
      }
    } else {
      float reach = r * 70.0;
      float wd = r * 0.45 + L * 0.03;
      float x = 1.0 - pp / wd;
      if (x > 0.0 && L > r) {
        float k = (1.0 - smoothstep(reach * 0.35, reach, L)) * smoothstep(r, r * 3.0, L);
        float lv = x * 3.0;
        vec3 pc = mix(coldInk(0.7 + 0.1 * floor(lv)), vec3(1.0), x * x) * (1.0 - 0.35 * pen(lv, 1.1));
        c += pc * smoothstep(0.0, 0.25, x) * k * 1.1;
      }
    }
  }

  // the bodies, in order, each over the last
  vec3 L = normalize(vec3(-0.55, 0.62, 0.58));
  for (int i = 0; i < ${MAX_BODIES}; i++) {
    if (i >= nb) break;
    vec2 d = q - bA[i].xy; float r = bA[i].z; float dd = length(d);
    float kind = bB[i].x; float hue = bB[i].y; float ring = bB[i].z; float tilt = bB[i].w;
    if (dd > r * 4.2) continue;
    if (kind < 0.5) {
      vec2 e = rot(tilt) * d;
      float ell = length(vec2(e.x, e.y / 0.3)) / r;
      bool onRing = ring > 0.5 && ell > 1.4 && ell < 2.15;
      vec3 rc = world(0.45 + 0.4 * floor((ell - 1.4) * 5.0) / 4.0, 1.0 - hue) * (1.0 - 0.7 * pen((ell - 1.4) * 5.0, 1.2));
      float gap = smoothstep(1.66, 1.7, ell) * smoothstep(1.78, 1.74, ell);
      rc *= 1.0 - 0.75 * gap;
      // the far half of the ring, behind the world
      if (onRing && e.y > 0.0 && dd > r * 0.98) c = mix(c, rc * 0.7, 0.92);
      if (dd < r) {
        vec2 n2 = d / r;
        vec3 n = vec3(n2, sqrt(max(0.0, 1.0 - dot(n2, n2))));
        float lam = clamp(dot(n, L) * 0.55 + 0.45, 0.0, 1.0);
        // weather in stripes along the world's axis, broken by the same cloud the field drifts on
        float lat = (rot(tilt) * n2).y;
        float stripe = fbm(vec2(lat * 5.0 + hash12(vec2(hue * 91.0, r)) * 9.0, time * 0.02)) - 0.5;
        float lv = lam * 4.0 + stripe * 1.4;
        float step4 = floor(lv);
        vec3 pc = world(0.12 + clamp(step4, 0.0, 4.0) / 4.0 * 0.78, hue);
        pc *= 1.0 - 0.7 * pen(lv, 1.1);
        pc *= 1.0 - 0.8 * smoothstep(r * 0.94, r * 0.99, dd);
        c = pc;
      }
      // the near half, across the world's face
      if (onRing && (e.y <= 0.0 || dd > r)) c = mix(c, rc, 0.94);
    } else if (kind < 1.5) {
      // a sun: hot bands to the rim, a stepped corona outside
      if (dd < r) {
        float k = 1.0 - dd / r;
        float gr = fbm(d / r * 3.5 + time * 0.05);
        float lv = k * 3.0 + gr * 1.2;
        vec3 sc = fireInk(0.55 + clamp(floor(lv), 0.0, 3.0) / 3.0 * 0.45) * (1.6 + 0.8 * k);
        sc *= 1.0 - 0.45 * pen(lv, 1.0);
        c = sc;
      } else {
        float k = exp(-(dd - r) / (r * 0.45));
        float lv = k * 5.0;
        float stp = floor(lv) / 5.0;
        c += fireInk(0.7 + stp * 0.3) * stp * 0.9 * (1.0 - 0.5 * pen(lv, 1.2));
      }
    } else if (kind < 2.5) {
      // a black hole: a disc of fire round a shadow, the near side of the disc across it
      vec2 e = rot(tilt) * d;
      vec2 eq = vec2(e.x, e.y / 0.42);
      float de = length(eq);
      vec2 sw = rot(sim * 0.9 * pow(r * 1.6 / max(de, r), 1.5)) * eq / r;
      float swirl = fbm(sw * 1.7);
      float radial = 1.0 - (de - r * 1.3) / (r * 2.4);
      bool onDisc = de > r * 1.3 && de < r * 3.7;
      float dg = radial * 0.85 + swirl * 0.5;
      vec4 di = inkShade(dg, 0.25, 7.0, 1.0);
      vec3 dc = di.rgb * (1.2 + 1.6 * radial);
      if (onDisc && e.y > 0.0) c = mix(c, dc, di.a);
      if (dd < r) c = vec3(0.0);
      float rim = smoothstep(r * 1.12, r * 1.02, dd) * smoothstep(r * 0.96, r * 1.01, dd);
      c += fireInk(0.95) * rim * 3.0;
      // the light bent all the way round: a thin ring just outside the shadow, brighter as you come close
      float photon = smoothstep(r * 0.05, 0.0, abs(dd - r * 1.5)) * (0.25 + slow * 0.9);
      c += mix(fireInk(0.9), vec3(1.0), 0.4) * photon;
      if (onDisc && e.y <= 0.0) c = mix(c, dc, di.a);
    } else if (kind < 3.5) {
      // a pulsar: a white-hot point in stepped cold halos that throb as it turns
      float th = 0.78 + 0.22 * sin(sim * 16.0);
      if (dd < r) {
        float k = 1.0 - dd / r;
        c = mix(coldInk(0.92), vec3(1.0), k) * (1.6 + 1.2 * k);
        c *= 1.0 - 0.35 * pen(k * 3.0, 1.0);
      } else {
        float k = exp(-(dd - r) / (r * 1.1));
        float lv = k * 5.0;
        float stp = floor(lv) / 5.0;
        c += coldInk(0.62 + stp * 0.38) * stp * th * 1.1 * (1.0 - 0.5 * pen(lv, 1.2));
      }
    } else {
      // a wormhole: a sphere of somewhere else, its sky the one at the far mouth, in a cold stepped rim
      if (dd < r) {
        float dl = dd / r;
        vec2 wq = rot(sim * 0.15) * d / sqrt(max(1.0 - dl * dl, 0.03)) * 1.4;
        vec3 there = sky(wq, cam + bC[i].zw + vec2(9000.0, -4000.0));
        there = there * vec3(0.75, 1.2, 1.3) * 1.6 + coldInk(0.45) * 0.35 * dl * dl;
        c = there;
        float rim = smoothstep(0.8, 1.0, dl);
        c += mix(coldInk(0.7), vec3(0.85, 1.0, 1.0), rim) * rim * 1.3;
      } else {
        float a = atan(d.y, d.x);
        float k = exp(-(dd - r) / (r * 0.4));
        float lv = k * 4.0 + 0.35 * sin(a * 3.0 + sim * 1.5 - dd / r * 4.0);
        float stp = clamp(floor(lv), 0.0, 4.0) / 4.0;
        c += coldInk(0.6 + stp * 0.35) * stp * 0.9 * (1.0 - 0.5 * pen(lv, 1.2));
      }
    }
  }

  // deep in a well the light runs blue and the edges close in
  float edge = length(uv - 0.5);
  c = mix(c, c * vec3(0.7, 0.9, 1.35), slow * 0.7);
  c *= 1.0 - slow * 0.6 * smoothstep(0.18, 0.75, edge);
  // a knock reddens the edges for a moment
  c = mix(c, fireInk(0.45) * 0.6, hurt * smoothstep(0.3, 0.75, edge) * 0.6);
  float gr = hash12(floor(gl_FragCoord.xy));
  c *= 0.97 + 0.06 * gr;
  o = vec4(c, 1.0);
}`

export interface Cam {
  x: number
  y: number
  /** World units across the height of the screen. */
  view: number
}

const css = (c: Rgb, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`
const KIND: Record<Kind, number> = { planet: 0, star: 1, hole: 2, pulsar: 3, worm: 4 }
const WEIGHT: Record<Kind, number> = { planet: 1.5, star: 2, hole: 6, pulsar: 2.2, worm: 1 }
const TAU = Math.PI * 2

export class Field {
  private stage: Stage
  private prog: Program
  private a = new Float32Array(MAX_BODIES * 4)
  private b = new Float32Array(MAX_BODIES * 4)
  private c = new Float32Array(MAX_BODIES * 4)

  constructor(canvas: HTMLCanvasElement) {
    this.stage = new Stage(canvas)
    this.prog = this.stage.program(FRAG)
  }

  draw(cw: number, ch: number, cam: Cam, bodies: Body[], game: Game, time: number, hurt: number, dt: number) {
    // nearest first, so the ones on screen always make the cut (a pulsar's beams reach far, so it counts as near)
    const list = bodies
      .map(b => ({ b, d: Math.hypot(b.x - cam.x, b.y - cam.y) - b.r * (b.kind === 'pulsar' ? 30 : b.kind === 'hole' && b.beam ? 10 : 4) }))
      .sort((p, q) => p.d - q.d)
      .slice(0, MAX_BODIES)
    // drawn largest first, so a small world in front of a sun is not hidden by its corona
    list.sort((p, q) => (q.b.kind === 'star' ? 1 : 0) - (p.b.kind === 'star' ? 1 : 0))
    list.forEach(({ b }, i) => {
      this.a.set([b.x - cam.x, b.y - cam.y, b.r, WEIGHT[b.kind]], i * 4)
      this.b.set([KIND[b.kind], b.hue, b.ring, b.tilt], i * 4)
      const beam = b.beam ? (b.kind === 'hole' ? 1 : 2) : b.kind === 'worm' ? 3 : 0
      this.c.set([beam === 1 || beam === 2 ? game.beamAt(b) : 0, beam, b.to?.[0] ?? 0, b.to?.[1] ?? 0], i * 4)
    })
    const n = list.length
    this.stage.frame(
      cw,
      ch,
      0.66,
      this.prog,
      (p, w, h) => {
        p.set('res', [w, h]).set('time', time).set('sim', game.time).set('cam', [cam.x, cam.y]).set('view', cam.view).set('hurt', hurt).set('slow', game.slow)
        p.vec4s('bA', this.a).vec4s('bB', this.b).vec4s('bC', this.c).int('nb', n)
      },
      { exposure: 1, bloom: 0.42, threshold: 0.8, vignette: 0.5, tonemap: false, dt },
      time,
    )
  }

  dispose() {
    this.stage.dispose()
  }
}

/** The sharp layer: the coasting path, the light, the comet and its tail, sparks and the points won. */
export class Overlay {
  private g: CanvasRenderingContext2D
  private path = new Float32Array(240 * 2)
  constructor(private canvas: HTMLCanvasElement) {
    this.g = canvas.getContext('2d')!
  }

  draw(game: Game, cam: Cam, motes: Mote[], aim: { x: number; y: number } | null, showPath: boolean, time: number) {
    const { canvas, g } = this
    const W = canvas.width
    const H = canvas.height
    const k = H / cam.view
    const sx = (x: number) => W / 2 + (x - cam.x) * k
    const sy = (y: number) => H / 2 - (y - cam.y) * k
    const dpr = W / Math.max(1, canvas.clientWidth)
    g.clearRect(0, 0, W, H)

    // where the comet coasts if you leave it be
    if (showPath && game.alive && !game.fall) {
      const { n, end } = game.predict(120, 1 / 30, this.path)
      const bad = end === 'hole' ? PRINT.magenta : end === 'worm' ? PRINT.teal : end ? PRINT.vermilion : PRINT.gold
      for (let i = 1; i < n; i += 2) {
        const u = i / n
        const a = (1 - u) ** 1.4 * 0.7
        g.fillStyle = css(bad, a)
        g.beginPath()
        g.arc(sx(this.path[i * 2]!), sy(this.path[i * 2 + 1]!), (1.6 - u * 0.8) * dpr, 0, TAU)
        g.fill()
      }
      if (end && end !== 'worm' && n > 1) {
        const x = sx(this.path[(n - 1) * 2]!)
        const y = sy(this.path[(n - 1) * 2 + 1]!)
        const r = 6.5 * dpr
        g.strokeStyle = css(bad, 0.85)
        g.lineWidth = 1.5 * dpr
        g.beginPath()
        g.moveTo(x - r, y - r)
        g.lineTo(x + r, y + r)
        g.moveTo(x + r, y - r)
        g.lineTo(x - r, y + r)
        g.stroke()
      }
    }

    // the light: small gold stars that breathe
    g.globalCompositeOperation = 'lighter'
    for (const m of motes) {
      const x = sx(m.x)
      const y = sy(m.y)
      if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue
      const b = 0.75 + 0.25 * Math.sin(time * 2.4 + m.ph * 3)
      const r = 2.6 * dpr * Math.max(0.6, Math.min(1.3, k * 1.2)) * (m.orb ? 1.35 : 1)
      if (m.orb) {
        // light in the disc: white-hot, smeared back along its orbit
        const o = m.orb
        const a = Math.atan2(m.y - o.cy, m.x - o.cx)
        for (let t = 1; t <= 6; t++) {
          const at = a - Math.sign(o.w) * t * 0.07
          g.fillStyle = css(mixInk(PRINT.gold, PRINT.vermilion, t / 6), 0.5 * (1 - t / 7))
          g.beginPath()
          g.arc(sx(o.cx + Math.cos(at) * o.R), sy(o.cy + Math.sin(at) * o.R), r * (1 - t / 9), 0, TAU)
          g.fill()
        }
        g.fillStyle = css(PRINT.gold, 0.2)
        g.beginPath()
        g.arc(x, y, r * 4, 0, TAU)
        g.fill()
        g.fillStyle = css([255, 250, 235], 1)
        g.beginPath()
        g.arc(x, y, r, 0, TAU)
        g.fill()
        continue
      }
      g.fillStyle = css(PRINT.gold, 0.12 * b)
      g.beginPath()
      g.arc(x, y, r * 3.4, 0, TAU)
      g.fill()
      g.fillStyle = css(PRINT.gold, 0.34 * b)
      g.beginPath()
      g.arc(x, y, r * 1.8, 0, TAU)
      g.fill()
      g.fillStyle = css(mixInk(PRINT.gold, PRINT.foam, 0.55), b)
      g.beginPath()
      g.arc(x, y, r, 0, TAU)
      g.fill()
      // four short glints
      g.strokeStyle = css(PRINT.gold, 0.5 * b)
      g.lineWidth = 0.8 * dpr
      g.beginPath()
      g.moveTo(x - r * 3, y)
      g.lineTo(x + r * 3, y)
      g.moveTo(x, y - r * 3)
      g.lineTo(x, y + r * 3)
      g.stroke()
    }

    // sparks
    for (const s of game.sparks) {
      const u = s.life / s.max
      const ink = s.ink === 1 ? PRINT.gold : s.ink === 2 ? PRINT.vermilion : PRINT.azure
      g.fillStyle = css(mixInk(ink, PRINT.foam, u * 0.5), u * 0.9)
      g.beginPath()
      g.arc(sx(s.x), sy(s.y), s.r * dpr * (0.5 + u * 0.6), 0, TAU)
      g.fill()
    }

    // the tail: a tapering ribbon of cold light along the recent path, and a fainter one thrown wide
    const tr = game.trail
    if (tr.length > 2) {
      const n = tr.length
      const head = game.fall ? 1 - Math.min(1, game.fall.t / FALL) : 1
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 1; i < n; i++) {
          const u = i / (n - 1)
          const p0 = tr[i - 1]!
          const p1 = tr[i]!
          const w = (pass ? 14 : 5.5) * u * u * dpr * Math.max(0.7, k) * head
          g.strokeStyle = pass ? css(PRINT.cobalt, 0.22 * u) : css(mixInk(PRINT.azure, PRINT.foam, u), 0.75 * u)
          g.lineWidth = Math.max(0.5, w)
          g.lineCap = 'round'
          g.beginPath()
          g.moveTo(sx(p0.x), sy(p0.y))
          g.lineTo(sx(p1.x), sy(p1.y))
          g.stroke()
        }
      }
    }

    // the hole's second image of the comet, bent round the far side, faint and pressed to the shadow
    const hole = game.tide.b
    if (hole && (!game.over || game.fall) && tr.length > 2) {
      const E = hole.r * 2.3
      const ghost = (px: number, py: number): [number, number] | null => {
        const dx = px - hole.x
        const dy = py - hole.y
        const bd = Math.hypot(dx, dy)
        if (bd < 1e-3) return null
        const t = (Math.sqrt(bd * bd + 4 * E * E) - bd) / 2
        if (t < hole.r * 1.02) return null
        return [sx(hole.x - (dx / bd) * t), sy(hole.y - (dy / bd) * t)]
      }
      const near = Math.hypot(game.x - hole.x, game.y - hole.y) / hole.r
      const a = Math.max(0, Math.min(1, 1 - (near - 1.1) / 3.2))
      if (a > 0.01) {
        g.lineCap = 'round'
        const from = Math.max(0, tr.length - 60)
        const pts: ([number, number] | null)[] = []
        for (let i = from; i < tr.length; i++) pts.push(ghost(tr[i]!.x, tr[i]!.y))
        // it lies over the disc's fire, so it is cut out of the light in ink first, then drawn cold on top
        for (const pass of [0, 1]) {
          for (let i = 1; i < pts.length; i++) {
            const p0 = pts[i - 1]
            const p1 = pts[i]
            if (!p0 || !p1) continue
            const u = i / pts.length
            g.strokeStyle = pass ? css(mixInk(PRINT.azure, PRINT.foam, u), a * (0.35 + 0.65 * u)) : css([6, 10, 34], a * 0.7 * u)
            g.lineWidth = Math.max(0.5, (pass ? 2.6 : 6) * u * dpr)
            g.beginPath()
            g.moveTo(p0[0], p0[1])
            g.lineTo(p1[0], p1[1])
            g.stroke()
          }
        }
        const h = ghost(game.x, game.y)
        if (h) {
          g.fillStyle = css([6, 10, 34], a * 0.75)
          g.beginPath()
          g.arc(h[0], h[1], 7 * dpr, 0, TAU)
          g.fill()
          g.fillStyle = css(PRINT.foam, a * 0.6)
          g.beginPath()
          g.arc(h[0], h[1], 5 * dpr, 0, TAU)
          g.fill()
          g.fillStyle = css([255, 255, 255], a)
          g.beginPath()
          g.arc(h[0], h[1], 2.6 * dpr, 0, TAU)
          g.fill()
        }
      }
    }

    // the head, drawn out toward a hole by its tide
    if (!game.over || game.fall) {
      const x = sx(game.x)
      const y = sy(game.y)
      const blink = game.inv > 0 && Math.floor(time * 12) % 2 === 0
      const fade = game.fall ? 1 - Math.min(1, game.fall.t / FALL) : 1
      if (!blink) {
        const r = 6.5 * dpr * Math.max(0.75, Math.min(1.2, k))
        const lit = Math.max(0, 1 - game.glow * 2.5)
        const core = mixInk(PRINT.foam, PRINT.gold, lit * 0.7)
        const tk = hole ? game.tide.k : 0
        g.save()
        g.translate(x, y)
        if (hole && tk > 0.01) {
          g.rotate(Math.atan2(sy(hole.y) - y, sx(hole.x) - x))
          g.scale(1 + tk * 2.6, 1 / (1 + tk * 0.7))
        }
        g.translate(-x, -y)
        g.fillStyle = css(PRINT.cobalt, 0.16 * fade)
        g.beginPath()
        g.arc(x, y, r * 6, 0, TAU)
        g.fill()
        g.fillStyle = css(game.burning ? PRINT.teal : PRINT.azure, 0.3 * fade)
        g.beginPath()
        g.arc(x, y, r * 3, 0, TAU)
        g.fill()
        g.fillStyle = css(core, 0.6 * fade)
        g.beginPath()
        g.arc(x, y, r * 1.7, 0, TAU)
        g.fill()
        g.fillStyle = css([255, 255, 255], fade)
        g.beginPath()
        g.arc(x, y, r, 0, TAU)
        g.fill()
        g.restore()
      }
    }

    // the edge of the dark glows as you near it, so you can see the line you must not cross
    if (hole && game.slow > 0.05 && !game.over) {
      const R = hole.r * HORIZON * k
      const s = game.skim ? game.skim.k : 0
      g.strokeStyle = css(mixInk(PRINT.magenta, PRINT.gold, s), Math.min(0.7, game.slow * 0.8))
      g.lineWidth = (1 + s * 1.5) * dpr
      g.beginPath()
      g.arc(sx(hole.x), sy(hole.y), R, 0, TAU)
      g.stroke()
    }
    g.globalCompositeOperation = 'source-over'

    // the pull of the pointer: a small ring where you aim, joined to the comet while burning
    if (aim && game.alive && !game.fall) {
      const x = sx(game.x)
      const y = sy(game.y)
      g.strokeStyle = css(PRINT.foam, game.burning ? 0.7 : 0.35)
      g.lineWidth = 1.2 * dpr
      g.beginPath()
      g.arc(aim.x * dpr, aim.y * dpr, 7 * dpr, 0, TAU)
      g.stroke()
      if (game.burning) {
        const dx = aim.x * dpr - x
        const dy = aim.y * dpr - y
        const l = Math.hypot(dx, dy)
        if (l > 30 * dpr) {
          g.setLineDash([2 * dpr, 6 * dpr])
          g.strokeStyle = css(PRINT.foam, 0.3)
          g.beginPath()
          g.moveTo(x + (dx / l) * 16 * dpr, y + (dy / l) * 16 * dpr)
          g.lineTo(aim.x * dpr - (dx / l) * 10 * dpr, aim.y * dpr - (dy / l) * 10 * dpr)
          g.stroke()
          g.setLineDash([])
        }
      }
    }

    // points won, rising and fading where they were won
    g.textAlign = 'center'
    for (const p of game.pops) {
      const u = p.t / 1.2
      const a = u < 0.15 ? u / 0.15 : 1 - Math.max(0, (u - 0.55) / 0.45)
      g.font = `600 ${(p.gold ? 19 : 14) * dpr}px 'Literata Variable', Georgia, serif`
      g.fillStyle = css(p.gold ? PRINT.gold : mixInk(PRINT.gold, PRINT.foam, 0.5), a)
      g.fillText(p.text, sx(p.x), sy(p.y) - (14 + u * 26) * dpr)
    }

    // a ride on the edge counts up beside the comet until it is banked
    const sk = game.skim
    if (sk && sk.pts >= 5 && !game.over) {
      const size = 15 + sk.k * 9
      g.font = `600 ${size * dpr}px 'Literata Variable', Georgia, serif`
      g.fillStyle = css(mixInk(PRINT.gold, [255, 255, 255], sk.k * 0.6), 0.6 + sk.k * 0.4)
      g.textAlign = 'left'
      g.fillText(`+${Math.round(sk.pts)}`, sx(game.x) + 18 * dpr, sy(game.y) - 16 * dpr)
      g.textAlign = 'center'
    }
  }
}

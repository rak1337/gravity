// The sky behind the shell, drawn like a night print: a diagonal river of stars over a cold bank of
// inked cloud, with a plume of fire cloud rising on the far side. It drifts at thirty frames a second
// on the landing and holds still inside a lab. Without WebGL 2 it falls back to the painted sky.
// Decoration only: nothing here is a result, so it draws no number and never asks the engine.
import { useEffect, useRef, useState } from 'react'
import { GLSL_COMMON, Stage } from '../lib/gl.ts'
import { GLSL_INK } from '../lib/ink.ts'
import { Sky } from './Sky.tsx'
import { dprCap } from '../lib/quality.ts'

const FRAG = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform vec2 res; uniform float time; uniform vec2 lean; uniform float calm;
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
void main(){
  float asp = res.x / res.y;
  vec2 p = (uv - 0.5) * vec2(asp, 1.0) + lean;
  float t = time;
  // the diagonal the print is built on, lower left to upper right
  vec2 dir = normalize(vec2(1.0, 0.62));
  float across = dot(p, vec2(-dir.y, dir.x));
  float along = dot(p, dir);

  vec3 c = lin(vec3(0.016, 0.02, 0.055)) + lin(vec3(0.03, 0.045, 0.13)) * smoothstep(0.7, -0.5, across);
  // the river of stars, with dark lanes through it
  float lane = fbm(vec2(along * 3.0 + t * 0.003, across * 7.0));
  float river = exp(-pow((across - 0.16) / 0.2, 2.0)) * smoothstep(0.25, 0.75, lane);
  river *= 1.0 - 0.45 * calm;
  c += lin(vec3(0.16, 0.24, 0.62)) * river * 0.55;
  c += lin(vec3(0.3, 0.55, 0.9)) * pow(river, 3.0) * 0.4;
  // sparse stars: a few bright ones everywhere, a finer scatter only where the river runs. The river's
  // own glow stands in for the dust, so no layer is fine enough to fall below a pixel and shimmer.
  float s = stars(p, 60.0, 0.07) * 1.5 + stars(p + 3.1, 140.0, 0.02 + 0.16 * river) * 0.8;
  float tw = 0.88 + 0.12 * sin(t * 1.1 + hash12(floor(p * 60.0)) * 40.0);
  c += vec3(0.85, 0.92, 1.0) * s * tw * (1.2 - 0.3 * calm);

  // a shooting star now and then, along the diagonal
  float cyc = t / 9.0; float n = floor(cyc); float ph = fract(cyc);
  if (hash12(vec2(n, 2.0)) > 0.35 && ph < 0.12) {
    vec2 a = vec2(hash12(vec2(n, 3.0)) * asp - asp * 0.2, 0.42 - hash12(vec2(n, 4.0)) * 0.2);
    vec2 sd = normalize(vec2(0.9, -0.5));
    vec2 head = a + sd * ph * 5.0;
    vec2 rel = p - head; float u = dot(rel, -sd); float v = dot(rel, vec2(-sd.y, sd.x));
    float tail = smoothstep(0.35, 0.0, u) * step(0.0, u) * smoothstep(0.004, 0.0, abs(v));
    c += vec3(0.7, 0.85, 1.0) * tail * (1.0 - ph / 0.12) * 1.6;
  }

  // the cold cloud bank, rising from the lower left along the diagonal
  vec2 cp = p * 2.6 + vec2(t * 0.012, t * 0.004);
  float g = inkField(cp, t * 0.006);
  // inside a lab the bank sinks toward the lower corner, leaving the middle clear for the lab
  float bank = g + (-across - 0.3) * 1.1 + (-0.1 - p.y) * 0.35 - calm * (0.32 + 0.25 * smoothstep(0.6, 0.0, length(p)));
  // pockets of fire inside the cold cloud
  float pocket = smoothstep(0.68, 0.76, fbm(p * 1.6 + vec2(20.0, t * 0.004)));
  vec4 cold = inkShade(bank, 0.3, 16.0, pocket * 0.8);
  c = mix(c, cold.rgb * (1.0 - 0.35 * calm), cold.a);

  // a fire plume on the right, climbing and leaning into the diagonal
  float x0 = asp * 0.44 + 0.06 * sin(p.y * 4.0 + t * 0.03) - (p.y + 0.5) * 0.1;
  float wide = 0.05 + 0.13 * smoothstep(0.1, -0.5, p.y);
  float col = exp(-pow((p.x - x0) / wide, 2.0)) * smoothstep(0.05, -0.5, p.y) * (1.0 - 0.7 * calm);
  float fg = inkField(p * 2.6 + vec2(3.7, -t * 0.02), t * 0.01);
  vec4 fire = inkShade(fg * 0.8 + col * 0.65, 0.66, 14.0, 1.0);
  c = mix(c, fire.rgb * (1.1 - 0.45 * calm), fire.a);
  // and the whole print steps back a little, like a page under a lamp turned down
  c *= 1.0 - 0.28 * calm;

  // print grain, fixed to the paper
  float gr = hash12(floor(gl_FragCoord.xy));
  c *= 0.97 + 0.06 * gr;
  o = vec4(c, 1.0);
}`

export function InkSky({ live }: { live: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [painted, setPainted] = useState(false)
  const liveRef = useRef(live)
  liveRef.current = live
  const wake = useRef<() => void>(() => {})

  useEffect(() => {
    const c = ref.current
    if (!c) return
    let stage: Stage
    let prog: ReturnType<Stage['program']>
    try {
      stage = new Stage(c)
      prog = stage.program(FRAG)
    } catch {
      setPainted(true)
      return
    }
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const aim = { x: 0, y: 0 }
    const at = { x: 0, y: 0 }
    let raf = 0
    let last = performance.now()
    let t = 30
    let acc = 0
    const draw = (step: number) => {
      const dpr = dprCap(2)
      const cw = Math.round(c.clientWidth * dpr)
      const ch = Math.round(c.clientHeight * dpr)
      if (!cw || !ch) return
      stage.frame(
        cw,
        ch,
        0.6,
        prog,
        (p, w, h) => p.set('res', [w, h]).set('time', t).set('lean', [at.x * 0.02, -at.y * 0.015]).set('calm', liveRef.current ? 0 : 1),
        { exposure: 1, bloom: 0.35, threshold: 0.85, vignette: 0.45, tonemap: false, dt: step },
        t,
      )
    }
    const frame = (now: number) => {
      raf = 0
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      acc += dt
      const moving = liveRef.current && !still && !document.hidden
      const settling = Math.abs(aim.x - at.x) + Math.abs(aim.y - at.y) > 0.0005
      if (acc >= 1 / 31 || !moving) {
        const step = moving ? acc : 0
        acc = 0
        t += step
        at.x += (aim.x - at.x) * Math.min(1, dt * 2)
        at.y += (aim.y - at.y) * Math.min(1, dt * 2)
        draw(step)
      }
      if ((moving || settling) && !document.hidden) raf = requestAnimationFrame(frame)
    }
    const kick = () => {
      if (!raf) {
        last = performance.now()
        raf = requestAnimationFrame(frame)
      }
    }
    wake.current = kick
    const move = (e: PointerEvent) => {
      if (still || e.pointerType === 'touch') return
      aim.x = (e.clientX / innerWidth) * 2 - 1
      aim.y = (e.clientY / innerHeight) * 2 - 1
      kick()
    }
    let timer = 0
    const resize = () => {
      clearTimeout(timer)
      timer = window.setTimeout(kick, 120)
    }
    const vis = () => !document.hidden && kick()
    kick()
    addEventListener('pointermove', move, { passive: true })
    addEventListener('resize', resize)
    document.addEventListener('visibilitychange', vis)
    return () => {
      cancelAnimationFrame(raf)
      clearTimeout(timer)
      removeEventListener('pointermove', move)
      removeEventListener('resize', resize)
      document.removeEventListener('visibilitychange', vis)
      wake.current = () => {}
      stage.dispose()
    }
  }, [])

  useEffect(() => wake.current(), [live])

  return painted ? <Sky live={live} /> : <canvas ref={ref} className="gx-sky" aria-hidden />
}

// The galaxy as a print: the Milky Way seen from above, inked in flat bands from the engine's own
// density model (galaxy.rs: an exponential disk, four logarithmic arms, a bulge). On it sit real,
// catalogued objects the engine places in the same frame (landmarks.rs), the bodies its model galaxy
// holds, and any place you pick. Each says what it is, how fast a clock runs there, what a steady 1 g
// trip from the Sun costs, and which lab of this app goes deeper. Every number on screen is the
// engine's; the print is decoration drawn from the model's shape. New places go in landmarks.rs.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ResultOf, StarKind } from '@gravity/engine'
import { ask } from '../lib/engine.ts'
import { useEngine, useSize, fit, reducedMotion } from '../lib/hooks.ts'
import { GLSL_COMMON, Stage } from '../lib/gl.ts'
import { GLSL_INK } from '../lib/ink.ts'
import { PRINT, inkSpark, inkOrb, inkHalo, DUSK, type Rgb } from '../lib/ink2d.ts'
import { duration, fix, sci } from '../lib/format.ts'
import { byId } from '../shell/worlds.ts'
import './plates.css'
import { dprCap } from '../lib/quality.ts'

type Model = ResultOf<'galaxy.model'>
type Landmarks = ResultOf<'galaxy.landmarks'>
type Landmark = Landmarks['landmarks'][number]
type FindKind = 'black_hole' | 'pulsar' | 'temperate' | 'white_dwarf'
type MarkKind = StarKind | 'sun' | 'core' | 'cluster' | 'nebula'
interface Mark {
  id: string
  name: string
  kind: MarkKind
  /** Found in the engine's model galaxy, not a catalogued object. */
  find?: FindKind
  /** A real, catalogued object. */
  lm?: Landmark
  x: number
  y: number
  z: number
}
type Pick = { t: 'place'; x: number; y: number } | { t: 'mark'; m: Mark }
interface View {
  x: number
  y: number
  /** Light years from the top of the window to the bottom. */
  span: number
}

const FINDS: { kind: FindKind; label: string }[] = [
  { kind: 'black_hole', label: 'Black hole' },
  { kind: 'pulsar', label: 'Pulsar' },
  { kind: 'temperate', label: 'Temperate world' },
  { kind: 'white_dwarf', label: 'White dwarf' },
]
const MIN_SPAN = 600
const MAX_SPAN = 150_000

const FRAG = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform vec2 res; uniform vec2 center; uniform float span; uniform float side;
uniform float Ld; uniform float Rmax; uniform float Rb; uniform float boost; uniform float arms;
uniform float pitch; uniform float contrast; uniform float r0;
${GLSL_COMMON}
${GLSL_INK}
// a point of light whose size is set in pixels, so zooming never turns stars into blobs or noise
float spark(vec2 p, float cell, float keep, float lypx){
  vec2 g = p / cell; vec2 i = floor(g); vec2 f = fract(g) - 0.5;
  if (hash12(i) > keep) return 0.0;
  vec2 j = vec2(hash12(i + 7.1), hash12(i + 3.3)) - 0.5;
  float d = length((f - j * 0.8) * cell) / lypx;
  float vis = smoothstep(3.0, 9.0, cell / lypx);
  return smoothstep(1.9, 0.5, d) * (0.4 + 0.6 * hash12(i + 1.7)) * vis;
}
// a soft knot whose size is set in light years: the pink clouds where stars are being born
float knot(vec2 p, float cell){
  vec2 g = p / cell; vec2 i = floor(g); vec2 f = fract(g) - 0.5;
  if (hash12(i + 9.0) > 0.45) return 0.0;
  vec2 j = vec2(hash12(i + 4.2), hash12(i + 8.8)) - 0.5;
  return smoothstep(0.24, 0.0, length(f - j * 0.55)) * (0.5 + 0.5 * hash12(i + 2.4));
}
float sm(float a, float b, float x){ float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
void main(){
  float asp = res.x / res.y;
  vec2 q = (uv - 0.5) * vec2(asp, 1.0);
  q.x += side;
  vec2 p = center + q * span;
  float lypx = span / res.y;
  float r = length(p);
  float phi = atan(p.y, p.x);

  vec3 c = lin(vec3(0.014, 0.02, 0.06));
  // far stars behind the galaxy, fixed to the window so they never crowd
  vec2 sq = q * 8.0 + center / span * 0.6;
  vec2 si = floor(sq * 9.0);
  vec2 sf = fract(sq * 9.0) - 0.5 - (vec2(hash12(si + 2.0), hash12(si + 5.0)) - 0.5) * 0.7;
  c += vec3(0.6, 0.7, 0.9) * step(hash12(si), 0.035) * smoothstep(0.06, 0.0, length(sf)) * 0.5;

  // the engine's density model in the plane of the disk
  float tp = tan(radians(pitch));
  float rc = max(r, 1.0);
  // the arms of a real galaxy branch, kink and fray: warp the phase at two scales
  float wob = (fbm(p / 4200.0) - 0.5) * 2.6 + (fbm(p / 1300.0 + 9.0) - 0.5) * 0.9;
  float phase = arms * (phi - log(rc / r0) / tp) + wob;
  float a1 = 0.5 + 0.5 * cos(phase);
  float arm = a1 * a1 * a1;
  float disk = exp(-(rc - r0) / Ld);
  float edge = 1.0 - sm(Rmax * 0.85, Rmax, rc);
  float inner = sm(Rb * 0.8, Rb * 2.5, rc);
  float shaped = disk * (1.0 - contrast * inner + contrast * inner * arm * 2.2);
  float bulge = boost * exp(-(rc * rc) / (Rb * Rb));
  float d = shaped * edge + bulge;

  // ragged ink edges: cloud at the scale of the arms, and finer cloud that shows as you come closer
  float fine = sm(30000.0, 4000.0, span);
  float g = (log(max(d, 1e-5)) + 3.6) / 8.2;
  // the arms carry the picture: lift the crests and let the gaps between them fall back toward the sky
  float a2 = 0.5 + 0.5 * cos(phase); float armSoft = a2 * a2;
  g += (armSoft - 0.4) * 0.34 * inner * edge;
  g += (inkField(p / 2600.0, 0.0) - 0.5) * 0.16 + (inkField(p / 380.0, 1.7) - 0.5) * 0.12 * fine;
  // closer in, the arm is the whole window: step it down so marks and names stay readable on it
  g -= 0.16 * fine;
  float hue = sm(Rb * 3.2, Rb * 0.7, rc);
  vec4 ink = inkShade(g, 0.2, 13.0, hue);
  c = mix(c, ink.rgb, ink.a);
  // and the close view is a night inside the arm, not a sheet of daylight blue
  c *= 1.0 - 0.5 * fine;

  // dust lanes along the inner edge of each arm, inked darker
  float lane = pow(0.5 + 0.5 * cos(phase - 0.62), 10.0) * inner * edge * sm(0.35, 0.65, fbm(p / 900.0 + 3.0));
  c *= 1.0 - 0.72 * lane;

  // young stars along the crests, and the old ones of the bulge, each a few pixels wide at any zoom
  float young = arm * inner * edge;
  float s = spark(p, 420.0, 0.5 * young, lypx) + spark(p + 77.0, 60.0, 0.35 * young, lypx) + spark(p + 13.0, 12.0, 0.2 * young * fine, lypx);
  c += lin(vec3(0.72, 0.88, 1.0)) * s * 1.4;
  // pink knots of star birth strung along the crests
  float k = knot(p, 1500.0) * young * (1.0 - 0.8 * fine);
  c += lin(vec3(1.0, 0.36, 0.56)) * k * 0.5;
  float old = spark(p + 31.0, 160.0, 0.6 * sm(Rb * 2.0, 0.0, rc), lypx);
  c += lin(vec3(1.0, 0.82, 0.5)) * old * 1.2;
  o = vec4(c, 1.0);
}`

const KIND_LABEL: Record<MarkKind, string> = {
  sun: 'Our star',
  core: 'The black hole at the centre',
  star: 'Star',
  white_dwarf: 'White dwarf',
  neutron_star: 'Neutron star',
  black_hole: 'Black hole',
  cluster: 'Star cluster',
  nebula: 'Nebula',
}
const GROUPS: { kind: Landmark['kind']; label: string }[] = [
  { kind: 'black_hole', label: 'Black holes' },
  { kind: 'neutron_star', label: 'Neutron stars' },
  { kind: 'white_dwarf', label: 'White dwarfs' },
  { kind: 'star', label: 'Stars' },
  { kind: 'cluster', label: 'Clusters' },
  { kind: 'nebula', label: 'Nebulae' },
]

interface Go {
  href: string
  why: string
}
/** Where in this app to take each place further. Words only: the labs produce their own numbers. */
function deeper(m: Mark): Go[] {
  const id = m.lm?.id ?? m.id
  switch (m.kind) {
    case 'core':
      return [
        { href: '#/hole', why: 'Fly round a spinning black hole, ray-traced, and fall in.' },
        { href: '#/horizon', why: 'Cross a horizon and ride the light to the singularity.' },
        { href: '#/gravity?body=sgr-a', why: 'Lower a clock toward Sagittarius A* and read its rate.' },
      ]
    case 'sun':
      return [
        { href: '#/earth', why: 'The Sun and Earth together set the rate of every GPS clock.' },
        { href: '#/atlas', why: 'The Sun on one ladder with every other clock.' },
        { href: '#/gravity?body=sun', why: 'Lower a clock toward the Sun and read its rate.' },
      ]
    case 'black_hole':
      return [
        { href: '#/hole', why: 'A black hole up close: the shadow, the disk, the light ring.' },
        { href: '#/horizon', why: 'What falling through a horizon like this one looks like.' },
      ]
    case 'neutron_star':
      return [
        { href: `#/gravity?body=${m.lm?.body ?? 'ns-canonical'}`, why: 'Lower a clock to a neutron star and watch it slow.' },
        ...(id === 'double-pulsar' ? [{ href: '#/frontiers', why: 'Two neutron stars spiralling together send out a chirp.' }] : []),
      ]
    case 'white_dwarf':
      return [
        { href: '#/gravity?body=sirius-b', why: 'Sirius B was the first redshift measured on a star’s surface.' },
      ]
    default:
      return [
        { href: '#/journey', why: 'Fly out and back at 1 g and see who ages less.' },
        { href: '#/speed', why: 'What the sky looks like at the speeds such a trip reaches.' },
      ]
  }
}
const BEYOND: Go[] = [
  { href: '#/cosmos', why: 'Past the galaxy, the expanding universe plays in slow motion.' },
  { href: '#/frontiers', why: 'Warp bubbles, evaporating holes and colliding pairs.' },
  { href: '#/film', why: 'The film: spacetime from a falling apple to a black hole.' },
  { href: '#/space', why: 'Fly out of the galaxy to Andromeda and the galaxies past it.' },
]
const ROUTE_NAMES: Record<string, string> = { film: 'The film', space: 'Space' }
const routeName = (href: string) => {
  const r = href.slice(2).split('?')[0]!
  return ROUTE_NAMES[r] ?? byId(r)?.name ?? r
}
const ly = (d: number) => `${d < 100 ? fix(d, d < 10 ? 2 : 1) : Math.round(d).toLocaleString('en')} ly`

const ease = (u: number) => 1 - (1 - u) ** 3

export default function MilkyWay({ onLeave }: { onLeave: () => void }) {
  const [ref, size] = useSize<HTMLDivElement>()
  const gl = useRef<HTMLCanvasElement>(null)
  const over = useRef<HTMLCanvasElement>(null)
  const [err, setErr] = useState<string | null>(null)
  const model = useEngine('galaxy.model', {})
  const M = model.data
  const L = useEngine('galaxy.landmarks', {})
  const LM = L.data
  const sunX = LM?.sun[0] ?? M?.r0_ly ?? 26_700
  const sunZ = LM?.sun[2] ?? 0

  const view = useRef<View>({ x: 0, y: 0, span: 120_000 })
  const tween = useRef<{ from: View; to: View; t0: number; ms: number } | null>(null)
  const [marks, setMarks] = useState<Mark[]>([])
  const [pick, setPick] = useState<Pick | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const [finding, setFinding] = useState<FindKind | null>(null)
  const [found, setFound] = useState<string | null>(null)
  const redraw = useRef<() => void>(() => {})

  // the Sun, the core and the catalogued landmarks, then the first model finds around the Sun
  useEffect(() => {
    if (!M || !LM) return
    view.current = { x: 0, y: 0, span: Math.min(MAX_SPAN, M.radius_ly * 2.5) }
    const [sx, sy, sz] = LM.sun as [number, number, number]
    const base: Mark[] = [
      { id: 'sun', name: 'The Sun', kind: 'sun', x: sx, y: sy, z: sz },
      { id: M.core_id, name: 'Sagittarius A*', kind: 'core', x: 0, y: 0, z: 0 },
      ...LM.landmarks.map((lm): Mark => ({ id: lm.id, name: lm.name, kind: lm.kind, lm, x: lm.x, y: lm.y, z: lm.z })),
    ]
    setMarks(base)
    let live = true
    void Promise.all(
      FINDS.map(({ kind }) =>
        ask('galaxy.find', { x_ly: sx, y_ly: sy, z_ly: sz, kind, max_radius_ly: 2000 }).then((o) =>
          o.ok && o.result.found ? ({ id: o.result.id, name: o.result.name, kind: o.result.star_kind, find: kind, x: o.result.x, y: o.result.y, z: o.result.z } as Mark) : null,
        ),
      ),
    ).then((ms) => live && setMarks((b) => [...b, ...ms.filter((m): m is Mark => !!m)]))
    redraw.current()
    return () => {
      live = false
    }
  }, [M, LM])

  const fly = useCallback((to: View, ms = 1100) => {
    if (reducedMotion()) {
      view.current = to
      tween.current = null
    } else tween.current = { from: { ...view.current }, to, t0: performance.now(), ms }
    redraw.current()
  }, [])

  // the side column covers the right of the window, so the print centres in what is left
  const sideFrac = size.w > 760 ? Math.min(380, size.w * 0.34) / size.w + 0.03 : 0
  const toScreen = useCallback(
    (x: number, y: number) => {
      const v = view.current
      const k = size.h / v.span
      return [size.w / 2 + (x - v.x) * k - sideFrac * size.w * 0.5, size.h / 2 - (y - v.y) * k] as const
    },
    [size, sideFrac],
  )
  const toWorld = useCallback(
    (sx: number, sy: number) => {
      const v = view.current
      const k = v.span / size.h
      return [v.x + (sx - size.w / 2 + sideFrac * size.w * 0.5) * k, v.y - (sy - size.h / 2) * k] as const
    },
    [size, sideFrac],
  )

  // the print, in WebGL, drawn when the view changes
  const marksRef = useRef(marks)
  marksRef.current = marks
  const pickRef = useRef(pick)
  pickRef.current = pick
  const hoverRef = useRef(hover)
  hoverRef.current = hover
  useEffect(() => {
    const c = gl.current
    const o = over.current
    if (!c || !o || !size.w || !M) return
    let stage: Stage
    let prog: ReturnType<Stage['program']>
    try {
      stage = new Stage(c)
      prog = stage.program(FRAG)
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
      return
    }
    let raf = 0
    const paint = () => {
      raf = 0
      const tw = tween.current
      if (tw) {
        const u = Math.min(1, (performance.now() - tw.t0) / tw.ms)
        const e = ease(u)
        // zoom on a log scale so a long fall in scale feels even
        const ls = Math.log(tw.from.span) + (Math.log(tw.to.span) - Math.log(tw.from.span)) * e
        view.current = { x: tw.from.x + (tw.to.x - tw.from.x) * e, y: tw.from.y + (tw.to.y - tw.from.y) * e, span: Math.exp(ls) }
        if (u >= 1) tween.current = null
      }
      const v = view.current
      const dpr = dprCap(2)
      stage.frame(
        Math.round(size.w * dpr),
        Math.round(size.h * dpr),
        0.75,
        prog,
        (p, w, h) =>
          p
            .set('res', [w, h])
            .set('center', [v.x, v.y])
            .set('span', v.span)
            .set('side', sideFrac * (size.w / size.h) * 0.5)
            .set('Ld', M.scale_length_ly)
            .set('Rmax', M.radius_ly)
            .set('Rb', M.bulge_ly)
            .set('boost', M.bulge_boost)
            .set('arms', M.arms)
            .set('pitch', M.pitch_deg)
            .set('contrast', M.arm_contrast)
            .set('r0', M.r0_ly),
        { exposure: 1, bloom: 0.22, threshold: 0.9, vignette: 0.4, tonemap: false },
      )
      drawMarks(fit(o, size.w, size.h), size, toScreen, v, marksRef.current, pickRef.current, hoverRef.current)
      if (tween.current) raf = requestAnimationFrame(paint)
    }
    redraw.current = () => {
      if (!raf) raf = requestAnimationFrame(paint)
    }
    redraw.current()
    return () => {
      cancelAnimationFrame(raf)
      redraw.current = () => {}
      stage.dispose()
    }
  }, [size, M, toScreen, sideFrac])
  useEffect(() => redraw.current(), [marks, pick, hover])

  // pointer: drag to move, wheel or pinch to zoom, a click picks
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean; vx: number; vy: number } | null>(null)
  const pts = useRef(new Map<number, { x: number; y: number }>())
  const hit = (sx: number, sy: number) => {
    let best: Mark | null = null
    let bd = 18
    // the nearest mark wins; a real object beats a model body on the same pixel
    for (const m of marksRef.current) {
      const [x, y] = toScreen(m.x, m.y)
      const d = Math.hypot(x - sx, y - sy) + (m.find ? 3 : 0)
      if (d < bd) {
        bd = d
        best = m
      }
    }
    return best
  }
  const zoomAt = (sx: number, sy: number, f: number) => {
    tween.current = null
    const [wx, wy] = toWorld(sx, sy)
    const v = view.current
    const span = Math.min(MAX_SPAN, Math.max(MIN_SPAN, v.span * f))
    const k = span / v.span
    view.current = { x: wx + (v.x - wx) * k, y: wy + (v.y - wy) * k, span }
    redraw.current()
  }
  const onDown = (e: React.PointerEvent) => {
    try {
      ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    } catch {
      // a pointer that is already gone cannot be captured; the press still counts
    }
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pts.current.size === 1) drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, vx: view.current.x, vy: view.current.y }
  }
  const onMove = (e: React.PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const prev = pts.current.get(e.pointerId)
    if (prev && pts.current.size === 2) {
      const [a, b] = [...pts.current.values()]
      const d0 = Math.hypot(a!.x - b!.x, a!.y - b!.y)
      pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
      const [a2, b2] = [...pts.current.values()]
      const d1 = Math.hypot(a2!.x - b2!.x, a2!.y - b2!.y)
      if (d0 > 0 && d1 > 0) zoomAt((a2!.x + b2!.x) / 2 - r.left, (a2!.y + b2!.y) / 2 - r.top, d0 / d1)
      if (drag.current) drag.current.moved = true
      return
    }
    if (prev) pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const d = drag.current
    if (d && d.id === e.pointerId) {
      const dx = e.clientX - d.x
      const dy = e.clientY - d.y
      if (!d.moved && Math.hypot(dx, dy) > 4) {
        d.moved = true
        ref.current?.setAttribute('data-drag', '')
      }
      if (d.moved) {
        tween.current = null
        const k = view.current.span / size.h
        view.current = { ...view.current, x: d.vx - dx * k, y: d.vy + dy * k }
        redraw.current()
      }
      return
    }
    const m = hit(e.clientX - r.left, e.clientY - r.top)
    if ((m?.id ?? null) !== hoverRef.current) setHover(m?.id ?? null)
  }
  const onUp = (e: React.PointerEvent) => {
    pts.current.delete(e.pointerId)
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    drag.current = null
    ref.current?.removeAttribute('data-drag')
    if (d.moved) return
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const sx = e.clientX - r.left
    const sy = e.clientY - r.top
    const m = hit(sx, sy)
    if (m) setPick({ t: 'mark', m })
    else {
      const [x, y] = toWorld(sx, sy)
      setPick({ t: 'place', x, y })
    }
    setFound(null)
  }
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)))
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  })

  // keys: Esc steps back (from a pick to the atlas, then out), + and - zoom, arrows move
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return
      const v = view.current
      const step = v.span * 0.12
      if (e.key === 'Escape') {
        if (pickRef.current) setPick(null)
        else onLeave()
      } else if (e.key === '+' || e.key === '=') zoomAt(size.w / 2, size.h / 2, 0.8)
      else if (e.key === '-') zoomAt(size.w / 2, size.h / 2, 1.25)
      else if (e.key === 'ArrowLeft') fly({ ...v, x: v.x - step }, 200)
      else if (e.key === 'ArrowRight') fly({ ...v, x: v.x + step }, 200)
      else if (e.key === 'ArrowUp') fly({ ...v, y: v.y + step }, 200)
      else if (e.key === 'ArrowDown') fly({ ...v, y: v.y - step }, 200)
      else return
      e.preventDefault()
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  })

  const where: Pick | null = pick
  const at = where ? (where.t === 'mark' ? where.m : { x: where.x, y: where.y, z: 0 }) : null
  const sun = marks[0]

  const goTo = (m: Mark) => {
    setPick({ t: 'mark', m })
    setFound(null)
    fly({ x: m.x, y: m.y, span: m.lm && m.lm.distance_ly < 60 ? 1200 : Math.min(Math.max(view.current.span, 2400), 8000) })
  }

  // what the engine finds near the chosen place
  const findNear = async (kind: FindKind) => {
    const from = at ?? { x: sunX, y: 0, z: sunZ }
    setFinding(kind)
    const o = await ask('galaxy.find', { x_ly: from.x, y_ly: from.y, z_ly: from.z, kind, max_radius_ly: 2000 })
    setFinding(null)
    if (!o.ok) return setFound(o.error.message)
    if (!o.result.found) return setFound(`The engine found no ${FINDS.find((f) => f.kind === kind)!.label.toLowerCase()} within 2,000 light years.`)
    const m: Mark = { id: o.result.id, name: o.result.name, kind: o.result.star_kind, find: kind, x: o.result.x, y: o.result.y, z: o.result.z }
    setMarks((ms) => (ms.some((x) => x.id === m.id) ? ms : [...ms, m]))
    setPick({ t: 'mark', m })
    setFound(null)
    fly({ x: m.x, y: m.y, span: Math.min(view.current.span, 5000) })
  }

  // a view that holds the Sun and every given mark, with room for their names
  const frame = useCallback(
    (ms: Mark[]): View => {
      const xs = [sunX, ...ms.map((m) => m.x)]
      const ys = [0, ...ms.map((m) => m.y)]
      const x0 = Math.min(...xs)
      const x1 = Math.max(...xs)
      const y0 = Math.min(...ys)
      const y1 = Math.max(...ys)
      const open = Math.max(0.3, 1 - sideFrac) * (size.w / Math.max(1, size.h))
      const span = Math.min(MAX_SPAN, Math.max(MIN_SPAN * 2, (y1 - y0) * 1.4, ((x1 - x0) / open) * 1.4))
      return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, span }
    },
    [sunX, sideFrac, size],
  )
  const chips = useMemo(
    () => [
      { label: 'The whole galaxy', to: () => ({ x: 0, y: 0, span: Math.min(MAX_SPAN, (M?.radius_ly ?? 50_000) * 2.5) }) },
      { label: 'Black holes we know', to: () => frame(marks.filter((m) => m.lm?.kind === 'black_hole')) },
      { label: 'The Sun’s neighbourhood', to: () => ({ x: sunX, y: 0, span: 2600 }) },
      { label: 'Out to the Crab', to: () => frame(marks.filter((m) => m.lm && m.lm.distance_ly < 8000)) },
      { label: 'The core', to: () => ({ x: 0, y: 0, span: 14_000 }) },
    ],
    [M, sunX, frame, marks],
  )

  return (
    <div className="pl">
      <div className="pl-view" ref={ref} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        <canvas ref={gl} aria-hidden="true" />
        <canvas
          ref={over}
          role="img"
          aria-label="The Milky Way seen from above, drawn from the engine's density model. The Sun, the central black hole, real catalogued objects and the bodies the engine has found are marked."
        />
      </div>

      <header className="pl-bar">
        <button type="button" className="pl-b pl-leave" onClick={onLeave} title="All labs  Esc">
          All labs
        </button>
        <h1 className="pl-title">The galaxy</h1>
        <p className="pl-lede">Real black holes, pulsars and stars, placed where they are. Pick one and see what time does there.</p>
      </header>

      <aside className="pl-side" aria-live="polite">
        {err ? (
          <p className="pl-note">This needs WebGL 2, which this browser did not give: {err}</p>
        ) : !where ? (
          <>
            <Intro model={M} />
            <Atlas
              data={LM}
              onGo={(id) => {
                const m = marks.find((x) => x.id === id)
                if (m) goTo(m)
              }}
            />
          </>
        ) : where.t === 'mark' && where.m.lm ? (
          <Real key={where.m.id} lm={where.m.lm} model={LM?.model ?? ''} />
        ) : where.t === 'mark' ? (
          <Body key={where.m.id} m={where.m} sun={sun} />
        ) : (
          <Place x={where.x} y={where.y} sun={sun} />
        )}

        {where?.t === 'mark' && <Deeper links={deeper(where.m)} />}
        {!where && <Deeper title="Beyond the galaxy" links={BEYOND} />}
        {where && (
          <p className="pl-row pl-sec">
            <button type="button" className="pl-b" onClick={() => setPick(null)}>
              Back to the atlas
            </button>
          </p>
        )}

        <section className="pl-sec">
          <p className="pl-k">Find in the model galaxy, nearest {at ? 'this place' : 'the Sun'}</p>
          <div className="pl-row">
            {FINDS.map((f) => (
              <button key={f.kind} type="button" className="pl-b" aria-pressed={finding === f.kind} onClick={() => void findNear(f.kind)}>
                {f.label}
              </button>
            ))}
          </div>
          {found && <p className="pl-src">{found}</p>}
        </section>
      </aside>

      <footer className="pl-foot">
        {chips.map((c) => (
          <button key={c.label} type="button" className="pl-b" onClick={() => fly(c.to())}>
            {c.label}
          </button>
        ))}
        <p className="pl-hint">Drag to move, scroll or pinch to zoom, click to pick.</p>
      </footer>
    </div>
  )
}

function Intro({ model }: { model: Model | null | undefined }) {
  return (
    <section className="pl-sec">
      <p className="pl-name">The Milky Way, from above</p>
      <p className="pl-sub">{model ? model.model : 'Asking the engine for the model'}</p>
      <p className="pl-note">
        The bands follow the engine's density of stars: deeper ink where stars are crowded, fire where the bulge rises around the core. Dark lanes of dust run along the
        inside of each arm, and pink knots mark where stars are being born.
      </p>
      {model && (
        <dl className="pl-read">
          <dt>radius</dt>
          <dd>
            <b>{Math.round(model.radius_ly).toLocaleString('en')} ly</b>
            <small>where the disk fades out</small>
          </dd>
          <dt>Sun</dt>
          <dd>
            <b>{Math.round(model.r0_ly).toLocaleString('en')} ly</b>
            <small>from the centre</small>
          </dd>
          <dt>core</dt>
          <dd>
            <b>{sci(model.core_mass_solar, 3)} M☉</b>
            <small>Sagittarius A*, spin {fix(model.core_spin, 2)}</small>
          </dd>
        </dl>
      )}
      <p className="pl-note">
        Click anywhere on the print, or on a mark. Solid marks are real, catalogued objects; marks in a broken ring are bodies the engine's model galaxy holds.
      </p>
    </section>
  )
}

/** Every catalogued place the engine knows, by kind, nearest first. */
function Atlas({ data, onGo }: { data: Landmarks | null | undefined; onGo: (id: string) => void }) {
  if (!data) return <p className="pl-wait">Asking the engine for its landmarks</p>
  return (
    <section className="pl-sec">
      <p className="pl-k">Real places in the galaxy</p>
      {GROUPS.map((g) => {
        const ls = data.landmarks.filter((l) => l.kind === g.kind).sort((a, b) => a.distance_ly - b.distance_ly)
        return ls.length ? (
          <div key={g.kind} className="pl-group">
            <p className="pl-gk">{g.label}</p>
            <ul className="pl-list">
              {ls.map((l) => (
                <li key={l.id}>
                  <button type="button" onClick={() => onGo(l.id)}>
                    <span>{l.name}</span>
                    <small>{ly(l.distance_ly)}</small>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null
      })}
      <p className="pl-src">
        {data.model}, {data.kind}
      </p>
    </section>
  )
}

function Deeper({ links, title = 'Go deeper in this app' }: { links: Go[]; title?: string }) {
  return (
    <section className="pl-sec">
      <p className="pl-k">{title}</p>
      <ul className="pl-go">
        {links.map((g) => (
          <li key={g.href}>
            <a href={g.href}>
              <span>{routeName(g.href)}</span>
              <small>{g.why}</small>
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** A 1 g trip there from the Sun, accelerating half way and braking the rest. */
function Trip({ ly }: { ly: number | null }) {
  const R = useEngine('sr.rocket', ly && ly > 0.01 ? { distance_ly: ly, accel_g: 1, round_trip: false, n: 2 } : null)
  if (!ly) return null
  const r = R.data
  return (
    <>
      <p className="pl-k">From the Sun at a steady 1 g</p>
      {r ? (
        <dl className="pl-read">
          <dt>aboard</dt>
          <dd>
            <b>{duration(r.ship_time_yr * 365.25 * 86400)}</b>
            <small>on the ship's clock</small>
          </dd>
          <dt>at home</dt>
          <dd>
            <b>{duration(r.earth_time_yr * 365.25 * 86400)}</b>
            <small>on a clock left at the Sun</small>
          </dd>
          <dt>γ</dt>
          <dd>
            <b>{sci(r.peak_gamma, 4)}</b>
            <small>at the turnaround, half way</small>
          </dd>
        </dl>
      ) : (
        <p className="pl-wait">Asking the engine</p>
      )}
      {r && (
        <p className="pl-src">
          {r.model}, {r.kind}
        </p>
      )}
    </>
  )
}

function Clock({ c, where }: { c: { per_day_s: number; offset: number; model?: string; kind?: string }; where: string }) {
  return (
    <>
      <p className="pl-k">A clock {where}</p>
      <dl className="pl-read">
        <dt>Δτ</dt>
        <dd>
          <b>{duration(-c.per_day_s)}</b>
          <small>lost each day against a clock far from everything</small>
        </dd>
        <dt>1 − dτ/dt</dt>
        <dd>
          <b>{sci(c.offset, 3)}</b>
        </dd>
      </dl>
      {c.model && (
        <p className="pl-src">
          {c.model}, {c.kind}
        </p>
      )}
    </>
  )
}

/** A real object: what it is, where the engine puts it, a clock on it, and the trip there. */
function Real({ lm, model }: { lm: Landmark; model: string }) {
  // a black hole has no surface, so the engine is asked about a clock held at three horizon sizes
  const hole = lm.kind === 'black_hole'
  const args = lm.body
    ? { body: lm.body, r_over_rs: hole ? 3 : undefined, motion: 'static' as const }
    : hole && lm.mass_solar
      ? { mass_solar: lm.mass_solar, r_over_rs: 3, motion: 'static' as const }
      : null
  const C = useEngine('clock.rate', args)
  return (
    <section className="pl-sec">
      <p className="pl-name">{lm.name}</p>
      <p className="pl-sub">{KIND_LABEL[lm.kind]}</p>
      <p className="pl-note">{lm.what}</p>
      <dl className="pl-read">
        <dt>distance</dt>
        <dd>
          <b>{ly(lm.distance_ly)}</b>
          <small>from the Sun</small>
        </dd>
        {lm.mass_solar !== null && (
          <>
            <dt>mass</dt>
            <dd>
              <b>{sci(lm.mass_solar, 3)} M☉</b>
            </dd>
          </>
        )}
        <dt>sky</dt>
        <dd>
          <b>
            l {fix(lm.l_deg, 1)}°, b {fix(lm.b_deg, 1)}°
          </b>
          <small>galactic longitude and latitude</small>
        </dd>
        <dt>here</dt>
        <dd>
          <b>{Math.round(lm.r_core_ly).toLocaleString('en')} ly</b>
          <small>from the centre, in {lm.region}</small>
        </dd>
      </dl>
      <p className="pl-src">
        {lm.source}. {model}
      </p>
      {args && (C.data ? <Clock c={C.data} where={hole ? 'held still at three times the horizon' : 'on its surface'} /> : <p className="pl-wait">Asking the engine</p>)}
      <Trip ly={lm.distance_ly} />
    </section>
  )
}

function Place({ x, y, sun }: { x: number; y: number; sun: Mark | undefined }) {
  const W = useEngine('galaxy.where', { x_ly: x, y_ly: y, z_ly: 0 })
  const w = W.data
  // the trip's length is the separation of two points in the model's own coordinates
  const ly = sun ? Math.hypot(x - sun.x, y - sun.y, sun.z) : null
  return (
    <section className="pl-sec">
      <p className="pl-name">{w ? w.region[0]!.toUpperCase() + w.region.slice(1) : 'A place'}</p>
      <p className="pl-sub">{w ? `${Math.round(w.r_core_ly).toLocaleString('en')} light years from the centre` : 'Asking the engine'}</p>
      {w && (
        <dl className="pl-read">
          <dt>stars</dt>
          <dd>
            <b>{sci(w.per_ly3, 3)}</b>
            <small>per cubic light year</small>
          </dd>
          <dt>arm</dt>
          <dd>
            <b>{fix(w.arm, 2)}</b>
            <small>0 between the arms, 1 on a crest</small>
          </dd>
        </dl>
      )}
      {w && (
        <p className="pl-src">
          {w.model}, {w.kind}
        </p>
      )}
      <Trip ly={ly} />
    </section>
  )
}

function Body({ m, sun }: { m: Mark; sun: Mark | undefined }) {
  const isSun = m.kind === 'sun'
  const S = useEngine('galaxy.system', isSun ? null : { id: m.id, from_x_ly: sun?.x ?? 0, from_y_ly: sun?.y ?? 0, from_z_ly: sun?.z ?? 0 })
  const sunClock = useEngine('clock.rate', isSun ? { body: 'sun', r_over_rs: undefined, motion: 'static' } : null)
  const s = S.data
  // a black hole has no surface, so the engine is asked about a clock held at three horizon sizes
  const hole = s && !s.surface && s.star_kind === 'black_hole'
  const near = useEngine('clock.rate', hole ? { mass_solar: s.mass_solar, r_over_rs: 3, motion: 'static' } : null)
  const clock = isSun ? sunClock.data : (s?.surface ?? near.data)
  const where = hole ? 'held still at three times the horizon' : 'on its surface'
  const kind = m.find ? `${KIND_LABEL[m.kind]} of the model galaxy` : KIND_LABEL[m.kind]
  return (
    <section className="pl-sec">
      <p className="pl-name">{s?.name ?? m.name}</p>
      <p className="pl-sub">
        {kind}
        {s?.class ? `, ${s.class}` : ''}
        {s?.pulsar ? `, a pulsar turning every ${duration(s.period_s)}` : ''}
      </p>
      {m.find && <p className="pl-note">The engine drew this body from its model galaxy's statistics: the kind of thing that is out there, not a catalogued object.</p>}
      {s && (
        <dl className="pl-read">
          <dt>mass</dt>
          <dd>
            <b>{sci(s.mass_solar, 3)} M☉</b>
            <small>{s.age_gyr > 0 ? `${fix(s.age_gyr, 2)} billion years old` : ''}</small>
          </dd>
          {s.distance_ly !== undefined && (
            <>
              <dt>distance</dt>
              <dd>
                <b>{ly(s.distance_ly)}</b>
                <small>from the Sun</small>
              </dd>
            </>
          )}
          {s.planets.name.length > 0 && (
            <>
              <dt>worlds</dt>
              <dd>
                <b>{s.planets.name.length}</b>
                <small>{s.planets.name.slice(0, 4).join(', ')}</small>
              </dd>
            </>
          )}
        </dl>
      )}
      {s && (
        <p className="pl-src">
          {s.model}, {s.kind}
        </p>
      )}
      {clock && <Clock c={clock} where={where} />}
      {!isSun && <Trip ly={s?.distance_ly ?? null} />}
    </section>
  )
}

const MARK_INK: Record<MarkKind, Rgb> = {
  sun: PRINT.gold,
  core: PRINT.vermilion,
  star: PRINT.gold,
  white_dwarf: PRINT.azure,
  neutron_star: PRINT.teal,
  black_hole: PRINT.vermilion,
  cluster: PRINT.foam,
  nebula: PRINT.magenta,
}

/** Each kind of thing has its own mark, so the map reads at a glance. */
function glyph(g: CanvasRenderingContext2D, m: Mark, x: number, y: number) {
  const ink = MARK_INK[m.kind]
  if (m.find) {
    // a body of the model galaxy: a small spark in a thin broken ring
    inkSpark(g, x, y, 2.2, ink, 0.75)
    g.save()
    g.strokeStyle = `rgba(${ink.join(',')},0.55)`
    g.lineWidth = 1
    g.setLineDash([2, 3])
    g.beginPath()
    g.arc(x, y, 6, 0, Math.PI * 2)
    g.stroke()
    g.restore()
    return
  }
  switch (m.kind) {
    case 'black_hole':
    case 'core': {
      const r = m.kind === 'core' ? 8 : 6
      inkHalo(g, x, y, r, r * 2.4, ink, 0.18, 4)
      g.save()
      g.strokeStyle = `rgba(${PRINT.gold.join(',')},0.95)`
      g.lineWidth = 1.8
      g.beginPath()
      g.arc(x, y, r, 0, Math.PI * 2)
      g.stroke()
      g.restore()
      inkOrb(g, x, y, r - 1.6, DUSK, -0.6, -0.7, 1, true)
      return
    }
    case 'neutron_star':
      // the two beams of a pulsar
      g.save()
      g.strokeStyle = `rgba(${ink.join(',')},0.8)`
      g.lineWidth = 1.2
      g.beginPath()
      g.moveTo(x - 9, y + 5)
      g.lineTo(x + 9, y - 5)
      g.stroke()
      g.restore()
      inkSpark(g, x, y, 3, ink)
      return
    case 'cluster':
      for (const [dx, dy, r] of [
        [0, 0, 2.4],
        [4, -3, 1.6],
        [-4, -2, 1.5],
        [-2, 4, 1.4],
        [4, 3, 1.3],
        [1, -6, 1.1],
      ] as const)
        inkSpark(g, x + dx, y + dy, r, ink)
      return
    case 'nebula':
      inkHalo(g, x, y, 2, 13, ink, 0.32, 5)
      inkSpark(g, x, y, 2, PRINT.foam)
      return
    case 'sun':
      inkHalo(g, x, y, 3, 10, ink, 0.2, 4)
      inkSpark(g, x, y, 3.8, ink)
      return
    default:
      inkSpark(g, x, y, m.kind === 'white_dwarf' ? 2.6 : 3, ink)
  }
}

function drawMarks(
  g: CanvasRenderingContext2D,
  size: { w: number; h: number },
  toScreen: (x: number, y: number) => readonly [number, number],
  v: View,
  marks: Mark[],
  pick: Pick | null,
  hover: string | null,
) {
  g.clearRect(0, 0, size.w, size.h)
  g.font = 'italic 13px "Literata Variable", Georgia, serif'
  g.textBaseline = 'middle'
  // names crowd when the whole galaxy is in view: there only the anchors and the real objects compete
  // for room, and the model's bodies stay unnamed
  const far = v.span > 30_000
  const labels: { x: number; y: number; text: string; on: boolean; rank: number }[] = []
  for (const m of marks) {
    const [x, y] = toScreen(m.x, m.y)
    if (x < -40 || y < -40 || x > size.w + 40 || y > size.h + 40) continue
    const on = (pick?.t === 'mark' && pick.m.id === m.id) || hover === m.id
    glyph(g, m, x, y)
    if (on) {
      g.save()
      g.strokeStyle = 'rgba(255,204,92,0.85)'
      g.lineWidth = 1.2
      g.setLineDash([3, 4])
      g.beginPath()
      g.arc(x, y, 14, 0, Math.PI * 2)
      g.stroke()
      g.restore()
    }
    const anchor = m.kind === 'sun' || m.kind === 'core'
    if (!far || anchor || on || m.lm) labels.push({ x, y, text: m.name, on, rank: on ? 0 : anchor ? 1 : m.lm ? (m.kind === 'black_hole' ? 2 : 3) : 4 })
  }
  // names never overprint one another: the chosen body first, then the Sun and the core, then the rest
  const taken: [number, number, number, number][] = []
  for (const l of labels.sort((a, b) => a.rank - b.rank)) {
    const w = g.measureText(l.text).width
    const box: [number, number, number, number] = [l.x + 10, l.y - 9, l.x + 14 + w, l.y + 9]
    if (taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) continue
    taken.push(box)
    g.fillStyle = 'rgba(2,4,14,0.8)'
    g.fillText(l.text, l.x + 13, l.y + 1)
    g.fillStyle = l.on ? 'rgba(255,204,92,1)' : 'rgba(226,240,238,0.86)'
    g.fillText(l.text, l.x + 12, l.y)
  }
  if (pick?.t === 'place') {
    const [x, y] = toScreen(pick.x, pick.y)
    g.save()
    g.strokeStyle = 'rgba(2,4,14,0.8)'
    g.lineWidth = 3.4
    g.beginPath()
    g.arc(x, y, 9, 0, Math.PI * 2)
    g.stroke()
    g.strokeStyle = 'rgba(255,204,92,0.95)'
    g.lineWidth = 1.4
    g.stroke()
    g.beginPath()
    for (const [a, b] of [
      [-16, -11],
      [11, 16],
    ]) {
      g.moveTo(x + a!, y)
      g.lineTo(x + b!, y)
      g.moveTo(x, y + a!)
      g.lineTo(x, y + b!)
    }
    g.stroke()
    g.restore()
  }
  // a scale bar in the model's light years, top left of the open print
  const nice = [100, 200, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000]
  const k = size.h / v.span
  const len = nice.find((n) => n * k > 90) ?? 50_000
  const px = len * k
  const bx = 24
  // under the title, where nothing else is drawn
  const by = 96
  g.save()
  g.strokeStyle = 'rgba(226,240,238,0.6)'
  g.lineWidth = 1.2
  g.beginPath()
  g.moveTo(bx, by - 4)
  g.lineTo(bx, by)
  g.lineTo(bx + px, by)
  g.lineTo(bx + px, by - 4)
  g.stroke()
  g.fillStyle = 'rgba(226,240,238,0.7)'
  g.fillText(`${len.toLocaleString('en')} light years`, bx + px + 10, by - 1)
  g.restore()
}

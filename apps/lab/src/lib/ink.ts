// Ink: the look of the night prints the site is drawn in. Clouds are a warped noise field cut into
// flat bands, with a dark contour line at every step, the way an illustrator inks them; colour comes
// from two families of ink, a cold one (indigo, cobalt, azure, teal, foam) and a fire one (plum,
// violet, magenta, vermilion, gold). Values are linear, so the post chain's gamma lands them.
// Decoration only: none of this is physics.

export const GLSL_INK = `
vec3 lin(vec3 c){ return pow(c, vec3(2.2)); }
vec3 ramp5(float t, vec3 a, vec3 b, vec3 c, vec3 d, vec3 e){
  t = clamp(t, 0.0, 1.0) * 4.0;
  if (t < 1.0) return mix(a, b, t);
  if (t < 2.0) return mix(b, c, t - 1.0);
  if (t < 3.0) return mix(c, d, t - 2.0);
  return mix(d, e, t - 3.0);
}
vec3 coldInk(float t){ return lin(ramp5(t, vec3(0.04,0.05,0.17), vec3(0.1,0.15,0.5), vec3(0.16,0.33,0.86), vec3(0.18,0.72,0.84), vec3(0.74,0.96,0.94))); }
vec3 fireInk(float t){ return lin(ramp5(t, vec3(0.17,0.04,0.2), vec3(0.47,0.15,0.6), vec3(0.88,0.2,0.42), vec3(1.0,0.38,0.17), vec3(1.0,0.85,0.4))); }

// A domain-warped field for clouds, roughly 0 to 1.
float inkField(vec2 p, float t){
  vec2 q = vec2(fbm(p + vec2(0.0, t)), fbm(p + vec2(5.2, 1.3 - t)));
  return fbm(p + 2.3 * q + vec2(t * 0.5, 0.0));
}

// Shade a field value g as ink: flat bands from lo upward, a dark line at each step.
// Returns the colour and, in w, the coverage (0 outside the cloud, 1 inside), outline inked.
vec4 inkShade(float g, float lo, float bands, float hue){
  float x = (g - lo) * bands;
  float w = max(fwidth(x), 1e-3);
  float k = floor(x);
  float fr = fract(x);
  float line = 1.0 - smoothstep(0.0, w * 1.2, min(fr, 1.0 - fr));
  // finer pen lines between the steps, as the prints hatch their clouds
  float x2 = x * 3.0;
  float w2 = max(fwidth(x2), 1e-3);
  float f2 = fract(x2);
  float hatch = (1.0 - smoothstep(0.0, w2 * 0.9, min(f2, 1.0 - f2))) * smoothstep(3.0, 0.5, w2 * 3.0);
  float lv = clamp(k / bands * 2.0, 0.0, 1.0);
  vec3 col = mix(coldInk(0.1 + lv * 0.9), fireInk(0.12 + lv * 0.88), hue);
  col *= (1.0 - 0.75 * line) * (1.0 - 0.28 * hatch);
  float cover = smoothstep(-w, w, x);
  return vec4(col, cover);
}
`

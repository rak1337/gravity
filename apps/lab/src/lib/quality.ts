// Phones, tablets and low-core machines draw at most 1.5 device pixels per CSS pixel. The ray-traced
// and full-screen shader views cost in proportion to pixels, so this is the difference between a
// smooth lab and a stuttering one there; a desktop that keeps up is unchanged.
const nav = navigator as Navigator & { deviceMemory?: number }
export const LOW_END =
  (nav.hardwareConcurrency || 8) <= 4 ||
  (nav.deviceMemory || 8) <= 4 ||
  (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820)

/** Device pixel ratio to draw at: the screen's, no more than `cap`, and no more than 1.5 on a low-end device. */
export const dprCap = (cap = 2) => Math.min(window.devicePixelRatio || 1, cap, LOW_END ? 1.5 : cap)

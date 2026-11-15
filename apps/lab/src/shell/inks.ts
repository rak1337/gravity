// The colours of the sky, for canvas drawing. The same colours are CSS tokens in shell.css.
import type { Inks } from '../glyphs.ts'

export const INKS: Inks & { hot: readonly [number, number, number] } = {
  base: [0, 0, 0], // the dark between stars
  mid: [238, 240, 247], // starlight
  cool: [143, 184, 255], // a hot blue-white star
  warm: [255, 199, 107], // a sun
  hot: [255, 107, 139], // hydrogen red
}

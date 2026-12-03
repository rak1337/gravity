// The colours of the sky, for canvas drawing, taken from the night prints' inks (lib/ink2d.ts has
// the full set). The same colours are CSS tokens in shell.css.
import type { Inks } from '../glyphs.ts'
import { PRINT } from '../lib/ink2d.ts'

export const INKS: Inks & { hot: readonly [number, number, number] } = {
  base: [2, 4, 14], // the navy dark between stars
  mid: [226, 240, 238], // starlight, a little foam in it
  cool: PRINT.azure, // azure ink
  warm: PRINT.gold, // gold ink
  hot: PRINT.magenta, // magenta ink
}

// The colours of the sky, for canvas drawing, taken from the night prints' inks (lib/ink2d.ts has
// the full set). The same colours are CSS tokens in shell.css.
import { type Inks, css } from '../glyphs.ts'
import { PRINT, type Rgb } from '../lib/ink2d.ts'

export const INKS: Inks & { hot: readonly [number, number, number] } = {
  base: [2, 4, 14], // the navy dark between stars
  mid: [226, 240, 238], // starlight, a little foam in it
  cool: PRINT.azure, // azure ink
  warm: PRINT.gold, // gold ink
  hot: PRINT.magenta, // magenta ink
}

/** Canvas text with a dark halo, so it reads over a drawing. */
export function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, ink: Rgb = INKS.mid, a = 0.85) {
  g.lineWidth = 4
  g.strokeStyle = 'rgba(0,0,0,0.85)'
  g.strokeText(text, x, y)
  g.fillStyle = css(ink, a)
  g.fillText(text, x, y)
}

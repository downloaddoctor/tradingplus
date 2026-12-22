import { Bar, ChartType, Viewport, OverlaySpec, CandleStyle, ShadeSpec } from './scale'
import { WebGLRenderer } from './webgl/renderer'
import { Canvas2DRenderer } from './canvas2d/renderer'

export interface RenderOptions {
  type?: ChartType
  grid?: { x: number[]; y: number[] }
  background?: string
  gridColor?: string
  hideGridX?: boolean
  /** clear to alpha 0 so a layer below the canvas shows through */
  transparent?: boolean
  hideGridY?: boolean
  showVolume?: boolean
  candle?: CandleStyle
  overlays?: OverlaySpec[]
  /** bands drawn first (behind grid and candles); shadesRev must change whenever shades change */
  shades?: ShadeSpec[]
  shadesRev?: number
}

export class ChartRenderer {
  /** Which backend was successfully created — useful for diagnostics. */
  readonly backend: 'webgl2' | 'canvas2d'

  private gl?: WebGLRenderer
  private c2d?: Canvas2DRenderer

  constructor(canvas: HTMLCanvasElement) {
    try {
      // ?renderer=canvas2d forces the fallback path (used to test and benchmark it).
      if (new URLSearchParams(window.location.search).get('renderer') === 'canvas2d') {
        throw new Error('canvas2d forced')
      }
      this.gl = new WebGLRenderer(canvas)
      this.backend = 'webgl2'
    } catch {
      this.c2d = new Canvas2DRenderer(canvas)
      this.backend = 'canvas2d'
    }
  }

  render(bars: Bar[], viewport: Viewport, options: RenderOptions = {}) {
    if (this.gl) this.gl.render(bars, viewport, options)
    else this.c2d!.render(bars, viewport, options)
  }

  resize() {
    if (this.gl) this.gl.resize()
    else this.c2d!.resize()
  }

  destroy() {
    if (this.gl) this.gl.destroy()
    else this.c2d!.destroy()
  }
}

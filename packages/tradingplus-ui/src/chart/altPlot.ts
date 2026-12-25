import { COLOR } from '../state/tokens'
import { useStore, drawingId } from '../state/store'
import { realTime } from '@tradingplus/chart-engine'
import { getCrosshair } from './crosshairStore'

/** Alt+H = horizontal line at the crosshair price, Alt+V = vertical line at the crosshair time. Returns true when handled. */
export function altPlot(e: KeyboardEvent): boolean {
  if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return false
  if (e.code === 'KeyA') {
    e.preventDefault()
    const c0 = getCrosshair()
    if (c0) useStore.getState().addPriceAlert(c0.price)
    return true
  }
  const tool = e.code === 'KeyH' ? 'hline' : e.code === 'KeyV' ? 'vline' : null
  if (!tool) return false
  e.preventDefault()
  const c = getCrosshair()
  if (!c) return true
  useStore.getState().addDrawing({
    id: drawingId(),
    tool,
    points: [{ time: realTime(c.time), price: c.price }],
    color: COLOR.accent
  })
  return true
}

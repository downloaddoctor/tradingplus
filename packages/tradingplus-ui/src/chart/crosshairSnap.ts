import { fractionPrice } from '@tradingplus/chart-engine'
import type { Bar, Viewport } from '@tradingplus/chart-engine'

export interface CrosshairPoint {
  x: number
  y: number
  time: number
  price: number
}

/**
 * Maps a pointer position (px inside the canvas) to chart time/price. With `snap` on, the point is pulled to the
 * nearest bar open/high/low/close (weak: within 14px, strong: always) or to the next bar slot in the future area.
 */
export function snapCrosshair(
  vp: Viewport,
  width: number,
  height: number,
  px: number,
  py: number,
  list: Bar[],
  magnet: 'off' | 'weak' | 'strong',
  snap: boolean
): CrosshairPoint {
  let x = px
  let y = py
  const span = vp.right - vp.left || 1
  const aSpan = vp.top - vp.bottom || 1
  const toY = (p: number) => (1 - (p - vp.bottom) / aSpan) * height
  let time = vp.left + (x / width) * span
  let price = fractionPrice(vp, 1 - y / height)
  const lastB = list[list.length - 1]
  const stepB = list.length > 1 ? lastB.time - list[list.length - 2].time : 0
  if (snap && magnet !== 'off' && stepB > 0 && time > lastB.time + stepB / 2) {
    // future area: snap time to the next bar slots, price stays free
    const slot = lastB.time + Math.round((time - lastB.time) / stepB) * stepB
    const sx = ((slot - vp.left) / span) * width
    if (magnet === 'strong' || Math.abs(sx - x) <= 14) {
      time = slot
      x = sx
    }
  } else if (snap && magnet !== 'off' && list.length > 0) {
    let lo = 0
    let hi = list.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (list[mid].time < time) lo = mid + 1
      else hi = mid
    }
    if (lo > 0 && time - list[lo - 1].time < list[lo].time - time) lo--
    const b = list[lo]
    const bx = ((b.time - vp.left) / span) * width
    let bestPrice = b.close
    let bestDy = Infinity
    for (const pr of [b.open, b.high, b.low, b.close]) {
      const dy = Math.abs(toY(pr) - y)
      if (dy < bestDy) {
        bestDy = dy
        bestPrice = pr
      }
    }
    if (magnet === 'strong' || Math.hypot(bx - x, bestDy) <= 14) {
      time = b.time
      price = bestPrice
      x = bx
      y = toY(bestPrice)
    }
  }
  return { x, y, time, price }
}

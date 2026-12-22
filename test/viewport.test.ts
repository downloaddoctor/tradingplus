import { describe, expect, it } from 'vitest'
import {
  defaultViewport,
  panPriceViewport,
  panViewport,
  viewportForWindow,
  zoomPriceViewport,
  zoomViewport
} from '../packages/tradingplus-chart-engine/src/viewport'

const bars = [
  { time: 1, open: 10, high: 12, low: 8, close: 11, volume: 1 },
  { time: 2, open: 11, high: 15, low: 9, close: 14, volume: 1 },
  { time: 3, open: 14, high: 13, low: 7, close: 8, volume: 1 }
] as never

describe('viewport: fitting', () => {
  it('an empty series gets a unit viewport', () => {
    expect(defaultViewport([] as never)).toEqual({ left: 0, right: 1, top: 1, bottom: 0 })
  })
  it('the fitted window covers every candle with padding', () => {
    const vp = viewportForWindow(bars, 1, 3)
    expect(vp.left).toBe(1)
    expect(vp.right).toBe(3)
    expect(vp.top).toBeGreaterThan(15)
    expect(vp.bottom).toBeLessThan(7)
    expect(vp.bottom).toBeGreaterThanOrEqual(0.01)
  })
  it('the default viewport spans the first to the last bar', () => {
    const vp = defaultViewport(bars)
    expect(vp.left).toBe(1)
    expect(vp.right).toBe(3)
  })
})

describe('viewport: panning', () => {
  it('pans time without touching price', () => {
    expect(panViewport({ left: 0, right: 10, top: 5, bottom: 1 }, 3)).toEqual({
      left: 3,
      right: 13,
      top: 5,
      bottom: 1
    })
  })
  it('pans price, and never below zero', () => {
    const vp = { left: 0, right: 10, top: 15, bottom: 5 }
    expect(panPriceViewport(vp, 2)).toEqual({ ...vp, top: 17, bottom: 7 })
    expect(panPriceViewport(vp, -10)).toEqual({ ...vp, top: 10, bottom: 0 })
  })
})

describe('viewport: zooming', () => {
  it('zooms price around the anchor', () => {
    const z = zoomPriceViewport({ left: 0, right: 1, top: 110, bottom: 100 }, 105, 0.5)
    expect(z.bottom).toBeCloseTo(102.5)
    expect(z.top).toBeCloseTo(107.5)
  })
  it('zooms time around the anchor', () => {
    const out = zoomViewport({ left: 0, right: 1000, top: 1, bottom: 0 }, 500, 2)
    expect(out.left).toBeCloseTo(-500)
    expect(out.right).toBeCloseTo(1500)
  })
  it('never zooms in to a span narrower than 600 seconds at once', () => {
    const z = zoomViewport({ left: 0, right: 1000, top: 1, bottom: 0 }, 500, 0.1)
    expect(z.right - z.left).toBeCloseTo(600)
  })
})

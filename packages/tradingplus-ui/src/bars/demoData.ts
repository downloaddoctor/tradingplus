import type { Bar } from '@tradingplus/data-adapters'

// Offline fallback: 5000 synthetic 1m candles ending at the current minute, plus a tick function that keeps the last
// candle moving and opens a new one at each wall-clock minute, so the chart behaves like a live feed.
export const DEMO_NAME = 'DEMO'
const STEP = 60

function rng(seed: number): () => number {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
}

export function demoBars(count = 100000, now = Date.now()): Bar[] {
  const end = Math.floor(now / 1000 / STEP) * STEP
  const r = rng(20260611)
  const bars: Bar[] = []
  let price = 45000
  for (let i = 0; i < count; i++) {
    const open = price
    const close = open + (r() - 0.5) * open * 0.0016
    const high = Math.max(open, close) + r() * open * 0.0006
    const low = Math.min(open, close) - r() * open * 0.0006
    bars.push({
      time: end - (count - 1 - i) * STEP,
      open,
      high,
      low,
      close,
      volume: 5 + r() * 50
    })
    price = close
  }
  return bars
}

export function demoTick(bars: Bar[], now = Date.now()): Bar[] {
  const last = bars[bars.length - 1]
  if (!last) return bars
  const t = Math.floor(now / 1000 / STEP) * STEP
  const px = last.close + (Math.random() - 0.5) * last.close * 0.0004
  if (t > last.time) {
    const bar: Bar = {
      time: t,
      open: last.close,
      high: Math.max(last.close, px),
      low: Math.min(last.close, px),
      close: px,
      volume: Math.random() * 5
    }
    return [...bars, bar]
  }
  const upd: Bar = {
    ...last,
    close: px,
    high: Math.max(last.high, px),
    low: Math.min(last.low, px),
    volume: (last.volume ?? 0) + Math.random() * 2
  }
  return [...bars.slice(0, -1), upd]
}

import { Bar } from './scale'

export interface SeriesPoint {
  time: number
  value: number
}

/** Simple moving average of close prices. Returns points starting at index period-1. */
export function sma(bars: Bar[], period: number): SeriesPoint[] {
  const out: SeriesPoint[] = []
  if (period <= 0 || bars.length < period) return out
  let sum = 0
  for (let i = 0; i < bars.length; i++) {
    sum += bars[i].close
    if (i >= period) sum -= bars[i - period].close
    if (i >= period - 1) out.push({ time: bars[i].time, value: sum / period })
  }
  return out
}

/** Exponential moving average of close prices (seed = SMA of first period). */
export function ema(bars: Bar[], period: number): SeriesPoint[] {
  const out: SeriesPoint[] = []
  if (period <= 0 || bars.length < period) return out
  const k = 2 / (period + 1)
  let prev = 0
  for (let i = 0; i < period; i++) prev += bars[i].close
  prev /= period
  out.push({ time: bars[period - 1].time, value: prev })
  for (let i = period; i < bars.length; i++) {
    prev = bars[i].close * k + prev * (1 - k)
    out.push({ time: bars[i].time, value: prev })
  }
  return out
}

/** Relative Strength Index (Wilder smoothing). */
export function rsi(bars: Bar[], period = 14): SeriesPoint[] {
  const out: SeriesPoint[] = []
  if (period <= 0 || bars.length <= period) return out
  let avgGain = 0
  let avgLoss = 0
  for (let i = 1; i <= period; i++) {
    const ch = bars[i].close - bars[i - 1].close
    if (ch >= 0) avgGain += ch
    else avgLoss -= ch
  }
  avgGain /= period
  avgLoss /= period
  out.push({
    time: bars[period].time,
    value: avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss)
  })
  for (let i = period + 1; i < bars.length; i++) {
    const ch = bars[i].close - bars[i - 1].close
    const gain = ch > 0 ? ch : 0
    const loss = ch < 0 ? -ch : 0
    avgGain = (avgGain * (period - 1) + gain) / period
    avgLoss = (avgLoss * (period - 1) + loss) / period
    out.push({
      time: bars[i].time,
      value: avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss)
    })
  }
  return out
}

export interface MacdResult {
  macd: SeriesPoint[]
  signal: SeriesPoint[]
  histogram: SeriesPoint[]
}

/** MACD: EMA(fast) - EMA(slow), signal = EMA of the MACD line. */
export function macd(bars: Bar[], fast = 12, slow = 26, signal = 9): MacdResult {
  const eFast = ema(bars, fast)
  const eSlow = ema(bars, slow)

  // Align by timestamp: the two EMAs have different warm-up lengths, so
  // index-wise subtraction would compare different bars.
  const slowByTime = new Map(eSlow.map((p) => [p.time, p.value]))
  const macdLine: SeriesPoint[] = []
  for (const p of eFast) {
    const sv = slowByTime.get(p.time)
    if (sv !== undefined) macdLine.push({ time: p.time, value: p.value - sv })
  }

  const signalLine: SeriesPoint[] = []
  if (macdLine.length >= signal) {
    let prev = 0
    for (let i = 0; i < signal; i++) prev += macdLine[i].value
    prev /= signal
    signalLine.push({ time: macdLine[signal - 1].time, value: prev })
    const k = 2 / (signal + 1)
    for (let i = signal; i < macdLine.length; i++) {
      prev = macdLine[i].value * k + prev * (1 - k)
      signalLine.push({ time: macdLine[i].time, value: prev })
    }
  }

  const histByTime = new Map(signalLine.map((p) => [p.time, p.value]))
  const histogram: SeriesPoint[] = []
  for (const p of macdLine) {
    const sv = histByTime.get(p.time)
    if (sv !== undefined) histogram.push({ time: p.time, value: p.value - sv })
  }

  return { macd: macdLine, signal: signalLine, histogram }
}

export interface BollingerResult {
  upper: SeriesPoint[]
  middle: SeriesPoint[]
  lower: SeriesPoint[]
}

/** Bollinger Bands: SMA ± mult × population standard deviation. */
export function bollinger(bars: Bar[], period = 20, mult = 2): BollingerResult {
  const upper: SeriesPoint[] = []
  const middle: SeriesPoint[] = []
  const lower: SeriesPoint[] = []
  if (period <= 0 || bars.length < period) return { upper, middle, lower }
  for (let i = period - 1; i < bars.length; i++) {
    let sum = 0
    for (let j = i - period + 1; j <= i; j++) sum += bars[j].close
    const avg = sum / period
    let variance = 0
    for (let j = i - period + 1; j <= i; j++) {
      const d = bars[j].close - avg
      variance += d * d
    }
    const sd = Math.sqrt(variance / period)
    const t = bars[i].time
    middle.push({ time: t, value: avg })
    upper.push({ time: t, value: avg + mult * sd })
    lower.push({ time: t, value: avg - mult * sd })
  }
  return { upper, middle, lower }
}

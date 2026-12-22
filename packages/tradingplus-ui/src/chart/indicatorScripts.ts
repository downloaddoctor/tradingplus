import type { IndicatorType } from '../state/store'

/** Script opened in the editor by the Demo layout: three plots plus crossover markers (triangle, diamond, circle). */
export const DEMO_SCRIPT = {
  title: 'Demo: crossover markers',
  source: [
    '//@version=6',
    "indicator('Demo: crossover markers', overlay=true)",
    '// plots',
    'fast = ta.sma(close, 5)',
    'slow = ta.sma(close, 20)',
    'trend = ta.ema(close, 50)',
    "plot(fast, 'fast', color.yellow)",
    "plot(slow, 'slow', color.aqua)",
    "plot(trend, 'trend', color.orange, 2)",
    '// triangles: fast crosses slow',
    'plotshape(ta.crossover(fast, slow), color=color.lime, location=location.belowbar, style=shape.triangleup, size=size.small)',
    'plotshape(ta.crossunder(fast, slow), color=color.red, location=location.abovebar, style=shape.triangledown, size=size.small)',
    '// diamonds: close crosses trend',
    'plotshape(ta.crossover(close, trend), color=color.aqua, location=location.belowbar, style=shape.diamond, size=size.small)',
    'plotshape(ta.crossunder(close, trend), color=color.orange, location=location.abovebar, style=shape.diamond, size=size.small)',
    '// circles: fast crosses trend',
    'plotshape(ta.crossover(fast, trend), color=color.yellow, location=location.belowbar, style=shape.circle, size=size.tiny)',
    'plotshape(ta.crossunder(fast, trend), color=color.purple, location=location.abovebar, style=shape.circle, size=size.tiny)',
    ''
  ].join('\n')
}

/** Default PlusScript sources for the stock indicators; they are added as ordinary script indicators. */
export const DEFAULT_SCRIPTS: Partial<Record<IndicatorType, { title: string; source: string }>> = {
  sma: {
    title: 'SMA',
    source: [
      '//@version=6',
      "indicator('SMA', overlay=true)",
      "len = input.int('length', 20)",
      "plot(ta.sma(close, len), 'SMA', color.yellow)",
      ''
    ].join('\n')
  },
  ema: {
    title: 'EMA',
    source: [
      '//@version=6',
      "indicator('EMA', overlay=true)",
      "len = input.int('length', 20)",
      "plot(ta.ema(close, len), 'EMA', color.lime)",
      ''
    ].join('\n')
  },
  rsi: {
    title: 'RSI',
    source: [
      '//@version=6',
      "indicator('RSI', overlay=false)",
      "len = input.int('length', 14)",
      "plot(ta.rsi(close, len), 'RSI', color.purple)",
      ''
    ].join('\n')
  },
  macd: {
    title: 'MACD',
    source: [
      '//@version=6',
      "indicator('MACD', overlay=false)",
      "fast = input.int('fast', 12)",
      "slow = input.int('slow', 26)",
      "sig = input.int('signal', 9)",
      "plot(ta.macd.line(close, fast, slow, sig), 'macd', color.blue)",
      "plot(ta.macd.signal(close, fast, slow, sig), 'signal', color.orange)",
      "plot(ta.macd.hist(close, fast, slow, sig), 'hist', color.gray, 1, plot.style_histogram)",
      ''
    ].join('\n')
  },
  bollinger: {
    title: 'Bollinger Bands',
    source: [
      '//@version=6',
      "indicator('Bollinger Bands', overlay=true)",
      "len = input.int('length', 20)",
      "mult = input.float('mult', 2)",
      "plot(ta.bbands.upper(close, len, mult), 'upper', color.red)",
      "plot(ta.bbands.basis(close, len, mult), 'basis', color.blue)",
      "plot(ta.bbands.lower(close, len, mult), 'lower', color.green)",
      ''
    ].join('\n')
  }
}

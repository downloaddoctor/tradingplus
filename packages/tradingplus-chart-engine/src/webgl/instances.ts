import type { Bar } from '../scale'

export const INST_F = 7
export const INST_STRIDE = INST_F * 4

export interface InstCache {
  buf: WebGLBuffer
  cpu: Float32Array
  cap: number
  n: number
  t0: number
  pBase: number
  byPrev: boolean
  hash: number
  lt: number
  lo: number
  lh: number
  ll: number
  lc: number
}

export interface InstProg {
  prog: WebGLProgram
  vao: WebGLVertexArrayObject
  uL: WebGLUniformLocation
  uSpan: WebGLUniformLocation
  uView: WebGLUniformLocation
  uBot: WebGLUniformLocation
  uPSpan: WebGLUniformLocation
  uBodyW: WebGLUniformLocation
  uMode: WebGLUniformLocation
  uCol: WebGLUniformLocation
}

// Strided fingerprint of the first m bars (<= 64 samples): detects replaced/prepended data cheaply.
export function instPrefixHash(bars: Bar[], m: number): number {
  if (m <= 0) return 0
  let h = m
  const step = Math.max(1, Math.floor(m / 64))
  for (let i = 0; i < m; i += step) {
    const b = bars[i]
    h = (h * 31 + b.close * 1009 + b.high * 7 + b.time) % 1e12
  }
  const l = bars[m - 1]
  return (h * 31 + l.close * 1009 + l.time) % 1e12
}

export function fillInst(
  a: Float32Array,
  bars: Bar[],
  from: number,
  to: number,
  t0: number,
  pBase: number,
  byPrev: boolean
): void {
  for (let i = from; i < to; i++) {
    const b = bars[i]
    const t = b.time - t0
    const hi = Math.floor(t / 65536) * 65536
    const o = i * INST_F
    a[o] = hi
    a[o + 1] = t - hi
    a[o + 2] = b.open - pBase
    a[o + 3] = b.high - pBase
    a[o + 4] = b.low - pBase
    a[o + 5] = b.close - pBase
    a[o + 6] = (byPrev && i > 0 ? b.close >= bars[i - 1].close : b.close >= b.open) ? 1 : 0
  }
}

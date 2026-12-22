// Recursive averages shared by the ta.* builtins. Module level, so callTA allocates no closures per bar.

// Wilder / RMA of src starting at index from: seeded with the SMA of the first len values.
export function rmaAt(
  src: number[],
  out: number[],
  from: number,
  cur: number,
  len: number
): number {
  const n = cur - from + 1
  if (n < len) return (out[cur] = NaN)
  if (n === len) {
    let s = 0
    for (let k = from; k <= cur; k++) s += src[k]
    return (out[cur] = s / len)
  }
  return (out[cur] = (out[cur - 1] * (len - 1) + src[cur]) / len)
}

// EMA of src starting at index from: seeded with an SMA, re-seeded while the previous value is na.
export function emaAt(
  src: number[],
  out: number[],
  period: number,
  from: number,
  cur: number
): number {
  const n = cur - from + 1
  if (n < period) return (out[cur] = NaN)
  if (n === period || Number.isNaN(out[cur - 1])) {
    let s = 0
    for (let k = cur - period + 1; k <= cur; k++) s += src[k]
    return (out[cur] = s / period)
  }
  const a = 2 / (period + 1)
  return (out[cur] = src[cur] * a + out[cur - 1] * (1 - a))
}

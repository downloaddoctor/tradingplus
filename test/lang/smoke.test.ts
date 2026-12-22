import { describe, expect, it } from 'vitest'
import { execute } from '../../packages/plusscript-lang/src/index'

// NaN gaps in a series serialize as null, so compare through JSON
const j = (x: unknown) => JSON.parse(JSON.stringify(x))

const bars = (
  close: number[],
  extra: Partial<Record<'open' | 'high' | 'low' | 'volume', number[]>> = {}
) => ({
  time: close.map((_, i) => i + 1),
  open: extra.open ?? close.map(() => 1),
  high: extra.high ?? close.map(() => 1),
  low: extra.low ?? close.map(() => 1),
  close,
  volume: extra.volume ?? close.map(() => 1)
})

describe('smoke: control flow and values', () => {
  it('a for loop accumulates', () => {
    const src = 'var sum = 0\nfor i = 1 to 5 {\n    sum = sum + i\n    plot(sum)\n}\n'
    expect(j(execute(src).plots)).toEqual([1, 3, 6, 10, 15])
  })
  it('bars() and close(i) read the data', () => {
    const r = execute('for i = 0 to bars() - 1\n    plot(close(i))\n', {
      time: [1700000000, 1700000060, 1700000120],
      open: [1, 2, 3],
      high: [2, 3, 4],
      low: [0.5, 1.5, 2.5],
      close: [10, 20, 30],
      volume: [100, 200, 300]
    })
    expect(j(r.plots)).toEqual([10, 20, 30])
  })
  it('while with continue and break, negation, max, abs and pow', () => {
    const src = `var n = 0
var evens = 0
while n < 10 {
    n = n + 1
    if n % 2 == 1 { continue }
    if n > 8 { break }
    evens = evens + 1
}
if !(evens == 4) { plot(-1) } else { plot(max(abs(-3), pow(2, 3))) }
`
    expect(j(execute(src).plots)).toEqual([8])
  })
  it('functions, recursion and arrays', () => {
    const fns =
      'fn sq(x) { return x * x }\nfn fact(n) {\n    if n <= 1 { return 1 }\n    return n * fact(n - 1)\n}\nplot(sq(4))\nplot(fact(5))\n'
    expect(j(execute(fns).plots)).toEqual([16, 120])
    const arr = 'var a = [3, 1, 2]\npush(a, 10)\na[1] = 7\nplot(len(a))\nplot(a[1] + a[3])\n'
    expect(j(execute(arr).plots)).toEqual([4, 17])
  })
  it('compound assignment on variables and array elements', () => {
    const src =
      'var x = 1\nx += 2\nx *= 3\nx -= 1\nx /= 2\nplot(x)\nvar a = [1, 2]\na[0] += 10\nplot(a[0])\n'
    const r = execute(src)
    expect(j(r.plots)).toEqual([4, 11])
    expect(j(r.series[1].values)).toEqual([11])
  })
  it('ternary expressions', () => {
    const r = execute('var x = 5\nx := x > 3 ? 10 : 20\nplot(x)\nplot(x < 3 ? 1 : 2)\n')
    expect(j(r.plots)).toEqual([10, 2])
  })
  it('input.int and hline', () => {
    const r = execute('var p = input.int("len", 3)\nhline(5)\nplot(p)\n')
    expect(j(r.plots)).toEqual([3])
    expect(j(r.hlines)).toEqual([5])
  })
})

describe('smoke: indentation and multi-line conditions', () => {
  const flags = `flag_selected_show = true
flag_c_show = false
flag_e_show = true
flag_ce_show = false
`
  const nested = `    if ("A" == "A" and not flag_c_show) or
         ("A" == "B" and not flag_e_show) or
         ("A" == "C" and not flag_ce_show)
        total += 1
`
  it('a condition broken over lines inside an indented if', () => {
    const src = 'var total = 0\n' + flags + 'if (flag_selected_show)\n' + nested + 'plot(total)\n'
    expect(j(execute(src).plots)).toEqual([1])
  })
  it('a multi-line condition that is false', () => {
    const src = `var total = 0
flag_c_show = false
flag_e_show = true
flag_ce_show = false
if (false and not flag_c_show) or
     (false and not flag_e_show) or
     (false and not flag_ce_show)
    total += 1
plot(total)
`
    expect(j(execute(src).plots)).toEqual([0])
  })
  it('else if at the same indent as its if, taking either branch', () => {
    const tail = 'else if flag_selected_show\n' + nested + 'plot(total)\n'
    const first =
      flags +
      'var total = 0\nif (flag_selected_show == flag_selected_show)\n    total := 1\n' +
      tail
    const second =
      flags + 'var total = 0\nif (flag_selected_show == false)\n    total := 1\n' + tail
    expect(j(execute(first).plots)).toEqual([1])
    expect(j(execute(second).plots)).toEqual([1])
  })
})

describe('smoke: bar mode', () => {
  it('ta.sma and ta.highest leave NaN before the window fills', () => {
    const r = execute('plot(ta.sma(close, 2))\nplot(ta.highest(high, 3))\n', {
      time: [1, 2, 3],
      open: [1, 1, 1],
      high: [5, 9, 7],
      low: [1, 2, 0],
      close: [10, 20, 30],
      volume: [1, 1, 1]
    })
    expect(j(r.series.map((s) => s.values))).toEqual([
      [null, 15, 25],
      [null, null, 9]
    ])
  })
  it('var state and close[1] per bar', () => {
    const r = execute(
      'var total = 0\ntotal := total + close\nplot(close - close[1])\nplot(total)\n',
      bars([10, 20, 35])
    )
    expect(j(r.series.map((s) => s.values))).toEqual([
      [null, 10, 15],
      [10, 30, 65]
    ])
  })
  it('plot titles, colors and history', () => {
    const r = execute("plot(close, 'px', color.red)\nplot(close[1], 'prev')\n", bars([5, 6]))
    expect(r.series.length).toBe(2)
    expect(r.series[0].title).toBe('px')
    expect(r.series[0].color).toBe('#f23645')
    expect(j(r.series[0].values)).toEqual([5, 6])
    expect(j(r.series[1].values)).toEqual([null, 5])
  })
  it('barstate flags differ between history and live', () => {
    const src =
      "plot(barstate.isfirst ? 1 : 0)\nplot(barstate.islast ? 1 : 0, 'last')\nplot(barstate.isconfirmed ? 1 : 0, 'conf')\n"
    const data = bars([1, 2, 3])
    const hist = execute(src, data)
    const live = execute(src, data, { live: true })
    expect(j(hist.series[0].values)).toEqual([1, 0, 0])
    expect(j(hist.series[1].values)).toEqual([0, 0, 1])
    expect(j(hist.series[2].values)).toEqual([1, 1, 1])
    expect(j(live.series[2].values)).toEqual([1, 1, 0])
  })
})

describe('smoke: library extras', () => {
  it('str.split, replace, substring and contains', () => {
    const src = `a = str.split('x,y,z', ',')
plot(len(a))
plot(str.length(a[1]))
plot(str.length(str.replace('aaa', 'a', 'b')))
plot(str.length(str.substring('Hello World', 0, 5)))
plot(str.contains(str.substring('Hello World', 0, 5), 'Hell') ? 1 : 0)
`
    expect(j(execute(src).plots)).toEqual([3, 1, 3, 5, 1])
  })
  it('dmi, kc, hma, swma, tsi and sar each produce one value per bar', () => {
    const src = `[plus, minus, adx] = ta.dmi(14)
[basis, upper, lower] = ta.kc(close, 5, 2)
plot(plus)
plot(minus)
plot(adx)
plot(basis)
plot(upper)
plot(lower)
plot(ta.hma(close, 4))
plot(ta.swma(close))
plot(ta.tsi(close, 3, 6))
plot(ta.sar(0.02, 0.02, 0.2))
`
    const r = execute(src, {
      time: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
      open: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
      high: [2, 3, 2, 4, 3, 5, 4, 6, 5, 7],
      low: [0, 1, 0, 2, 1, 3, 2, 4, 3, 5],
      close: [10, 20, 30, 40, 50, 60, 70, 80, 90, 100],
      volume: [100, 100, 100, 100, 100, 100, 100, 100, 100, 100]
    })
    expect(r.series.length).toBe(10)
    for (const s of r.series) expect(s.values.length).toBe(10)
  })
})

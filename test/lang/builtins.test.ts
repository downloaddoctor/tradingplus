import { describe, expect, it } from 'vitest'
import { execute } from '../../packages/plusscript-lang/src/index'

const NL = String.fromCharCode(10)
const lines = (...l: string[]) => l.join(NL) + NL

const mk = (close: number[]) => ({
  time: close.map((_, i) => 1700000000 + i * 60),
  open: close.map((c) => c - 0.5),
  high: close.map((c) => c + 1),
  low: close.map((c) => c - 1),
  close,
  volume: close.map(() => 1)
})
const D = mk([1, 2, 3, 4, 5, 6])
const first = (src: string, data = D) => execute(src, data).series[0].values
const last = (src: string, data = D) => {
  const v = first(src, data)
  return v[v.length - 1]
}

describe('builtins: math', () => {
  it.each([
    ['abs(-3)', 3],
    ['sqrt(16)', 4],
    ['floor(2.7)', 2],
    ['ceil(2.1)', 3],
    ['round(2.6)', 3],
    ['min(2, 5)', 2],
    ['max(2, 5)', 5],
    ['pow(2, 10)', 1024],
    ['sign(-7)', -1],
    ['sign(0)', 0],
    ['sign(9)', 1],
    ['exp(0)', 1],
    ['math.log(1)', 0],
    ['math.abs(-2)', 2],
    ['sin(0)', 0],
    ['cos(0)', 1],
    ['tan(0)', 0],
    ['atan(0)', 0]
  ])('plot(%s) gives %d', (expr, want) => {
    expect(execute('plot(' + expr + ')').plots[0]).toBeCloseTo(want, 9)
  })
  it('converts with int and float', () => {
    expect(execute('plot(int(3.9))').plots[0]).toBe(3)
    expect(execute('plot(float(2))').plots[0]).toBe(2)
  })
})

describe('builtins: na and nz', () => {
  it('nz replaces na with zero', () => {
    expect(first('plot(nz(close[1]))')).toEqual([0, 1, 2, 3, 4, 5])
  })
  it('nz keeps a real value', () => {
    expect(last('plot(nz(close))')).toBe(6)
  })
  it('na leaves a gap', () => {
    expect(first('plot(na)')[0]).toBeNaN()
  })
  it('na() detects a missing value', () => {
    expect(first('plot(na(close[1]) ? 1 : 0)')).toEqual([1, 0, 0, 0, 0, 0])
  })
})

describe('builtins: strings', () => {
  it.each([
    ["str.length('hello')", 5],
    ["str.length(str.upper('ab'))", 2],
    ["str.contains('hello', 'ell') ? 1 : 0", 1],
    ["str.contains('hello', 'xyz') ? 1 : 0", 0],
    ["str.length(str.replace('aaa', 'a', 'bb'))", 6],
    ["str.length(str.substring('Hello World', 0, 5))", 5],
    ["str.tonumber('42')", 42],
    ['str.length(str.tostring(123))', 3],
    ["len(str.split('a,b,c', ','))", 3]
  ])('plot(%s) gives %d', (expr, want) => {
    expect(execute('plot(' + expr + ')').plots[0]).toBe(want)
  })
  it('lowercases and compares', () => {
    expect(execute("plot(str.lower('AB') == 'ab' ? 1 : 0)").plots[0]).toBe(1)
  })
  it('concatenates with plus', () => {
    expect(execute("plot(str.length('ab' + 'cd'))").plots[0]).toBe(4)
  })
})

describe('builtins: arrays', () => {
  const arr = (...body: string[]) => lines('a = array.new_float(0)', ...body)
  it('push and size', () => {
    expect(
      execute(arr('array.push(a, 1)', 'array.push(a, 2)', 'plot(array.size(a))')).plots
    ).toEqual([2])
  })
  it('get and set', () => {
    const src = arr('array.push(a, 5)', 'array.set(a, 0, 9)', 'plot(array.get(a, 0))')
    expect(execute(src).plots).toEqual([9])
  })
  it('first, last and pop', () => {
    const src = arr(
      'array.push(a, 1)',
      'array.push(a, 2)',
      'array.push(a, 3)',
      'plot(array.first(a))',
      'plot(array.last(a))',
      'plot(array.pop(a))',
      'plot(array.size(a))'
    )
    expect(execute(src).plots).toEqual([1, 3, 3, 2])
  })
  it('shift and unshift', () => {
    const src = arr(
      'array.push(a, 1)',
      'array.push(a, 2)',
      'array.unshift(a, 0)',
      'plot(array.first(a))',
      'array.shift(a)',
      'plot(array.first(a))'
    )
    expect(execute(src).plots).toEqual([0, 1])
  })
  it('sum, avg, min and max', () => {
    const src = arr(
      'array.push(a, 2)',
      'array.push(a, 4)',
      'array.push(a, 9)',
      'plot(array.sum(a))',
      'plot(array.avg(a))',
      'plot(array.min(a))',
      'plot(array.max(a))'
    )
    expect(execute(src).plots).toEqual([15, 5, 2, 9])
  })
  it('includes and indexof', () => {
    const src = arr(
      'array.push(a, 7)',
      'array.push(a, 8)',
      'plot(array.includes(a, 8) ? 1 : 0)',
      'plot(array.indexof(a, 8))'
    )
    expect(execute(src).plots).toEqual([1, 1])
  })
  it('remove, insert and clear', () => {
    const src = arr(
      'array.push(a, 1)',
      'array.push(a, 2)',
      'array.insert(a, 1, 9)',
      'plot(array.get(a, 1))',
      'array.remove(a, 1)',
      'plot(array.size(a))',
      'array.clear(a)',
      'plot(array.size(a))'
    )
    expect(execute(src).plots).toEqual([9, 2, 0])
  })
  it('reverse and copy do not alias', () => {
    const src = arr(
      'array.push(a, 1)',
      'array.push(a, 2)',
      'b = array.copy(a)',
      'array.reverse(b)',
      'plot(array.first(a))',
      'plot(array.first(b))'
    )
    expect(execute(src).plots).toEqual([1, 2])
  })
  it('literal and element assignment', () => {
    expect(execute(lines('a = [1, 2, 3]', 'a[1] = 7', 'plot(a[1])', 'plot(len(a))')).plots).toEqual(
      [7, 3]
    )
  })
  it('rolling window with shift', () => {
    const src = lines(
      'var a = array.new_float(0)',
      'array.push(a, close)',
      'if array.size(a) > 3',
      '  array.shift(a)',
      'plot(array.avg(a))'
    )
    expect(last(src)).toBeCloseTo(5, 9)
  })
})

describe('builtins: colors', () => {
  it('color.rgb and channel accessors round trip', () => {
    const src = lines(
      'c = color.rgb(10, 20, 30)',
      'plot(color.r(c))',
      'plot(color.g(c))',
      'plot(color.b(c))'
    )
    expect(execute(src).plots).toEqual([10, 20, 30])
  })
  it('colors a plot with a named color', () => {
    expect(execute('plot(close, color=color.red)', D).series[0].color).toMatch(/^#/)
  })
  it('accepts a hex color', () => {
    expect(execute('plot(close, color=#ff0000)', D).series[0].color.toLowerCase()).toContain(
      'ff0000'
    )
  })
})

describe('builtins: plot options', () => {
  it('sets the title', () => {
    expect(execute("plot(close, 'my title')", D).series[0].title).toBe('my title')
  })
  it('sets the width', () => {
    expect(execute('plot(close, linewidth=3)', D).series[0].width).toBe(3)
  })
  it('creates one series per plot call', () => {
    expect(execute(lines('plot(close)', 'plot(open)', 'plot(high)'), D).series).toHaveLength(3)
  })
  it('offsets a plot', () => {
    const v = execute('plot(close, offset=1)', D).series[0].values
    expect(v[1]).toBe(1)
  })
  it('records a plot style', () => {
    expect(execute('plot(close, style=plot.style_histogram)', D).series[0].style).toBeDefined()
  })
})

describe('builtins: inputs', () => {
  it('registers an int input with its default', () => {
    const r = execute("plot(input.int('length', 20))", D)
    expect(r.inputs[0]).toMatchObject({ name: 'length', kind: 'int', def: 20 })
    expect(r.plots[0]).toBe(20)
  })
  it('registers a float input', () => {
    const r = execute("plot(input.float('mult', 2.5))", D)
    expect(r.inputs[0]).toMatchObject({ name: 'mult', kind: 'float', def: 2.5 })
  })
  it('registers a bool input', () => {
    const r = execute("plot(input.bool(true, 'Show') ? 1 : 0)", D)
    expect(r.inputs[0].kind).toBe('bool')
    expect(r.plots[0]).toBe(1)
  })
  it('applies an override', () => {
    const r = execute("plot(input.int('length', 20))", D, { inputs: { length: 7 } })
    expect(r.plots[0]).toBe(7)
  })
  it('drives an indicator length', () => {
    const v = execute("plot(ta.sma(close, input.int('n', 2)))", D).series[0].values
    expect(v[1]).toBeCloseTo(1.5, 9)
  })
})

describe('builtins: functions', () => {
  it('uses default parameters', () => {
    const src = lines('f(a, b = 5, c = 2) =>', '    a + b + c', 'plot(f(1))')
    expect(execute(src).plots).toEqual([8])
  })
  it('overrides defaults by position', () => {
    const src = lines('f(a, b = 5, c = 2) =>', '    a + b + c', 'plot(f(1, 2))')
    expect(execute(src).plots).toEqual([5])
  })
  it('overrides defaults by name', () => {
    const src = lines('f(a, b = 5, c = 2) =>', '    a + b + c', 'plot(f(1, c = 10))')
    expect(execute(src).plots).toEqual([16])
  })
})

describe('builtins: fills, backgrounds and signals', () => {
  it('fill links two plot handles', () => {
    const src = lines(
      'h1 = plot(close, title=' + "'a'" + ')',
      'h2 = plot(open, title=' + "'b'" + ')',
      'fill(h1, h2, color=color.new(color.blue, 80))'
    )
    const r = execute(src, D)
    expect(r.fills).toHaveLength(1)
    expect(r.fills[0]).toMatchObject({ a: 0, b: 1 })
  })
  it('bgcolor records the bars where the condition holds', () => {
    const r = execute('bgcolor(close > 3, color.green)', D)
    expect(r.bgcolors.map((b) => b.bar)).toEqual([3, 4, 5])
  })
  it('alertcondition records each hit', () => {
    const r = execute("alertcondition(close > 4, 'big')", D)
    expect(r.alerts.map((a) => a.bar)).toEqual([4, 5])
    expect(r.alerts[0].title).toBe('big')
  })
  it('plotshape marks the bars where the condition holds', () => {
    const r = execute(
      'plotshape(close > 4, color=color.lime, location=location.belowbar, style=shape.triangleup)',
      D
    )
    expect(r.shapes.map((s) => s.bar)).toEqual([4, 5])
    expect(r.shapes[0].shape).toContain('triangleup')
  })
})

describe('builtins: drawing objects', () => {
  it('creates a box and a line', () => {
    const src = lines(
      'if bar_index == 2',
      '  box.new(left = bar_index, top = high, right = bar_index + 2, bottom = low)',
      '  line.new(bar_index, close, bar_index + 2, close)'
    )
    const r = execute(src, D)
    expect(r.draws.length).toBeGreaterThanOrEqual(2)
  })
  it('updates a line through a setter', () => {
    const src = lines(
      'var line l = na',
      'if bar_index == 1',
      '  l := line.new(bar_index, close, bar_index + 1, close)',
      'if not na(l)',
      '  l.set_x2(bar_index + 3)'
    )
    expect(() => execute(src, D)).not.toThrow()
  })
})

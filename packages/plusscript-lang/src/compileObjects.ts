import type { Expr } from './ast'
import type { CallExpr, CompileExpr, Emit } from './compilerTypes'

// Drawing and object calls (points, polyline, label, box, line, table, setters). Returns false for other calls.
export function compileObjects(e: CallExpr, emit: Emit, compileExpr: CompileExpr): boolean {
  if (e.callee === 'chart.point.from_index') {
    if (e.args.length !== 2) throw new Error('chart.point.from_index(x, y) takes 2 arguments')
    e.args.forEach(compileExpr)
    emit('NEWOBJ', 'x,y')
    return true
  }
  if (e.callee === 'polyline.new') {
    const order = ['points', 'curved', 'closed', 'xloc', 'line_color', 'fill_color']
    const keep = ['points', 'closed', 'line_color', 'fill_color']
    const given: Record<string, Expr> = {}
    e.args.forEach((a, i) => {
      if (i < order.length) given[order[i]] = a
    })
    for (const [k, v] of Object.entries(e.named ?? {})) given[k] = v
    for (const f of keep) {
      const g = given[f]
      if (g) compileExpr(g)
      else emit('PUSH', NaN)
    }
    emit('DRAW', `polyline|${keep.join(',')}`)
    return true
  }
  if (e.callee === 'label.new') {
    const order = ['x', 'y', 'text', 'xloc', 'yloc', 'color', 'style', 'textcolor', 'size']
    const keep = ['x', 'y', 'text', 'color', 'textcolor', 'style', 'yloc', 'size', 'xloc']
    const given: Record<string, Expr> = {}
    e.args.forEach((a, i) => {
      if (i < order.length) given[order[i]] = a
    })
    for (const [k, v] of Object.entries(e.named ?? {})) given[k] = v
    for (const f of keep) {
      const g = given[f]
      if (g) {
        if ((f === 'style' || f === 'yloc' || f === 'xloc') && g.kind === 'ident')
          emit('PUSH', g.name)
        else compileExpr(g)
      } else emit('PUSH', f === 'text' ? '' : NaN)
    }
    emit('DRAW', `label|${keep.join(',')}`)
    return true
  }
  if (e.callee === 'box.new' || e.callee === 'line.new') {
    const isBox = e.callee === 'box.new'
    const order = isBox
      ? [
          'left',
          'top',
          'right',
          'bottom',
          'border_color',
          'border_width',
          'border_style',
          'extend',
          'xloc',
          'bgcolor',
          'text',
          'text_color',
          'text_size',
          'text_halign',
          'text_valign'
        ]
      : [
          'x1',
          'y1',
          'x2',
          'y2',
          'xloc',
          'extend',
          'color',
          'style',
          'width',
          'text',
          'text_color',
          'text_size',
          'text_halign',
          'text_valign'
        ]
    const keep = isBox
      ? [
          'left',
          'top',
          'right',
          'bottom',
          'border_color',
          'border_width',
          'border_style',
          'bgcolor',
          'text',
          'text_color',
          'text_size',
          'text_halign',
          'text_valign'
        ]
      : [
          'x1',
          'y1',
          'x2',
          'y2',
          'color',
          'width',
          'style',
          'extend',
          'text',
          'text_color',
          'text_size',
          'text_halign',
          'text_valign'
        ]
    const given: Record<string, Expr> = {}
    e.args.forEach((a, i) => {
      if (i < order.length) given[order[i]] = a
    })
    for (const [k, v] of Object.entries(e.named ?? {})) given[k] = v
    keep.push('xloc')
    for (const f of keep) {
      const g = given[f]
      if (g) {
        if (
          (f === 'xloc' ||
            f === 'border_style' ||
            f === 'style' ||
            f === 'extend' ||
            f === 'text_halign' ||
            f === 'text_valign') &&
          g.kind === 'ident'
        )
          emit('PUSH', g.name)
        else compileExpr(g)
      } else emit('PUSH', f === 'text' ? '' : NaN)
    }
    emit('DRAW', `${isBox ? 'box' : 'line'}|${keep.join(',')}`)
    return true
  }
  {
    const dm = /^(draw|box|line|label|polyline)\.(?:set_(\w+)|(delete))$/.exec(e.callee)
    if (dm) {
      if (dm[3]) {
        if (e.args.length !== 1) throw new Error(`${e.callee}() takes one argument`)
        compileExpr(e.args[0])
        emit('PUSH', '')
        if (e.callee !== 'polyline.new') emit('CALLN', 'draw.delete')
        return true
      }
      const pair: Record<string, string> = {
        xy1: 'x1|y1',
        xy2: 'x2|y2',
        lefttop: 'left|top',
        rightbottom: 'right|bottom'
      }
      if (pair[dm[2]]) {
        if (e.args.length < 3) throw new Error(`${e.callee}() needs an object and two values`)
        compileExpr(e.args[0])
        compileExpr(e.args[1])
        compileExpr(e.args[2])
        emit('PUSH', pair[dm[2]])
        emit('CALLN', 'draw.set2')
        return true
      }
      if (e.args.length < 2) throw new Error(`${e.callee}() needs an object and a value`)
      compileExpr(e.args[0])
      const sv = e.args[1]
      if (
        ['extend', 'style', 'border_style', 'text_halign', 'text_valign'].includes(dm[2]) &&
        sv.kind === 'ident'
      )
        emit('PUSH', sv.name)
      else compileExpr(sv)
      emit('PUSH', dm[2])
      emit('CALLN', 'draw.set')
      return true
    }
  }
  if (e.callee === 'timeframe.in_seconds') {
    emit('BSTATE', 'timeframe.in_seconds')
    return true
  }
  if (e.callee === 'array.from') {
    e.args.forEach(compileExpr)
    emit('MKARR', e.args.length)
    return true
  }
  if (e.callee === 'table.new' || e.callee === 'table.cell') {
    const isNew = e.callee === 'table.new'
    const order = isNew
      ? [
          'position',
          'columns',
          'rows',
          'bgcolor',
          'frame_color',
          'frame_width',
          'border_color',
          'border_width'
        ]
      : [
          'table_id',
          'column',
          'row',
          'text',
          'width',
          'height',
          'text_color',
          'text_halign',
          'text_valign',
          'text_size',
          'bgcolor'
        ]
    const keep = isNew
      ? ['position', 'columns', 'rows', 'bgcolor', 'border_color']
      : ['table_id', 'column', 'row', 'text', 'text_color', 'text_size', 'bgcolor']
    const given: Record<string, Expr> = {}
    e.args.forEach((a, i) => {
      if (i < order.length) given[order[i]] = a
    })
    for (const [k, v] of Object.entries(e.named ?? {})) given[k] = v
    for (const f of keep) {
      const g = given[f]
      if (g) compileExpr(g)
      else emit('PUSH', f === 'text' ? '' : NaN)
    }
    if (isNew) emit('DRAW', 'table|' + keep.join(','))
    else emit('CALLN', 'table.cell')
    return true
  }
  if (e.callee === 'table.clear') {
    compileExpr(e.args[0])
    emit('CALLN', 'table.clear')
    return true
  }
  if (e.callee.startsWith('table.')) {
    emit('PUSH', 0)
    return true
  }
  return false
}

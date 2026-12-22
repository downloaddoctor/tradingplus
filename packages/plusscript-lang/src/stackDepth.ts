import type { Instruction } from './bytecode'
import { MATH_BUILTINS } from './builtins'

// Static operand-stack depth before every instruction, relative to the frame base (function entry depth = argc).
// Register form needs this: depth d means "operand k lives in register base + d - k".
// Throws on an instruction whose stack effect is not known, so callers can keep the stack interpreter for that program.
const CALLN_DELTA: Record<string, number> = {
  timestamp1: 0,
  timestamp5: -4,
  timestamp: -5,
  'str.tostring2': -1,
  'str.tonumber': 0,
  'str.upper': 0,
  'str.lower': 0,
  'plot.gate': -1,
  'draw.set': -2,
  'draw.set2': -3,
  'draw.delete': -1,
  'table.cell': -6,
  'table.clear': 0,
  'array.sort': -1,
  year: -1,
  month: -1,
  dayofmonth: -1
}

export interface DepthInfo {
  depth: Int32Array
  max: number
}

const effect = (code: Instruction[], pc: number): number => {
  const ins = code[pc]
  const arg = ins.arg
  switch (ins.op) {
    case 'PUSH':
    case 'LOAD':
    case 'LOADG':
    case 'LOADL':
    case 'BSTATE':
    case 'BARS':
      return 1
    case 'SER':
    case 'AT':
    case 'GETF':
    case 'NOT':
    case 'JMP':
    case 'META':
      return 0
    case 'DROP':
    case 'STORE':
    case 'STOREG':
    case 'STOREL':
    case 'STOREV':
    case 'STOREVG':
    case 'ADD':
    case 'SUB':
    case 'MUL':
    case 'DIV':
    case 'MOD':
    case 'EQ':
    case 'NE':
    case 'LT':
    case 'LE':
    case 'GT':
    case 'GE':
    case 'AND':
    case 'OR':
    case 'JZ':
    case 'JMPIF':
    case 'HIST':
    case 'IDX':
    case 'HLINE':
    case 'BGCOLOR':
    case 'LOG':
      return -1
    case 'SHAPE': {
      const sp = String(arg).split('|')
      return -1 - (sp[0] === 'dyn' ? 1 : 0) - (sp[1] === 'abs' ? 1 : 0)
    }
    case 'SETF':
      return -2
    case 'SETIDX':
      return -3
    case 'NEWOBJ':
      return 1 - String(arg).split(',').length
    case 'MKARR':
      return 1 - Number(arg)
    case 'LOGN':
      return -Number(arg)
    case 'CALLTA':
      return 1 - Number(String(arg).split('@')[2])
    case 'INPUT': {
      const p = String(arg).split('|')
      if (p[0] === 'color' || p[0] === 'time' || p[0] === 'enum') return 0
      return p[2] === '' ? 0 : 1
    }
    case 'PLOT': {
      const p = String(arg).split('|')
      return -1 - (p[4] === 'dyn' ? 1 : 0) - (p[6] === 'off' ? 1 : 0)
    }
    case 'FILL':
      return String(arg).split('|')[3] === 'dyn' ? -2 : 0
    case 'DRAW':
      return 1 - String(arg).split('|')[1].split(',').length
    case 'ALERT':
      return arg === '\u0000dyn' ? -2 : -1
    case 'STRAT':
      return arg === 'config' || arg === 'entryx' ? -5 : -3
    case 'CALLN': {
      const name = String(arg)
      if (name === 'array.new') {
        const prev = code[pc - 1]
        if (!prev || prev.op !== 'PUSH') throw new Error('array.new without a count')
        return -Number(prev.arg)
      }
      if (name in CALLN_DELTA) return CALLN_DELTA[name]
      if (name in MATH_BUILTINS) return 1 - MATH_BUILTINS[name]
      throw new Error('unknown CALLN ' + name)
    }
    default:
      throw new Error('unknown op ' + ins.op)
  }
}

export function analyzeDepth(code: Instruction[]): DepthInfo {
  const depth = new Int32Array(code.length).fill(-1)
  let max = 0
  const work: Array<[number, number]> = [[0, 0]]
  const visit = (pc: number, d: number): void => {
    if (pc < 0 || pc >= code.length) throw new Error('jump out of range ' + pc)
    if (depth[pc] === -1) work.push([pc, d])
    else if (depth[pc] !== d) throw new Error(`depth mismatch at ${pc}: ${depth[pc]} vs ${d}`)
  }
  while (work.length > 0) {
    const [start, d0] = work.pop() as [number, number]
    let pc = start
    let d = d0
    for (;;) {
      if (depth[pc] !== -1) {
        if (depth[pc] !== d) throw new Error(`depth mismatch at ${pc}: ${depth[pc]} vs ${d}`)
        break
      }
      depth[pc] = d
      if (d > max) max = d
      const ins = code[pc]
      if (ins.op === 'HALT' || ins.op === 'RET') break
      if (ins.op === 'JMP') {
        pc = ins.arg as number
        continue
      }
      if (ins.op === 'CALL') {
        const [addr, argc] = String(ins.arg).split(':').map(Number)
        if (argc > d) throw new Error('call with too few operands at ' + pc)
        visit(addr, argc)
        d = d - argc + 1
        pc++
        continue
      }
      const nd = d + effect(code, pc)
      if (nd < 0) throw new Error('negative depth at ' + pc)
      if (ins.op === 'JZ' || ins.op === 'JMPIF') visit(ins.arg as number, nd)
      d = nd
      pc++
    }
  }
  return { depth, max }
}

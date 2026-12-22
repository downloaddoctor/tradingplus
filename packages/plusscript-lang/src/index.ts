export { tokenize, TokenType } from './lexer'
export type { Token } from './lexer'
export { parse } from './parser'
export { check } from './typechecker'
export { compile } from './compiler'
export type { Instruction } from './compiler'
export { run } from './vm'
export { analyzeDepth } from './stackDepth'
export { ResumeRing } from './resumeRing'
export type {
  RunOptions,
  RunResult,
  SeriesData,
  PlotSeries,
  BgColor,
  AlertHit,
  TradeRec,
  ShapeMark,
  InputDef,
  FillDef
} from './vm'

import { parse } from './parser'
import { check } from './typechecker'
import { compile } from './compiler'
import type { Instruction } from './compiler'
import { run } from './vm'
import type { RunOptions, RunResult, SeriesData } from './vm'

// Last compiled program: re-runs of the same source (every tick / replay step) skip parse+check+compile.
let compiled: { source: string; code: Instruction[] } | null = null

export function execute(source: string, data?: SeriesData, opts?: RunOptions): RunResult {
  if (compiled && compiled.source === source) return run(compiled.code, data, opts)
  let program
  try {
    program = parse(source)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    const m = / at (\d+)$/.exec(msg)
    if (!m) throw err
    const pos = Math.min(Number(m[1]), source.length)
    const before = source.slice(0, pos)
    const line = before.split('\n').length
    const col = pos - (before.lastIndexOf('\n') + 1) + 1
    throw new Error(msg.slice(0, m.index) + ` at line ${line}, col ${col}`, { cause: err })
  }
  check(program)
  const bytecode = compile(program)
  compiled = { source, code: bytecode }
  return run(bytecode, data, opts)
}

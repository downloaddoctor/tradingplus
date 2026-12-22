import type { Expr } from './ast'
import type { Op } from './bytecode'

export type CallExpr = Extract<Expr, { kind: 'call' }>
export type Emit = (op: Op, arg?: number | string | boolean) => void
export type CompileExpr = (e: Expr) => void

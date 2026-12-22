export type Op =
  | 'PUSH'
  | 'DROP'
  | 'LOAD'
  | 'STORE'
  | 'ADD'
  | 'SUB'
  | 'MUL'
  | 'DIV'
  | 'MOD'
  | 'NOT'
  | 'JZ'
  | 'CALLN'
  | 'CALL'
  | 'RET'
  | 'MKARR'
  | 'GETF'
  | 'SETF'
  | 'NEWOBJ'
  | 'IDX'
  | 'SETIDX'
  | 'HLINE'
  | 'BGCOLOR'
  | 'ALERT'
  | 'STRAT'
  | 'META'
  | 'SHAPE'
  | 'DRAW'
  | 'HIST'
  | 'LOADG'
  | 'LOADL'
  | 'STOREG'
  | 'STOREL'
  | 'STOREVG'
  | 'FILL'
  | 'INPUT'
  | 'SER'
  | 'BSTATE'
  | 'CALLTA'
  | 'STOREV'
  | 'EQ'
  | 'NE'
  | 'LT'
  | 'LE'
  | 'GT'
  | 'GE'
  | 'AND'
  | 'OR'
  | 'JMP'
  | 'JMPIF'
  | 'PLOT'
  | 'LOG'
  | 'LOGN'
  | 'BARS'
  | 'AT'
  | 'HALT'

export const SERIES_NAMES = ['time', 'open', 'high', 'low', 'close', 'volume']
export const FIELD_NS =
  /^(color|display|barstate|plot|ta|input|math|array|syminfo|str|timeframe|strategy|session)\./
export const BARSTATE_NAMES = [
  'bar_index',
  'barstate.isfirst',
  'barstate.islast',
  'barstate.isrealtime',
  'barstate.isconfirmed',
  'barstate.ishistory'
]

export interface Instruction {
  op: Op
  arg?: number | string | boolean
  a2?: number
  n?: number
}

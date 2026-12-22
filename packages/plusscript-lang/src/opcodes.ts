export const OP_PUSH = 0
export const OP_LOADG = 1
export const OP_LOADL = 2
export const OP_STOREG = 3
export const OP_STOREL = 4
export const OP_CALLTA = 5
export const OP_STOREVG = 6
export const OP_BSTATE = 7
export const OP_SER = 8
export const OP_NEWOBJ = 9
export const OP_GETF = 10
export const OP_SETF = 11
export const OP_MKARR = 12
export const OP_HIST = 13
export const OP_IDX = 14
export const OP_SETIDX = 15
export const OP_CALL = 16
export const OP_RET = 17
export const OP_ADD = 18
export const OP_SUB = 19
export const OP_MUL = 20
export const OP_DIV = 21
export const OP_MOD = 22
export const OP_NOT = 23
export const OP_JZ = 24
export const OP_CALLN = 25
export const OP_EQ = 26
export const OP_NE = 27
export const OP_LT = 28
export const OP_LE = 29
export const OP_GT = 30
export const OP_GE = 31
export const OP_AND = 32
export const OP_OR = 33
export const OP_JMP = 34
export const OP_JMPIF = 35
export const OP_HLINE = 36
export const OP_INPUT = 37
export const OP_FILL = 38
export const OP_META = 39
export const OP_DRAW = 40
export const OP_SHAPE = 41
export const OP_ALERT = 42
export const OP_BGCOLOR = 43
export const OP_PLOT = 44
export const OP_LOG = 45
export const OP_LOGN = 46
export const OP_BARS = 47
export const OP_AT = 48
export const OP_HALT = 49
export const OP_STRAT = 50
export const OP_DROP = 51

// Hot CALLN builtins resolved to numeric ids at load time (0 = generic string switch).
export const HOT_CALLN: Record<string, number> = {
  'array.get': 1,
  'array.size': 2,
  abs: 3,
  'plot.gate': 4,
  'draw.set': 5,
  'draw.set2': 6,
  'array.push': 7,
  'array.last': 8,
  'array.set': 9,
  nz: 10,
  min: 11,
  max: 12
}

export const OPN: Record<string, number> = {
  PUSH: OP_PUSH,
  LOADG: OP_LOADG,
  LOADL: OP_LOADL,
  STOREG: OP_STOREG,
  STOREL: OP_STOREL,
  CALLTA: OP_CALLTA,
  STOREVG: OP_STOREVG,
  BSTATE: OP_BSTATE,
  SER: OP_SER,
  NEWOBJ: OP_NEWOBJ,
  GETF: OP_GETF,
  SETF: OP_SETF,
  MKARR: OP_MKARR,
  HIST: OP_HIST,
  IDX: OP_IDX,
  SETIDX: OP_SETIDX,
  CALL: OP_CALL,
  RET: OP_RET,
  ADD: OP_ADD,
  SUB: OP_SUB,
  MUL: OP_MUL,
  DIV: OP_DIV,
  MOD: OP_MOD,
  NOT: OP_NOT,
  JZ: OP_JZ,
  CALLN: OP_CALLN,
  EQ: OP_EQ,
  NE: OP_NE,
  LT: OP_LT,
  LE: OP_LE,
  GT: OP_GT,
  GE: OP_GE,
  AND: OP_AND,
  OR: OP_OR,
  JMP: OP_JMP,
  JMPIF: OP_JMPIF,
  HLINE: OP_HLINE,
  INPUT: OP_INPUT,
  FILL: OP_FILL,
  META: OP_META,
  DRAW: OP_DRAW,
  SHAPE: OP_SHAPE,
  ALERT: OP_ALERT,
  BGCOLOR: OP_BGCOLOR,
  PLOT: OP_PLOT,
  LOG: OP_LOG,
  LOGN: OP_LOGN,
  BARS: OP_BARS,
  AT: OP_AT,
  HALT: OP_HALT,
  STRAT: OP_STRAT,
  DROP: OP_DROP
}

export const MAX_STEPS = 20000000

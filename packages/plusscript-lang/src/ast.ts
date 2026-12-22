export interface NumberExpr {
  kind: 'number'
  value: number
}

export interface StringExpr {
  kind: 'string'
  value: string
}

export interface IdentExpr {
  kind: 'ident'
  name: string
}

export interface BinaryExpr {
  kind: 'binary'
  op: string
  left: Expr
  right: Expr
}

export interface UnaryExpr {
  kind: 'unary'
  op: 'not'
  expr: Expr
}

export interface CallExpr {
  kind: 'call'
  callee: string
  args: Expr[]
  named?: Record<string, Expr>
}

export interface ArrayExpr {
  kind: 'array'
  items: Expr[]
}

export interface IndexExpr {
  kind: 'index'
  target: Expr
  index: Expr
}

export interface TernaryExpr {
  kind: 'ternary'
  cond: Expr
  then: Expr
  else: Expr
}

export interface IfExpr {
  kind: 'ifexpr'
  cond: Expr
  then: Stmt[]
  else?: Stmt[]
}

export interface ForExpr {
  kind: 'forexpr'
  name: string
  from: Expr
  to: Expr
  body: Stmt[]
}

export interface MemberExpr {
  kind: 'member'
  target: Expr
  field: string
}

export type Expr =
  | MemberExpr
  | IfExpr
  | ForExpr
  | NumberExpr
  | StringExpr
  | IdentExpr
  | BinaryExpr
  | UnaryExpr
  | CallExpr
  | ArrayExpr
  | IndexExpr
  | TernaryExpr

export interface VarDeclStmt {
  kind: 'var'
  name: string
  init?: Expr
}

export interface AssignStmt {
  kind: 'assign'
  name: string
  expr: Expr
}

export interface ExprStmt {
  kind: 'expr'
  expr: Expr
}

export interface PlotStmt {
  kind: 'plot'
  expr: Expr
  title?: string
  color?: string
  width?: number
  colorExpr?: Expr
  display?: Expr
  offset?: number
  offsetExpr?: Expr
  style?: string
  level?: number
  size?: number
  autoSize?: boolean
  handle?: string
}

export interface ForStmt {
  kind: 'for'
  step?: Expr
  name: string
  from: Expr
  to: Expr
  body: Stmt[]
}

export interface IfStmt {
  kind: 'if'
  cond: Expr
  then: Stmt[]
  else?: Stmt[]
}

export interface WhileStmt {
  kind: 'while'
  cond: Expr
  body: Stmt[]
}

export interface BreakStmt {
  kind: 'break'
}

export interface ContinueStmt {
  kind: 'continue'
}

export interface FnStmt {
  kind: 'fn'
  name: string
  params: string[]
  defaults?: Array<Expr | undefined>
  body: Stmt[]
}

export interface ReturnStmt {
  kind: 'return'
  expr?: Expr
}

export interface SetIndexStmt {
  kind: 'setindex'
  name: string
  index: Expr
  expr: Expr
}

export interface TupleStmt {
  kind: 'tuple'
  names: string[]
  expr: Expr
}

export interface TypeStmt {
  kind: 'type'
  name: string
  fields: Array<{ name: string; init?: Expr }>
}

export interface EnumStmt {
  kind: 'enum'
  name: string
  members: string[]
}

export type Stmt =
  | EnumStmt
  | TypeStmt
  | TupleStmt
  | VarDeclStmt
  | AssignStmt
  | ExprStmt
  | PlotStmt
  | ForStmt
  | IfStmt
  | WhileStmt
  | BreakStmt
  | ContinueStmt
  | FnStmt
  | ReturnStmt
  | SetIndexStmt

export interface Program {
  body: Stmt[]
}

# plusscript-lang

## PROJECT
PlusScript toolchain: lexer, layout pass, parser, typechecker, bytecode compiler and VM with strategy broker; TypeScript, no DOM, imports nothing; Pine-like bar-by-bar language, never eval

## ENTRY-POINTS
src/index.ts — exports tokenize, parse, check, compile, run, analyzeDepth, ResumeRing and result types; execute(source, data?, opts?) = parse + check + compile + run
 execute caches the last compiled program by source string, so re-runs of the same source skip parse, check and compile
 execute rewrites parser errors ' at <pos>' into ' at line L, col C'

## MODULES
src/lexer.ts — tokenize(src); dotted names (ta.sma) are one Ident; '#rrggbb' or '#rrggbbaa' lex as String; applyLayout inserts synthetic braces for indentation blocks (if, else, for, while, '=>', 'type Name', 'enum Name', switch)
src/ast.ts — Expr and Stmt node types, Program
src/exprParser.ts — ParserBase (peek, next, check, match) and ExprParser (precedence: ternary, or, and, equality, relational, additive, multiplicative, unary, postfix); rewrites method calls arr.push(x) to array.push(arr, x) and obj.set_x to draw.set_x; math.* prefix stripped except math.log
src/parser.ts — parse(source); Parser extends ExprParser: statements, fn and '=>' functions with defaults, type, enum, switch (desugared to nested ifexpr), tuple assign, compound assigns, plot() argument parsing
src/typechecker.ts — check(program): undefined variables, duplicate functions, call arity of user functions; assign declares on first use
src/bytecode.ts — Op union, SERIES_NAMES, FIELD_NS, BARSTATE_NAMES, Instruction {op, arg, a2, n}
src/compiler.ts — compile(program) → Instruction[]; re-exports bytecode.ts; functions compiled first behind a JMP with a2=1; ends with HALT
src/compilerTypes.ts — CallExpr, Emit, CompileExpr helper types
src/compilerColors.ts — COLORS map, hexOf, withAlpha
src/compileInput.ts — createInputCompiler: input.int, float, bool, color, string, enum, time → INPUT instructions with packed metadata
src/compileObjects.ts — label, line, box, polyline, table, chart.point, array.from, setters and delete → DRAW, NEWOBJ, CALLN
src/compileStrategy.ts — strategy() config inputs and strategy.entry, close, close_all, exit → STRAT
src/opcodes.ts — numeric opcodes OP_*, OPN map, HOT_CALLN ids, MAX_STEPS
src/builtins.ts — CANDLE_FIELDS, MATH_BUILTINS (name → argc), METHOD_NAMESPACES, TA_BUILTINS (name → argc)
src/builtinCalls.ts — callGeneric: non-hot CALLN builtins (str, array, color, math, draw, table, timestamp)
src/taFuncs.ts — callTA: ta.* series functions with per-call-site state (TaState)
src/taMath.ts — rmaAt and emaAt shared recursive averages
src/timezone.ts — tzParts, tzTimestamp with cached offsets per 15-minute bucket
src/stackDepth.ts — analyzeDepth: static operand-stack depth per instruction (for a register form); throws on unknown stack effects
src/vm.ts — run(code, data?, opts?) → RunResult; slot resolution, bar mode, light and deep snapshots, resume
src/vmTypes.ts — RunResult, RunOptions, SeriesData, PlotSeries, FillDef, ShapeMark, AlertHit, BgColor, TradeRec, OpenPos, InputDef
src/vmBroker.ts — strategy simulation: createBroker, configureBroker, submitOrder, fillOrders, openPosition, brokerScalars, restoreScalars
src/resumeRing.ts — ResumeRing: anchor, checkpoints every 50 bars, latest; live ring keeps anchor and latest only

## ARCHITECTURE
pipeline — source → tokenize (layout) → parse → check → compile → run
bar mode — enabled when code contains SER, BSTATE or CALLTA; at HALT the whole body re-runs per bar (cur++), var initialises only on bar 0 (STOREVG skips when cur>0 and slot set)
non-bar mode — script runs once; plot pushes values and plots
variables — function-body STORE/LOAD become local slots (frame.loc), everything else global slots G; a LOADL local that is undefined falls back to the global slot
history x[n] — HIST reads histStore, filled at each bar end for every name used with an index; indexing a plain non-history variable yields na in bar mode
ta.* — each call site has its own TaState keyed 'site' plus the call path inside user functions
strategy — orders queued by STRAT fill at the open of the next bar (fillOrders), gap-aware limit and stop entries, exit brackets checked on the bar range, one open position, quantities in 0.01 lots, commission percent per side, slippage in price units, optional volume cap with partial fills
snapshots — opts.snapshot captures state at the start of the last bar into result.session; opts.resume re-runs only the last bar; light snapshot keeps array references plus lengths and truncates on restore, falls back to structuredClone when globals, draws or exits hold objects
inputs — INPUT instructions register InputDef once per name; opts.inputs overrides by name
alerts and shapes — alertcondition and alert push AlertHit, plotshape and plotchar push ShapeMark, bgcolor pushes BgColor, fill pairs plot handles

## SCHEMA
RunResult — trades, openPos, results, plots, hlines, series, bgcolors, inputs, fills, alerts, shapes, draws, overlay, session
RunOptions — live, inputs, snapshot, resume, syminfo {mintick, ticker}
SeriesData — time, open, high, low, close, volume as ArrayLike<number>; scripts see time in ms (time*1000)
TradeRec — id, dir, qty, entryBar, entryPrice, exitBar, exitPrice, pnl, fee
InputDef — name, kind (int float bool color time enum), def, title, group, inline, options, tooltip, min, max, step, active
all in src/vmTypes.ts

## ENV
test — pnpm lang:build compiles src/index.ts into .smoke/ for the run scripts; pnpm test:unit runs the conformance suite in test/lang and the examples in test/examples.test.ts
docs — grammar in docs/plusscript-grammar.ebnf, scripts in docs/examples; value-asserting conformance tests in test/lang

## INVARIANTS
never eval or Function
MAX_STEPS = 20,000,000 per bar (counter resets each bar); wall clock limit 60 s
array size limit 10,000; hline limit 100; draws 50,000; shapes and bgcolors 100,000; alerts 10,000
call stack depth limit 200; functions only at top level
VM runs a uniform instruction shape {op, n, arg, a2} for one hidden class
booleans are 1 and 0; na is NaN; unset globals read as 0
and/or short-circuit only when the right side contains no call, so ta.* history stays updated on every bar
a new Op needs an opcode in opcodes.ts, a case in vm.ts and a stack effect in stackDepth.ts

## GOTCHAS
GETF on a non-object throws; draw setters silently ignore non-draw objects
plot offsets write ahead of cur; end of run NaN-fills holes and truncates to bar count
STRAT config packs values in the stack slots named id, dir and qty (volume limit, commission, slippage)
default/unknown BSTATE names push 1 unless live on the last bar
barstate.isconfirmed is 0 only for the last bar in live mode
ta.sma, ema, highest, lowest inside callGeneric are a legacy path, the CALLTA path is the one compiled
sharpe and risk metrics live in tradingplus-backtester, not here
taCache is recomputed lazily after resume

## DEBT
src/vm.ts run() is one very large function
src/compiler.ts compileExpr is one very large switch
type fields and generics are parsed but ignored (types are not checked)

## MAP
src/lexer.ts → MODULES ARCHITECTURE
src/parser.ts → MODULES ARCHITECTURE
src/exprParser.ts → MODULES
src/compile*.ts → MODULES ARCHITECTURE
src/compiler.ts → MODULES ARCHITECTURE INVARIANTS
src/opcodes.ts → MODULES INVARIANTS
src/vm.ts → ARCHITECTURE INVARIANTS GOTCHAS
src/vmBroker.ts → ARCHITECTURE
src/taFuncs.ts → ARCHITECTURE
src/builtins.ts → MODULES
src/index.ts → ENTRY-POINTS

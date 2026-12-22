# tradingplus-backtester

## PROJECT
headless backtester, sweeps, walk-forward and Monte Carlo over PlusScript strategies; TypeScript, no UI, no DOM, deterministic, JSON-serialisable results

## ENTRY-POINTS
src/index.ts — public exports: computeMetrics, runBacktest, sweep, walkForward, splitTrainTest, expandGrid, sliceData, monteCarlo and their types
 evaluate, rank, pickCombos, summary, MAX_COMBOS — exported from src/experiments.ts only, not re-exported by index.ts

## MODULES
src/run.ts — runBacktest(source, data, {inputs}) → execute() from plusscript-lang; returns {ok, error?, bars, ms, metrics, trades, inputs, logs (last 50 results)}; never throws, errors come back as ok=false
src/metrics.ts — computeMetrics(trades) → trades, netPnl, winRate (percent), profitFactor, avgTrade, maxDrawdown, sharpe, sortino, fees, equity[], drawdown[]; equity starts at [0], one point per closed trade sorted by exitBar
src/experiments.ts — sweep, walkForward, monteCarlo, splitTrainTest, expandGrid, sliceData, pickCombos, evaluate, rank, summary; seeded mulberry32 PRNG

## ARCHITECTURE
imports plusscript-lang by relative path (../../plusscript-lang/src/index), so bt:build compiles without tsconfig paths → root AGENTS.md
data = SeriesData {time, open, high, low, close, volume} as arrays or typed arrays; sliceData uses subarray for typed arrays and slice for plain arrays
sweep — tunes on the train split only; the holdout is run once, for the single best train candidate
walkForward — rolling windows, tune on trainBars, trade the next testBars unseen, roll by testBars; outOfSample sums test windows
monteCarlo — shuffle trade order for drawdown risk, bootstrap with replacement for net P&L spread; Band = p5, p50, p95; probLoss = share of runs with net <= 0
random search — opts.samples draws a seeded shuffled subset of the grid; default seed 1

## INVARIANTS
splitTrainTest is chronological and never shuffled; the last (1 - trainFrac) of bars is the holdout; default trainFrac 0.7
expandGrid sorts keys so combo order is deterministic; throws above MAX_COMBOS=5000
combos scoring below minTrades (default 5) or with a non-finite score rank last (score null)
default score key netPnl; ScoreKey = netPnl, sharpe, sortino, profitFactor, winRate, avgTrade
no DOM or browser API may be used here

## GOTCHAS
sharpe and sortino are per-trade ratios (pnl over entry notional), not annualised
evaluate throws on the first failed run, so sweep and walkForward return ok=false for the whole experiment
runBacktest keeps only the last 50 script results in logs
compiled program cache lives in plusscript-lang execute(): it holds one source at a time, so alternating sources recompiles

## MAP
src/run.ts → MODULES ENTRY-POINTS
src/metrics.ts → MODULES GOTCHAS
src/experiments.ts → MODULES ARCHITECTURE INVARIANTS
src/index.ts → ENTRY-POINTS

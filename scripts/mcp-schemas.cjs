// Tool catalogue for the MCP relay. The server only advertises these schemas and forwards each call to the open app,
// which implements every tool (packages/tradingplus-ui/src/mcp/mcpTools.ts). Keep the names in sync with that file.
const ds = {
  dataset: {
    type: 'string',
    description: "'current' (the chart data, default) or a stored dataset name from datasets"
  },
  timeframe: {
    type: 'number',
    description: 'seconds, aggregated from the base bars (default: base timeframe)'
  }
}
const strat = {
  source: {
    type: 'string',
    description: 'PlusScript strategy; strategy(...) must set commission_value= and slippage='
  },
  inputs: { type: 'object', description: 'input overrides {name: value}' }
}
const range = {
  from: { type: 'number', description: 'epoch seconds, inclusive' },
  to: { type: 'number', description: 'epoch seconds, inclusive' }
}
const t = (name, description, properties, required = []) => ({
  name,
  description,
  inputSchema: { type: 'object', properties, required }
})

module.exports = [
  t('datasets', 'List the app chart data and stored datasets (names and bar counts only).', {}),
  t(
    'use_dataset',
    'Make a stored dataset the active chart in the app.',
    { name: { type: 'string' } },
    ['name']
  ),
  t(
    'dataset_info',
    'Small summary of a dataset: bar counts, the fixed 70/30 train/holdout split, train price range, gaps. The holdout is never readable.',
    { ...ds }
  ),
  t(
    'get_bars',
    'Read a few train-split bars. Ask only for what you need: fields (comma list of time,open,high,low,close,volume), from/to, limit (default 50, max 500). Without from it returns the latest bars.',
    { ...ds, ...range, fields: { type: 'string' }, limit: { type: 'number' } }
  ),
  t(
    'summarize',
    'Bucketed OHLCV (default 20 buckets, max 100) plus stats (change %, range, volatility, max drawdown %) of the train split or a from/to window. Use this instead of reading many bars.',
    { ...ds, ...range, buckets: { type: 'number' } }
  ),
  t(
    'run_backtest',
    'Backtest  PlusScript strategy on the train split. Returns metrics and non-strategy input defaults; trades (last N, default 0), logs only when asked.',
    { ...ds, ...strat, trades: { type: 'number' }, logs: { type: 'boolean' } },
    ['source']
  ),
  t(
    'sweep',
    'Grid or seeded random search tuned on the first part of the train split (trainFrac, default 0.7) and validated once for the best candidate on the rest of train. Returns the top N (default 5).',
    {
      ...ds,
      source: strat.source,
      grid: { type: 'object', description: '{inputName: [values]}' },
      trainFrac: { type: 'number' },
      by: { type: 'string', description: 'netPnl|sharpe|sortino|profitFactor|winRate|avgTrade' },
      minTrades: { type: 'number' },
      top: { type: 'number' },
      samples: { type: 'number' },
      seed: { type: 'number' }
    },
    ['source', 'grid']
  ),
  t(
    'walk_forward',
    'Rolling walk-forward on the train split (trainBars/testBars in bars of the chosen timeframe). Returns out-of-sample totals and a short window list.',
    {
      ...ds,
      source: strat.source,
      grid: { type: 'object' },
      trainBars: { type: 'number' },
      testBars: { type: 'number' },
      by: { type: 'string' },
      minTrades: { type: 'number' },
      samples: { type: 'number' },
      seed: { type: 'number' }
    },
    ['source', 'grid', 'trainBars', 'testBars']
  ),
  t(
    'monte_carlo',
    'Seeded Monte Carlo on the train-split trades: max drawdown and net P&L bands plus probability of loss.',
    { ...ds, ...strat, runs: { type: 'number' }, seed: { type: 'number' } },
    ['source']
  ),
  t(
    'final_holdout',
    'Score the reserved holdout ONCE per dataset + timeframe + script. A second call is refused.',
    { ...ds, ...strat },
    ['source']
  ),
  t(
    'save_experiment',
    'Log an experiment (hypothesis, code, inputs, metrics, verdict) in the app.',
    {
      name: { type: 'string' },
      hypothesis: { type: 'string' },
      dataset: { type: 'string' },
      source: { type: 'string' },
      inputs: { type: 'object' },
      metrics: { type: 'object' },
      verdict: { type: 'string' }
    },
    ['name', 'hypothesis']
  ),
  t(
    'list_experiments',
    'Latest logged experiments (id, name, verdict, headline metrics), default 20.',
    {
      limit: { type: 'number' }
    }
  ),
  t(
    'get_experiment',
    'One experiment; code only when code=true.',
    {
      id: { type: 'number' },
      code: { type: 'boolean' }
    },
    ['id']
  ),
  t(
    'compare_experiments',
    'Side by side metrics, inputs and verdicts for experiments by id.',
    { ids: { type: 'array', items: { type: 'number' } } },
    ['ids']
  ),
  t(
    'annotate',
    "Draw on the live chart. items: {type:'hline',price} | {type:'vline',time} | {type:'marker',time,price}, optional color and text. action: 'clear' removes agent drawings, 'list' lists them.",
    { action: { type: 'string' }, items: { type: 'array', items: { type: 'object' } } }
  ),
  t(
    'render_chart',
    'Screenshot of the chart canvas as the user currently sees it (returned as an image, width default 900).',
    { width: { type: 'number' } }
  )
]

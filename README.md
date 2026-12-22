<div align='center'>

<img src='packages/tradingplus-ui/public/icons/icon.svg' alt='Trading+ logo' width='96' height='96' />

# Trading+

**Offline-first charting, scripting and backtesting in your browser tab.**

No backend. No account. No telemetry.

![Node](https://img.shields.io/badge/node-%3E%3D20-339933?logo=nodedotjs&logoColor=white)
![pnpm](https://img.shields.io/badge/pnpm-12-F69220?logo=pnpm&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-offline-5A0FC8)
![License](https://img.shields.io/badge/license-MIT-blue)

[Quick start](#quick-start) · [PlusScript](#plusscript) · [Data](#data) · [Backtesting](#backtesting-from-the-command-line) · [MCP](#mcp-bridge-for-ai-agents) · [Architecture](#architecture)

</div>

---

## Highlights

|     | Feature             | What you get                                                                                                                                                                                                   |
| --- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ⚡  | **Fast charts**     | WebGL2 renderer with a Canvas2D fallback, virtualized viewport, candles, hollow candles, bars and line, linear, log and percent price modes. About 59 fps on 100k candles in the dev benchmark.                |
| 📜  | **PlusScript**      | Bar-by-bar language for indicators and strategies. Inputs, plots, fills, shapes, alerts, drawing objects, tuples, user types and a `ta.*` library. Runs in a Web Worker with a step cap, never through `eval`. |
| 🧪  | **Backtester**      | Gap-aware fills, limit and stop entries, partial fills, commission and slippage, Sharpe and Sortino, equity and drawdown, per-trade replay.                                                                    |
| 🎛️  | **Optimizer**       | Grid or seeded random sweeps, train/holdout split and walk-forward, run on a worker pool.                                                                                                                      |
| 🗂️  | **Data your way**   | Import CSV or JSON, or download from Binance, Yahoo, Upstox and Navia. Gap detection, merge modes and multiple named datasets.                                                                                 |
| ✏️  | **Workspace**       | Drawing tools, replay, alerts, watchlist and journal with persistent layouts and themes.                                                                                                                       |
| 💹  | **Paper trading**   | Order panel, trade lines on the chart and an orders log.                                                                                                                                                       |
| 🔗  | **Device sync**     | Phone, tablet and PC through a local hub on your own network.                                                                                                                                                  |
| 🤖  | **MCP bridge**      | Let any AI agent run experiments and render charts on your open app.                                                                                                                                           |
| 📲  | **Installable PWA** | Works offline after the first visit, mobile layout included.                                                                                                                                                   |

## Quick start

Requires Node 20+ and pnpm.

```sh
pnpm install
pnpm dev
```

Open http://localhost:5173. The app starts empty: pick a provider symbol in the Data dialog or import your own file from the top bar.

| Command         | What it does                                                 |
| --------------- | ------------------------------------------------------------ |
| `pnpm dev`      | Vite dev server on port 5173                                 |
| `pnpm dev:lan`  | Same, reachable from other devices on your network           |
| `pnpm build`    | Static `dist/` that any static host can serve                |
| `pnpm preview`  | Serve the production build locally                           |
| `pnpm prod`     | Build, then preview with cross-origin isolation              |
| `pnpm test`     | Full gate: typecheck, architecture, unit tests, lint, format |
| `pnpm coverage` | Unit tests with v8 coverage                                  |
| `pnpm format`   | Prettier on changed files (single quotes, no semicolons, LF) |

## PlusScript

The script body runs once per bar. `var` persists between bars, `:=` reassigns, `close[1]` is the previous bar.

```
strategy('SMA cross', overlay=true, commission_value=0.05, slippage=0.01)
fast = ta.sma(close, 10)
slow = ta.sma(close, 30)
up = ta.crossover(fast, slow)
down = ta.crossunder(fast, slow)
if up
    strategy.entry('L', strategy.long, 1)
if down
    strategy.entry('S', strategy.short, 1)
plotshape(up, color=color.lime, location=location.belowbar, style=shape.triangleup)
plotshape(down, color=color.red, location=location.abovebar, style=shape.triangledown)
alertcondition(up, title='Fast crosses above slow')
plot(fast, 'fast', color.blue)
plot(slow, 'slow', color.orange)
```

How a script runs:

```mermaid
flowchart LR
  A[Source] --> B[Lexer]
  B --> C[Parser]
  C --> D[Typechecker]
  D --> E[Compiler]
  E --> F[Bytecode]
  F --> G[Stack VM in a Web Worker]
  G --> H[Plots, fills, shapes, alerts, orders]
```

<details>
<summary><b>What the language covers</b></summary>

| Area             | Details                                                                                                                                     |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Series and state | `open high low close volume time`, `x[n]`, `var`, `:=`, `barstate.*`, `bar_index`                                                           |
| Control flow     | `if`, `for ... to ... by`, `while`, `break`, `continue`, `switch`, ternary, `if` and `for` as expressions                                   |
| Data             | arrays, user-defined types, enums, strings, tuples such as `[line, signal, hist] = ta.macd(...)`                                            |
| Indicators       | `ta.sma ema rma wma hma rsi atr bbands macd stoch adx dmi supertrend vwap cci roc linreg pivothigh pivotlow` and more                       |
| Output           | `plot` with many styles, `fill`, `hline`, `bgcolor`, `plotshape`, `plotchar`, `alertcondition`, `box`, `line`, `label`, `polyline`, `table` |
| Inputs           | `input.int`, `input.float`, `input.bool`, `input.color`, `input.string`, `input.enum`, `input.time`, edited in an Inputs dialog             |
| Strategies       | `strategy.entry`, `strategy.exit`, `strategy.close`, limit and stop orders, partial fills                                                   |

</details>

The editor has autocomplete, inline errors and a version history. Ready-made scripts live in [docs/examples](docs/examples) (five showcases, all run by `pnpm test:unit`). Value-asserting conformance tests live in [test/lang](test/lang). The formal grammar is in [docs/plusscript-grammar.ebnf](docs/plusscript-grammar.ebnf).

## Data

No market data is bundled. Imported data stays on your device (OPFS with an IndexedDB fallback) and is your responsibility to use within its provider's terms. The MIT license covers the code only.

```mermaid
flowchart LR
  subgraph Sources
    BN[Binance]
    YH[Yahoo]
    UP[Upstox]
    NV[Navia]
    FL[CSV or JSON files]
  end
  YH -. needs .-> PX[Offline server proxy]
  PX --> M
  BN --> M[Market layer]
  UP --> M
  NV --> M
  FL --> I[Import and merge]
  M --> R[Bar repository]
  I --> R
  R --> S[(OPFS or IndexedDB)]
  R --> C[Chart and PlusScript workers]
```

| Source  | How it works                                                  |
| ------- | ------------------------------------------------------------- |
| Binance | Public klines, no key, default symbol on first start          |
| Yahoo   | Public charts, reached through the local proxy (no CORS)      |
| Upstox  | Your own token: quotes, history and orders                    |
| Navia   | Your own login: quotes, history and orders                    |
| Files   | CSV or JSON, header aliases, epoch or date times, auto-sorted |

## Offline server and launchers

Some providers do not allow browser requests. The **Trading+ offline server** (`scripts/tradingplus-proxy.cjs`, one file, no dependencies) serves the app and proxies those providers on one local port.

```mermaid
flowchart LR
  B[Browser tab] -->|app and sync hub| P[Offline server :24730]
  B -->|/proxy/host/...| P
  P --> Y[Yahoo]
  P --> U[Upstox]
  P --> N[Navia]
  D[Phone or tablet] -. LAN, sync hub .-> P
```

1. In the app open the proxy setup window and download the launcher for your system (`start-tradingplus.bat`, `.command` or `.sh`).
2. Run it. It finds Node 20+ (or installs a private copy, no admin rights), downloads the server, starts it and opens the browser on port 24730 (24731 if taken).
3. After the first run it works without internet. In the background it checks for a newer build and updates itself when there is one.

| Option                                     | Effect                                                              |
| ------------------------------------------ | ------------------------------------------------------------------- |
| `--update`                                 | Force a fresh download                                              |
| `--no-update` or `TRADINGPLUS_NO_UPDATE=1` | Skip the update check                                               |
| `--lan` or `TRADINGPLUS_LAN=1`             | Open the port to your network so other devices can use the sync hub |

## Backtesting from the command line

```sh
pnpm bt:build
pnpm backtest docs/examples/04-signals-strategy.ops --data=.tradingplus/btcusd-1m.json --bars=5000
pnpm sweep docs/examples/04-signals-strategy.ops --samples=50 --seed=1
```

Each run prints one JSON line with metrics (`--full` adds trades, equity and drawdown). `node scripts/fetch-yahoo.mjs` saves personal 1m samples into `.tradingplus/` (git-ignored).

## MCP bridge for AI agents

Start the relay with `pnpm mcp` and open the app with `?mcp=<port>.<token>` (the bridge prints the exact URL). The relay holds no data or logic: every tool call runs inside your open tab on your own data.

```mermaid
sequenceDiagram
  participant A as AI agent
  participant R as MCP relay (stdio)
  participant B as Bridge (127.0.0.1, token)
  participant T as Open Trading+ tab
  A->>R: tool call (JSON-RPC)
  R->>B: forward
  B->>T: event over SSE
  T->>T: run on your own data
  T-->>B: result
  B-->>R: result
  R-->>A: result
```

| Group       | Tools                                                                          |
| ----------- | ------------------------------------------------------------------------------ |
| Data        | `datasets`, `use_dataset`, `dataset_info`, `get_bars`, `summarize`             |
| Experiments | `run_backtest`, `sweep`, `walk_forward`, `monte_carlo`, `final_holdout`        |
| Log         | `save_experiment`, `list_experiments`, `get_experiment`, `compare_experiments` |
| Chart       | `render_chart` (real screenshot), `annotate`                                   |

Safety rails: deterministic seeds, strategies must declare commission and slippage, tuning only sees the training part of the data, and the holdout is scored once per dataset, timeframe and script. The bridge listens on 127.0.0.1 only and checks a token and the request origin. Settings: `TRADINGPLUS_PORT` (default 7391), `TRADINGPLUS_TOKEN`, `TRADINGPLUS_ORIGINS`. Try it with `pnpm mcp:call`.

## Architecture

pnpm monorepo, no import cycles, boundaries enforced by `pnpm test:arch`.

```mermaid
flowchart TD
  UI[tradingplus-ui]
  CE[tradingplus-chart-engine]
  BT[tradingplus-backtester]
  LG[plusscript-lang]
  DA[tradingplus-data-adapters]
  UI --> CE
  UI --> BT
  UI --> LG
  UI --> DA
  BT --> LG
  CE -. types only .-> DA
```

| Package                     | Role                                                         |
| --------------------------- | ------------------------------------------------------------ |
| `plusscript-lang`           | Lexer, parser, typechecker, compiler and VM                  |
| `tradingplus-data-adapters` | Providers, parsers, export, merge and gap tools              |
| `tradingplus-chart-engine`  | WebGL2 and Canvas2D renderer, viewport math                  |
| `tradingplus-backtester`    | Headless backtester, metrics, sweeps and walk-forward        |
| `tradingplus-ui`            | React and Tailwind app shell, state, sync, trading, MCP side |

Inside the UI package the layers only import downward:

```mermaid
flowchart LR
  data --> state --> theme --> logic[chart, bars, script, alerts, trading, workspace, mcp, dev] --> sync --> components --> app
```

Further reading: the root `AGENTS.md` for the architecture, layering and data flow, and the per-package `AGENTS.md` files for detail. Module rules live in [docs/architecture/modules.json](docs/architecture/modules.json).

## Quality gate

`pnpm test` runs these steps in order, and CI runs the same gate before every build:

```mermaid
flowchart LR
  A[check:ui] --> B[check:pkgs] --> C[test:arch] --> D[test:unit] --> E[lint] --> F[format:check]
```

| Step                     | Checks                                                                                                                              |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `check:ui`, `check:pkgs` | Typecheck of all five packages                                                                                                      |
| `test:arch`              | Import cycles, module rules and doc drift                                                                                           |
| `test:unit`              | Vitest: PlusScript conformance, adapters, dataset store, drawing geometry, example scripts, MCP relay, sync hub, backtester metrics |
| `lint`                   | ESLint                                                                                                                              |
| `format:check`           | Prettier on changed files (everything in CI)                                                                                        |

## Roadmap

- [ ] AI assistant extras: dedicated explain and debug flows, chart Q&A and a local Ollama option
- [ ] Navia: verify the optional API key field with a real login
- [ ] Upstox orders: order calls (`api-hft.upstox.com`) may need a registered static IP, so register it before relying on order placement

Alerts already fire for every provider with a live stream while the page is open. Closed-tab alerts would need a push service, which breaks the no-backend rule, so they stay out of scope.

## License

MIT, see [LICENSE](LICENSE).

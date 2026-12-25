# tradingplus

## PROJECT
Offline-first charting platform with PlusScript (a Pine-style language); TypeScript workspace monorepo, Node >=20, Windows host; no backend, optional local proxy and device hub

## ENTRY-POINTS
packages/tradingplus-ui/src/main.tsx — app bootstrap (see packages/tradingplus-ui/AGENTS.md)
scripts/tradingplus-proxy.cjs — offline server: serves the downloaded site from web/, forwards provider requests under /proxy/<host>/, loopback probe /proxy/__ping, link socket /proxy/__link, hosts the sync hub; default port 24730, then 24731; flags --update, --no-update, --lan
scripts/mcp-server.cjs — MCP stdio relay (JSON-RPC 2.0, no dependencies): advertises mcp-schemas.cjs and forwards each call through mcp-bridge.cjs to the open app (opened with ?mcp=<port>.<token>, default port 7391)
scripts/check-arch.cjs and scripts/check-docs.cjs — architecture and guide checks, run by pnpm test:arch

## MODULES
packages/ — five packages; each has its own AGENTS.md
 plusscript-lang — compiler and VM of PlusScript (parse, check, compile, execute, ResumeRing)
 tradingplus-chart-engine — WebGL chart renderer, viewport math, bar aggregation
 tradingplus-data-adapters — market data providers, broker adapters, dataset merge helpers, market facade
 tradingplus-backtester — runBacktest, sweep, walkForward, monte carlo, experiments
 tradingplus-ui — React 19, Vite 8, TypeScript 7, zustand, Tailwind v4 app (package name @tradingplus/ui)
scripts/ — node tools
 check-arch.cjs — import cycles and module dependency rules from docs/architecture/modules.json; theme writes on the document root only in state/themeValues.ts; --matrix, --why=<a -> b>
 check-docs.cjs — every src/... path and every package-script reference named in an AGENTS.md must exist; lines over 2000 characters warn
 backtest.cjs, sweep.cjs — headless backtest and parameter sweep CLIs, need pnpm bt:build
 smoke-alias.cjs — maps @tradingplus/lang to the .smoke-bt build of plusscript-lang so the compiled backtester resolves it outside pnpm; required first by backtest.cjs and sweep.cjs
 run-script.cjs, bench.cjs — run a PlusScript file, benchmark; need pnpm lang:build first
 mcp-call.cjs — manual MCP client; mcp-bridge.cjs — local SSE bridge (127.0.0.1, token, localhost origins); mcp-schemas.cjs — tool catalogue, keep in step with packages/tradingplus-ui/src/mcp/mcpTools.ts
 prettier-changed.cjs — runs prettier only on files changed in git (diff against HEAD plus untracked); checks everything when CI is set or --all is passed; backs pnpm format and pnpm format:check
 gen-sync-hub.mjs — generates scripts/sync-hub.cjs from packages/tradingplus-ui/syncHub.ts; never edit the generated file by hand
 inject-sw-assets.mjs — build step: injects the asset list and a build version into dist/sw.js, leaves out web-llm and wllama chunks
 fetch-yahoo.mjs, gen-icons.mjs, gen-icon-data.mjs — data and icon generators; start-tradingplus.bat and start-tradingplus.sh — launchers
docs/ — architecture/modules.json, examples/ (.ops PlusScript files run by test/examples.test.ts), navia/, plusscript-grammar.ebnf
.github/workflows/ — ci.yml, pages.yml

## ARCHITECTURE
module rules — docs/architecture/modules.json maps each module (plusscript-lang, data-adapters, chart-engine, backtester, ui/<first folder under src>, ui/app) to its allowed dependencies; type-only imports are ignored, lazy import() edges are not cycles
dependency base — plusscript-lang and data-adapters depend on nothing; chart-engine → data-adapters; backtester → plusscript-lang; ui/* may use all of them
ui to backtester — the ui imports the backtester by package name @tradingplus/backtester (workspace:* dependency plus a tsconfig path), like lang, chart-engine and data-adapters; backtester depends on @tradingplus/lang the same way
build — pnpm build builds the ui into dist/ (outDir ../../dist from the ui package)
ci — ci.yml runs pnpm install --frozen-lockfile, pnpm test, pnpm build on pull requests, pushes to all branches and workflow_dispatch; pages.yml deploys dist to GitHub Pages on pushes to main after pnpm test and pnpm build; both use node-version 22 and pnpm 12.30.1, pinned by packageManager in the root package.json
workspace — pnpm-workspace.yaml packages/*; tsconfig.base.json (ES2022, ESNext modules, bundler resolution, strict)

## ENV
pnpm dev — vite dev server of the ui
pnpm dev:lan and pnpm preview:lan — same with --host
pnpm dev:isolate — dev with COOP and COEP headers
pnpm prod — build, then preview in isolate mode
pnpm build — production build
pnpm mcp — start the MCP relay; pnpm mcp:call — manual client
pnpm bt:build — compiles the backtester into .smoke-bt for backtest and sweep scripts; scripts/smoke-alias.cjs maps @tradingplus/lang to the .smoke-bt build of plusscript-lang so those scripts resolve it outside pnpm
pnpm lang:build — compiles plusscript-lang into .smoke for run-script.cjs and bench.cjs
pnpm check:pkgs — typechecks lang, data-adapters, chart-engine and backtester via their own tsconfig.json
pnpm lint — eslint over all packages (eslint.config.mjs, typescript-eslint recommended, react-hooks plugin with exhaustive-deps off)
pnpm test:unit — vitest run on test/**/*.test.ts (vitest.config.mts, testTimeout 10000); pnpm coverage adds v8 coverage over packages/*/src with thresholds in vitest.config.mts (statements 26, branches 24, functions 14, lines 27: raise them, never lower)

## TESTING
pnpm test runs check:ui, check:pkgs, test:arch, test:unit, lint, format:check in that order; pnpm test:ui is the quick ui loop: format (write), check:ui, lint, test:unit, test:arch, stops at the first failure
test/ — vitest unit tests (geometry.test.ts, barColumns.test.ts, paperEngine.test.ts, examples.test.ts, sync.test.ts, mcp.test.ts, adapters.test.ts, datastore.test.ts, metrics.test.ts, strategyStats.test.ts, orderRules.test.ts, format.test.ts, viewport.test.ts, exitLinks.test.ts, exitLinksGuards.test.ts, exitLinksStream.test.ts, exitLinksHeld.test.ts, exitLinksResume.test.ts, exitLinksLatch.test.ts: app-held SL/TP arm, hit, held toasts, failed close retry, latch, busy queue, feed loss, unreadable reads, resume after reload); test/lang/ is the PlusScript conformance suite, one file per stage (lexer, parser, checker, vm, ta, ta2, strategy, strategy2, builtins, types) asserting tokens, AST, diagnostics or run results directly; test/lang/smoke.test.ts holds the former smoke checks
pnpm check:ui — tsc --noEmit on the ui package; pnpm check:pkgs — tsc -p on the tsconfig.json of the other four packages
pnpm format and pnpm format:check — prettier on git-changed files only (scripts/prettier-changed.cjs); pnpm format:all formats everything; CI checks everything (single quotes, LF, see prettier.config.mjs and .editorconfig)
## LAYERS
ui layering — data, format < state < theme < (chart, bars, script, alerts, trading, workspace, mcp, dev) < sync < components < app
 logic folders never import components/; toasts from logic go through window event PRICE_EVENT (alerts/toastEvents.ts), rendered by components/AlertToasts.tsx
 seams that avoid back-edges: data/lab.ts LAB flag; bootstrap(prepare?) in bars/remoteData.ts (App passes startTestLab); state/chartId.ts, drawingStyle.ts, scriptHistory.ts, themeStyle.ts
 ui/components may import everything except ui/app and ui/workers; ui/app everything except ui/theme and ui/workers

## FLOW
startup — main.tsx renders App inside ErrorBoundary; App effect runs bootstrap(startTestLab) (bars/remoteData.ts): purges stale caches, opens the last dataset from data/datasetStore.ts or fetches the newest 1000 candles of the default symbol; Splash covers the app until ready
data — market layer (data-adapters market: coalescing, caches, closed-market gate) → bars/barRepo.ts (openWindow, olderBars, newerBars, liveFeed; reads and writes datasetStore) → App.tsx (syncRemote appends newer candles, loadOlder prepends, live ticks patch the last bar) → bars/barColumns.ts (shared Float64Array columns feed the workers)
live — liveFeed stream or polling; every reconnect runs syncRemote; a 60 s reconcile runs while ticks flow
scripts — workers/plusscript.worker.ts per visible script indicator and for the console; optimizer.worker pool via script/optimizerPool.ts; alert worker in alerts/watchAlerts.ts; results go to state/store.ts, overlays via script/scriptIndicatorOverlays.ts and chart/overlayCache.ts
render — components/ChartCanvas.tsx uses chart-engine (WebGL2 or Canvas2D); 2D layers via components/SceneCanvas.tsx
persistence — data/: local (localStorage), kv (IndexedDB), cross-tab via storage event and BroadcastChannel; sync/liveSync.ts applies remote-tab changes; pending writes flush on pagehide, beforeunload, hidden
alerts — price alerts for the chart symbol, watchAlerts.ts for other symbols, system notifications through notify.ts
devices — sync/: hub link (sync.ts), sections (syncSections.ts), versions (syncModel.ts)
agents — scripts/mcp-server.cjs relays tool calls to the app (mcp/mcpBridge.ts, mcp/mcpTools.ts)
updates — a new service worker takes over and the page reloads once (main.tsx, sw.js)

## INVARIANTS
every AGENTS.md path under src/ and every package-script reference named in a guide must exist (check-docs)
the ui touches localStorage, sessionStorage and indexedDB only through src/data
document root theme values are written only through the setters in the ui state/themeValues module
paperEngine in the ui trading folder has no imports, so it stays a pure module (test/paperEngine.test.ts)

## GOTCHAS
.gitignore ignores web/, temp/, zhars, .tradingplus/, .smoke*, dist/ and packages/tradingplus-ui/public/data/
scripts/sync-hub.cjs is generated: rerun node scripts/gen-sync-hub.mjs after changing packages/tradingplus-ui/syncHub.ts
typescript 7 has no JS API: gen-sync-hub.mjs strips types with vite's transformWithOxc and rewrites the import and export lines to require and exports itself; it throws on any other import or export form in syncHub.ts
tsc on single files (bt:build, lang:build) needs --ignoreConfig because typescript 7 rejects file arguments next to a tsconfig; those use --moduleResolution bundler

## DEBT
all five packages are typechecked: check:ui (ui) and check:pkgs (lang, data-adapters, chart-engine, backtester; each package tsconfig.json extends tsconfig.base.json with noEmit and runs through the ui package's tsc)
vitest covers geometry, backtester metrics, viewport, orderRules, trading format, strategyStats, barColumns, paperEngine, adapters, datastore, examples, sync hub, mcp relay and the PlusScript lexer, parser, checker, vm, ta and strategy; conformance also covers built-ins (math, str, array, color, inputs, fills, shapes), more ta and strategy costs; draw objects, vm edge cases and the ui packages still need tests; coverage about 25 percent of statements (26 percent of lines); untested: chart-engine scale, axisTicks and renderers, backtester run and experiments, ui state, sync, trading, script, chart and components, data providers (yahoo, live) and most broker code
NOT YET SEEN IN A BROWSER (remind the user to check before calling the app production ready): app-held stop loss / target on Navia (Exits armed card, reload resume, Stop loss hit or Target hit with one beep and a market close, manual close, closed tab leaves the position unprotected); logic is unit tested (test/exitLinks*.test.ts) but the real card, sound and a live fill are not
the Exits pending and Exits armed cards say that closing the app leaves the position unprotected (no persistent banner yet); One tap sends cancel, close and modify with no warning; no stale-chunk reload after a deploy (emptyOutDir removes old chunks)
web-llm and wllama load lazily through import() in ai/aiRuntime.ts only (own chunks, outside the first chunk and the service worker precache); web-llm is 6.1 MB, expected for an offline model runtime

## MAP
packages/tradingplus-ui/** → MODULES
packages/*/src/** → MODULES
docs/architecture/modules.json → ARCHITECTURE
scripts/*.cjs → MODULES
scripts/*.mjs → MODULES
.github/workflows/*.yml → ARCHITECTURE
package.json → ENV
pnpm-workspace.yaml → ARCHITECTURE
tsconfig.base.json → ARCHITECTURE
.gitignore → GOTCHAS

# tradingplus-ui

## PROJECT
React 18 and Tailwind v4 app shell for the charting platform; TypeScript, Vite 5, zustand state; offline-first PWA, no backend

## ENTRY-POINTS
src/main.tsx — bootstrap: restores drawing templates and per-symbol drawings from kv, installs a11y, notifications and live sync, mounts App in ErrorBoundary, registers the service worker, warns through a toast when a storage write fails (at most once a minute)
vite.config.ts — plugins react, tailwindcss, hostProxy, syncHub, proxyAsset; base './'; outDir ../../dist; manualChunks react, web-llm, wllama, chart-engine, data-adapters
hostProxy.ts — Vite dev and preview forwarding proxy (/proxy/<host>/<path>?__px=<control>), liveness probe /proxy/__ping, link socket /proxy/__link
public/sw.js — service worker

## MODULES
src/data/ — THE persistence layer; nothing else touches localStorage, sessionStorage or indexedDB
 index.ts — exports bus, local, session, kv, tabShown, visibleInterval
 local.ts — local: sync settings over localStorage with prefix tradingplus., in-memory cache, debounced writes, cross-tab storage events; session: sessionStorage flags
 kv.ts — kv: async IndexedDB store (database tradingplus, store kv), writes coalesced per key and batched in one transaction, read-your-writes while pending, BroadcastChannel tradingplus-data, flush on pagehide
 storage.ts — loadKv, saveKv, loadDrawings wrappers over kv
 datasetStore.ts — named datasets: chunked OPFS files (32768 bars per chunk) with IndexedDB fallback; listDatasets, saveDataset, mergeDataset, loadDataset, loadDatasetTail, loadDatasetBefore, appendBars, prependBars, deleteDataset, datasetSizes
 datasetCodec.ts — pack, unpack (raw Float64 rows), packDelta, unpackDelta (lossless delta encoding), canEncode
 events.ts — bus.change, bus.saved, bus.error; keyedListeners
 hydration.ts — markReady, isReady: sync must not read a store before it was read back
 lab.ts — LAB flag (?demo=true), a leaf
 visible.ts — tabShown, visibleInterval
src/bars/ — bar repository, boot and columns; the UI asks for a window of bars and never touches the dataset store or the provider
 barRepo.ts — openWindow, newerBars, olderBars, liveFeed, fullHistory, savedOlder, storedBefore, archived; Remote {id, step, key, done, end, misses, retryAt}; cursors map per key; stale cache refresh; set-aside blocks '<key>~<first>' keep datasets gapless
 remoteData.ts — bootstrap (active dataset, else first market.defaults(), else demo), makeRemote, parseKey, nativeStep, loadNewer, loadOlder, LATEST_BARS and INITIAL_CANDLES 1000; purgeStaleCaches by provider cacheEpoch; history ends kept in local key historyEnd
 seriesData.ts — toSeriesData(bars, from?, to?): typed-array candle columns in wall-clock time (rt ?? time) for the script runner, optimizer and MCP (test/seriesData.test.ts)
 barColumns.ts — columnsFor(chartId, bars), disposeColumns; Float64 column cache per chart shared by indicator workers; SharedArrayBuffer when cross-origin isolated (SHARED_BUFFERS); tick patch, geometric growth on append, shrink on replay step back, full rebuild when the first bar changes
 barWindow.ts — firstBarAtLeast, firstBarTime: binary searches
 demoData.ts — DEMO_NAME, demoBars (seeded, 1m), demoTick; offline fallback
 intervals.ts — INTERVAL_LIST (1m to 1w), intervalLabel, loadTimeframe, saveTimeframe (local key timeframe; the lab ?demo=true always 1m)
 timezones.ts — TIMEZONES, tzOffsetMinutes (fixed offsets, null = browser local)
src/state/ — app state and theme data
 store.ts — useStore: one zustand store with AppState; slices drawingsSlice, alertsSlice, scriptSlice; theme, accent, editor style and fonts applied at module load
 persist.ts — loaders and savers over local; script editor under one key editor ({text, ind, def}) debounced 400 ms; canvas settings per theme under canvas.v2.<theme>; themedCanvas makes background and grid follow the accent template
 drawingsSlice.ts — drawings per symbol (drawingsBySymbol); undo history capped at 50
 alertsSlice.ts — alert log capped at 200
 scriptSlice.ts — script slice of the store
 scriptHistory.ts — kv key scriptVersions; 50 versions per script
 themeValues.ts — cached themeVar; root CSS writes only through setRootVar, removeRootVar, setRootTheme (check-arch bans direct writes elsewhere)
 themeStyle.ts — accent and editor overrides
 themeFonts.ts — font templates loaded from Google Fonts (cached by the service worker)
 themeTemplates.ts — SYN_KEYS (fn, kw, num, str, com, lit, const), SYN_LABELS, ThemeMode, BUILT_IN palettes (must match styles.css :root), EDITOR_TEMPLATES (12, null style = built-in), ACCENT_TEMPLATES (12, per-mode Surface bg, raised, border, line, hover; null style = default)
 tokens.ts — COLOR: semantic literal colours for stored data (drawings, indicator defaults, canvas defaults); UI chrome uses Tailwind theme utilities or var(--color-*)
 types.ts — shared UI types: ToolType, Drawing, DrawingStyle, LevelStyle, DrawingTemplate, IndicatorType and IndicatorConfig, ScriptIndicator, ScriptDef, ScriptIndResult, PlotSeriesUi, TradeUi, ShapeUi, FillUi, ReplayState, CanvasSettings and DEFAULT_CANVAS_SETTINGS, OrderKind, ToastChange, ToastExtra (toast types live here so state never imports alerts), AlertLogEntry (title, symbol, time, kind, extra), PriceAlert; INDICATOR_LABELS, INDICATOR_COLORS, INDICATOR_PARAM_DEFAULTS
 chartId.ts — DEFAULT_CHART_ID 'main'; indicators and script indicators carry an optional chartId (missing = default chart)
 drawingStyle.ts — TOOL_CAPS per tool (line, fill, extend, middle, text, levels), defaultLevels (fib 13 levels, channel 7), defaultStyleFor, resolveStyle (tool defaults overlaid with the drawing's own style)
src/theme/ — themeReveal.ts: revealTheme(origin, apply) runs a theme change inside a View Transition with a circular clip-path reveal from the last tap (600 ms); no animation without startViewTransition or with prefers-reduced-motion
src/chart/ — chart-side glue between store, engine and scripts
 crosshairStore.ts — setCrosshair, getCrosshair, subscribeCrosshair, useCrosshair, useCrosshairTime, useCrosshairBarTime; external store outside React state so a pointer move renders only subscribed labels
 crosshairSnap.ts — snapCrosshair: pointer px to time and price; magnet off, weak (14 px) or strong snaps to bar OHLC or to the next future bar slot
 altPlot.ts — altPlot: Alt+H horizontal line, Alt+V vertical line, Alt+A price alert at the crosshair
 indicatorScripts.ts — DEMO_SCRIPT (crossover markers), DEFAULT_SCRIPTS: PlusScript sources for sma, ema, rsi, macd, bollinger; stock indicators are ordinary script indicators
 layoutManager.ts — useLayouts (zustand): layouts hold drawings of every symbol plus indicators and script indicators; active layout is the live store, inactive ones are snapshots in kv key layouts; Layout flags demo, lab, origin (another device's view), sid (sync id); init, leaveDemo, create, switchTo, rename, remove, exportState, importState, addCopy
 overlayRuns.ts — runsFor (colour runs per series identity, WeakMap cache, linkTail reuses a stitched live reply), clipRuns (binary-search window clip into subarray views), runOverlay
 overlayCache.ts — scriptPlotOverlays: clipped OverlaySpec polylines for console-script plots
 replayFeed.ts — replayStep, replayCount, replayCut: replay slices the prefix of the full aggregated series and rebuilds only the forming bar from base bars
 replayCutStore.ts — setReplayCut, useReplayCut: replay start-picker cut time shared by all panes
 useChartBars.ts — useChartBars(baseBars, timeframe, replay): { fullBars, bars }; tail-only re-aggregation, replay prefix, setTimeShiftsFromBars
 useReplayClock.ts — advances replay.time by one base step per tick (speed ticks per second), clamps to the data
 useLiveFollow.ts — live and replay follow: turns price AUTO on, keeps the newest candle inside the right margin
 useKeyboardPan.ts — Left and Right arrow pan with eased glide, Shift = 3x, held keys repeat after 260 ms; Caps Lock steps the navigator; replay owns the arrows while active
 useViewportGlide.ts — eased viewport glides (350 to 900 ms), scrollLatest, Alt+Shift+Right; event tradingplus:cancel-glide stops a glide; shift ref carries closeGaps shifts
 viewportMath.ts — clampViewportToBars (zoom-out cap about 2x the data span, left room 20% or 300 px worth while older history can load), timeShiftDelta (closeGaps shift at the left edge, matched by wall-clock rt)
 viewportStore.ts — getViewport, setViewport (setter contract), viewportRef (read-only ref view), subscribeViewport, useViewport, useViewportSelector; viewport lives outside React state
src/script/ — PlusScript glue in the UI
 completions.ts — completionsFor, signatureAt, userSymbols, wordBefore; built-in COMPLETIONS list (keywords, ta.*, math.*, array.*, str.*, input.*, color.*, strategy.*), max 8 items
 editorKeys.ts — editorKey: VS Code style keys for the script textarea (comment toggle, move and copy lines, delete line, indent, auto-pair, Enter indent, select next); uses execCommand to keep native undo
 explainDiagnostic.ts — explainDiagnostic: regex rules turn compiler messages into plain-English hints
 scriptDiagnostics.ts — diagnose: parse, check, compile without running; returns first error with line and col (located by name when the error has no position)
 indicators.ts — computeIndicatorOverlays, clearIndicatorCaches: built-in sma, ema, rsi, macd, bollinger computed incrementally per chartId|indicatorId; state kept after last closed bar, forming bar from a state copy; BoundedMap 48 entries
 scriptIndicatorOverlays.ts — scriptIndicatorOverlays, lowerBound, wallLowerBound (compares rt ?? time): overlays of chart-attached script indicators aligned by wall-clock firstTime, skips results whose dataKey differs
 navSources.ts — dataKeyOf, labelSources, alertSources, tradeSources, reportTrades, reportMeta: navigator and strategy-report sources derived from script results
 optimizerPool.ts — startOptimize: sweep (train split, holdout for best) or walk-forward on a Web Worker pool (workers/optimizer.worker); imports from @tradingplus/backtester
 scriptMerge.ts — parseBundle, mergeBundle: script export and import bundle, never overwrites, clashing id gets a new id
 scriptMergePartial.ts — mergePartial, PARTIAL_WARMUP 500, STATEFUL_RE: stitches a backfill run onto the previous result; stateful scripts always run in full
 scriptTransfer.ts — exportScripts, importScripts: JSON file tradingplus-scripts-<date>.json with scripts and versions
 strategyStats.ts — ReportMeta, Side, sideStats, Report, Bucket, buildReport: pure strategy report maths (statistics per side, equity and drawdown curves, max drawdown, Sharpe and Sortino, buy and hold curve, P&L distribution buckets)
src/trading/ — paper, live broker and imported accounts behind one contract; the UI reads capabilities, never the account kind
 accountAdapter.ts — AccountAdapter {kind, caps {trade, editOrders, real}, blocked, exits, reject, margin, place, marksOf}; ADAPTERS paper, live, imported; currentAdapter (imported report if any, else live when mode is live and a broker is usable, else paper)
 accountTypes.ts — AccountData (open, pending, closed, dropped, orders, realized, balance, loading, error, empty, closeAt, closeNow, removeOrder, confirmCancel), OpenItem, PendingItem (optional modify({ price, qty, type, sl, tp }), sl, tp, qty on waiting orders), OpenItem (sl, tp, setExits, exitIds), ClosedItem, DroppedItem, OrderEvent, OrdersView, EPS, bySym, useQuotes (polls market.quotes every 3 s while visible)
 accountCards.ts — AccountCard, usePaperCard, useBrokerCard, useImportedCard, reportAccounts; every source fills the same card shape; useBrokerCard adds oneTap (the One tap trading switch of the shown login)
 brokerAccounts.ts — useBrokerAccounts: several logins per broker saved in kv key brokerAccounts; switchTo copies credentials back into the provider slots; capture runs 1.5 s after a credential change; BrokerAccount.oneTap = real orders of that login go out with no confirmation (setOneTap), useCurrentLogin returns the shown login
 brokerLayer.ts — data layer of a live broker account: BrokerSource {id, label, sets, need, funds, watch, watchKey, pushed (broker's pushed order updates reload the shown tab), closedCount}, useBrokerSource, useLoginCash, liveBalance, rowsOf; sets cached through shared(), no polling except WATCH_MS 5000 while an order is unsettled; cash read once per account and again when a closed count changes
 chartPrice.ts — setChartPrice, useChartPrice: last chart price pushed from live candles so trade lines follow at once
 fills.ts — useFills(symbol): live executions of the broker account behind the chart symbol; reloads only on onForget
 format.ts — ccyOf (needs the broker registry) and nameOf (instrument label); the pure display helpers are in src/format/format.ts
 importedData.ts — useImportedData: AccountData from the orders store with split-adjusted orders and Yahoo LTP
 ltp.ts — useLtp(syms): Yahoo quotes every 30 s
 orderRules.ts — OrderRules, Segment, ruleError, estimateCharges (NSE rates, pure)
 orders.ts — Order, Account, parseOrdersFile (xlsx or csv/tsv report parse; Upstox BSE scrip codes resolved to NSE symbols through the Upstox symbol list), ORDER_TZ IST, symKey
 ordersStore.ts — useOrders: imported orders, reports, selected holder, broker, imported view flag; kv keys brokerOrders, brokerReports, brokerSelected, brokerName, brokerImportedView; groupOf; syncIn merge or replace; markReady orders
 paperData.ts — usePaperData: AccountData from the paper engine state; closeNow places a market order; setExits and modify edit positions and waiting orders in the paper state
 liveExits.ts — withExits: gives a live broker's AccountData the same sl, tp, setExits, exitIds and modify with exits (an exit order is modified in place and its link follows through exitModified; cancel and re-send only as fallback) (exit orders of a position are its waiting opposite orders, except where exitLinks holds the position's levels: then sl and tp come from linkExits and setExits calls setLinkExits; exits of a waiting order go through setLiveOrderExits); withExits(data, brokerId)
 paperEngine.ts — pure paper engine with no imports (test/paperEngine.test.ts covers it): PaperState, emptyPaper, fill, tick, sweepBar (replays a candle's low and high against resting orders and exits, filled at their own price), levelError, restingType; closed list capped at 500, marks at 200
 positions.ts — Pos, Trade, yahooId, tradesOf (closing order paired FIFO with its lots), openLotsOf, positionsOf (FIFO)
 shared.ts — shared(key, ttl, load): one cached request per key (BoundedMap 64); onForget, forget(prefix), ordersChanged (drops each broker module's staleKeys now and after 3 s); cache cleared on credential change
 exitLinks.ts — emulated stop loss and target for brokers whose module has `emulated` (adapter exits=false): placeWithExits sends a plain entry, no polling: a price-stream watch per link reads emulated.netQty only when the price reaches the entry, stop loss or target level (at most one read per 5 s per link), after the fill only holds the levels in the link (the broker never gets a stop or target order), and when the price reaches one sends one MARKET close for the held quantity (a failed close is retried by timer every 5 s up to MAX_CLOSE_TRIES=3, each failure a loud toast, the last one says close the position yourself; the entry is never retried), ends the watch when flat (two empty reads, nothing to cancel); links persisted in kv exitLinks, expire after 20 h (a 10 min sweep started with the watches settles expired links, so they end with a toast even when no tick comes), an interrupted arming is dropped with a toast; with the app closed nothing protects the position; linkExits(broker, sym) and setLinkExits(broker, sym, c) read and edit an armed link's levels; moveExit(m, sym, k, price) sets the link level; setOrderExits creates, updates or removes the link of an already waiting entry order (matched by order id, phase entry only); resumeExitLinks, tickExitLinks, haltExitLinks; a tick that reaches a stop loss or target level is latched (hits) and an exit read blocked by the 5 s retry wait is retried by timer, so a bounce back before the broker read still closes the position; a settle call that arrives while another is running is queued and drained after it (busy guard never drops a level hit); a lost price feed (stream onState false) toasts once, and its return toasts quietly; 3 unreadable position reads in a row on an armed link toast 'Cannot read position'; one checkExits guard (size above zero, usable price, stop loss and target on the right side) for every entry and one track() that makes and watches a link
 splits.ts — useSplits (kv brokerSplits, brokerSplitsChecked; recheck every 90 days), useSplitsFor, useChartSplits, refreshSplitsNow, adjustOrders (orig keeps broker qty and price); fetched from Yahoo chart events=split
 tradeSettings.ts — useTradeSettings (kv tradingSettings): capital 100000, qty, product I or D, brokerage 20, profiles (demo leverage and charges per kind: crypto, forex, stockI, stockD, future, option, other)
 trading.ts — useTrading: paper accounts (kv paperAccounts meta, paperTrading for main, paperTrading:<id> others), mode (never persisted, starts paper), broker, draft Ticket; exportPaper, importPaper, paperRev for device sync; paperMargin, paperFunds, kindOf, profileOf, warmKinds, warmFor (the demo account's own margin and charges per kind of instrument: leverage, charge percent and flat fee from the user's tradeSettings profiles; the kind comes from the provider's info().type), paperReject, placePaper, usePrice (3 s poll), usePaperTicker (feeds prices to every paper account; polls every 15 s while the tab is hidden and on return, and when a symbol was not priced for over 10 s replays its 1m candles through sweepBar; seenAt is per symbol and in memory only; one poll runs at a time, a poll that fires while another is in flight is skipped); brokerUsable, pickBroker, liveBrokerNow, exitsAllowed, exitsOffered, tradeKey (symbol's own broker), brokerMargin (symbol's own broker), snapPrice, snapTicket, useOrderRules, exitModified (bridges liveExits to exitLinks.moveExit), placeLive (calls ordersChanged)
 tradingLayer.tsx — AccountScope (kind paper, live, imported), useAccount, AccountView {kind, data, summary, card, adapter, caps}, useActiveKind, useAdapter, investedOf, pnlOf; imports ./brokers and ./brokerAccounts for registration
 xlsxLite.ts — readXlsx: dependency-free first-sheet reader (zip central directory, DecompressionStream, DOMParser)
 brokers/ — one folder per broker (flattrade, navia, upstox), each with data.ts, index.ts, orders.ts
  tradingApi.ts — the one import path for components into the trading folder: broker and paper-engine facts (isIndianSym, levelError, restingType, contractOf, brokerMark) plus re-exports of the stores, splits, orders, settings and trading hooks they read (check-arch fails a component that imports brokers/, paperEngine values, paperData, exitLinks or liveExits directly); the account itself (rows, label, cancelRow, place, margin) is read through useAccount or the adapter
  registry.ts — BrokerModule contract {id, indian, mark, key, contract, margin, place, useData, fills, staleKeys, rows, cancelRow, emulated {netQty, send} on flattrade and navia; navia names an order 'tsym|side|type|price|qty|tag' because its PlaceOrder reply has no order number}; registerBrokerModule, listBrokerModules, getBrokerModule, moduleOfSym, isIndianSym; types only so no import cycle; shared code never names a broker
  index.ts — registers upstox, navia, flattrade; adding a broker = its folder here and in data-adapters/src/brokers/ plus one entry
  upstox/ — data.ts (useUpstoxData, upstoxFills; sets positions, holdings, orders, gtt, today, past; past trades cached 10 min, others 30 s; history paged 100 per page over 3 financial years), orders.ts (upstoxKey, upstoxMargin, placeUpstox: plain order, or a GTT MULTIPLE order when stop loss or target is set; liveRows, cancelLive, modifyUpstox for LIMIT, SL and SL-M orders; GTT has no modify), index.ts (module; indices cannot be traded)
  navia/ — data.ts (useNaviaData; pushed: onNaviaOrder; sets positions, orders, status, trades; a fill price is TradeBook TradePrice, never Price, which is the limit price of the order; activity log rows grouped by ordno into a timeline; working order = status code 1111; retries StatusCode 8 twice after 1.5 s), orders.ts (naviaTarget NSE equity only, naviaMargin, placeNavia: no stop loss or target, IsSquareOff flag when closing a position; every order carries a unique remarks tag that finds it again after a modify), modify.ts (modifyNavia: new price or trigger of a waiting order; always sent as the order's own type, because Navia has no stop orders: a limit past the last price fills at market; cl_ord_id changes), index.ts
  flattrade/ — data.ts (useFlattradeData; sets positions, holdings, orders, trades; all reply values are strings; pushed: onFlattradeOrder), orders.ts (flattradeTarget 'flattrade:<exch>:<tsym>:<token>', placeFlattrade: no stop loss or target), modify.ts (modifyFlattrade: new price or trigger of a waiting order), index.ts (no margin call, the exchange checks it)
src/workspace/ — user content stores
 journalStore.ts — useJournal (kv journal, writes debounced 400 ms, flush on pagehide); trade and strategy entries with tags, rating, outcome, fields, screenshots; metricsOf (planned RR and result in R), effectiveOutcome, blank, STATUSES, shrinkImage (JPEG, max 1280 px), captureChart (window event tradingplus:capture, 4 s timeout)
 notesStore.ts — useNotes (kv chartNotes, debounced 300 ms, flush on pagehide); ChartNote pinned to symbol, bar time and price; during replay a note shows when the cursor reaches its at time
 watchlistStore.ts — local key watchlist; getWatchItems, setWatchItems, toggleWatch, useWatchItems, useIsWatched, watchKey; default list = every provider's default symbols; an emptied list stays empty
src/mcp/ — MCP bridge client; every tool runs in the page on the app's own data, scripts/mcp-server.cjs only relays
 mcpBridge.ts — startBridge(spec, host): opt-in via ?mcp=<port>.<token>; EventSource to 127.0.0.1:<port>/events, results POSTed to /result
 mcpLog.ts — mcpLog, useMcpLog: status (off, connecting, connected, error), tool names, last 100 calls
 mcpTools.ts — Host {getBars, getSymbol, select}; tools datasets, use_dataset, dataset_info, get_bars, summarize, run_backtest, sweep, walk_forward, monte_carlo, final_holdout, save_experiment, list_experiments, get_experiment, compare_experiments, annotate (drawings with id mcp-), render_chart; kv keys mcp.holdout and mcp.experiments; imports @tradingplus/backtester
 rails — the last 30% of every dataset is a holdout that only final_holdout reads, once per dataset and script; strategies must set commission_value and slippage; seed defaults to 1
src/sync/ — cross-tab live sync, device sync through the hub, template import and export
 liveSync.ts — installLiveSync: applies remote-origin local and kv changes from other tabs (favTools, favIntervals, favBarHidden, keepLeftEdge, indicators, scriptLib, scriptIndicators, theme, priceAlerts, chartNotes) to the stores
 sync.ts — useSync: device identity, links with per-link keys, peers, sharing flag, per-peer choice (mode all, public, custom), presets, change log; hub messages link-request, link-accept, link-decline, link-end, relink, sync; layouts-req and layouts-res fetch another device's layouts as a view; edits sent about 200 ms after store changes plus a 2 s timer; sections above 2 MB sent in parts; allowedSecs
 syncModel.ts — pure item versioning: track, entries, merge, hash; newest stamp wins, deletion is a tombstone, ties broken by device id
 syncSections.ts — SECTIONS map: templates, scripts, watchlist, notes, journal, alerts, drawings, orders, paper, credentials, appearance, toolbar; each with ready, refs, read, valid, write; meta in kv syncMeta:<device id>; drawings versioned per layout slot; localEdits, everything, applyEntries, available
 syncConfig.ts — Sec labels SECTION_LABELS, PRIVATE_SECS (credentials, left out in public mode), device kind detection MY_KIND, saved identity under local key sync, Finder, SyncState type
 syncTransport.ts — socket and REST flags, sendText (WebSocket, else POST /sync/send)
 syncConnect.ts — connectHub: WebSocket to /sync/ws on the page host, then localhost:24730 and 24731, then server-sent events /sync/events with POST; backoff up to 30 s; parks when another tab holds the connection (close code 4001)
 syncBulk.ts — copyCandles and copyModel from a linked device in pages over the keyed channel (candles 20000 per page, model 768 KB chunks, 60 s wait); useBulk job state; refused when the peer shares chosen items only
 templateTransfer.ts — parseTemplate, exportTemplate, describeTemplate, describeCurrent, applyTemplate: whole-workspace JSON file (app tradingplus, kind template); sections layouts, scripts, drawingTemplates, watchlist, appearance, toolbar; scripts merged, the rest replaced; not available in the test lab
src/ai/ — opt-in local assistant, no server
 aiRuntime.ts — chat(messages, onProgress, onToken, opts); backend webgpu (web-llm, MODELS coder Qwen2.5-Coder-1.5B or qwen3) else wasm (wllama, Qwen2.5-Coder GGUF) else none; model downloaded once after consent, cached by the browser; local keys aiModel, aiThink; Qwen3 thinking off by default (/no_think)
 chatParts.ts — parseParts (text, think, fenced code, streaming aware), stripThink
 chatStore.ts — sendChat, stopChat, clearChat, regenerate, useChat; PlusScript system prompt; local key aiChat keeps the last 40 finished messages; history 6 messages; editor script (max 3000 chars) attached when the question asks for it
src/dev/ — bench and test lab
 prof.tsx — only with ?bench=1: withProf (React Profiler per component), profNote, profStart, profEnd, window.__axp hook for axis timings
 testLab.ts — ?demo=true lab: fake provider 'demo' with scenarios young, deep, limit, flaky, sessions, join, gap, gaps; setupTestLab, startTestLab (remembers the user's dataset in local key labReturn), playScenario, runChecks, sampleCsv; all datasets named demo:* removed on every start
src/App.tsx — App: bootstrap(startTestLab) then ProxyGate, SessionGate, GlobalTooltip and ChartApp; Splash until ready; ChartApp owns baseBars (gap-closed by createGapCloser), timeframe, chartType, symbol and dataset state, wires the hooks (useChartBars, useViewportControl, useViewportGlide, useOlderHistory, useLiveFeed, useDatasets, useNavSources, useSidePanels, usePriceAlerts, useWatchAlerts, useReplayClock) and passes grouped props to ChartStage; side panels in a column right of the stage (console stays mounted), phone layout uses MobileNav and a bottom sheet whose height is the CSS variable --sheet-h on the App root (55% of the screen, or the whole screen after the sheet's fullscreen toggle; every side panel uses max-md:h-[var(--sheet-h)])
src/components/ — one file per UI piece plus use*.ts hooks; shared registries lazyViews.tsx (lazyView wrappers: ReplayPicker, ReplayBar, LabelNav, ChartNotes, FloatingToolbar, Shortcuts, SyncDialog, OrdersDialog, OrdersOverlay, TradeLines, TradeWidget, AccountPanel, Watchlist, TradeMenu, MobileNav), lazyPanels.ts (ImportDialog, InputsDialog, ObjectsPanel, AlertsPanel, McpPanel, AiChat, StrategyPanel, JournalPanel, ConsolePanel), lazyDialogs.tsx (SymbolSearch, DataDialog, TemplateDialog, DrawingSettings, IndicatorSettings, AlertEditDialog, CanvasSettingsDialog; warms SymbolSearch after 3 s); heavy views load on first use
 ChartStage.tsx — chart column; the only subscriber to the viewport store (useViewport) so a pan step does not re-render ChartApp; builds overlays (built-in indicators, console script plots, hlines, script indicators) twice: clipped to the time window for drawing and unclipped for the legend; renders ChartCanvas, overlays, DrawingOverlay, axes, SubPanes for non-overlay script results, seam and history-end markers
 ScriptIndicatorRunners.tsx — ScriptIndicatorRunners(bars, chartId, dataKey): dataKey is the key the bars really belong to (useScriptWindow runnerKey), firstTime is wall-clock (rt ?? time), a dataKey change forces a full run; one Runner and one plusscript worker per visible chart-attached script indicator; live mode, bars sent as columnsFor subarrays of exactly b.length; runs throttled 16 ms on bar change; run sequence number drops stale replies; tail replies (tailFrom) stitched onto the previous result when firstTime, dataKey and series count match (linkTail), else a full run is forced; writes setScriptIndResult and setScriptIndStatus (loading, running, done, error); disposeColumns on unmount
 ChartCanvas.tsx — WebGL ChartRenderer canvas; draws only when a dirty flag is set, checked once per frame by a persistent rAF loop (plus a synchronous redraw in a layout effect); bgcolor and fill bands registered by the under children through ShadeContext (shades store) and drawn behind candles; crosshair lines are two divs moved by ref transform (no React render per mouse move); wheel zoom accumulated per frame, Shift+wheel pans with easing; window events tradingplus:snapshot (Ctrl+Alt+S, PNG download) and tradingplus:capture (MCP render_chart and journal screenshot, composites the scene canvas); pointer gestures in useChartPointer, crosshair tracking in useCrosshairTracking, bench in useChartBench; volume pane only while a visible volume indicator exists
 drawing/ — canvas helpers for drawings
  types.ts — DragState, HDef (handle: x, y, shape circle, square or rsquare, apply), Px, Tip, Geo {segs, fills, labels, tips}
  geometry.ts — buildGeometry(tool, pts, w, h, style, priceAt, timeAt, barSec, selected): pixel-space geometry used for both painting and hit-testing, so they cannot drift; lsLevels (long and short target and stop), extendLine (extension reaches BIG 5000 px past the viewport), pointInPoly, distToSegment; tools hline, vline, trendline, path (arrow head), dateprice, long, short, rect, fib, channel (parallelogram anchored in chart space)
  handles.ts — buildHandleDefs(d, toPx, toData): circles = corners, squares = edge midpoints; custom layouts for long and short, dateprice, rect, channel; other tools one handle per point
  canvasNodes.ts — outlinedText, paintTips, paintText
  paintDrawing.ts — createDrawingPainter: paintShapes, paintDrawing, paintHandles, long and short real outcome path (closes after entry, cut at the first touch of target or stop)
 useSidePanels.ts — one side panel open at a time (console, strategy, mcp, ai, accounts, watchlist, alerts, objects, journal); the order panel (trading draft for the chart symbol) shares the column and covers Accounts; event tradingplus:open-console and tradingplus:close-ai; ?mcp opens the MCP panel; returns the rail props
 useDatasets.ts — datasets and provider symbols: selectDataset, openRemote (per native step, reaches back to the saved left candle after an interval change), syncRemote (only candles newer than the last stored), removeDataset (also @ and ~ caches), importBars, MCP bridge start from ?mcp, opens the real default symbol when the proxy comes up while demo candles show; HISTORY_CHUNK_MAX_BASE 100000
 useOlderHistory.ts — while a strategy script is active loads every older stored candle at once (storedBefore, store only, no API); pages older history from the provider near the left edge (chunk LATEST_BARS times the step ratio), HISTORY_MAX_BARS 400000, prependOlder shifts the viewport by the closeGaps delta, offers set-aside saved candles (showSaved, seams), shows the end-of-history notice once per key
 useLiveFeed.ts — live updates: 5 s poll while Live is on and no socket, provider stream through liveFeed, minute reconcile for tick feeds, minute refresh with Live off, demo ticker every 700 ms; all stop in replay; hidden tabs poll only with a price alert on the open symbol
 useSymInfo.ts — legend metadata (label, kind, source and step, market open) refreshed each wall-clock minute
 useViewportControl.ts — onViewport clamps through clampViewportToBars; sticky price auto-fit (AUTO); onFitPrice, onFitTime (5.75 px per bar)
 useInitViewport.ts — first view of a chart or timeframe (8 px per bar, newest bar at the right margin, AUTO on); keepLeftEdge keeps the panned view across an interval change
 useChartJumps.ts — replayFrom, goToLabel, focusTrade, replayTrade
 useNavSources.ts — navigator, alert toast and strategy report sources from script results; opens the report when trades go from 0 to some
 useScriptWindow.ts — candles scripts run on: a strategy (useHasStrategy) runs on every bar the chart holds, otherwise the window starts at 3000 bars and grows with the view up to 20000; saved anchor per symbol and interval (scriptAnchorRef, 16 entries) so the worker snapshots stay index aligned; scriptOffset from scriptBarCount; runnerBars cut at the view's right end plus 500 (quantized, via viewport selector); runnerKey = dataKey of the bars in runnerBars (the old key while bars still lag a symbol or interval change)
 useStrategyScope.ts — STRATEGY_RE, useHasStrategy: true while a strategy sits in the console editor or on the chart; makes scripts run on all stored candles
 useSplitBars.ts — useSplitBars: finds the jump of each Yahoo split in the bars and divides earlier bars by the ratio (volume multiplied), cached per signature
 useOrderNav.ts — navigator Orders and Notes sources, onGoOrder (interval chosen by order age: 1m, 5m, 15m, 1h, 1d), pending jump waits until the symbol and interval settle, parks on the oldest candle while older history loads
 useWatchlistKeys.ts — Up and Down arrows step the chart symbol through the stored watchlist with the panel closed; yields to inputs, modal dialogs, open dropdown layers and replay
 useVerticalBar.ts — phones only: a toolbar wider than the chart minus the price scale gets class bar-v (a column)
 useScriptRunner.ts — owns the console's plusscript worker: run, partial re-run (mergePartial when only newer bars were added, not live, not STATEFUL_RE, same script and inputs, no draws or trades), stop (terminate and recreate the worker), automatic re-runs on live, replay, input edits and script window growth (350 ms), only after the user ran once (hasRun); writes results into the store; attachRef called after each success
 useScriptLibrary.ts — console Scripts dropdown state: delete confirmation, version counts (scriptHistory), newScript, openScript (links the library script so Run updates it), import and export reporting, output pane toggle (local key consoleOutputHidden)
 useGrowOnly.ts — ref callback for tabbed dialogs: height only ratchets up to the tallest content, capped at max
 useFullscreen.ts — store override appFullscreen, else Fullscreen API or an F11 size match (md and up)
 useConsoleResize.ts — console column width 280 to 900 (default 416), drag its left edge, double-click resets; local key consoleW
 useChartPointer.ts — pointer gestures on the candle canvas: drag pan coalesced per animation frame with inertia, vertical dead zone 28 px so AUTO price survives, two-finger pinch zoom, Ctrl+drag marquee select, touch hold (phone pins the crosshair, wider screens open the price menu); rebases a running drag on event tradingplus:time-shift
 useChartBench.ts — only with ?bench=1: auto-pan for 5 s, reports fps, p95 and max frame time in an overlay, window.__opbench and a copy button
 useAxisTicks.ts — time ticks (xTicks, gridX), price grid (gridY) and price axis width fitted to the widest label (min 44); text widths measured on one shared canvas context with capped caches
 useAccountRows.ts — AccountRow list of every account (demo, real broker, imported report, All imported) with active flag, select, settings flag and remove (Delete or Log out)
 useCrosshairTracking.ts — window-level pointer tracking that moves the crosshair divs (no React render), per-frame coalescing, magnet snap through snapCrosshair only while drawing or dragging a drawing (Ctrl flips the magnet); sub-pane hover gives time only; isPhone; event tradingplus:aim
 useAccountItems.tsx — account menu rows (PopupItem) with settings and delete or log out buttons, plus dialogs (TradeSettingsDialog, confirmation Modal) to render outside the menu
 AccountPanel.tsx — trading hub: AccountScope, account card (switch account menu, New account flow, Performance, Deposit and Withdraw modal, refresh, One tap trading switch under the badge) and AccountOrders of the shown account; Trade button fires OPEN_ORDER_EVENT
 AiChat.tsx — AI chat side panel: consent gate (local key aiConsent) before the first model download, backend badge (WebGPU or CPU), model picker and Think toggle for webgpu, prompt suggestions, composer; inserting code sets the script and opens the console (events tradingplus:open-console, tradingplus:close-ai)
 AlertEditDialog.tsx — edit modal for a price alert (store alertEditId): condition, price, trigger once or every, expiration presets, name and message view; Save calls patchPriceAlert, trash removes
 AlertOverlay.tsx — alertcondition() markers: amber triangles along the chart bottom painted through useScenePaint (layer 5); respects canvas settings alertLines, alertLinesColor, alertsOnlyActive (latest firing per title)
 AlertsPanel.tsx — right alerts panel: segmented tabs Price (cards with accent bar, chart symbol first, chips for condition, trigger, expiry; firing count in the header), Indicators (WatchAlerts) and Log (store alertLog, newest first, grouped by Today, Yesterday or date, Clear; each entry renders as the same ToastCard as the live toast, buttons hidden)
 AlertToasts.tsx — toast stack (portaled to document.body, fixed bottom-left: 20px from the edge in fullscreen, 64px from md up otherwise to clear the left rail, lifted 45px plus the safe-area inset below md to clear MobileNav; z-login so it shows above modals) for script alerts firing on the newest bar while live or replay runs, plus order toasts through PRICE_EVENT; per-source watermark and seen set so history never toasts; each toast writes alertLog with its kind and extra, beeps at the Settings volume and raises a system notification when the page is unseen; collapses several into Show more N; exports ToastCard, Toast, fireToast, fireTestToasts, fireAllTestToasts (one sample of every toast kind, Settings → Testing); TOAST_MS 20000, MAX_TOASTS 20
 AxisBar.tsx — interactive axis strip: wheel zoom at the cursor, drag zoom (price anchored at the centre), Shift+wheel pans time, drags coalesced per animation frame, double-click fit through onFit
 BgColorOverlay.tsx — Pine bgcolor(): translucent full-height bands registered through useChartShades and drawn by the WebGL pass behind the candles
 BrokerLoginModal.tsx — login popup of one broker (Flow from ConnectFlow), opened from New account and Data sources
 CanvasSettingsDialog.tsx — Settings modal with pages Theme, Editor, Symbol, Scales, Canvas, Alerts and Testing (only with ?testing=true; the page is lazy-loaded from canvasTestingPage.tsx); drafts apply on Ok, Template menu resets to THEME_DEFAULTS; pan step and keepLeftEdge are applied on Ok as well
 canvasSettingsParts.tsx — Row, CheckRow, Color and shared style strings of the settings pages
 canvasTestingPage.tsx — dev-only Settings → Testing page (test toasts, Show all samples, dialog and popup galleries); lazy-loaded by CanvasSettingsDialog
 canvasThemePages.tsx — ThemePage (mode, accent templates, custom accent and surface colours, fonts) and EditorPage (editor font, templates, syntax colours); changes apply at once through revealTheme
 ChartLegend.tsx — top-left legend: symbol line (watchlist star, kind, market open, source, SharedArrayBuffer badge, bar count or loading) and OHLC plus volume at the crosshair bar, built-in indicator rows, console script and script indicator rows; memoized so pan frames skip it (sameLegend)
 ChartNotes.tsx — chart notes pinned at the crosshair or the replay cursor (event tradingplus:note, from the crosshair menu); auto-attaches refs: bar OHLC, visible script indicator values, orders on the bar; tags entry, exit, mistake, idea, news; in replay a note shows when the cursor reaches it; Ctrl+Enter saves
 ChatMessage.tsx — one AI chat message: user bubble, assistant parts from parseParts (think, code, text); CodeBlock runs diagnose for a syntax check with Fix (asks the model), Copy and Insert; Regenerate on the last reply
 Chip.tsx — the rounded tab chip of the phone sheets
 ColorPopover.tsx — colour button with palette popover (portal, placePopup): opacity, thickness, line style; exports LineStyle, lineOf, flagsOf, LineSample
 ConfirmDialog.tsx — small danger Modal: Esc cancels, Enter confirms
 ConnectFlow.tsx — Flow: the connect steps a provider declares in ProviderApi.connect, one form per step
 ConsolePanel.tsx — PlusScript editor panel: toolbar (run, stop, clear, live mode, Scripts dropdown, version history, inputs settings, delete), addToChart (Run = save the script, create or update the linked chart script indicator, add a version, clear the console plots); uses useScriptRunner and useScriptLibrary
 ConsoleSplit.tsx — editor over output with a draggable divider (local key consoleSplit, default 0.9, range 0.08 to 0.92, double-click resets); EditorBinding keeps typing from re-rendering the panel
 CrosshairLabels.tsx — CrosshairPriceLabel and CrosshairTimeLabel: HTML tags moved straight onto the DOM by a crosshairStore subscription (no React render); mount inside the axis bars
 CrosshairMenu.tsx — the + button beside the price label and the right-click price menu (event tradingplus:price-menu, openPriceMenu): price alert, buy and sell (paper order placed at once, live only opens the ticket), order ticket, horizontal line, note, close position; shortcuts Alt+Shift+B and Shift+T
 DataDialog.tsx — Data sources modal: local proxy banner (ProxyModal), one card per registered provider API (badge, Connect or Disconnect, BrokerLoginModal) with its stored datasets folded underneath, imported files card; search, CSV and JSON export per dataset, delete, Clear cached data (never imported files or the chart symbol), browser storage quota line; nothing provider specific
 DragHandle.tsx — shared drag grip: owns pointer capture, move and release; caller decides what moving means through onStart, onMove, onEnd
 Dropdown.tsx — themed replacement for native select (variants compact, field, bare); menu placed with placePopup from its measured size; options with desc and hint; Esc closes
 DrawingSettings.tsx — drawing settings dialog (store drawingSettingsId) with tabs Style, Text, Coordinates, Visibility on a draft; Template menu saves, applies, reorders (drag) and deletes drawing templates, Reset settings; commitDrawing on Ok
 drawingStyleTab.tsx — Style tab: levels, fib diagonal, line, middle line, extend, background, dateprice info rows; driven by TOOL_CAPS
 drawingSettingsParts.tsx — Draft type, Row, Check, inputCls, FONT_SIZES, toLocal and fromLocal time conversion
 drawingOtherTabs.tsx — TextTab, CoordsTab, VisibilityTab of the drawing settings dialog
 DrawingOverlay.tsx — drawing interaction layer over the chart (points stored in wall-clock time: toPx projects chartTime, toData returns realTime): tool placement (touch aims with a movable crosshair through event tradingplus:aim, tap places), magnet snap to bar OHLC or future bar slots (Ctrl flips it), hit-testing on pixel geometry, move and handle drags with undo push, group move, Delete, Ctrl+Z, Enter finishes a path, right click cancels; paints through ScenePaint (dragged drawings on the top layer); mounts DrawingToolbar and GuideBar; replays wheel events to the chart canvas
 DrawingToolbar.tsx — quick-edit pill for the selected drawing (templates, line, fill and text colour, width, line style, settings, lock, delete, clone, hide); draggable, offset kept across selections in savedOff; phone bottom sheet for More
 DrawObjectsOverlay.tsx — script box, label, line and polyline objects painted through useScenePaint (layer 4); x is a bar index of the script window or a time with xloc.bar_time; dense zoom skips overlapping labels
 DropZone.tsx — file drop target of the import dialogs: DropZone, DROP_LABEL, dropTone, TypeBadge
 EditorHighlight.tsx — syntax colouring layer under the transparent script textarea; virtualised to visible lines, per-line token cache (BoundedMap 4000), block comment state per line
 ErrorBoundary.tsx — render crash recovery screen with Try again and Reload
 Field.tsx — shared form controls: fieldCls, fieldFull, areaCls, GHOST_BTN, Toggle, TextField, NumberField, stepKeys (arrow stepping, Shift 10x) and DateField (calendar popover, kinds date, time, datetime)
 FillOverlay.tsx — Pine fill(): band between two plotted series registered through useChartShades and drawn behind the candles
 FloatingToolbar.tsx — favourite drawing tools pill: draggable grip, drag to reorder (reorderFavTools), Alt+1 to 9 titles; hidden in replay or when the bar is hidden; uses useVerticalBar
 GuideBar.tsx — guide bar on top of the chart while a tool waits for input (step chip, one line of text, extra buttons, cancel); used by drawing and replay start
 HistoryEndMarker.tsx — end-of-history notice for reasons start, limit and cap: a dino button at price 0 before the oldest candle toggles a card pinned left of it; optional Show older saved data action
 HostScene.tsx — SceneCanvas for the whole chart column (plot, axes and sub-panes are regions of it); the top canvas exists only while store drawingDrag is set
 Icon.tsx — inline Lucide icon from the generated ICON_PATHS, custom icons from toolMeta CUSTOM_ICONS; currentColor stroke
 ImportDialog.tsx — CSV and JSON import modal: drop or browse, parseByName, shows range, median spacing and gap warnings, mode replace, append or merge when merge is possible
 IndicatorSettings.tsx — settings modal of a built-in indicator (store indicatorSettingsId): length params and colour
 InputsDialog.tsx — script inputs modal for the console script or one chart script indicator (indId): groups by group=, rows by inline=, kinds bool, enum, time, color, number; active= greys dependent inputs; Defaults resets
 IntervalDialog.tsx — type-to-change interval box (digit typed on the chart): 5, 4h, d, 1w; only INTERVAL_LIST values resolve
 JournalEditor.tsx — one journal entry editor: title, trade fields (side, entry, stop, target, exit, outcome) or strategy status, rating, tags, markdown text with preview and toolbar, screenshots (capture, paste, drop, zoom); autosaves 500 ms after typing and on close
 JournalPanel.tsx — journal side panel: tabs Trades and Strategies, win rate, total and average R, search and tag filter, pinned first, New, quick entry from a chart screenshot, Markdown export; opens JournalEditor
 journalUi.tsx — journal class strings, KINDS, OUTCOMES, fmtR, readFile, Md (small markdown view with clickable checklists) and Num
 LabelNav.tsx — chart navigator bar: kinds labels, alerts, strategy, orders, notes; prev and next across times, Replay from here, collapsed icon by default; events tradingplus:collapse-nav, tradingplus:expand-nav; stepRef serves Caps Lock+Left/Right; phone picks the kind in a modal
 LayoutMenu.tsx — TopBar layout switcher: switch, rename, delete with a ConfirmDialog listing what is removed (SectionRows), create empty layout, export and import template (TemplateDialog); block mode portals the list on phones
 LegendRow.tsx — one legend row of an indicator: title, params, status, bar count, values at the crosshair, hover buttons (show, settings, alerts, source, remove); exports statusOf, paramsOf, btn
 lazyDialogs.tsx — lazy wrappers SymbolSearch, DataDialog, TemplateDialog, DrawingSettings, IndicatorSettings, AlertEditDialog, CanvasSettingsDialog (with ModalGallery); exports DATA_SOURCES_EVENT; warms SymbolSearch after 3 s
 lazyViews.tsx — lazyView wrapper factory and lazy ReplayPicker, ReplayBar, LabelNav, ChartNotes, FloatingToolbar, Shortcuts, SyncDialog, OrdersDialog, OrdersOverlay, TradeLines, TradeWidget, AccountPanel, Watchlist, TradeMenu, MobileNav
 McpPanel.tsx — MCP side panel: bridge status, served tool names, log of received calls (args, result, ms) from mcpLog
 MobileDrawSheet.tsx — phone drawing tools sheet: search, tabs Favorites and tool groups, star favourites, options magnet, lock all, hide all, remove all, show favourites bar
 MobileIntervalSheet.tsx — phone interval sheet: search, tabs Favorites, Minutes, Hours, Days, star favourite intervals
 AxisTicks.tsx — PriceTicks (region price) and TimeTicks (region time): axis labels painted on the shared scene canvas through useScenePaint
 Wheel.tsx — phone looping wheel picker (row 24 px, snap scroll); picks only after the scroll settles for 300 ms, tap opens the full list
 Watchlist.tsx — watchlist panel: quotes through market.quotes every 15 s while visible (visibleInterval), drag to reorder, remove, add through SymbolSearch; list lives in watchlistStore
 WatchAlerts.tsx — Indicators tab of the alerts panel: per alert-raising script indicator (HAS_ALERT) the symbols it watches, add only symbols with a market.stream feed
 TradeWidget.tsx — order launcher: owns the draft Ticket, validation (check), paper placement and live placement through a confirmation Modal (skipped when the login has One tap on) (live orders with SL or TP go as GTT), live order rows with cancel; panel floats on the chart or is portaled into a dock; opened by event tradingplus:open-order (OPEN_ORDER_EVENT); Esc closes
 TradeSettingsDialog.tsx — trading settings modal over useTradeSettings: demo capital, demo margin and charges per kind, default quantity, brokerage, default product
 TradeOverlay.tsx — strategy trades drawn through the shared exec painters (execPaint.ts), layer 3
 TradeMenu.tsx — TopBar tinted Sell and Buy buttons (fires tradingplus:open-order) and the account pill (avatar with a green dot on a real account, name beside balance; the name hides below xl) with its menu (AccountMenu.tsx, the same Switch account popup as AccountPanel: useAccountRows, useAccountItems, NewAccountFlow)
 AccountMenu.tsx — Switch account popup shared by TradeMenu and AccountPanel: header with New, one row per account (useAccountRows, useAccountItems) spaced by a gap, owns the settings and delete dialogs and NewAccountFlow; always mounted, popup shows while open
 TestLabPanel.tsx — test lab bar (?demo=true): case menu from SCENARIOS, prev and next, Auto run with a Yes or No verdict per case, data checks (runChecks), Fail every lab request flag (lab.offline), sample CSV download; event tradingplus:lab-open
 Toolbar.tsx — left rail: favourites bar toggle, grouped drawing tools flyout (TOOL_GROUPS) with star favourites, magnet (off, weak, strong), lock all, hide all, remove all
 TemplateDialog.tsx — Template modal with tabs Export and Import: pick sections, JSON file drop; uses describeCurrent, describeTemplate, exportTemplate, applyTemplate from sync/templateTransfer
 TableOverlay.tsx — script table.new and table.cell objects as a screen-anchored grid (position.*), not tied to bars
 syncUi.tsx — shared sync dialog styles and data: MODES, GROUPS, PROMISES, ago, signature and summary of layouts, Heading, Avatar
 SyncServer.tsx — Address (URL to open on the other device) and ServerAddress (finder: other servers found automatically, Discover devices, 6-character code fallback after 10 s)
 SyncDialog.tsx — Sync devices modal (event SYNC_EVENT, opens by itself on a link request): this device name and Sync toggle, link requests with per-peer settings, ServerAddress, Devices, YourLayouts, recent changes log, PROMISES
 SyncDevices.tsx — Devices list (state, settings, Disconnect or Connect, peer layouts View, SyncCopy; polls peer layouts every 4 s, 30 s over REST) and PeerSettings (mode all, public, custom, sections, templates)
 SyncCopy.tsx — copy candles or the AI model from a linked device (syncBulk), optional imported files, progress and Cancel
 SyncBadge.tsx — badge on the sync icon: link requests in red, else devices found
 SymbolSearch.tsx — symbol search modal over market.search (debounce 300 ms): category chips (All, Stocks, Funds, Futures, Options, Forex, Crypto, Indices), futures and options group by underlying, results grouped per provider and instrument with +N listings, watchlist star, arrow keys and Enter; props action open or add
 SubPaneLegend.tsx — legend row of one sub pane (ConsoleScriptRow or ScriptIndRow) with values at the crosshair bar
 SubPane.tsx — separate pane for overlay=false scripts: own plot and price scene regions, own y range with wheel and drag scaling (yz), resizable height, fills, bgcolor bands, shapes, hlines, replay cut line; pans and zooms the shared time viewport
 TopBar.tsx — top bar: symbol search button (typing a letter opens SymbolSearch, a digit opens IntervalDialog), DataDialog (event DATA_SOURCES_EVENT), LayoutMenu, favourite interval tabs and interval menu, chart type, indicators menu (stock indicators are script indicators), undo and redo, Replay, TradeMenu, fullscreen
 Tooltip.tsx — GlobalTooltip (mounted once in App): every title attribute becomes the app tooltip, [Ctrl + Z] becomes key chips, Title: detail splits into two lines; Tooltip wrapper sets data-tip-* attributes
 TradeCard.tsx — Card (account card of an open position, pending order or closed trade) and Timeline; re-exports amount (format/format) and ccyOf (trading/format)
 TradeLines.tsx — order, position and draft lines on the scene canvas (layer 70, plus the price strip): drag entry chips to move orders, drag TP and SL out of a chip, remove button, reads only useAccount data (never the account kind): open position and waiting orders come as OpenItem and PendingItem, a click or double click opens the order panel (waiting order: edit 'order' via PendingItem.modify with price, qty, TP, SL; position: edit 'position' with SL and TP only via OpenItem.setExits), accounts with confirmCancel (tradingLayer sets it false for a One tap login) ask through ConfirmDialog first, the others act at once; accounts with noStops (Navia) refuse a drag or panel edit that would make a stop order, with a toast; an edit sent from here pins its price, SL and TP in state moving (moveTo, key order id or pos) so the line stays on the new value until the broker list agrees, on failure or 10 s after success; chip offset in local key CHIP_KEY; layout in tradeLinesLayout.ts, painting in tradeLinesPaint.ts
 StrategyPanel.tsx — strategy report side panel: header with title, chips and the net result, then a pill tab bar; Overview (KPI cards, equity over drawdown with buy and hold line, hover read-out and Regular or Percent toggle, long vs short cards, win/loss bar, P&L distribution), Performance (tables per side All, Long, Short, risk-adjusted figures), Trades (All, Long, Short filter, sort Latest, Best or Worst, cards with side stripe and P&L bar, 200 per page, click focuses, Replay) and Settings (properties, strategy settings, inputs, Optimizer); initial capital read from the Strategy group input (default 10000)
 strategyParts.tsx — shared pieces of the strategy report: colours, number formatters, Chip, Segmented, Card, Kpi, Kv, StatTable, RowDef → StrategyPanel.tsx
 strategyCharts.tsx — EquityDrawdown (equity and drawdown strip on one axis, optional buy and hold line, hover read-out) and PnlHistogram (SVG, no dependencies) → StrategyPanel.tsx
 Splash.tsx — startup cover over #boot of index.html: opens a circle (splash-go) after the first calm frames (120 ms without a frame over 50 ms, at least 900 ms, fallback 1500 ms); removes #boot when done
 SizeField.tsx — order size box: edits one mode (units, margin, % balance, risk in currency, risk % of balance) and shows the same size in a second mode; swap button; share modes hidden for live accounts until the broker reports available margin; quantity rounded down so 100% never exceeds the margin; locked prop disables the size box
 Shortcuts.tsx — global keyboard shortcuts (Alt+T, Alt+M, Alt+1..9, Shift+F, Ctrl+1..9 templates, Ctrl+0 reset, Ctrl+A, Ctrl+L, Ctrl+Y, Ctrl+Del, Ctrl+Backspace, Ctrl+Left and Right favourite interval, altPlot keys, Ctrl+Alt+S snapshot) plus the searchable help panel (event SHORTCUTS_EVENT, key /)
 ShapeOverlay.tsx — plotshape and plotchar markers above the high or below the low of flagged bars, painted through useScenePaint (layer 2); starts at the first shape near the viewport
 SessionGate.tsx — Session expired modal when a provider rejects the stored login (onSessionExpired); Log in opens BrokerLoginModal per provider in turn
 SectionRows.tsx — icon rows with chips for template sections (optional checkboxes); layoutRows describes what a layout holds; shared by TemplateDialog and the delete-layout confirmation
 SeamMarker.tsx — roadblock icon and dashed line at the seam where older saved candles meet the chart
 ScriptLegendRows.tsx — ScriptIndRow (legend row of a chart script indicator: version badge, alerts bell for watch, source, settings, remove; memoized) and ConsoleScriptRow; shared by ChartLegend and SubPaneLegend
 ScriptHistory.tsx — version history popup of the linked script: restore into the editor, + chart (run a version as a new session), delete
 ScriptEditor.tsx — plain textarea editor over EditorHighlight: virtualised line gutter, inline diagnostic (diagnose, explainDiagnostic, click jumps to the error), autocomplete popup (completionsFor, userSymbols) and signature help, editorKey shortcuts, Ctrl+Enter or Ctrl+S runs
 SceneCanvas.tsx — shared 2D canvas of the chart column: painters register by z with useScenePaint into named regions (SceneRegionEl) and layers scene or top; repaint batched in a microtask; exports SceneCanvas, SceneRegionEl, ScenePaint, useScenePaint, cssColor (resolves var() colours), canvasFamily
 RightRail.tsx — far right icon rail: toggles Watchlist, Object Tree, Alerts, Journal, Strategy report, Script editor, AI chat, MCP, Accounts; bottom: split check (when the symbol has orders), theme toggle (revealTheme), shortcuts (SHORTCUTS_EVENT), Sync devices (SYNC_EVENT, only with a hub, SyncBadge), ProxyDot, Data sources (DATA_SOURCES_EVENT)
 ReplayPicker.tsx — replay start picker: scissors cursor, cut line with dimmed future painted on the scene canvas, touch drag moves the line and a tap starts; click sets replay start and time (floored to 60 s), Esc cancels; publishes the cut through setReplayCut
 ReplayCutLabel.tsx — Re: time tag of the replay cut on the time axis
 ReplayBar.tsx — replay transport bar: step back and forward, play and pause, speed 1, 2, 5, 10 and exit; keys Left, Right, Up, Down, Space, Esc
 ProxyStatus.tsx — shared proxy probe (probeProxy, useProxyState, 3 s retry countdown) and ProxyIcon (Wi-Fi mark)
 ProxySetup.tsx — ProxyModal (status card, choose OS, launcher download from scripts/start-tradingplus.bat and .sh with the site address injected, steps) and ProxyGate (opens by itself while the proxy is not connected, event PROXY_SETUP_EVENT)
 ProxyDot.tsx — right rail proxy status button; opens the proxy window and probes
 ProviderIcon.tsx — provider logo from icons/providers/{id}.png with drawn fallback marks (broker mark from the broker module)
 PriceTags.tsx — last price tag with candle countdown and the last visible close when scrolled back, painted in the price region
 PriceAlertLines.tsx — AlertPriceLabels (flashing labels of firing alerts) and PriceAlertLines (draggable dashed alert lines, price applied on release, double click edits, wheel replayed to the chart)
 Popup.tsx — THE shared popup list: Popup (always portaled to body, placed by placePopup, closes on Esc and outside press), PopupItem, PopupHeader, PopupSection, PopupDivider, PopupEmpty, MENU_PANEL
 PerformanceDialog.tsx — account performance modal: total P&L, invested, value, unrealized, realized, closed trades, win rate
 OrdersPanel.tsx — AccountOrders (tabs Open, Pending, Closed with filter, sort and cards; closed trades grouped by day with day P&L) and AccountPerformance, over useAccount
 OrdersOverlay.tsx — imported, live broker and paper executions of the open symbol: arrow marks and round-trip lines (execPaint), open lots run to the newest close; draws at the broker price when it, not the split-adjusted one, sits on the bar; layer 4
 OrdersDialog.tsx — Import broker orders modal (Groww or Upstox XLSX or CSV report steps, drop several files, parseOrdersFile, addOrders, Clear stored)
 OrderPanel.tsx — the order ticket panel: Sell and Buy tiles, Market, Limit, Stop tabs, SizeField, margin slider (paper only), Intraday or Delivery for live, trade value, broker margin (adapter.margin, asked 400 ms after a change) or estimated charges, TP and SL rows in price or ticks with risk and reward, pinned submit button; Ticket.edit locks side, type and product, and a position also locks the size, with the button labelled Modify order or Update exits
 OptimizerPanel.tsx — parameter optimizer section of the strategy report: pick numeric inputs with from, to, step, mode train or holdout or walk-forward, score key, random samples with seed, runs startOptimize on the worker pool, Apply writes inputs back
 ObjectsPanel.tsx — Object Tree panel: drawings of the symbol with select, hide, lock, delete
 NewAccountFlow.tsx — THE New account flow (kind pick, demo form, broker login); mount only while open; used by AccountPanel and TradeMenu
 NewAccountDialog.tsx — New account kind picker: demo, one card per broker (listBrokers), imported orders (event tradingplus:import-orders)
 Modal.tsx — THE shared modal: portaled to body, Esc closes, optional Enter→onOk (enterOk), scrim click closes; header, optional subtitle, scrolling body, optional footer (footerLeft, Defaults, Cancel, Ok; danger styles Ok); growOnly keeps height from shrinking via useGrowOnly; bottom sheet on phone (max-md)
 ModalGallery.tsx — Settings → Testing demos: ModalGallery (mounted once in App.tsx; listens to event tradingplus:test-modal; hosts ConfirmDialog, lazy ImportDialog, full Modal), PopupGallery (static Popup parts preview), TestDialogButtons (open each modal, incl. alert edit, indicator settings, drawing settings, script inputs); the last two are used by CanvasSettingsDialog
 mobileNavParts.tsx — phone nav presentation pieces: Card, Section, Row, SheetFrame (bottom sheet, growOnly via useGrowOnly) → used by MobileNav.tsx
 MobileNav.tsx — phone navigation below md: symbol Wheel, favorite-interval Wheel, draw, menu, undo/redo strip; sheets for menu (views, chart, panels, layout, options), indicators, chart type; hosts MobileDrawSheet, MobileIntervalSheet, SymbolSearch, DataDialog; panel cards toggle panels via MobileNavProps callbacks
 toolMeta.ts — TOOL_GROUPS (left-rail groups), TOOL_LABELS, TOOL_ICONS per ToolType, CUSTOM_ICONS (tool-* glyphs on a 28px grid, bell-plus) → Icon.tsx, Toolbar.tsx
 iconData.ts — generated by scripts/gen-icon-data.mjs, do not edit by hand: ICON_PATHS (Lucide inner SVG markup by icon name) → Icon.tsx
 uniform.ts — shared look of canvas and chart pieces: sideColor, pnlColor, mix (color-mix), ALPHA, SMALL_BTN, paintPill, DASH, themeRadius, canvasFont, LABEL_CLS, paintArrow; colours are var(--x) strings, canvas painters pass them through cssColor
 execPaint.ts — THE look of executions: paintTrip (tinted round-trip box with level and plumb line) and execPainter (arrow under the low for buys, over the high for sells, B/S qty and price pill; marks of one candle side stack, so make one painter per paint) → OrdersOverlay.tsx, TradeOverlay.tsx
 shades.ts — createShadeStore, ShadeContext, useChartShades (bgcolor and fill bands drawn by the WebGL pass behind the candles, no canvas of their own), splitColor → BgColorOverlay.tsx, FillOverlay.tsx, ChartCanvas.tsx
 placePopup.ts — THE placement of every anchored popup (Popup, Dropdown, ColorPopover, DateField): never covers its trigger; horizontal trigger tries below, above, right, left, vertical trigger right, left, below, above; centred in the window only when no side fits; exports placePopup, triggerAxis
 railStyle.ts — railBtn: compact rail button class for the left and right rails
 viewEvents.ts — window events SHORTCUTS_EVENT and SYNC_EVENT, kept apart so the rail and the phone nav fire them without importing the lazy view
 replayCutPaint.ts — paintReplayCut: dimmed future right of x and a glowing accent line → ReplayPicker.tsx, SubPane.tsx
 ordersFormat.ts — pure formatters and day grouping of the orders panel: stamp (23:59 marks a date-only report), r2, qty, num, money, percent, tone, sideColor, sideName, dayKey, dayTitle (ORDER_TZ) → OrdersPanel.tsx
 sheetSpacing.ts — SHEET_HEADER, SHEET_BODY, SHEET_FOOTER, SHEET_GUTTER: phone (max-md) spacing of every modal and bottom sheet → Modal.tsx
src/a11y.ts — installA11y: modal focus trap and focus restore, aria-label from title on icon buttons and inputs, ?lang= and ?dir= on the document, blocks ctrl+wheel browser zoom, Esc closes dropdown layers, arrow keys move inside open menus
syncHub.ts (package root) — Vite plugin syncHub (dev and preview): device hub relay, nothing stored; WebSocket /sync/ws, fallback SSE /sync/events plus POST /sync/send, server link /sync/bridge; sync payloads relayed only when both devices have sharing on; messages up to 8 MB; servers linked by a 6 character code (LAN ip encoded) or found by a UDP beacon on 24731, hub port 24730; lan and connect messages only from the server's own page (sameOrigin: Origin host equals Host and is localhost, .local, a bracketed or IPv4 literal, or the Origin is the site origin, so a rebound hostname is untrusted)
src/workers/ — Web Workers
 optimizer.worker.ts — runs WorkerTask eval, once, window from the backtester package; pure and deterministic
 optimizerTypes.ts — WorkerTask, OnceResult, WindowResult
 plusscript.worker.ts — runs PlusScript execute; ResumeRing snapshots (up to 16 live rings keyed by source, inputs, syminfo and first bar, one replay ring); live tail replies (tailFrom) stitched by the main thread; series sent as transferable Float64Array; keeps the last 200 output lines; also used by alerts/watchAlerts.ts
src/alerts/ — alerts; logic modules never import UI, toasts go through a window event
 notify.ts — requestNotifyPermission, initNotifications (asks on first pointerdown, drops the old tradingplus-bg database and periodic sync), pageUnseen, showNotification (service worker registration when present, else Notification)
 priceAlertMeta.ts — AlertCond (cross, up, down, gt, lt), AlertTrigger, COND_LIST, COND_LABELS, alertHit, alertMessage
 priceAlerts.ts — usePriceAlerts(bars, symbol): chart symbol alerts from the data update range since the previous one; skips stale data (older than 1200 s plus two bars); 'every' alerts fire at most once a minute; sets chartSymbol in the store
 toastBuilders.ts — the builders of toast cards, each calls fireToast once: tradeToast (order events with an icon kind; before and after make changeRows, modified fields as old → new rows on the card), rejectToast ('rejected' card, the broker's reason wrapped in note), heldToast (app-held stop loss / target as an amber 'held' card, quiet = no beep), priceAlertToast and scriptAlertToast (met alerts as an 'alert' card), infoToast and errorToast (neutral notice and non-order problem: split check, storage full); logic modules and components import builders from here, never the card view
 toastEvents.ts — PRICE_EVENT, ToastSpec (kind, symbol, head, detail, note, side, changes, quiet), fireToast(spec) (the one entry; toastTitle derives the log and notification text), PRICE_FLASH_MS 1350; re-exports OrderKind, ToastChange, ToastExtra (defined in state/types.ts: head, side, detail, note, quiet, changes; OrderKind includes 'rejected', 'held', 'alert', 'info' and 'error'); components/AlertToasts.tsx listens and renders
 watchAlerts.ts — useWatchAlerts(chartSymbol, tf): alerts for instruments not on the chart through market.stream feeds (price alerts from 1m, ScriptIndicator.watch indicators at the native step of the timeframe); one shared plusscript worker, jobs serialized, 20 s cutoff, run on bucket close or every 10 s; feeds limited by stream.maxSockets; HAS_ALERT

## ARCHITECTURE
persistence — small settings in local, larger data in kv, candles in the dataset store; all go through src/data
dataset store layout — kv dataset-index = DatasetInfo[], dataset-active = name, dataset-rows:<name> = IndexedDB rows; OPFS files ds-<name>.<k>.bin per chunk, ds-<name>#g<gen>.<k>.bin after a full rewrite, ds-<name>#p<id>.bin for prepended older history
dataset saves — unchanged dataset skipped by fingerprint (<= 64 samples plus last bar); appends rewrite only the last chunk and new chunks; full rewrites go to a new generation and the index flips after, so a crash keeps the old copy
dataset writes — serialized in one queue plus the web lock tradingplus-datasets; reads share the queue so a rewrite never removes files under a reader
service worker — page loads network-first, other same-origin GET cache-first from PRECACHE plus runtime cache, Inter font cache-first with refresh, adds COOP and COEP credentialless to served responses, DEV build (version placeholder unreplaced) passes through
service worker registration — production and --mode isolate only; first visit holds the first render behind a splash until the worker controls the page, then reloads once so the app is cross-origin isolated; session flag coi-reload prevents reload loops

## ENV
dev — pnpm dev (port 5173); pnpm dev:isolate and pnpm prod add COOP same-origin and COEP credentialless
build — pnpm build runs tsc --noEmit, vite build, then scripts/inject-sw-assets.mjs
vite config also serves and emits scripts/tradingplus-proxy.cjs and scripts/sync-hub.cjs next to the app

## INVARIANTS
UI and stores never touch localStorage, sessionStorage or indexedDB directly
a store is not synced before markReady for it
drawing points, chart notes and script results are matched in wall-clock time (bar.rt ?? bar.time), never in gap-closed chart time
the proxy refuses loopback and private targets and cross-origin pages

## GOTCHAS
the first stored bar change invalidates sig and psig in the dataset index after append and prepend

## USER-INTENT
no migration of drawings saved before wall-clock storage (no production data exists): never add one

## DEBT
drawings saved before wall-clock storage stay in old gap-closed time on gapped data (no migration; ungapped data is unaffected)

## MAP
src/data/** → MODULES
src/format/** → MODULES
src/bars/** → MODULES
src/state/** → MODULES
src/chart/** → MODULES
src/script/** → MODULES
src/trading/** → MODULES
src/sync/** → MODULES
src/components/** → MODULES
src/workers/** → MODULES
public/sw.js → ARCHITECTURE
vite.config.ts → ENTRY-POINTS
hostProxy.ts → ENTRY-POINTS
syncHub.ts → MODULES

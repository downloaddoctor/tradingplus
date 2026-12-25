import { ProxyGate } from './components/ProxySetup'
import { SessionGate } from './components/SessionGate'
import { GlobalTooltip } from './components/Tooltip'
import { Splash } from './components/Splash'
import { useLayouts } from './chart/layoutManager'
import { Suspense, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from './components/Icon'
import type { Bar, ChartType, Viewport } from '@tradingplus/chart-engine'
import { createGapCloser, instrumentId, instrumentLabel } from '@tradingplus/data-adapters'
import {
  ImportDialog,
  InputsDialog,
  ObjectsPanel,
  AlertsPanel,
  JournalPanel,
  McpPanel,
  AiChat,
  StrategyPanel,
  ConsolePanel
} from './components/lazyPanels'
import { setViewportPadding, setPricePrecision, setTimezoneOffset } from '@tradingplus/chart-engine'
import { tzOffsetMinutes } from './bars/timezones'
import { CanvasSettingsDialog } from './components/lazyDialogs'
import type { NavKind } from './components/LabelNav'
import { DEFAULT_CHART_ID as CHART_ID } from './state/chartId'
import { ScriptIndicatorRunners as ScriptIndicatorRunnersRaw } from './components/ScriptIndicatorRunners'
import { lowerBound, wallLowerBound } from './script/scriptIndicatorOverlays'
import { useStore } from './state/store'
import { SyncDialog } from './components/lazyViews'
import { OrdersDialog } from './components/lazyViews'
import { AccountPanel as AccountPanelRaw } from './components/lazyViews'
import { useSidePanels } from './components/useSidePanels'
import { useDatasets } from './components/useDatasets'
import { useOlderHistory, HISTORY_MAX_BARS } from './components/useOlderHistory'
import { useLiveFeed } from './components/useLiveFeed'
import { useSymInfo } from './components/useSymInfo'
import { symKey } from './trading/orders'
import { TopBar as TopBarRaw } from './components/TopBar'
import { Toolbar as ToolbarRaw } from './components/Toolbar'
import { MobileNav as MobileNavRaw } from './components/lazyViews'
import { usePriceAlerts } from './alerts/priceAlerts'
import { setChartPrice } from './trading/chartPrice'
import { useWatchAlerts } from './alerts/watchAlerts'
import { setCrosshair } from './chart/crosshairStore'
import { Watchlist as WatchlistRaw } from './components/lazyViews'
import { bootstrap } from './bars/remoteData'
import { startTestLab, type LabView } from './dev/testLab'
import type { Boot, Remote } from './bars/remoteData'
import { RightRail as RightRailRaw } from './components/RightRail'
import { Shortcuts as ShortcutsRaw } from './components/lazyViews'
import { loadTimeframe, saveTimeframe } from './bars/intervals'
import * as nav from './script/navSources'
import { useKeyboardPan } from './chart/useKeyboardPan'
import { useViewportGlide } from './chart/useViewportGlide'
import { setViewport, viewportRef } from './chart/viewportStore'
import { useLiveFollow } from './chart/useLiveFollow'
import { useWatchlistKeys } from './components/useWatchlistKeys'
import { useOrderNav } from './components/useOrderNav'
import { useNavSources } from './components/useNavSources'
import { useReplayClock } from './chart/useReplayClock'
import { useChartBars } from './chart/useChartBars'
import { useSplitBars } from './components/useSplitBars'
import { useScriptWindow } from './components/useScriptWindow'
import { withProf } from './dev/prof'
import { local } from './data'
import { useViewportControl } from './components/useViewportControl'
import { useConsoleResize } from './components/useConsoleResize'
import { useFullscreen } from './components/useFullscreen'
import { useInitViewport } from './components/useInitViewport'
import { useChartJumps } from './components/useChartJumps'
import type { IntervalSwitch } from './components/useInitViewport'
import { ChartStage } from './components/ChartStage'

// SubPane re-renders only when its own props change, so unrelated store updates skip it.

// Not part of the canvas: a live tick changes the bars, not their props, so they skip those renders.
const AccountPanel = memo(AccountPanelRaw)

// Bench only (?bench=1): per-component render time, reported in the bench result as 'prof'.
const TopBar = withProf('TopBar', TopBarRaw)
const Toolbar = withProf('Toolbar', memo(ToolbarRaw))
const Watchlist = withProf('Watchlist', WatchlistRaw)
const MobileNav = withProf('MobileNav', memo(MobileNavRaw))
const RightRail = withProf('RightRail', memo(RightRailRaw))
const ScriptIndicatorRunners = withProf('ScriptIndicatorRunners', ScriptIndicatorRunnersRaw)
const Shortcuts = withProf('Shortcuts', ShortcutsRaw)
const ChartApp = withProf('ChartApp', ChartAppRaw)

const DEFAULT_PAN_STEP = 15
const PAN_STEP_OPTIONS = [5, 10, 15, 20, 30]
export default function App() {
  const [boot, setBoot] = useState<Boot | null>(null)
  const [error, setError] = useState('')
  const [splash, setSplash] = useState(true)
  const endSplash = useCallback(() => setSplash(false), [])
  useEffect(() => {
    let dead = false
    bootstrap(startTestLab)
      .then((b) => {
        if (!dead) setBoot(b)
      })
      .catch((e: Error) => {
        if (!dead) {
          document.getElementById('boot')?.remove()
          setError(e.message)
        }
      })
    return () => {
      dead = true
    }
  }, [])
  return (
    <>
      {boot ? (
        <>
          <ProxyGate />
          <SessionGate />
          <GlobalTooltip />
          <ChartApp boot={boot} />
        </>
      ) : (
        <div className="flex h-screen w-screen flex-col items-center justify-center gap-3 bg-bg text-xs text-muted">
          {error && (
            <>
              <div>Could not load market data: {error}</div>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-md bg-raised px-3 py-1.5 text-fg hover:bg-border"
              >
                Retry
              </button>
            </>
          )}
          <ProxyGate />
        </div>
      )}
      {splash && !error && <Splash ready={boot !== null} onDone={endSplash} />}
    </>
  )
}

function ChartAppRaw({ boot }: { boot: Boot }) {
  // one closer per chart: a live tick reuses the closed history instead of cloning all of it
  const [closeGaps] = useState(createGapCloser)
  const [baseBars, setBaseBars] = useState(() => closeGaps(boot.bars))
  const liveMode = useStore((s) => s.liveMode)
  const [timeframe, setTimeframe] = useState(loadTimeframe)
  const timeframeRef = useRef(timeframe)
  timeframeRef.current = timeframe
  useEffect(() => saveTimeframe(timeframe), [timeframe])
  // interval change by the user: remember the view, so a panned back one can keep its left edge
  const changeTimeframe = useCallback((next: number) => {
    if (next === timeframeRef.current) return
    const vp = viewportRef.current
    const d = displayBarsRef.current
    const last = d[d.length - 1]?.time
    if (!switchRef.current && vp && last !== undefined) {
      const di = Math.min(lowerBound(d, (vp.left + vp.right) / 2), d.length - 1)
      const bi = Math.min(lowerBound(baseRef.current, d[di].time), rawBarsRef.current.length - 1)
      const wall = rawBarsRef.current[bi]?.time
      switchRef.current = { vp, from: timeframeRef.current, panned: vp.right < last, wall }
    }
    setTimeframe(next)
  }, [])
  const [chartType, setChartType] = useState<ChartType>('candles')
  // Console column width and fullscreen state live in useConsoleResize.ts and useFullscreen.ts
  const { consoleW, separatorProps } = useConsoleResize()
  const fullscreen = useFullscreen()
  const [panStep, setPanStep] = useState(DEFAULT_PAN_STEP)
  const shiftHeldRef = useRef(false)
  const chartAreaRef = useRef<HTMLDivElement>(null)
  const panStateRef = useRef<{
    panStep: number
    timeframe: number
    onViewport: (vp: Viewport) => void
  }>({
    panStep: DEFAULT_PAN_STEP,
    timeframe: 60,
    onViewport: () => {}
  })
  const tool = useStore((s) => s.tool)
  const indicators = useStore((s) => s.indicators)
  const scriptIndicators = useStore((s) => s.scriptIndicators)
  const scriptIndResults = useStore((s) => s.scriptIndResults)
  // Retain added indicators across reloads.
  useEffect(() => {
    local.setArray('indicators', indicators, 200)
  }, [indicators])

  const alerts = useStore((s) => s.alerts)
  const draws = useStore((s) => s.draws)
  const scriptHidden = useStore((s) => s.scriptHidden)
  const settingsOpen = useStore((s) => s.settingsOpen)
  const canvasSettings = useStore((s) => s.canvasSettings)
  setViewportPadding(canvasSettings.marginTop / 100, canvasSettings.marginBottom / 100)
  setPricePrecision(
    canvasSettings.precision === 'default' ? null : Number(canvasSettings.precision)
  )
  setTimezoneOffset(tzOffsetMinutes(canvasSettings.timezone))
  const sindSettingsId = useStore((s) => s.sindSettingsId)
  const setSindSettingsId = useStore((s) => s.setSindSettingsId)
  const setSettingsOpen = useStore((s) => s.setSettingsOpen)
  const scriptTitle = useStore((s) => {
    const m = /indicator\(\s*["']([^"']+)["']/.exec(s.script)
    return m ? m[1] : 'Script'
  })

  const replay = useStore((s) => s.replay)
  const baseRef = useRef(baseBars)
  baseRef.current = baseBars
  // Imported data as stored (real timestamps); baseBars holds the same bars with gaps closed.
  const rawBarsRef = useRef<Bar[]>(boot.bars)
  // Symbol loaded from an open provider (watchlist click): older history is fetched on demand.
  const remoteRef = useRef<Remote | null>(boot.remote)
  const remoteReqRef = useRef(0)
  // demo candles (no provider data yet) tick on their own until a provider symbol, dataset or import replaces them
  const demoRef = useRef(!!boot.demo)
  // layout manager: first-time user on demo candles gets the Demo layout; real data deletes it
  useEffect(() => {
    void useLayouts.getState().init(!!boot.demo)
  }, [])
  const loadingOlderRef = useRef(false)
  // closeGaps shift of an older-chunk prepend that the bars the clamp reads (barsRef) do not reflect until the next render
  const pendingLastShiftRef = useRef<{ bars: Bar[]; d: number } | null>(null)
  // the provider symbol being synced, so a slow sync of the previous symbol never blocks the next one
  const syncingRef = useRef<Remote | null>(null)
  // instrument id being opened (symbol or interval change): dims the chart and marks the legend as loading
  const pendingRef = useRef<string | null>(null)
  const [pendingId, setPendingId] = useState<string | null>(null)
  const setPending = (id: string | null) => {
    pendingRef.current = id
    setPendingId(id)
  }
  const [olderTick, setOlderTick] = useState(0)
  // phone bottom sheet: false = 55% of the screen, true = the whole screen
  const [sheetFull, setSheetFull] = useState(false)
  const [endOpenKey, setEndOpenKey] = useState('')
  const endShownRef = useRef('')
  // key of the open provider symbol+step (changes in showRemote), so the live socket follows symbol and timeframe
  const [streamKey, setStreamKey] = useState(boot.remote?.key ?? '')
  const [importOpen, setImportOpen] = useState(false)
  const [ordersOpen, setOrdersOpen] = useState(false)
  useEffect(() => {
    const open = () => setOrdersOpen(true)
    window.addEventListener('tradingplus:import-orders', open)
    return () => window.removeEventListener('tradingplus:import-orders', open)
  }, [])
  const [symbolName, setSymbolName] = useState(boot.name)
  const {
    consoleOpen,
    consoleMountedRef,
    objectsOpen,
    alertsOpen,
    journalOpen,
    accountsOpen,
    mcpOpen,
    aiOpen,
    strategyOpen,
    watchlistOpen,
    openStrategy,
    orderOpen,
    orderDock,
    setOrderDock,
    onEditAlerts,
    rail,
    panelTitle,
    closePanels
  } = useSidePanels(symbolName)
  // what a script result was computed for: a result of another symbol or interval is never drawn
  const dataKey = nav.dataKeyOf(symbolName, timeframe)
  // MCP bridge (opt-in): ?mcp=<port>.<token> connects to scripts/mcp-server.cjs; every agent tool call runs in this app (src/mcpTools.ts).
  const symbolRef = useRef(symbolName)
  symbolRef.current = symbolName
  usePriceAlerts(baseBars, symbolName)
  const lastClose = baseBars.length > 0 ? baseBars[baseBars.length - 1].close : null
  useEffect(() => {
    setChartPrice(symbolName, replay.active ? null : lastClose)
  }, [symbolName, lastClose, replay.active])
  // price alerts of other instruments and script indicators watching other instruments (any provider with a stream)
  useWatchAlerts(symbolName, timeframe)

  // Legend metadata (instrument class, market open/closed, source + bar step) lives in useSymInfo.ts
  const { symInfo, symOpenRef } = useSymInfo(symbolName, streamKey, remoteRef)

  // what the legend and the top bar show; symbolName stays the id used for data, alerts and drawings
  const displayName =
    (symInfo?.symbol === symbolName && symInfo.label) || instrumentLabel(symbolName)

  // Replay clock and clamp live in useReplayClock.ts
  useReplayClock(baseBars, baseRef)

  const splitBase = useSplitBars(baseBars, symbolName)
  const { bars } = useChartBars(splitBase, timeframe, replay)
  const displayBars = bars

  // Stable refs mirroring the latest bars/displayBars. `onViewport` and `clampViewport`
  // read these so their identities survive pans/ticks. A changing identity would tear down
  // and recreate the WebGL renderer on every pointermove (ChartCanvas mounts it in an effect
  // keyed by onViewport) — the #1 cause of "indicator lags while panning" drag stutter.
  const barsRef = useRef(bars)
  barsRef.current = bars

  const displayBarsRef = useRef(displayBars)
  displayBarsRef.current = displayBars

  // the next panel opens at the normal sheet height again
  useEffect(() => {
    if (!panelTitle) setSheetFull(false)
  }, [panelTitle])

  const { scriptOffset, scriptBars, runnerBars, runnerKey, scriptAnchorRef } = useScriptWindow(
    displayBars,
    dataKey,
    symbolName,
    timeframe,
    remoteRef
  )

  // When the data window changes shape (timeframe switch, replay join/leave, history
  // truncation), the previous script-indicator results are misaligned: their firstTime no
  // longer exists in the bars array, so lowerBound() would pin them to a wrong offset and
  // draw the overlay at shifted positions until the runner re-runs. Drop them immediately
  // instead of flashing a stale line.
  useEffect(() => {
    const st = useStore.getState()
    for (const id of Object.keys(st.scriptIndResults)) {
      const r = st.scriptIndResults[id]
      if (r.firstTime === 0) continue
      const idx = wallLowerBound(displayBars, r.firstTime)
      if (
        idx >= displayBars.length ||
        (displayBars[idx]?.rt ?? displayBars[idx]?.time) !== r.firstTime
      ) {
        st.setScriptIndResult(id, { series: [], firstTime: 0, overlay: true })
      }
    }
  }, [displayBars])

  // Viewport changes and price auto-fit live in useViewportControl.ts
  const {
    priceAutoFit,
    priceAutoFitRef,
    onViewport,
    enableAutoFit,
    disableAutoFit,
    onFitPrice,
    onFitTime
  } = useViewportControl({
    setViewport,
    displayBars,
    timeframe,
    chartAreaRef,
    viewportRef,
    barsRef,
    displayBarsRef,
    baseRef,
    remoteRef,
    pendingLastShiftRef
  })

  // the first view of a chart and of a new interval is set in useInitViewport.ts
  const initKeyRef = useRef<number | null>(null)
  // set by an interval change of the open symbol: the view as it was, and whether it was panned back from the newest candle
  // wall-clock time of the candle at the center of the view (chart time differs between intervals)
  const switchRef = useRef<IntervalSwitch | null>(null)
  useInitViewport({
    bars,
    displayBars,
    baseBars,
    timeframe,
    initKeyRef,
    switchRef,
    pendingRef,
    rawBarsRef,
    chartAreaRef,
    setViewport,
    enableAutoFit
  })

  const {
    datasetNames,
    activeName,
    selectDataset,
    openRemote,
    syncRemote,
    removeDataset,
    importBars
  } = useDatasets({
    symbolName,
    timeframe,
    closeGaps,
    setBaseBars,
    setSymbolName,
    setStreamKey,
    setPending,
    setImportOpen,
    setTimeframe,
    setEndOpenKey,
    baseRef,
    rawBarsRef,
    remoteRef,
    remoteReqRef,
    demoRef,
    syncingRef,
    pendingRef,
    loadingOlderRef,
    switchRef,
    initKeyRef,
    scriptAnchorRef,
    viewportRef,
    displayBarsRef,
    timeframeRef,
    endShownRef,
    symbolRef,
    symOpenRef
  })
  useLiveFeed({
    liveMode,
    replayActive: replay.active,
    streamKey,
    remoteRef,
    rawBarsRef,
    demoRef,
    closeGaps,
    setBaseBars,
    syncRemote
  })

  // test lab auto run: pan one step towards the oldest candle and report where the chart is
  useEffect(() => {
    const onPan = (e: Event) => {
      const report = (e as CustomEvent<LabView>).detail
      const vp = viewportRef.current
      const first = baseRef.current[0]?.time
      const rem = remoteRef.current
      if (!vp || !rem || first === undefined || initKeyRef.current === null) return
      report.key = rem.key
      report.first = rawBarsRef.current[0]?.time ?? 0
      report.done = rem.done
      const width = vp.right - vp.left
      report.atStart = vp.left < first
      const left = Math.max(vp.left - width / 3, first - width / 4)
      if (left < vp.left) onViewport({ ...vp, left, right: left + width })
    }
    window.addEventListener('tradingplus:lab-pan', onPan)
    return () => window.removeEventListener('tradingplus:lab-pan', onPan)
  }, [])

  const addIndicator = useStore((s) => s.addIndicator)

  // Glides, scroll-to-latest and Alt+Shift+Right live in useViewportGlide.ts
  const {
    glide: glideRef,
    scrollLatest: scrollLatestRef,
    shift: scrollShiftRef
  } = useViewportGlide({
    viewport: viewportRef,
    displayBars: displayBarsRef,
    onViewport,
    enableAutoFit,
    marginRight: canvasSettings.marginRight
  })

  const { seamsAt, hasSaved, showSaved } = useOlderHistory({
    timeframe,
    baseBars,
    bars,
    olderTick,
    closeGaps,
    setBaseBars,
    setViewport,
    setOlderTick,
    setEndOpenKey,
    baseRef,
    barsRef,
    rawBarsRef,
    remoteRef,
    pendingRef,
    loadingOlderRef,
    initKeyRef,
    viewportRef,
    pendingLastShiftRef,
    scrollShiftRef,
    endShownRef
  })

  // Live and replay start with price auto-fit on (a manual price gesture releases it).
  // Live/replay follow of the newest candle lives in useLiveFollow.ts
  useLiveFollow({
    displayBars,
    active: liveMode,
    replayActive: replay.active,
    timeframe,
    marginRight: canvasSettings.marginRight,
    marginBottom: canvasSettings.marginBottom,
    priceAutoFit,
    priceAutoFitRef,
    setViewport,
    enableAutoFit
  })

  // Label (label.new) chart times grouped per indicator for the prev/next label buttons.
  const [labelSrc, setLabelSrc] = useState('all')
  // Alerts (per indicator) and strategy trade points (console script) as chart times.
  const [navKind, setNavKind] = useState<NavKind>('labels')
  // prev/next stepper of the navigator bar (set by LabelNav); Caps Lock + Left/Right calls it instead of panning
  const navStepRef = useRef<((dir: -1 | 1) => void) | null>(null)
  const trades = useStore((s) => s.trades)
  // Navigator, alert toast and strategy report sources live in useNavSources.ts
  const {
    labelSources,
    alertToastSources,
    alertSources,
    tradeSources,
    reportTrades,
    reportMeta,
    barTime
  } = useNavSources({
    displayBars,
    symbolName,
    timeframe,
    dataKey,
    scriptOffset,
    scriptHidden,
    scriptIndicators,
    scriptIndResults,
    alerts,
    draws,
    trades,
    onReportStart: openStrategy
  })

  // Navigator and strategy report jumps live in useChartJumps.ts
  const { replayFrom, goToLabel, focusTrade, replayTrade } = useChartJumps({
    displayBars,
    timeframe,
    viewportRef,
    glideRef,
    barTime,
    enableAutoFit,
    onViewport
  })
  const onCrosshair = useCallback(
    (info: { time: number; price: number } | null) => setCrosshair(info),
    []
  )

  // Keep the pan loop pointed at the latest viewport/step/timeframe so its
  // rAF callbacks never race React's render commit.
  panStateRef.current = { panStep, timeframe, onViewport }

  // Left/Right arrow panning lives in useKeyboardPan.ts
  useKeyboardPan({
    panState: panStateRef,
    viewport: viewportRef,
    shiftHeld: shiftHeldRef,
    navStep: navStepRef
  })

  const openRemoteRef = useRef(openRemote)
  openRemoteRef.current = openRemote
  const onSelectSymbol = useCallback(
    (p: string, s: string) => void openRemoteRef.current(instrumentId(p, s)),
    []
  )
  // Up/Down watchlist stepping lives in useWatchlistKeys.ts
  useWatchlistKeys({ remote: remoteRef, symbol: symbolRef, open: openRemoteRef })

  // Orders panel: centre the chart on an order; Orders/Notes navigator sources live in useOrderNav.ts
  const chartKey = symKey(symbolName.slice(symbolName.indexOf(':') + 1))
  const { orderSources, noteSources, onGoOrder, onNavSelect, onNavKind } = useOrderNav({
    symbolName,
    chartKey,
    timeframe,
    displayBars,
    baseLen: baseBars.length,
    olderTick,
    navKind,
    historyMax: HISTORY_MAX_BARS,
    displayBarsRef,
    timeframeRef,
    remoteRef,
    pendingRef,
    initKeyRef,
    openRemoteRef,
    changeTimeframe,
    goToLabel,
    setNavKind,
    setLabelSrc
  })
  const onReplayToggle = () => {
    const st = useStore.getState()
    if (st.replay.active) {
      st.setReplay({ active: false, playing: false, picking: false })
      return
    }
    st.setReplay({ picking: !st.replay.picking })
  }

  // Stable handlers for the memoized TopBar: refs read the latest closures, identity never changes.
  const selectDatasetRef = useRef(selectDataset)
  selectDatasetRef.current = selectDataset
  const removeDatasetRef = useRef(removeDataset)
  removeDatasetRef.current = removeDataset
  const replayToggleRef = useRef(onReplayToggle)
  replayToggleRef.current = onReplayToggle
  const onSelectDatasetStable = useCallback((n: string) => void selectDatasetRef.current(n), [])
  const onDeleteDatasetStable = useCallback((n: string) => void removeDatasetRef.current(n), [])
  const onReplayToggleStable = useCallback(() => replayToggleRef.current(), [])
  const onImportDataStable = useCallback(() => setImportOpen(true), [])

  // grouped ChartStage props: memoized so ChartStage (memo) skips renders as before
  const stageNav = useMemo(
    () => ({
      labelSources,
      alertSources,
      tradeSources,
      orderSources,
      noteSources,
      navKind,
      onNavKind,
      chartKey,
      labelSrc,
      onNavSelect,
      goToLabel,
      replayFrom,
      navStepRef
    }),
    [
      labelSources,
      alertSources,
      tradeSources,
      orderSources,
      noteSources,
      navKind,
      onNavKind,
      chartKey,
      labelSrc,
      onNavSelect,
      goToLabel,
      replayFrom,
      navStepRef
    ]
  )
  const stageView = useMemo(
    () => ({
      onViewport,
      onCrosshair,
      scrollLatestRef,
      priceAutoFit,
      disableAutoFit,
      onFitPrice,
      onFitTime
    }),
    [onViewport, onCrosshair, scrollLatestRef, priceAutoFit, disableAutoFit, onFitPrice, onFitTime]
  )
  const stageHistory = useMemo(
    () => ({ seamsAt, hasSaved, showSaved, remoteRef, endOpenKey, setEndOpenKey }),
    [seamsAt, hasSaved, showSaved, remoteRef, endOpenKey, setEndOpenKey]
  )

  const interactive = tool === 'cursor' || tool === 'crosshair'

  return (
    <div
      className="flex h-screen flex-col overflow-hidden bg-bg text-fg max-md:h-dvh max-md:pt-[env(safe-area-inset-top)]"
      style={
        {
          '--axis-fs': canvasSettings.textSize + 'px',
          '--axis-fg': canvasSettings.textColor,
          '--console-w': consoleW + 'px',
          '--sheet-h': sheetFull
            ? 'calc(100dvh - 2.5rem - env(safe-area-inset-top))'
            : 'calc(55dvh + env(safe-area-inset-bottom))'
        } as React.CSSProperties
      }
    >
      <Shortcuts timeframe={timeframe} onTimeframe={changeTimeframe} />
      <SyncDialog />
      {!fullscreen && panelTitle && (
        <div
          aria-hidden="true"
          className="fixed inset-x-0 inset-y-0 z-[var(--z-phone-scrim)] md:hidden"
          onClick={closePanels}
        />
      )}
      {!fullscreen && panelTitle && (
        <div className="fixed inset-x-0 bottom-[var(--sheet-h)] z-[var(--z-phone-title)] flex h-10 items-center justify-between rounded-t-2xl border-t border-border bg-bg px-3 op-shadow-sheet md:hidden">
          <span className="text-sm font-semibold text-strong">{panelTitle}</span>
          <div className="flex items-center">
            <button
              type="button"
              aria-label={sheetFull ? 'Shrink panel' : 'Fill the screen'}
              title={sheetFull ? 'Shrink panel' : 'Fill the screen'}
              onClick={() => setSheetFull((v) => !v)}
              className="icon-btn h-9 w-9 text-fg2 hover:text-strong"
            >
              <Icon name={sheetFull ? 'minimize-2' : 'maximize-2'} size={16} />
            </button>
            <button
              type="button"
              aria-label="Close panel"
              onClick={closePanels}
              className="icon-btn h-9 w-9 text-fg2 hover:text-strong"
            >
              ✕
            </button>
          </div>
        </div>
      )}
      {!fullscreen && (
        <div className="contents max-md:hidden">
          <TopBar
            timeframe={timeframe}
            onTimeframe={changeTimeframe}
            chartType={chartType}
            onChartType={setChartType}
            onAddIndicator={addIndicator}
            onReplayToggle={onReplayToggleStable}
            onImportData={onImportDataStable}
            symbolLabel={displayName}
            datasets={datasetNames}
            activeDataset={activeName}
            onSelectDataset={onSelectDatasetStable}
            onDeleteDataset={onDeleteDatasetStable}
            onOpenSymbol={onSelectSymbol}
          />
        </div>
      )}
      <div className="flex min-h-0 flex-1 max-md:flex-col">
        {!fullscreen && (
          <div className="contents max-md:hidden">
            <Toolbar />
          </div>
        )}
        <ChartStage
          chartAreaRef={chartAreaRef}
          baseBars={baseBars}
          displayBars={displayBars}
          symbolName={symbolName}
          displayName={displayName}
          timeframe={timeframe}
          dataKey={dataKey}
          scriptOffset={scriptOffset}
          scriptTitle={scriptTitle}
          symInfo={symInfo}
          pendingId={pendingId}
          chartType={chartType}
          interactive={interactive}
          panStep={panStep}
          fullscreen={fullscreen}
          orderDock={orderDock}
          nav={stageNav}
          view={stageView}
          history={stageHistory}
          alertToastSources={alertToastSources}
          onEditAlerts={onEditAlerts}
        />
        <Suspense fallback={null}>
          {settingsOpen && (
            <InputsDialog title={scriptTitle} onClose={() => setSettingsOpen(false)} />
          )}
          {ordersOpen && <OrdersDialog onClose={() => setOrdersOpen(false)} />}
          {importOpen && (
            <ImportDialog onImport={importBars} canMerge onClose={() => setImportOpen(false)} />
          )}
        </Suspense>
        <CanvasSettingsDialog
          panStep={panStep}
          onPanStep={setPanStep}
          panStepOptions={PAN_STEP_OPTIONS}
        />
        <Suspense fallback={null}>
          {sindSettingsId && (
            <InputsDialog
              indId={sindSettingsId}
              title={scriptIndicators.find((i) => i.id === sindSettingsId)?.title ?? 'Script'}
              onClose={() => setSindSettingsId(null)}
            />
          )}
        </Suspense>
        <ScriptIndicatorRunners bars={runnerBars} chartId={CHART_ID} dataKey={runnerKey} />
        <Suspense fallback={null}>
          {!fullscreen && mcpOpen && <McpPanel />}
          {!fullscreen && aiOpen && <AiChat />}
          {!fullscreen && strategyOpen && (
            <StrategyPanel
              bars={displayBars}
              trades={reportTrades}
              meta={reportMeta}
              onFocusTrade={focusTrade}
              onReplayTrade={replayTrade}
            />
          )}
        </Suspense>
        {/* ConsolePanel stays mounted (hidden when closed) so console state survives toggling.
            It only runs the script on explicit Run; chart indicators run in ScriptIndicatorRunners. */}
        <div
          className={
            'relative flex shrink-0 flex-col border-s border-border bg-bg max-md:fixed max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:z-[var(--z-phone-panel)] max-md:h-[var(--sheet-h)] max-md:pb-[env(safe-area-inset-bottom)] max-md:w-full max-md:border-s-0 max-md:border-t ' +
            (fullscreen ||
            !(
              consoleOpen ||
              watchlistOpen ||
              objectsOpen ||
              alertsOpen ||
              journalOpen ||
              accountsOpen ||
              orderOpen
            )
              ? 'hidden '
              : '') +
            (consoleOpen ? 'w-[var(--console-w)]' : accountsOpen || orderOpen ? 'w-80' : 'w-64')
          }
        >
          {consoleOpen && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize chart and editor"
              title="Drag to resize (double-click to reset)"
              className="absolute left-0 top-0 z-[var(--z-overlay)] h-full w-1.5 -translate-x-1/2 cursor-col-resize touch-none hover:bg-accent"
              {...separatorProps}
            />
          )}
          <div className={consoleOpen ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
            {(consoleOpen || consoleMountedRef.current) && (
              <Suspense fallback={null}>
                <ConsolePanel bars={scriptBars} />
              </Suspense>
            )}
          </div>
          {orderOpen && !fullscreen && (
            <div ref={setOrderDock} className="flex min-h-0 flex-1 flex-col" />
          )}
          {accountsOpen && !orderOpen && (
            <div className="flex min-h-0 w-full flex-1 flex-col">
              <AccountPanel symbol={symbolName} chartKey={chartKey} onGo={onGoOrder} />
            </div>
          )}
          {(watchlistOpen || objectsOpen || alertsOpen || journalOpen) && (
            <div className="flex min-h-0 w-full flex-1 flex-col">
              {watchlistOpen && <Watchlist grow active={symbolName} onSelect={onSelectSymbol} />}
              <Suspense fallback={null}>
                {objectsOpen && <ObjectsPanel />}
                {alertsOpen && <AlertsPanel />}
                {journalOpen && (
                  <JournalPanel
                    symbol={symbolName}
                    tf={
                      timeframe >= 86400
                        ? timeframe / 86400 + 'D'
                        : timeframe >= 3600
                          ? timeframe / 3600 + 'h'
                          : timeframe / 60 + 'm'
                    }
                  />
                )}
              </Suspense>
            </div>
          )}
        </div>
        {!fullscreen && (
          <div className="contents max-md:hidden">
            <RightRail {...rail} />
          </div>
        )}
      </div>
      {!fullscreen && (
        <MobileNav
          {...rail}
          closePanels={closePanels}
          timeframe={timeframe}
          onTimeframe={changeTimeframe}
          chartType={chartType}
          onChartType={setChartType}
          onAddIndicator={addIndicator}
          onReplayToggle={onReplayToggleStable}
          onImportData={onImportDataStable}
          symbolLabel={displayName}
          symbolId={symbolName}
          datasets={datasetNames}
          activeDataset={activeName}
          onSelectDataset={onSelectDatasetStable}
          onDeleteDataset={onDeleteDatasetStable}
          onOpenSymbol={onSelectSymbol}
        />
      )}
    </div>
  )
}

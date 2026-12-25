import { Fragment, memo, useMemo } from 'react'
import type { ComponentProps, MutableRefObject, RefObject } from 'react'
import type { Bar, ChartType, OverlaySpec } from '@tradingplus/chart-engine'
import { instrumentLabel, parseInstrument } from '@tradingplus/data-adapters'
import { AlertEditDialog, DrawingSettings, IndicatorSettings } from './lazyDialogs'
import { ReplayPicker } from './lazyViews'
import { ReplayBar as ReplayBarRaw } from './lazyViews'
import { LabelNav as LabelNavRaw } from './lazyViews'
import type { NavKind } from './LabelNav'
import { DEFAULT_CHART_ID as CHART_ID } from '../state/chartId'
import { scriptIndicatorOverlays, wallLowerBound } from '../script/scriptIndicatorOverlays'
import { scriptPlotOverlays } from '../chart/overlayCache'
import { replayStep } from '../chart/replayFeed'
import { useStore } from '../state/store'
import { OrdersOverlay as OrdersOverlayRaw } from './lazyViews'
import { ChartNotes as ChartNotesRaw } from './lazyViews'
import { useSidePanels } from './useSidePanels'
import { useOlderHistory, HISTORY_MAX_BARS } from './useOlderHistory'
import { useSymInfo } from './useSymInfo'
import { useAxisTicks } from './useAxisTicks'
import { computeIndicatorOverlays } from '../script/indicators'
import { ChartCanvas as ChartCanvasRaw } from './ChartCanvas'
import { DrawingOverlay as DrawingOverlayRaw } from './DrawingOverlay'
import { ChartLegend as ChartLegendRaw } from './ChartLegend'
import { AxisBar as AxisBarRaw } from './AxisBar'
import { PriceTags as PriceTagsRaw } from './PriceTags'
import { CrosshairPriceLabel, CrosshairTimeLabel } from './CrosshairLabels'
import { ReplayCutLabel } from './ReplayCutLabel'
import { AlertPriceLabels, PriceAlertLines as PriceAlertLinesRaw } from './PriceAlertLines'
import { TradeLines as TradeLinesRaw } from './lazyViews'
import { CrosshairMenu as CrosshairMenuRaw, openPriceMenu } from './CrosshairMenu'
import { TradeWidget as TradeWidgetRaw } from './lazyViews'
import { BgColorOverlay as BgColorOverlayRaw } from './BgColorOverlay'
import { HostScene as HostSceneRaw } from './HostScene'
import { SceneRegionEl } from './SceneCanvas'
import { PriceTicks as PriceTicksRaw, TimeTicks as TimeTicksRaw } from './AxisTicks'
import { FillOverlay as FillOverlayRaw } from './FillOverlay'
import { AlertOverlay as AlertOverlayRaw } from './AlertOverlay'
import { AlertToasts as AlertToastsRaw } from './AlertToasts'
import { ShapeOverlay as ShapeOverlayRaw } from './ShapeOverlay'
import { TradeOverlay as TradeOverlayRaw } from './TradeOverlay'
import { DrawObjectsOverlay as DrawObjectsOverlayRaw } from './DrawObjectsOverlay'
import { TableOverlay as TableOverlayRaw } from './TableOverlay'
import { SubPane } from './SubPane'
import type { Remote } from '../bars/remoteData'
import { FloatingToolbar as FloatingToolbarRaw } from './lazyViews'
import { intervalLabel } from '../bars/intervals'
import { Icon } from './Icon'
import { HistoryEndMarker } from './HistoryEndMarker'
import { SeamMarker } from './SeamMarker'
import { useViewportGlide } from '../chart/useViewportGlide'
import { useViewport } from '../chart/viewportStore'
import { profEnd, profStart, withProf } from '../dev/prof'
import { useViewportControl } from './useViewportControl'

const MemoSubPane = withProf('SubPane', memo(SubPane))
const ReplayBar = memo(ReplayBarRaw)
const PriceAlertLines = memo(PriceAlertLinesRaw)
const TradeLines = memo(TradeLinesRaw)
const CrosshairMenu = memo(CrosshairMenuRaw)
const TradeWidget = memo(TradeWidgetRaw)
const FloatingToolbar = memo(FloatingToolbarRaw)
const ChartCanvas = withProf('ChartCanvas', ChartCanvasRaw)
const AxisBar = withProf('AxisBar', AxisBarRaw)
const PriceTicks = withProf('PriceTicks', PriceTicksRaw)
const TimeTicks = withProf('TimeTicks', TimeTicksRaw)
const DrawingOverlay = withProf('DrawingOverlay', DrawingOverlayRaw)
const ChartLegend = withProf('ChartLegend', ChartLegendRaw)
const PriceTags = withProf('PriceTags', PriceTagsRaw)
const BgColorOverlay = withProf('BgColorOverlay', BgColorOverlayRaw)
const FillOverlay = withProf('FillOverlay', FillOverlayRaw)
const AlertOverlay = withProf('AlertOverlay', AlertOverlayRaw)
const ShapeOverlay = withProf('ShapeOverlay', ShapeOverlayRaw)
const TradeOverlay = withProf('TradeOverlay', TradeOverlayRaw)
const DrawObjectsOverlay = withProf('DrawObjectsOverlay', DrawObjectsOverlayRaw)
const LabelNav = withProf('LabelNav', LabelNavRaw)
const ChartNotes = withProf('ChartNotes', ChartNotesRaw)
const AlertToasts = withProf('AlertToasts', AlertToastsRaw)
const OrdersOverlay = withProf('OrdersOverlay', OrdersOverlayRaw)
const TableOverlay = withProf('TableOverlay', TableOverlayRaw)
const HostScene = withProf('HostScene', HostSceneRaw)

// The chart column. It alone subscribes to the viewport store, so a pan step re-renders it and not ChartApp.
type Nav = ComponentProps<typeof LabelNav>
type Control = ReturnType<typeof useViewportControl>
export interface StageNav {
  labelSources: Nav['groups']['labels']
  alertSources: Nav['groups']['alerts']
  tradeSources: Nav['groups']['strategy']
  orderSources: Nav['groups']['orders']
  noteSources: Nav['groups']['notes']
  navKind: NavKind
  onNavKind: Nav['onKind']
  chartKey: string
  labelSrc: string
  onNavSelect: Nav['onSelect']
  goToLabel: Nav['onGo']
  replayFrom: Nav['onReplay']
  navStepRef: Nav['stepRef']
}

export interface StageView {
  onViewport: Control['onViewport']
  onCrosshair: (info: { time: number; price: number } | null) => void
  scrollLatestRef: ReturnType<typeof useViewportGlide>['scrollLatest']
  priceAutoFit: boolean
  disableAutoFit: Control['disableAutoFit']
  onFitPrice: Control['onFitPrice']
  onFitTime: Control['onFitTime']
}

export interface StageHistory {
  seamsAt: ReturnType<typeof useOlderHistory>['seamsAt']
  hasSaved: boolean
  showSaved: ReturnType<typeof useOlderHistory>['showSaved']
  remoteRef: MutableRefObject<Remote | null>
  endOpenKey: string
  setEndOpenKey: (key: string) => void
}

interface ChartStageProps {
  chartAreaRef: RefObject<HTMLDivElement | null>
  baseBars: Bar[]
  displayBars: Bar[]
  symbolName: string
  displayName: string
  timeframe: number
  dataKey: string
  scriptOffset: number
  scriptTitle: string
  symInfo: ReturnType<typeof useSymInfo>['symInfo']
  pendingId: string | null
  chartType: ChartType
  interactive: boolean
  panStep: number
  fullscreen: boolean
  orderDock: ReturnType<typeof useSidePanels>['orderDock']
  alertToastSources: ComponentProps<typeof AlertToasts>['sources']
  onEditAlerts: ComponentProps<typeof AlertToasts>['onEdit']
  nav: StageNav
  view: StageView
  history: StageHistory
}

function ChartStageRaw({
  chartAreaRef,
  baseBars,
  displayBars,
  symbolName,
  displayName,
  timeframe,
  dataKey,
  scriptOffset,
  scriptTitle,
  symInfo,
  pendingId,
  chartType,
  interactive,
  panStep,
  fullscreen,
  orderDock,
  alertToastSources,
  onEditAlerts,
  nav,
  view,
  history
}: ChartStageProps) {
  const {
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
  } = nav
  const {
    onViewport,
    onCrosshair,
    scrollLatestRef,
    priceAutoFit,
    disableAutoFit,
    onFitPrice,
    onFitTime
  } = view
  const { seamsAt, hasSaved, showSaved, remoteRef, endOpenKey, setEndOpenKey } = history
  const viewport = useViewport()
  const indicators = useStore((s) => s.indicators)
  const scriptIndicators = useStore((s) => s.scriptIndicators)
  const scriptIndResults = useStore((s) => s.scriptIndResults)
  const hlines = useStore((s) => s.hlines)
  const scriptSeries = useStore((s) => s.series)
  const bgcolors = useStore((s) => s.bgcolors)
  const alerts = useStore((s) => s.alerts)
  const shapes = useStore((s) => s.shapes)
  const draws = useStore((s) => s.draws)
  const fills = useStore((s) => s.fills)
  const scriptOverlay = useStore((s) => s.scriptOverlay)
  const scriptHidden = useStore((s) => s.scriptHidden)
  const canvasSettings = useStore((s) => s.canvasSettings)
  const replay = useStore((s) => s.replay)
  const trades = useStore((s) => s.trades)
  const openTrade = useStore((s) => s.openTrade)
  const tradeOverlayTrades = useMemo(
    () => (openTrade ? [...trades, openTrade] : trades),
    [trades, openTrade]
  )

  // Only the TIME window decides which overlay points are visible; price-only changes
  // (vertical pan/zoom) reuse identical clipped arrays and must not rebuild them.
  const overlayWindow = useMemo(
    () => (viewport ? { left: viewport.left, right: viewport.right } : undefined),
    [viewport?.left, viewport?.right]
  )

  profStart('overlays')
  // Built twice: clipped to the time window for drawing (changes every pan frame) and unclipped for the legend (stable while panning).
  const buildOverlays = (indWin?: { left: number; right: number }): OverlaySpec[] => {
    const out = computeIndicatorOverlays(
      displayBars,
      indicators.filter((i) => !i.hidden && (i.chartId ?? CHART_ID) === CHART_ID),
      CHART_ID,
      indWin
    )
    // Script plots render as a line on top of indicators, right-aligned to the latest
    // candles; clipped + cached per series identity and visible window (overlayCache.ts),
    // so pans/zooms reuse identical arrays instead of rebuilding them per frame.
    if (!scriptHidden && scriptOverlay && scriptSeries.length > 0 && displayBars.length > 0) {
      out.push(...scriptPlotOverlays(displayBars, scriptSeries, scriptOffset, indWin))
    }
    if (!scriptHidden && scriptOverlay && hlines.length > 0 && displayBars.length > 1) {
      const t0 = displayBars[0].time
      const t1 = displayBars[displayBars.length - 1].time
      hlines.forEach((price, k) => {
        out.push({
          id: 'plusscript-hline-' + k,
          color: 'var(--color-warn)',
          points: {
            time: Float64Array.of(t0, t1),
            value: Float64Array.of(price, price),
            length: 2
          },
          width: 1,
          dashed: true
        })
      })
    }
    out.push(
      ...scriptIndicatorOverlays(
        displayBars,
        scriptIndicators,
        scriptIndResults,
        CHART_ID,
        indWin,
        dataKey
      )
    )
    return out
  }
  const overlayDeps = [
    timeframe,
    dataKey,
    displayBars,
    indicators,
    scriptSeries,
    scriptOverlay,
    hlines,
    scriptHidden,
    scriptOffset,
    scriptIndicators,
    scriptIndResults
  ]
  const overlays = useMemo(() => buildOverlays(overlayWindow), [...overlayDeps, overlayWindow])
  const legendOverlays = useMemo(() => buildOverlays(), overlayDeps)
  profEnd('overlays')

  // Time ticks, price grid and price axis width live in useAxisTicks.ts
  const { barSec, timeAxisRef, xTicks, gridX, gridY, priceAxisW } = useAxisTicks({
    viewport,
    displayBars,
    timeframe,
    canvasSettings,
    chartAreaRef
  })

  return (
    <main
      className="relative flex min-w-0 flex-1 flex-col max-md:order-1 max-md:min-h-0"
      style={{ '--price-w': priceAxisW + 'px' } as React.CSSProperties}
    >
      <HostScene>
        <div ref={chartAreaRef} className="relative min-h-0 flex-1">
          <FloatingToolbar />
          <ReplayBar step={replayStep(baseBars)} />
          {viewport && (
            <ChartNotes
              bars={displayBars}
              viewport={viewport}
              symbol={symbolName}
              tf={timeframe || 60}
            />
          )}
          {viewport && (
            <LabelNav
              groups={{
                labels: labelSources,
                alerts: alertSources,
                strategy: tradeSources,
                orders: orderSources,
                notes: noteSources
              }}
              kind={navKind}
              onKind={onNavKind}
              selected={navKind === 'orders' ? chartKey : labelSrc}
              onSelect={onNavSelect}
              center={(viewport.left + viewport.right) / 2}
              step={timeframe || 60}
              onGo={goToLabel}
              onReplay={replayFrom}
              stepRef={navStepRef}
              latestVisible={
                displayBars.length > 0 && viewport.right < displayBars[displayBars.length - 1].time
              }
            />
          )}
          <SceneRegionEl
            name="plot"
            className="pointer-events-none absolute inset-y-0 left-0 right-[var(--price-w)]"
          />
          <div
            className="absolute bottom-0 left-0 right-[var(--price-w)] top-0"
            onContextMenu={openPriceMenu}
          >
            {viewport && (
              <>
                <ChartCanvas
                  bars={displayBars}
                  viewport={viewport}
                  onViewport={onViewport}
                  chartType={chartType}
                  interactive={interactive}
                  gridX={gridX}
                  gridY={gridY}
                  onCrosshair={onCrosshair}
                  panStepSeconds={panStep * (timeframe || 60)}
                  overlays={overlays}
                  settings={canvasSettings}
                  under={
                    <>
                      <BgColorOverlay
                        bars={displayBars}
                        viewport={viewport}
                        bgcolors={scriptHidden || !scriptOverlay ? [] : bgcolors}
                        offset={scriptOffset}
                        barSeconds={timeframe || 60}
                      />
                      <FillOverlay
                        bars={displayBars}
                        viewport={viewport}
                        series={scriptSeries}
                        fills={scriptHidden || !scriptOverlay ? [] : fills}
                        offset={scriptOffset}
                      />
                      {scriptIndicators
                        .filter((si) => !si.hidden && (si.chartId ?? CHART_ID) === CHART_ID)
                        .map((si) => {
                          const r = scriptIndResults[si.id]
                          if (!r) return null
                          if (r.dataKey !== undefined && r.dataKey !== dataKey) return null
                          if (r.overlay === false) return null
                          const off = wallLowerBound(displayBars, r.firstTime)
                          return (
                            <Fragment key={si.id}>
                              <BgColorOverlay
                                bars={displayBars}
                                viewport={viewport}
                                bgcolors={r.bgcolors ?? []}
                                offset={off}
                                barSeconds={timeframe || 60}
                              />
                              <FillOverlay
                                bars={displayBars}
                                viewport={viewport}
                                series={r.series}
                                fills={r.fills ?? []}
                                offset={off}
                              />
                            </Fragment>
                          )
                        })}
                    </>
                  }
                />
                <>
                  <ShapeOverlay
                    bars={displayBars}
                    viewport={viewport}
                    shapes={scriptHidden || !scriptOverlay ? [] : shapes}
                    offset={scriptOffset}
                  />
                  <TradeOverlay
                    bars={displayBars}
                    viewport={viewport}
                    trades={scriptHidden ? [] : tradeOverlayTrades}
                    offset={scriptOffset}
                  />
                  <DrawObjectsOverlay
                    bars={displayBars}
                    viewport={viewport}
                    draws={scriptHidden ? [] : draws}
                    offset={scriptOffset}
                  />
                  <TableOverlay draws={scriptHidden ? [] : draws} />
                  <OrdersOverlay bars={displayBars} viewport={viewport} symbol={symbolName} />
                  <AlertOverlay
                    bars={displayBars}
                    viewport={viewport}
                    alerts={scriptHidden ? [] : alerts}
                    offset={scriptOffset}
                  />
                  {scriptIndicators
                    .filter((si) => !si.hidden && (si.chartId ?? CHART_ID) === CHART_ID)
                    .map((si) => {
                      const r = scriptIndResults[si.id]
                      if (!r) return null
                      if (r.dataKey !== undefined && r.dataKey !== dataKey) return null
                      if (r.overlay === false) return null
                      const off = wallLowerBound(displayBars, r.firstTime)
                      return (
                        <Fragment key={si.id}>
                          <ShapeOverlay
                            bars={displayBars}
                            viewport={viewport}
                            shapes={r.shapes ?? []}
                            offset={off}
                          />
                          <DrawObjectsOverlay
                            bars={displayBars}
                            viewport={viewport}
                            draws={r.draws ?? []}
                            offset={off}
                          />
                          <TableOverlay draws={r.draws ?? []} />
                          <TradeOverlay
                            bars={displayBars}
                            viewport={viewport}
                            trades={r.trades ?? []}
                            offset={off}
                          />
                          <AlertOverlay
                            bars={displayBars}
                            viewport={viewport}
                            alerts={r.alerts ?? []}
                            offset={off}
                          />
                        </Fragment>
                      )
                    })}
                </>
                <AlertEditDialog />
                {/* dims at once on a symbol or interval change; below the legend (--z-hud) */}
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-0 z-[var(--z-overlay)] bg-bg"
                  style={{ opacity: pendingId ? 0.6 : 0 }}
                />
                <ChartLegend
                  loading={pendingId ? instrumentLabel(pendingId) : undefined}
                  bars={displayBars}
                  symbol={displayName}
                  symbolId={parseInstrument(symbolName) ? symbolName : undefined}
                  timeframeLabel={intervalLabel(timeframe)}
                  kind={symInfo?.kind}
                  source={symInfo?.source}
                  marketOpen={symInfo?.open}
                  scriptTitle={scriptTitle}
                  series={scriptSeries}
                  scriptOffset={scriptOffset}
                  overlays={legendOverlays}
                />
                {replay.picking && baseBars.length > 0 && (
                  <ReplayPicker
                    viewport={viewport}
                    firstTime={baseBars[0].time}
                    lastTime={baseBars[baseBars.length - 1].time}
                  />
                )}
                <DrawingOverlay bars={displayBars} viewport={viewport} />
                <PriceAlertLines viewport={viewport} />
                <TradeLines viewport={viewport} symbol={symbolName} />
                <TradeWidget symbol={symbolName} dock={fullscreen ? undefined : orderDock} />
              </>
            )}
          </div>
          {viewport && (
            <>
              {displayBars.length > 0 &&
                viewport.right < displayBars[displayBars.length - 1].time && (
                  <div className="absolute bottom-2 right-[calc(var(--price-w)+32px)] z-[var(--z-overlay)]">
                    <button
                      type="button"
                      onClick={() => scrollLatestRef.current()}
                      aria-label="Scroll to the most recent bar"
                      className="icon-btn h-9 w-9 bg-bg/90 text-fg ring-1 ring-border hover:text-strong"
                    >
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="m6 17 5-5-5-5" />
                        <path d="m13 17 5-5-5-5" />
                      </svg>
                    </button>
                  </div>
                )}
              <AxisBar
                orientation="price"
                viewport={viewport}
                onViewport={onViewport}
                onManualStart={disableAutoFit}
                className="absolute bottom-0 right-0 top-0 w-[var(--price-w)] cursor-ns-resize select-none border-l border-border bg-bg"
                onFit={onFitPrice}
              >
                <>
                  <SceneRegionEl name="price" className="pointer-events-none absolute inset-0" />
                  <PriceTicks
                    viewport={viewport}
                    ticks={gridY}
                    textSize={canvasSettings.textSize}
                    textColor={canvasSettings.textColor}
                    precision={canvasSettings.precision}
                  />
                  <PriceTags
                    viewport={viewport}
                    bars={displayBars}
                    step={timeframe || 60}
                    countdown={!replay.active && symInfo?.open !== false}
                  />
                </>
                <AlertPriceLabels viewport={viewport} />
                <CrosshairPriceLabel viewport={viewport} />
              </AxisBar>
              <CrosshairMenu viewport={viewport} symbol={symbolName} />
              {seamsAt.map((s) => (
                <SeamMarker
                  key={s.time}
                  at={(s.at - viewport.left) / (viewport.right - viewport.left)}
                  zero={(0 - viewport.bottom) / (viewport.top - viewport.bottom || 1)}
                />
              ))}
              {remoteRef.current &&
                (remoteRef.current.done || baseBars.length >= HISTORY_MAX_BARS) &&
                baseBars.length > 0 &&
                viewport.left < baseBars[0].time && (
                  <HistoryEndMarker
                    at={(baseBars[0].time - viewport.left) / (viewport.right - viewport.left)}
                    zero={(0 - viewport.bottom) / (viewport.top - viewport.bottom || 1)}
                    reason={remoteRef.current.done ? (remoteRef.current.end ?? 'start') : 'cap'}
                    bars={baseBars.length}
                    open={endOpenKey === remoteRef.current.key}
                    onShowSaved={hasSaved ? () => void showSaved() : undefined}
                    onToggle={(open) => setEndOpenKey(open ? (remoteRef.current?.key ?? '') : '')}
                  />
                )}
            </>
          )}
        </div>
        {viewport && !scriptHidden && !scriptOverlay && scriptSeries.length > 0 && (
          <MemoSubPane
            onViewport={onViewport}
            bars={displayBars}
            viewport={viewport}
            series={scriptSeries}
            offset={scriptOffset}
            hlines={hlines}
            fills={fills}
            bgcolors={bgcolors}
            barSeconds={timeframe || 60}
            shapes={shapes}
            title={scriptTitle}
          />
        )}
        {viewport &&
          scriptIndicators
            .filter((si) => !si.hidden && (si.chartId ?? CHART_ID) === CHART_ID)
            .map((si) => {
              const r = scriptIndResults[si.id]
              if (!r || r.overlay !== false || r.series.length === 0) return null
              if (r.dataKey !== undefined && r.dataKey !== dataKey) return null
              return (
                <MemoSubPane
                  onViewport={onViewport}
                  key={si.id}
                  bars={displayBars}
                  viewport={viewport}
                  series={r.series}
                  offset={wallLowerBound(displayBars, r.firstTime)}
                  hlines={r.hlines ?? []}
                  fills={r.fills ?? []}
                  bgcolors={r.bgcolors ?? []}
                  barSeconds={timeframe || 60}
                  shapes={r.shapes ?? []}
                  indId={si.id}
                />
              )
            })}
        {viewport && (
          <div className="relative h-6 shrink-0">
            <AxisBar
              orientation="time"
              viewport={viewport}
              onViewport={onViewport}
              className="absolute bottom-0 left-0 right-[var(--price-w)] h-6 cursor-ew-resize select-none border-t border-border bg-bg"
              panStepSeconds={panStep * (timeframe || 60)}
              onFit={onFitTime}
            >
              <div ref={timeAxisRef} className="pointer-events-none absolute inset-0">
                <SceneRegionEl name="time" className="pointer-events-none absolute inset-0" />
                <>
                  <TimeTicks
                    viewport={viewport}
                    ticks={xTicks}
                    textSize={canvasSettings.textSize}
                    textColor={canvasSettings.textColor}
                  />
                </>
              </div>
              <CrosshairTimeLabel viewport={viewport} barSeconds={barSec} />
              <ReplayCutLabel viewport={viewport} />
            </AxisBar>
            <div className="absolute bottom-0 right-0 z-[var(--z-hud)] flex h-6 w-[var(--price-w)] items-center justify-center gap-0.5 border-l border-t border-border bg-bg">
              <button
                type="button"
                title={priceAutoFit ? 'Auto-fit price: on (click to turn off)' : 'Auto-fit price'}
                onClick={() => (priceAutoFit ? disableAutoFit() : onFitPrice())}
                className={
                  'icon-btn h-5 w-5 ' +
                  (priceAutoFit ? '!text-accent bg-accent/15 hover:bg-accent/25' : 'hover:text-fg')
                }
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M4 3h16" />
                  <path d="M4 21h16" />
                  <path d="M12 7v10" />
                  <path d="m9 10 3-3 3 3" />
                  <path d="m9 14 3 3 3-3" />
                </svg>
              </button>
              <button
                type="button"
                title="Settings"
                aria-label="Settings"
                onClick={() => useStore.getState().setCanvasSettingsOpen(true)}
                className="icon-btn h-5 w-5 text-muted hover:text-fg"
              >
                <Icon name="settings" size={14} className="text-fg2" />
              </button>
            </div>
          </div>
        )}
        {viewport && (
          <AlertToasts
            bars={displayBars}
            sources={alertToastSources}
            symbol={displayName}
            active={!replay.picking}
            resetKey={symbolName + '|' + timeframe + '|' + (replay.active ? 'replay' : 'live')}
            onEdit={onEditAlerts}
          />
        )}
        <IndicatorSettings />
        <DrawingSettings />
      </HostScene>
    </main>
  )
}

export const ChartStage = withProf('ChartStage', memo(ChartStageRaw))

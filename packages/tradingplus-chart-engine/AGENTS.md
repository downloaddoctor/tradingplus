# tradingplus-chart-engine

## PROJECT
WebGL2 and Canvas2D candle renderer plus viewport, scale and axis math; TypeScript, DOM canvas only, no React

## ENTRY-POINTS
src/index.ts — exports ChartRenderer, RenderOptions, scale helpers (realTime, chartTime, setTimeShiftsFromBars), axisTicks, indicators, viewport helpers
 exported from src/scale.ts but not from index.ts: decimatePoints, markerStackOffset, DOT_STYLES, BAR_STYLES, DIRECTIONAL_MARKER_STYLES, MONTHS, fld, hm12, tzOffsetMin

## MODULES
src/engine.ts — ChartRenderer(canvas): tries WebGLRenderer, falls back to Canvas2DRenderer; backend = webgl2 or canvas2d; render, resize, destroy; re-exports RenderOptions from scale.ts
src/scale.ts — chartTime (inverse of realTime), Bar (re-export of data-adapters type), ChartType, Timeframe, Viewport, PriceRange, Projection, PointCols, ShadeSpec, OverlaySpec, CandleStyle; priceRange, priceRangeIn, aggregateBars, aggregateTail, visibleWindow, createProjection, markerRadius, decimatePoints; timezone, gap-shift and price format state; RenderOptions (the one options type of the engine and both backends), candleBodyWidth (the one candle body width rule of both backends)
src/viewport.ts — defaultViewport (last 200 bars), viewportForWindow, panViewport, zoomViewport, panPriceViewport, zoomPriceViewport, setViewportPadding
src/axisTicks.ts — axisTicks(bars, left, right, widthPx, barSeconds, measure) → AxisTick[]
src/indicators.ts — sma, ema, rsi, macd, bollinger over bar closes (timestamped points)
src/webgl/renderer.ts — WebGLRenderer: batch cache, instanced candles, overlays, shades
src/webgl/instances.ts — instance buffer layout (INST_F=7), instPrefixHash, fillInst
src/webgl/shaders.ts — VS and FS for plain colour vertices; VS_C for instanced candles
src/webgl/vertexBuf.ts — F32Buf growable vertex writer
src/webgl/glColors.ts — default colours, hexToRgb, hexAlpha, candleSig with bounded caches
src/canvas2d/renderer.ts — Canvas2DRenderer, same render contract and visuals

## ARCHITECTURE
imports data-adapters types only, by relative path (../../tradingplus-data-adapters/src/types) → root AGENTS.md
?renderer=canvas2d in the URL forces the fallback
WebGL batches — each batch keeps its own GPU buffer keyed by a signature (type, size, viewport, last bar, style, grid); a signature hit rebinds and draws without rebuilding
instanced candles — per-bar data in one persistent GPU buffer; append or forming-bar change uploads only touched instances; pan and zoom only change uniforms; first-bar change, shrink or prefix-hash mismatch rebuilds
instanced time — split into hi and lo float32 parts (hi multiple of 65536) relative to the first bar; prices stored relative to the last close at build time
draw order — shades, grid lines, instanced candles, volume, triangles, line strip, overlays
price range — priceRangeIn uses 64-bar min/max block summaries for windows of 256 bars or more
overlays — decimatePoints keeps first, min, max and last point per pixel column when points exceed 3 per column
axis ticks — candidate labels cached per level for a 7-span range; year, month and day labels always kept; clock labels thinned by one uniform level

## INVARIANTS
candle geometry is pixel-snapped so 1px lines and edges land on whole device pixels
WebGL canvas size is whole device pixels
bar time is shifted when gaps are closed; Bar.rt holds real time; realTime(t) maps shifted to real time for labels and ticks
drawing points are stored in wall-clock time (realTime) and projected with chartTime, so they survive interval changes on gapped data
chart price never goes below 0 (pan and zoom clamp)
time zoom never goes below a span of 600 seconds
non-finite viewport falls back to defaultViewport

## GOTCHAS
module-level state in scale.ts (timezone offset, price precision, gap shifts), viewport.ts (padding) and axisTicks.ts (caches) is shared by every chart instance; the app mounts one ChartStage and one useChartBars, so nothing is shared wrongly today (a second chart on other data would overwrite the gap shifts: make it per instance first)
initInstanced swallows shader and link errors and falls back to the CPU geometry path; no test compiles GLSL
marker stacking sign differs between backends because screen y grows downward in Canvas2D and NDC y grows upward in WebGL
overlay batch key is ov plus the id (or first point time) plus the style; overlays that disappear are dropped each frame
setTimeShiftsFromBars assumes same-history appends so only the tail is rescanned

## DEBT
src/canvas2d/renderer.ts and src/webgl/renderer.ts still duplicate the per-type draw loops (volume, candles, markers)
src/webgl/renderer.ts holds the per-type draw paths in one long render()

## MAP
src/webgl/** → MODULES ARCHITECTURE GOTCHAS
src/canvas2d/** → MODULES GOTCHAS
src/scale.ts → ENTRY-POINTS MODULES INVARIANTS GOTCHAS
src/viewport.ts → MODULES INVARIANTS
src/axisTicks.ts → MODULES ARCHITECTURE
src/index.ts → ENTRY-POINTS

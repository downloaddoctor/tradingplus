import { useEffect, useState } from 'react'
import type { Dispatch, MutableRefObject, SetStateAction } from 'react'
import type { Bar, Viewport } from '@tradingplus/chart-engine'
import { market, mergeBars, parseInstrument } from '@tradingplus/data-adapters'
import type { ImportMode } from '@tradingplus/data-adapters'
import { useLayouts } from '../chart/layoutManager'
import {
  deleteDataset,
  getActiveDataset,
  listDatasets,
  loadDataset,
  saveDataset,
  setActiveDataset
} from '../data/datasetStore'
import { INITIAL_CANDLES, loadNewer, makeRemote, nativeStep, parseKey } from '../bars/remoteData'
import { fullHistory, openWindow } from '../bars/barRepo'
import type { Remote } from '../bars/barRepo'
import { clearIndicatorCaches } from '../script/indicators'
import * as nav from '../script/navSources'
import { useProxyState } from './ProxyStatus'

export const HISTORY_CHUNK_MAX_BASE = 100000

type Ref<T> = MutableRefObject<T>
type Switch = { vp: Viewport; from: number; panned: boolean; wall?: number } | null

interface Deps {
  symbolName: string
  timeframe: number
  closeGaps: (bars: Bar[]) => Bar[]
  setBaseBars: (bars: Bar[]) => void
  setSymbolName: (name: string) => void
  setStreamKey: (key: string) => void
  setPending: (id: string | null) => void
  setImportOpen: (open: boolean) => void
  setTimeframe: Dispatch<SetStateAction<number>>
  setEndOpenKey: (key: string) => void
  baseRef: Ref<Bar[]>
  rawBarsRef: Ref<Bar[]>
  remoteRef: Ref<Remote | null>
  remoteReqRef: Ref<number>
  demoRef: Ref<boolean>
  syncingRef: Ref<Remote | null>
  pendingRef: Ref<string | null>
  loadingOlderRef: Ref<boolean>
  switchRef: Ref<Switch>
  initKeyRef: Ref<number | null>
  scriptAnchorRef: Ref<Map<string, number>>
  viewportRef: Ref<Viewport | null>
  displayBarsRef: Ref<Bar[]>
  timeframeRef: Ref<number>
  endShownRef: Ref<string>
  symbolRef: Ref<string>
  symOpenRef: Ref<boolean | null>
}

// Datasets and provider symbols: open, sync, import, delete; the interval-change reload and the MCP bridge select.
export function useDatasets(d: Deps) {
  const { symbolName, timeframe, closeGaps, setBaseBars, setSymbolName, setStreamKey } = d
  const { setPending, setImportOpen, setTimeframe, setEndOpenKey } = d
  const { baseRef, rawBarsRef, remoteRef, remoteReqRef, demoRef, syncingRef, pendingRef } = d
  const { loadingOlderRef, switchRef, initKeyRef, scriptAnchorRef, viewportRef } = d
  const { displayBarsRef, timeframeRef, endShownRef, symbolRef, symOpenRef } = d
  const [datasetNames, setDatasetNames] = useState<string[]>([])
  const [activeName, setActiveName] = useState<string | null>(null)
  const refreshDatasets = async () => {
    // per-interval caches ('binance:BTCUSDT@900') are internal: list only the symbol
    setDatasetNames((await listDatasets()).map((d) => d.name).filter((n) => !/(@|~)\d+$/.test(n)))
    const act = await getActiveDataset()
    setActiveName(act ? act.replace(/@\d+$/, '') : act)
  }
  const selectDataset = async (name: string) => {
    const rk = parseKey(name)
    if (rk) return openRemote(rk.id)
    // a provider request still in flight must not replace the dataset
    ++remoteReqRef.current
    setPending(null)
    demoRef.current = false
    useLayouts.getState().leaveDemo()
    const d = await loadDataset(name)
    clearIndicatorCaches()
    if (!d || d.bars.length < 2) return
    setSymbolName(d.name)
    setActiveName(d.name)
    remoteRef.current = null
    switchRef.current = null
    initKeyRef.current = null
    rawBarsRef.current = d.bars
    setBaseBars(closeGaps(d.bars))
    void saveDataset(d.name, d.bars).then(refreshDatasets)
  }
  const showRemote = (remote: Remote, got: Bar[]) => {
    clearIndicatorCaches()
    demoRef.current = false
    useLayouts.getState().leaveDemo()
    // another symbol always opens at the live edge
    if (remoteRef.current?.id !== remote.id) switchRef.current = null
    remoteRef.current = remote
    setStreamKey(remote.key)
    // reopened on the next start; a window served from the store writes nothing by itself
    void setActiveDataset(remote.key)
    loadingOlderRef.current = false
    setSymbolName(remote.id)
    setActiveName(remote.id)
    initKeyRef.current = null
    rawBarsRef.current = got
    setBaseBars(closeGaps(got))
  }
  // Fetch only the candles after the last stored one, append (merge) and persist. Used on open, on startup and by Live.
  // auto = a timer tick: skipped while the market is closed (nothing new can arrive); opening a symbol always syncs once
  const syncRemote = async (auto = false) => {
    const rem = remoteRef.current
    if (!rem || syncingRef.current === rem) return
    if (auto && symOpenRef.current === false) return
    const last = rawBarsRef.current[rawBarsRef.current.length - 1]?.time
    if (last === undefined) return
    syncingRef.current = rem
    try {
      const fresh = await loadNewer(rem, last)
      if (remoteRef.current !== rem || fresh.length === 0) return
      const all = mergeBars(rawBarsRef.current, fresh, 'merge')
      rawBarsRef.current = all
      // opened at the live edge: go to the new live edge once the newer candles are in
      const vp = viewportRef.current
      const shown = displayBarsRef.current
      if (!vp || shown.length === 0 || vp.right >= shown[shown.length - 1].time) {
        initKeyRef.current = null
      }
      setBaseBars(closeGaps(all))
    } catch {
      // offline or rate limited: keep what is stored
    } finally {
      if (syncingRef.current === rem) syncingRef.current = null
    }
  }
  // Watchlist click: cached symbol = show the stored bars, then fetch only what is newer; new symbol = latest 1000.
  const openRemote = async (id: string) => {
    const remote = makeRemote(id, nativeStep(id, timeframeRef.current))
    if (!remote) return
    const req = ++remoteReqRef.current
    setPending(id)
    try {
      // the repository serves the newest window from the store, or fetches and saves it (one API request)
      // INITIAL_CANDLES candles of the current timeframe, in base-step bars
      const perCandle = Math.max(1, Math.round((timeframeRef.current || 60) / remote.step))
      // an interval change from a panned back view must load back to the saved left candle, else it lands on the oldest loaded one
      const sw = switchRef.current
      const reach =
        sw?.panned && sw.wall !== undefined && remoteRef.current?.id === id
          ? Math.ceil((Date.now() / 1000 - sw.wall) / remote.step) +
            Math.ceil((sw.vp.right - sw.vp.left) / 2 / sw.from) * perCandle +
            50
          : 0
      const got = await openWindow(
        remote,
        Math.min(HISTORY_CHUNK_MAX_BASE, Math.max(INITIAL_CANDLES * perCandle, reach)),
        scriptAnchorRef.current.get(nav.dataKeyOf(id, timeframeRef.current))
      )
      if (req !== remoteReqRef.current || got.length < 2) return
      showRemote(remote, got)
      await syncRemote()
      void refreshDatasets()
    } catch {
      // network error: keep the current chart
    } finally {
      if (req === remoteReqRef.current) setPending(null)
    }
  }
  const removeDataset = async (name: string) => {
    await deleteDataset(name)
    // also drop the per-interval caches of the same symbol
    for (const d of await listDatasets()) {
      if (d.name.startsWith(name + '@') || d.name.startsWith(name + '~'))
        await deleteDataset(d.name)
    }
    await refreshDatasets()
  }
  // Timeframe change on a provider symbol: use the provider's native interval (cached per interval); when the
  // provider lacks it, the largest smaller native interval that divides it is loaded and aggregated.
  useEffect(() => {
    // a symbol still loading wins over the one on screen, so an interval change never drops it
    const rem = remoteRef.current
    const id = pendingRef.current ?? rem?.id
    if (!id) return
    if (rem && rem.id === id && rem.step === nativeStep(id, timeframe)) {
      // already on the right step: drop a request for another interval
      if (pendingRef.current) {
        ++remoteReqRef.current
        setPending(null)
      }
      return
    }
    void openRemote(id)
  }, [timeframe])
  // test lab (?demo=true): its panel asks for a case to be opened
  useEffect(() => {
    const onOpen = (e: Event) => {
      // every case runs on 1m, and its end card may open again
      setTimeframe(60)
      timeframeRef.current = 60
      endShownRef.current = ''
      setEndOpenKey('')
      void openRemote((e as CustomEvent<string>).detail)
    }
    window.addEventListener('tradingplus:lab-open', onOpen)
    return () => window.removeEventListener('tradingplus:lab-open', onOpen)
  }, [])
  useEffect(() => {
    void refreshDatasets()
  }, [])
  useEffect(() => {
    const spec = new URLSearchParams(window.location.search).get('mcp')
    if (!spec) return
    let stop = () => {}
    let dead = false
    void import('../mcp/mcpBridge').then((m) => {
      if (!dead)
        stop = m.startBridge(spec, {
          getBars: () => baseRef.current,
          getSymbol: () => parseInstrument(symbolRef.current)?.symbol ?? symbolRef.current,
          select: (name) => selectDataset(name)
        })
    })
    return () => {
      dead = true
      stop()
    }
  }, [])
  const importBars = async (incoming: Bar[], name: string, mode: ImportMode) => {
    const rem = remoteRef.current
    const req = ++remoteReqRef.current
    // a provider chart holds only a window: merge with everything stored for it
    const full = rem && mode !== 'replace' ? await fullHistory(rem) : null
    if (req !== remoteReqRef.current) return
    // the on-screen bars may be newer than the stored ones (forming candle)
    const current = full ? mergeBars(full.bars, rawBarsRef.current, 'merge') : rawBarsRef.current
    const bars = mergeBars(current, incoming, mode)
    clearIndicatorCaches()
    rawBarsRef.current = bars
    remoteRef.current = null
    demoRef.current = false
    useLayouts.getState().leaveDemo()
    setPending(null)
    // the plain symbol, never the instrument id: an import must not overwrite a provider cache
    const label = mode === 'replace' ? name : (parseInstrument(symbolName)?.symbol ?? symbolName)
    void saveDataset(label, bars).then(refreshDatasets)
    setActiveName(label)
    setSymbolName(label)
    initKeyRef.current = null
    setBaseBars(closeGaps(bars))
    setImportOpen(false)
  }
  // Startup: the stored symbol is already shown (bootstrap); append only the candles newer than its last one.
  useEffect(() => {
    void syncRemote()
  }, [])

  // The proxy came up while demo candles are shown: open the real default symbol (the chart dims while it loads).
  const proxyUp = useProxyState().up
  useEffect(() => {
    if (proxyUp !== true || !demoRef.current) return
    const id = market.defaults()[0]
    if (id) void openRemote(id)
  }, [proxyUp])

  return {
    datasetNames,
    activeName,
    selectDataset,
    openRemote,
    syncRemote,
    removeDataset,
    importBars
  }
}

import { useStore } from '../state/store'
import { DEFAULT_CHART_ID } from '../state/chartId'

// strategy('title', ...) as a statement of its own; indicator scripts never match
export const STRATEGY_RE = /^\s*strategy\s*\(/m

// True while a strategy sits in the console editor or on the chart. A strategy is judged on everything the symbol has
// in storage, so the chart then holds all stored candles and scripts run on all of them (useOlderHistory, useScriptWindow).
export function useHasStrategy(): boolean {
  return useStore(
    (s) =>
      STRATEGY_RE.test(s.script) ||
      s.scriptIndicators.some(
        (i) =>
          !i.hidden &&
          (i.chartId ?? DEFAULT_CHART_ID) === DEFAULT_CHART_ID &&
          STRATEGY_RE.test(i.source)
      )
  )
}

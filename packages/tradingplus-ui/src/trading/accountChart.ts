// What the chart reads from the shown account, so components never select paper state themselves.
import { useTrading } from './trading'
import { useAdapter } from './tradingLayer'

/** Executions of the shown account for the chart: arrows, the demo account's closed trades and its open position of the symbol. */
export function useChartExecutions(symbol: string) {
  const adapter = useAdapter()
  const marks = useTrading((s) => adapter.marksOf(s.paper))
  const closedAll = useTrading((s) => s.paper.closed)
  const position = useTrading((s) =>
    adapter.kind === 'paper' ? s.paper.positions[symbol] : undefined
  )
  return { marks, closed: adapter.kind === 'paper' ? closedAll : undefined, position }
}

/** Closes the open order ticket, whichever account it was for. */
export const closeDraft = (): void => useTrading.getState().setDraft(null)

/** True while an order ticket of this symbol is open. */
export const useDraftOpen = (sym: string): boolean => useTrading((s) => s.draft?.sym === sym)

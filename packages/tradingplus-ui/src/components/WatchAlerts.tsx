import { useState } from 'react'
import { useStore } from '../state/store'
import { instrumentId, instrumentLabel, market } from '@tradingplus/data-adapters'
import { HAS_ALERT } from '../alerts/watchAlerts'
import { Icon } from './Icon'
import { SymbolSearch } from './lazyDialogs'

/** Indicator alerts: per alert-raising script indicator, the symbols it alerts on (even when not on the chart). */
export function WatchAlerts() {
  const inds = useStore((s) => s.scriptIndicators)
  const update = useStore((s) => s.updateScriptIndicator)
  const [adding, setAdding] = useState<string | null>(null)
  const list = inds.filter((i) => HAS_ALERT.test(i.source))
  if (list.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-raised text-muted">
          <Icon name="bell" size={18} />
        </span>
        <p className="text-xs leading-relaxed text-muted">
          No indicator raises alerts yet. Use alertcondition(...) or alert(...) in a PlusScript
          indicator.
        </p>
      </div>
    )
  }
  const target = list.find((i) => i.id === adding)
  return (
    <div className="flex flex-col gap-2">
      {list.map((ind) => {
        const watch = ind.watch ?? []
        return (
          <div key={ind.id} className="rounded-lg border border-border bg-raised/40 p-2.5">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent/20 text-accent">
                <Icon name="bell" size={13} />
              </span>
              <span className="min-w-0 flex-1 truncate text-xs font-semibold text-strong">
                {ind.title || 'Script'}
              </span>
              <button
                type="button"
                title="Enable on another symbol"
                aria-label="Enable on another symbol"
                onClick={() => setAdding(ind.id)}
                className="icon-btn h-6 w-6 shrink-0 text-muted hover:text-strong"
              >
                <Icon name="plus" size={14} />
              </button>
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              {watch.length === 0 && (
                <span className="text-[10px] leading-relaxed text-muted">
                  Off on every symbol. Click the bell in this indicator's chart legend to enable it
                  on the open symbol.
                </span>
              )}
              {watch.map((sym) => (
                <span
                  key={sym}
                  className="flex items-center gap-1 rounded-full bg-raised py-0.5 pe-1 ps-2 text-[10px] text-fg"
                >
                  {instrumentLabel(sym)}
                  <button
                    type="button"
                    title={'Disable on ' + sym}
                    aria-label={'Disable on ' + sym}
                    onClick={() => update(ind.id, { watch: watch.filter((x) => x !== sym) })}
                    className="flex h-4 w-4 items-center justify-center rounded-full text-muted hover:text-down"
                  >
                    <Icon name="x" size={10} />
                  </button>
                </span>
              ))}
            </div>
          </div>
        )
      })}
      <p className="px-1 text-[10px] leading-relaxed text-muted">
        Runs at the chart timeframe on any symbol with a live feed, while the page is open.
      </p>
      {target && (
        <SymbolSearch
          action="add"
          onPick={(providerId, symbol) => {
            const cur = target.watch ?? []
            const id = instrumentId(providerId, symbol)
            if (market.stream(id, 60) && !cur.includes(id)) {
              update(target.id, { watch: [...cur, id] })
            }
          }}
          onClose={() => setAdding(null)}
        />
      )}
    </div>
  )
}

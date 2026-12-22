import { useEffect, useState } from 'react'
import { visibleInterval } from '../data'
import { instrumentLabel, market } from '@tradingplus/data-adapters'
import type { Quote } from '@tradingplus/data-adapters'
import { Icon } from './Icon'
import { SymbolSearch } from './lazyDialogs'
import { setWatchItems, useWatchItems, watchKey } from '../workspace/watchlistStore'
import type { WatchItem } from '../workspace/watchlistStore'

interface WatchlistProps {
  grow?: boolean
  // symbol id currently on the chart
  active: string
  onSelect: (providerId: string, symbol: string) => void
}

const REFRESH_MS = 15000

import { quotePrice as fmtPrice } from '../trading/format'

export function Watchlist({ grow = true, active, onSelect }: WatchlistProps) {
  const [quotes, setQuotes] = useState<Record<string, Quote>>({})
  const items = useWatchItems()
  const [adding, setAdding] = useState(false)
  const [dragKey, setDragKey] = useState<string | null>(null)
  // changes when symbols are added or removed, not when they are only reordered
  const quoteKey = items.map(watchKey).sort().join(',')

  const update = setWatchItems
  const add = (providerId: string, symbol: string) => {
    const item: WatchItem = { providerId, symbol }
    if (!items.some((i) => watchKey(i) === watchKey(item))) update([...items, item])
  }
  // Move the dragged row to the position of the row it was dropped on.
  const dropOn = (target: string) => {
    const from = items.findIndex((i) => watchKey(i) === dragKey)
    const to = items.findIndex((i) => watchKey(i) === target)
    setDragKey(null)
    if (from < 0 || to < 0 || from === to) return
    const next = [...items]
    next.splice(to, 0, ...next.splice(from, 1))
    update(next)
  }

  useEffect(() => {
    let dead = false
    const ctl = new AbortController()
    const keys = quoteKey ? quoteKey.split(',') : []
    const load = async () => {
      const q = await market.quotes(keys, ctl.signal)
      if (dead) return
      setQuotes((prev) => ({ ...prev, ...q }))
    }
    void load()
    const stop = visibleInterval(() => void load(), REFRESH_MS)
    return () => {
      dead = true
      ctl.abort()
      stop()
    }
  }, [quoteKey])

  return (
    <aside
      className={
        'flex min-h-0 w-full flex-col bg-bg ' +
        (grow ? 'flex-1' : 'max-h-64 shrink-0 border-t border-border')
      }
    >
      <div className="flex items-center justify-between border-b border-border px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
        <span>Watchlist</span>
        <button
          type="button"
          title="Add symbol"
          aria-label="Add symbol"
          onClick={() => setAdding(true)}
          className="icon-btn h-6 w-6 text-base leading-none hover:text-fg"
        >
          +
        </button>
      </div>
      <div className="grid grid-cols-[1fr_auto_auto] gap-x-3 px-3 py-1 text-[10px] text-muted">
        <span>Symbol</span>
        <span className="text-end">Last</span>
        <span className="text-end">Chg%</span>
      </div>
      <div className="flex-1 overflow-auto scroll-area">
        {items.map((item) => {
          const key = watchKey(item)
          const q = quotes[key]
          const label = instrumentLabel(key)
          return (
            <div
              key={key}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('text/plain', key)
                setDragKey(key)
              }}
              onDragEnd={() => setDragKey(null)}
              onDragOver={(e) => {
                if (dragKey) e.preventDefault()
              }}
              onDrop={(e) => {
                e.preventDefault()
                dropOn(key)
              }}
              className={
                'group relative hover:bg-border ' +
                (key === active ? 'bg-raised ' : '') +
                (key === dragKey ? 'opacity-40' : '')
              }
            >
              <button
                type="button"
                title={'Open ' + label + ' (drag to reorder)'}
                onClick={() => onSelect(item.providerId, item.symbol)}
                className="grid w-full grid-cols-[1fr_auto_auto] gap-x-3 px-3 py-1.5 text-start text-xs max-md:min-h-10 max-md:items-center max-md:pe-9"
              >
                <span className="truncate font-semibold text-fg">{label}</span>
                <span className="text-end font-mono text-fg">{q ? fmtPrice(q.price) : '...'}</span>
                <span
                  className="text-end font-mono group-hover:invisible"
                  style={{
                    color: !q
                      ? 'var(--color-muted)'
                      : q.changePct >= 0
                        ? 'var(--color-up)'
                        : 'var(--color-down)'
                  }}
                >
                  {q ? (q.changePct >= 0 ? '+' : '') + q.changePct.toFixed(2) + '%' : ''}
                </span>
              </button>
              <button
                type="button"
                title={'Remove ' + label}
                aria-label={'Remove ' + label}
                onClick={() => update(items.filter((i) => watchKey(i) !== key))}
                className="absolute end-2 top-1/2 hidden h-5 w-5 -translate-y-1/2 items-center justify-center rounded-md text-muted hover:text-down group-hover:flex max-md:end-0 max-md:flex max-md:h-10 max-md:w-10"
              >
                <Icon name="x" size={12} />
              </button>
            </div>
          )
        })}
        {items.length === 0 && (
          <p className="px-3 py-3 text-xs text-muted">No symbols. Use + to add one.</p>
        )}
      </div>
      <p className="border-t border-border px-3 py-2 text-[10px] text-muted">
        Click a symbol to load it. Drag to reorder. Hover to remove.
      </p>
      {adding && <SymbolSearch action="add" onPick={add} onClose={() => setAdding(false)} />}
    </aside>
  )
}

import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { instrumentId, market } from '@tradingplus/data-adapters'
import { toggleWatch, useWatchItems, watchKey } from '../workspace/watchlistStore'
import type { SearchHit } from '@tradingplus/data-adapters'
import { Icon } from './Icon'
import { ProviderIcon } from './ProviderIcon'

interface SymbolSearchProps {
  onPick: (providerId: string, symbol: string) => void
  onClose: () => void
  initial?: string
  // what Enter does, shown in the footer hint
  action?: 'open' | 'add'
}

type Hit = SearchHit

// one card per instrument within a provider (its listings or a family of contracts): first hit on top, the rest under its +N chip; each provider has its own groups
interface Group {
  key: string
  items: Hit[]
}

const DEBOUNCE_MS = 300

// futures group by the underlying symbol (the letters before the first digit, space, = or !), everything else by name
const groupName = (h: Hit): string =>
  (h.type === 'FUTURE' || h.type === 'OPTION'
    ? (/^[A-Za-z&]+/.exec(h.label)?.[0] ?? h.label)
    : (h.name ?? h.label)
  )
    .trim()
    .toLowerCase()

const CATS = ['All', 'Stocks', 'Funds', 'Futures', 'Options', 'Forex', 'Crypto', 'Indices'] as const
type Cat = (typeof CATS)[number]

const TYPE_CAT: Record<string, Cat> = {
  EQUITY: 'Stocks',
  ETF: 'Funds',
  MUTUALFUND: 'Funds',
  FUTURE: 'Futures',
  OPTION: 'Options',
  CURRENCY: 'Forex',
  CRYPTOCURRENCY: 'Crypto',
  INDEX: 'Indices'
}

const TYPE_TAG: Record<string, string> = {
  EQUITY: 'STOCK',
  ETF: 'FUND',
  MUTUALFUND: 'FUND',
  FUTURE: 'FUTURES',
  OPTION: 'OPTION',
  CURRENCY: 'FOREX',
  CRYPTOCURRENCY: 'SPOT CRYPTO',
  INDEX: 'INDEX'
}

const COLORS = [
  'var(--color-accent)',
  'var(--color-up)',
  'var(--color-down)',
  'var(--color-purple)',
  'var(--color-orange)',
  'var(--color-cyan)'
]

function badgeColor(s: string): string {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
  return COLORS[h % COLORS.length]
}

function highlight(text: string, q: string): ReactNode {
  const needle = q.trim().toLowerCase()
  if (!needle) return text
  const i = text.toLowerCase().indexOf(needle)
  if (i < 0) return text
  return (
    <>
      {text.slice(0, i)}
      <span className="rounded-sm bg-accent/30 text-strong">
        {text.slice(i, i + needle.length)}
      </span>
      {text.slice(i + needle.length)}
    </>
  )
}

function Kbd({ children }: { children: ReactNode }) {
  return (
    <span className="rounded-md border border-border bg-hover2 px-1.5 py-px text-[10px] font-medium text-fg">
      {children}
    </span>
  )
}

export function SymbolSearch({ onPick, onClose, initial, action = 'open' }: SymbolSearchProps) {
  const [query, setQuery] = useState(initial ?? '')
  const [hits, setHits] = useState<Hit[]>([])
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const [sel, setSel] = useState(0)
  const [cat, setCat] = useState<Cat>('All')
  const [open, setOpen] = useState<Set<string>>(new Set())
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const watchedIds = new Set(useWatchItems().map(watchKey))

  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [])

  useEffect(() => {
    const q = query.trim()
    if (!q) {
      setHits([])
      setErrors([])
      setBusy(false)
      return
    }
    const ctl = new AbortController()
    setBusy(true)
    const t = setTimeout(() => {
      void (async () => {
        const res = await market.search(q, ctl.signal)
        if (ctl.signal.aborted) return
        setHits(res.hits)
        setOpen(new Set())
        setErrors(res.failed)
        setSel(0)
        setBusy(false)
      })()
    }, DEBOUNCE_MS)
    return () => {
      clearTimeout(t)
      ctl.abort()
    }
  }, [query])

  const counts = useMemo(() => {
    const c: Record<string, number> = { All: hits.length }
    for (const h of hits) {
      const k = TYPE_CAT[h.type ?? '']
      if (k) c[k] = (c[k] ?? 0) + 1
    }
    return c
  }, [hits])

  const shown = useMemo(
    () => (cat === 'All' ? hits : hits.filter((h) => TYPE_CAT[h.type ?? ''] === cat)),
    [hits, cat]
  )

  const groups = useMemo(() => {
    const by = new Map<string, Group>()
    for (const h of shown) {
      const key = h.providerId + '|' + (h.type ?? '') + '|' + groupName(h)
      const g = by.get(key)
      if (g) g.items.push(h)
      else by.set(key, { key, items: [h] })
    }
    return [...by.values()]
  }, [shown])

  // the rows on screen, top to bottom: what the arrow keys walk
  const rows = useMemo(
    () => groups.flatMap((g) => (open.has(g.key) ? g.items : g.items.slice(0, 1))),
    [groups, open]
  )

  const toggle = (key: string) =>
    setOpen((o) => {
      const n = new Set(o)
      if (!n.delete(key)) n.add(key)
      return n
    })

  useEffect(() => {
    listRef.current?.querySelector('[data-sel="1"]')?.scrollIntoView({ block: 'nearest' })
  }, [sel])

  const pick = (h: Hit) => {
    onPick(h.providerId, h.id)
    onClose()
  }

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') onClose()
    else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSel((s) => Math.min(rows.length - 1, s + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSel((s) => Math.max(0, s - 1))
    } else if (e.key === 'Enter' && rows[sel]) pick(rows[sel])
  }

  const q = query.trim()

  return (
    <div
      className="fixed inset-0 z-[var(--z-menu)] flex items-start justify-center op-scrim pt-[8vh] max-md:items-end max-md:pt-0"
      onMouseDown={onClose}
    >
      <div
        className="flex h-[78vh] max-md:h-[80dvh] w-[680px] max-w-[94vw] flex-col overflow-hidden rounded-2xl border border-border max-md:w-full max-md:max-w-full max-md:rounded-b-none max-md:rounded-t-2xl max-md:border-b-0 max-md:pb-[env(safe-area-inset-bottom)] bg-bg op-shadow-panel"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line px-4 pb-2 pt-3 max-md:px-3 max-md:pt-1">
          <div className="text-base font-semibold text-strong">Symbol Search</div>
          <button
            type="button"
            onClick={onClose}
            title="Close [Esc]"
            className="icon-btn h-9 w-9 text-lg leading-none text-muted hover:bg-hover2! hover:text-fg"
          >
            {'\u00d7'}
          </button>
        </div>
        <div className="px-3 pt-3">
          <div className="flex items-center gap-3 rounded-md border border-border bg-bg h-10 px-3 focus-within:border-accent">
            <Icon name="search" size={20} className="shrink-0 text-muted" />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setSel(0)
              }}
              onKeyDown={onKey}
              placeholder="Search symbol or company (AAPL, BTC, Tesla)"
              spellCheck={false}
              autoComplete="off"
              style={{ outline: 'none', boxShadow: 'none' }}
              className="w-full border-0 bg-transparent text-base text-fg placeholder:text-muted"
            />
            {busy && (
              <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-border border-t-accent" />
            )}
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('')
                  inputRef.current?.focus()
                }}
                className="shrink-0 rounded-md px-2 py-0.5 text-xs text-muted hover:bg-hover2 hover:text-fg"
              >
                Clear
              </button>
            )}
          </div>
        </div>
        <div className="no-scrollbar flex h-14 shrink-0 items-center gap-1.5 overflow-x-auto overflow-y-hidden px-3">
          {CATS.map((c) => {
            const n = counts[c] ?? 0
            const off = c !== 'All' && q !== '' && !busy && n === 0
            return (
              <button
                key={c}
                type="button"
                onClick={() => {
                  setCat(c)
                  setSel(0)
                  inputRef.current?.focus()
                }}
                className={
                  'flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-4 text-xs leading-none transition-colors ' +
                  (c === cat
                    ? 'border-accent bg-accent/20 font-medium text-strong'
                    : 'border-border text-fg hover:bg-border') +
                  (off && c !== cat ? ' opacity-40' : '')
                }
              >
                {c}
                {q !== '' && n > 0 && (
                  <span
                    className={
                      'rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none ' +
                      (c === cat ? 'bg-border text-fg' : 'bg-border text-muted')
                    }
                  >
                    {n}
                  </span>
                )}
              </button>
            )
          })}
        </div>
        <div
          ref={listRef}
          className="min-h-[160px] flex-1 overflow-auto scroll-area px-3 pb-4 max-md:pb-3"
        >
          {!q && (
            <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border px-4 py-6 text-center">
              <Icon name="search" size={28} className="text-border2" />
              <div className="text-sm text-muted">
                Start typing to search stocks, crypto, funds and more
              </div>
            </div>
          )}
          {q && busy && shown.length === 0 && (
            <div className="px-5 py-8 text-center text-sm text-muted">Searching...</div>
          )}
          {q && !busy && shown.length === 0 && (
            <div className="flex flex-col items-center gap-1 px-4 py-10 text-center">
              <div className="text-sm text-fg">
                {errors.length ? 'Search failed' : 'No results'}
              </div>
              <div className="text-xs text-muted">
                {errors.length
                  ? 'Could not reach: ' + errors.join(', ')
                  : cat === 'All'
                    ? 'Try a different symbol or company name'
                    : 'Nothing in ' + cat + ', try All'}
              </div>
            </div>
          )}
          {groups.map((g) => {
            const expanded = open.has(g.key)
            const list = expanded ? g.items : g.items.slice(0, 1)
            return (
              <div key={g.key} className="mb-2 overflow-hidden rounded-lg border border-border">
                {list.map((h, k) => {
                  const i = rows.indexOf(h)
                  const base = h.label.split('/')[0]
                  const active = i === sel
                  const head = k === 0
                  const watched = watchedIds.has(instrumentId(h.providerId, h.id))
                  return (
                    <button
                      key={h.providerId + ':' + h.id}
                      type="button"
                      data-sel={active ? '1' : '0'}
                      onMouseEnter={() => setSel(i)}
                      onClick={() => pick(h)}
                      className={
                        'relative flex w-full items-center gap-3 px-3 py-2 text-start transition-colors ' +
                        (active ? 'bg-hover2' : '')
                      }
                    >
                      {head ? (
                        <span
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold text-strong shadow-inner"
                          style={{ background: badgeColor(base) }}
                        >
                          {base.slice(0, 2).toUpperCase()}
                        </span>
                      ) : (
                        <span className="h-9 w-9 shrink-0" />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-fg">
                            {highlight(h.label, q)}
                          </span>
                          <span
                            role="button"
                            tabIndex={-1}
                            title={watched ? 'Remove from watchlist' : 'Add to watchlist'}
                            aria-label="Toggle watchlist"
                            onClick={(e) => {
                              e.stopPropagation()
                              toggleWatch(instrumentId(h.providerId, h.id))
                            }}
                            className="icon-btn h-4 w-4 text-muted hover:text-fg"
                          >
                            <Icon
                              name="star"
                              size={14}
                              className={watched ? 'fill-current text-fg' : ''}
                            />
                          </span>
                        </span>

                        <span className="flex items-center gap-2 text-xs text-muted">
                          <span className="truncate">{highlight(h.name ?? h.label, q)}</span>
                          {h.type && TYPE_TAG[h.type] && (
                            <span className="shrink-0 rounded-md bg-border px-1.5 py-px text-[10px] font-semibold tracking-wide text-muted">
                              {TYPE_TAG[h.type]}
                            </span>
                          )}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        {h.exchange && h.exchange !== h.providerName.split(' ')[0] && (
                          <span className="text-xs text-muted">{h.exchange}</span>
                        )}
                        {head && g.items.length > 1 && (
                          <span
                            role="button"
                            tabIndex={-1}
                            title={expanded ? 'Hide other listings' : 'Show other listings'}
                            onClick={(e) => {
                              e.stopPropagation()
                              toggle(g.key)
                            }}
                            className="rounded-full border border-border px-2 py-0.5 text-xs text-fg hover:bg-border"
                          >
                            {'+' + (g.items.length - 1) + (expanded ? ' ▴' : ' ▾')}
                          </span>
                        )}
                        <ProviderIcon id={h.providerId} name={h.providerName} size={24} />
                      </span>
                    </button>
                  )
                })}
              </div>
            )
          })}
          {errors.length > 0 && shown.length > 0 && (
            <div className="px-5 py-1.5 text-xs text-muted">
              Some sources failed: {errors.join(', ')}
            </div>
          )}
        </div>
        <div className="flex items-center gap-4 border-t border-border bg-bg px-5 py-2 text-[11px] text-muted max-md:hidden">
          <span className="flex items-center gap-1">
            <Kbd>{'\u2191'}</Kbd>
            <Kbd>{'\u2193'}</Kbd> navigate
          </span>
          <span className="flex items-center gap-1">
            <Kbd>Enter</Kbd> {action}
          </span>
          <span className="flex items-center gap-1">
            <Kbd>Esc</Kbd> close
          </span>
          {q && !busy && shown.length > 0 && (
            <span className="ms-auto">{shown.length} results</span>
          )}
        </div>
      </div>
    </div>
  )
}

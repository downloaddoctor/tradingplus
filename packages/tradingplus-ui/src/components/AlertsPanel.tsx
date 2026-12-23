import { useState } from 'react'
import type { ReactNode } from 'react'
import { formatPrice } from '@tradingplus/chart-engine'
import { instrumentLabel } from '@tradingplus/data-adapters'
import { useStore } from '../state/store'
import { Icon } from './Icon'
import { COND_LABELS } from '../alerts/priceAlertMeta'
import { WatchAlerts } from './WatchAlerts'
import { fmtClock } from '../trading/format'
import { ToastCard } from './AlertToasts'

type Tab = 'price' | 'indicator' | 'log'

const iconBtn = 'icon-btn h-6 w-6 shrink-0 text-muted hover:text-strong'
const chip = 'rounded bg-border/50 px-1.5 py-px text-[10px] font-medium text-fg2'

function Empty({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-1.5 px-5 py-10 text-center">
      <span className="mb-1 flex h-11 w-11 items-center justify-center rounded-full bg-raised text-muted ring-1 ring-border">
        <Icon name="bell" size={20} />
      </span>
      <p className="text-xs font-semibold text-strong">{title}</p>
      <p className="text-[11px] leading-relaxed text-muted">{children}</p>
    </div>
  )
}

function dayLabel(ms: number): string {
  const d = new Date(ms)
  const now = new Date()
  if (now.toDateString() === d.toDateString()) return 'Today'
  const prev = new Date(now.getTime() - 86400000)
  if (prev.toDateString() === d.toDateString()) return 'Yesterday'
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })
}

function SectionLabel({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mt-1 flex items-center gap-2 px-1 text-[10px] font-semibold uppercase tracking-wide text-muted">
      <span>{children}</span>
      <span className="h-px flex-1 bg-border" />
      {right}
    </div>
  )
}

/** Alert log: every alert that fired (price, chart indicator, watched symbol, orders), newest first, grouped by day. */
function AlertLog() {
  const log = useStore((s) => s.alertLog)
  const clear = useStore((s) => s.clearAlertLog)
  if (log.length === 0) {
    return (
      <Empty title="Nothing has fired yet">
        Triggered alerts and order updates are recorded here.
      </Empty>
    )
  }
  const groups: { day: string; items: typeof log }[] = []
  for (const e of [...log].reverse()) {
    const day = dayLabel(e.time)
    const last = groups[groups.length - 1]
    if (last && last.day === day) last.items.push(e)
    else groups.push({ day, items: [e] })
  }
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between px-1">
        <span className="text-[10px] text-muted">
          {log.length} {log.length === 1 ? 'entry' : 'entries'}
        </span>
        <button
          type="button"
          onClick={clear}
          className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] text-muted hover:bg-border hover:text-down"
        >
          <Icon name="trash-2" size={11} />
          Clear
        </button>
      </div>
      {groups.map((g, i) => (
        <div key={g.day + i} className="flex flex-col gap-1.5">
          <SectionLabel>{g.day}</SectionLabel>
          {g.items.map((e) => (
            <div key={e.id} className="[&_button]:hidden">
              <ToastCard
                toast={{
                  id: 0,
                  title: e.title,
                  at: fmtClock(e.time),
                  symbol: e.symbol,
                  kind: e.kind,
                  extra: e.extra
                }}
                symbol={e.symbol}
                onEdit={() => undefined}
                onClose={() => undefined}
              />
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

/** Right-hand alerts panel: price alerts, indicator alerts enabled per symbol, and the log of fired alerts. */
export function AlertsPanel() {
  const [tab, setTab] = useState<Tab>('price')
  const priceAlerts = useStore((s) => s.priceAlerts)
  const firing = useStore((s) => s.firingAlerts)
  const logCount = useStore((s) => s.alertLog.length)
  const removePriceAlert = useStore((s) => s.removePriceAlert)
  const setAlertEditId = useStore((s) => s.setAlertEditId)
  const chartSymbol = useStore((s) => s.chartSymbol)
  const indicators = useStore((s) => s.scriptIndicators)
  const indCount = indicators.reduce((n, i) => n + (i.watch?.length ?? 0), 0)

  const tabCls = (t: Tab) =>
    'flex flex-1 items-center justify-center gap-1.5 rounded-md px-1.5 py-1 text-[11px] font-semibold transition-colors ' +
    (tab === t ? 'bg-bg text-strong shadow-sm ring-1 ring-border' : 'text-muted hover:text-fg')
  const badge = (t: Tab) =>
    'min-w-4 rounded-full px-1 text-center text-[10px] font-medium ' +
    (tab === t ? 'bg-accent/15 text-accent' : 'bg-border/60 text-fg2')
  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: 'price', label: 'Price', count: priceAlerts.length },
    { id: 'indicator', label: 'Indicators', count: indCount },
    { id: 'log', label: 'Log', count: logCount }
  ]

  // the chart symbol first, then the others in the order they were added
  const sorted = [...priceAlerts].sort(
    (a, b) => Number(b.symbol === chartSymbol) - Number(a.symbol === chartSymbol)
  )

  return (
    <aside className="flex min-h-0 w-full flex-1 flex-col bg-bg">
      <div className="flex items-center gap-2 px-3 pb-2 pt-2.5">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">Alerts</span>
        {firing.length > 0 && (
          <span className="flex items-center gap-1 rounded-full bg-warn/15 px-1.5 py-px text-[10px] font-medium text-warn">
            <span className="h-1.5 w-1.5 rounded-full bg-warn" />
            {firing.length} firing
          </span>
        )}
      </div>
      <div className="mx-2 flex gap-0.5 rounded-lg bg-raised p-0.5" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={tabCls(t.id)}
            onClick={() => setTab(t.id)}
          >
            {t.label} <span className={badge(t.id)}>{t.count}</span>
          </button>
        ))}
      </div>
      <div className="scroll-area flex-1 overflow-auto p-2">
        {tab === 'price' && (
          <>
            {priceAlerts.length === 0 && (
              <Empty title="No price alerts">
                Right-click the chart or use the + next to the price label to add one.
              </Empty>
            )}
            <div className="flex flex-col gap-1.5">
              {sorted.map((a) => {
                const isFiring = firing.includes(a.id)
                const here = a.symbol === chartSymbol
                return (
                  <div
                    key={a.id}
                    className={
                      'group relative flex items-stretch overflow-hidden rounded-lg border bg-raised/40 transition-colors hover:bg-raised/70 ' +
                      (isFiring ? 'border-warn' : 'border-border hover:border-border2')
                    }
                  >
                    <span
                      className={'w-1 shrink-0 ' + (isFiring || here ? 'bg-warn' : 'bg-border2')}
                    />
                    <div className="min-w-0 flex-1 px-2.5 py-2">
                      <div className="flex items-baseline gap-1.5">
                        <span className="truncate text-xs font-semibold text-strong">
                          {a.name || instrumentLabel(a.symbol)}
                        </span>
                        <span className="ms-auto shrink-0 font-mono text-[13px] font-semibold text-strong">
                          {formatPrice(a.price)}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        {a.name && <span className={chip}>{instrumentLabel(a.symbol)}</span>}
                        <span className={chip}>{COND_LABELS[a.cond ?? 'cross']}</span>
                        <span className={chip}>
                          {a.trigger === 'every' ? 'Every time' : 'Once'}
                        </span>
                        {a.expires && (
                          <span className={chip} title="Expires">
                            {'Exp ' + dayLabel(a.expires)}
                          </span>
                        )}
                      </div>
                      {a.message && (
                        <div className="mt-1 truncate text-[10px] text-muted" title={a.message}>
                          {a.message}
                        </div>
                      )}
                    </div>
                    <div className="flex shrink-0 flex-col items-center justify-center gap-0.5 pe-1">
                      <button
                        type="button"
                        title="Edit alert"
                        aria-label="Edit alert"
                        onClick={() => setAlertEditId(a.id)}
                        className={iconBtn}
                      >
                        <Icon name="settings" size={13} />
                      </button>
                      <button
                        type="button"
                        title="Remove alert"
                        aria-label="Remove alert"
                        onClick={() => removePriceAlert(a.id)}
                        className={iconBtn + ' hover:!text-down'}
                      >
                        <Icon name="trash-2" size={13} />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          </>
        )}
        {tab === 'indicator' && <WatchAlerts />}
        {tab === 'log' && <AlertLog />}
      </div>
    </aside>
  )
}

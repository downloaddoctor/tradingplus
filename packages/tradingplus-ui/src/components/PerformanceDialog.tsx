import { Modal } from './Modal'
import { pnlOf } from '../trading/tradingLayer'
import type { AccountData } from '../trading/accountTypes'
import { money, num, percent, r2, tone } from './ordersFormat'

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="min-w-0">
      <div className={'text-[11px] text-muted'}>{label}</div>
      <div className={'truncate font-mono text-xs text-fg'} style={color ? { color } : undefined}>
        {value}
      </div>
    </div>
  )
}

/** Performance of the shown account: total P&L, invested, value, unrealized, realized, closed trades and win rate. */
export function PerformanceDialog({ data, onClose }: { data: AccountData; onClose: () => void }) {
  let invested = 0
  let pricedCost = 0
  let value = 0
  let unreal = 0
  data.open.forEach((p) => {
    const cost = Math.abs(p.net) * p.avg * p.mult
    invested += cost
    if (p.ltp === null) return
    pricedCost += cost
    value += Math.abs(p.net) * p.ltp * p.mult
    unreal += pnlOf(p) ?? 0
  })
  const waiting = data.loading || (data.open.length > 0 && !pricedCost)
  const total = unreal + data.realized
  const wins = data.closed.filter((t) => t.pnl > 0).length
  const rate = data.closed.length ? (wins / data.closed.length) * 100 : 0
  return (
    <Modal title="Performance" onClose={onClose} onCancel={onClose} width="w-80" align="center">
      <div className={'text-[11px] text-muted'}>Total P&L</div>
      <div className="truncate font-mono text-2xl font-semibold" style={{ color: tone(total) }}>
        {waiting ? '...' : money(total)}
      </div>
      <div className={'mt-3 grid grid-cols-2 gap-x-4 gap-y-3 border-t pt-3 ' + 'border-border'}>
        <Stat label="Invested" value={num(r2(invested))} />
        <Stat label="Current value" value={waiting ? '...' : num(r2(value))} />
        <Stat
          label="Unrealized"
          value={
            waiting
              ? '...'
              : money(unreal) +
                (pricedCost ? ' (' + percent((unreal / pricedCost) * 100) + ')' : '')
          }
          color={waiting ? undefined : tone(unreal)}
        />
        <Stat label="Realized" value={money(data.realized)} color={tone(data.realized)} />
        <Stat label="Closed trades" value={String(data.closed.length)} />
        <Stat label="Win rate" value={data.closed.length ? r2(rate) + '%' : '-'} />
      </div>
    </Modal>
  )
}

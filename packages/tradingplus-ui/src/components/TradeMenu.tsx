import { useState } from 'react'
import { brokerName as nameOf, pickBroker, useTrading } from '../trading/trading'
import { AccountScope, useAccount, useActiveKind } from '../trading/tradingLayer'
import { Icon } from './Icon'
import { ProviderIcon } from './ProviderIcon'
import { Popup, PopupDivider, PopupItem, PopupSection } from './Popup'
import { NewAccountFlow } from './NewAccountFlow'
import { useAccountItems } from './useAccountItems'
import { useAccountRows } from './useAccountRows'

const brokerId = () => pickBroker(useTrading.getState().broker)
const brokerName = () => nameOf(brokerId())
import { trimmed as fmt } from '../trading/format'

const badge = (letter: string, tone: string, size: string) => (
  <span
    className={
      'flex shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-on-accent ' +
      size
    }
    style={{ background: tone }}
  >
    {letter}
  </span>
)

const Stat = ({ value, label }: { value: string | number; label: string }) => (
  <div>
    <div className="font-mono text-xs text-strong">{value}</div>
    <div className="text-[10px] text-muted">{label}</div>
  </div>
)

// the same three figures for any account: the account card already holds its balance
function Stats() {
  const { data, card } = useAccount()
  return (
    <div className="grid grid-cols-3 gap-1 text-center">
      <Stat value={card.figure === undefined ? '--' : fmt(card.figure)} label={card.figureLabel} />
      <Stat value={data.open.length} label="Positions" />
      <Stat value={data.pending.length} label="Orders" />
    </div>
  )
}

// balance of the shown account, read from its account card (needs AccountScope)
function PillFigure() {
  const { card } = useAccount()
  return (
    <span className="font-mono text-[11px] text-fg2">
      {card.figure === undefined ? '--' : fmt(card.figure)}
    </span>
  )
}

const SIDE_BTN =
  'h-7 px-3.5 text-xs font-semibold text-on-accent transition hover:brightness-110 active:brightness-95'

/**
 * TopBar trading control: Sell and Buy buttons, then the account chip (badge, name over balance).
 * The chip opens the account menu (the same list of demo and real accounts as the accounts panel).
 */
export function TradeMenu() {
  const [open, setOpen] = useState(false)
  const [adding, setAdding] = useState(false)
  const kind = useActiveKind()
  const demoName = useTrading((s) => s.accounts.find((a) => a.id === s.activeId)?.name ?? 'Demo')
  const rows = useAccountRows(open)
  const live = kind === 'live'
  const close = () => setOpen(false)
  const accounts = useAccountItems(rows, close)
  const name = rows.find((r) => r.active)?.name ?? (live ? brokerName() : demoName)

  const trade = (side: 'SELL' | 'BUY') => (
    <button
      type="button"
      title={side === 'BUY' ? 'Buy' : 'Sell'}
      onClick={() =>
        window.dispatchEvent(new CustomEvent('tradingplus:open-order', { detail: side }))
      }
      className={SIDE_BTN + (side === 'BUY' ? ' bg-accent' : ' bg-down')}
    >
      {side === 'BUY' ? 'Buy' : 'Sell'}
    </button>
  )

  return (
    <div className="relative flex items-center gap-2">
      <div className="flex h-7 gap-px overflow-hidden rounded-md">
        {trade('SELL')}
        {trade('BUY')}
      </div>
      <button
        type="button"
        title={'Account (' + (live ? brokerName() : 'Demo') + ')'}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex h-7 items-center gap-1.5 rounded-md bg-raised pl-1 pr-2 text-xs transition-colors hover:bg-border"
      >
        {live && brokerId() ? (
          <ProviderIcon id={brokerId() as string} name={brokerName()} size={20} />
        ) : (
          badge('D', 'var(--color-accent)', 'h-5 w-5')
        )}
        <span className="max-w-24 truncate font-semibold text-strong max-xl:hidden">{name}</span>
        <AccountScope kind={live ? 'live' : 'paper'}>
          <PillFigure />
        </AccountScope>
        <Icon
          name="chevron-down"
          rail="xs"
          className="text-muted transition-transform duration-200"
          style={{ transform: open ? 'rotate(180deg)' : undefined }}
        />
      </button>
      {open && (
        <Popup onClose={close} className="end-0 top-full z-[var(--z-menu)] mt-1 w-64">
          <div className="m-1 space-y-2 rounded-lg bg-raised p-2.5">
            <div className="flex items-center gap-1.5 text-[11px] text-fg2">
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ background: live ? 'var(--color-up)' : 'var(--color-accent)' }}
              />
              {live ? 'Real account · ' + brokerName() : 'Demo account · ' + demoName}
            </div>
            <AccountScope kind={live ? 'live' : 'paper'}>
              <Stats />
            </AccountScope>
          </div>
          <PopupSection>Accounts</PopupSection>
          {rows.filter((r) => r.kind !== 'imported').map(accounts.item)}
          <PopupDivider />
          <PopupItem
            icon={<Icon name="plus" size={16} />}
            onClick={() => {
              close()
              setAdding(true)
            }}
          >
            New account...
          </PopupItem>
        </Popup>
      )}
      {accounts.dialogs}
      {adding && <NewAccountFlow onClose={() => setAdding(false)} />}
    </div>
  )
}

import { useState } from 'react'
import { brokerName as nameOf, pickBroker, useTrading } from '../trading/tradingApi'
import { AccountScope, useAccount, useActiveKind } from '../trading/tradingLayer'
import { trimmed as fmt } from '../format/format'
import { Icon } from './Icon'
import { ProviderIcon } from './ProviderIcon'
import { AccountMenu } from './AccountMenu'

const brokerId = () => pickBroker(useTrading.getState().broker)
const brokerName = () => nameOf(brokerId())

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

// name and balance of the shown account, read from its account card (needs AccountScope); the name hides on narrow bars
function PillText({ name }: { name: string }) {
  const { card } = useAccount()
  return (
    <span className="flex min-w-0 items-baseline gap-1.5 leading-none">
      <span className="max-w-24 truncate text-[11px] text-muted max-xl:hidden">{name}</span>
      <span className="font-mono text-xs font-semibold text-strong">
        {card.figure === undefined ? '--' : fmt(card.figure)}
      </span>
    </span>
  )
}

const SIDE_BTN =
  'h-7 rounded-md border px-3 text-xs font-semibold transition-colors active:scale-95'

/**
 * TopBar trading control: tinted Sell and Buy buttons, then the account pill (avatar, name and balance, chevron).
 * A real account shows a green dot on its avatar. The pill opens the same Switch account menu as AccountPanel.
 */
export function TradeMenu() {
  const [open, setOpen] = useState(false)
  const kind = useActiveKind()
  const demoName = useTrading((s) => s.accounts.find((a) => a.id === s.activeId)?.name ?? 'Demo')
  const live = kind === 'live'
  const name = live ? brokerName() : demoName

  const trade = (side: 'SELL' | 'BUY') => (
    <button
      type="button"
      title={side === 'BUY' ? 'Buy' : 'Sell'}
      onClick={() =>
        window.dispatchEvent(new CustomEvent('tradingplus:open-order', { detail: side }))
      }
      className={
        SIDE_BTN +
        (side === 'BUY'
          ? ' border-accent/40 bg-accent/10 text-accent hover:bg-accent hover:text-on-accent'
          : ' border-down/40 bg-down/10 text-down hover:bg-down hover:text-on-accent')
      }
    >
      {side === 'BUY' ? 'Buy' : 'Sell'}
    </button>
  )

  return (
    <div className="relative flex items-center gap-2">
      <div className="flex items-center gap-1">
        {trade('SELL')}
        {trade('BUY')}
        <span className="mx-1 h-4 w-px bg-border" />
      </div>
      <button
        type="button"
        title={'Switch account (' + (live ? brokerName() : 'Demo') + ')'}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex h-7 items-center gap-2 rounded-md py-1 pl-1 pr-1.5 text-xs transition-colors hover:bg-raised"
      >
        <span className="relative flex shrink-0">
          {live && brokerId() ? (
            <ProviderIcon id={brokerId() as string} name={brokerName()} size={20} />
          ) : (
            badge('D', 'var(--color-accent)', 'h-5 w-5')
          )}
          {live && (
            <span
              className="absolute -bottom-0.5 -end-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-bg"
              style={{ background: 'var(--color-up)' }}
            />
          )}
        </span>
        <AccountScope kind={live ? 'live' : 'paper'}>
          <PillText name={name} />
        </AccountScope>
        <Icon
          name="chevron-down"
          rail="xs"
          className="text-muted transition-transform duration-200"
          style={{ transform: open ? 'rotate(180deg)' : undefined }}
        />
      </button>
      <AccountMenu
        open={open}
        onClose={() => setOpen(false)}
        className="end-0 top-full z-[var(--z-menu)] mt-1 w-72"
      />
    </div>
  )
}

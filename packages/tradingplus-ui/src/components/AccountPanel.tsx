import { useState } from 'react'

import { NumberField } from './Field'
import { NewAccountFlow } from './NewAccountFlow'
import { Icon } from './Icon'
import { Modal } from './Modal'
import { AccountOrders, AccountPerformance } from './OrdersPanel'
import { AccountScope, useAccount, useActiveKind } from '../trading/tradingLayer'
import type { FundsMove } from '../trading/accountCards'
import { amount, ccyOf } from './TradeCard'
import { Popup, PopupHeader, PopupSection } from './Popup'
import { OPEN_ORDER_EVENT } from './TradeWidget'
import { useAccountRows } from './useAccountRows'
import { useAccountItems } from './useAccountItems'
import type { Order } from '../trading/orders'

const onCard = 'text-on-accent'
import { mix } from './uniform'
const money = (n: number) => (n < 0 ? '-' : '') + amount(Math.abs(n))

/** The trading hub: account card (switch account, Trade, Deposit / Withdraw) and the orders of the shown account. */
export function AccountPanel(p: { symbol: string; chartKey: string; onGo: (o: Order) => void }) {
  const kind = useActiveKind()
  return (
    <AccountScope kind={kind}>
      <AccountPanelBody {...p} />
    </AccountScope>
  )
}

function AccountPanelBody({
  symbol,
  chartKey,
  onGo
}: {
  symbol: string
  chartKey: string
  onGo: (o: Order) => void
}) {
  const [menu, setMenu] = useState(false)
  const [perf, setPerf] = useState(false)
  const [funds, setFunds] = useState<FundsMove | null>(null)
  const [value, setValue] = useState('')
  const [newKind, setNewKind] = useState(false)

  const rows = useAccountRows(menu)
  const { card } = useAccount()

  const ccy = card.ccy ?? ccyOf(card.ccyFrom ?? symbol)
  const n = Number(value)
  const valid = n > 0 && (funds !== 'withdraw' || n <= (card.funds?.max ?? 0))
  const pick = (fn: () => void) => () => {
    setMenu(false)
    fn()
  }
  const openFunds = (f: FundsMove) => {
    setValue('')
    setFunds(f)
  }
  const applyFunds = () => {
    if (!funds || !valid) return
    card.funds?.apply(funds, n)
    setFunds(null)
  }

  const action = (label: string, icon: string, onClick: () => void, disabled: boolean) => (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={
        'flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium hover:brightness-125 disabled:cursor-default disabled:opacity-40 disabled:hover:brightness-100 ' +
        onCard +
        ' bg-on-accent/18'
      }
    >
      <Icon name={icon} size={14} />
      {label}
    </button>
  )

  const accounts = useAccountItems(rows, () => setMenu(false), card.figure)

  return (
    <div className="scroll-area flex min-h-0 flex-1 flex-col overflow-y-auto !py-0">
      <div className="shrink-0 px-3 pt-3">
        <div
          className="relative mx-auto aspect-[1.9/1] w-full max-w-[22rem] overflow-hidden rounded-2xl p-4 shadow-md"
          style={{
            background:
              'linear-gradient(135deg, ' +
              card.tone +
              ' 0%, ' +
              mix(card.tone, 55, 'black') +
              ' 100%)'
          }}
        >
          <span
            aria-hidden
            className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full bg-on-accent/10"
          />
          <span
            aria-hidden
            className="pointer-events-none absolute -bottom-16 right-6 h-36 w-36 rounded-full bg-on-accent/7"
          />

          <div className="relative flex h-full flex-col justify-between">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 leading-tight">
                <div className={'truncate text-sm font-semibold ' + onCard}>{card.title}</div>
                <div className="truncate text-[11px] text-on-accent/70">{card.subtitle}</div>
              </div>
              <div className="relative flex shrink-0 items-center gap-1.5">
                <div className="flex items-center gap-1.5">
                  <span
                    className={
                      'rounded-full bg-on-accent/18 px-2 py-0.5 text-[11px] font-semibold ' + onCard
                    }
                  >
                    {card.badge}
                  </span>
                  <button
                    type="button"
                    title="Performance"
                    aria-label="Performance"
                    onClick={() => setPerf(true)}
                    className={
                      'flex h-6 w-6 items-center justify-center rounded-full hover:brightness-125 ' +
                      onCard +
                      ' bg-on-accent/18'
                    }
                  >
                    <Icon name="trending-up" size={13} />
                  </button>
                  <div className="relative">
                    <button
                      type="button"
                      title="Switch account"
                      aria-label="Switch account"
                      onClick={() => setMenu((v) => !v)}
                      className={
                        'flex h-6 w-6 items-center justify-center rounded-full hover:brightness-125 ' +
                        onCard +
                        ' bg-on-accent/18'
                      }
                    >
                      <Icon name="shuffle" size={13} />
                    </button>
                    {menu && (
                      <Popup onClose={() => setMenu(false)} className="w-72">
                        <PopupHeader>
                          Switch account
                          <button
                            type="button"
                            onClick={pick(() => setNewKind(true))}
                            className="flex items-center gap-1 rounded-md bg-accent px-2 py-1 text-[11px] text-on-accent hover:brightness-125"
                          >
                            <Icon name="plus" size={12} />
                            New
                          </button>
                        </PopupHeader>
                        <PopupSection>Accounts</PopupSection>
                        {rows.map(accounts.item)}
                      </Popup>
                    )}
                  </div>
                </div>
                {card.oneTap && (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={card.oneTap.on}
                    aria-label="One tap trading"
                    title={
                      card.oneTap.on
                        ? 'One tap trading is on: Buy and Sell send real orders at once. Turn off to confirm each order.'
                        : 'One tap trading: send real orders of this account at once, with no confirmation'
                    }
                    onClick={() => card.oneTap?.set(!card.oneTap.on)}
                    className={
                      'absolute end-0 top-full z-[1] mt-1 flex h-6 items-center gap-1.5 rounded-full ps-2 pe-1 text-[11px] font-semibold hover:brightness-125 ' +
                      onCard +
                      ' bg-on-accent/18'
                    }
                  >
                    One tap
                    <span
                      className={
                        'relative h-4 w-7 rounded-full ' +
                        (card.oneTap.on ? 'bg-on-accent' : 'bg-on-accent/30')
                      }
                    >
                      <span
                        className={
                          'absolute top-0.5 h-3 w-3 rounded-full transition-all ' +
                          (card.oneTap.on ? 'start-[14px]' : 'start-0.5 bg-on-accent')
                        }
                        style={card.oneTap.on ? { background: card.tone } : undefined}
                      />
                    </span>
                  </button>
                )}
              </div>
            </div>

            <div className="min-w-0 text-start">
              <div className="text-[11px] text-on-accent/70">{card.figureLabel}</div>
              <div className="flex items-baseline gap-1.5">
                <span className={'truncate font-mono text-2xl font-semibold ' + onCard}>
                  {card.figure === undefined ? '--' : money(card.figure)}
                </span>
                <span className="text-xs text-on-accent/70">{ccy}</span>
                {card.refresh && (
                  <button
                    type="button"
                    title="Refresh balance"
                    aria-label="Refresh balance"
                    onClick={() => card.refresh?.()}
                    className="flex items-center self-center rounded p-1 text-on-accent/70 hover:brightness-125"
                  >
                    <Icon name="refresh-cw" size={13} />
                  </button>
                )}
              </div>
              {newKind && <NewAccountFlow onClose={() => setNewKind(false)} ccy={ccy} />}
            </div>

            <div className="flex justify-end gap-1.5">
              {action(
                'Trade',
                'circle-dollar-sign',
                () => window.dispatchEvent(new Event(OPEN_ORDER_EVENT)),
                !card.canTrade
              )}
              {action('Deposit', 'arrow-down', () => openFunds('deposit'), !card.funds)}
              {action('Withdraw', 'arrow-up-right', () => openFunds('withdraw'), !card.funds)}
            </div>
          </div>
        </div>
      </div>

      <div className="mt-3 flex flex-1 flex-col px-3 pb-2">
        <AccountOrders active={card.byChart ? chartKey : symbol} onGo={onGo} />
      </div>

      {accounts.dialogs}
      {perf && <AccountPerformance onClose={() => setPerf(false)} />}
      {funds && (
        <Modal
          title={funds === 'deposit' ? 'Deposit' : 'Withdraw'}
          onClose={() => setFunds(null)}
          onCancel={() => setFunds(null)}
          onOk={applyFunds}
          okLabel={funds === 'deposit' ? 'Deposit' : 'Withdraw'}
          okDisabled={!valid}
          width="w-80"
          align="center"
          enterOk
        >
          <label className="block">
            <span className={'mb-1 block text-xs text-muted'}>Amount ({ccy})</span>
            <NumberField
              className="w-full"
              min={0}
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </label>
        </Modal>
      )}
    </div>
  )
}

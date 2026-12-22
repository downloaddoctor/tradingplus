import { useState } from 'react'
import { NumberField, TextField } from './Field'
import { BrokerLoginModal } from './BrokerLoginModal'
import { NewAccountDialog } from './NewAccountDialog'
import { Modal } from './Modal'
import { useOrders } from '../trading/ordersStore'
import { useTrading } from '../trading/trading'
import { DEFAULTS } from '../trading/tradeSettings'

/**
 * THE 'New account' flow: pick demo / broker / imported orders, then the demo form or the broker login.
 * Mount it only while open; onClose ends the whole flow. Used by AccountPanel (New) and TradeMenu.
 */
export function NewAccountFlow({ onClose, ccy }: { onClose: () => void; ccy?: string }) {
  const [step, setStep] = useState<'kind' | 'demo' | 'login'>('kind')
  const [login, setLogin] = useState('')
  const [accName, setAccName] = useState('')
  const [accCap, setAccCap] = useState(String(DEFAULTS.capital))
  const demoCount = useTrading((s) => s.accounts.length)

  if (step === 'login') return <BrokerLoginModal id={login} onClose={onClose} />
  if (step === 'kind') {
    return (
      <NewAccountDialog
        onClose={onClose}
        onDemo={() => setStep('demo')}
        onImport={() => {
          onClose()
          window.dispatchEvent(new Event('tradingplus:import-orders'))
        }}
        onBroker={(b) => {
          setLogin(b)
          setStep('login')
        }}
      />
    )
  }
  return (
    <Modal
      title="Open demo account"
      onClose={onClose}
      onCancel={onClose}
      onOk={() => {
        useOrders.getState().setImported(false)
        useTrading.getState().setMode('paper')
        useTrading.getState().openAccount(accName, Number(accCap))
        onClose()
      }}
      okLabel="Open account"
      okDisabled={!(Number(accCap) > 0)}
      width="w-80"
      align="center"
      enterOk
    >
      <label className="mb-3 block">
        <span className={'mb-1 block text-xs text-muted'}>Account name</span>
        <TextField
          className="w-full"
          placeholder={'Account ' + (demoCount + 1)}
          value={accName}
          onChange={(e) => setAccName(e.target.value)}
        />
      </label>
      <label className="block">
        <span className={'mb-1 block text-xs text-muted'}>
          {'Starting capital' + (ccy ? ' (' + ccy + ')' : '')}
        </span>
        <NumberField
          className="w-full"
          min={0}
          value={accCap}
          onChange={(e) => setAccCap(e.target.value)}
        />
      </label>
    </Modal>
  )
}

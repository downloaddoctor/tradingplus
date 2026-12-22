import { useState } from 'react'
import { Modal } from './Modal'
import { NumberField } from './Field'
import { DEFAULTS, useTradeSettings } from '../trading/tradeSettings'

const chip = (on: boolean) =>
  'flex-1 rounded-md px-2 py-1.5 text-[11px] font-semibold ' +
  (on ? 'bg-border text-fg' : 'text-muted')

/** Trading settings: paper account capital and the defaults the order panel starts with. */
export function TradeSettingsDialog({ onClose }: { onClose: () => void }) {
  const saved = useTradeSettings()
  const [capital, setCapital] = useState(String(saved.capital))
  const [qty, setQty] = useState(String(saved.qty))
  const [product, setProduct] = useState(saved.product)
  const [leverage, setLeverage] = useState(String(saved.leverage))
  const [brokerage, setBrokerage] = useState(String(saved.brokerage))
  const ok =
    Number(capital) > 0 && Number(qty) > 0 && Number(leverage) >= 1 && Number(brokerage) >= 0
  const apply = () => {
    if (!ok) return
    saved.set({
      capital: Number(capital),
      qty: Number(qty),
      product,
      leverage: Number(leverage),
      brokerage: Number(brokerage)
    })
    onClose()
  }
  return (
    <Modal
      title="Trading settings"
      onClose={onClose}
      width="w-96"
      align="center"
      onDefaults={() => {
        setQty(String(DEFAULTS.qty))
        setProduct(DEFAULTS.product)
        setCapital(String(DEFAULTS.capital))
        setLeverage(String(DEFAULTS.leverage))
        setBrokerage(String(DEFAULTS.brokerage))
      }}
      onCancel={onClose}
      onOk={apply}
      okLabel="Save"
      okDisabled={!ok}
      enterOk
    >
      <div className="space-y-4 max-md:space-y-3">
        <label className="block">
          <span className={'mb-1 block text-xs text-muted'}>Demo account capital</span>
          <NumberField
            className="w-full"
            min={0}
            value={capital}
            onChange={(e) => setCapital(e.target.value)}
          />
        </label>
        <label className="block">
          <span className={'mb-1 block text-xs text-muted'}>Demo leverage (x)</span>
          <NumberField
            className="w-full"
            min={1}
            value={leverage}
            onChange={(e) => setLeverage(e.target.value)}
          />
        </label>
        <label className="block">
          <span className={'mb-1 block text-xs text-muted'}>Default quantity</span>
          <NumberField
            className="w-full"
            min={0}
            value={qty}
            onChange={(e) => setQty(e.target.value)}
          />
        </label>
        <label className="block">
          <span className={'mb-1 block text-xs text-muted'}>Brokerage per order (INR)</span>
          <NumberField
            className="w-full"
            min={0}
            value={brokerage}
            onChange={(e) => setBrokerage(e.target.value)}
          />
        </label>
        <div>
          <span className={'mb-1 block text-xs text-muted'}>Default product (live orders)</span>
          <div className="flex rounded-lg border border-border bg-raised p-0.5">
            <button type="button" onClick={() => setProduct('I')} className={chip(product === 'I')}>
              Intraday
            </button>
            <button type="button" onClick={() => setProduct('D')} className={chip(product === 'D')}>
              Delivery
            </button>
          </div>
        </div>
      </div>
    </Modal>
  )
}

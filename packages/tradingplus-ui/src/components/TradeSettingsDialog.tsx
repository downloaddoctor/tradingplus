import { useState } from 'react'
import { Modal } from './Modal'
import { NumberField } from './Field'
import {
  DEFAULTS,
  DEFAULT_PROFILES,
  KINDS,
  KIND_LABEL,
  useTradeSettings
} from '../trading/tradeSettings'
import type { MarginKind, MarginProfile } from '../trading/tradeSettings'

const chip = (on: boolean) =>
  'flex-1 rounded-md px-2 py-1.5 text-[11px] font-semibold ' +
  (on ? 'bg-border text-fg' : 'text-muted')

type Draft = Record<MarginKind, Record<keyof MarginProfile, string>>

const toDraft = (p: Record<MarginKind, MarginProfile>): Draft =>
  Object.fromEntries(
    KINDS.map((k) => [
      k,
      {
        leverage: String(p[k].leverage),
        chargePct: String(p[k].chargePct),
        chargeFlat: String(p[k].chargeFlat)
      }
    ])
  ) as Draft

const FIELDS: { key: keyof MarginProfile; label: string; min: number }[] = [
  { key: 'leverage', label: 'Leverage (x)', min: 1 },
  { key: 'chargePct', label: 'Charges (%)', min: 0 },
  { key: 'chargeFlat', label: 'Flat / order', min: 0 }
]

/** Trading settings: demo account capital, its margin and charges per kind of instrument, and the defaults the order panel starts with. */
export function TradeSettingsDialog({ onClose }: { onClose: () => void }) {
  const saved = useTradeSettings()
  const [capital, setCapital] = useState(String(saved.capital))
  const [qty, setQty] = useState(String(saved.qty))
  const [product, setProduct] = useState(saved.product)
  const [brokerage, setBrokerage] = useState(String(saved.brokerage))
  const [draft, setDraft] = useState<Draft>(() => toDraft(saved.profiles))
  const profilesOk = KINDS.every((k) =>
    FIELDS.every((f) => draft[k][f.key] !== '' && Number(draft[k][f.key]) >= f.min)
  )
  const ok = Number(capital) > 0 && Number(qty) > 0 && Number(brokerage) >= 0 && profilesOk
  const apply = () => {
    if (!ok) return
    saved.set({
      capital: Number(capital),
      qty: Number(qty),
      product,
      brokerage: Number(brokerage),
      profiles: Object.fromEntries(
        KINDS.map((k) => [
          k,
          {
            leverage: Number(draft[k].leverage),
            chargePct: Number(draft[k].chargePct),
            chargeFlat: Number(draft[k].chargeFlat)
          }
        ])
      ) as Record<MarginKind, MarginProfile>
    })
    onClose()
  }
  const setField = (k: MarginKind, f: keyof MarginProfile, v: string) =>
    setDraft((d) => ({ ...d, [k]: { ...d[k], [f]: v } }))
  return (
    <Modal
      title="Trading settings"
      onClose={onClose}
      width="w-[30rem]"
      align="center"
      onDefaults={() => {
        setQty(String(DEFAULTS.qty))
        setProduct(DEFAULTS.product)
        setCapital(String(DEFAULTS.capital))
        setBrokerage(String(DEFAULTS.brokerage))
        setDraft(toDraft(DEFAULT_PROFILES))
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
        <div>
          <span className={'mb-1 block text-xs text-muted'}>
            Demo margin and charges per kind (margin = trade value / leverage)
          </span>
          <div className="grid grid-cols-[1fr_5rem_5rem_5rem] items-center gap-x-2 gap-y-1.5">
            <span />
            {FIELDS.map((f) => (
              <span key={f.key} className={'text-[10px] text-muted'}>
                {f.label}
              </span>
            ))}
            {KINDS.map((k) => (
              <div key={k} className="contents">
                <span className={'text-xs text-fg'}>{KIND_LABEL[k]}</span>
                {FIELDS.map((f) => (
                  <NumberField
                    key={f.key}
                    className="w-full"
                    min={f.min}
                    value={draft[k][f.key]}
                    onChange={(e) => setField(k, f.key, e.target.value)}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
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

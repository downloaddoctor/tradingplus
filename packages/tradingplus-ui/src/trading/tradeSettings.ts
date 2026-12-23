import { create } from 'zustand'
import { loadKv, saveKv } from '../data/storage'

const KEY = 'tradingSettings'

/** Kinds of instrument the demo account margins and charges differently, like a real broker does. */
export type MarginKind = 'crypto' | 'forex' | 'stockI' | 'stockD' | 'future' | 'option' | 'other'

/** Margin and charges of one kind: margin = trade value / leverage, charges = percent of the trade value + a flat fee per order. */
export interface MarginProfile {
  leverage: number
  chargePct: number
  chargeFlat: number
}

export const KINDS: MarginKind[] = [
  'crypto',
  'forex',
  'stockI',
  'stockD',
  'future',
  'option',
  'other'
]

export const KIND_LABEL: Record<MarginKind, string> = {
  crypto: 'Crypto',
  forex: 'Forex',
  stockI: 'Stocks intraday',
  stockD: 'Stocks delivery',
  future: 'Futures',
  option: 'Options',
  other: 'Other'
}

export const DEFAULT_PROFILES: Record<MarginKind, MarginProfile> = {
  crypto: { leverage: 400, chargePct: 0.05, chargeFlat: 0 },
  forex: { leverage: 2000, chargePct: 0, chargeFlat: 0 },
  stockI: { leverage: 5, chargePct: 0.03, chargeFlat: 20 },
  stockD: { leverage: 1, chargePct: 0.1, chargeFlat: 0 },
  future: { leverage: 5, chargePct: 0.02, chargeFlat: 20 },
  option: { leverage: 1, chargePct: 0, chargeFlat: 20 },
  other: { leverage: 1, chargePct: 0, chargeFlat: 0 }
}

export interface TradeSettings {
  // paper account starting capital, the base of the available margin
  capital: number
  // quantity the order panel starts with
  qty: number
  product: 'I' | 'D'
  // flat brokerage per executed order, for the estimated charges of a live order
  brokerage: number
  // demo account margin (leverage) and charges per kind of instrument
  profiles: Record<MarginKind, MarginProfile>
}

export const DEFAULTS: TradeSettings = {
  capital: 100000,
  qty: 1,
  product: 'I',
  brokerage: 20,
  profiles: DEFAULT_PROFILES
}

interface TradeSettingsState extends TradeSettings {
  set: (p: Partial<TradeSettings>) => void
}

export const useTradeSettings = create<TradeSettingsState>((set, get) => ({
  ...DEFAULTS,
  set: (p) => {
    set(p)
    const { capital, qty, product, brokerage, profiles } = get()
    void saveKv(KEY, { capital, qty, product, brokerage, profiles })
  }
}))

void loadKv<TradeSettings>(KEY, DEFAULTS).then((s) =>
  useTradeSettings.setState({
    ...DEFAULTS,
    ...s,
    profiles: { ...DEFAULT_PROFILES, ...(s.profiles ?? {}) }
  })
)

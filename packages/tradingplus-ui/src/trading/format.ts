import { instrumentLabel } from '@tradingplus/data-adapters'
import { isIndianSym } from './brokers/registry'

// Symbol display helpers that need the broker registry or instrument names; the pure helpers are in ../format/format.ts.
export const ccyOf = (sym: string) => (isIndianSym(sym) || /\.(NS|BO)$/.test(sym) ? 'INR' : 'USD')
export const nameOf = (sym: string) => instrumentLabel(sym).replace(/^[a-z]+:/, '')

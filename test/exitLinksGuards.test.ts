import { describe, expect, it, vi } from 'vitest'

vi.mock('../packages/tradingplus-ui/src/data/storage', () => ({
  loadKv: async (_key: string, fallback: unknown) => fallback,
  saveKv: async () => true
}))
vi.mock('../packages/tradingplus-ui/src/alerts/toastEvents', () => ({ firePriceToast: vi.fn() }))

import { placeWithExits, setOrderExits } from '../packages/tradingplus-ui/src/trading/exitLinks'
import type { BrokerModule } from '../packages/tradingplus-ui/src/trading/brokers/registry'
import type { Ticket } from '../packages/tradingplus-ui/src/trading/trading'

const send = vi.fn(async () => 'o1')
const mod = {
  id: 'guard',
  emulated: { netQty: async () => 0, send, cancel: async () => undefined }
} as unknown as BrokerModule

const buy: Ticket = {
  sym: 'guard:X',
  side: 'BUY',
  type: 'MARKET',
  qty: 10,
  product: 'I',
  sl: 90,
  tp: 110
}

describe('exit guards', () => {
  it('refuses a zero quantity before anything is sent', async () => {
    await expect(placeWithExits(mod, { ...buy, qty: 0 }, 100)).rejects.toThrow('Quantity')
    expect(send).not.toHaveBeenCalled()
  })
  it('refuses to check the exits against a missing price', async () => {
    await expect(placeWithExits(mod, buy, Number.NaN)).rejects.toThrow('No price')
    expect(send).not.toHaveBeenCalled()
  })
  it('refuses a stop loss on the wrong side of the entry', async () => {
    await expect(placeWithExits(mod, { ...buy, sl: 105 }, 100)).rejects.toThrow('Stop loss')
    expect(send).not.toHaveBeenCalled()
  })
  it('refuses a target on the wrong side of a waiting order', async () => {
    const t: Ticket = { ...buy, type: 'LIMIT', price: 100, tp: 95 }
    await expect(setOrderExits(mod, 'w1', t)).rejects.toThrow('Target')
  })
})

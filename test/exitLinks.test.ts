import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../packages/tradingplus-ui/src/data/storage', () => ({
  loadKv: async (_key: string, fallback: unknown) => fallback,
  saveKv: async () => true
}))
vi.mock('../packages/tradingplus-ui/src/alerts/toastEvents', () => ({ firePriceToast: vi.fn() }))

import {
  haltExitLinks,
  linkExits,
  moveExit,
  placeWithExits,
  setLinkExits,
  setOrderExits,
  tickExitLinks
} from '../packages/tradingplus-ui/src/trading/exitLinks'
import { registerBrokerModule } from '../packages/tradingplus-ui/src/trading/brokers/registry'
import type {
  BrokerModule,
  EmulatedExits
} from '../packages/tradingplus-ui/src/trading/brokers/registry'
import type { Ticket } from '../packages/tradingplus-ui/src/trading/trading'

let net = 0
const sent: Array<{ side: string; type: string; price?: number; sl?: number; tp?: number }> = []
const cancelled: string[] = []
const emulated: EmulatedExits = {
  netQty: async () => net,
  send: async (t) => {
    sent.push({ side: t.side, type: t.type, price: t.price, sl: t.sl, tp: t.tp })
    return 'o' + sent.length
  },
  cancel: async (id) => {
    cancelled.push(id)
  }
}
const mod = { id: 'fake', emulated } as unknown as BrokerModule
registerBrokerModule(mod)

const buy: Ticket = {
  sym: 'fake:X',
  side: 'BUY',
  type: 'MARKET',
  qty: 10,
  product: 'I',
  sl: 90,
  tp: 110
}

afterEach(async () => {
  // drain: the position is flat and every link is closed
  net = 0
  await tickExitLinks()
  await tickExitLinks()
  haltExitLinks()
  sent.length = 0
  cancelled.length = 0
})

describe('app-held exits', () => {
  it('sends a plain entry only; after the fill the app holds the levels and sends nothing', async () => {
    await placeWithExits(mod, buy, 100)
    expect(sent).toEqual([
      { side: 'BUY', type: 'MARKET', price: undefined, sl: undefined, tp: undefined }
    ])
    await tickExitLinks()
    expect(sent).toHaveLength(1)
    net = 10
    await tickExitLinks()
    expect(sent).toHaveLength(1)
    expect(linkExits('fake', 'fake:X')).toEqual({ sl: 90, tp: 110 })
    // the position is flat: the watch ends, nothing is cancelled
    net = 0
    await tickExitLinks()
    await tickExitLinks()
    expect(cancelled).toEqual([])
    expect(linkExits('fake', 'fake:X')).toBeUndefined()
  })
  it('refuses a stop loss on the wrong side and sends nothing', async () => {
    await expect(placeWithExits(mod, { ...buy, sl: 105 }, 100)).rejects.toThrow('below')
    await expect(placeWithExits(mod, { ...buy, tp: 95 }, 100)).rejects.toThrow('above')
    expect(sent).toHaveLength(0)
  })
  it('exits set on a waiting order are held after it fills, and a changed level is used', async () => {
    await setOrderExits(mod, 'w1', { ...buy, type: 'LIMIT', price: 100 })
    await setOrderExits(mod, 'w1', { ...buy, type: 'LIMIT', price: 100, sl: 95, tp: 120 })
    expect(sent).toHaveLength(0)
    net = 10
    await tickExitLinks()
    expect(sent).toHaveLength(0)
    expect(linkExits('fake', 'fake:X')).toEqual({ sl: 95, tp: 120 })
  })
  it('removing both exits of a waiting order drops its link', async () => {
    await setOrderExits(mod, 'w2', { ...buy, type: 'LIMIT', price: 100 })
    await setOrderExits(mod, 'w2', {
      ...buy,
      type: 'LIMIT',
      price: 100,
      sl: undefined,
      tp: undefined
    })
    net = 10
    await tickExitLinks()
    expect(sent).toHaveLength(0)
    expect(linkExits('fake', 'fake:X')).toBeUndefined()
  })
  it('refuses a level on the wrong side of a waiting order', async () => {
    await expect(
      setOrderExits(mod, 'w3', { ...buy, type: 'LIMIT', price: 100, sl: 105 })
    ).rejects.toThrow('below')
  })
  it('an edited exit updates the link', async () => {
    await placeWithExits(mod, buy, 100)
    net = 10
    await tickExitLinks()
    moveExit(mod, 'fake:X', 'sl', 95)
    expect(linkExits('fake', 'fake:X')).toEqual({ sl: 95, tp: 110 })
    setLinkExits('fake', 'fake:X', { sl: 96 })
    expect(linkExits('fake', 'fake:X')).toEqual({ sl: 96, tp: undefined })
  })
  it('a short entry mirrors the levels', async () => {
    await placeWithExits(mod, { ...buy, side: 'SELL', sl: 110, tp: 90 }, 100)
    net = -10
    await tickExitLinks()
    expect(sent).toHaveLength(1)
    expect(linkExits('fake', 'fake:X')).toEqual({ sl: 110, tp: 90 })
  })
})

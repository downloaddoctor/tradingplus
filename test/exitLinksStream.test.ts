import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../packages/tradingplus-ui/src/data/storage', () => ({
  loadKv: async (_key: string, fallback: unknown) => fallback,
  saveKv: async () => true
}))
vi.mock('../packages/tradingplus-ui/src/alerts/toastEvents', () => ({ fireToast: vi.fn() }))

import { market } from '../packages/tradingplus-data-adapters/src/index'
import { fireToast } from '../packages/tradingplus-ui/src/alerts/toastEvents'
import {
  haltExitLinks,
  placeWithExits,
  tickExitLinks
} from '../packages/tradingplus-ui/src/trading/exitLinks'
import { registerBrokerModule } from '../packages/tradingplus-ui/src/trading/brokers/registry'
import type {
  BrokerModule,
  EmulatedExits
} from '../packages/tradingplus-ui/src/trading/brokers/registry'
import type { Ticket } from '../packages/tradingplus-ui/src/trading/trading'

let net = 0
let reads = 0
let closed = 0
let push: ((u: { price: number }) => void) | undefined
let hasStream = true
const sent: Array<{ side: string; type: string; price?: number }> = []
const emulated: EmulatedExits = {
  netQty: async () => {
    reads++
    return net
  },
  send: async (t) => {
    sent.push({ side: t.side, type: t.type, price: t.price })
    return 'o' + sent.length
  },
  cancel: async () => {}
}
const mod = { id: 'fakestream', emulated } as unknown as BrokerModule
registerBrokerModule(mod)

const buy: Ticket = {
  sym: 'fakestream:X',
  side: 'BUY',
  type: 'MARKET',
  qty: 10,
  product: 'I',
  sl: 90,
  tp: 110
}

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0))
const tick = async (price: number): Promise<void> => {
  push?.({ price })
  await flush()
}
const later = (ms: number): void => void vi.setSystemTime(Date.now() + ms)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(1_000_000_000_000)
  net = 0
  reads = 0
  closed = 0
  push = undefined
  hasStream = true
  sent.length = 0
  vi.mocked(fireToast).mockClear()
  vi.spyOn(market, 'stream').mockImplementation(((): unknown =>
    hasStream
      ? {
          open: (cb: (u: { price: number }) => void) => {
            push = cb
            return () => {
              closed++
            }
          }
        }
      : null) as never)
})

afterEach(async () => {
  // drain: the position is flat and every link is closed
  net = 0
  await tickExitLinks()
  await tickExitLinks()
  haltExitLinks()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('price-triggered exit watcher', () => {
  it('reads the broker only when the price reaches the entry, stop loss or target level, then closes at market', async () => {
    await placeWithExits(mod, { ...buy, type: 'LIMIT', price: 95 }, 100)
    reads = 0
    net = 10
    await tick(100)
    expect(reads).toBe(0)
    await tick(95)
    expect(reads).toBe(1)
    // armed: the app holds the levels, no exit order goes to the broker
    expect(sent).toHaveLength(1)
    // between the levels: no read, however long it takes
    later(60_000)
    await tick(100)
    expect(reads).toBe(1)
    // the stop loss level: one read, one market close
    await tick(90)
    expect(reads).toBe(2)
    expect(sent.slice(1).map((o) => [o.side, o.type, o.price])).toEqual([
      ['SELL', 'MARKET', undefined]
    ])
    expect(closed).toBe(1)
  })

  it('a market entry reads on the first tick and at most once per 5 s while nothing changed', async () => {
    await placeWithExits(mod, buy, 100)
    reads = 0
    await tick(100)
    expect(reads).toBe(1)
    await tick(100)
    await tick(101)
    expect(reads).toBe(1)
    net = 10
    later(5001)
    await tick(100)
    expect(reads).toBe(2)
    expect(sent).toHaveLength(1)
  })

  it('closes the price feed when the link ends', async () => {
    await placeWithExits(mod, buy, 100)
    net = 10
    await tick(100)
    net = 0
    later(5001)
    await tick(90)
    later(5001)
    await tick(90)
    expect(closed).toBe(1)
  })

  it('tells the user when the symbol has no live price stream', async () => {
    hasStream = false
    await placeWithExits(mod, buy, 100)
    expect(fireToast).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'held',
        symbol: 'fakestream:X',
        head: 'Exits not watched',
        note: expect.stringContaining('No live price for this symbol')
      })
    )
  })
})

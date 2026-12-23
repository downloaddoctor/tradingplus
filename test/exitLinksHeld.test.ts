import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let saved: unknown[] = []
vi.mock('../packages/tradingplus-ui/src/data/storage', () => ({
  loadKv: async () => saved,
  saveKv: async () => true
}))
vi.mock('../packages/tradingplus-ui/src/alerts/toastEvents', () => ({ firePriceToast: vi.fn() }))
vi.mock('../packages/tradingplus-ui/src/trading/tradeToasts', () => ({
  heldToast: vi.fn(),
  rejectToast: vi.fn()
}))

import { market } from '../packages/tradingplus-data-adapters/src/index'
import { firePriceToast } from '../packages/tradingplus-ui/src/alerts/toastEvents'
import { heldToast, rejectToast } from '../packages/tradingplus-ui/src/trading/tradeToasts'
import {
  haltExitLinks,
  linkExits,
  placeWithExits,
  tickExitLinks
} from '../packages/tradingplus-ui/src/trading/exitLinks'
import { registerBrokerModule } from '../packages/tradingplus-ui/src/trading/brokers/registry'
import type { BrokerModule } from '../packages/tradingplus-ui/src/trading/brokers/registry'
import type { Ticket } from '../packages/tradingplus-ui/src/trading/trading'

let net = 0
let failSend = false
let push: ((u: { price: number }) => void) | undefined
const sent: Array<{ side: string; type: string; qty: number }> = []
const mod = {
  id: 'heldfake',
  emulated: {
    netQty: async () => net,
    send: async (t: Ticket) => {
      if (failSend && sent.length > 0) throw new Error('broker refused')
      sent.push({ side: t.side, type: t.type, qty: t.qty })
      return 'o' + sent.length
    }
  }
} as unknown as BrokerModule
registerBrokerModule(mod)

const buy: Ticket = {
  sym: 'heldfake:X',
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
const toastHeads = (): unknown[] => vi.mocked(heldToast).mock.calls.map((c) => c[1])

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(1_000_000_000_000)
  net = 0
  failSend = false
  push = undefined
  saved = []
  sent.length = 0
  vi.mocked(firePriceToast).mockClear()
  vi.mocked(heldToast).mockClear()
  vi.spyOn(market, 'stream').mockImplementation(((): unknown => ({
    open: (cb: (u: { price: number }) => void) => {
      push = cb
      return () => undefined
    }
  })) as never)
})

afterEach(async () => {
  net = 0
  await tickExitLinks()
  await tickExitLinks()
  haltExitLinks()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

// places a market entry, lets it fill and arms the link
async function armed(t: Ticket = buy): Promise<void> {
  await placeWithExits(mod, t, 100)
  net = t.side === 'BUY' ? t.qty : -t.qty
  await tick(100)
}

describe('held toasts and closes', () => {
  it('arming shows a quiet Exits armed card', async () => {
    await armed()
    expect(heldToast).toHaveBeenCalledWith(
      'heldfake:X',
      'Exits armed',
      expect.any(String),
      expect.objectContaining({ side: 'BUY', quiet: true })
    )
  })

  it('a target hit closes at market with a Target hit card', async () => {
    await armed()
    vi.setSystemTime(Date.now() + 6000)
    await tick(110)
    expect(sent.slice(1)).toEqual([{ side: 'SELL', type: 'MARKET', qty: 10 }])
    const call = vi.mocked(heldToast).mock.calls.find((c) => c[1] === 'Target hit')
    expect(call?.[3]).toEqual({ side: 'SELL' })
  })

  it('a stop loss hit shows Stop loss hit', async () => {
    await armed()
    vi.setSystemTime(Date.now() + 6000)
    await tick(90)
    expect(toastHeads()).toContain('Stop loss hit')
  })

  it('a short position closes with a BUY at its stop loss', async () => {
    await armed({ ...buy, side: 'SELL', sl: 110, tp: 90 })
    vi.setSystemTime(Date.now() + 6000)
    await tick(110)
    expect(sent.slice(1)).toEqual([{ side: 'BUY', type: 'MARKET', qty: 10 }])
  })

  it('a failed close is reported loudly and not retried', async () => {
    await armed()
    failSend = true
    vi.setSystemTime(Date.now() + 6000)
    await tick(90)
    expect(rejectToast).toHaveBeenCalledWith(
      'heldfake:X',
      expect.stringContaining('Close the position yourself'),
      undefined,
      expect.stringContaining('close NOT sent')
    )
    expect(sent).toHaveLength(1)
    expect(toastHeads()).not.toContain('Stop loss hit')
  })

  it('a manual close ends the watch with a quiet Exit watch ended after two empty reads', async () => {
    await armed()
    net = 0
    await tickExitLinks()
    expect(toastHeads()).not.toContain('Exit watch ended')
    await tickExitLinks()
    const call = vi.mocked(heldToast).mock.calls.find((c) => c[1] === 'Exit watch ended')
    expect(call?.[3]).toEqual({ quiet: true })
    expect(linkExits('heldfake', 'heldfake:X')).toBeUndefined()
  })
})

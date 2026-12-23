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

import type { BrokerModule } from '../packages/tradingplus-ui/src/trading/brokers/registry'
import type { Ticket } from '../packages/tradingplus-ui/src/trading/trading'

let net = 10
let push: ((u: { price: number }) => void) | undefined
const sent: Array<{ side: string; type: string; qty: number }> = []
const mod = {
  id: 'resumefake',
  emulated: {
    netQty: async () => net,
    send: async (t: Ticket) => {
      sent.push({ side: t.side, type: t.type, qty: t.qty })
      return 'o' + sent.length
    }
  }
} as unknown as BrokerModule

const link = (over: Record<string, unknown>) => ({
  id: 'r1',
  broker: 'resumefake',
  sym: 'resumefake:X',
  side: 'BUY',
  qty: 10,
  product: 'I',
  sl: 90,
  tp: 110,
  base: 0,
  phase: 'armed',
  made: Date.now(),
  ...over
})

// resumeExitLinks reads the saved links once per module instance, so every test loads a fresh one
async function load() {
  vi.resetModules()
  const links = await import('../packages/tradingplus-ui/src/trading/exitLinks')
  const registry = await import('../packages/tradingplus-ui/src/trading/brokers/registry')
  const toasts = await import('../packages/tradingplus-ui/src/alerts/toastEvents')
  const held = await import('../packages/tradingplus-ui/src/trading/tradeToasts')
  const adapters = await import('../packages/tradingplus-data-adapters/src/index')
  registry.registerBrokerModule(mod)
  vi.spyOn(adapters.market, 'stream').mockImplementation(((): unknown => ({
    open: (cb: (u: { price: number }) => void) => {
      push = cb
      return () => undefined
    }
  })) as never)
  return { links, toasts, held }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(1_000_000_000_000)
  net = 10
  push = undefined
  saved = []
  sent.length = 0
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('resume after reload', () => {
  it('an armed link is watched again and still closes at its level, with no second Exits armed', async () => {
    saved = [link({})]
    const { links, held } = await load()
    await links.resumeExitLinks()
    expect(links.linkExits('resumefake', 'resumefake:X')).toEqual({ sl: 90, tp: 110 })
    push?.({ price: 90 })
    await new Promise((r) => setTimeout(r, 0))
    expect(sent).toEqual([{ side: 'SELL', type: 'MARKET', qty: 10 }])
    const heads = vi.mocked(held.heldToast).mock.calls.map((c) => c[1])
    expect(heads).toContain('Stop loss hit')
    expect(heads).not.toContain('Exits armed')
    links.haltExitLinks()
  })

  it('a link caught while arming is dropped with a check-your-position warning', async () => {
    saved = [link({ id: 'r2', phase: 'arming' })]
    const { links, held } = await load()
    await links.resumeExitLinks()
    expect(held.heldToast).toHaveBeenCalledWith(
      'resumefake:X',
      'Exits not confirmed',
      expect.stringContaining('check your position')
    )
    expect(links.linkExits('resumefake', 'resumefake:X')).toBeUndefined()
    links.haltExitLinks()
  })

  it('a link older than the session is not resumed', async () => {
    saved = [link({ id: 'r3', made: Date.now() - 21 * 3600 * 1000 })]
    const { links } = await load()
    await links.resumeExitLinks()
    expect(links.linkExits('resumefake', 'resumefake:X')).toBeUndefined()
    links.haltExitLinks()
  })
})

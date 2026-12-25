import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../packages/tradingplus-ui/src/data/storage', () => ({
  loadKv: async (_key: string, fallback: unknown) => fallback,
  saveKv: async () => true
}))
vi.mock('../packages/tradingplus-ui/src/alerts/toastEvents', () => ({ fireToast: vi.fn() }))
vi.mock('../packages/tradingplus-ui/src/alerts/toastBuilders', () => ({
  heldToast: vi.fn(),
  rejectToast: vi.fn()
}))

import { market } from '../packages/tradingplus-data-adapters/src/index'
import { heldToast, rejectToast } from '../packages/tradingplus-ui/src/alerts/toastBuilders'
import {
  haltExitLinks,
  linkExits,
  placeWithExits,
  tickExitLinks
} from '../packages/tradingplus-ui/src/trading/exitLinks'
import { registerBrokerModule } from '../packages/tradingplus-ui/src/trading/brokers/registry'
import type { BrokerModule } from '../packages/tradingplus-ui/src/trading/brokers/registry'
import type { Ticket } from '../packages/tradingplus-ui/src/trading/trading'

const A = 'latchfake:A'
const B = 'latchfake:B'
const nets: Record<string, number> = {}
let gate: Promise<void> | undefined
let failSend = false
let unreadable = false
const feeds: Record<
  string,
  { push: (u: { price: number }) => void; state: (up: boolean) => void }
> = {}
const sent: Array<{ sym: string; side: string }> = []
const mod = {
  id: 'latchfake',
  emulated: {
    netQty: async (t: Ticket) => {
      await gate
      return unreadable ? null : (nets[t.sym] ?? 0)
    },
    send: async (t: Ticket) => {
      if (failSend && t.side === 'SELL') throw new Error('broker refused')
      sent.push({ sym: t.sym, side: t.side })
      return 'o' + sent.length
    }
  }
} as unknown as BrokerModule
registerBrokerModule(mod)

const buy: Ticket = { sym: A, side: 'BUY', type: 'MARKET', qty: 10, product: 'I', sl: 90, tp: 110 }

const flush = (): Promise<void> => vi.advanceTimersByTimeAsync(0)
const tick = async (sym: string, price: number): Promise<void> => {
  feeds[sym].push({ price })
  await flush()
}
const later = (ms: number): void => void vi.setSystemTime(Date.now() + ms)
const heads = (): unknown[] => vi.mocked(heldToast).mock.calls.map((c) => c[1])
const armed = async (sym: string): Promise<void> => {
  await placeWithExits(mod, { ...buy, sym }, 100)
  nets[sym] = 10
  await tick(sym, 100)
}
const closes = (): string[] =>
  sent
    .filter((s) => s.side === 'SELL')
    .map((s) => s.sym)
    .sort()

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  vi.setSystemTime(1_000_000_000_000)
  nets[A] = 0
  nets[B] = 0
  gate = undefined
  failSend = false
  unreadable = false
  sent.length = 0
  vi.mocked(heldToast).mockClear()
  vi.mocked(rejectToast).mockClear()
  vi.spyOn(market, 'stream').mockImplementation(((sym: string) => ({
    open: (cb: (u: { price: number }) => void, state: (up: boolean) => void) => {
      feeds[sym] = { push: cb, state }
      return () => undefined
    }
  })) as never)
})

afterEach(async () => {
  unreadable = false
  failSend = false
  gate = undefined
  nets[A] = 0
  nets[B] = 0
  await tickExitLinks()
  await tickExitLinks()
  haltExitLinks()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('latch, busy queue, feed loss and close retry', () => {
  it('a level reached while the broker is being read still closes after the price bounces back', async () => {
    await armed(A)
    let release = (): void => undefined
    gate = new Promise<void>((r) => (release = r))
    later(6000)
    await tick(A, 90)
    await tick(A, 100)
    gate = undefined
    release()
    await vi.advanceTimersByTimeAsync(10)
    expect(closes()).toEqual([A])
  })

  it('a level hit while another link is being settled is queued, not dropped', async () => {
    await armed(A)
    await armed(B)
    let release = (): void => undefined
    gate = new Promise<void>((r) => (release = r))
    later(6000)
    await tick(A, 90)
    await tick(B, 90)
    expect(closes()).toEqual([])
    gate = undefined
    release()
    await vi.advanceTimersByTimeAsync(10)
    expect(closes()).toEqual([A, B])
  })

  it('a lost price feed is announced once, and so is its return', async () => {
    await armed(A)
    feeds[A].state(false)
    feeds[A].state(false)
    expect(heads().filter((h) => h === 'Price feed lost')).toHaveLength(1)
    feeds[A].state(true)
    expect(heads()).toContain('Price feed back')
  })

  it('a failed close keeps the link armed and is retried', async () => {
    await armed(A)
    failSend = true
    later(6000)
    await tick(A, 90)
    expect(rejectToast).toHaveBeenCalledTimes(1)
    expect(vi.mocked(rejectToast).mock.calls[0][3]).toContain('Close failed (1/3)')
    expect(linkExits('latchfake', A)).toBeDefined()
    failSend = false
    await vi.advanceTimersByTimeAsync(5000)
    expect(closes()).toEqual([A])
    expect(heads()).toContain('Stop loss hit')
  })

  it('gives up after three failed closes and says the position must be closed by hand', async () => {
    await armed(A)
    failSend = true
    later(6000)
    await tick(A, 90)
    await vi.advanceTimersByTimeAsync(5000)
    await vi.advanceTimersByTimeAsync(5000)
    expect(rejectToast).toHaveBeenCalledTimes(3)
    expect(vi.mocked(rejectToast).mock.calls[2][3]).toContain('close NOT sent')
    expect(closes()).toEqual([])
    expect(linkExits('latchfake', A)).toBeUndefined()
  })

  it('warns once when the position cannot be read three times in a row', async () => {
    await armed(A)
    unreadable = true
    await tickExitLinks()
    await tickExitLinks()
    expect(heads()).not.toContain('Cannot read position')
    await tickExitLinks()
    await tickExitLinks()
    expect(heads().filter((h) => h === 'Cannot read position')).toHaveLength(1)
  })
})

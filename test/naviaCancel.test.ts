import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetBreaker, setCredential } from '../packages/tradingplus-data-adapters/src/index'
import { naviaEmulated } from '../packages/tradingplus-ui/src/trading/brokers/navia/orders'

const sent: [string, string][] = []
let book: unknown[] = []

beforeEach(() => {
  const store: Record<string, string> = {}
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => (store[k] = v),
    removeItem: (k: string) => delete store[k]
  })
  sent.length = 0
  book = []
  vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
    sent.push([url, String(init.body)])
    const reply = url.includes('GetLastOrderStatus')
      ? { Status: 'OK', ResponceDataObject: { AllOrders: book } }
      : { Status: 'OK' }
    return new Response(JSON.stringify(reply))
  })
  setCredential('navia', 'T')
  setCredential('navia:account', JSON.stringify({ uid: 'U', actid: 'U' }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  resetBreaker()
})

const row = {
  tsym: 'RVNL-EQ',
  trantype: 'Sell',
  qty: 3,
  prc: 110,
  status: '1111',
  ordno: '7',
  cl_ord_id: '8'
}

describe('navia emulated exits', () => {
  it('rewrites the price in the order name when an exit moves', () => {
    expect(naviaEmulated.moved?.('RVNL-EQ|SELL|LIMIT|110|3|tpabc', 112)).toBe(
      'RVNL-EQ|SELL|LIMIT|112|3|tpabc'
    )
  })
  it('cancels by remark even after the price moved', async () => {
    book = [{ ...row, prc: 120, remarks: 'tpabc' }]
    await naviaEmulated.cancel('RVNL-EQ|SELL|LIMIT|110|3|tpabc')
    expect(sent.length).toBe(2)
    expect(sent[1][0]).toContain('Cancel')
    // CancelOrder takes the client order id in ordno (see naviaCancelOrder), not the exchange number
    expect(sent[1][1]).toContain('"ordno":"8"')
    expect(sent[1][1]).toContain('"cl_ord_id":"8"')
  })
  it('falls back to the name when the book returns no remark', async () => {
    book = [row]
    await naviaEmulated.cancel('RVNL-EQ|SELL|LIMIT|110|3|tpabc')
    expect(sent.length).toBe(2)
    expect(sent[1][1]).toContain('"ordno":"8"')
  })
  it('cancels nothing when no working order matches', async () => {
    book = [{ ...row, status: '2222', remarks: 'tpabc' }]
    await naviaEmulated.cancel('RVNL-EQ|SELL|LIMIT|999|3|tpabc')
    expect(sent.length).toBe(1)
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetBreaker, setCredential } from '../packages/tradingplus-data-adapters/src/index'
import { modifyFlattrade } from '../packages/tradingplus-ui/src/trading/brokers/flattrade/modify'
import { modifyNavia } from '../packages/tradingplus-ui/src/trading/brokers/navia/modify'

const sent: [string, string][] = []

beforeEach(() => {
  const store: Record<string, string> = {}
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => (store[k] = v),
    removeItem: (k: string) => delete store[k]
  })
  sent.length = 0
  vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
    sent.push([url, String(init.body)])
    return new Response(JSON.stringify({ stat: 'Ok', Status: 'OK', result: 'x' }))
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  resetBreaker()
})

describe('modify flattrade', () => {
  const row = {
    norenordno: '77',
    exch: 'NSE',
    tsym: 'M&M-EQ',
    qty: '2',
    trantype: 'B',
    prd: 'I',
    prctyp: 'LMT',
    prc: '100'
  }
  beforeEach(() => {
    setCredential('flattrade', 'T')
    setCredential('flattrade:account', JSON.stringify({ uid: 'U', actid: 'U' }))
  })
  it('moves the limit price', async () => {
    await modifyFlattrade(row, 101)
    expect(sent[0][0].endsWith('/PiConnectAPI/ModifyOrder')).toBe(true)
    expect(sent[0][1]).toContain('"norenordno":"77"')
    expect(sent[0][1]).toContain('"prc":"101"')
    expect(sent[0][1]).toContain('"tsym":"M%26M-EQ"')
    expect(sent[0][1]).not.toContain('trgprc')
  })
  it('changes the quantity together with the price', async () => {
    await modifyFlattrade(row, 101, 4)
    expect(sent[0][1]).toContain('"qty":"4"')
    expect(sent[0][1]).toContain('"prc":"101"')
  })
  it('moves the trigger of a stop order and keeps its limit price', async () => {
    await modifyFlattrade({ ...row, prctyp: 'SL-LMT', prc: '99' }, 98)
    expect(sent[0][1]).toContain('"prc":"99"')
    expect(sent[0][1]).toContain('"trgprc":"98"')
  })
  it('refuses a market order', async () => {
    await expect(modifyFlattrade({ ...row, prctyp: 'MKT' }, 101)).rejects.toThrow()
    expect(sent.length).toBe(0)
  })
})

describe('modify navia', () => {
  const row = {
    exch: 'NSE',
    tsym: 'RVNL-EQ',
    qty: 3,
    trantype: 'Buy',
    prd: 'CNC',
    prctyp: 'LIMIT',
    prc: 100,
    ordno: '5',
    cl_ord_id: '9'
  }
  beforeEach(() => {
    setCredential('navia', 'T')
    setCredential('navia:account', JSON.stringify({ uid: 'U', actid: 'U' }))
  })
  it('moves the limit price', async () => {
    await modifyNavia(row, 101)
    expect(sent[0][0]).toContain('ModifyOrder')
    expect(sent[0][1]).toContain('"ordno":"5"')
    expect(sent[0][1]).toContain('"prc":"101"')
    expect(sent[0][1]).toContain('"trgprc":"0"')
  })
  it('moves the trigger of a stop order', async () => {
    await modifyNavia({ ...row, prctyp: 'SL-LMT', prc: 99 }, 98)
    expect(sent[0][1]).toContain('"prc":"99"')
    expect(sent[0][1]).toContain('"trgprc":"98"')
  })
  it('refuses a market order', async () => {
    await expect(modifyNavia({ ...row, prctyp: 'MKT' }, 101)).rejects.toThrow()
    expect(sent.length).toBe(0)
  })
})

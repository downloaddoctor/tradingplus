// One exchange name for the whole app: providers spell the same exchange differently
// (Upstox segment 'NSE_EQ', Yahoo 'NasdaqGS' / 'NSE', Navia 'NSE'), the UI shows only these.
export function normalizeExchange(raw?: string): string | undefined {
  if (!raw) return undefined
  const s = raw.trim()
  const u = s.toUpperCase()
  const seg = /^(NSE|BSE|MCX|NCD|BCD)_/.exec(u)
  if (seg) return seg[1] === 'NCD' ? 'NSE' : seg[1] === 'BCD' ? 'BSE' : seg[1]
  if (/^NASDAQ/.test(u)) return 'NASDAQ'
  if (/^NYSE/.test(u)) return u.includes('ARCA') ? 'NYSE Arca' : 'NYSE'
  if (u === 'NSI' || u === 'NSE' || u.includes('NATIONAL STOCK')) return 'NSE'
  if (u === 'BOM' || u === 'BSE' || u.includes('BSE')) return 'BSE'
  if (u === 'CCC' || u.includes('CRYPTO')) return 'Crypto'
  return s
}

// Display ticker: the same for every provider ('RVNL.NS', 'RVNL-EQ' and 'RVNL' all read 'RVNL')
export const cleanTicker = (s: string): string => s.replace(/\.(NS|BO)$/i, '').replace(/-EQ$/, '')

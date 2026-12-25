// Minimal .xlsx reader without dependencies: zip central directory + DecompressionStream, sheet XML via DOMParser.
// Returns the first worksheet as rows of cells (numbers stay numbers, everything else is text).

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

async function unzip(buf: ArrayBuffer): Promise<Map<string, Uint8Array>> {
  const u8 = new Uint8Array(buf)
  const dv = new DataView(buf)
  let e = u8.length - 22
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--
  if (e < 0) throw new Error('Not a valid .xlsx file')
  const count = dv.getUint16(e + 10, true)
  let p = dv.getUint32(e + 16, true)
  const dec = new TextDecoder()
  const out = new Map<string, Uint8Array>()
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break
    const method = dv.getUint16(p + 10, true)
    const csize = dv.getUint32(p + 20, true)
    const nlen = dv.getUint16(p + 28, true)
    const xlen = dv.getUint16(p + 30, true)
    const clen = dv.getUint16(p + 32, true)
    const off = dv.getUint32(p + 42, true)
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen))
    p += 46 + nlen + xlen + clen
    if (!/^xl\/(worksheets\/sheet\d+\.xml|sharedStrings\.xml)$/.test(name)) continue
    const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true)
    const raw = u8.subarray(start, start + csize)
    out.set(name, method === 0 ? raw : await inflate(raw))
  }
  return out
}

const colIndex = (ref: string): number => {
  let n = 0
  for (const ch of ref.replace(/[^A-Z]/gi, '').toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64
  return n - 1
}

export async function readXlsx(buf: ArrayBuffer): Promise<(string | number)[][]> {
  const files = await unzip(buf)
  const dec = new TextDecoder()
  const xml = (b: Uint8Array) => new DOMParser().parseFromString(dec.decode(b), 'application/xml')
  const shared: string[] = []
  const ss = files.get('xl/sharedStrings.xml')
  if (ss) {
    for (const si of Array.from(xml(ss).getElementsByTagName('si'))) {
      shared.push(
        Array.from(si.getElementsByTagName('t'))
          .map((t) => t.textContent ?? '')
          .join('')
      )
    }
  }
  const sheets = [...files.keys()]
    .filter((k) => k.startsWith('xl/worksheets/'))
    .sort((a, b) => parseInt(a.replace(/\D/g, ''), 10) - parseInt(b.replace(/\D/g, ''), 10))
  if (sheets.length === 0) throw new Error('No worksheet found')
  const rows: (string | number)[][] = []
  for (const r of Array.from(
    xml(files.get(sheets[0]) ?? new Uint8Array()).getElementsByTagName('row')
  )) {
    const row: (string | number)[] = []
    for (const c of Array.from(r.getElementsByTagName('c'))) {
      const t = c.getAttribute('t')
      const v = c.getElementsByTagName('v')[0]?.textContent ?? ''
      let val: string | number = v
      if (t === 's') val = shared[parseInt(v, 10)] ?? ''
      else if (t === 'inlineStr') val = c.getElementsByTagName('t')[0]?.textContent ?? ''
      else if (t !== 'str' && t !== 'b' && t !== 'e' && v !== '' && isFinite(Number(v)))
        val = Number(v)
      const ref = c.getAttribute('r')
      const at = ref ? colIndex(ref) : row.length
      while (row.length < at) row.push('')
      row[at] = val
    }
    rows.push(row)
  }
  return rows
}

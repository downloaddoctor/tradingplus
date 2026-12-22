// Minimal protobuf reader for the live feeds: no schema, no dependency.

export interface ProtoField {
  field: number
  // varint, double or float value; 0 for length-delimited fields
  num: number
  // payload of a length-delimited field; empty otherwise
  bytes: Uint8Array
}

export function protoFields(buf: Uint8Array): ProtoField[] {
  const out: ProtoField[] = []
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  let pos = 0
  const varint = (): number => {
    let r = 0
    let mul = 1
    while (pos < buf.length) {
      const b = buf[pos++]
      r += (b & 127) * mul
      mul *= 128
      if (!(b & 128)) break
    }
    return r
  }
  while (pos < buf.length) {
    const tag = varint()
    const f: ProtoField = { field: Math.floor(tag / 8), num: 0, bytes: buf.subarray(0, 0) }
    const wire = tag % 8
    if (wire === 0) f.num = varint()
    else if (wire === 1) {
      f.num = view.getFloat64(pos, true)
      pos += 8
    } else if (wire === 2) {
      const len = varint()
      f.bytes = buf.subarray(pos, pos + len)
      pos += len
    } else if (wire === 5) {
      f.num = view.getFloat32(pos, true)
      pos += 4
    } else break
    out.push(f)
  }
  return out
}

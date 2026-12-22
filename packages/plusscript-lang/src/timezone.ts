// Calendar fields of an epoch-seconds instant in an IANA timezone (UTC when tz is invalid).
const tzFormatters = new Map<string, Intl.DateTimeFormat>()
const tzOpts: Intl.DateTimeFormatOptions = {
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric'
}
function tzFormatter(tz: string): Intl.DateTimeFormat {
  let f = tzFormatters.get(tz)
  if (!f) {
    try {
      f = new Intl.DateTimeFormat('en-US', { ...tzOpts, timeZone: tz })
    } catch {
      f = new Intl.DateTimeFormat('en-US', { ...tzOpts, timeZone: 'UTC' })
    }
    tzFormatters.set(tz, f)
  }
  return f
}

export function tzParts(
  sec: number,
  tz: string
): { y: number; mo: number; d: number; h: number; mi: number } {
  // UTC offsets only change on 15-minute boundaries: cache one offset per tz per 15-min bucket
  // (Intl formatToParts is far too slow to call per bar).
  const key = tz + '|' + Math.floor(sec / 900)
  let off = tzOffsets.get(key)
  if (off === undefined) {
    const f = tzFormatter(tz)
    const o: Record<string, number> = {}
    for (const p of f.formatToParts(new Date(sec * 1000))) o[p.type] = Number(p.value)
    off = Date.UTC(o.year, o.month - 1, o.day, o.hour, o.minute) / 1000 - Math.floor(sec / 60) * 60
    if (tzOffsets.size > 20000) tzOffsets.clear()
    tzOffsets.set(key, off)
  }
  const dt = new Date((sec + off) * 1000)
  return {
    y: dt.getUTCFullYear(),
    mo: dt.getUTCMonth() + 1,
    d: dt.getUTCDate(),
    h: dt.getUTCHours(),
    mi: dt.getUTCMinutes()
  }
}

const tzOffsets = new Map<string, number>()

// Epoch seconds of a wall-clock time in a timezone (two passes settle DST offsets).
export function tzTimestamp(
  tz: string,
  y: number,
  mo: number,
  d: number,
  h: number,
  mi: number
): number {
  const wall = Date.UTC(y, mo - 1, d, h, mi) / 1000
  let t = wall
  for (let k = 0; k < 2; k++) {
    const p = tzParts(t, tz)
    t += wall - Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi) / 1000
  }
  return t
}

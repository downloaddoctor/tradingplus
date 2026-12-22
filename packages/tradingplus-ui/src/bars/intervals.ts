import { local } from '../data'
import { LAB } from '../data/lab'

export interface IntervalDef {
  sec: number
  label: string
  name: string
  group: 'Minutes' | 'Hours' | 'Days'
}

const mk = (
  sec: number,
  label: string,
  name: string,
  group: IntervalDef['group']
): IntervalDef => ({
  sec,
  label,
  name,
  group
})

// Base data is 1m, so only multiples of 60s can be aggregated.
export const INTERVAL_LIST: IntervalDef[] = [
  mk(60, '1m', '1 minute', 'Minutes'),
  mk(120, '2m', '2 minutes', 'Minutes'),
  mk(180, '3m', '3 minutes', 'Minutes'),
  mk(300, '5m', '5 minutes', 'Minutes'),
  mk(600, '10m', '10 minutes', 'Minutes'),
  mk(900, '15m', '15 minutes', 'Minutes'),
  mk(1800, '30m', '30 minutes', 'Minutes'),
  mk(2700, '45m', '45 minutes', 'Minutes'),
  mk(3600, '1h', '1 hour', 'Hours'),
  mk(7200, '2h', '2 hours', 'Hours'),
  mk(10800, '3h', '3 hours', 'Hours'),
  mk(14400, '4h', '4 hours', 'Hours'),
  mk(21600, '6h', '6 hours', 'Hours'),
  mk(28800, '8h', '8 hours', 'Hours'),
  mk(43200, '12h', '12 hours', 'Hours'),
  mk(86400, '1d', '1 day', 'Days'),
  mk(604800, '1w', '1 week', 'Days')
]

export const intervalLabel = (sec: number): string =>
  INTERVAL_LIST.find((i) => i.sec === sec)?.label ?? String(Math.round(sec / 60)) + 'm'

// The chosen interval survives a reload. The test lab (?demo=true) always runs on 1m and never changes it.
const TF_KEY = 'timeframe'
const inLab = () => LAB

export function loadTimeframe(): number {
  const v = local.getNumber(TF_KEY, 60)
  if (!inLab() && INTERVAL_LIST.some((i) => i.sec === v)) return v
  return 60
}

export function saveTimeframe(sec: number): void {
  if (inLab()) return
  try {
    local.setNumber(TF_KEY, sec)
  } catch {
    // storage blocked
  }
}

export interface TzOption {
  id: string
  label: string
  /** UTC offset in minutes; null = browser local time. */
  offset: number | null
}

export const TIMEZONES: TzOption[] = [
  { id: 'local', label: 'Browser local', offset: null },
  { id: 'utc', label: '(UTC) UTC', offset: 0 },
  { id: 'london', label: '(UTC+0) London', offset: 0 },
  { id: 'paris', label: '(UTC+1) Paris', offset: 60 },
  { id: 'dubai', label: '(UTC+4) Dubai', offset: 240 },
  { id: 'kolkata', label: '(UTC+5:30) Kolkata', offset: 330 },
  { id: 'singapore', label: '(UTC+8) Singapore', offset: 480 },
  { id: 'tokyo', label: '(UTC+9) Tokyo', offset: 540 },
  { id: 'sydney', label: '(UTC+10) Sydney', offset: 600 },
  { id: 'newyork', label: '(UTC-5) New York', offset: -300 },
  { id: 'chicago', label: '(UTC-6) Chicago', offset: -360 },
  { id: 'losangeles', label: '(UTC-8) Los Angeles', offset: -480 }
]

export function tzOffsetMinutes(id: string): number | null {
  return TIMEZONES.find((t) => t.id === id)?.offset ?? null
}

import { useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { Icon } from './Icon'
import { Chip } from './Chip'
import { fieldCls } from './Field'
import { INTERVAL_LIST } from '../bars/intervals'
import { useStore } from '../state/store'
import { Section, SheetFrame } from './mobileNavParts'

interface IntervalSheetProps {
  open: boolean
  onClose: () => void
  timeframe: number
  onTimeframe: (sec: number) => void
}

/** Interval picker sheet. Stays mounted so the search and tab survive closing. */
export function MobileIntervalSheet({ open, onClose, timeframe, onTimeframe }: IntervalSheetProps) {
  const [ivTab, setIvTab] = useState('Favorites')
  const [ivQuery, setIvQuery] = useState('')
  const s = useStore(
    useShallow((st) => ({
      favIntervals: st.favIntervals,
      toggleFavInterval: st.toggleFavInterval
    }))
  )
  if (!open) return null
  const iq = ivQuery.trim().toLowerCase()
  const shownIntervals = INTERVAL_LIST.filter((i) => {
    if (iq) return i.label.startsWith(iq) || i.name.startsWith(iq)
    return ivTab === 'Favorites' ? s.favIntervals.includes(i.sec) : i.group === ivTab
  })
  return (
    <SheetFrame title="Interval" onClose={onClose} fixed>
      <input
        value={ivQuery}
        onChange={(e) => setIvQuery(e.target.value)}
        placeholder="Search intervals"
        aria-label="Search intervals"
        className={fieldCls() + ' !h-10 w-full !text-base'}
      />
      <div className="no-scrollbar -mx-3 mt-3 flex gap-1.5 overflow-x-auto px-3">
        {['Favorites', 'Minutes', 'Hours', 'Days'].map((name) => (
          <Chip key={name} active={ivTab === name && !iq} onClick={() => setIvTab(name)}>
            {name}
          </Chip>
        ))}
      </div>
      <Section>Intervals</Section>
      {shownIntervals.length === 0 && (
        <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-xs text-muted">
          {ivTab === 'Favorites' && !iq ? 'Star an interval to pin it here' : 'No intervals found'}
        </p>
      )}
      <div className="grid grid-cols-3 gap-2">
        {shownIntervals.map((i) => {
          const fav = s.favIntervals.includes(i.sec)
          return (
            <div key={i.sec} className="relative">
              <button
                type="button"
                onClick={() => {
                  onClose()
                  onTimeframe(i.sec)
                }}
                className={
                  'flex min-h-[4.5rem] w-full flex-col items-center justify-center gap-1 rounded-lg border px-1 transition-colors ' +
                  (timeframe === i.sec
                    ? 'border-accent bg-accent/15 text-strong'
                    : 'border-border bg-bg text-fg hover:bg-border')
                }
              >
                <span className="text-lg font-semibold">{i.label}</span>
                <span className="text-[11px] text-muted">{i.name}</span>
              </button>
              <button
                type="button"
                aria-label={'Favorite ' + i.name}
                onClick={() => s.toggleFavInterval(i.sec)}
                className="absolute end-0 top-0 flex h-9 w-9 items-center justify-center text-muted"
              >
                <Icon
                  name="star"
                  size={14}
                  fill={fav ? 'currentColor' : 'none'}
                  className={fav ? 'text-fg' : ''}
                />
              </button>
            </div>
          )
        })}
      </div>
    </SheetFrame>
  )
}

import { useEffect, useRef, useState } from 'react'
import { accentHex, useStore } from '../state/store'
import { INTERVAL_LIST } from '../bars/intervals'
import { altPlot } from '../chart/altPlot'
import { defaultStyleFor } from '../state/drawingStyle'
import { Icon } from './Icon'
import { Modal } from './Modal'
import { GHOST_BTN, TextField } from './Field'

const INTERVALS = INTERVAL_LIST.map((i) => i.sec)

// the rail button (RightRail, above the proxy icon) toggles the panel through this window event
import { SHORTCUTS_EVENT } from './viewEvents'

const GROUP_ICONS: Record<string, string> = {
  General: 'zap',
  Edit: 'undo-2',
  Chart: 'candlestick-chart',
  'Drawing tools': 'pen-line',
  Selection: 'mouse-pointer-2',
  Replay: 'history'
}

type Tone = 'action' | 'danger' | undefined
interface Row {
  keys: string[]
  desc: string
  tone?: Tone
  sep?: string
}
interface Group {
  title: string
  rows: Row[]
}

const GROUPS: Group[] = [
  {
    title: 'General',
    rows: [
      { keys: ['/'], desc: 'Show this panel (also Ctrl+/)', tone: 'action' },
      { keys: ['Esc'], desc: 'Cancel drawing / close panel' },
      { keys: ['Ctrl', 'Alt', 'S'], desc: 'Take snapshot (PNG)' },
      { keys: ['Shift', 'F'], desc: 'Toggle app fullscreen view' },
      { keys: ['Alt', 'Shift', 'B'], desc: 'Buy ticket at the crosshair price' },
      { keys: ['Shift', 'T'], desc: 'Order ticket at the crosshair price' },
      { keys: ['Ctrl', 'Enter'], desc: 'Run script (console editor)' },
      { keys: ['Ctrl', 'S'], desc: 'Save and run script (console editor)' }
    ]
  },
  {
    title: 'Edit',
    rows: [
      { keys: ['Ctrl', 'Z'], desc: 'Undo' },
      { keys: ['Ctrl', 'Y'], desc: 'Redo' },
      { keys: ['Ctrl', 'Shift', 'Z'], desc: 'Redo' }
    ]
  },
  {
    title: 'Chart',
    rows: [
      { keys: ['\u2190', '\u2192'], desc: 'Pan chart (Shift = 3x faster)', sep: '/' },
      { keys: ['Shift', 'wheel'], desc: 'Pan chart by pan step' },
      { keys: ['Ctrl', '\u2190', '\u2192'], desc: 'Switch favorite interval', sep: '/' },
      {
        keys: ['Caps Lock', '\u2190', '\u2192'],
        desc: 'Navigator: previous / next label, alert, trade',
        sep: '/'
      }
    ]
  },
  {
    title: 'Drawing tools',
    rows: [
      { keys: ['Alt', '1..9'], desc: 'Select favorite tool (1..9)' },
      { keys: ['Alt', 'T'], desc: 'Trendline tool' },
      { keys: ['Alt', 'H'], desc: 'Horizontal line at crosshair price' },
      { keys: ['Alt', 'V'], desc: 'Vertical line at crosshair time' },
      { keys: ['Alt', 'A'], desc: 'Add price alert at crosshair price' },
      { keys: ['Alt', 'M'], desc: 'Cycle magnet: off / weak / strong' },
      {
        keys: ['Ctrl'],
        desc: 'Hold to flip the magnet while drawing (off becomes on, on becomes off)'
      },
      { keys: ['Enter'], desc: 'Finish path drawing' }
    ]
  },
  {
    title: 'Selection',
    rows: [
      { keys: ['Ctrl', 'drag'], desc: 'Marquee-select drawings' },
      { keys: ['Ctrl', 'A'], desc: 'Select all drawings' },
      { keys: ['Ctrl', 'Shift', 'A'], desc: 'Select all locked drawings' },
      { keys: ['Ctrl', 'L'], desc: 'Toggle lock on selected' },
      { keys: ['Ctrl', '1..9'], desc: "Apply template n of the selected drawing's tool" },
      { keys: ['Ctrl', '0'], desc: 'Reset selected drawing to default style' },
      { keys: ['Del'], desc: 'Delete selected drawings', tone: 'danger' },
      { keys: ['Ctrl', 'Del'], desc: 'Remove unlocked drawings', tone: 'danger' },
      { keys: ['Ctrl', 'Backspace'], desc: 'Remove all drawings', tone: 'danger' }
    ]
  },
  {
    title: 'Replay',
    rows: [
      { keys: ['Space'], desc: 'Play / pause' },
      { keys: ['\u2190', '\u2192'], desc: 'Step back / forward', sep: '/' },
      { keys: ['\u2191', '\u2193'], desc: 'Speed up / down', sep: '/' },
      { keys: ['Esc'], desc: 'Exit replay' }
    ]
  }
]

type State = ReturnType<typeof useStore.getState>

const selection = (st: State): string[] =>
  st.selectedId ? (st.selectedIds.includes(st.selectedId) ? st.selectedIds : [st.selectedId]) : []

function Kbd({ text, tone }: { text: string; tone?: Tone }) {
  const cls =
    tone === 'action'
      ? 'border-accent/40 bg-accent/10 text-accent'
      : tone === 'danger'
        ? 'border-down/40 bg-down/10 text-down'
        : 'border-border2 bg-raised text-fg'
  return (
    <span
      className={
        'inline-block min-w-[22px] whitespace-nowrap rounded-md border border-b-2 px-1.5 py-0.5 text-center font-mono text-[11px] font-medium shadow-sm ' +
        cls
      }
    >
      {text}
    </span>
  )
}

function Keys({ row }: { row: Row }) {
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
      {row.keys.map((k, j) => (
        <span key={j} className="flex items-center gap-1">
          {j > 0 && (
            <span className="text-[11px] text-muted">
              {j === row.keys.length - 1 && row.sep ? row.sep : '+'}
            </span>
          )}
          <Kbd text={k} tone={j === row.keys.length - 1 ? row.tone : undefined} />
        </span>
      ))}
    </div>
  )
}

/** Global keyboard shortcuts + the searchable help panel (/, Ctrl+/ or the keyboard button on the right rail). */
export function Shortcuts({
  timeframe,
  onTimeframe
}: {
  timeframe: number
  onTimeframe: (sec: number) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [folded, setFolded] = useState<Record<string, boolean>>({})
  const propsRef = useRef({ timeframe, onTimeframe })
  propsRef.current = { timeframe, onTimeframe }

  useEffect(() => {
    const toggle = () => setOpen((v) => !v)
    window.addEventListener(SHORTCUTS_EVENT, toggle)
    return () => window.removeEventListener(SHORTCUTS_EVENT, toggle)
  }, [])
  useEffect(() => {
    if (!open) setQuery('')
  }, [open])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && t.closest('input, textarea, select, [contenteditable="true"]')) return
      if (e.key === 'Escape') {
        setOpen(false)
        return
      }
      const st = useStore.getState()
      if (st.drawingSettingsId) return
      const mod = e.ctrlKey || e.metaKey
      if (altPlot(e)) return
      const digit = /^(?:Digit|Numpad)([0-9])$/.exec(e.code)
      const n = digit ? Number(digit[1]) : 0

      if ((mod && e.key === '/') || (!mod && !e.altKey && (e.key === '/' || e.key === '?'))) {
        e.preventDefault()
        setOpen((v) => !v)
        return
      }
      if (mod && e.altKey && e.code === 'KeyS') {
        e.preventDefault()
        window.dispatchEvent(new Event('tradingplus:snapshot'))
        return
      }
      if (e.altKey && !mod && !e.shiftKey && e.code === 'KeyT') {
        e.preventDefault()
        st.setTool('trendline')
        return
      }
      if (e.altKey && !mod && !e.shiftKey && e.code === 'KeyM') {
        e.preventDefault()
        st.setMagnet(st.magnet === 'off' ? 'weak' : st.magnet === 'weak' ? 'strong' : 'off')
        return
      }
      if (e.altKey && !mod && n > 0) {
        e.preventDefault()
        const tool = st.favTools[n - 1]
        if (tool) st.setTool(tool)
        return
      }
      if (e.shiftKey && !mod && !e.altKey && e.code === 'KeyF') {
        e.preventDefault()
        const browserFs =
          !!document.fullscreenElement ||
          (window.innerWidth >= 768 &&
            window.innerWidth === window.screen.width &&
            window.innerHeight === window.screen.height)
        st.setAppFullscreen(!(st.appFullscreen ?? browserFs))
        return
      }
      if (!mod || e.altKey) return

      if (/^(?:Digit|Numpad)[0-9]$/.test(e.code) && !e.shiftKey) {
        e.preventDefault()
        for (const id of selection(st)) {
          const d = st.drawings.find((x) => x.id === id)
          if (!d) continue
          if (n === 0) {
            st.commitDrawing(id, {
              ...d,
              color: d.tool === 'fib' ? d.color : accentHex(),
              style: defaultStyleFor(d.tool)
            })
            continue
          }
          const tpl = st.drawingTemplates.filter((t) => t.tool === d.tool)[n - 1]
          if (tpl) {
            st.commitDrawing(id, {
              ...d,
              color: tpl.color,
              style: { ...defaultStyleFor(d.tool), ...structuredClone(tpl.style) }
            })
          }
        }
        return
      }

      const k = e.key.toLowerCase()
      if (k === 'y') {
        e.preventDefault()
        st.redo()
      } else if (k === 'a') {
        e.preventDefault()
        st.selectAllDrawings(e.shiftKey)
      } else if (k === 'l') {
        e.preventDefault()
        const ids = selection(st)
        if (ids.length > 0) st.toggleLockedMany(ids)
      } else if (e.key === 'Delete') {
        e.preventDefault()
        if (!e.shiftKey) st.removeUnlockedDrawings()
      } else if (e.key === 'Backspace') {
        e.preventDefault()
        st.clearAll()
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        const p = propsRef.current
        const favs = st.favIntervals.includes(p.timeframe)
          ? st.favIntervals
          : [...st.favIntervals, p.timeframe].sort((a, b) => a - b)
        const list = INTERVALS.filter((s) => favs.includes(s))
        const i = list.indexOf(p.timeframe)
        const next = list[i + (e.key === 'ArrowLeft' ? -1 : 1)]
        if (i !== -1 && next) p.onTimeframe(next)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (!open) return null

  const needle = query.trim().toLowerCase()
  const groups = GROUPS.map((g) => ({
    ...g,
    rows: g.rows.filter(
      (r) => !needle || (r.desc + ' ' + r.keys.join(' ')).toLowerCase().includes(needle)
    )
  })).filter((g) => g.rows.length > 0)

  return (
    <Modal
      title="Keyboard shortcuts"
      onClose={() => setOpen(false)}
      width="w-[46rem]"
      align="center"
      z="z-[var(--z-top)]"
      subtitle={
        <div className="flex items-center gap-2 py-3">
          <TextField
            autoFocus
            value={query}
            placeholder="Search shortcuts"
            onChange={(e) => setQuery(e.target.value)}
            className="min-w-0 flex-1"
          />
          <button
            type="button"
            onClick={() =>
              setFolded(
                GROUPS.every((g) => folded[g.title])
                  ? {}
                  : Object.fromEntries(GROUPS.map((g) => [g.title, true]))
              )
            }
            className={GHOST_BTN}
          >
            {GROUPS.every((g) => folded[g.title]) ? 'Expand all' : 'Collapse all'}
          </button>
        </div>
      }
    >
      {groups.length === 0 ? (
        <p className="py-6 text-center text-xs text-muted">
          No shortcuts match &quot;{query}&quot;
        </p>
      ) : (
        <div className="gap-x-8 sm:columns-2">
          {groups.map((g) => (
            <section
              key={g.title}
              className="mb-4 break-inside-avoid overflow-hidden rounded-lg border border-border"
            >
              <button
                type="button"
                aria-expanded={!folded[g.title] || !!needle}
                onClick={() => setFolded((f) => ({ ...f, [g.title]: !f[g.title] }))}
                className="flex w-full cursor-pointer items-center gap-2 bg-raised px-3 py-2 text-start text-xs font-semibold text-strong hover:bg-border"
              >
                <Icon name={GROUP_ICONS[g.title] ?? 'list'} size={14} className="text-fg2" />
                {g.title}
                <span className="ms-auto rounded-full bg-bg px-1.5 text-[10px] font-medium text-muted">
                  {g.rows.length}
                </span>
                <Icon
                  name="chevron-up"
                  size={12}
                  style={{ transform: folded[g.title] && !needle ? 'rotate(180deg)' : undefined }}
                />
              </button>
              {(!folded[g.title] || !!needle) && (
                <div className="divide-y divide-line px-3">
                  {g.rows.map((row, i) => (
                    <div key={i} className="flex items-center justify-between gap-3 py-2">
                      <span className="min-w-0 text-xs text-fg2">{row.desc}</span>
                      <Keys row={row} />
                    </div>
                  ))}
                </div>
              )}
            </section>
          ))}
        </div>
      )}
    </Modal>
  )
}

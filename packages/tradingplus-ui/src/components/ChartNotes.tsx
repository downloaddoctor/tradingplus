import { useEffect, useMemo, useRef, useState } from 'react'
import type { Bar, Viewport } from '@tradingplus/chart-engine'
import { chartTime, formatCrosshairTime, formatPrice } from '@tradingplus/chart-engine'
import { Icon } from './Icon'
import { getCrosshair } from '../chart/crosshairStore'
import { useStore } from '../state/store'
import { useNotes } from '../workspace/notesStore'
import type { ChartNote, NoteRef } from '../workspace/notesStore'
import { useOrders } from '../trading/tradingApi'
import { symKey } from '../trading/tradingApi'
import { wallLowerBound } from '../script/scriptIndicatorOverlays'

const NOTE_EVENT = 'tradingplus:note'

const TAGS = ['entry', 'exit', 'mistake', 'idea', 'news']
const TAG_COLOR: Record<string, string> = {
  entry: 'var(--color-up)',
  exit: 'var(--color-accent)',
  mistake: 'var(--color-down)',
  idea: 'var(--color-warn)',
  news: 'var(--color-fg2)'
}
const colorOf = (n: { tags: string[] }) => TAG_COLOR[n.tags[0]] ?? 'var(--color-warn)'
const rtOf = (b: Bar) => b.rt ?? b.time
const tfLabel = (tf: number) =>
  tf >= 86400 ? tf / 86400 + 'D' : tf >= 3600 ? tf / 3600 + 'h' : tf / 60 + 'm'
const num = (v: number) => String(Math.round(v * 10000) / 10000)

// last bar whose chart time is <= t
function barIdx(bars: Bar[], t: number): number {
  let lo = 0
  let hi = bars.length
  while (lo < hi) {
    const m = (lo + hi) >> 1
    if (bars[m].time <= t) lo = m + 1
    else hi = m
  }
  return Math.max(0, lo - 1)
}

/** Everything worth remembering about a bar: OHLC, the values of the visible indicators and the orders on it. */
function buildRefs(bars: Bar[], i: number, symbol: string): NoteRef[] {
  const b = bars[i]
  const refs: NoteRef[] = [
    {
      kind: 'ohlc',
      label: 'OHLC',
      value: [b.open, b.high, b.low, b.close].map(num).join(' / ')
    }
  ]
  const st = useStore.getState()
  for (const si of st.scriptIndicators ?? []) {
    if (si.hidden) continue
    const r = st.scriptIndResults[si.id]
    if (!r) continue
    const idx = i - wallLowerBound(bars, r.firstTime)
    if (idx < 0) continue
    for (const s of r.series) {
      const v = s.values[idx]
      if (typeof v === 'number' && Number.isFinite(v))
        refs.push({
          kind: 'indicator',
          label: (si.title || 'Script') + ' · ' + s.title,
          value: num(v)
        })
    }
  }
  const key = symKey(symbol.slice(symbol.indexOf(':') + 1))
  const t0 = rtOf(b)
  const t1 =
    i + 1 < bars.length
      ? rtOf(bars[i + 1])
      : t0 + (bars.length > 1 ? bars[1].time - bars[0].time : 60)
  for (const o of useOrders.getState().orders) {
    if (o.sym === key && o.time >= t0 && o.time < t1)
      refs.push({ kind: 'order', label: o.side, value: o.qty + ' @ ' + num(o.price) })
  }
  return refs
}

interface Draft {
  text: string
  tags: string[]
  refs: NoteRef[]
}

function NoteCard({
  head,
  value,
  onChange,
  onDone,
  onDelete,
  doneLabel
}: {
  head: string
  value: Draft
  onChange: (patch: Partial<Draft>) => void
  onDone: () => void
  onDelete?: () => void
  doneLabel: string
}) {
  const area = useRef<HTMLTextAreaElement>(null)
  useEffect(() => area.current?.focus(), [])
  return (
    <div
      className="pointer-events-auto absolute bottom-12 left-3 z-[var(--z-toolbar)] flex w-72 max-w-[calc(100%-1.5rem)] flex-col gap-2 rounded-lg bg-bg p-2.5 ring-1 ring-border shadow-lg"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-1.5 text-[11px] text-muted">
        <Icon name="notebook-pen" size={13} />
        <span className="min-w-0 flex-1 truncate">{head}</span>
        {onDelete && (
          <button
            type="button"
            title="Delete note"
            aria-label="Delete note"
            className="hover:text-down"
            onClick={onDelete}
          >
            <Icon name="trash-2" size={13} />
          </button>
        )}
      </div>
      <textarea
        ref={area}
        value={value.text}
        placeholder="Why here? (Ctrl+Enter saves, Esc closes)"
        onChange={(e) => onChange({ text: e.target.value })}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Escape') onDone()
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) onDone()
        }}
        className="min-h-16 w-full resize-y rounded-md border border-border bg-raised/40 px-2 py-1.5 text-xs text-fg outline-none focus:border-accent"
      />
      <div className="flex flex-wrap gap-1">
        {TAGS.map((t) => {
          const on = value.tags.includes(t)
          return (
            <button
              key={t}
              type="button"
              onClick={() =>
                onChange({ tags: on ? value.tags.filter((x) => x !== t) : [...value.tags, t] })
              }
              className="rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-border"
              style={on ? { background: TAG_COLOR[t], color: 'var(--color-bg)' } : undefined}
            >
              #{t}
            </button>
          )
        })}
      </div>
      {value.refs.length > 0 && (
        <div className="flex max-h-24 flex-wrap gap-1 overflow-auto scroll-area">
          {value.refs.map((r, i) => (
            <span
              key={i}
              className="flex items-center gap-1 rounded-md bg-raised px-1.5 py-0.5 text-[10px] text-fg2"
              title={r.kind}
            >
              <span className="font-semibold">{r.label}</span>
              <span className="font-mono">{r.value}</span>
              <button
                type="button"
                aria-label={'Remove ' + r.label}
                className="hover:text-down"
                onClick={() => onChange({ refs: value.refs.filter((_, j) => j !== i) })}
              >
                <Icon name="x" size={9} />
              </button>
            </span>
          ))}
        </div>
      )}
      <button
        type="button"
        onClick={onDone}
        className="h-7 rounded-md bg-accent text-xs font-semibold text-on-accent hover:brightness-110"
      >
        {doneLabel}
      </button>
    </div>
  )
}

/**
 * Chart notes: the crosshair menu (right click) pins a note at the crosshair, or at the replay cursor while a
 * replay runs. It auto-attaches the bar's OHLC, visible indicator values and orders, and shows again in replay
 * when the cursor reaches it.
 */
export function ChartNotes({
  bars,
  viewport,
  symbol,
  tf
}: {
  bars: Bar[]
  viewport: Viewport
  symbol: string
  tf: number
}) {
  const all = useNotes((s) => s.notes)
  const add = useNotes((s) => s.add)
  const update = useNotes((s) => s.update)
  const remove = useNotes((s) => s.remove)
  const replay = useStore((s) => s.replay)
  const [draft, setDraft] = useState<(Draft & { time: number; at?: number; price: number }) | null>(
    null
  )
  const [sel, setSel] = useState<string | null>(null)
  const ref = useRef({ bars, symbol, tf })
  ref.current = { bars, symbol, tf }

  const start = (time?: number, price?: number) => {
    const { bars: bs, symbol: sym } = ref.current
    if (bs.length === 0) return
    const st = useStore.getState()
    const rep = st.replay.active
    const c = getCrosshair()
    const t = time ?? (rep ? st.replay.time : (c?.time ?? bs[bs.length - 1].time))
    const i = barIdx(bs, t)
    // a running replay pauses while the note is written
    if (rep && st.replay.playing) st.setReplay({ playing: false })
    setSel(null)
    setDraft({
      text: '',
      tags: [],
      time: rtOf(bs[i]),
      at: rep ? st.replay.time : undefined,
      price: price ?? c?.price ?? bs[i].close,
      refs: buildRefs(bs, i, sym)
    })
  }
  const startRef = useRef(start)
  startRef.current = start

  useEffect(() => {
    const onEvt = (e: Event) => {
      const d = (e as CustomEvent<{ time?: number; price?: number } | undefined>).detail
      startRef.current(d?.time, d?.price)
    }
    window.addEventListener(NOTE_EVENT, onEvt)
    return () => window.removeEventListener(NOTE_EVENT, onEvt)
  }, [])

  useEffect(() => {
    setDraft(null)
    setSel(null)
  }, [symbol])

  const visible = useMemo(
    () =>
      all.filter(
        (n) => n.sym === symbol && (!replay.active || (n.at ?? chartTime(n.time)) <= replay.time)
      ),
    [all, symbol, replay.active, replay.time]
  )

  const spanX = viewport.right - viewport.left || 1
  const spanY = viewport.top - viewport.bottom || 1
  const pos = (n: { time: number; price: number }) => ({
    x: ((chartTime(n.time) - viewport.left) / spanX) * 100,
    y: (1 - (n.price - viewport.bottom) / spanY) * 100
  })
  const selNote = sel ? all.find((n) => n.id === sel) : undefined

  const save = () => {
    if (!draft) return
    if (draft.text.trim() || draft.tags.length)
      add({
        sym: symbol,
        tf: tfLabel(tf),
        time: draft.time,
        at: draft.at,
        price: draft.price,
        text: draft.text.trim(),
        tags: draft.tags,
        refs: draft.refs
      })
    setDraft(null)
  }

  const head = (n: { time: number; price: number; at?: number }) =>
    formatCrosshairTime(n.at ?? chartTime(n.time), 0) + ' · ' + formatPrice(n.price)

  return (
    <div className="pointer-events-none absolute inset-y-0 left-0 right-[var(--price-w)] z-[var(--z-overlay)] overflow-hidden">
      {visible.map((n: ChartNote) => {
        const p = pos(n)
        if (p.x < -2 || p.x > 102 || p.y < -2 || p.y > 102) return null
        const c = colorOf(n)
        return (
          <button
            key={n.id}
            type="button"
            title={n.text || n.tags.map((t) => '#' + t).join(' ')}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => {
              setDraft(null)
              setSel(sel === n.id ? null : n.id)
            }}
            className="pointer-events-auto absolute flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 rounded-full bg-bg/90 py-0.5 pe-2 ps-0.5 text-[10px] font-semibold text-fg ring-1 hover:brightness-125"
            style={{
              left: p.x + '%',
              top: p.y + '%',
              boxShadow: sel === n.id ? '0 0 0 2px ' + c : undefined,
              ['--tw-ring-color' as string]: c
            }}
          >
            <span
              className="flex h-4 w-4 items-center justify-center rounded-full"
              style={{ background: c, color: 'var(--color-bg)' }}
            >
              <Icon name="notebook-pen" size={10} />
            </span>
            <span className="max-w-28 truncate">{n.text.split('\n')[0] || '#' + n.tags[0]}</span>
          </button>
        )
      })}
      {draft && (
        <NoteCard
          head={'New note · ' + head(draft)}
          value={draft}
          onChange={(patch) => setDraft((d) => (d ? { ...d, ...patch } : d))}
          onDone={save}
          doneLabel="Save note"
        />
      )}
      {!draft && selNote && (
        <NoteCard
          head={head(selNote)}
          value={selNote}
          onChange={(patch) => update(selNote.id, patch)}
          onDone={() => setSel(null)}
          onDelete={() => {
            remove(selNote.id)
            setSel(null)
          }}
          doneLabel="Done"
        />
      )}
    </div>
  )
}

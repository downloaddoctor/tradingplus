import { useMemo, useState } from 'react'
import { Icon } from './Icon'
import { JournalEditor } from './JournalEditor'
import {
  STATUSES,
  blank,
  captureChart,
  effectiveOutcome,
  metricsOf,
  useJournal
} from '../workspace/journalStore'
import type { JournalKind } from '../workspace/journalStore'
import { muted, field, iconBtn, chip, KINDS, outColor, when, fmtR } from './journalUi'

/** Trade journal and strategy-building journal: structured notes with chart screenshots, stored on this device. */
export function JournalPanel({ symbol, tf }: { symbol: string; tf: string }) {
  const entries = useJournal((s) => s.entries)
  const add = useJournal((s) => s.add)
  const update = useJournal((s) => s.update)
  const [kind, setKind] = useState<JournalKind>('trade')
  const [open, setOpen] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [tagF, setTagF] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const ofKind = useMemo(() => entries.filter((e) => e.kind === kind), [entries, kind])
  const tags = useMemo(() => [...new Set(ofKind.flatMap((e) => e.tags))].sort(), [ofKind])
  const needle = q.trim().toLowerCase()
  const list = ofKind
    .filter(
      (e) =>
        (!tagF || e.tags.includes(tagF)) &&
        (!needle ||
          (e.title + ' ' + e.text + ' ' + e.symbol + ' ' + e.tags.join(' '))
            .toLowerCase()
            .includes(needle))
    )
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated - a.updated)

  // results of the trade entries that have an outcome
  const stats = useMemo(() => {
    let wins = 0
    let decided = 0
    let totalR = 0
    let rN = 0
    for (const e of ofKind) {
      const o = effectiveOutcome(e)
      if (o) {
        decided++
        if (o === 'win') wins++
      }
      const { r } = metricsOf(e.fields)
      if (r !== null) {
        totalR += r
        rN++
      }
    }
    return {
      decided,
      rate: decided ? (wins / decided) * 100 : 0,
      totalR,
      avgR: rN ? totalR / rN : 0,
      rN
    }
  }, [ofKind])

  const create = () => setOpen(add(blank(kind, symbol, tf)))
  const quick = async () => {
    setBusy(true)
    setError('')
    try {
      const url = await captureChart()
      setOpen(add({ ...blank(kind, symbol, tf), shots: [{ url, caption: '' }] }))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const exportMd = () => {
    const out = ofKind
      .map((e) => {
        const head = [e.symbol + ' ' + e.tf, when(e.time), e.tags.map((t) => '#' + t).join(' ')]
        const f = Object.entries(e.fields)
          .filter(([, v]) => v)
          .map(([k, v]) => k + ': ' + v)
        return [
          '# ' + (e.title || 'Untitled'),
          head.filter(Boolean).join(' · '),
          f.join(' · '),
          e.text,
          ...e.shots.map((s) => '![' + s.caption + '](' + s.url + ')')
        ]
          .filter(Boolean)
          .join('\n\n')
      })
      .join('\n\n---\n\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([out], { type: 'text/markdown' }))
    a.download = 'journal-' + kind + 's.md'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  const tabCls = (k: JournalKind) =>
    'flex flex-1 items-center justify-center gap-1 border-b-2 px-1.5 py-2 text-[11px] font-semibold ' +
    (kind === k ? 'border-accent text-strong' : 'border-transparent hover:text-fg ' + muted)

  return (
    <aside className="flex min-h-0 w-full flex-1 flex-col bg-bg">
      <div className="flex items-center gap-1 px-3 pb-1 pt-2.5">
        <span className={'me-auto text-[11px] font-semibold uppercase tracking-wide ' + muted}>
          Journal
        </span>
        <button
          type="button"
          title="Export as Markdown"
          aria-label="Export as Markdown"
          disabled={ofKind.length === 0}
          onClick={exportMd}
          className={iconBtn + ' disabled:opacity-40'}
        >
          <Icon name="download" size={13} />
        </button>
        <button
          type="button"
          title="New note with a screenshot of the chart"
          aria-label="New note with screenshot"
          disabled={busy}
          onClick={() => void quick()}
          className={iconBtn + ' disabled:opacity-40'}
        >
          <Icon name="camera" size={13} />
        </button>
        <button
          type="button"
          onClick={create}
          className="flex items-center gap-1 rounded-md bg-accent px-2 py-1 text-[11px] text-on-accent hover:brightness-125"
        >
          <Icon name="plus" size={12} />
          New
        </button>
      </div>
      {open ? (
        <JournalEditor key={open} id={open} onBack={() => setOpen(null)} />
      ) : (
        <>
          <div className="flex border-b border-border" role="tablist">
            {KINDS.map(([k, label]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={kind === k}
                className={tabCls(k)}
                onClick={() => {
                  setKind(k)
                  setTagF(null)
                }}
              >
                {label}
                <span className="rounded-full bg-raised px-1.5 text-[10px] font-medium text-fg2">
                  {entries.filter((e) => e.kind === k).length}
                </span>
              </button>
            ))}
          </div>
          {kind === 'trade' && stats.decided + stats.rN > 0 && (
            <div className="grid grid-cols-3 gap-2 border-b border-border px-3 py-2">
              <div>
                <div className={'text-[10px] ' + muted}>Win rate</div>
                <div className="font-mono text-xs font-semibold">
                  {stats.decided ? stats.rate.toFixed(0) + '%' : '-'}
                </div>
              </div>
              <div>
                <div className={'text-[10px] ' + muted}>Total R</div>
                <div
                  className={
                    'font-mono text-xs font-semibold ' +
                    (stats.totalR >= 0 ? 'text-up' : 'text-down')
                  }
                >
                  {stats.rN ? fmtR(stats.totalR) : '-'}
                </div>
              </div>
              <div>
                <div className={'text-[10px] ' + muted}>Avg R</div>
                <div className="font-mono text-xs font-semibold">
                  {stats.rN ? fmtR(stats.avgR) : '-'}
                </div>
              </div>
            </div>
          )}
          <div className="p-2 pb-0">
            <input
              className={field}
              placeholder="Search notes, symbols, tags"
              aria-label="Search notes"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          {tags.length > 0 && (
            <div className="flex flex-wrap gap-1 px-2 pt-2">
              {tags.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTagF(tagF === t ? null : t)}
                  className={chip + (tagF === t ? ' !bg-accent !text-on-accent' : '')}
                >
                  #{t}
                </button>
              ))}
            </div>
          )}
          {error && <p className="px-3 pt-2 text-xs text-down">{error}</p>}
          <div className="flex flex-1 flex-col gap-1.5 overflow-auto p-2 scroll-area">
            {list.length === 0 && (
              <p className={'px-4 py-8 text-center text-xs leading-relaxed ' + muted}>
                {kind === 'trade'
                  ? 'No trade notes yet. Press New for a template, or the camera to start from a chart screenshot.'
                  : 'No strategy notes yet. Press New to log an idea, a test or a result.'}
              </p>
            )}
            {list.map((e) => {
              const o = effectiveOutcome(e)
              const { r } = metricsOf(e.fields)
              return (
                <div
                  key={e.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setOpen(e.id)}
                  onKeyDown={(k) => k.key === 'Enter' && setOpen(e.id)}
                  className="flex cursor-pointer gap-2 rounded-lg border border-border bg-raised/40 p-2 text-start hover:border-border2"
                  style={
                    e.kind === 'trade' && o
                      ? { borderInlineStartColor: outColor(o), borderInlineStartWidth: 3 }
                      : undefined
                  }
                >
                  {e.shots[0] && (
                    <img
                      src={e.shots[0].url}
                      alt=""
                      className="h-12 w-16 shrink-0 rounded object-cover"
                    />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1">
                      <span className="min-w-0 flex-1 truncate text-xs font-semibold text-strong">
                        {e.title || 'Untitled'}
                      </span>
                      {e.kind === 'trade' && r !== null && (
                        <span
                          className={
                            'shrink-0 font-mono text-[11px] font-semibold ' +
                            (r >= 0 ? 'text-up' : 'text-down')
                          }
                        >
                          {fmtR(r)}
                        </span>
                      )}
                      {e.kind === 'strategy' && (
                        <span className={chip + ' shrink-0'}>{e.fields.status ?? STATUSES[0]}</span>
                      )}
                      <button
                        type="button"
                        title={e.pinned ? 'Unpin' : 'Pin to top'}
                        aria-label="Pin"
                        className={
                          'shrink-0 ' + (e.pinned ? 'text-accent' : 'opacity-40 hover:opacity-100')
                        }
                        onClick={(ev) => {
                          ev.stopPropagation()
                          update(e.id, { pinned: !e.pinned })
                        }}
                      >
                        <Icon name="star" size={12} fill={e.pinned ? 'currentColor' : 'none'} />
                      </button>
                    </span>
                    <span className={'block truncate text-[11px] ' + muted}>
                      {e.text
                        .split('\n')
                        .find((l) => l.trim() && !l.startsWith('#'))
                        ?.replace(/^[-*] (\[.\] )?/, '') || 'No text'}
                    </span>
                    <span className={'block truncate text-[10px] ' + muted}>
                      {e.symbol} {e.tf} · {when(e.updated)}
                      {e.shots.length > 0 ? ' · ' + e.shots.length + ' img' : ''}
                      {e.tags.length > 0 ? ' · ' + e.tags.map((t) => '#' + t).join(' ') : ''}
                    </span>
                  </span>
                </div>
              )
            })}
          </div>
        </>
      )}
    </aside>
  )
}

import { useEffect, useRef, useState } from 'react'
import type { ClipboardEvent, DragEvent } from 'react'
import { Icon } from './Icon'
import {
  STATUSES,
  captureChart,
  effectiveOutcome,
  metricsOf,
  shrinkImage,
  useJournal
} from '../workspace/journalStore'
import type { JournalEntry } from '../workspace/journalStore'
import {
  muted,
  field,
  area as areaCls2,
  iconBtn,
  tool,
  chip,
  OUTCOMES,
  when,
  fmtR,
  readFile,
  Md,
  Num
} from './journalUi'

/** One journal entry: fields, tags, text and screenshots. */
export function JournalEditor({ id, onBack }: { id: string; onBack: () => void }) {
  const entry = useJournal((s) => s.entries.find((e) => e.id === id))
  const update = useJournal((s) => s.update)
  const remove = useJournal((s) => s.remove)
  const [title, setTitle] = useState(entry?.title ?? '')
  const [text, setText] = useState(entry?.text ?? '')
  const [preview, setPreview] = useState(false)
  const [tag, setTag] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [zoom, setZoom] = useState<number | null>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const latest = useRef({ title, text })
  latest.current = { title, text }

  const flush = () => {
    const cur = useJournal.getState().entries.find((e) => e.id === id)
    const { title: t, text: x } = latest.current
    if (cur && (cur.title !== t || cur.text !== x)) update(id, { title: t, text: x })
  }
  // typing is saved shortly after the last key, and once more when the editor closes
  useEffect(() => {
    const t = setTimeout(flush, 500)
    return () => clearTimeout(t)
  }, [title, text])
  useEffect(() => flush, [])
  useEffect(() => {
    if (zoom === null) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setZoom(null)
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [zoom])

  if (!entry) return null
  const set = (patch: Partial<JournalEntry>) => update(id, patch)
  const setField = (k: string, v: string) => set({ fields: { ...entry.fields, [k]: v } })
  const addShots = (urls: string[]) => {
    const cur = useJournal.getState().entries.find((e) => e.id === id)
    update(id, {
      shots: [...(cur?.shots ?? []), ...urls.map((url) => ({ url, caption: '' }))]
    })
  }
  const addFiles = async (files: File[]) => {
    try {
      const imgs = files.filter((f) => f.type.startsWith('image/'))
      addShots(await Promise.all(imgs.map(async (f) => shrinkImage(await readFile(f)))))
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const shoot = async () => {
    setBusy(true)
    setError('')
    try {
      addShots([await captureChart()])
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const paste = (e: ClipboardEvent) => {
    const files = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'))
    if (!files.length) return
    e.preventDefault()
    void addFiles(files)
  }
  const drop = (e: DragEvent) => {
    const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'))
    if (!files.length) return
    e.preventDefault()
    void addFiles(files)
  }

  const edit = (fn: (v: string, a: number, b: number) => [string, number, number]) => {
    const el = area.current
    if (!el) return
    const [next, a, b] = fn(text, el.selectionStart, el.selectionEnd)
    setText(next)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(a, b)
    })
  }
  const wrap = (m: string) =>
    edit((v, a, b) => [
      v.slice(0, a) + m + v.slice(a, b) + m + v.slice(b),
      a + m.length,
      b + m.length
    ])
  const prefix = (p: string) =>
    edit((v, a, b) => {
      const s = a === 0 ? 0 : v.lastIndexOf('\n', a - 1) + 1
      return [v.slice(0, s) + p + v.slice(s), a + p.length, b + p.length]
    })
  const toggleLine = (i: number) => {
    const lines = text.split('\n')
    lines[i] = /^- \[x\]/i.test(lines[i])
      ? lines[i].replace(/^- \[x\]/i, '- [ ]')
      : lines[i].replace(/^- \[ \]/, '- [x]')
    setText(lines.join('\n'))
  }
  const addTag = () => {
    const t = tag.trim().replace(/^#/, '').toLowerCase()
    setTag('')
    if (t && !entry.tags.includes(t)) set({ tags: [...entry.tags, t] })
  }

  const m = metricsOf(entry.fields)
  const oc = effectiveOutcome(entry)

  return (
    <div
      className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto p-2 scroll-area"
      onPaste={paste}
      onDragOver={(e) => e.preventDefault()}
      onDrop={drop}
    >
      <div className="flex items-center gap-1">
        <button type="button" onClick={onBack} className={iconBtn} title="Back" aria-label="Back">
          <Icon name="chevron-left" size={14} />
        </button>
        <span className={'min-w-0 flex-1 truncate text-[10px] ' + muted}>
          {entry.symbol} {entry.tf} · {when(entry.time)}
        </span>
        <button
          type="button"
          title={entry.pinned ? 'Unpin' : 'Pin to top'}
          aria-label="Pin"
          className={iconBtn + (entry.pinned ? ' !text-accent' : '')}
          onClick={() => set({ pinned: !entry.pinned })}
        >
          <Icon name="star" size={13} fill={entry.pinned ? 'currentColor' : 'none'} />
        </button>
        <button
          type="button"
          title="Delete entry"
          aria-label="Delete entry"
          className={iconBtn + ' hover:!text-down'}
          onClick={() => {
            remove(id)
            onBack()
          }}
        >
          <Icon name="trash-2" size={13} />
        </button>
      </div>

      <input
        className={field + ' text-sm font-semibold'}
        placeholder="Title"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />

      {entry.kind === 'trade' ? (
        <div className="rounded-lg border border-border p-2">
          <div className="mb-2 flex gap-1.5">
            {(['long', 'short'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setField('side', s)}
                className={
                  'h-7 flex-1 rounded-md border text-xs font-semibold ' +
                  ((entry.fields.side ?? 'long') === s
                    ? 'border-transparent bg-accent text-on-accent'
                    : 'border-border hover:text-strong ' + muted)
                }
              >
                {s === 'long' ? 'Long' : 'Short'}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            <Num
              label="Entry"
              value={entry.fields.entry ?? ''}
              onChange={(v) => setField('entry', v)}
            />
            <Num
              label="Stop"
              value={entry.fields.stop ?? ''}
              onChange={(v) => setField('stop', v)}
            />
            <Num
              label="Target"
              value={entry.fields.target ?? ''}
              onChange={(v) => setField('target', v)}
            />
            <Num
              label="Exit"
              value={entry.fields.exit ?? ''}
              onChange={(v) => setField('exit', v)}
            />
          </div>
          <div className="mt-2 flex items-center gap-2 text-[11px]">
            <span className={muted}>Plan {m.rr === null ? '-' : '1 : ' + m.rr.toFixed(2)}</span>
            <span
              className={
                'ms-auto font-mono font-semibold ' +
                (m.r === null ? '' : m.r >= 0 ? 'text-up' : 'text-down')
              }
            >
              {m.r === null ? '' : fmtR(m.r)}
            </span>
          </div>
          <div className="mt-2 flex gap-1.5">
            {OUTCOMES.map(([o, label, color]) => (
              <button
                key={o}
                type="button"
                onClick={() => set({ outcome: entry.outcome === o ? '' : o })}
                className="h-6 flex-1 rounded-md border text-[11px] font-semibold"
                style={{
                  borderColor: oc === o ? color : 'var(--color-border)',
                  color: oc === o ? color : undefined
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {STATUSES.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setField('status', s)}
              className={
                'h-6 rounded-full px-2.5 text-[11px] font-semibold ' +
                ((entry.fields.status ?? STATUSES[0]) === s
                  ? 'bg-accent text-on-accent'
                  : 'bg-raised hover:text-strong ' + muted)
              }
            >
              {s}
            </button>
          ))}
        </div>
      )}

      <div className="flex items-center gap-0.5">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            title={n + ' of 5'}
            aria-label={'Rate ' + n}
            onClick={() => set({ rating: entry.rating === n ? 0 : n })}
            className={iconBtn + (n <= entry.rating ? ' !text-warn' : '')}
          >
            <Icon name="star" size={14} fill={n <= entry.rating ? 'currentColor' : 'none'} />
          </button>
        ))}
        <span className={'ms-1 text-[10px] ' + muted}>
          {entry.kind === 'trade' ? 'Execution quality' : 'Confidence'}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {entry.tags.map((t) => (
          <span key={t} className={chip}>
            #{t}
            <button
              type="button"
              aria-label={'Remove tag ' + t}
              className="hover:text-down"
              onClick={() => set({ tags: entry.tags.filter((x) => x !== t) })}
            >
              <Icon name="x" size={10} />
            </button>
          </span>
        ))}
        <input
          className="min-w-20 flex-1 bg-transparent text-[11px] text-fg outline-none placeholder:text-muted"
          placeholder="Add tag, press Enter"
          value={tag}
          onChange={(e) => setTag(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault()
              addTag()
            }
          }}
          onBlur={addTag}
        />
      </div>

      <div className="flex items-center gap-0.5 border-b border-border pb-1">
        {!preview && (
          <>
            <button type="button" title="Bold" className={tool} onClick={() => wrap('**')}>
              B
            </button>
            <button type="button" title="Heading" className={tool} onClick={() => prefix('## ')}>
              H
            </button>
            <button type="button" title="Bullet" className={tool} onClick={() => prefix('- ')}>
              •
            </button>
            <button
              type="button"
              title="Checklist"
              className={tool}
              onClick={() => prefix('- [ ] ')}
            >
              ☐
            </button>
          </>
        )}
        <button
          type="button"
          title={preview ? 'Edit' : 'Preview'}
          aria-label={preview ? 'Edit' : 'Preview'}
          className={iconBtn + ' ms-auto'}
          onClick={() => setPreview((v) => !v)}
        >
          <Icon name={preview ? 'pencil' : 'eye'} size={13} />
        </button>
      </div>
      {preview ? (
        <div className="min-h-40">
          <Md text={text} onToggle={toggleLine} />
        </div>
      ) : (
        <textarea
          ref={area}
          className={areaCls2 + ' min-h-48 flex-1 resize-y font-mono leading-relaxed'}
          placeholder="Write here. Use the toolbar for headings, bullets and checklists."
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      )}

      <button
        type="button"
        disabled={busy}
        onClick={() => void shoot()}
        className="flex h-8 items-center justify-center gap-1.5 rounded-md bg-accent text-xs font-semibold text-on-accent hover:brightness-110 disabled:opacity-50"
      >
        <Icon name="camera" size={14} />
        {busy ? 'Capturing...' : 'Capture chart'}
      </button>
      <p className={'text-[10px] ' + muted}>You can also paste or drop images here.</p>
      {error && <p className="text-xs text-down">{error}</p>}
      <div className="flex flex-col gap-2">
        {entry.shots.map((s, i) => (
          <div key={i} className="group relative overflow-hidden rounded-md border border-border">
            <img
              src={s.url}
              alt={s.caption || 'Screenshot ' + (i + 1)}
              className="max-h-40 w-full cursor-zoom-in object-cover"
              onClick={() => setZoom(i)}
            />
            <input
              className="w-full border-t border-border bg-transparent px-2 py-1 text-[11px] text-fg outline-none placeholder:text-muted"
              placeholder="Caption"
              value={s.caption}
              onChange={(e) =>
                set({
                  shots: entry.shots.map((x, j) =>
                    j === i ? { ...x, caption: e.target.value } : x
                  )
                })
              }
            />
            <button
              type="button"
              title="Remove screenshot"
              aria-label="Remove screenshot"
              onClick={() => set({ shots: entry.shots.filter((_, j) => j !== i) })}
              className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-bg/80 text-fg opacity-0 hover:text-down group-hover:opacity-100 max-md:opacity-100"
            >
              <Icon name="trash-2" size={12} />
            </button>
          </div>
        ))}
      </div>
      {zoom !== null && entry.shots[zoom] && (
        <div
          className="fixed inset-0 z-[var(--z-modal-high)] flex flex-col items-center justify-center gap-2 op-scrim p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setZoom(null)
          }}
        >
          <img
            src={entry.shots[zoom].url}
            alt={entry.shots[zoom].caption || 'Screenshot'}
            className="max-h-[85vh] max-w-full rounded-md"
          />
          {entry.shots[zoom].caption && (
            <span className="text-xs text-white">{entry.shots[zoom].caption}</span>
          )}
        </div>
      )}
    </div>
  )
}

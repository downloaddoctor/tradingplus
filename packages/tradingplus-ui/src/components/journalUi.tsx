import type { ReactNode } from 'react'
import { areaCls, fieldFull } from './Field'
import type { JournalKind, Outcome } from '../workspace/journalStore'

// Shared class strings, constants, formatters and small views of the journal panel (JournalPanel.tsx).
export const muted = 'text-muted'
export const field = fieldFull(true)
export const area = areaCls(true) + ' w-full'
export const iconBtn = 'icon-btn h-6 w-6 shrink-0 hover:text-strong ' + muted
export const tool =
  'flex h-6 min-w-6 items-center justify-center rounded px-1.5 text-xs font-semibold hover:bg-border hover:text-strong ' +
  muted
export const chip =
  'flex items-center gap-1 rounded-full bg-raised px-2 py-0.5 text-[10px] font-medium text-fg2'

export const KINDS: [JournalKind, string][] = [
  ['trade', 'Trades'],
  ['strategy', 'Strategies']
]
export const OUTCOMES: [Outcome, string, string][] = [
  ['win', 'Win', 'var(--color-up)'],
  ['loss', 'Loss', 'var(--color-down)'],
  ['be', 'BE', 'var(--color-muted)']
]
export const outColor = (o: Outcome) =>
  OUTCOMES.find((x) => x[0] === o)?.[2] ?? 'var(--color-border)'

export { fmtDateTime as when } from '../trading/format'
export const fmtR = (r: number) => (r >= 0 ? '+' : '-') + Math.abs(r).toFixed(2) + 'R'

export const readFile = (f: File) =>
  new Promise<string>((ok, bad) => {
    const r = new FileReader()
    r.onload = () => ok(String(r.result))
    r.onerror = () => bad(new Error('File could not be read'))
    r.readAsDataURL(f)
  })

function inline(s: string): ReactNode[] {
  return s
    .split(/(\*\*[^*]+\*\*)/)
    .map((p, i) =>
      p.startsWith('**') && p.endsWith('**') && p.length > 4 ? (
        <strong key={i}>{p.slice(2, -2)}</strong>
      ) : (
        p
      )
    )
}

/** Small markdown view: headings, bullets, checklists (clickable) and bold. */
export function Md({ text, onToggle }: { text: string; onToggle: (line: number) => void }) {
  return (
    <div className="flex flex-col gap-1 text-xs leading-relaxed text-fg">
      {text.split('\n').map((l, i) => {
        const h = /^(#{1,3}) (.*)/.exec(l)
        if (h)
          return (
            <div
              key={i}
              className={
                'font-semibold text-strong ' +
                (h[1].length === 1 ? 'text-sm' : 'mt-1 text-xs uppercase tracking-wide')
              }
            >
              {inline(h[2])}
            </div>
          )
        const c = /^- \[( |x)\] ?(.*)/i.exec(l)
        if (c) {
          const done = c[1].toLowerCase() === 'x'
          return (
            <label key={i} className="flex cursor-pointer items-start gap-1.5">
              <input
                type="checkbox"
                checked={done}
                onChange={() => onToggle(i)}
                className="mt-0.5 accent-accent"
              />
              <span className={done ? 'line-through ' + muted : ''}>{inline(c[2])}</span>
            </label>
          )
        }
        const b = /^[-*] (.*)/.exec(l)
        if (b)
          return (
            <div key={i} className="flex gap-1.5">
              <span className={muted}>•</span>
              <span>{inline(b[1])}</span>
            </div>
          )
        return l.trim() === '' ? <div key={i} className="h-1" /> : <p key={i}>{inline(l)}</p>
      })}
    </div>
  )
}

export function Num({
  label,
  value,
  onChange
}: {
  label: string
  value: string
  onChange: (v: string) => void
}) {
  return (
    <label className="min-w-0">
      <span className={'mb-0.5 block text-[10px] ' + muted}>{label}</span>
      <input
        className={field + ' font-mono'}
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  )
}

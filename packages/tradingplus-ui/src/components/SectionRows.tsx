import { INDICATOR_LABELS } from '../state/store'
import type { Drawing, IndicatorConfig, ScriptIndicator } from '../state/types'
import type { Chip } from '../sync/templateTransfer'
import { Icon } from './Icon'
import { TOOL_ICONS, TOOL_LABELS } from './toolMeta'

export interface Row<K extends string = string> {
  key: K
  label: string
  detail?: string
  icon?: string
  chips?: Chip[]
}

// icon per template section, used when a row does not bring its own
const KEY_ICONS: Record<string, string> = {
  layouts: 'layout-dashboard',
  scripts: 'terminal',
  drawingTemplates: 'pencil',
  watchlist: 'list',
  appearance: 'palette',
  toolbar: 'heart',
  drawings: 'pencil',
  indicators: 'trending-up'
}

function ChipPill({ chip }: { chip: Chip }) {
  return (
    <span
      title={chip.title}
      className="flex h-6 items-center gap-1 rounded-full bg-bg px-2 text-[11px] font-semibold text-fg"
    >
      <Icon name={chip.icon} size={13} className="shrink-0 text-accent" />
      <span className="max-w-32 truncate">{chip.text}</span>
    </span>
  )
}

/** Icon tile + title + icon chips per row; with `onToggle` each row gets a checkbox. Shared by the template dialog and the delete-layout confirm. */
export function SectionRows<K extends string>({
  rows,
  picked,
  onToggle
}: {
  rows: Row<K>[]
  picked?: Set<K>
  onToggle?: (key: K) => void
}) {
  return (
    <div className="flex flex-col gap-1">
      {rows.map((r) => {
        const on = !onToggle || (picked?.has(r.key) ?? false)
        return (
          <label
            key={r.key}
            className={
              'flex items-center gap-3 rounded-lg bg-hover2 px-3 py-2.5 transition-opacity ' +
              (onToggle ? 'cursor-pointer hover:bg-border ' : '') +
              (on ? '' : 'opacity-50')
            }
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-bg text-accent">
              <Icon name={r.icon ?? KEY_ICONS[r.key] ?? 'folder-open'} size={20} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-strong">{r.label}</span>
              {r.chips && r.chips.length > 0 ? (
                <span className="mt-1.5 flex flex-wrap gap-1.5">
                  {r.chips.map((c, i) => (
                    <ChipPill key={i} chip={c} />
                  ))}
                </span>
              ) : (
                r.detail && (
                  <span className="block truncate text-[11px] text-muted">{r.detail}</span>
                )
              )}
            </span>
            {onToggle && (
              <input
                type="checkbox"
                checked={picked?.has(r.key) ?? false}
                onChange={() => onToggle(r.key)}
                className="op-check"
              />
            )}
          </label>
        )
      })}
    </div>
  )
}

/** What a layout holds, as icon rows. Empty array = empty layout. */
export function layoutRows(
  drawings: Record<string, Drawing[]>,
  inds: IndicatorConfig[],
  scripts: ScriptIndicator[]
): Row[] {
  const out: Row[] = []
  const all = Object.values(drawings).flat()
  if (all.length > 0) {
    const m = new Map<string, number>()
    for (const d of all) m.set(d.tool, (m.get(d.tool) ?? 0) + 1)
    const symbols = Object.values(drawings).filter((d) => d.length > 0).length
    out.push({
      key: 'drawings',
      label: 'Drawings',
      chips: [
        { icon: 'list', text: String(symbols), title: symbols + ' symbols' },
        ...[...m].map(([tool, n]) => ({
          icon: TOOL_ICONS[tool as Drawing['tool']] ?? 'pencil',
          text: String(n),
          title: n + ' x ' + (TOOL_LABELS[tool as Drawing['tool']] ?? tool)
        }))
      ]
    })
  }
  if (inds.length > 0) {
    out.push({
      key: 'indicators',
      label: 'Indicators',
      chips: inds.map((i) => {
        const params = Object.values(i.params).join(', ')
        return {
          icon: 'trending-up',
          text: INDICATOR_LABELS[i.type] + (params ? ' ' + params : ''),
          title: INDICATOR_LABELS[i.type]
        }
      })
    })
  }
  if (scripts.length > 0) {
    out.push({
      key: 'scripts',
      label: 'Script indicators',
      icon: 'terminal',
      chips: scripts.map((i) => ({ icon: 'terminal', text: i.title, title: i.title }))
    })
  }
  return out
}

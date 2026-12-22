import { DateField, fieldCls } from './Field'
import { Modal } from './Modal'
import type { InputDef } from '@tradingplus/lang'
import { useStore } from '../state/store'
import { ColorPopover } from './ColorPopover'
import { Dropdown } from './Dropdown'

interface InputsDialogProps {
  title: string
  onClose: () => void
  indId?: string
}

type Row = InputDef[]

/** Groups inputs by `group=` (first-seen order) and rows by `inline=`. */
function layout(defs: InputDef[]): Array<{ group: string; rows: Row[] }> {
  const groups: Array<{ group: string; rows: Row[]; inlines: Map<string, Row> }> = []
  for (const d of defs) {
    const gname = d.group ?? ''
    let g = groups.find((x) => x.group === gname)
    if (!g) {
      g = { group: gname, rows: [], inlines: new Map() }
      groups.push(g)
    }
    const key = d.inline ?? ''
    if (key) {
      let row = g.inlines.get(key)
      if (!row) {
        row = []
        g.inlines.set(key, row)
        g.rows.push(row)
      }
      row.push(d)
    } else {
      g.rows.push([d])
    }
  }
  return groups.map(({ group, rows }) => ({ group, rows }))
}

const fieldClass = 'w-[100px] ' + fieldCls()

export function InputsDialog({ title, onClose, indId }: InputsDialogProps) {
  const consoleDefs = useStore((s) => s.inputDefs)
  const consoleValues = useStore((s) => s.inputValues)
  const consoleSetValue = useStore((s) => s.setInputValue)
  const ind = useStore((s) => (indId ? s.scriptIndicators.find((i) => i.id === indId) : undefined))
  const indDefs = useStore((s) => (indId ? s.scriptIndResults[indId]?.inputs : undefined))
  const defs = indId ? (indDefs ?? []) : consoleDefs
  const values = indId ? (ind?.inputs ?? {}) : consoleValues
  const setValue = (name: string, v: number | string) => {
    if (!indId) return consoleSetValue(name, v)
    if (ind) {
      const inputs = { ...ind.inputs, [name]: v }
      useStore.getState().updateScriptIndicator(indId, { inputs })
      useStore.setState({ inputValues: inputs })
    }
  }
  const resetValues = () => {
    if (indId) useStore.getState().updateScriptIndicator(indId, { inputs: {} })
    useStore.setState({ inputValues: {} })
  }
  const groups = layout(defs)

  const renderCore = (d: InputDef) => {
    const label = d.title ?? d.name
    const cur = values[d.name] ?? d.def
    if (d.kind === 'bool') {
      return (
        <label key={d.name} className="flex items-center gap-2 text-xs text-fg">
          <input
            type="checkbox"
            checked={cur !== 0}
            onChange={(e) => setValue(d.name, e.target.checked ? 1 : 0)}
            className="op-check"
          />
          {label.trim() !== '' && <span>{label}</span>}
        </label>
      )
    }
    if (d.kind === 'enum') {
      const opts = d.options ?? []
      return (
        <label key={d.name} className="flex items-center gap-2 text-xs text-fg">
          {label.trim() !== '' && <span>{label}</span>}
          <Dropdown
            value={Number(cur)}
            onChange={(v) => setValue(d.name, v)}
            options={opts.map((o, oi) => ({ value: oi, label: o }))}
            className={fieldClass}
            variant="bare"
            menuWidth={160}
          />
        </label>
      )
    }
    if (d.kind === 'time') {
      const sec = Number(cur) / 1000
      const txt = Number.isFinite(sec) ? new Date(sec * 1000).toISOString().slice(0, 16) : ''
      return (
        <label key={d.name} className="flex items-center gap-2 text-xs text-fg">
          {label.trim() !== '' && <span>{label}</span>}
          <DateField
            value={txt}
            onChange={(v) => {
              const t = Date.parse(v + ':00Z')
              if (Number.isFinite(t)) setValue(d.name, t)
            }}
            className="w-[170px]"
          />
        </label>
      )
    }
    if (d.kind === 'color') {
      const hex = String(cur)
      return (
        <label key={d.name} className="flex items-center gap-2 text-xs text-fg">
          {label.trim() !== '' && <span>{label}</span>}
          <ColorPopover color={hex} onColor={(v) => setValue(d.name, v)} />
        </label>
      )
    }
    return (
      <label key={d.name} className="flex items-center gap-2 text-xs text-fg">
        {label.trim() !== '' && <span>{label}</span>}
        <input
          type="number"
          min={d.min}
          max={d.max}
          step={d.step ?? (d.kind === 'int' ? 1 : 'any')}
          value={Number(cur)}
          onChange={(e) => {
            const v = Number(e.target.value)
            if (Number.isFinite(v)) setValue(d.name, v)
          }}
          className={fieldClass}
        />
      </label>
    )
  }

  const renderItem = (d: InputDef) => {
    let disabled = d.active === 'false'
    if (d.active && d.active !== 'false') {
      const dep = defs.find((x) => x.name === d.active)
      const dv = dep ? Number(values[dep.name] ?? dep.def) : 1
      disabled = dv === 0
    }
    return (
      <div
        key={d.name}
        className={'flex items-center gap-2' + (disabled ? ' pointer-events-none opacity-40' : '')}
      >
        {renderCore(d)}
        {d.tooltip && (
          <span
            title={d.tooltip}
            className="flex h-4 w-4 cursor-help items-center justify-center rounded-full bg-muted text-[10px] font-bold text-bg"
          >
            i
          </span>
        )}
      </div>
    )
  }

  return (
    <Modal
      title={title}
      onClose={onClose}
      onDefaults={resetValues}
      onOk={onClose}
      bodyClassName="px-6 py-3 max-md:p-3"
    >
      <div>
        {defs.length === 0 && (
          <p className="py-6 text-center text-xs text-muted">Run the script to see its inputs.</p>
        )}
        {groups.map((g) => (
          <section key={g.group} className="mb-4">
            {g.group && (
              <h3 className="mb-2 mt-2 text-[11px] font-semibold uppercase tracking-wider text-muted">
                {g.group}
              </h3>
            )}
            <div className="flex flex-col gap-4">
              {g.rows.map((row, i) => (
                <div key={i} className="flex flex-wrap items-center gap-x-5 gap-y-2">
                  {row.map(renderItem)}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </Modal>
  )
}

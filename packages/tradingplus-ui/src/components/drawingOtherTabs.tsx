import type { Dispatch, SetStateAction } from 'react'
import type { Drawing, DrawingStyle } from '../state/store'
import { DateField } from './Field'
import { Dropdown } from './Dropdown'
import { ColorPopover } from './ColorPopover'
import { Row, Check, inputCls, FONT_SIZES, toLocal, fromLocal } from './drawingSettingsParts'
import type { Draft } from './drawingSettingsParts'

// Text, Coordinates and Visibility tabs of the drawing settings dialog.
interface TabProps {
  tool: Drawing['tool']
  draft: Draft
  setDraft: Dispatch<SetStateAction<Draft>>
  setStyle: (patch: Partial<DrawingStyle>) => void
}

export function TextTab({ tool, draft, setDraft, setStyle }: TabProps) {
  const st = draft.style
  return (
    <>
      <div className="flex items-center gap-2">
        <ColorPopover
          color={st.textColor ?? draft.color}
          onColor={(v) => setStyle({ textColor: v })}
        />
        <Dropdown
          variant="bare"
          value={st.fontSize ?? 13}
          onChange={(v) => setStyle({ fontSize: v })}
          options={FONT_SIZES.map((s) => ({ value: s, label: String(s) }))}
          className={inputCls + ' w-16'}
          menuWidth={64}
        />
        <button
          type="button"
          onClick={() => setStyle({ bold: !st.bold })}
          className={
            'h-9 w-9 rounded-md border text-xs font-bold ' +
            (st.bold ? 'border-accent text-fg' : 'border-border text-muted hover:border-border2')
          }
        >
          B
        </button>
        <button
          type="button"
          onClick={() => setStyle({ italic: !st.italic })}
          className={
            'h-9 w-9 rounded-md border text-xs italic ' +
            (st.italic ? 'border-accent text-fg' : 'border-border text-muted hover:border-border2')
          }
        >
          I
        </button>
      </div>
      <textarea
        rows={4}
        placeholder="Add text"
        value={draft.text ?? ''}
        onChange={(e) => setDraft((d) => ({ ...d, text: e.target.value }))}
        className={inputCls + ' h-auto w-full resize-none py-2'}
      />
      {tool === 'rect' && (
        <Row label="Text alignment">
          <Dropdown
            variant="bare"
            value={(st.vAlign ?? 'middle') as string}
            onChange={(v) => setStyle({ vAlign: v as DrawingStyle['vAlign'] })}
            className={inputCls + ' w-24'}
            options={[
              { value: 'top', label: 'Top' },
              { value: 'middle', label: 'Middle' },
              { value: 'bottom', label: 'Bottom' }
            ]}
          />
          <Dropdown
            variant="bare"
            value={(st.hAlign ?? 'center') as string}
            onChange={(v) => setStyle({ hAlign: v as DrawingStyle['hAlign'] })}
            className={inputCls + ' w-24'}
            options={[
              { value: 'left', label: 'Left' },
              { value: 'center', label: 'Center' },
              { value: 'right', label: 'Right' }
            ]}
          />
        </Row>
      )}
    </>
  )
}

export function CoordsTab({ tool, draft, setDraft }: TabProps) {
  return (
    <>
      {draft.points.map((p, i) => (
        <div key={i} className="flex flex-col gap-2">
          <span className="text-[11px] uppercase tracking-wide text-muted">Point {i + 1}</span>
          {tool !== 'vline' && (
            <Row label="Price">
              <input
                type="number"
                step="any"
                value={p.price}
                onChange={(e) => {
                  const v = Number(e.target.value)
                  if (!Number.isFinite(v)) return
                  setDraft((d) => ({
                    ...d,
                    points: d.points.map((q, j) => (j === i ? { ...q, price: v } : q))
                  }))
                }}
                className={inputCls + ' w-40'}
              />
            </Row>
          )}
          {tool !== 'hline' && (
            <Row label="Time">
              <DateField
                value={toLocal(p.time)}
                onChange={(e) => {
                  const v = fromLocal(e)
                  if (!Number.isFinite(v)) return
                  setDraft((d) => ({
                    ...d,
                    points: d.points.map((q, j) => (j === i ? { ...q, time: v } : q))
                  }))
                }}
                className={inputCls}
              />
            </Row>
          )}
        </div>
      ))}
    </>
  )
}

export function VisibilityTab({ draft, setDraft }: TabProps) {
  return (
    <>
      <Check
        checked={draft.visible !== false}
        onChange={(v) => setDraft((d) => ({ ...d, visible: v }))}
        label="Show on chart"
      />
      <Check
        checked={!!draft.locked}
        onChange={(v) => setDraft((d) => ({ ...d, locked: v }))}
        label="Locked"
      />
    </>
  )
}

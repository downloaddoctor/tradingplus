import type { Dispatch, SetStateAction } from 'react'
import { COLOR } from '../state/tokens'
import type { Drawing, DrawingStyle, ExtendMode, LevelStyle } from '../state/store'
import { TOOL_CAPS, defaultLevels } from '../state/drawingStyle'
import { Dropdown } from './Dropdown'
import { ColorPopover, lineOf, flagsOf } from './ColorPopover'
import { Row, Check, inputCls, FONT_SIZES } from './drawingSettingsParts'
import type { Draft } from './drawingSettingsParts'

// Style tab of the drawing settings dialog.
interface TabProps {
  tool: Drawing['tool']
  draft: Draft
  setDraft: Dispatch<SetStateAction<Draft>>
  setStyle: (patch: Partial<DrawingStyle>) => void
}

export function StyleTab({ tool, draft, setDraft, setStyle }: TabProps) {
  const st = draft.style
  const caps = TOOL_CAPS[tool]
  const levels: LevelStyle[] = st.levels ?? defaultLevels(tool)
  const setLevel = (i: number, patch: Partial<LevelStyle>) =>
    setStyle({ levels: levels.map((l, j) => (j === i ? { ...l, ...patch } : l)) })
  return (
    <>
      {caps.levels && (
        <div className="flex flex-col gap-2">
          {levels.map((lv, i) => (
            <div key={i} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={lv.visible}
                onChange={(e) => setLevel(i, { visible: e.target.checked })}
                className="op-check"
              />
              <input
                type="number"
                step="0.001"
                value={lv.value}
                onChange={(e) => {
                  const v = Number(e.target.value)
                  if (Number.isFinite(v)) setLevel(i, { value: v })
                }}
                className={inputCls + ' w-24'}
              />
              <ColorPopover
                dim={!lv.visible}
                color={lv.color ?? draft.color}
                onColor={(v) => setLevel(i, { color: v })}
                width={lv.width ?? st.width}
                onWidth={(v) => setLevel(i, { width: v })}
                line={lineOf(lv.dash ?? st.dash, lv.dot ?? st.dot)}
                onLine={(v) => setLevel(i, flagsOf(v))}
              />
            </div>
          ))}
        </div>
      )}
      {tool === 'fib' && (
        <Row label="Diagonal line">
          <ColorPopover
            color={st.diagColor ?? COLOR.muted}
            onColor={(v) => setStyle({ diagColor: v })}
            width={st.diagWidth ?? 1}
            onWidth={(v) => setStyle({ diagWidth: v })}
            line={lineOf(st.diagDash ?? true, st.diagDot ?? false)}
            onLine={(v) => {
              const f = flagsOf(v)
              setStyle({ diagDash: f.dash, diagDot: f.dot })
            }}
          />
        </Row>
      )}
      {caps.line && tool !== 'dateprice' && (
        <Row label={tool === 'rect' ? 'Border' : caps.levels ? 'Base line' : 'Line'}>
          <ColorPopover
            color={draft.color}
            onColor={(v) => setDraft((d) => ({ ...d, color: v }))}
            width={st.width}
            onWidth={(v) => setStyle({ width: v })}
            line={lineOf(st.dash, st.dot)}
            onLine={(v) => setStyle(flagsOf(v))}
          />
        </Row>
      )}
      {caps.middle && (
        <Row label="Middle line">
          <Check checked={!!st.middle} onChange={(v) => setStyle({ middle: v })} />
          <ColorPopover
            color={st.middleColor ?? draft.color}
            onColor={(v) => setStyle({ middleColor: v })}
            width={st.middleWidth ?? st.width}
            onWidth={(v) => setStyle({ middleWidth: v })}
            line={st.middleDash ? 'dashed' : 'solid'}
            onLine={(v) => setStyle({ middleDash: v !== 'solid' })}
          />
        </Row>
      )}
      {caps.extend && (
        <Row label="Extend">
          <Dropdown
            variant="bare"
            value={(st.extend ?? 'none') as string}
            onChange={(v) => setStyle({ extend: v as ExtendMode })}
            className={inputCls + ' w-44'}
            options={[
              {
                value: 'none',
                label: tool === 'rect' ? "Don't extend" : "Don't extend lines"
              },
              {
                value: 'left',
                label: tool === 'rect' ? 'Extend left' : 'Extend left line'
              },
              {
                value: 'right',
                label: tool === 'rect' ? 'Extend right' : 'Extend right line'
              },
              { value: 'both', label: tool === 'rect' ? 'Extend both' : 'Extend lines' }
            ]}
          />
        </Row>
      )}
      {caps.fill && tool !== 'dateprice' && (
        <Row label="Background">
          <Check checked={!!st.fill} onChange={(v) => setStyle({ fill: v })} />
          <ColorPopover
            color={st.fillColor ?? draft.color}
            onColor={(v) => setStyle({ fillColor: v })}
            opacity={st.fillOpacity ?? 0.08}
            onOpacity={(a) => setStyle({ fillOpacity: a })}
          />
        </Row>
      )}
      {tool === 'dateprice' && (
        <>
          <Row label="Line">
            <ColorPopover
              color={draft.color}
              onColor={(v) => setDraft((d) => ({ ...d, color: v }))}
              width={st.width}
              onWidth={(v) => setStyle({ width: v })}
              line={lineOf(st.dash, st.dot)}
              onLine={(v) => setStyle(flagsOf(v))}
            />
          </Row>
          <Row label="Border">
            <Check checked={st.border !== false} onChange={(v) => setStyle({ border: v })} />
            <ColorPopover
              color={st.borderColor ?? COLOR.accent}
              onColor={(v) => setStyle({ borderColor: v })}
            />
          </Row>
          <Row label="Background">
            <Check checked={st.fill !== false} onChange={(v) => setStyle({ fill: v })} />
            <ColorPopover
              color={st.fillColor ?? COLOR.accent}
              onColor={(v) => setStyle({ fillColor: v })}
              opacity={st.fillOpacity ?? 0.1}
              onOpacity={(a) => setStyle({ fillOpacity: a })}
            />
          </Row>
          <span className="mt-1 text-[11px] uppercase tracking-wide text-muted">Info</span>
          <Row label="Stats">
            <Dropdown
              variant="bare"
              value={(st.stats ?? 'both') as string}
              onChange={(v) => setStyle({ stats: v as DrawingStyle['stats'] })}
              className={inputCls + ' w-44'}
              options={[
                { value: 'both', label: 'Price range, bars range' },
                { value: 'price', label: 'Price range' },
                { value: 'bars', label: 'Bars range' }
              ]}
            />
          </Row>
          <Row label="Label">
            <ColorPopover
              color={st.labelColor ?? COLOR.white}
              onColor={(v) => setStyle({ labelColor: v })}
            />
            <Dropdown
              variant="bare"
              value={st.fontSize ?? 12}
              onChange={(v) => setStyle({ fontSize: v })}
              options={FONT_SIZES.map((s) => ({ value: s, label: String(s) }))}
              className={inputCls + ' w-16'}
              menuWidth={64}
            />
          </Row>
          <Row label="Label background">
            <Check checked={st.labelBg !== false} onChange={(v) => setStyle({ labelBg: v })} />
            <ColorPopover
              color={st.labelBgColor ?? COLOR.raised}
              onColor={(v) => setStyle({ labelBgColor: v })}
            />
          </Row>
        </>
      )}
      {!caps.line && !caps.fill && !caps.levels && (
        <p className="text-xs text-muted">No style options for this tool.</p>
      )}
    </>
  )
}

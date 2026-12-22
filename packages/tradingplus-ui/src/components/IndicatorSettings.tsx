import { fieldCls } from './Field'
import { INDICATOR_LABELS, useStore } from '../state/store'
import { ColorPopover } from './ColorPopover'
import { Modal } from './Modal'
import type { IndicatorParams } from '../state/store'

const PARAM_LABELS: Record<keyof IndicatorParams, string> = {
  period: 'Length',
  fast: 'Fast length',
  slow: 'Slow length',
  signal: 'Signal length',
  mult: 'StdDev'
}

export function IndicatorSettings() {
  const id = useStore((s) => s.indicatorSettingsId)
  const ind = useStore((s) => s.indicators.find((i) => i.id === id))
  const update = useStore((s) => s.updateIndicator)
  const close = () => useStore.getState().setIndicatorSettingsId(null)
  if (!id || !ind) return null
  const keys = Object.keys(ind.params) as Array<keyof IndicatorParams>
  return (
    <Modal title={INDICATOR_LABELS[ind.type]} onClose={close} onOk={close} width="w-96">
      <div className="flex flex-col gap-3 text-sm text-fg">
        {keys.map((k) => (
          <label key={k} className="flex items-center justify-between gap-3">
            <span>{PARAM_LABELS[k]}</span>
            <input
              type="number"
              min={k === 'mult' ? 0.1 : 1}
              step={k === 'mult' ? 0.1 : 1}
              value={ind.params[k] ?? 0}
              onChange={(e) => {
                const v = Number(e.target.value)
                if (Number.isFinite(v) && v > 0)
                  update(ind.id, { params: { ...ind.params, [k]: v } })
              }}
              className={'w-20 ' + fieldCls()}
            />
          </label>
        ))}
        <label className="flex items-center justify-between gap-3">
          <span>Color</span>
          <ColorPopover color={ind.color} onColor={(v) => update(ind.id, { color: v })} />
        </label>
      </div>
    </Modal>
  )
}

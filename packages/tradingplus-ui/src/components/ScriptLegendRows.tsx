import { memo, useEffect, useState } from 'react'
import { loadVersions, type ScriptVersion } from '../state/scriptHistory'
import { useStore } from '../state/store'
import { HAS_ALERT } from '../alerts/watchAlerts'
import { LegendRow, paramsOf, statusOf } from './LegendRow'
import { fmtDateTime } from '../trading/format'

export type LegendValues = Array<{ v: number; c: string }>

/** Legend row of one chart script indicator; shared by the main legend and its sub pane. */
function ScriptIndRowImpl({ id, values }: { id: string; values: LegendValues }) {
  const si = useStore((s) => s.scriptIndicators.find((i) => i.id === id))
  const result = useStore((s) => s.scriptIndResults[id])
  const status = useStore((s) => s.scriptIndStatus[id])
  const sym = useStore((s) => s.chartSymbol)
  const [list, setList] = useState<ScriptVersion[]>([])
  const scriptId = si?.scriptId
  const versionId = si?.versionId
  useEffect(() => {
    let alive = true
    if (scriptId) void loadVersions(scriptId).then((v) => alive && setList(v))
    return () => {
      alive = false
    }
  }, [scriptId, versionId])
  if (!si) return null
  const idx = si.versionId ? list.findIndex((v) => v.id === si.versionId) : -1
  const ver = idx >= 0 ? { n: list.length - idx, latest: idx === 0, time: list[idx].time } : null
  const alertsOn = !!sym && !!si.watch?.includes(sym)
  const load = () => {
    const st = useStore.getState()
    st.setScript(si.source)
    st.setLinkedScriptInd(si.id)
    st.setLinkedScriptDef(si.scriptId ?? null)
    useStore.setState({ inputValues: { ...si.inputs } })
    return st
  }
  return (
    <LegendRow
      title={si.title + (result?.error ? ' ⚠ ' + result.error : '')}
      hidden={!!si.hidden}
      values={values}
      status={statusOf(status)}
      bars={result?.bars}
      params={paramsOf(si.inputs, result?.inputs)}
      badge={
        ver ? 'v' + ver.n + (ver.latest ? '' : ' (old)') : si.versionId ? 'old version' : undefined
      }
      badgeTitle={
        ver
          ? 'Saved version ' + ver.n + ' of ' + si.title + ', ' + fmtDateTime(ver.time)
          : 'An older saved version of this script'
      }
      onSource={() => {
        load()
        window.dispatchEvent(new CustomEvent('tradingplus:open-console'))
      }}
      alertsOff={!alertsOn}
      onAlerts={
        HAS_ALERT.test(si.source)
          ? () => {
              if (!sym) return
              const cur = si.watch ?? []
              useStore.getState().updateScriptIndicator(si.id, {
                watch: alertsOn ? cur.filter((x) => x !== sym) : [...cur, sym]
              })
            }
          : undefined
      }
      onToggle={() => useStore.getState().updateScriptIndicator(si.id, { hidden: !si.hidden })}
      onSettings={() => load().setSindSettingsId(si.id)}
      onRemove={() => useStore.getState().removeScriptIndicator(si.id)}
    />
  )
}

function sameValues(a: LegendValues, b: LegendValues): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i].v !== b[i].v || a[i].c !== b[i].c) return false
  return true
}

export const ScriptIndRow = memo(
  ScriptIndRowImpl,
  (p, n) => p.id === n.id && sameValues(p.values, n.values)
)

/** Legend row of the console script; shared by the main legend and its sub pane. */
export function ConsoleScriptRow({ title, values }: { title: string; values: LegendValues }) {
  const hidden = useStore((s) => s.scriptHidden)
  const running = useStore((s) => s.running)
  const clear = () => {
    const st = useStore.getState()
    st.setSeries([])
    st.setDraws([])
    st.setShapes([])
    st.setFills([])
    st.setBgcolors([])
    st.setAlerts([])
    st.setHlines([])
    st.setInputDefs([])
    st.setScriptHidden(false)
  }
  return (
    <LegendRow
      title={title}
      hidden={hidden}
      status={running ? { text: 'running…', color: 'var(--color-orange)' } : undefined}
      values={values}
      onToggle={() => useStore.getState().setScriptHidden(!hidden)}
      onSettings={() => useStore.getState().setSettingsOpen(true)}
      onRemove={clear}
    />
  )
}

import { useRef, useState } from 'react'
import { SCENARIOS, lab, playScenario, runChecks, sampleCsv } from '../dev/testLab'
import { Icon } from './Icon'
import { Modal } from './Modal'
import { Popup, PopupItem } from './Popup'

// Test lab bar, styled like the navigator (LabelNav): case menu, prev/next, auto run with a verdict per case.

const btn =
  'flex h-7 min-w-7 items-center justify-center gap-1 rounded-md px-2 text-[11px] font-semibold text-fg hover:bg-border disabled:cursor-default disabled:opacity-30 disabled:hover:bg-transparent'
const card = 'rounded-md bg-bg/90 text-fg ring-1 ring-border'
const divider = <div className="mx-1 h-5 w-px bg-border" />

const MANUAL = [
  'Switch 1m to 1d: the chart changes with no empty state',
  'Import the sample CSV with merge: earlier candles stay',
  'Delete an imported dataset, reload: it stays gone',
  'Icon, fonts and legend look right'
]

function downloadSample() {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([sampleCsv()], { type: 'text/csv' }))
  a.download = 'lab-sample.csv'
  a.click()
  URL.revokeObjectURL(a.href)
}

const openCase = (i: number) =>
  window.dispatchEvent(
    new CustomEvent('tradingplus:lab-open', { detail: 'demo:' + SCENARIOS[i].id })
  )

export function TestLabPanel() {
  const [collapsed, setCollapsed] = useState(false)
  const [menu, setMenu] = useState<'cases' | 'more' | null>(null)
  const [index, setIndex] = useState(0)
  // auto run: null = off; asking = waiting for the verdict
  const [auto, setAuto] = useState<'playing' | 'asking' | null>(null)
  const [answers, setAnswers] = useState<Record<string, boolean>>({})
  const [checks, setChecks] = useState<Array<{ name: string; ok: boolean }>>([])
  const [busy, setBusy] = useState(false)
  const [offline, setOffline] = useState(false)
  const runId = useRef(0)
  const current = SCENARIOS[index]
  const verdicts = SCENARIOS.filter((s) => s.id in answers).map(
    (s) => (answers[s.id] ? '✅ ' : '❌ ') + s.label
  )

  const stop = () => {
    runId.current++
    setAuto(null)
  }
  const show = (i: number) => {
    stop()
    setIndex(i)
    setMenu(null)
    openCase(i)
  }
  const play = async (i: number) => {
    const id = ++runId.current
    setMenu(null)
    setOffline(false)
    setIndex(i)
    setAuto('playing')
    await playScenario(SCENARIOS[i].id, () => runId.current !== id).catch(() => {})
    if (runId.current === id) setAuto('asking')
  }
  const answer = (ok: boolean) => {
    setAnswers((a) => ({ ...a, [current.id]: ok }))
    if (index + 1 < SCENARIOS.length) void play(index + 1)
    else {
      setAuto(null)
      setMenu('more')
    }
  }
  const check = async () => {
    stop()
    setBusy(true)
    setOffline(false)
    try {
      setChecks(await runChecks())
    } finally {
      setBusy(false)
    }
  }

  // outside the bar: its transform would trap the modal's fixed backdrop. Closing it stops the auto run
  const ask = auto === 'asking' && (
    <Modal
      title="Did it work?"
      onClose={stop}
      width="w-96"
      z="z-[var(--z-sheet)]"
      footerLeft={
        <button type="button" className={btn} onClick={() => void play(index)}>
          Replay
        </button>
      }
      onCancel={() => answer(false)}
      cancelLabel="No"
      onOk={() => answer(true)}
      okLabel="Yes"
    >
      <p className="text-sm font-semibold text-strong">
        {index + 1}/{SCENARIOS.length} {current.label}
      </p>
      <p className="mt-1 text-sm text-fg2">Expected: {current.expect}</p>
    </Modal>
  )

  if (collapsed) {
    return (
      <>
        {ask}
        <button
          type="button"
          title="Show test lab"
          aria-label="Show test lab"
          onClick={() => setCollapsed(false)}
          className={
            'fixed bottom-12 left-14 z-[var(--z-debug)] h-9 px-3 text-[11px] font-semibold ' + card
          }
        >
          Test lab
        </button>
      </>
    )
  }
  return (
    <>
      {ask}
      <div className="fixed bottom-12 left-1/2 z-[var(--z-debug)] flex -translate-x-1/2 flex-col items-center gap-1">
        <div className={'max-w-[420px] px-2 py-1 text-center text-[11px] ' + card}>
          {auto === 'playing' ? 'Panning back… ' : ''}
          {current.expect}
        </div>
        <div className={'relative flex items-center gap-0.5 whitespace-nowrap px-1.5 py-1 ' + card}>
          <button type="button" className={btn} onClick={() => setMenu('cases')}>
            {current.label}
            <Icon name="chevron-down" size={12} />
          </button>
          {menu === 'cases' && (
            <Popup onClose={() => setMenu(null)} className="bottom-full start-0 mb-2 min-w-[200px]">
              {SCENARIOS.map((s, i) => (
                <PopupItem key={s.id} active={i === index} onClick={() => show(i)}>
                  {s.id in answers ? (answers[s.id] ? '✅ ' : '❌ ') : ''}
                  {s.label}
                </PopupItem>
              ))}
            </Popup>
          )}
          {divider}
          <button
            type="button"
            title="Previous case"
            className={btn}
            disabled={index === 0}
            onClick={() => show(index - 1)}
          >
            <Icon name="chevron-left" size={16} />
          </button>
          <span className="min-w-[32px] text-center text-[11px] font-semibold">
            {index + 1}/{SCENARIOS.length}
          </span>
          <button
            type="button"
            title="Next case"
            className={btn}
            disabled={index === SCENARIOS.length - 1}
            onClick={() => show(index + 1)}
          >
            <Icon name="chevron-right" size={16} />
          </button>
          {divider}
          {auto === null ? (
            <button
              type="button"
              className={btn}
              disabled={busy}
              onClick={() => {
                // from the selected case: its verdict and later ones are asked again, earlier ones stay
                const kept = SCENARIOS.slice(0, index).filter((s) => s.id in answers)
                setAnswers(Object.fromEntries(kept.map((s) => [s.id, answers[s.id]])))
                void play(index)
              }}
            >
              Auto run
            </button>
          ) : (
            <button type="button" className={btn} onClick={stop}>
              Stop
            </button>
          )}
          <button type="button" className={btn} onClick={() => setMenu('more')}>
            More
            <Icon name="chevron-down" size={12} />
          </button>
          {menu === 'more' && (
            <Popup
              onClose={() => setMenu(null)}
              className="bottom-full end-0 mb-2 max-h-[60vh] w-72 overflow-auto whitespace-normal"
            >
              <div className="flex flex-col items-start gap-1 p-2 text-[11px]">
                {verdicts.map((v) => (
                  <div key={v}>{v}</div>
                ))}
                {verdicts.length > 0 && (
                  <button
                    type="button"
                    className={btn}
                    onClick={() => void navigator.clipboard.writeText(verdicts.join('\n'))}
                  >
                    Copy results
                  </button>
                )}
                <button type="button" className={btn} disabled={busy} onClick={() => void check()}>
                  {busy ? 'Running…' : 'Run data checks'}
                </button>
                {checks.map((r) => (
                  <div key={r.name}>
                    {r.ok ? '✅' : '❌'} {r.name}
                  </div>
                ))}
                <label>
                  <input
                    type="checkbox"
                    checked={offline}
                    onChange={(e) => {
                      lab.offline = e.target.checked
                      setOffline(e.target.checked)
                    }}
                  />{' '}
                  Fail every lab request
                </label>
                <button type="button" className={btn} onClick={downloadSample}>
                  Download sample CSV
                </button>
                <button type="button" className={btn} onClick={() => window.location.reload()}>
                  Reset lab data (reload)
                </button>
                <p className="font-semibold">Check by eye:</p>
                {MANUAL.map((m) => (
                  <label key={m}>
                    <input type="checkbox" /> {m}
                  </label>
                ))}
              </div>
            </Popup>
          )}
          {divider}
          <button
            type="button"
            title="Collapse test lab"
            aria-label="Collapse test lab"
            className={btn}
            onClick={() => setCollapsed(true)}
          >
            <Icon name="chevron-right" size={16} />
          </button>
        </div>
      </div>
    </>
  )
}

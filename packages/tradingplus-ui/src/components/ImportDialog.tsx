import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { parseByName, detectGaps } from '@tradingplus/data-adapters'
import type { Bar, ParseResult, ImportMode } from '@tradingplus/data-adapters'
import { Dropdown } from './Dropdown'
import { Modal } from './Modal'
import { DROP_LABEL, DropZone, TypeBadge, dropTone } from './DropZone'
import { count } from '../trading/format'

interface ImportDialogProps {
  onImport: (bars: Bar[], name: string, mode: ImportMode) => void
  canMerge: boolean
  onClose: () => void
}

function medianStep(bars: Bar[]): number {
  if (bars.length < 2) return 0
  const d: number[] = []
  const stride = Math.max(1, Math.floor(bars.length / 500))
  for (let i = stride; i < bars.length; i += stride) d.push(bars[i].time - bars[i - stride].time)
  d.sort((a, b) => a - b)
  return d[d.length >> 1] / stride
}

const fmt = (t: number) => new Date(t * 1000).toISOString().replace('T', ' ').slice(0, 16)

function Heading({ n, children }: { n: number; children: ReactNode }) {
  return (
    <h3 className={'mb-2 flex items-center gap-2 text-sm font-semibold text-fg'}>
      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-strong text-[11px] text-bg">
        {n}
      </span>
      {children}
    </h3>
  )
}

export function ImportDialog({ onImport, canMerge, onClose }: ImportDialogProps) {
  const [mode, setMode] = useState<ImportMode>('replace')
  const [name, setName] = useState('')
  const [res, setRes] = useState<ParseResult | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)

  const pick = async (file: File | undefined) => {
    if (!file || busy) return
    setBusy(true)
    setError('')
    setName(file.name)
    try {
      setRes(parseByName(file.name, await file.text()))
    } catch (e) {
      setRes(null)
      setError(file.name + ': ' + (e instanceof Error ? e.message : 'Failed to read file'))
    } finally {
      setBusy(false)
    }
  }

  const step = useMemo(() => (res ? medianStep(res.bars) : 0), [res])
  const gap = useMemo(() => (res ? detectGaps(res.bars) : null), [res])
  const ok = !!res && res.bars.length >= 2
  const symbol =
    name
      .replace(/\.[^.]+$/, '')
      .toUpperCase()
      .slice(0, 16) || 'DATA'

  return (
    <Modal
      title="Import data"
      onClose={onClose}
      width="w-[460px]"
      align="center"
      onCancel={onClose}
      onOk={() => {
        if (res) onImport(res.bars, symbol, canMerge ? mode : 'replace')
      }}
      okLabel={ok ? 'Import ' + count(res.bars.length) + ' bars' : 'Import'}
      okDisabled={!ok}
    >
      {/* a file dropped anywhere in the dialog is read, instead of the browser opening it */}
      <div
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
        }}
        onDrop={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setOver(false)
          void pick(e.dataTransfer.files[0])
        }}
      >
        <Heading n={1}>Add the file</Heading>
        <label className={DROP_LABEL + dropTone(over)}>
          <DropZone
            over={over}
            title={busy ? 'Reading...' : over ? 'Release to add' : res ? name : 'Drop a file here'}
            hint={
              <>
                or{' '}
                <span className="font-semibold text-accent underline">
                  {res ? 'choose another file' : 'browse'}
                </span>{' '}
                {res ? '' : 'from your device'}
              </>
            }
            badges={['CSV', 'JSON'].map((t) => (
              <TypeBadge key={t}>{t}</TypeBadge>
            ))}
          />
          <input
            type="file"
            accept=".csv,.tsv,.txt,.json"
            style={{
              position: 'absolute',
              width: 1,
              height: 1,
              margin: -1,
              padding: 0,
              border: 0,
              overflow: 'hidden',
              clip: 'rect(0 0 0 0)',
              opacity: 0
            }}
            onChange={(e) => {
              const input = e.currentTarget
              const file = input.files?.[0]
              // the same file can be chosen again
              input.value = ''
              void pick(file)
            }}
          />
        </label>
        <p className={'mt-2 text-[11px] text-muted'}>
          Columns: time, open, high, low, close and optional volume. Time can be epoch seconds,
          milliseconds or a date string. Intervals aggregate from 1m, so 1m data works best.
        </p>
        {error && <p className="mt-3 text-xs text-down">{error}</p>}

        {res && !busy && (
          <>
            <div className="mt-5">
              <Heading n={2}>Check what was found</Heading>
              <div className={'space-y-1 rounded-lg border p-3 text-xs border-border text-fg'}>
                <div className="font-semibold">
                  {ok
                    ? 'Ready: ' + count(res.bars.length) + ' bars as ' + symbol
                    : 'Need at least 2 valid bars.'}
                </div>
                {res.bars.length > 0 && (
                  <div className="text-muted">
                    {fmt(res.bars[0].time) + ' to ' + fmt(res.bars[res.bars.length - 1].time)}
                  </div>
                )}
                {step > 0 && <div className="text-muted">Median spacing: {Math.round(step)}s</div>}
                {step > 0 && Math.round(step) !== 60 && (
                  <div className="text-warn">
                    Spacing is not 60s. Lower intervals than the data spacing will look sparse.
                  </div>
                )}
                {gap && gap.gaps > 0 && gap.largest && (
                  <div className="text-warn">
                    {count(gap.gaps)} gaps, about {count(gap.missingBars)} missing bars. Largest:{' '}
                    {fmt(gap.largest.from)} to {fmt(gap.largest.to)}.
                  </div>
                )}
                {res.warnings.map((w) => (
                  <div key={w} className="text-warn">
                    {w}
                  </div>
                ))}
              </div>
            </div>
            {canMerge && (
              <div className="mt-5">
                <Heading n={3}>Choose how to add it</Heading>
                <Dropdown
                  value={mode as string}
                  onChange={(v) => setMode(v as ImportMode)}
                  className="w-full py-1.5"
                  options={[
                    { value: 'replace', label: 'Replace current data' },
                    { value: 'append', label: 'Append bars newer than current data' },
                    { value: 'merge', label: 'Merge by timestamp (imported wins)' }
                  ]}
                />
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}

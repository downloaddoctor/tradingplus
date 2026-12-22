import { useState } from 'react'
import type { ProviderApi } from '@tradingplus/data-adapters'
import { GHOST_BTN, TextField } from './Field'

const FRAME = 'mx-4 mb-3 flex flex-col gap-2 rounded-lg border border-border p-3'

/** The connect steps a provider declares in ProviderApi.connect, one form per step (the last step finishes). */
export function Flow({
  api,
  onDone,
  className = FRAME
}: {
  api: ProviderApi
  onDone: () => void
  className?: string
}) {
  const steps = api.connect?.steps ?? []
  const [i, setI] = useState(0)
  const [values, setValues] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const step = steps[i]
  if (!step) return null
  const ready = step.fields.every((f) => f.optional || (values[f.name] ?? '').trim() !== '')
  const submit = async () => {
    if (!ready || busy) return
    setBusy(true)
    setErr('')
    try {
      const out = await step.run(values)
      if (i + 1 >= steps.length || step.skipRest?.(values)) onDone()
      else {
        setMsg(out ?? '')
        setI(i + 1)
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed')
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      className={className}
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      <div className="text-xs font-semibold text-strong">
        {step.title}{' '}
        <span className="font-normal text-muted">
          ({i + 1}/{steps.length})
        </span>
      </div>
      {step.hint && <p className="text-[11px] text-muted">{step.hint}</p>}
      {msg && <p className="text-[11px] text-fg2">{msg}</p>}
      {step.fields.map((f) => (
        <label key={f.name} className="flex flex-col gap-1 text-[11px] text-fg2">
          {f.label}
          <TextField
            secret={f.type === 'password'}
            inputMode={f.type === 'otp' ? 'numeric' : undefined}
            autoComplete={f.type === 'password' ? 'current-password' : 'off'}
            placeholder={f.placeholder}
            value={values[f.name] ?? ''}
            onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}
          />
        </label>
      ))}
      {err && <p className="text-[11px] text-down">{err}</p>}
      <button type="submit" disabled={!ready || busy} className={GHOST_BTN + ' self-start'}>
        {busy ? 'Working...' : step.submit}
      </button>
    </form>
  )
}

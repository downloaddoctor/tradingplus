import type { ReactNode } from 'react'
import type { Drawing, DrawingStyle } from '../state/store'
import { fieldCls } from './Field'

// Rows, checkbox, input classes and time conversion shared by the drawing settings tabs.
export type Draft = Drawing & { style: DrawingStyle }

export const inputCls = fieldCls()
export const FONT_SIZES = [10, 11, 12, 13, 14, 16, 20, 24, 32]

const pad = (n: number) => String(n).padStart(2, '0')
export const toLocal = (sec: number) => {
  const d = new Date(sec * 1000)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
export const fromLocal = (s: string) => Math.floor(new Date(s).getTime() / 1000)

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-24 shrink-0 text-xs text-fg">{label}</span>
      <div className="flex flex-1 items-center gap-2">{children}</div>
    </div>
  )
}

export function Check({
  checked,
  onChange,
  label
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label?: string
}) {
  return (
    <label className="flex items-center gap-2 text-xs text-fg">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="op-check"
      />
      {label}
    </label>
  )
}

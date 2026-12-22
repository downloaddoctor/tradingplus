import type { ReactNode } from 'react'
import { Icon } from './Icon'
import { GHOST_BTN } from './Field'
import type { Mode, Sec } from '../sync/sync'
import type { DeviceKind } from '../sync/syncConfig'
import type { Layout } from '../chart/layoutManager'

// same look as the proxy window (ProxySetup.tsx): status card, numbered steps, promises

export const primary =
  'h-8 shrink-0 rounded-md bg-strong px-3 text-xs font-semibold text-bg hover:bg-fg disabled:opacity-40'
export const ghost = GHOST_BTN + ' !h-8 shrink-0'
export const box = (hi?: boolean) => 'rounded-lg border ' + (hi ? 'border-accent' : 'border-border')
export const pick = (on: boolean) =>
  'rounded-lg border ' +
  (on ? 'border-accent bg-raised text-fg' : 'border-border hover:bg-hover2 text-muted')

export const MODES: { id: Mode; title: string; text: string; icon: string }[] = [
  {
    id: 'all',
    title: 'All',
    text: 'Everything, including broker and API access tokens. An exact copy.',
    icon: 'copy'
  },
  { id: 'public', title: 'Public', text: 'Everything except access tokens.', icon: 'shield-check' },
  {
    id: 'custom',
    title: 'Custom',
    text: 'Choose what to sync. Save the choice as a template.',
    icon: 'settings'
  }
]

export const GROUPS: { title: string; secs: Sec[] }[] = [
  { title: 'Chart', secs: ['appearance', 'toolbar', 'templates', 'drawings', 'notes', 'alerts'] },
  { title: 'Library', secs: ['watchlist', 'scripts', 'journal'] },
  { title: 'Trading', secs: ['orders', 'paper'] },
  { title: 'Private', secs: ['credentials'] }
]

export const PROMISES: { icon: string; title: string; text: string }[] = [
  { icon: 'cloud-off', title: 'No cloud', text: 'Your own server relays and stores nothing.' },
  { icon: 'shield-check', title: 'You approve', text: 'A device asks before it connects.' },
  { icon: 'eye', title: 'Viewing is safe', text: 'Their layout never replaces yours.' },
  { icon: 'hard-drive', title: 'Local first', text: 'Each device keeps its own copy.' }
]

export const ago = (t?: number) => {
  if (!t) return ''
  const s = Math.max(0, Math.round((Date.now() - t) / 1000))
  return s < 5 ? 'just now' : s < 60 ? s + 's ago' : Math.round(s / 60) + 'm ago'
}

const KIND_ICON: Record<DeviceKind, string> = {
  phone: 'smartphone',
  tablet: 'tablet',
  computer: 'laptop'
}

// content only (ids of indicators differ between devices), so a layout both sides hold is recognised
export const signature = (l: Layout) =>
  JSON.stringify([
    Object.entries(l.drawings)
      .filter(([, d]) => d.length > 0)
      .sort(([a], [b]) => a.localeCompare(b)),
    l.indicators.map((i) => [i.type, i.params]),
    l.scriptIndicators.map((i) => [i.source, i.inputs])
  ])

export const summary = (l: Layout) =>
  Object.values(l.drawings).reduce((n, d) => n + d.length, 0) +
  ' drawings · ' +
  (l.indicators.length + l.scriptIndicators.length) +
  ' indicators'

export function Heading({ children }: { children: ReactNode }) {
  return <h3 className={'mb-2 text-sm font-semibold text-fg'}>{children}</h3>
}

export function Avatar({ kind, on }: { kind: DeviceKind; on?: boolean }) {
  return (
    <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-raised">
      <Icon name={KIND_ICON[kind] ?? 'laptop'} size={20} />
      {on !== undefined && (
        <span
          className={
            'absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full ring-2 ring-bg ' +
            (on ? 'bg-up' : 'bg-muted')
          }
        />
      )}
    </span>
  )
}

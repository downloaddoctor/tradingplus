import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icon'
import { useStore } from '../state/store'
import { Popup, PopupItem } from './Popup'
import { Dropdown } from './Dropdown'
import { Modal } from './Modal'

export interface LabelSource {
  id: string
  title: string
  times: number[]
}

export type NavKind = 'labels' | 'alerts' | 'strategy' | 'orders' | 'notes'

interface LabelNavProps {
  groups: Record<NavKind, LabelSource[]>
  kind: NavKind
  onKind: (k: NavKind) => void
  selected: string
  onSelect: (id: string) => void
  center: number
  step: number
  onGo: (time: number) => void
  onReplay: (time: number) => void
  // set to the prev/next stepper while the bar is shown (null otherwise); App calls it for Caps Lock + Left/Right
  stepRef?: { current: ((dir: -1 | 1) => void) | null }
  // the go-to-latest button is showing: the collapsed icon sits beside it
  latestVisible?: boolean
}

const KIND_META: Record<NavKind, { name: string; item: string }> = {
  labels: { name: 'Labels', item: 'label' },
  alerts: { name: 'Alerts', item: 'alert' },
  strategy: { name: 'Strategy', item: 'trade point' },
  orders: { name: 'Orders', item: 'order' },
  notes: { name: 'Notes', item: 'note' }
}

const btn =
  'icon-btn h-7 w-7 text-base leading-none text-fg disabled:cursor-default disabled:opacity-30 disabled:hover:bg-transparent'

const total = (g: LabelSource[]) => new Set(g.flatMap((s) => s.times)).size

interface Option {
  value: string
  label: string
}

// Custom popover menu (same look as the TopBar menus); opens upward because the bar sits at the
// bottom of the chart.
function Menu({
  title,
  value,
  options,
  onChange,
  className = ''
}: {
  title: string
  value: string
  options: Option[]
  onChange: (v: string) => void
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const current = options.find((o) => o.value === value) ?? options[0]
  return (
    <div className={'relative ' + className}>
      <button
        type="button"
        title={title}
        onClick={() => setOpen((v) => !v)}
        className={
          'flex max-w-[150px] items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-fg hover:bg-border max-md:w-full max-md:max-w-none max-md:justify-between max-md:bg-raised ' +
          (open ? 'bg-border' : '')
        }
      >
        <span className="truncate">{current?.label}</span>
        <Icon name="chevron-down" size={12} className="shrink-0" />
      </button>
      {open && (
        <Popup
          onClose={() => setOpen(false)}
          className="bottom-full start-0 mb-2 max-h-60 min-w-[160px]"
        >
          {options.map((o) => (
            <PopupItem
              key={o.value}
              active={o.value === current?.value}
              className="whitespace-nowrap"
              onClick={() => {
                onChange(o.value)
                setOpen(false)
              }}
            >
              {o.label}
            </PopupItem>
          ))}
        </Popup>
      )}
    </div>
  )
}

// Prev/next navigation across labels (default), alerts or strategy trade points, optionally
// limited to one indicator; floating at the bottom-right of the chart.
export function LabelNav({
  groups,
  kind,
  onKind,
  selected,
  onSelect,
  center,
  step,
  onGo,
  onReplay,
  stepRef,
  latestVisible
}: LabelNavProps) {
  // Collapsed by default to a small icon beside the go-to-latest button; the go-to-latest button collapses it again.
  const [collapsed, setCollapsed] = useState(true)
  // phones: expanding first asks what to navigate in a modal; tapping the count asks again
  const [picking, setPicking] = useState(false)
  const phone = window.matchMedia('(max-width: 767px)').matches
  useEffect(() => {
    const collapse = () => setCollapsed(true)
    window.addEventListener('tradingplus:collapse-nav', collapse)
    return () => window.removeEventListener('tradingplus:collapse-nav', collapse)
  }, [])
  useEffect(() => {
    const expand = () => setCollapsed(false)
    window.addEventListener('tradingplus:expand-nav', expand)
    return () => window.removeEventListener('tradingplus:expand-nav', expand)
  }, [])
  // Bottom-centre like the replay bar; sits above it while a replay is active.
  const replayOn = useStore((s) => s.replay.active || !!s.replay.picking)
  // Target of the last prev/next jump while its glide is still running: rapid clicks step from it, not from the moving view centre.
  const pendingRef = useRef<{ time: number; until: number } | null>(null)
  useEffect(() => {
    const clear = () => {
      pendingRef.current = null
    }
    window.addEventListener('tradingplus:cancel-glide', clear)
    return () => window.removeEventListener('tradingplus:cancel-glide', clear)
  }, [])
  // Caps Lock state (only known from key/mouse events): while on, Left/Right step this bar, so show a hint.
  const [caps, setCaps] = useState(false)
  // Caps Lock turned on: open the navigator
  useEffect(() => {
    if (caps) setCollapsed(false)
  }, [caps])
  useEffect(() => {
    const sync = (e: KeyboardEvent | MouseEvent) => {
      const on = e.getModifierState('CapsLock')
      setCaps((c) => (c === on ? c : on))
    }
    window.addEventListener('keydown', sync)
    window.addEventListener('keyup', sync)
    window.addEventListener('mousemove', sync)
    return () => {
      window.removeEventListener('keydown', sync)
      window.removeEventListener('keyup', sync)
      window.removeEventListener('mousemove', sync)
    }
  }, [])
  if (
    replayOn ||
    (!groups.labels.length &&
      !groups.alerts.length &&
      !groups.strategy.length &&
      !groups.orders.length &&
      !groups.notes.length)
  ) {
    if (stepRef) stepRef.current = null
    return null
  }
  const sources = groups[kind]
  // orders: one symbol at a time (no 'all'), the open chart symbol when it has orders
  const picked =
    sources.find((s) => s.id === selected) ?? (kind === 'orders' ? sources[0] : undefined)
  const times = picked
    ? picked.times
    : Array.from(new Set(sources.flatMap((s) => s.times))).sort((a, b) => a - b)
  const eps = step * 0.5
  const getBase = () => {
    const p = pendingRef.current
    return p && performance.now() < p.until ? p.time : center
  }
  const scan = (c: number) => {
    let p: number | null = null
    let n: number | null = null
    for (const t of times) {
      if (t < c - eps) p = t
      if (t > c + eps && n === null) n = t
    }
    return { prev: p, next: n }
  }
  let cur = 0
  let curTime: number | null = null
  for (const t of times) {
    if (t <= center + eps) {
      cur++
      curTime = t
    }
  }
  const { prev, next } = scan(getBase())
  const go = (dir: -1 | 1) => {
    const r = scan(getBase())
    const t = dir < 0 ? r.prev : r.next
    if (t === null) return
    pendingRef.current = { time: t, until: performance.now() + 1000 }
    onGo(t)
  }
  if (stepRef) stepRef.current = go
  const item = KIND_META[kind].item
  if (collapsed) {
    return (
      <button
        type="button"
        title={'Show navigator (' + item + 's)'}
        aria-label="Show navigator"
        onClick={() => {
          setCollapsed(false)
          setPicking(true)
        }}
        className="absolute bottom-2 z-[var(--z-hud)] icon-btn h-9 w-9 bg-bg/90 text-fg ring-1 ring-border hover:text-strong"
        style={{
          right: 'calc(var(--price-w) + 32px' + (latestVisible ? ' + 44px' : '') + ')'
        }}
      >
        <Icon name="chevron-left" size={16} />
      </button>
    )
  }
  // built only while expanded: total() walks every time of every source, which a collapsed bar never shows
  const kindOptions: Option[] = (Object.keys(KIND_META) as NavKind[]).map((k) => ({
    value: k,
    label: `${KIND_META[k].name} (${total(groups[k])})`
  }))
  const srcOptions: Option[] = [
    ...(kind !== 'orders' && sources.length > 1 ? [{ value: 'all', label: 'All indicators' }] : []),
    ...sources.map((s) => ({ value: s.id, label: s.title }))
  ]
  return (
    <>
      {phone && picking && (
        <Modal title="Navigate" onClose={() => setPicking(false)} onOk={() => setPicking(false)}>
          <div className="flex flex-col gap-3 text-xs font-semibold text-fg2">
            <span className="-mb-2">Navigate by</span>
            <Dropdown
              variant="field"
              ariaLabel="What to navigate"
              className="w-full"
              value={kind}
              options={kindOptions}
              onChange={(v) => onKind(v as NavKind)}
            />
            {kind !== 'strategy' && sources.length > 0 && (
              <span className="-mb-2">{kind === 'orders' ? 'Symbol' : 'Indicator'}</span>
            )}
            {kind !== 'strategy' && sources.length > 0 && (
              <Dropdown
                variant="field"
                ariaLabel={kind === 'orders' ? 'Symbol' : 'Indicator to navigate'}
                className="w-full"
                value={picked ? picked.id : 'all'}
                options={srcOptions}
                onChange={onSelect}
              />
            )}
          </div>
        </Modal>
      )}
      <div
        className={
          'max-md:h-9 max-md:!py-0 max-md:!left-1 max-md:!right-[calc(var(--price-w)+0.25rem)] max-md:!translate-none absolute z-[var(--z-hud)] flex -translate-x-1/2 items-center gap-0.5 rounded-md bg-bg/90 px-1.5 py-1 ring-1 ring-border ' +
          'max-md:mx-auto max-md:w-max ' +
          'bottom-2'
        }
        style={{ left: 'calc(50% - var(--price-w) / 2)' }}
      >
        {caps && (
          <div className="pointer-events-none absolute bottom-full left-1/2 mb-1 -translate-x-1/2 whitespace-nowrap rounded-md bg-bg/90 px-2 py-1 text-[11px] text-muted ring-1 ring-border">
            Caps Lock on: use <span className="font-semibold text-fg">{'\u2190'}</span> /{' '}
            <span className="font-semibold text-fg">{'\u2192'}</span> for previous / next {item}
          </div>
        )}
        <Menu
          className="max-md:hidden"
          title="What to navigate"
          value={kind}
          options={kindOptions}
          onChange={(v) => onKind(v as NavKind)}
        />
        {kind !== 'strategy' && sources.length > 0 && (
          <Menu
            className="max-md:hidden"
            title={kind === 'orders' ? 'Symbol' : 'Indicator to navigate'}
            value={picked ? picked.id : 'all'}
            options={srcOptions}
            onChange={onSelect}
          />
        )}
        <div className="mx-1 h-5 w-px bg-border max-md:hidden" />
        <button
          type="button"
          title={'Previous ' + item + ' [Caps Lock + Left]'}
          disabled={prev === null}
          onClick={() => go(-1)}
          className={btn + ' max-md:order-5 max-md:bg-raised'}
        >
          <Icon name="chevron-left" size={16} />
        </button>
        <button
          type="button"
          title="Choose what to navigate"
          onClick={() => setPicking(true)}
          className="min-w-[44px] text-center text-[11px] font-semibold text-fg max-md:order-6 max-md:text-xs"
        >
          {cur}/{times.length}
        </button>
        <button
          type="button"
          title={'Next ' + item + ' [Caps Lock + Right]'}
          disabled={next === null}
          onClick={() => go(1)}
          className={btn + ' max-md:order-7 max-md:bg-raised'}
        >
          <Icon name="chevron-right" size={16} />
        </button>
        <div className="mx-1 h-5 w-px bg-border max-md:hidden" />
        <button
          type="button"
          title={'Start replay from this ' + item}
          onClick={() =>
            onReplay(curTime !== null && Math.abs(curTime - center) <= eps ? curTime : center)
          }
          className="flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-semibold text-fg hover:bg-border max-md:order-8 max-md:justify-center max-md:bg-accent/20"
        >
          <Icon name="step-back" size={16} />
          <span className="max-md:hidden">Replay</span>
        </button>
        <div className="mx-1 h-5 w-px bg-border max-md:hidden" />
        <button
          type="button"
          title="Collapse navigator"
          aria-label="Collapse navigator"
          onClick={() => setCollapsed(true)}
          className={btn + ' max-md:order-9'}
        >
          <Icon name="chevron-right" size={16} />
        </button>
      </div>
    </>
  )
}

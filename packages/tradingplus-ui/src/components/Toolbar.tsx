import { useRef, useState } from 'react'
import { useStore } from '../state/store'
import { TOOL_GROUPS, TOOL_LABELS, TOOL_ICONS } from './toolMeta'
import { Icon } from './Icon'
import { railBtn } from './railStyle'
import { Popup, PopupItem, PopupSection } from './Popup'

const btnBase = railBtn(false, 'start')

/** Left rail: one drawing-tools button with a grouped flyout list (like the interval list), plus toggles. */
export function Toolbar() {
  const tool = useStore((s) => s.tool)
  const setTool = useStore((s) => s.setTool)
  const clearAll = useStore((s) => s.clearAll)
  const magnet = useStore((s) => s.magnet)
  const setMagnet = useStore((s) => s.setMagnet)
  const lockAll = useStore((s) => s.lockAll)
  const setLockAll = useStore((s) => s.setLockAll)
  const hideAll = useStore((s) => s.hideAll)
  const setHideAll = useStore((s) => s.setHideAll)
  const favTools = useStore((s) => s.favTools)
  const toggleFavTool = useStore((s) => s.toggleFavTool)
  const favBarHidden = useStore((s) => s.favBarHidden)
  const setFavBarHidden = useStore((s) => s.setFavBarHidden)
  const [open, setOpen] = useState(false)
  const toolsRef = useRef<HTMLDivElement>(null)
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})

  const toggleCls = (on: boolean) => railBtn(on, 'start')
  const drawing = tool !== 'cursor' && tool !== 'crosshair'

  return (
    <div className="relative z-[var(--z-toolbar)] flex w-11 shrink-0 flex-col items-center gap-0.5 border-e border-border bg-bg py-1 max-md:order-2 max-md:h-11 max-md:w-full max-md:flex-row max-md:overflow-x-auto max-md:border-e-0 max-md:border-t max-md:px-1 max-md:py-0">
      <button
        type="button"
        title={favBarHidden ? 'Show favorites bar' : 'Hide favorites bar'}
        onClick={() => setFavBarHidden(!favBarHidden)}
        className={toggleCls(favBarHidden)}
      >
        <Icon name="star" rail />
      </button>
      <div className="my-1 h-px w-6 bg-border max-md:mx-1 max-md:my-0 max-md:h-6 max-md:w-px" />
      <div
        ref={toolsRef}
        className="relative"
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
      >
        <button
          type="button"
          title={drawing ? TOOL_LABELS[tool] : 'Drawing tools'}
          onClick={() => setOpen(true)}
          className={toggleCls(drawing || open)}
        >
          <Icon name={drawing ? TOOL_ICONS[tool] : 'shapes'} rail />
        </button>
        {open && (
          <>
            <div className="absolute start-full top-0 z-[var(--z-toolbar)] h-9 w-2" />
            <Popup
              onClose={() => setOpen(false)}
              anchorRef={toolsRef}
              axis={window.matchMedia('(max-width: 767px)').matches ? 'h' : 'v'}
              width={208}
              className="w-52"
            >
              {TOOL_GROUPS.map((g) => (
                <div key={g.label}>
                  <PopupSection
                    collapsed={collapsed[g.label]}
                    onToggle={() => setCollapsed((c) => ({ ...c, [g.label]: !c[g.label] }))}
                  >
                    {g.label}
                  </PopupSection>
                  {!collapsed[g.label] &&
                    g.tools.map((id) => (
                      <PopupItem
                        key={id}
                        active={tool === id}
                        onClick={() => {
                          setTool(tool === id ? 'cursor' : id)
                          setOpen(false)
                        }}
                        icon={<Icon name={TOOL_ICONS[id]} className="h-5 w-5" />}
                        hint={
                          id === 'trendline'
                            ? 'Alt+T'
                            : id === 'hline'
                              ? 'Alt+H'
                              : id === 'vline'
                                ? 'Alt+V'
                                : undefined
                        }
                        action={
                          <button
                            type="button"
                            title={
                              favTools.includes(id) ? 'Remove from favorites' : 'Add to favorites'
                            }
                            onClick={() => toggleFavTool(id)}
                            className={
                              'cursor-pointer ' +
                              (favTools.includes(id)
                                ? 'text-fg'
                                : 'invisible text-muted hover:text-strong group-hover:visible max-md:visible')
                            }
                          >
                            <Icon
                              name="star"
                              size={14}
                              fill={favTools.includes(id) ? 'currentColor' : 'none'}
                            />
                          </button>
                        }
                      >
                        {TOOL_LABELS[id]}
                      </PopupItem>
                    ))}
                </div>
              ))}
            </Popup>
          </>
        )}
      </div>
      <div className="my-1 h-px w-6 bg-border max-md:mx-1 max-md:my-0 max-md:h-6 max-md:w-px" />
      <button
        type="button"
        title={
          magnet === 'off'
            ? 'Magnet: off, click for weak [Alt + M] [Ctrl]'
            : magnet === 'weak'
              ? 'Weak magnet: snaps to OHLC when close, click for strong [Alt + M] [Ctrl]'
              : 'Strong magnet: always snaps to nearest OHLC, click to turn off [Alt + M] [Ctrl]'
        }
        onClick={() => setMagnet(magnet === 'off' ? 'weak' : magnet === 'weak' ? 'strong' : 'off')}
        className={toggleCls(magnet !== 'off') + ' relative'}
      >
        <Icon name="magnet" rail />
        {magnet !== 'off' && (
          <span className="absolute bottom-0.5 end-0.5 text-[8px] font-bold leading-none text-accent">
            {magnet === 'weak' ? 'W' : 'S'}
          </span>
        )}
      </button>
      <button
        type="button"
        title={lockAll ? 'Unlock all drawings' : 'Lock all drawings'}
        onClick={() => setLockAll(!lockAll)}
        className={toggleCls(lockAll)}
      >
        <Icon name={lockAll ? 'lock' : 'unlock'} rail />
      </button>
      <button
        type="button"
        title={hideAll ? 'Show all drawings' : 'Hide all drawings'}
        onClick={() => setHideAll(!hideAll)}
        className={toggleCls(hideAll)}
      >
        <Icon name={hideAll ? 'eye-off' : 'eye'} rail />
      </button>
      <button
        type="button"
        title="Remove all drawings [Ctrl + Backspace]"
        onClick={clearAll}
        className={btnBase}
      >
        <Icon name="trash-2" rail />
      </button>
    </div>
  )
}

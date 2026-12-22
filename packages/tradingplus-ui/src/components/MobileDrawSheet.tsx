import { useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { Icon } from './Icon'
import { Chip } from './Chip'
import { fieldCls } from './Field'
import { TOOL_GROUPS, TOOL_ICONS, TOOL_LABELS } from './toolMeta'
import { useStore } from '../state/store'
import type { ToolType } from '../state/store'
import { Card, Section, SheetFrame } from './mobileNavParts'

/** Drawing tools sheet. Stays mounted so the search and tab survive closing. */
export function MobileDrawSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState('Favorites')
  const s = useStore(
    useShallow((st) => ({
      favTools: st.favTools,
      tool: st.tool,
      setTool: st.setTool,
      toggleFavTool: st.toggleFavTool,
      magnet: st.magnet,
      setMagnet: st.setMagnet,
      lockAll: st.lockAll,
      setLockAll: st.setLockAll,
      hideAll: st.hideAll,
      setHideAll: st.setHideAll,
      clearAll: st.clearAll,
      favBarHidden: st.favBarHidden,
      setFavBarHidden: st.setFavBarHidden
    }))
  )
  if (!open) return null
  const q = query.trim().toLowerCase()
  const tools = TOOL_GROUPS.flatMap((g) => g.tools.map((id) => ({ id, group: g.label }))).filter(
    ({ id, group }) => {
      if (q) return TOOL_LABELS[id].toLowerCase().includes(q)
      return tab === 'Favorites' ? s.favTools.includes(id) : group === tab
    }
  )
  const pickTool = (id: ToolType) => {
    s.setTool(s.tool === id ? 'cursor' : id)
    onClose()
  }

  return (
    <SheetFrame title="Drawings" onClose={onClose} fixed>
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search drawing tools"
        aria-label="Search drawing tools"
        className={fieldCls() + ' !h-10 w-full !text-base'}
      />
      <div className="no-scrollbar -mx-3 mt-3 flex gap-1.5 overflow-x-auto px-3">
        {['Favorites', ...TOOL_GROUPS.map((g) => g.label)].map((name) => (
          <Chip key={name} active={tab === name && !q} onClick={() => setTab(name)}>
            {name}
          </Chip>
        ))}
      </div>
      <Section>Tools</Section>
      {tools.length === 0 && (
        <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-xs text-muted">
          {tab === 'Favorites' && !q ? 'Star a tool to pin it here' : 'No tools found'}
        </p>
      )}
      <div className="grid grid-cols-3 gap-2">
        {tools.map(({ id }) => (
          <div key={id} className="relative">
            <Card
              icon={TOOL_ICONS[id]}
              label={TOOL_LABELS[id]}
              active={s.tool === id}
              onClick={() => pickTool(id)}
            />
            <button
              type="button"
              aria-label={'Favorite ' + TOOL_LABELS[id]}
              onClick={() => s.toggleFavTool(id)}
              className="absolute end-0 top-0 flex h-9 w-9 items-center justify-center text-muted"
            >
              <Icon
                name="star"
                size={14}
                fill={s.favTools.includes(id) ? 'currentColor' : 'none'}
                className={s.favTools.includes(id) ? 'text-fg' : ''}
              />
            </button>
          </div>
        ))}
      </div>
      <Section>Options</Section>
      <div className="grid grid-cols-4 gap-2">
        <Card
          icon="magnet"
          label={'Magnet ' + s.magnet}
          active={s.magnet !== 'off'}
          onClick={() =>
            s.setMagnet(s.magnet === 'off' ? 'weak' : s.magnet === 'weak' ? 'strong' : 'off')
          }
        />
        <Card
          icon={s.lockAll ? 'lock' : 'unlock'}
          label="Lock all"
          active={s.lockAll}
          onClick={() => s.setLockAll(!s.lockAll)}
        />
        <Card
          icon={s.hideAll ? 'eye-off' : 'eye'}
          label="Hide all"
          active={s.hideAll}
          onClick={() => s.setHideAll(!s.hideAll)}
        />
        <Card
          icon="trash-2"
          label="Remove all"
          onClick={() => {
            onClose()
            s.clearAll()
          }}
        />
      </div>
      <label className="mt-3 flex min-h-11 items-center justify-between rounded-lg border border-border px-3 text-xs text-fg">
        Show favorites on chart
        <input
          type="checkbox"
          checked={!s.favBarHidden}
          onChange={() => s.setFavBarHidden(!s.favBarHidden)}
          className="op-check"
        />
      </label>
    </SheetFrame>
  )
}

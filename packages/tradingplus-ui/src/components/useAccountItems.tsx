import { useState } from 'react'
import { Icon } from './Icon'
import { Modal } from './Modal'
import { PopupItem } from './Popup'
import { ProviderIcon } from './ProviderIcon'
import { amount } from './TradeCard'
import { TradeSettingsDialog } from './TradeSettingsDialog'
import type { AccountRow } from './useAccountRows'

const rowAction = 'rounded p-1 text-muted'
// the buttons show on hover, over the figure; touch screens have no hover, so there they sit beside it
const rowActions =
  'invisible flex items-center rounded-md bg-raised group-focus-within:visible group-hover:visible max-md:visible max-md:bg-transparent'

/**
 * One row per account, the same in every account menu: pick it, its settings, its delete / log out.
 * `dialogs` must be rendered outside the menu, which closes on every click.
 */
export function useAccountItems(rows: AccountRow[], close: () => void, shown?: number) {
  const [settings, setSettings] = useState(false)
  const [removing, setRemoving] = useState<string | null>(null)
  const doomed = rows.find((r) => r.id === removing)

  const pick = (fn: () => void) => () => {
    close()
    fn()
  }

  const item = (r: AccountRow) => {
    const figure = r.active ? (shown ?? r.value) : r.value
    return (
      <PopupItem
        key={r.id}
        active={r.active}
        className={
          '!py-2 ' +
          (r.settings && r.remove
            ? '!pe-2 max-md:!pe-16'
            : r.settings || r.remove
              ? '!pe-2 max-md:!pe-10'
              : '')
        }
        icon={
          <span
            className={
              'flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold ' +
              (r.active ? 'bg-accent text-on-accent' : 'bg-raised text-fg')
            }
          >
            {r.broker ? (
              <ProviderIcon id={r.broker} name={r.name} size={28} />
            ) : (
              r.name.slice(0, 1).toUpperCase()
            )}
          </span>
        }
        onClick={pick(r.select)}
        action={
          (r.settings || r.remove) && (
            <span className={rowActions}>
              {r.settings && (
                <button
                  type="button"
                  title="Settings"
                  aria-label={'Settings of ' + r.name}
                  onClick={pick(() => {
                    // the settings are those of the shown account
                    r.select()
                    setSettings(true)
                  })}
                  className={rowAction + ' hover:text-fg'}
                >
                  <Icon name="settings" size={14} />
                </button>
              )}
              {r.remove && (
                <button
                  type="button"
                  title={r.remove.label}
                  aria-label={r.remove.label + ' ' + r.name}
                  onClick={pick(() => setRemoving(r.id))}
                  className={rowAction + ' hover:text-down'}
                >
                  <Icon name={r.remove.icon} size={14} />
                </button>
              )}
            </span>
          )
        }
      >
        <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
          <span className="min-w-0 leading-tight">
            <span className="block truncate">{r.name}</span>
            <span className={'block truncate text-[10px] text-muted'}>{r.sub}</span>
          </span>
          {figure !== undefined && (
            <span
              className={
                'shrink-0 font-mono text-[11px] ' +
                (r.settings || r.remove
                  ? 'group-focus-within:invisible group-hover:invisible max-md:!visible'
                  : '')
              }
            >
              {(figure < 0 ? '-' : '') + amount(Math.abs(figure))}
            </span>
          )}
        </span>
      </PopupItem>
    )
  }

  const dialogs = (
    <>
      {settings && <TradeSettingsDialog onClose={() => setSettings(false)} />}
      {doomed?.remove && (
        <Modal
          title={doomed.remove.label}
          onClose={() => setRemoving(null)}
          onCancel={() => setRemoving(null)}
          onOk={() => {
            doomed.remove?.run()
            setRemoving(null)
          }}
          okLabel={doomed.remove.label}
          danger
          width="w-80"
          align="center"
        >
          <p className="text-sm text-fg">
            {doomed.name}: {doomed.remove.warning}
          </p>
        </Modal>
      )}
    </>
  )

  return { item, dialogs }
}

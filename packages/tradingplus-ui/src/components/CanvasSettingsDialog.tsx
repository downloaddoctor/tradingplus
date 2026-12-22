import { fieldCls, GHOST_BTN } from './Field'

import { useState } from 'react'
import { THEME_DEFAULTS, useStore } from '../state/store'
import { Dropdown } from './Dropdown'
import type { CanvasSettings } from '../state/store'
import { TIMEZONES } from '../bars/timezones'
import { fireTestToasts } from './AlertToasts'
import { Icon } from './Icon'
import { Popup, PopupItem } from './Popup'
import { Modal } from './Modal'
import { CheckRow, Color, Row, label, section } from './canvasSettingsParts'
import { EditorPage, ThemePage } from './canvasThemePages'
import { gridFor } from '../state/persist'
import { PopupGallery, TestDialogButtons } from './ModalGallery'

const ALL_PAGES = ['Theme', 'Editor', 'Symbol', 'Scales', 'Canvas', 'Alerts', 'Testing'] as const
// the Testing page exists only with ?testing=true in the address
const TESTING = new URLSearchParams(window.location.search).get('testing') === 'true'
const PAGES = ALL_PAGES.filter((p) => TESTING || p !== 'Testing')
type Page = (typeof ALL_PAGES)[number]
const PRECISIONS = ['default', '0', '1', '2', '3', '4', '5', '6', '7', '8']

const numField = 'w-24 ' + fieldCls()
const selCls = 'w-48 max-md:w-40 ' + fieldCls()
const ghostBtn = GHOST_BTN

const ICONS: Record<Page, string> = {
  Symbol: 'candlestick-chart',
  Scales: 'ruler-dimension-line',
  Canvas: 'pen-line',
  Theme: 'palette',
  Editor: 'code-xml',
  Alerts: 'alarm-clock',
  Testing: 'flask-conical'
}

// Settings modal: icon sidebar + page content, Template/Cancel/Ok footer
// (drafts apply on Ok).
export function CanvasSettingsDialog({
  panStep,
  onPanStep,
  panStepOptions
}: {
  panStep: number
  onPanStep: (n: number) => void
  panStepOptions: number[]
}) {
  const open = useStore((s) => s.canvasSettingsOpen)
  const saved = useStore((s) => s.canvasSettings)
  const [draft, setDraft] = useState<CanvasSettings | null>(null)
  const [panDraft, setPanDraft] = useState<number | null>(null)
  const [page, setPage] = useState<Page>('Theme')
  const [menu, setMenu] = useState(false)
  const keepSaved = useStore((s) => s.keepLeftEdge)
  const [keepDraft, setKeepDraft] = useState<boolean | null>(null)
  const theme = useStore((s) => s.theme)
  if (!open) return null
  const keepCur = keepDraft ?? keepSaved
  const cur = draft ?? saved
  const panCur = panDraft ?? panStep
  const set = (patch: Partial<CanvasSettings>) => setDraft({ ...cur, ...patch })
  const check = (k: keyof CanvasSettings) => (
    <input
      type="checkbox"
      checked={Boolean(cur[k])}
      onChange={(e) => set({ [k]: e.target.checked } as Partial<CanvasSettings>)}
      className="op-check"
    />
  )
  const close = () => {
    setDraft(null)
    setPanDraft(null)
    setKeepDraft(null)
    setMenu(false)
    setPage('Theme')
    useStore.getState().setCanvasSettingsOpen(false)
  }
  const num = (k: keyof CanvasSettings, min: number, max: number) => (
    <input
      type="number"
      min={min}
      max={max}
      value={Number(cur[k])}
      onChange={(e) => {
        const v = Number(e.target.value)
        if (Number.isFinite(v))
          set({ [k]: Math.min(max, Math.max(min, v)) } as Partial<CanvasSettings>)
      }}
      className={numField}
    />
  )

  return (
    <Modal
      title="Settings"
      onClose={close}
      width="w-[732px]"
      growOnly
      bodyClassName="flex p-0"
      footerLeft={
        <div className="relative">
          <button
            type="button"
            onClick={() => setMenu((v) => !v)}
            className={'flex items-center gap-2 ' + GHOST_BTN}
          >
            Template
            <Icon name="chevron-down" size={14} />
          </button>
          {menu && (
            <Popup onClose={() => setMenu(false)} className="bottom-full start-0 mb-1 w-44">
              <PopupItem
                onClick={() => {
                  setDraft({ ...THEME_DEFAULTS[theme] })
                  setMenu(false)
                }}
              >
                Reset settings
              </PopupItem>
            </Popup>
          )}
        </div>
      }
      onCancel={close}
      onOk={() => {
        useStore.getState().setCanvasSettings(cur)
        onPanStep(panCur)
        useStore.getState().setKeepLeftEdge(keepCur)
        close()
      }}
    >
      <div className="flex min-h-[min(340px,70vh)] flex-1 max-md:min-w-0 max-md:flex-col">
        <nav className="flex w-[190px] shrink-0 flex-col gap-1 border-e border-line px-3 py-2 max-md:w-full max-md:flex-row max-md:overflow-x-auto max-md:border-b max-md:border-e-0 max-md:px-2 max-md:[scrollbar-width:none] max-md:[&_button]:shrink-0">
          {PAGES.map((n) => {
            const active = n === page
            return (
              <button
                key={n}
                type="button"
                onClick={() => setPage(n)}
                style={{ outline: 'none' }}
                className={
                  'flex items-center gap-3 rounded-lg px-3 py-2.5 text-start text-sm outline-none transition-colors focus-visible:ring-1 focus-visible:ring-accent max-md:min-w-[4.5rem] max-md:flex-col max-md:justify-center max-md:gap-1 max-md:px-2 max-md:py-2 max-md:text-center max-md:text-[11px] max-md:leading-tight ' +
                  (active
                    ? 'bg-accent/15 font-semibold text-strong'
                    : 'text-fg2 hover:bg-hover2 hover:text-strong')
                }
              >
                <Icon name={ICONS[n]} size={18} strokeWidth={1.6} className="shrink-0" />
                <span className="whitespace-nowrap">{n}</span>
              </button>
            )
          })}
        </nav>
        <div className="min-h-0 flex-1 overflow-auto scroll-area px-6 pb-3 max-md:px-3">
          {page === 'Symbol' && (
            <>
              <div className={section + ' !mt-2'}>Candles</div>
              <Row name="Body">
                {check('bodyOn')}
                <Color value={cur.bodyUp} onChange={(v) => set({ bodyUp: v })} />
                <Color value={cur.bodyDown} onChange={(v) => set({ bodyDown: v })} />
              </Row>
              <Row name="Wick">
                {check('wickOn')}
                <Color value={cur.wickUp} onChange={(v) => set({ wickUp: v })} />
                <Color value={cur.wickDown} onChange={(v) => set({ wickDown: v })} />
              </Row>
              <div className={section}>Data modification</div>
              <Row name="Precision">
                <Dropdown
                  value={cur.precision}
                  onChange={(v) => set({ precision: v })}
                  options={PRECISIONS.map((p) => ({
                    value: p,
                    label: p === 'default' ? 'Default' : p + ' decimals'
                  }))}
                  className={selCls}
                  variant="bare"
                />
              </Row>
              <Row name="Timezone">
                <Dropdown
                  value={cur.timezone}
                  onChange={(v) => set({ timezone: v })}
                  options={TIMEZONES.map((t) => ({ value: t.id, label: t.label }))}
                  className={selCls}
                  variant="bare"
                  menuWidth={280}
                />
              </Row>
            </>
          )}
          {page === 'Alerts' && (
            <>
              <div className={section + ' !mt-2'}>Chart line visibility</div>
              <CheckRow
                name="Alert lines"
                checked={cur.alertLines}
                onChange={(v) => set({ alertLines: v })}
              >
                <Color value={cur.alertLinesColor} onChange={(v) => set({ alertLinesColor: v })} />
              </CheckRow>
              <CheckRow
                name="Only active alerts"
                checked={cur.alertsOnlyActive}
                onChange={(v) => set({ alertsOnlyActive: v })}
              />
              <div className={section}>Notifications</div>
              <CheckRow
                name="Alert volume"
                checked={cur.alertVolumeOn}
                onChange={(v) => set({ alertVolumeOn: v })}
              >
                <Icon name="volume-2" size={16} strokeWidth={1.6} className="ms-1 text-fg2" />
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={cur.alertVolume}
                  disabled={!cur.alertVolumeOn}
                  onChange={(e) => set({ alertVolume: Number(e.target.value) })}
                  aria-label="Alert volume level"
                  className="op-range w-36"
                  style={{ '--fill': cur.alertVolume + '%' } as React.CSSProperties}
                />
              </CheckRow>
              <CheckRow
                name="Automatically hide toasts"
                checked={cur.toastAutoHide}
                onChange={(v) => set({ toastAutoHide: v })}
              >
                <span
                  title="Toast popups disappear on their own after 20 seconds"
                  className="flex h-4 w-4 cursor-help items-center justify-center rounded-full bg-border2 text-[10px] font-bold text-strong"
                >
                  ?
                </span>
              </CheckRow>
            </>
          )}
          {page === 'Theme' && <ThemePage onModeChange={() => setDraft(null)} />}
          {page === 'Editor' && <EditorPage />}
          {page === 'Testing' && (
            <>
              <div className={section + ' !mt-2'}>Test notifications</div>
              <Row name="Alert toast">
                <button type="button" onClick={() => fireTestToasts(1)} className={ghostBtn}>
                  Test toast
                </button>
                <button type="button" onClick={() => fireTestToasts(3)} className={ghostBtn}>
                  Test 3 toasts
                </button>
              </Row>
              <div className={section}>Test dialogs</div>
              <TestDialogButtons />
              <div className={section}>Popup list</div>
              <PopupGallery />
            </>
          )}
          {page === 'Canvas' && (
            <>
              <div className={section + ' !mt-2'}>Chart basic styles</div>
              <Row name="Background">
                <Color
                  value={cur.background}
                  onChange={(v) => set({ background: v, gridColor: gridFor(v) })}
                />
              </Row>
              <Row name="Vertical grid lines">
                {check('showGridX')}
                <Color value={cur.gridColor} onChange={(v) => set({ gridColor: v })} />
              </Row>
              <Row name="Horizontal grid lines">
                {check('showGridY')}
                <Color value={cur.gridColor} onChange={(v) => set({ gridColor: v })} />
              </Row>
              <Row name="Crosshair">
                <Color value={cur.crosshairColor} onChange={(v) => set({ crosshairColor: v })} />
              </Row>
              <div className={section}>Scales</div>
              <Row name="Text">
                <Color value={cur.textColor} onChange={(v) => set({ textColor: v })} />
                {num('textSize', 9, 20)}
              </Row>
              <div className={section}>Navigation</div>
              <Row name="Pan step">
                <Dropdown
                  value={panCur}
                  onChange={(v) => setPanDraft(v)}
                  options={panStepOptions.map((n) => ({ value: n, label: n + ' bars' }))}
                  className={numField}
                  variant="bare"
                />
              </Row>
              <div className={section}>Margins</div>
              <Row name="Top">
                {num('marginTop', 0, 50)}
                <span className={label}>%</span>
              </Row>
              <Row name="Bottom">
                {num('marginBottom', 0, 50)}
                <span className={label}>%</span>
              </Row>
              <Row name="Right">
                {num('marginRight', 0, 50)}
                <span className={label}>%</span>
              </Row>
            </>
          )}
          {page === 'Scales' && (
            <>
              <div className={section + ' !mt-2'}>Scales</div>
              <CheckRow
                name="Keep chart center position when changing interval"
                checked={keepCur}
                onChange={(v) => setKeepDraft(v)}
              />
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}

import { GHOST_BTN } from './Field'
import { fireAllTestToasts, fireTestToasts } from './AlertToasts'
import { Row, section } from './canvasSettingsParts'
import { PopupGallery, TestDialogButtons } from './ModalGallery'

// Dev-only Settings → Testing page (?testing=true). Loaded lazily by CanvasSettingsDialog,
// so the test helpers never ship in the settings chunk for normal users.
export function TestingPage() {
  return (
    <>
      <div className={section + ' !mt-2'}>Test notifications</div>
      <Row name="Alert toast">
        <button type="button" onClick={() => fireTestToasts(1)} className={GHOST_BTN}>
          Test toast
        </button>
        <button type="button" onClick={() => fireTestToasts(3)} className={GHOST_BTN}>
          Test 3 toasts
        </button>
      </Row>
      <Row name="Every toast kind">
        <button type="button" onClick={fireAllTestToasts} className={GHOST_BTN}>
          Show all samples
        </button>
      </Row>
      <div className={section}>Test dialogs</div>
      <TestDialogButtons />
      <div className={section}>Popup list</div>
      <PopupGallery />
    </>
  )
}

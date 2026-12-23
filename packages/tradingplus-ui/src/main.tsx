import { bus } from './data'
import { firePriceToast } from './alerts/toastEvents'
import React, { Profiler } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { LAB } from './dev/testLab'
import { TestLabPanel } from './components/TestLabPanel'
import './styles.css'
import { useStore } from './state/store'
import { installA11y } from './a11y'
import { ErrorBoundary } from './components/ErrorBoundary'
import { initNotifications } from './alerts/notify'
import { loadDrawings, loadKv, saveKv } from './data/storage'
import { markReady } from './data/hydration'
import { session } from './data'
import { installLiveSync } from './sync/liveSync'
// brokers register before the first render: symbol checks, icons and order routing read the registry
import './trading/brokers'
import type { Drawing, DrawingTemplate } from './state/store'

// Restore drawing templates (and per-tool defaults), then persist on change.
void loadKv<{ templates: DrawingTemplate[]; defaults: Record<string, string> }>('templates', {
  templates: [],
  defaults: {}
}).then((saved) => {
  useStore.setState({
    drawingTemplates: Array.isArray(saved.templates) ? saved.templates : [],
    defaultTemplates: saved.defaults ?? {}
  })
  markReady('templates')
  let lastT = useStore.getState().drawingTemplates
  let lastD = useStore.getState().defaultTemplates
  useStore.subscribe((state) => {
    if (state.drawingTemplates === lastT && state.defaultTemplates === lastD) return
    lastT = state.drawingTemplates
    lastD = state.defaultTemplates
    void saveKv('templates', { templates: lastT, defaults: lastD })
  })
})

// Restore persisted drawings, then save on every change (IndexedDB, offline-safe).
void Promise.all([loadDrawings(), loadKv<Record<string, Drawing[]>>('drawingsBySymbol', {})]).then(
  ([saved, savedMap]) => {
    const known = new Set([
      'trendline',
      'hline',
      'vline',
      'fib',
      'rect',
      'channel',
      'path',
      'dateprice',
      'long',
      'short'
    ])
    const kept = saved.filter((d) => known.has(d.tool))
    // Per-symbol drawings; the old single list ('drawings') migrates to the first symbol shown.
    const map: Record<string, Drawing[]> = {}
    if (savedMap && typeof savedMap === 'object' && !Array.isArray(savedMap)) {
      for (const [sym, list] of Object.entries(savedMap)) {
        if (Array.isArray(list)) map[sym] = list.filter((d) => known.has(d.tool))
      }
    }
    const cur = useStore.getState()
    if (Object.keys(map).length === 0 && kept.length > 0) {
      if (cur.chartSymbol) map[cur.chartSymbol] = kept
      else useStore.setState({ drawings: kept })
    }
    if (cur.chartSymbol) {
      useStore.setState({ drawingsBySymbol: map, drawings: map[cur.chartSymbol] ?? cur.drawings })
    } else {
      useStore.setState({ drawingsBySymbol: map })
    }
    markReady('drawings')
    let last = useStore.getState().drawings
    let lastSym = useStore.getState().chartSymbol
    let lastMap = useStore.getState().drawingsBySymbol
    const persist = () => {
      const s = useStore.getState()
      const all = s.chartSymbol
        ? { ...s.drawingsBySymbol, [s.chartSymbol]: s.drawings }
        : s.drawingsBySymbol
      void saveKv('drawingsBySymbol', all)
    }
    persist()
    useStore.subscribe((state) => {
      if (
        state.drawings === last &&
        state.chartSymbol === lastSym &&
        state.drawingsBySymbol === lastMap
      )
        return
      last = state.drawings
      lastSym = state.chartSymbol
      lastMap = state.drawingsBySymbol
      persist()
    })
  }
)

window.addEventListener('unhandledrejection', (e) => {
  console.error('unhandled rejection:', e.reason)
})

installA11y()
initNotifications()
installLiveSync()

// The Service Worker is registered in production builds (pnpm build → dist/) and in `--mode isolate`
// (pnpm dev:isolate). Plain dev skips it: it would precache Vite's dev assets, break HMR and keep serving
// stale bundles, so leftover registrations are cleaned up instead.
const swSupported = 'serviceWorker' in navigator
const swEnabled = swSupported && (import.meta.env.PROD || import.meta.env.MODE === 'isolate')
const hadController = swSupported && !!navigator.serviceWorker.controller
const readFlag = () => {
  try {
    return !!session.get('coi-reload')
  } catch {
    return true
  }
}
const setFlag = () => {
  try {
    session.set('coi-reload', '1')
  } catch {
    // Storage blocked: readFlag() already reports true, so no reload loop is possible.
  }
}

// First visit: the page was loaded without COOP/COEP (sw.js adds them). Hold the first render behind a
// small splash until the SW takes control, then reload once so the app starts cross-origin isolated.
// The session flag stops browsers that never isolate (Safari) from reloading in a loop.
const gate = swEnabled && !hadController && !window.crossOriginIsolated && !readFlag()

const mount = () => {
  createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <ErrorBoundary>
        {new URLSearchParams(window.location.search).get('bench') === '1' ? (
          <Profiler
            id="app"
            onRender={(_id, _phase, ms) => {
              const p = ((
                window as unknown as { __rprof?: { n: number; sum: number; max: number } }
              ).__rprof ??= {
                n: 0,
                sum: 0,
                max: 0
              })
              p.n++
              p.sum += ms
              if (ms > p.max) p.max = ms
            }}
          >
            <App />
          </Profiler>
        ) : (
          <App />
        )}
        {LAB && <TestLabPanel />}
      </ErrorBoundary>
    </React.StrictMode>
  )
}

let reloading = false
const registerSw = () => {
  // A new service worker takes control right after install (skipWaiting + claim): reload once so the page
  // runs the new bundle (update) or becomes isolated (first visit).
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return
    if (!hadController && !gate && !(swEnabled && !window.crossOriginIsolated && !readFlag()))
      return
    reloading = true
    if (!hadController) setFlag()
    window.location.reload()
  })
  navigator.serviceWorker.register('./sw.js').catch(() => {
    // Registration is optional; the PWA install flow uses it at runtime.
  })
}

if (gate) {
  registerSw()
  // SW blocked or slow: render anyway with the plain-buffer fallback.
  window.setTimeout(() => {
    if (!reloading) mount()
  }, 4000)
} else {
  mount()
  if (swSupported) {
    window.addEventListener('load', () => {
      if (swEnabled) {
        registerSw()
      } else {
        // Dev: unregister any SW left over from a previous production visit.
        void navigator.serviceWorker.getRegistrations().then((regs) => {
          for (const reg of regs) void reg.unregister()
        })
      }
    })
  }
}

// ask the browser not to evict the offline data (IndexedDB, OPFS) under disk pressure
void navigator.storage?.persist?.().catch(() => false)

// a full or blocked storage must not fail silently: warn, at most once a minute
let storageWarnedAt = 0
bus.error.on((e) => {
  if (e.op !== 'write') return
  if (Date.now() - storageWarnedAt < 60_000) return
  storageWarnedAt = Date.now()
  firePriceToast(
    'Storage is full or blocked: recent changes may not be saved',
    undefined,
    'rejected',
    {
      head: 'Storage full',
      note: 'Storage is full or blocked: recent changes may not be saved'
    }
  )
})

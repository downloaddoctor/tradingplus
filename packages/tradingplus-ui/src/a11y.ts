// Global accessibility helpers, installed once from main.tsx.
//  - Modal focus trap: any [role=dialog][aria-modal=true] gets focus on open, Tab cycles inside it,
//    and focus returns to the previously focused element when it closes.
//  - Icon-only buttons and inputs without an accessible name get aria-label from their title.
//  - document lang/dir follow ?lang= / ?dir= (dir=rtl for right-to-left checks), default en/ltr.

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

function openDialogs(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]'))
}

function focusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.offsetParent !== null || el === document.activeElement
  )
}

function labelControls(root: ParentNode) {
  for (const el of Array.from(root.querySelectorAll<HTMLElement>('button,[role="button"]'))) {
    if (el.hasAttribute('aria-label') || el.hasAttribute('aria-labelledby')) continue
    const title = el.getAttribute('title')
    if (title && !(el.textContent ?? '').trim()) el.setAttribute('aria-label', title)
    else if (title && (el.textContent ?? '').trim().length < 2) el.setAttribute('aria-label', title)
  }
  for (const el of Array.from(root.querySelectorAll<HTMLElement>('input,select,textarea'))) {
    if (el.hasAttribute('aria-label') || el.hasAttribute('aria-labelledby')) continue
    const title = el.getAttribute('title')
    if (title) el.setAttribute('aria-label', title)
  }
}

export function installA11y(): void {
  const q = new URLSearchParams(window.location.search)
  document.documentElement.lang = q.get('lang') || 'en'
  document.documentElement.dir = q.get('dir') === 'rtl' ? 'rtl' : 'ltr'

  // Block browser zoom (pinch on a trackpad arrives as ctrl+wheel; Safari uses gesture events, and Ctrl +/-/0 zoom the page). Chart canvases and axes handle their own wheel events.
  window.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey) e.preventDefault()
    },
    { passive: false, capture: true }
  )

  const restore = new Map<HTMLElement, HTMLElement | null>()
  let scheduled = false
  const scan = () => {
    scheduled = false
    labelControls(document.body)
    const open = openDialogs()
    for (const d of open) {
      if (restore.has(d)) continue
      restore.set(d, document.activeElement as HTMLElement | null)
      if (!d.hasAttribute('tabindex')) d.setAttribute('tabindex', '-1')
      if (!d.contains(document.activeElement)) (focusables(d)[0] ?? d).focus()
    }
    for (const [d, prev] of Array.from(restore)) {
      if (!d.isConnected) {
        restore.delete(d)
        if (prev && prev.isConnected) prev.focus()
      }
    }
  }
  const queue = () => {
    if (scheduled) return
    scheduled = true
    requestAnimationFrame(scan)
  }
  new MutationObserver(queue).observe(document.body, { childList: true, subtree: true })
  queue()

  // Esc closes an open dropdown menu (their click-away backdrops are fixed inset-0 z-30/z-20 layers).
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || openDialogs().length > 0) return
    const t = e.target as HTMLElement | null
    if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return
    const layers = document.querySelectorAll<HTMLElement>(
      'div.fixed.inset-0.z-30,div.fixed.inset-0.z-20'
    )
    const top = layers[layers.length - 1]
    if (top) top.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
  })

  // Arrow/Home/End navigation inside an open dropdown (menu panel = sibling after its backdrop).
  document.addEventListener('keydown', (e) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) || openDialogs().length > 0) return
    const t = e.target as HTMLElement | null
    if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return
    const layers = document.querySelectorAll<HTMLElement>(
      'div.fixed.inset-0.z-10,div.fixed.inset-0.z-20,div.fixed.inset-0.z-30'
    )
    const menu = layers[layers.length - 1]?.nextElementSibling as HTMLElement | null
    if (!menu) return
    const items = Array.from(menu.querySelectorAll<HTMLElement>('button:not([disabled])'))
    if (items.length === 0) return
    const i = items.indexOf(document.activeElement as HTMLElement)
    let next: number
    if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = items.length - 1
    else if (e.key === 'ArrowDown') next = i < 0 ? 0 : (i + 1) % items.length
    else next = i < 0 ? items.length - 1 : (i - 1 + items.length) % items.length
    e.preventDefault()
    items[next].focus()
  })

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return
    const open = openDialogs()
    const d = open[open.length - 1]
    if (!d) return
    const items = focusables(d)
    if (items.length === 0) {
      e.preventDefault()
      d.focus()
      return
    }
    const first = items[0]
    const last = items[items.length - 1]
    const active = document.activeElement
    if (!d.contains(active)) {
      e.preventDefault()
      first.focus()
    } else if (e.shiftKey && (active === first || active === d)) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && active === last) {
      e.preventDefault()
      first.focus()
    }
  })
}

// Browser notifications for alerts. Uses the service worker registration when there is one (works on
// mobile and in installed PWAs), else a plain Notification.

function notifyPermission(): NotificationPermission | 'unsupported' {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission
}

export async function requestNotifyPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof Notification === 'undefined') return 'unsupported'
  if (Notification.permission !== 'default') return Notification.permission
  try {
    return await Notification.requestPermission()
  } catch {
    return Notification.permission
  }
}

/**
 * Asks for notification permission on the first click (browsers need a user gesture) and drops what the removed
 * background alert check left behind. Price alerts fire only while the page is open.
 */
export function initNotifications(): void {
  if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
    const ask = () => {
      window.removeEventListener('pointerdown', ask)
      void requestNotifyPermission()
    }
    window.addEventListener('pointerdown', ask)
  }
  try {
    indexedDB.deleteDatabase('tradingplus-bg')
  } catch {
    // IndexedDB unavailable
  }
  if ('serviceWorker' in navigator) {
    type Periodic = { periodicSync?: { unregister: (tag: string) => Promise<void> } }
    void navigator.serviceWorker
      .getRegistration()
      .then((r) =>
        (r as unknown as Periodic | undefined)?.periodicSync?.unregister('tradingplus-alerts')
      )
      .catch(() => {})
  }
}

/** True when the user is not looking at the page, so a system notification adds value over the toast. */
export function pageUnseen(): boolean {
  return document.visibilityState !== 'visible' || !document.hasFocus()
}

export async function showNotification(title: string, body: string, tag?: string): Promise<void> {
  if (notifyPermission() !== 'granted') return
  const opts: NotificationOptions = {
    body,
    tag,
    icon: './icons/icon-192.png',
    badge: './icons/icon-192.png'
  }
  try {
    const reg =
      'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null
    if (reg) await reg.showNotification(title, opts)
    else new Notification(title, opts)
  } catch {
    // notifications blocked: the in-page toast still shows
  }
}

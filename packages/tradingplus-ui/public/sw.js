const VERSION = '__BUILD_VERSION__'
// Dev (vite --mode isolate): build placeholders are not injected, so only add the isolation headers and
// pass everything through to the network. No precache or cache-first, or stale modules would break HMR.
const DEV = VERSION.startsWith('__')
// Google Fonts (Inter) stay on the CDN but are cached at runtime, so after the first online visit the font
// also works offline and nothing font-related is hosted with the app. Survives version bumps.
const FONT_CACHE = 'tradingplus-fonts'
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com']
const PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/providers/binance.png',
  './icons/providers/yahoo.png',
  './icons/providers/upstox.png',
  './icons/providers/navia.png'
  // __ASSET_PLACEHOLDER__
]

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) if ('focus' in c) return c.focus()
      return self.clients.openWindow('./')
    })
  )
})

// Cross-origin isolation shim (coi-serviceworker): GitHub Pages cannot send COOP/COEP, so every response
// served through this worker gets them added. 'credentialless' keeps cross-origin subresources and embedded
// frames working without CORP opt-in (Chrome/Edge 96+, Firefox 119+); other browsers stay non-isolated and
// barColumns.ts falls back to plain buffers. Applied at serve time, so cached copies stay untouched.
const isolate = (response) => {
  if (
    !response ||
    response.status === 0 ||
    response.type === 'opaque' ||
    response.type === 'opaqueredirect'
  ) {
    return response
  }
  const headers = new Headers(response.headers)
  headers.set('Cross-Origin-Embedder-Policy', 'credentialless')
  headers.set('Cross-Origin-Opener-Policy', 'same-origin')
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  })
}

self.addEventListener('install', (event) => {
  if (DEV) {
    event.waitUntil(self.skipWaiting())
    return
  }
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== VERSION && key !== FONT_CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  // Font CDN: cache-first with background refresh (stale-while-revalidate).
  if (!DEV && FONT_HOSTS.includes(url.hostname)) {
    event.respondWith(
      caches.open(FONT_CACHE).then((cache) =>
        cache.match(request).then((cached) => {
          const refresh = fetch(request)
            .then((response) => {
              if (response.ok) cache.put(request, response.clone())
              return response
            })
            .catch(() => cached)
          return cached || refresh
        })
      )
    )
    return
  }
  // Provider APIs (Binance) are cross-origin: never cache or proxy them, or klines/quotes would go stale.
  if (url.origin !== self.location.origin) return
  if (DEV) {
    if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') return
    event.respondWith(fetch(request).then(isolate))
    return
  }
  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') return

  // Page loads go network-first so a new build is never hidden behind a stale cached index.html
  // (which would keep loading the previous hashed bundles and workers).
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone()
          caches.open(VERSION).then((cache) => cache.put('./index.html', copy))
          return isolate(response)
        })
        .catch(() => caches.match('./index.html').then(isolate))
    )
    return
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return isolate(cached)

      return fetch(request)
        .then((response) => {
          if (response.ok && response.status !== 206) {
            const copy = response.clone()
            caches.open(VERSION).then((cache) => cache.put(request, copy))
          }
          return isolate(response)
        })
        .catch(() => caches.match('./index.html').then(isolate))
    })
  )
})

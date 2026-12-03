// BrainWaves' service worker (hosted web app only): makes it installable and lets it open
// without a connection. The app itself (HTML, scripts, styles, fonts, icons) is cached; the API
// (/api/…) never is, so notes always come from the server.
const VERSION = 'bw-v2'
const SHELL = ['/', '/manifest.webmanifest', '/icon.svg', '/icons/icon-192.png', '/icons/icon-512.png']

/** Keep a copy of a response. The copy is made right away, before the page reads the original:
 * a response's body can be read only once. */
function keep(key, res) {
  if (!res.ok || res.type !== 'basic') return
  const copy = res.clone()
  caches.open(VERSION).then((c) => c.put(key, copy)).catch(() => {})
}

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  const url = new URL(req.url)
  // The API, and /version.json (which version the server has now), always from the server.
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/') || url.pathname === '/healthz' || url.pathname === '/version.json') return

  // Pages (the app, /share): the network first, so a new version shows up; offline, the cached app.
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          // The table's screen (a popup) is a page of its own, not the app.
          if (url.pathname !== '/screen.html') keep('/', res)
          return res
        })
        .catch(() => caches.match('/')),
    )
    return
  }

  // Built files have content hashes in their names: cache them for good.
  if (url.pathname.startsWith('/assets/')) {
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            keep(req, res)
            return res
          }),
      ),
    )
    return
  }

  // Anything else (icons, fonts): the cache, refreshed in the background.
  e.respondWith(
    caches.match(req).then((hit) => {
      const fresh = fetch(req)
        .then((res) => {
          keep(req, res)
          return res
        })
        .catch(() => hit)
      return hit || fresh
    }),
  )
})

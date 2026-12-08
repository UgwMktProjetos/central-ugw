// Service worker — PWA instalável + notificações push
// Caminhos relativos à pasta do app (registration.scope): funciona na raiz (Netlify) e em subpasta (GitHub Pages)
const CACHE = 'cc-v3-ugw'
const SHELL = ['./', './index.html', './manifest.webmanifest', './logo-ugw.png', './favicon-64.png', './icon-192.png', './icon-512.png']
const abs = (u) => new URL(String(u || './').replace(/^\//, ''), self.registration.scope).href

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {}))
  self.skipWaiting()
})
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))))
  self.clients.claim()
})

// rede primeiro; cai para o cache quando offline (só GET do próprio app)
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin) return
  e.respondWith(
    fetch(e.request)
      .then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r })
      .catch(() => caches.match(e.request).then((r) => r || caches.match(abs('./index.html')))),
  )
})

self.addEventListener('push', (e) => {
  let p = {}
  try { p = e.data.json() } catch { p = { title: 'Central de Contingência', body: e.data?.text() } }
  e.waitUntil(self.registration.showNotification(p.title || 'Central de Contingência', {
    body: p.body,
    tag: p.tag,
    renotify: true,
    requireInteraction: !!p.urgent,
    icon: abs('icon-192.png'),
    badge: abs('icon-192.png'),
    vibrate: [300, 100, 300, 100, 300],
    silent: false,
    data: { url: abs(p.url) },
  }))
})

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const url = abs(e.notification.data?.url)
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const chip = new URL(url).searchParams.get('chip')
    for (const c of all) {
      if (c.url.startsWith(self.registration.scope)) { await c.focus(); if (chip) c.postMessage({ chip }); return }
    }
    await self.clients.openWindow(url)
  })())
})

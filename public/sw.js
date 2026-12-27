// Caches the app itself so billing works with no internet. Your data is not here; it lives in IndexedDB.
const CACHE = 'galla-v15'
// Each address once: addAll fails on a repeated one, and then nothing works offline.
const links = (text, re) => [...new Set([...text.matchAll(re)].map(m => m[1]))]
self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(CACHE)
  const res = await fetch('/', { cache: 'reload' })
  const html = await res.clone().text()
  await c.put('/', res)
  const assets = links(html, /(?:src|href)="(\/[^"]+)"/g)
  await c.addAll(assets)
  for (const css of assets.filter(a => a.endsWith('.css'))) {
    const text = await (await c.match(css)).text()
    await c.addAll(links(text, /url\(([^)'"]+\.woff2)\)/g))
  }
  self.skipWaiting()
})()))
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('galla-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())))
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url)
  if (e.request.method !== 'GET' || u.origin !== location.origin) return
  if (e.request.mode === 'navigate') {
    // On a weak signal the saved app opens after 3 seconds instead of waiting.
    const saved = () => caches.match('/', { ignoreVary: true })
    const fresh = fetch(e.request).then(r => { if (r.ok) { const k = r.clone(); caches.open(CACHE).then(c => c.put('/', k)) } return r })
    const slow = new Promise(ok => setTimeout(ok, 3000)).then(saved).then(r => r || fresh)
    e.respondWith(Promise.race([fresh, slow]).catch(saved).then(r => r || fresh))
    return
  }
  e.respondWith(caches.match(e.request, { ignoreVary: true }).then(hit => hit || fetch(e.request).then(r => { if (r.ok && u.pathname.startsWith('/assets/')) { const k = r.clone(); caches.open(CACHE).then(c => c.put(e.request, k)) } return r })))
})

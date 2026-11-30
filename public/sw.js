// DabbaDesk service worker: app shell cache + WhatsApp voice-note share target.
const SHELL = 'dd-shell-v35';
const ASSETS = ['/', '/app', '/landing.js', '/index.html', '/app.js', '/i18n.js', '/style.css', '/manifest.webmanifest', '/icons/icon.svg', '/icons/icon-192.png', '/vendor/phosphor/regular.css', '/vendor/phosphor/bold.css', '/vendor/phosphor/fill.css', '/vendor/phosphor/Phosphor.woff2', '/vendor/phosphor/Phosphor-Bold.woff2', '/vendor/phosphor/Phosphor-Fill.woff2'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('dd-shell') && k !== SHELL).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method === 'POST' && url.pathname === '/share-target') {
    e.respondWith((async () => {
      try {
        const form = await e.request.formData();
        const file = form.get('audio');
        // only a share from the phone itself (no foreign Origin), only audio, only up to 8 MB like /api/stt
        // shortcut: Origin 'null' is allowed because the OS share may send it; she still confirms every change
        const origin = e.request.headers.get('origin');
        const sameSite = !origin || origin === 'null' || origin === location.origin;
        if (sameSite && file && typeof file !== 'string' && /^audio\/|^application\/ogg|^$/.test(file.type) && file.size <= 8 * 1024 * 1024) {
          const cache = await caches.open('dd-share');
          await cache.put('/shared-audio', new Response(file, { headers: { 'content-type': file.type || 'audio/ogg' } }));
        }
      } catch { /* fall through */ }
      return Response.redirect('/app?shared=1', 303);
    })());
    return;
  }
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  // network first for the shell so updates arrive; cache when offline
  e.respondWith(fetch(e.request).then(res => {
    if (res.ok && ASSETS.includes(url.pathname)) { const copy = res.clone(); caches.open(SHELL).then(c => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request).then(r => r || caches.match('/index.html'))));
});

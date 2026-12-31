// offline: risponde dalla copia salvata e intanto la aggiorna
const CACHE = 'dot-v20';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('dot-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// promemoria mandati dal Worker
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(d.title || 'DOT', {
    body: d.body || 'È ora di allenarsi.', icon: 'icon-192.png', badge: 'icon-192.png', tag: 'dot-promemoria', lang: 'it'
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    .then(all => all.length ? all[0].focus() : self.clients.openWindow('./')));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // le richieste con ?v=... servono a controllare la versione: vanno sempre in rete
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.search) return;
  e.respondWith(caches.open(CACHE).then(async cache => {
    const saved = await cache.match(e.request);
    const fresh = fetch(e.request).then(res => {
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    });
    if (saved) { e.waitUntil(fresh.catch(() => {})); return saved; }
    return fresh;
  }));
});

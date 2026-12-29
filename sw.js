/* ============================================================
   sw.js — Service Worker PWA
   ------------------------------------------------------------
   - App shell lokal: cache-first (diperbarui di latar belakang)
   - CDN pustaka (fonts, chart, pdf, excel): stale-while-revalidate
   - Traffic Firebase (firestore/auth/storage) TIDAK disentuh SW —
     selalu jaringan langsung, agar tidak ada klaim "tersimpan"
     padahal hanya berada di cache.
   ============================================================ */

const VERSION = 'am-v1.0.0';
const SHELL_CACHE = `${VERSION}-shell`;
const CDN_CACHE = `${VERSION}-cdn`;

const SHELL_FILES = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png'
];

const CDN_HOSTS = [
  'fonts.googleapis.com',
  'fonts.gstatic.com',
  'cdn.jsdelivr.net',
  'www.gstatic.com/firebasejs'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(c => c.addAll(SHELL_FILES)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(k => !k.startsWith(VERSION)).map(k => caches.delete(k))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Biarkan request lintas-origin di luar daftar putih lewat tanpa disentuh
  const isShell = url.origin === location.origin;
  const isCdn = CDN_HOSTS.includes(url.hostname);
  if (!isShell && !isCdn) return;

  if (isShell) {
    // Cache-first dengan refresh latar belakang
    event.respondWith(
      caches.match(req, { ignoreSearch: true }).then(cached => {
        const fetchPromise = fetch(req).then(res => {
          if (res.ok) caches.open(SHELL_CACHE).then(c => c.put(req, res.clone()));
          return res;
        }).catch(() => cached);
        return cached || fetchPromise;
      })
    );
    return;
  }

  // CDN: stale-while-revalidate
  event.respondWith(
    caches.open(CDN_CACHE).then(async c => {
      const cached = await c.match(req);
      const network = fetch(req).then(res => {
        if (res.ok) c.put(req, res.clone());
        return res;
      }).catch(() => cached);
      return cached || network;
    })
  );
});

// Pesan dari aplikasi: paksa pembaruan shell
self.addEventListener('message', e => {
  if (e.data === 'am-update') {
    caches.open(SHELL_CACHE).then(c => c.addAll(SHELL_FILES));
  }
});

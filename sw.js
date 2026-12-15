// Service worker de la app General.
// Estrategia "primero la red": al abrir con conexión siempre baja lo último (se actualiza sola);
// sin conexión usa la copia guardada para que la app al menos abra.
const VERSION = 'fa-general-1.0.0-20261215-080805';
const ARCHIVOS = [
  './', 'index.html', 'app.css', 'manifest.webmanifest',
  'js/app.js', 'js/api.js', 'js/bloqueo.js', 'js/config.js', 'js/ui.js',
  'iconos/icono-192.png', 'iconos/icono-512.png', 'iconos/favicon-48.png', 'iconos/apple-touch-icon.png',
  'iconos/icono-maskable-192.png', 'iconos/icono-maskable-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // backend y Google: directo
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })
      .then((r) => {
        if (r.ok) {
          const copia = r.clone();
          caches.open(VERSION).then((c) => c.put(e.request, copia));
        }
        return r;
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match('index.html')))
  );
});

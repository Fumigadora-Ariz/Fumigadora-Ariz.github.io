// Service worker de la app General.
// Estrategia "abrir con lo guardado y actualizar por detrás": la app abre al instante con la
// copia del equipo (no espera a internet) y en paralelo baja lo nuevo; la próxima vez que se
// abre ya usa la versión nueva. Sin conexión, igual abre.
const VERSION = 'fa-general-1.0.0-20261217-132457';
const ARCHIVOS = [
  './', 'index.html', 'app.css', 'manifest.webmanifest',
  'js/app.js', 'js/api.js', 'js/bloqueo.js', 'js/config.js', 'js/ui.js', 'js/planilla.js', 'js/planilla-entorno.js', 'js/novedades.js',
  'iconos/icono-192.png', 'iconos/icono-512.png', 'iconos/favicon-48.png', 'iconos/apple-touch-icon.png',];

self.addEventListener('install', (e) => {
  // cache: 'reload' = bajarlos de verdad de internet (si no, el celular puede usar copias viejas de hasta 10 min).
  e.waitUntil(caches.open(VERSION)
    .then((c) => c.addAll(ARCHIVOS.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Aviso de las 7:00 (llega sin contenido: la app trae el resumen al abrirse).
self.addEventListener('push', (e) => {
  e.waitUntil(self.registration.showNotification('Resumen del día', {
    body: 'Tocá para ver cómo fue el trabajo.',
    icon: 'iconos/icono-192.png',
    badge: 'iconos/favicon-48.png',
    tag: 'resumen', renotify: true,
    data: { url: './#/resumen' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './#/resumen', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((ventanas) => {
    const v = ventanas.find((w) => w.url.startsWith(self.registration.scope));
    if (v) return v.navigate(url).then((w) => (w || v).focus()).catch(() => v.focus());
    return self.clients.openWindow(url);
  }));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // backend y Google: directo
  if (url.pathname.startsWith('/operarios/')) return; // APK y actualizaciones de la app de operarios: directo
  const deLaRed = fetch(e.request, { cache: 'no-cache' }).then((r) => {
    if (r.ok) {
      const copia = r.clone();
      caches.open(VERSION).then((c) => c.put(e.request, copia));
    }
    return r;
  });
  e.waitUntil(deLaRed.catch(() => {}));
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true })
      .then((guardado) => guardado || deLaRed)
      .catch(() => caches.match('index.html'))
  );
});

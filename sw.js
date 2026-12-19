// Service worker de la app General.
// Estrategia "abrir con lo guardado y actualizar por detrás": la app abre al instante con la
// copia del equipo (no espera a internet) y en paralelo baja lo nuevo; la próxima vez que se
// abre ya usa la versión nueva. Sin conexión, igual abre.
const VERSION = 'fa-general-1.0.0-20261219-190128';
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

const DATOS = 'fa-datos'; // lo que se trae por detrás (no se borra al cambiar de versión)
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k !== VERSION && k !== DATOS).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Aviso sin contenido: puede ser el resumen de las 7:00 o cambios de los operarios.
// Se le pregunta al servidor cuál es (avisos.leer); sin internet o sin sesión, se muestra el del resumen.
self.addEventListener('push', (e) => {
  e.waitUntil(Promise.all([mostrarAviso(), refrescarDatos()]));
});

async function mostrarAviso() {
  let r = null;
  try {
    const f = await leerFondo();
    if (f && f.backend && f.auth) {
      const resp = await fetch(f.backend, {
        method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ accion: 'avisos.leer', datos: {}, auth: f.auth }),
      });
      const j = await resp.json();
      if (j.ok) r = j.resultado;
    }
  } catch { /* sin internet: aviso genérico */ }
  const avisos = (r && Array.isArray(r.avisos)) ? r.avisos : [];
  const tareas = [];
  if (avisos.length) tareas.push(avisoCambios(avisos));
  if (!r || r.resumen || !avisos.length) {
    tareas.push(self.registration.showNotification('Resumen del día', {
      body: 'Tocá para ver cómo fue el trabajo.',
      icon: 'iconos/icono-192.png',
      badge: 'iconos/badge-96.png',
      tag: 'resumen', renotify: true,
      data: { url: './#/resumen' },
    }));
  }
  return Promise.all(tareas);
}

/** Un solo aviso con todos los cambios que todavía no viste (se suman a los del aviso anterior). */
async function avisoCambios(nuevos) {
  const previas = await self.registration.getNotifications({ tag: 'cambios-op' });
  const antes = previas.flatMap((n) => (n.data && Array.isArray(n.data.items)) ? n.data.items : []);
  const items = antes.concat(nuevos.map((a) => ({ operario: a.operario, texto: a.texto }))).slice(-30);
  const lineas = items.map((x) => x.texto);
  const ops = [...new Set(items.map((x) => x.operario))];
  const titulo = lineas.length === 1 ? 'Cambio de un operario'
    : (ops.length === 1 ? `${ops[0]} hizo ${lineas.length} cambios` : `${lineas.length} cambios de operarios`);
  const mostrar = lineas.slice(-6);
  const body = mostrar.join('\n') + (lineas.length > mostrar.length ? `\n…y ${lineas.length - mostrar.length} más` : '');
  return self.registration.showNotification(titulo, {
    body,
    icon: 'iconos/icono-192.png',
    badge: 'iconos/badge-96.png',
    tag: 'cambios-op', renotify: true,
    data: { url: './#/agenda', items },
  });
}

// Android le da un rato a la app cada tanto (si está instalada): se trae lo último.
self.addEventListener('periodicsync', (e) => { if (e.tag === 'al-dia') e.waitUntil(refrescarDatos()); });

function leerFondo() {
  return new Promise((ok) => {
    const r = indexedDB.open('fa-fondo', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onerror = () => ok(null);
    r.onsuccess = () => {
      const db = r.result;
      const g = db.transaction('kv').objectStore('kv').get('fondo');
      g.onsuccess = () => { ok(g.result || null); db.close(); };
      g.onerror = () => { ok(null); db.close(); };
    };
  });
}

/** Vuelve a pedir lo último que se miró en la app y lo deja en la caché "fa-datos" (app.js lo usa al abrir). */
async function refrescarDatos() {
  const f = await leerFondo();
  if (!f || !f.backend || !f.auth || !Array.isArray(f.pedidos)) return;
  const c = await caches.open(DATOS);
  for (const p of f.pedidos) {
    try {
      const r = await fetch(f.backend, {
        method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ accion: p.accion, datos: p.datos, auth: f.auth }),
      });
      const j = await r.json();
      if (!j.ok) { if (j.codigo === 'SESION_VENCIDA') return; continue; }
      await c.put(new Request(self.registration.scope + '_datos/' + encodeURIComponent(p.clave)),
        new Response(JSON.stringify({ clave: p.clave, r: j.resultado, en: Date.now() }), { headers: { 'Content-Type': 'application/json' } }));
    } catch { /* sin internet: queda para la próxima */ }
  }
  const ventanas = await self.clients.matchAll({ type: 'window' });
  ventanas.forEach((v) => v.postMessage({ tipo: 'datos-al-dia' }));
}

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

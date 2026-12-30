// Service worker de la app General.
// Estrategia "abrir con lo guardado y actualizar por detrás": la app abre al instante con la
// copia del equipo (no espera a internet) y en paralelo baja lo nuevo; la próxima vez que se
// abre ya usa la versión nueva. Sin conexión, igual abre.
const VERSION = 'fa-general-1.0.0-20261230-064542';
const ARCHIVOS = [
  './', 'index.html', 'diseno.css', 'app.css', 'manifest.webmanifest',
  'letras/barlow-400.woff2', 'letras/barlow-500.woff2', 'letras/barlow-600.woff2', 'letras/barlow-sc-500.woff2', 'letras/barlow-sc-600.woff2',
  'js/app.js', 'js/api.js', 'js/envios.js', 'js/bloqueo.js', 'js/config.js', 'js/ui.js', 'js/iconos.js', 'js/planilla.js', 'js/planilla-entorno.js', 'js/novedades.js',
  'iconos/logo-suelto.webp', 'iconos/icono-192.png', 'iconos/favicon-48.png', 'iconos/apple-touch-icon.png', 'iconos/badge-96.png'];

// Ícono chico de la barra de arriba (silueta blanca, el mismo que iconos/badge-96.png). Va adentro de este
// archivo para que no haga falta bajarlo cuando llega el aviso: si no se puede bajar a tiempo, Android pone una campanita.
const BADGE = 'data:image/png;base64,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';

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
  e.waitUntil(Promise.all([mostrarAviso(), mandarYRefrescar()]));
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
      badge: BADGE,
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
    badge: BADGE,
    tag: 'cambios-op', renotify: true,
    data: { url: './#/agenda', items },
  });
}

// Android le da un rato a la app cada tanto (si está instalada): se trae lo último.
self.addEventListener('periodicsync', (e) => { if (e.tag === 'al-dia') e.waitUntil(mandarYRefrescar()); });
const mandarYRefrescar = () => mandarPendiente(false).catch(() => {}).then(refrescarDatos);

// ---------- Mandar lo pendiente con la app cerrada (30/12/2026) ----------
// envios.js deja la cola en 'envios' y pide el aviso 'mandar'. Chrome lo dispara cuando hay conexión; si algo falla por la
// señal, se tira un error y Chrome vuelve a probar más tarde. Lo que ya salió queda en 'hechos' para que la app no lo repita.
self.addEventListener('sync', (e) => {
  if (e.tag !== 'mandar') return;
  e.waitUntil(mandarPendiente(true).then((r) => { if (r === 'despues') throw new Error('Quedó pendiente'); }));
});

async function conKv(modo, fn) {
  const db = await new Promise((ok, mal) => {
    const r = indexedDB.open('fa-fondo', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error);
  });
  try {
    return await new Promise((ok, mal) => {
      const tx = db.transaction('kv', modo), kv = tx.objectStore('kv'), a = kv.get('envios'), b = kv.get('hechos');
      let r;
      b.onsuccess = () => { r = fn(a.result, b.result || {}, kv); };
      tx.oncomplete = () => ok(r); tx.onerror = tx.onabort = () => mal(tx.error);
    });
  } finally { db.close(); }
}

/** Manda en orden todo lo que falta. 'listo' = nada más para hacer acá; 'despues' = hay que volver a probar. */
async function mandarPendiente(esperarTurno) {
  let r = 'seguir', salio = false;
  while (r === 'seguir') {
    const corte = new AbortController(), reloj = setTimeout(() => corte.abort(), 100000);
    const turno = (candado) => { clearTimeout(reloj); return candado ? mandarUno() : 'despues'; };
    try {
      r = self.navigator.locks
        ? await self.navigator.locks.request('fa-envios', esperarTurno ? { signal: corte.signal } : { ifAvailable: true }, turno)
        : await mandarUno();
    } catch { r = 'despues'; } finally { clearTimeout(reloj); }
    if (r === 'seguir') salio = true;
  }
  if (salio) (await self.clients.matchAll({ type: 'window' })).forEach((v) => v.postMessage({ tipo: 'envios-mandados' }));
  return r;
}

async function mandarUno() {
  const x = await conKv('readonly', (envios, hechos) => {
    const e = envios && envios.cola.find((c) => !hechos[c.eid]);
    return e ? { e, backend: envios.backend, auth: envios.auth } : null;
  });
  if (!x) return 'listo';
  const body = JSON.stringify({ accion: x.e.accion, datos: x.e.datos, auth: x.auth });
  const corte = new AbortController();
  const reloj = setTimeout(() => corte.abort(), x.e.accion === 'tareas.planilla' || body.length > 200000 ? 150000 : 45000);
  let j;
  try {
    const resp = await fetch(x.backend, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body, signal: corte.signal });
    j = await resp.json();
  } catch { return 'despues'; } finally { clearTimeout(reloj); }
  // Ocupado: se prueba más tarde. Si no lo acepta (o venció la sesión), queda para que la app pregunte al abrirla.
  if (!j.ok) return ['OCUPADO', 'ERROR'].includes(j.codigo) ? 'despues' : 'listo';
  await conKv('readwrite', (envios, hechos, kv) => {
    if (envios && envios.cola.some((c) => c.eid === x.e.eid)) kv.put({ ...hechos, [x.e.eid]: { r: j.resultado } }, 'hechos');
  });
  return 'seguir';
}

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

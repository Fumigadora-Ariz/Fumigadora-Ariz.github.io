// Lo que cambiás se ve hecho al instante y se manda por detrás (22/12/2026).
// Cada cambio queda anotado en este equipo hasta que el servidor confirma: si se corta la señal o se
// cierra (o actualiza) la app, se vuelve a mandar solo. Antes la app esperaba la respuesta sin límite y,
// si se perdía, la tarea quedaba en "Guardando…" aunque el servidor ya la tuviera (lo avisó Darío).
// Mandar dos veces lo mismo no repite nada: el servidor contesta cómo está la tarea.
// Con la app cerrada (30/12/2026): la cola se copia al fondo (IndexedDB, clave 'envios') y, cuando vuelve la señal,
// Chrome despierta al service worker (sw.js, mandarPendiente), que manda y anota en 'hechos' lo que ya salió.
// Se manda de a uno, por turno (candado 'fa-envios'), y antes de mandar se mira 'hechos': así nada va dos veces.
import { llamar, sesionGuardada, fijarEnviando, tareaEnviada, tareaComoEstaba, escribir, abrirDb } from './api.js';
import { CONFIG } from './config.js';

const K = 'fa.envios';
const PAUSAS = [2, 5, 15, 30, 60]; // segundos entre intentos
const SIN_SENAL = ['SIN_CONEXION', 'SIN_RESPUESTA', 'RARO'];
const DEL_SERVIDOR = ['OCUPADO', 'ERROR']; // pasajeros casi siempre: se reintenta unas veces y después se pregunta
const MAX_FALLAS = 4;

let cola = [];
try { const g = JSON.parse(localStorage.getItem(K) || '[]'); if (Array.isArray(g)) cola = g; } catch { cola = []; }
let activa = false, trabajando = false, cortada = false, reloj = 0;

const avisar = { cambio() {}, enviado() {}, async rechazado() { return false; }, sinSenal() {}, volvio() {} };
/** { cambio, enviado(envio, respuesta), rechazado(envio, error) -> true para reintentar, sinSenal, volvio } */
export function alEnviar(fns) { Object.assign(avisar, fns); }

/** ¿Hay cambios esperando la señal? (si no, se están mandando ahora mismo) */
export const sinSenal = () => cortada;
export const cuantosFaltan = () => cola.length;

function limpia(t) {
  if (!t) return null;
  const { _guardando, ...resto } = t;
  return resto;
}

function guardar() {
  copiarAlFondo();
  if (!cola.length) { localStorage.removeItem(K); return; }
  if (escribir(K, JSON.stringify(cola))) return;
  // Ni haciendo lugar entran las fotos: quedan en memoria (se mandan igual) y en el equipo queda lo demás.
  escribir(K, JSON.stringify(cola.filter((e) => !e.datos.fotos)));
}

// ---------- Lo que comparte con el service worker ----------
/** Usa la base del fondo; si falla o tarda, sigue sin ella (la app manda igual). */
async function conFondo(modo, fn) {
  if (!('indexedDB' in window)) return null;
  const pedido = (async () => {
    const db = await abrirDb();
    try {
      return await new Promise((ok, mal) => {
        const tx = db.transaction('kv', modo);
        let r = null;
        fn(tx.objectStore('kv'), (x) => { r = x; });
        tx.oncomplete = () => ok(r); tx.onerror = tx.onabort = () => mal(tx.error);
      });
    } finally { db.close(); }
  })();
  return Promise.race([pedido, new Promise((ok) => setTimeout(ok, 4000, null))]).catch(() => null);
}
let copia = Promise.resolve();
/** Deja en el fondo la cola como está ahora, olvida lo ya confirmado y le pide a Chrome que la mande si se cierra la app. */
function copiarAlFondo() {
  copia = copia.then(async () => {
    const s = sesionGuardada(), faltan = cola.map(({ eid, accion, datos }) => ({ eid, accion, datos }));
    await conFondo('readwrite', (kv) => {
      if (!faltan.length) { kv.delete('envios'); kv.delete('hechos'); return; }
      if (s) kv.put({ backend: CONFIG.backend, auth: { sesionId: s.sesionId, sesion: s.sesion }, cola: faltan }, 'envios');
      const g = kv.get('hechos');
      g.onsuccess = () => kv.put(Object.fromEntries(Object.entries(g.result || {}).filter(([id]) => faltan.some((e) => e.eid === id))), 'hechos');
    });
    if (faltan.length) pedirEnvio(); // sin esperar
  }).catch(() => {});
  return copia;
}
async function pedirEnvio() {
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (reg && reg.sync) await reg.sync.register('mandar');
  } catch { /* este navegador no lo tiene (iPhone) o está apagado: se manda al abrir la app */ }
}
/** Lo que contestó el servidor si ya lo mandó el service worker, o null. */
async function yaMandado(eid) {
  const h = await conFondo('readonly', (kv, dar) => { const g = kv.get('hechos'); g.onsuccess = () => dar(g.result); });
  return (h && h[eid]) || null;
}
const porTurno = (fn) => (navigator.locks ? navigator.locks.request('fa-envios', fn) : fn());

/** Le dice a las listas cómo se ven las tareas con lo que falta mandar. */
function aplicar() {
  const tareas = new Map(), cobros = new Set(), ordenes = [];
  cola.forEach((e) => {
    e.cambios.forEach((c) => tareas.set(c.id, c.nueva ? { ...c.nueva, _guardando: true } : null));
    if (e.accion === 'tareas.confirmarCobro') cobros.add(e.datos.id);
    if (e.accion === 'tareas.ordenar') ordenes.push(e.datos.ids);
  });
  fijarEnviando(tareas, cobros, ordenes);
}
aplicar(); // lo que quedó sin mandar de la vez anterior

/**
 * cambios: [{ id, nueva, antes }] — nueva = cómo queda la tarea (null = desaparece); antes = cómo estaba
 * (null = no existía), para volver atrás si el servidor no lo acepta.
 * clave: de los que tienen la misma vale solo el último (el orden de un recorrido, con varios toques seguidos).
 */
export function encolar({ accion, datos, cambios, textoError, rotulo = '', clave = '' }) {
  if (clave) cola = cola.filter((x, i) => x.clave !== clave || (i === 0 && trabajando)); // el que se está mandando sigue
  cola.push({
    eid: crypto.randomUUID(), clave, accion, datos, textoError, rotulo, fallas: 0, cortes: 0,
    cambios: cambios.map((c) => ({ id: c.id, nueva: limpia(c.nueva), antes: limpia(c.antes) })),
  });
  guardar(); aplicar(); avisar.cambio();
  mandar();
}

/** Al entrar a la app (ya desbloqueada) empieza a mandar. */
export function empezar() { activa = true; if (cola.length) copiarAlFondo(); mandar(); }
export function parar() { activa = false; clearTimeout(reloj); }
/** Al salir de la cuenta: no queda nada en el equipo. */
export function vaciar() { parar(); cola = []; cortada = false; guardar(); aplicar(); }

/** Espera a que esa tarea (o todo) no tenga nada sin mandar. false = no hay señal o tarda demasiado. */
export function esperar(id = '', ms = 60000) {
  const libre = () => !cola.some((e) => !id || e.cambios.some((c) => c.id === id));
  if (libre()) return Promise.resolve(true);
  const fin = Date.now() + ms;
  return new Promise((ok) => {
    const t = setInterval(() => {
      if (!libre() && !cortada && Date.now() < fin) return;
      clearInterval(t); ok(libre());
    }, 150);
  });
}

async function mandar() {
  clearTimeout(reloj);
  if (trabajando || !activa || !cola.length || !sesionGuardada()) return;
  trabajando = true;
  try {
    while (cola.length && activa) {
      const e = cola[0];
      let r, listo = false;
      try {
        await porTurno(async () => {
          if (cola[0] !== e) return;
          const h = await yaMandado(e.eid);
          r = h ? h.r : await llamar(e.accion, e.datos);
          if (cola[0] !== e) return; // salió de la cuenta mientras tanto
          confirmar(e, r);
          listo = true;
          await copia; // el fondo ya sabe que esta salió, antes de soltar el turno
        });
      } catch (err) {
        if (cola[0] !== e) continue; // salió de la cuenta mientras tanto
        if (err.codigo === 'SESION_VENCIDA') return; // sigue cuando vuelva a entrar
        const esSenal = SIN_SENAL.includes(err.codigo);
        if (esSenal || (DEL_SERVIDOR.includes(err.codigo) && ++e.fallas < MAX_FALLAS)) {
          const n = esSenal ? e.cortes++ : e.fallas - 1;
          reloj = setTimeout(mandar, PAUSAS[Math.min(n, PAUSAS.length - 1)] * 1000);
          if (esSenal && !cortada) { cortada = true; avisar.sinSenal(); avisar.cambio(); }
          return;
        }
        if (await avisar.rechazado(e, err)) { e.fallas = 0; continue; }
        deshacer(e);
        avisar.cambio();
        continue;
      }
      if (!listo) continue;
      const volvio = cortada && !cola.length;
      cortada = false;
      avisar.enviado(e, r);
      if (volvio) avisar.volvio();
    }
  } finally { trabajando = false; }
}

/** El servidor lo guardó: la tarea queda como él dice (salvo que haya otro cambio de esa tarea en camino). */
function confirmar(e, r) {
  cola.shift();
  guardar(); aplicar();
  // Orden del recorrido: el servidor devuelve las que cambiaron de lugar.
  if (e.accion === 'tareas.ordenar') ((r && r.tareas) || []).forEach((t) => { if (!cola.some((x) => x.cambios.some((y) => y.id === t.id))) tareaEnviada(t.id, t); });
  e.cambios.forEach((c) => {
    if (cola.some((x) => x.cambios.some((y) => y.id === c.id))) return;
    let real = c.nueva;
    if (e.accion === 'tareas.pasar') real = (r && (r.original && r.original.id === c.id ? r.original : r.nueva && r.nueva.id === c.id ? r.nueva : null)) || c.nueva;
    else if (c.nueva && r && r.id === c.id) real = r;
    tareaEnviada(c.id, real && real.estado !== 'BORRADA' ? real : null);
  });
}

/** No se puede guardar: vuelve como estaba, junto con lo que se hizo después sobre esa misma tarea. */
function deshacer(e) {
  const antes = new Map();
  cola = cola.filter((x) => {
    if (x !== e && !x.cambios.some((c) => antes.has(c.id))) return true;
    x.cambios.forEach((c) => { if (!antes.has(c.id)) antes.set(c.id, c.antes); });
    return false;
  });
  guardar(); aplicar();
  antes.forEach((t, id) => tareaComoEstaba(id, t));
}

// En cuanto vuelve la señal o se vuelve a la app, se prueba ya (sin esperar la pausa).
window.addEventListener('online', mandar);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') mandar(); });
if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.tipo === 'envios-mandados') mandar(); });

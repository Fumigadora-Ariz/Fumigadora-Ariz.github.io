// Comunicación con el backend (Apps Script).
import { CONFIG } from './config.js';

export class ErrorApi extends Error {
  constructor(codigo, mensaje) {
    super(mensaje);
    this.codigo = codigo;
  }
}

const CLAVE_SESION = 'fa.sesion';
export const eventos = new EventTarget();

export function sesionGuardada() {
  try { return JSON.parse(localStorage.getItem(CLAVE_SESION) || 'null'); } catch { return null; }
}
export function guardarSesion(s) {
  localStorage.setItem(CLAVE_SESION, JSON.stringify(s));
}
export function borrarSesion() {
  localStorage.removeItem(CLAVE_SESION);
  olvidarFondo();
  // Al salir, también se borra lo guardado para mostrar rápido (no queda nada de la cuenta en el equipo).
  Object.keys(localStorage).filter((k) => k.startsWith(PREFIJO_MEMORIA)).forEach((k) => localStorage.removeItem(k));
}

// ---------- Memoria para mostrar al instante ----------
// Cada pantalla dibuja primero con lo último que vio (guardado en el equipo) y después con lo nuevo.
const PREFIJO_MEMORIA = 'fa.mem:';
const claveMemoria = (accion, datos) => PREFIJO_MEMORIA + accion + JSON.stringify(datos || {});

/** Lo último guardado para ese pedido (con los cambios que todavía se están mandando), o null. */
export function memoria(accion, datos = {}) {
  try { return conPendientes(accion, datos, JSON.parse(localStorage.getItem(claveMemoria(accion, datos)) || 'null')); } catch { return null; }
}

/** Guarda en el equipo. Si no hay lugar, borra lo más viejo que se guardó para mostrar rápido. */
export function escribir(clave, texto) {
  for (;;) {
    try { localStorage.setItem(clave, texto); return true; } catch { if (!borrarLoMasViejo(clave)) return false; }
  }
}
const FIJAS = () => [CLAVE_EN, claveMemoria('inicio')];
function borrarLoMasViejo(menosEsta) {
  const en = leerEn();
  const k = Object.keys(localStorage).filter((x) => x.startsWith(PREFIJO_MEMORIA) && x !== menosEsta && !FIJAS().includes(x))
    .sort((a, b) => (en[a] || 0) - (en[b] || 0))[0];
  if (k) localStorage.removeItem(k);
  return !!k;
}
/** Listas de días que ya no se miran (cada día se guarda una nueva): se borran a los 10 días. */
export function limpiarMemoriaVieja() {
  const en = leerEn(), limite = Date.now() - 10 * 86400000;
  Object.keys(en).filter((k) => en[k] < limite).forEach((k) => { localStorage.removeItem(k); delete en[k]; });
  escribir(CLAVE_EN, JSON.stringify(en));
}

/** Cambia lo guardado para ese pedido (p. ej. después de un cambio hecho al instante en la pantalla). */
export function guardarMemoria(accion, datos, valor) {
  escribir(claveMemoria(accion, datos), JSON.stringify(valor));
}

/** ¿Esa tarea va en la lista pedida con esos filtros? */
function entraEn(datos, t) {
  return (!datos.operarioId || datos.operarioId === t.operarioId)
    && (!datos.desde || t.fecha >= datos.desde) && (!datos.hasta || t.fecha <= datos.hasta)
    && !(datos.sinBorradas && t.estado === 'BORRADA');
}
/** Pone, cambia o saca (t = null) una tarea de esa lista, sin moverla de lugar. */
function ponerEn(tareas, datos, id, t) {
  const i = tareas.findIndex((x) => x.id === id), va = !!t && entraEn(datos, t);
  if (i >= 0 && va) tareas[i] = t;
  else if (i >= 0) tareas.splice(i, 1);
  else if (va) tareas.push(t);
}

/** Pone/mueve (o quita, si tarea es null) una tarea en todas las listas guardadas. */
function cambiarEnListasGuardadas(id, tarea) {
  const prefijo = PREFIJO_MEMORIA + 'tareas.listar';
  Object.keys(localStorage).filter((k) => k.startsWith(prefijo)).forEach((k) => {
    try {
      const datos = JSON.parse(k.slice(prefijo.length) || '{}');
      const guardado = JSON.parse(localStorage.getItem(k));
      if (!guardado || !Array.isArray(guardado.tareas)) return;
      ponerEn(guardado.tareas, datos, id, tarea);
      if (!escribir(k, JSON.stringify(guardado))) localStorage.removeItem(k); // mejor nada que algo viejo
    } catch { /* se ignora: la lista nueva llega igual por detrás */ }
  });
}

// ---------- Cambios que se están mandando (envios.js) ----------
// Se ven al instante: mientras el servidor no confirma, se ponen encima de toda lista (guardada o recién llegada).
let enviando = new Map(); // id -> cómo queda la tarea (null = se borra)
let cobrando = new Set(); // ids marcados como cobrados
let ordenando = []; // [[ids en el orden elegido]] de cada recorrido que falta mandar
export function fijarEnviando(tareas, cobros, ordenes = []) { enviando = tareas; cobrando = cobros; ordenando = ordenes; }

/** Esa respuesta con los cambios que todavía no llegaron al servidor. */
export function conPendientes(accion, datos, r) {
  if (accion === 'tareas.listar' && r && Array.isArray(r.tareas)) {
    r.tareas.forEach((t) => { delete t._guardando; }); // marca que dejaba guardada la versión anterior
    enviando.forEach((t, id) => ponerEn(r.tareas, datos || {}, id, t));
    ordenando.forEach((ids) => ids.forEach((id, n) => {
      const i = r.tareas.findIndex((t) => t.id === id && t.estado === 'PENDIENTE');
      if (i >= 0) r.tareas[i] = { ...r.tareas[i], orden: n };
    }));
  }
  if (accion === 'tareas.pendientesDePago' && Array.isArray(r) && cobrando.size) return r.filter((t) => !cobrando.has(t.id));
  return r;
}

/** El servidor ya la tiene así (null = no va más en las listas): se cambia en lo guardado. */
const recientes = new Map(); // id -> { en, real }
export function tareaEnviada(id, real) {
  recientes.set(id, { en: performance.now(), real: real || null });
  cambiarEnListasGuardadas(id, real || null);
}

/** No se pudo guardar: en las listas guardadas vuelve como estaba (lo que diga el servidor vale más). */
export function tareaComoEstaba(id, t) { recientes.delete(id); cambiarEnListasGuardadas(id, t || null); }

/** Igual que llamar(), pero además guarda la respuesta para la próxima vez. */
export async function llamarYGuardar(accion, datos = {}) {
  const t0 = performance.now();
  const r = await llamar(accion, datos);
  if (accion === 'tareas.listar' && r && Array.isArray(r.tareas)) {
    // Una lista pedida antes de que se guardara un cambio puede venir sin ese cambio: vale el cambio.
    recientes.forEach((x, id) => {
      if (x.en > t0) ponerEn(r.tareas, datos, id, x.real);
      else if (t0 - x.en > 300000) recientes.delete(id);
    });
  }
  const clave = claveMemoria(accion, datos);
  if (!escribir(clave, JSON.stringify(r))) localStorage.removeItem(clave);
  anotarEn(clave, Date.now());
  if (SEGUIR.includes(accion)) seguirAlDia(accion, datos);
  return conPendientes(accion, datos, r);
}

// ---------- Al día en segundo plano (19/12/2026) ----------
// El service worker (sw.js), cuando llega una notificación o Android le da un rato ("periodic sync"),
// vuelve a pedir lo último que se miró y lo deja en la caché "fa-datos". Al abrir o volver a la app,
// eso pasa a la memoria y la pantalla ya se ve al día, sin esperar al servidor.
const SEGUIR = ['inicio', 'tareas.listar', 'tareas.pendientesDePago', 'notificaciones.listar'];
const MAX_SEGUIR = 6;
const CLAVE_EN = PREFIJO_MEMORIA + '@en'; // cuándo se guardó cada respuesta
const leerEn = () => { try { return JSON.parse(localStorage.getItem(CLAVE_EN) || '{}'); } catch { return {}; } };
function anotarEn(clave, ms) {
  const en = leerEn(); en[clave] = ms;
  try { localStorage.setItem(CLAVE_EN, JSON.stringify(en)); } catch { /* no importa */ }
}

export function abrirDb() {
  return new Promise((ok, mal) => {
    const r = indexedDB.open('fa-fondo', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => mal(r.error);
  });
}
async function guardarFondo(valor) {
  const db = await abrirDb();
  await new Promise((ok, mal) => {
    const tx = db.transaction('kv', 'readwrite');
    if (valor) tx.objectStore('kv').put(valor, 'fondo'); else tx.objectStore('kv').delete('fondo');
    tx.oncomplete = ok; tx.onerror = () => mal(tx.error);
  });
  db.close();
}

const seguidos = new Map(); // clave -> { clave, accion, datos }
let guardarLuego = 0;
function seguirAlDia(accion, datos) {
  const clave = claveMemoria(accion, datos);
  seguidos.delete(clave);
  seguidos.set(clave, { clave, accion, datos });
  while (seguidos.size > MAX_SEGUIR) seguidos.delete(seguidos.keys().next().value);
  clearTimeout(guardarLuego);
  guardarLuego = setTimeout(() => {
    const s = sesionGuardada();
    if (!s || !('indexedDB' in window)) return;
    guardarFondo({ backend: CONFIG.backend, auth: { sesionId: s.sesionId, sesion: s.sesion }, pedidos: [...seguidos.values()] }).catch(() => {});
  }, 1500);
}
function olvidarFondo() {
  seguidos.clear();
  if ('indexedDB' in window) guardarFondo(null).catch(() => {});
  if ('caches' in window) caches.delete('fa-datos').catch(() => {});
}

/** Pasa a la memoria lo que el service worker trajo por detrás (si es más nuevo). true si cambió algo. */
export async function traerDelFondo() {
  if (!('caches' in window) || !sesionGuardada()) return false;
  let cambio = false;
  try {
    const c = await caches.open('fa-datos');
    const en = leerEn();
    for (const pedido of await c.keys()) {
      const res = await c.match(pedido);
      const j = res ? await res.json().catch(() => null) : null;
      await c.delete(pedido);
      if (!j || !j.clave || !String(j.clave).startsWith(PREFIJO_MEMORIA) || !(j.en > (en[j.clave] || 0))) continue;
      try { localStorage.setItem(j.clave, JSON.stringify(j.r)); anotarEn(j.clave, j.en); cambio = true; } catch { /* lleno */ }
    }
  } catch { /* sin caché: no pasa nada */ }
  return cambio;
}

// ---------- Cuánto tarda el servidor en este equipo (se ve en Operarios) ----------
const CLAVE_TIEMPOS = 'fa.tiempos';
function anotarTiempo(ms) {
  try {
    const t = JSON.parse(localStorage.getItem(CLAVE_TIEMPOS) || '[]');
    t.push(Math.round(ms));
    localStorage.setItem(CLAVE_TIEMPOS, JSON.stringify(t.slice(-30)));
  } catch { /* no importa */ }
}
/** { promedio, maximo, cantidad } en milisegundos de los últimos pedidos, o null. */
export function tiemposServidor() {
  try {
    const t = JSON.parse(localStorage.getItem(CLAVE_TIEMPOS) || '[]');
    if (!t.length) return null;
    return { promedio: t.reduce((a, b) => a + b, 0) / t.length, maximo: Math.max(...t), cantidad: t.length };
  } catch { return null; }
}

// Cuánto se espera una respuesta. Si se corta la señal puede no volver nunca, aunque el servidor lo haya hecho.
const LIMITE_MS = 45000, LIMITE_LARGO_MS = 150000; // largo: fotos, PDF, Excel
const LARGAS = ['tareas.planilla', 'planillas.regenerarPdf', 'tareas.verFotos', 'avisos.fotos', 'clientes.refrescar', 'sesion.iniciar', 'push.probar'];

export async function llamar(accion, datos = {}, { sinAuth = false } = {}) {
  const s = sesionGuardada();
  const auth = sinAuth || !s ? {} : { sesionId: s.sesionId, sesion: s.sesion };
  const t0 = performance.now();
  const body = JSON.stringify({ accion, datos, auth });
  const corte = new AbortController();
  const reloj = setTimeout(() => corte.abort(), LARGAS.includes(accion) || body.length > 200000 ? LIMITE_LARGO_MS : LIMITE_MS);
  let texto;
  try {
    // text/plain evita el "preflight" de CORS con Apps Script.
    const r = await fetch(CONFIG.backend, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body, signal: corte.signal,
    });
    texto = await r.text();
  } catch {
    if (corte.signal.aborted) throw new ErrorApi('SIN_RESPUESTA', 'El servidor no contestó. Revisá la señal y probá de nuevo.');
    throw new ErrorApi('SIN_CONEXION', 'No hay conexión. Revisá el wifi o los datos.');
  } finally { clearTimeout(reloj); }
  let j;
  try { j = JSON.parse(texto); } catch { throw new ErrorApi('RARO', 'El servidor respondió algo inesperado. Probá de nuevo.'); }
  anotarTiempo(performance.now() - t0);
  if (!j.ok) {
    if (j.codigo === 'SESION_VENCIDA') {
      borrarSesion();
      eventos.dispatchEvent(new Event('sesion-vencida'));
    }
    throw new ErrorApi(j.codigo, j.mensaje);
  }
  return j.resultado;
}
/** Errores que son de la señal (no de lo que se pidió). */
export const esDeSenal = (e) => ['SIN_CONEXION', 'SIN_RESPUESTA', 'RARO'].includes(e && e.codigo);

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

/** Lo último guardado para ese pedido, o null. */
export function memoria(accion, datos = {}) {
  try { return JSON.parse(localStorage.getItem(claveMemoria(accion, datos)) || 'null'); } catch { return null; }
}

/** Cambia lo guardado para ese pedido (p. ej. después de un cambio hecho al instante en la pantalla). */
export function guardarMemoria(accion, datos, valor) {
  try { localStorage.setItem(claveMemoria(accion, datos), JSON.stringify(valor)); } catch { /* lleno: no pasa nada */ }
}

/**
 * Después de crear o editar una tarea: la pone (o la mueve) en todas las listas de tareas guardadas
 * donde corresponde, para que se vea al instante sin volver a pedir todo.
 */
export function meterTareaEnMemoria(tarea) { cambiarEnListasGuardadas(tarea.id, tarea); }

/** ¿Esa tarea va en la lista pedida con esos filtros? */
function entraEn(datos, t) {
  return (!datos.operarioId || datos.operarioId === t.operarioId)
    && (!datos.desde || t.fecha >= datos.desde) && (!datos.hasta || t.fecha <= datos.hasta);
}

/** Pone/mueve (o quita, si tarea es null) una tarea en todas las listas guardadas. */
function cambiarEnListasGuardadas(id, tarea) {
  const prefijo = PREFIJO_MEMORIA + 'tareas.listar';
  Object.keys(localStorage).filter((k) => k.startsWith(prefijo)).forEach((k) => {
    try {
      const datos = JSON.parse(k.slice(prefijo.length) || '{}');
      const guardado = JSON.parse(localStorage.getItem(k));
      if (!guardado || !Array.isArray(guardado.tareas)) return;
      guardado.tareas = guardado.tareas.filter((x) => x.id !== id);
      if (tarea && entraEn(datos, tarea)) guardado.tareas.push(tarea);
      localStorage.setItem(k, JSON.stringify(guardado));
    } catch { /* se ignora: la lista nueva llega igual por detrás */ }
  });
}

// ---------- Tareas que se están enviando ("Guardando…") ----------
// Se muestran al instante; mientras el servidor no confirma, se agregan a toda lista que llegue.
const enviando = new Map();
export function tareaEnviando(t) { enviando.set(t.id, t); cambiarEnListasGuardadas(t.id, t); }
/** Tarea que se está borrando: deja de verse ya (si falla, tareaEnviada la devuelve). */
export function tareaQuitando(id) { enviando.set(id, null); cambiarEnListasGuardadas(id, null); }
/** El servidor confirmó (real = la tarea guardada) o se descartó (real = como estaba antes, o null). */
export function tareaEnviada(id, real) { enviando.delete(id); cambiarEnListasGuardadas(id, real || null); }

/** Igual que llamar(), pero además guarda la respuesta para la próxima vez. */
export async function llamarYGuardar(accion, datos = {}) {
  const r = await llamar(accion, datos);
  if (accion === 'tareas.listar' && r && Array.isArray(r.tareas) && enviando.size) {
    enviando.forEach((t, id) => {
      r.tareas = r.tareas.filter((x) => x.id !== id);
      if (t && entraEn(datos, t)) r.tareas.push(t);
    });
  }
  try { localStorage.setItem(claveMemoria(accion, datos), JSON.stringify(r)); } catch { /* lleno: no pasa nada */ }
  anotarEn(claveMemoria(accion, datos), Date.now());
  if (SEGUIR.includes(accion)) seguirAlDia(accion, datos);
  return r;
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

function abrirDb() {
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

export async function llamar(accion, datos = {}, { sinAuth = false } = {}) {
  const s = sesionGuardada();
  const auth = sinAuth || !s ? {} : { sesionId: s.sesionId, sesion: s.sesion };
  const t0 = performance.now();
  let r;
  try {
    // text/plain evita el "preflight" de CORS con Apps Script.
    r = await fetch(CONFIG.backend, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ accion, datos, auth }),
    });
  } catch {
    throw new ErrorApi('SIN_CONEXION', 'No hay conexión. Revisá el wifi o los datos.');
  }
  let j;
  try { j = await r.json(); } catch { throw new ErrorApi('ERROR', 'El servidor respondió algo inesperado. Probá de nuevo.'); }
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

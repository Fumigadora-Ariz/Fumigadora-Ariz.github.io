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
  return r;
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

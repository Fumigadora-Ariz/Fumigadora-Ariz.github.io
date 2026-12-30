// Lo que cambiás se ve hecho al instante y se manda por detrás (22/12/2026).
// Cada cambio queda anotado en este equipo hasta que el servidor confirma: si se corta la señal o se
// cierra (o actualiza) la app, se vuelve a mandar solo. Antes la app esperaba la respuesta sin límite y,
// si se perdía, la tarea quedaba en "Guardando…" aunque el servidor ya la tuviera (lo avisó Darío).
// Mandar dos veces lo mismo no repite nada: el servidor contesta cómo está la tarea.
import { llamar, sesionGuardada, fijarEnviando, tareaEnviada, tareaComoEstaba, escribir } from './api.js';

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
  if (!cola.length) { localStorage.removeItem(K); return; }
  if (escribir(K, JSON.stringify(cola))) return;
  // Ni haciendo lugar entran las fotos: quedan en memoria (se mandan igual) y en el equipo queda lo demás.
  escribir(K, JSON.stringify(cola.filter((e) => !e.datos.fotos)));
}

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
export function empezar() { activa = true; mandar(); }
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
      let r;
      try {
        r = await llamar(e.accion, e.datos);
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
      if (cola[0] !== e) continue;
      confirmar(e, r);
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

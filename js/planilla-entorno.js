// Lo que la pantalla de planilla (planilla.js, copiada de la app de operarios) usa en la General.
// Acá la planilla se manda al servidor en el momento (la General siempre trabaja con conexión);
// si falla, queda guardada en el equipo y se puede volver a mandar con "Terminar planilla".
import { llamar, tareaEnviada } from './api.js';
import { esperar } from './envios.js';
import { aviso } from './ui.js';

export { esc, $, $$, fechaCorta, aviso, dialogo } from './ui.js';

const K = (id) => 'fa.planilla.' + id;
export function borradorPlanilla(id) {
  try { return JSON.parse(localStorage.getItem(K(id)) || 'null'); } catch { return null; }
}
export function guardarBorradorPlanilla(id, p) {
  try { localStorage.setItem(K(id), JSON.stringify(p)); } catch { /* lleno: no pasa nada */ }
}

// Última planilla del mismo edificio: se pide al servidor antes de abrir (traerPlanillaPrevia).
const previas = new Map();
export const planillaPrevia = (id) => previas.get(id) || null;
export async function traerPlanillaPrevia(id) {
  try { previas.set(id, await llamar('planillas.previa', { id })); } catch { /* sin "Usar la misma": se arma a mano */ }
}

/** Se llama cuando la planilla cambia de estado (para redibujar la tarjeta). */
let alCambiar = () => {};
export function alCambiarPlanilla(fn) { alCambiar = fn; }

export async function mandarPlanilla(t, planilla) {
  aviso('Mandando la planilla y armando el PDF…');
  try {
    await esperar(t.id); // primero, lo que falta mandar de esa tarea ("Comencé", por ejemplo)
    const nueva = await llamar('tareas.planilla', { id: t.id, planilla });
    tareaEnviada(t.id, nueva);
    aviso(nueva.planillaPdfId ? 'Planilla guardada y PDF listo' : 'Planilla guardada, pero el PDF falló: tocá "Generar el PDF"', nueva.planillaPdfId ? 'ok' : 'error');
  } catch (e) {
    const p = borradorPlanilla(t.id);
    if (p) { p.terminada = false; guardarBorradorPlanilla(t.id, p); }
    aviso('No se pudo mandar la planilla: ' + e.message + ' Quedó guardada; entrá y tocá "Terminar planilla" de nuevo.', 'error');
  }
  alCambiar();
}

// Lo que la pantalla de planilla (planilla.js, copiada de la app de operarios) usa en la General.
// La planilla terminada va en la lista de lo que falta mandar (envios.js), como los demás cambios: sin señal queda
// pendiente y se manda sola (30/12/2026).
import { llamar, escribir, sesionGuardada } from './api.js';
import { esperar } from './envios.js';

export { esc, $, $$, fechaCorta, aviso, dialogo } from './ui.js';

const K = (id) => 'fa.planilla.' + id;
export function borradorPlanilla(id) {
  try { return JSON.parse(localStorage.getItem(K(id)) || 'null'); } catch { return null; }
}
export function guardarBorradorPlanilla(id, p) {
  try { localStorage.setItem(K(id), JSON.stringify(p)); } catch { /* lleno: no pasa nada */ }
}

// Última planilla del mismo edificio ("Usar la misma"). Queda guardada en el equipo y se renueva por detrás, así la
// planilla abre al instante: antes esperaba al servidor en cada toque, de 2 a 5 s (lo avisó Darío, 22/12/2026).
const KP = 'fa.mem:previas'; // empieza como la memoria de api.js: se borra al salir de la cuenta
const MAX_PREVIAS = 40;
const edificio = (t) => (t.clienteId || '') + '|' + (t.direccion || t.nombre || '');
const previas = new Map(); // id de la tarea -> { e: edificio, p: planilla o null (no hay) }
try { JSON.parse(localStorage.getItem(KP) || '[]').forEach(([id, x]) => previas.set(id, x)); } catch { previas.clear(); }
const pidiendo = new Map(); // id -> { e, promesa }
const fallaron = new Set();

/** La planilla anterior, null si no hay, { buscando: true } si viene en camino o { fallo: true } si no se pudo traer. */
export function planillaPrevia(id) {
  if (previas.has(id)) return previas.get(id).p;
  if (pidiendo.has(id)) return { buscando: true };
  return fallaron.has(id) ? { fallo: true } : null;
}

/** La pide (o la renueva) por detrás. Si cambia lo que se sabía, avisa a la pantalla con 'planilla-previa'. */
export function traerPlanillaPrevia(t) {
  const { id } = t, e = edificio(t), ya = pidiendo.get(id);
  if (ya && ya.e === e) return ya.promesa;
  const conAviso = (cambiar) => {
    const antes = JSON.stringify(planillaPrevia(id));
    cambiar();
    if (JSON.stringify(planillaPrevia(id)) !== antes) window.dispatchEvent(new CustomEvent('planilla-previa', { detail: id }));
  };
  const pedido = { e };
  pedido.promesa = (async () => {
    let llego = false, p = null;
    try {
      // Primero, lo que falta mandar de esa tarea: recién creada, el servidor todavía no la conoce.
      if (await esperar(id)) { p = (await llamar('planillas.previa', { id })) || null; llego = true; }
    } catch { /* sin señal: queda lo que ya se sabía o { fallo } */ }
    if (pidiendo.get(id) !== pedido) return; // le cambiaron el cliente mientras tanto: vale el pedido nuevo
    conAviso(() => {
      pidiendo.delete(id);
      if (llego) guardarPrevia(id, { e, p }); else if (!previas.has(id)) fallaron.add(id);
    });
  })();
  conAviso(() => {
    if (previas.has(id) && previas.get(id).e !== e) previas.delete(id); // era la de otro edificio
    fallaron.delete(id);
    pidiendo.set(id, pedido);
  });
  return pedido.promesa;
}
function guardarPrevia(id, x) {
  previas.delete(id); previas.set(id, x); // las más nuevas, al final
  while (previas.size > MAX_PREVIAS) previas.delete(previas.keys().next().value);
  if (sesionGuardada()) escribir(KP, JSON.stringify([...previas]));
}
window.addEventListener('buscar-previa', (e) => traerPlanillaPrevia(e.detail)); // "Probar de nuevo"

/** app.js dice cómo se manda: fn(tarea, planilla). */
let mandar = () => {};
export function alMandarPlanilla(fn) { mandar = fn; }
export function mandarPlanilla(t, planilla) { mandar(t, planilla); }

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
}

export async function llamar(accion, datos = {}, { sinAuth = false } = {}) {
  const s = sesionGuardada();
  const auth = sinAuth || !s ? {} : { sesionId: s.sesionId, sesion: s.sesion };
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
  if (!j.ok) {
    if (j.codigo === 'SESION_VENCIDA') {
      borrarSesion();
      eventos.dispatchEvent(new Event('sesion-vencida'));
    }
    throw new ErrorApi(j.codigo, j.mensaje);
  }
  return j.resultado;
}

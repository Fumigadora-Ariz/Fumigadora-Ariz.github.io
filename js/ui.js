// Ayudas de pantalla: escapar texto, fechas, avisos, diálogos.

export function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export const $ = (sel, raiz = document) => raiz.querySelector(sel);
export const $$ = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
  'septiembre', 'octubre', 'noviembre', 'diciembre'];

export function iso(d) {
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}
export function hoy() { return iso(new Date()); }
export function deIso(s) {
  const [a, m, d] = s.split('-').map(Number);
  return new Date(a, m - 1, d, 12);
}
export function sumarDias(s, n) {
  const d = deIso(s); d.setDate(d.getDate() + n); return iso(d);
}
export function fechaLinda(s) {
  const d = deIso(s);
  const base = `${DIAS[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`;
  if (s === hoy()) return 'Hoy, ' + base;
  if (s === sumarDias(hoy(), 1)) return 'Mañana, ' + base;
  return base.charAt(0).toUpperCase() + base.slice(1);
}
/** Pantalla de entrada: "Buen día, Bico" (hasta las 12), "Buenas tardes" (hasta las 20), "Buenas noches". */
export function saludo(nombre) {
  const h = new Date().getHours();
  const s = h >= 5 && h < 12 ? 'Buen día' : h >= 12 && h < 20 ? 'Buenas tardes' : 'Buenas noches';
  return nombre ? `${s}, ${nombre}` : s;
}
/** "Martes 22 de diciembre" (la fecha de hoy, sin "Hoy," adelante) */
export function fechaDeHoy() {
  const d = new Date(), n = DIAS[d.getDay()];
  return `${n.charAt(0).toUpperCase() + n.slice(1)} ${d.getDate()} de ${MESES[d.getMonth()]}`;
}
/** "Lunes 21" */
export function diaCorto(s) {
  const d = deIso(s), n = DIAS[d.getDay()];
  return n.charAt(0).toUpperCase() + n.slice(1) + ' ' + d.getDate();
}
export function fechaCorta(s) {
  const [a, m, d] = s.split('-');
  return `${d}/${m}/${a}`;
}
export function nombreMes(anio, mes) {
  return MESES[mes].charAt(0).toUpperCase() + MESES[mes].slice(1) + ' ' + anio;
}
export function plata(n) {
  if (n == null || n === '') return '';
  return '$' + Number(n).toLocaleString('es-AR', { maximumFractionDigits: 2 });
}
export function horaDe(isoHora) {
  return isoHora ? isoHora.substring(11, 16) : '';
}
/** Para buscar sin importar mayúsculas, tildes, "Nº", puntos. */
export function normalizar(s) {
  return String(s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/N[°º]\s*/g, '').replace(/[.\-,°º]/g, ' ').replace(/\s+/g, ' ').trim();
}

let timerAviso;
export function aviso(texto, tipo = 'info') {
  const el = $('#aviso');
  el.textContent = texto;
  el.className = 'aviso visible ' + tipo;
  clearTimeout(timerAviso);
  timerAviso = setTimeout(() => { el.className = 'aviso'; }, tipo === 'error' ? 6000 : 3000);
}

/**
 * Diálogo con botones. botones: [{texto, valor, clase, validar}] -> Promise(valor | null)
 * volver: agrega abajo "← Volver" para salir sin elegir nada (devuelve null).
 */
export function dialogo({ titulo, html = '', botones, volver = false, foco = true, alAbrir = null }) {
  return new Promise((resolver) => {
    const fondo = document.createElement('div');
    fondo.className = 'dialogo-fondo';
    fondo.innerHTML = `<div class="dialogo" role="dialog" aria-modal="true">
      <h3>${esc(titulo)}</h3><div class="dialogo-cuerpo">${html}</div>
      <div class="dialogo-botones">${botones.map((b, i) =>
        `<button type="button" class="btn ${b.clase || ''}" data-i="${i}">${esc(b.texto)}</button>`).join('')}</div>
      ${volver ? `<button type="button" class="btn volver" data-volver="1">${typeof volver === 'string' ? esc(volver) : 'Volver'}</button>` : ''}</div>`;
    document.body.appendChild(fondo);
    const cerrar = (v) => { fondo.remove(); resolver(v); };
    fondo.addEventListener('click', (e) => {
      if (e.target === fondo || e.target.closest('[data-volver]')) return cerrar(null);
      const b = e.target.closest('button[data-i]');
      if (!b) return;
      const def = botones[Number(b.dataset.i)];
      if (def.validar) {
        const v = def.validar(fondo);
        if (v === false) return;
        return cerrar(v);
      }
      cerrar(def.valor);
    });
    if (alAbrir) alAbrir(fondo);
    const primero = fondo.querySelector('input, select, textarea');
    if (primero && foco) primero.focus();
  });
}

export function confirmar(titulo, texto, si = 'Sí', no = 'No') {
  return dialogo({
    titulo, html: texto ? `<p>${esc(texto)}</p>` : '',
    botones: [{ texto: no, valor: false }, { texto: si, valor: true, clase: 'primario' }],
  });
}

export function cargando(si) {
  $('#cargando').classList.toggle('visible', !!si);
}

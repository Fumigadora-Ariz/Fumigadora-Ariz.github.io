// Planilla de control: el operario marca depto por depto (Fumigó / No quiere / No hay nadie).
// Se guarda en el celular mientras la completa (borrador) y al terminar se manda; el servidor arma el PDF.
// Si el edificio ya tuvo planilla, ofrece "Usar la misma" (pisos, letras, cuántos locales y nombres de la vez pasada).
// Locales: van al final de la lista. Con "Usar la misma" queda la cantidad; el nombre del local se pregunta
// SIEMPRE (de un mes a otro cambian), con el de la vez pasada ya escrito para confirmarlo o cambiarlo.
// ESTE ARCHIVO ES EL MISMO EN LAS DOS APPS: se edita en operarios/www/js/planilla.js y
// tools/publicar-general.ps1 lo copia a general/js/planilla.js. Lo propio de cada app va en planilla-entorno.js.
import {
  esc, $, $$, fechaCorta, aviso, dialogo,
  borradorPlanilla, guardarBorradorPlanilla, planillaPrevia, mandarPlanilla,
} from './planilla-entorno.js';
import { ico } from './iconos.js';

const LETRAS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const ACC = {
  FUMIGO: { texto: 'Fumigó', ico: ico.si },
  NO_QUIERE: { texto: 'No quiere', ico: ico.no },
  NADIE: { texto: 'No hay nadie', ico: ico.puerta },
};
const OBS = ['Volver otro día', 'Hay mascota', 'Pidió que no fumiguen la cocina'];
// Desratización: la misma planilla con otras palabras (adentro la acción sigue siendo FUMIGO).
const esDesrat = () => !!abierta && abierta.t.tipo === 'DESRATIZACION';
const textoAcc = (a) => (a === 'FUMIGO' && esDesrat() ? 'Desratizó' : ACC[a].texto);
const observaciones = () => (esDesrat() ? OBS.slice(0, 2) : OBS);

let abierta = null; // { t, p, fin }

/** Abre la planilla de la tarea. Devuelve una promesa que se resuelve al cerrarla (true si la terminó). */
export function abrirPlanilla(t) {
  return new Promise((fin) => {
    let p = borradorPlanilla(t.id);
    if (!p) p = { modo: '', pb: true, pisos: 5, letras: 4, unidades: 20, filas: [], paso: 'armar' };
    abierta = { t, p, fin };
    let el = $('#planilla');
    if (!el) { el = document.createElement('section'); el.id = 'planilla'; el.className = 'planilla'; document.body.appendChild(el); }
    el.classList.remove('oculto');
    document.body.classList.add('con-planilla');
    dibujar();
  });
}

/** Botón "atrás" del celular: si la planilla está abierta, vuelve (guardando). */
export function cerrarPlanilla() {
  if (!abierta) return false;
  if (abierta.p.paso === 'lista' && !abierta.p.filas.some((f) => f.accion)) { abierta.p.paso = 'armar'; guardar(); dibujar(); return true; }
  salir(false);
  return true;
}

function salir(terminada) {
  const { fin } = abierta;
  guardar();
  abierta = null;
  $('#planilla').classList.add('oculto');
  document.body.classList.remove('con-planilla');
  fin(terminada);
}

// Guarda el borrador. Anota cuándo quedó completa (todos los deptos marcados): a los 15 min
// sin finalizar la tarea le llega "Ya terminaste de completar la planilla..." (lo arma app.js).
function guardar() {
  const { t, p } = abierta;
  const completa = p.paso === 'lista' && p.filas.length > 0 && !cuenta(p).falta;
  if (completa && !p.completaEn) p.completaEn = Date.now();
  if (!completa) delete p.completaEn;
  guardarBorradorPlanilla(t.id, p);
  window.dispatchEvent(new CustomEvent('planilla-cambio', { detail: t }));
}
const lugar = () => abierta.t.direccion || abierta.t.nombre || '';

/** Arma la lista de deptos según la forma del edificio, conservando lo ya marcado. */
function armarFilas(p, previa = null) {
  const antes = Object.fromEntries(p.filas.map((f) => [f.u, f]));
  const nombresPrevios = previa && previa.modo === p.modo ? previa.nombres || {} : {};
  const filas = [];
  const agregar = (u, piso, dto) => {
    filas.push(antes[u] || { u, piso, dto, accion: '', nombre: '', obs: '', previo: nombresPrevios[u] || '' });
  };
  // Los edificios se fumigan de arriba hacia abajo: la lista empieza por el último piso (o la última unidad).
  if (p.modo === 'PISO') {
    pisosDe(p).slice().reverse().forEach((piso) => { for (let l = 0; l < letrasDe(p, piso); l++) agregar(`${piso}-${LETRAS[l]}`, piso, LETRAS[l]); });
  } else {
    for (let n = p.unidades; n >= 1; n--) agregar(String(n), '', '');
  }
  for (let n = 1; p.hayLocales && n <= p.locales; n++) {
    const u = 'L' + n, de = (k) => ((previa && previa[k]) || {})[u] || '';
    filas.push(antes[u] || { u, piso: '', dto: '', esLocal: true, accion: '', local: '', nombre: '', obs: '', localPrevio: de('nombresLocales'), previo: de('nombres') });
  }
  p.filas = filas;
}

/** Pisos del edificio: PB (si hay), 1, 2, … */
const pisosDe = (p) => (p.pb ? ['PB'] : []).concat(Array.from({ length: p.pisos }, (_, i) => String(i + 1)));
/** Cuántas letras tiene ese piso: la de la mayoría, salvo que ese piso tenga otra cantidad. */
const letrasDe = (p, piso) => ((p.letrasPiso || {})[piso] || p.letras);
/** Deja en letrasPiso solo los pisos que existen y que son distintos de la mayoría. */
function ordenarLetrasPiso(p) {
  const lp = {};
  pisosDe(p).forEach((piso) => { const n = (p.letrasPiso || {})[piso]; if (n && n !== p.letras) lp[piso] = n; });
  p.letrasPiso = lp;
}
const nombrePiso = (piso) => (piso === 'PB' ? 'Planta baja' : 'Piso ' + piso);

const etiqueta = (f) => (f.esLocal ? 'Local ' + f.u.slice(1) : f.piso ? (f.piso === 'PB' ? `PB ${f.dto}` : `${f.piso}° ${f.dto}`) : `Unidad ${f.u}`);
const cuantosLocales = (n) => (n === 1 ? '1 local' : n + ' locales');
const cantidad = (p) => (p.modo === 'PISO' ? pisosDe(p).reduce((s, piso) => s + letrasDe(p, piso), 0) : p.unidades);
function forma(p) {
  const conLocales = p.hayLocales && p.locales ? ' · ' + cuantosLocales(p.locales) : '';
  if (p.modo !== 'PISO') return `Por número de unidad · 1 a ${p.unidades}${conLocales}`;
  let txt = `Por piso y letra · ${p.pb ? 'PB' : '1°'} a ${p.pisos}° · A a ${LETRAS[p.letras - 1]}`;
  // Pisos con otra cantidad, agrupados: "pisos 5 a 7: A a C"
  const distintos = pisosDe(p).filter((x) => (p.letrasPiso || {})[x] && p.letrasPiso[x] !== p.letras);
  const grupos = [];
  distintos.forEach((x) => {
    const g = grupos[grupos.length - 1], n = p.letrasPiso[x];
    const sig = (a) => (a === 'PB' ? '1' : String(Number(a) + 1));
    if (g && g.n === n && sig(g.hasta) === x) g.hasta = x; else grupos.push({ desde: x, hasta: x, n });
  });
  grupos.forEach((g) => {
    const nom = (x) => (x === 'PB' ? 'PB' : x + '°');
    txt += ` (${g.desde === g.hasta ? 'piso ' + nom(g.desde) : 'pisos ' + nom(g.desde) + ' a ' + nom(g.hasta)}: A a ${LETRAS[g.n - 1]})`;
  });
  return txt + conLocales;
}

function dibujar() {
  const el = $('#planilla');
  el.innerHTML = abierta.p.paso === 'lista' ? htmlLista() : htmlArmar();
  (abierta.p.paso === 'lista' ? conectarLista : conectarArmar)(el);
}

// ---------- Paso 1: cómo es el edificio ----------

/**
 * "Usar la misma", si el edificio ya tuvo planilla. En la General la planilla abre sin esperar al servidor: mientras
 * la de la vez pasada viene en camino, planillaPrevia() da { buscando } y, si no se pudo traer, { fallo }
 * (en la app de operarios ya está en el celular: nunca pasa).
 */
function htmlVezPasada() {
  const previa = planillaPrevia(abierta.t.id), caja = (x) => `<div class="pl-caja pl-previa">${x}</div>`;
  if (previa && previa.modo) {
    return caja(`<p>La vez pasada (${esc(fechaCorta(previa.fecha))}) fue:<br><strong>${esc(forma(previa))}</strong></p>
      <button type="button" class="btn primario grande" data-previa="1">Usar la misma</button>`) + '<h3>O armala distinta:</h3>';
  }
  if (previa && previa.fallo) {
    return caja(`<p>No se pudo buscar la planilla de la vez pasada.</p>
      <button type="button" class="btn" data-buscar-previa="1">Probar de nuevo</button>`);
  }
  if (previa && previa.buscando) { abierta.buscaba = true; return caja('<p class="pl-ayuda">Buscando la planilla de la vez pasada…</p>'); }
  // Se buscó a la vista y no hay: se dice (y el recuadro no desaparece justo cuando se está por tocar algo).
  return abierta.buscaba ? caja('<p class="pl-ayuda">Este edificio todavía no tiene una planilla anterior.</p>') : '';
}

/** Llegó (o cambió) la planilla de la vez pasada con la pantalla abierta: se muestra sin mover lo demás. */
window.addEventListener('planilla-previa', (e) => {
  if (!abierta || abierta.t.id !== e.detail) return;
  const { t, p } = abierta, el = $('#planilla'), previa = planillaPrevia(t.id);
  if (p.paso !== 'lista') { abierta.llegoEn = Date.now(); $('#pl-vez-pasada', el).innerHTML = htmlVezPasada(); return; }
  if (!previa || !previa.modo) return;
  // Ya la estaba llenando: se completan los nombres de la vez pasada donde faltan, sin tocar lo marcado.
  p.filas.forEach((f) => {
    if (!f.previo && (f.esLocal || previa.modo === p.modo)) f.previo = (previa.nombres || {})[f.u] || '';
    if (f.esLocal && !f.localPrevio) f.localPrevio = (previa.nombresLocales || {})[f.u] || '';
  });
  const y = el.scrollTop;
  guardar(); dibujar();
  el.scrollTop = y;
});

function htmlArmar() {
  const { t, p } = abierta;
  const stepper = (campo, valor, texto) => `<div class="pl-caja"><span>${texto}</span>
    <div class="pl-stepper"><button type="button" class="btn" data-menos="${campo}" aria-label="Menos">−</button>
    <strong>${valor}</strong><button type="button" class="btn" data-mas="${campo}" aria-label="Más">+</button></div></div>`;
  let html = `<header class="pl-cab"><div class="pl-ancho pl-tit"><button type="button" class="btn-icono" data-salir="1" aria-label="Volver">${ico.atras}</button>
    <h2>${esDesrat() ? 'Planilla de desratización' : 'Planilla de control'}</h2></div></header><div class="pl-cuerpo">
    <p class="pl-dir dir">${esc(lugar())}</p><div id="pl-vez-pasada">${htmlVezPasada()}</div>`;
  html += `<h3>¿Cómo están numerados los departamentos?</h3>
    <div class="pl-modos">
      <button type="button" class="btn ${p.modo === 'PISO' ? 'primario' : ''}" data-modo="PISO">Por piso y letra<small>Ej.: 3° B</small></button>
      <button type="button" class="btn ${p.modo === 'UNIDAD' ? 'primario' : ''}" data-modo="UNIDAD">Por número de unidad<small>Ej.: Unidad 12</small></button>
    </div>`;
  if (p.modo === 'PISO') {
    html += `<div class="pl-caja"><span>¿Hay departamentos en planta baja?</span>
      <div class="pl-sino"><button type="button" class="btn ${p.pb ? 'primario' : ''}" data-pb="1">Sí</button>
      <button type="button" class="btn ${!p.pb ? 'primario' : ''}" data-pb="0">No</button></div></div>
      ${stepper('pisos', p.pisos + '°', '¿Hasta qué piso llega?')}
      ${stepper('letras', LETRAS[p.letras - 1], '¿Hasta qué letra hay en la mayoría de los pisos?')}`;
    const hayDistintos = Object.keys(p.letrasPiso || {}).length > 0;
    if (p.verPisos || hayDistintos) {
      // Un renglón por piso (de arriba para abajo, como el edificio) con su cantidad de letras.
      html += `<div class="pl-caja"><span>Cantidad de deptos de cada piso</span>
        <p class="pl-ayuda">Tocá − o + en los pisos que tienen otra cantidad.</p>
        ${pisosDe(p).slice().reverse().map((piso) => {
          const n = letrasDe(p, piso), distinto = n !== p.letras;
          return `<div class="pl-piso-fila ${distinto ? 'distinto' : ''}"><span>${esc(nombrePiso(piso))}</span>
            <button type="button" class="btn" data-pmenos="${piso}" aria-label="Menos">−</button><strong>A a ${LETRAS[n - 1]}</strong>
            <button type="button" class="btn" data-pmas="${piso}" aria-label="Más">+</button></div>`;
        }).join('')}</div>`;
    } else {
      html += `<button type="button" class="btn pl-otros" data-verpisos="1">Algunos pisos tienen otra cantidad de deptos</button>`;
    }
  } else if (p.modo === 'UNIDAD') {
    html += stepper('unidades', p.unidades, '¿Cuántas unidades hay?');
  }
  if (p.modo) {
    html += `<div class="pl-caja" id="pl-locales"><span>¿El edificio tiene locales?</span>
        <div class="pl-sino"><button type="button" class="btn ${p.hayLocales === true ? 'primario' : ''}" data-locales="1">Sí</button>
        <button type="button" class="btn ${p.hayLocales === false ? 'primario' : ''}" data-locales="0">No</button></div></div>
      ${p.hayLocales ? stepper('locales', p.locales, '¿Cuántos locales hay?') : ''}
      <p class="pl-total">Son <strong>${cantidad(p)}</strong> ${p.modo === 'PISO' ? 'departamentos' : 'unidades'}${p.hayLocales ? ` y <strong>${p.locales}</strong> ${p.locales === 1 ? 'local' : 'locales'}` : ''}.</p>
      <button type="button" class="btn primario grande" data-empezar="1">Empezar la planilla</button>`;
  }
  return html + '</div>';
}

/** Planilla armada ("Usar la misma" o "Empezar la planilla"): la app la cuenta como "Comencé la tarea". */
function avisarArmada(t) { window.dispatchEvent(new CustomEvent('planilla-armada', { detail: t })); }

function conectarArmar(el) {
  const { t, p } = abierta;
  el.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.salir) return salir(false);
    if (b.dataset.previa && Date.now() - (abierta.llegoEn || 0) < 500) return; // recién apareció bajo el dedo: era para otro botón
    if (b.dataset.buscarPrevia) { window.dispatchEvent(new CustomEvent('buscar-previa', { detail: t })); return; }
    if (b.dataset.empezar && p.hayLocales === undefined) {
      aviso('Contestá si el edificio tiene locales', 'error');
      $('#pl-locales', el).scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    let locales = null; // "Usar la misma" de una planilla que no decía si hay locales: se pregunta una vez
    if (b.dataset.previa && typeof planillaPrevia(t.id).hayLocales !== 'boolean') {
      locales = await dialogo({
        titulo: '¿El edificio tiene locales?', html: '<p>La planilla de la vez pasada no lo decía.</p>', volver: true,
        botones: [{ texto: 'No', valor: 'no' }, { texto: 'Sí', valor: 'si', clase: 'primario' }],
      });
      if (!locales || !abierta) return;
    }
    p.terminada = false;
    if (b.dataset.previa) {
      const previa = planillaPrevia(t.id);
      Object.assign(p, { modo: previa.modo, pb: !!previa.pb, pisos: previa.pisos || 1, letras: previa.letras || 1,
        unidades: previa.unidades || 1, letrasPiso: { ...(previa.letrasPiso || {}) },
        hayLocales: locales ? locales === 'si' : previa.hayLocales, locales: previa.locales || 1 });
      if (locales === 'si') { // falta saber cuántos: se queda acá, en "¿Cuántos locales hay?"
        guardar(); dibujar();
        $('#pl-locales', el).scrollIntoView({ block: 'start' });
        return;
      }
      armarFilas(p, previa);
      p.paso = 'lista';
      avisarArmada(t);
    } else if (b.dataset.modo) p.modo = b.dataset.modo;
    else if (b.dataset.pb) { p.pb = b.dataset.pb === '1'; ordenarLetrasPiso(p); }
    else if (b.dataset.locales) { p.hayLocales = b.dataset.locales === '1'; p.locales = p.locales || 1; }
    else if (b.dataset.mas || b.dataset.menos) {
      const campo = b.dataset.mas || b.dataset.menos, d = b.dataset.mas ? 1 : -1;
      const max = { pisos: 60, letras: 26, unidades: 400, locales: 30 }[campo];
      p[campo] = Math.min(max, Math.max(1, p[campo] + d));
      ordenarLetrasPiso(p);
    } else if (b.dataset.verpisos) p.verPisos = true;
    else if (b.dataset.pmas || b.dataset.pmenos) {
      const piso = b.dataset.pmas || b.dataset.pmenos, d = b.dataset.pmas ? 1 : -1;
      p.letrasPiso = { ...(p.letrasPiso || {}), [piso]: Math.min(26, Math.max(1, letrasDe(p, piso) + d)) };
      ordenarLetrasPiso(p);
    } else if (b.dataset.empezar) {
      armarFilas(p, planillaPrevia(t.id));
      p.paso = 'lista';
      avisarArmada(t);
    }
    guardar(); dibujar();
    if (p.paso === 'lista') el.scrollTop = 0;
  };
}

// ---------- Paso 2: depto por depto ----------

function cuenta(p) {
  const c = { FUMIGO: 0, NO_QUIERE: 0, NADIE: 0, falta: 0 };
  p.filas.forEach((f) => { if (f.accion) c[f.accion]++; else c.falta++; });
  return c;
}

/** Parte de arriba: cuántos van marcados, la barra de avance y los títulos de las columnas (con la cuenta de cada una). */
function htmlCuenta(p) {
  const c = cuenta(p), total = p.filas.length, van = total - c.falta;
  const que = p.hayLocales ? 'marcados' : p.modo === 'PISO' ? 'deptos marcados' : 'unidades marcadas';
  return `<div class="pl-ancho pl-cuenta"><div class="pl-cuantos">${c.falta ? `${van} de ${total} ${que}, ${c.falta === 1 ? 'falta 1' : 'faltan ' + c.falta}`
    : p.hayLocales ? 'Están todos marcados' : p.modo === 'PISO' ? `Están los ${total} deptos marcados` : `Están las ${total} unidades marcadas`}</div>
    <div class="avance"><i style="width:${total ? Math.round(100 * van / total) : 0}%"></i></div>
    <div class="pl-cols"><span>${p.modo === 'PISO' ? 'Depto' : 'Unidad'}</span>${Object.keys(ACC).map((k) =>
      `<span>${textoAcc(k)}<b>${c[k]}</b></span>`).join('')}<span class="pl-sep">Observación<b>${p.filas.filter((f) => f.obs).length}</b></span></div></div>`;
}

function htmlLista() {
  const { p } = abierta;
  let html = `<header class="pl-cab"><div class="pl-ancho pl-tit"><button type="button" class="btn-icono" data-salir="1" aria-label="Volver">${ico.atras}</button>
    <h2 class="dir">${esc(lugar())}</h2></div>${htmlCuenta(p)}</header><div class="pl-ancho">`;
  // Observaciones de la vez pasada: se muestran aparte (la nueva arranca vacía).
  const antes = Object.fromEntries(((planillaPrevia(abierta.t.id) || {}).obs || []).map((o) => [o.u, o.obs]));
  p.filas.forEach((f, i) => {
    const ultima = p.modo === 'PISO' && p.filas[i + 1] && p.filas[i + 1].piso !== f.piso; // línea más marcada entre pisos
    if (f.esLocal && !(p.filas[i - 1] || {}).esLocal) html += '<div class="pl-grupo">Locales</div>';
    html += `<div class="pl-fila ${f.accion || ''} ${ultima ? 'pl-ult' : ''}" data-i="${i}">
      <div><div class="pl-u">${esc(etiqueta(f))}</div>
      ${f.esLocal && f.accion ? `<div class="pl-det pl-nota">${esc(f.local.toUpperCase())}</div>` : ''}
      ${f.esLocal && !f.accion && f.localPrevio ? `<div class="pl-det">La vez pasada: ${esc(f.localPrevio.toUpperCase())}</div>` : ''}
      ${f.accion === 'FUMIGO' && f.nombre ? `<div class="pl-det">Atendió ${esc(f.nombre.toUpperCase())}</div>` : ''}
      ${antes[f.u] ? `<div class="pl-det pl-antes">${f.esLocal ? 'Obs. de la vez pasada' : 'La vez pasada'}: ${esc(String(antes[f.u]).toUpperCase())}</div>` : ''}
      ${f.obs ? `<div class="pl-det ${f.esLocal ? '' : 'pl-nota'}">${f.esLocal ? 'Obs.: ' : ''}${esc(f.obs.toUpperCase())}</div>` : ''}</div>
      ${Object.entries(ACC).map(([k, a]) =>
        `<button type="button" class="pl-op ${k} ${f.accion === k ? 'elegido' : ''}" data-a="${k}" data-i="${i}" aria-label="${esc(etiqueta(f))}: ${textoAcc(k)}" aria-pressed="${f.accion === k}">${a.ico}</button>`).join('')}
      <span class="pl-sep"><button type="button" class="pl-op pl-obs ${f.obs ? 'elegido' : ''}" data-obs="${i}" aria-label="${esc(etiqueta(f))}: ${f.obs ? 'cambiar' : 'agregar'} observación">${ico.nota}</button></span>
    </div>`;
  });
  const falta = cuenta(p).falta;
  html += `<button type="button" class="pl-cambiar" data-cambiar="1">Cambiar pisos, unidades o locales</button></div>
    <div class="pl-pie"><div class="pl-ancho"><button type="button" class="btn primario grande ${falta ? 'falta' : ''}" data-terminar="1">Terminar planilla</button></div></div>`;
  return html;
}

function conectarLista(el) {
  const { p } = abierta;
  el.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.salir) return salir(false);
    if (b.dataset.terminar) return terminar();
    p.terminada = false; // cambió algo: hay que volver a "Terminar planilla" para mandarla
    if (b.dataset.cambiar) { p.paso = 'armar'; guardar(); dibujar(); el.scrollTop = 0; return; }
    if (b.dataset.obs) {
      const f = p.filas[Number(b.dataset.obs)];
      const obs = await pedirObservacion(f);
      if (obs === null) return;
      f.obs = obs; guardar(); redibujarFila(el, Number(b.dataset.obs));
      return;
    }
    if (b.dataset.a) {
      const i = Number(b.dataset.i), f = p.filas[i], a = b.dataset.a;
      if (f.esLocal && (a === 'FUMIGO' || f.accion !== a)) {
        const r = await pedirLocal(f, a);
        if (r === null) return;
        f.accion = a; f.local = r.local; f.nombre = r.nombre;
      } else if (a === 'FUMIGO') {
        const nombre = await pedirNombre(f);
        if (nombre === null) return;
        f.accion = 'FUMIGO'; f.nombre = nombre;
      } else {
        f.accion = f.accion === a ? '' : a; // tocar de nuevo el mismo lo desmarca
        f.nombre = '';
      }
      guardar(); redibujarFila(el, i);
    }
  };
}

/** Redibuja solo una fila y el contador (para no perder la posición en la lista). */
function redibujarFila(el, i) {
  const y = el.scrollTop;
  const tmp = document.createElement('div');
  tmp.innerHTML = htmlLista();
  $('.pl-cuenta', el).replaceWith($('.pl-cuenta', tmp));
  $('.pl-pie', el).replaceWith($('.pl-pie', tmp));
  $(`.pl-fila[data-i="${i}"]`, el).replaceWith($(`.pl-fila[data-i="${i}"]`, tmp));
  el.scrollTop = y;
}

function chips(lista) {
  return `<div class="pl-chips">${lista.map((x) => `<button type="button" class="btn chico" data-chip="${esc(x)}">${esc(x)}</button>`).join('')}</div>`;
}

/** Nombre de quien atendió: se escribe a mano (sin opciones rápidas, pedido del dueño 15/12/2026). */
async function pedirNombre(f) {
  return dialogo({
    titulo: `${etiqueta(f)}: ¿quién atendió?`,
    html: `${f.previo ? `<p>La vez pasada atendió <strong>${esc(f.previo.toUpperCase())}</strong>.</p>` : ''}
      <input type="text" id="pl-nombre" maxlength="60" placeholder="Escribí el nombre de quien atendió" value="${esc(f.nombre || '')}"
        autocomplete="off" autocapitalize="characters" style="text-transform:uppercase">`,
    volver: true,
    botones: [{
      texto: textoAcc('FUMIGO'), clase: 'primario',
      validar: (raiz) => {
        const v = $('#pl-nombre', raiz).value.trim();
        if (!v) { aviso('Escribí el nombre de quien atendió', 'error'); return false; }
        return v.toUpperCase();
      },
    }],
  });
}

/**
 * Local: el nombre del local siempre; quién atendió, solo si se fumigó. Si se sabe el nombre de la vez pasada
 * ya viene escrito, pero igual se pregunta (los locales cambian de un mes a otro, pedido del dueño 22/12/2026).
 */
async function pedirLocal(f, a) {
  const campo = (id, rotulo, ejemplo, valor) => `<label class="pl-campo" for="${id}">${rotulo}</label><input type="text" id="${id}" maxlength="60"
    placeholder="${ejemplo}" value="${esc(valor || '')}" autocomplete="off" autocapitalize="characters" style="text-transform:uppercase">`;
  const deAntes = !f.local && f.localPrevio;
  return dialogo({
    titulo: `${etiqueta(f)}: ${textoAcc(a).toLowerCase()}`,
    html: `${deAntes ? '<p>El nombre es el de la vez pasada. Si cambió, escribí el nuevo.</p>' : ''}${campo('pl-local', 'Nombre del local', 'Escribí el nombre del local', f.local || f.localPrevio)}
      <div class="pl-chips"><button type="button" class="btn chico" data-sin-nombre="1">No tiene nombre</button></div>
      ${a === 'FUMIGO' ? campo('pl-nombre', '¿Quién atendió?', 'Escribí el nombre de quien atendió', f.nombre) : ''}${a === 'FUMIGO' && f.previo ? `<p class="pl-ayuda">La vez pasada atendió ${esc(f.previo.toUpperCase())}.</p>` : ''}`,
    volver: true, foco: false,
    alAbrir: (raiz) => {
      const local = $('#pl-local', raiz), nombre = $('#pl-nombre', raiz);
      $('[data-sin-nombre]', raiz).onclick = () => { local.value = 'SIN NOMBRE'; };
      local.onfocus = () => local.select(); // al tocarlo, lo que se escribe reemplaza el nombre anterior
      if (!local.value) local.focus(); else if (nombre && !nombre.value) nombre.focus();
    },
    botones: [{
      texto: 'Guardar', clase: 'primario',
      validar: (raiz) => {
        const local = $('#pl-local', raiz).value.trim().toUpperCase();
        if (!local) { aviso('Escribí el nombre del local', 'error'); return false; }
        const nombre = a === 'FUMIGO' ? $('#pl-nombre', raiz).value.trim().toUpperCase() : '';
        if (a === 'FUMIGO' && !nombre) { aviso('Escribí el nombre de quien atendió', 'error'); return false; }
        return { local, nombre };
      },
    }],
  });
}

async function pedirObservacion(f) {
  return dialogo({
    titulo: `${etiqueta(f)}: observación`,
    html: `<textarea id="pl-obs" maxlength="120" rows="2" autocapitalize="characters" style="text-transform:uppercase" placeholder="Escribí algo corto (o tocá una opción)">${esc(f.obs || '')}</textarea>${chips(observaciones())}`,
    foco: false, volver: true,
    alAbrir: (raiz) => { raiz.addEventListener('click', (e) => { const c = e.target.closest('[data-chip]'); if (c) $('#pl-obs', raiz).value = c.dataset.chip; }); },
    botones: [
      { texto: 'Borrar', valor: '' },
      { texto: 'Guardar', clase: 'primario', validar: (raiz) => $('#pl-obs', raiz).value.trim().toUpperCase() },
    ],
  });
}

async function terminar() {
  const { t, p } = abierta;
  const c = cuenta(p);
  if (c.falta === p.filas.length) { aviso(p.hayLocales ? 'Marcá al menos un departamento o local' : 'Marcá al menos un departamento', 'error'); return; }
  if (c.falta) {
    // Decir CUÁLES quedaron sin marcar (por si se saltearon alguno sin querer).
    const faltan = p.filas.map((f, i) => ({ f, i })).filter((x) => !x.f.accion);
    const nombres = faltan.slice(0, 12).map((x) => `<strong>${esc(etiqueta(x.f))}</strong>`).join(', ')
      + (faltan.length > 12 ? ` y ${faltan.length - 12} más` : '');
    const r = await dialogo({
      titulo: faltan.length === 1 ? `${etiqueta(faltan[0].f)} quedó sin completar` : `Quedaron ${faltan.length} sin completar`,
      html: `<p>${faltan.every((x) => x.f.esLocal) ? (faltan.length === 1 ? 'Ese local' : 'Estos locales') : faltan.some((x) => x.f.esLocal) ? 'Estos deptos y locales' : faltan.length === 1 ? 'Ese depto' : 'Estos deptos'} no ${faltan.length === 1 ? 'tiene' : 'tienen'} ninguna opción marcada:</p>
        <p>${nombres}</p>${t.conPlanilla ? '<p>Este edificio es <strong>con planilla</strong>: hay que completar todos (' + textoAcc('FUMIGO').toLowerCase() + ', no quiso o no había nadie).</p>' : `<p>¿Te ${faltan.length === 1 ? 'lo' : 'los'} salteaste sin querer?</p>`}`,
      volver: true,
      // Edificio con planilla obligatoria: hay que completarla toda (cada depto: fumigó, no quiso o no había nadie).
      botones: t.conPlanilla ? [
        { texto: faltan.length === 1 ? 'Ir a completarlo' : 'Ir al primero', valor: 'ir', clase: 'primario' },
      ] : [
        { texto: faltan.length === 1 ? 'Ir a completarlo' : 'Ir al primero', valor: 'ir', clase: 'primario' },
        { texto: faltan.length === 1 ? 'Terminar igual (queda en blanco)' : 'Terminar igual (quedan en blanco)', valor: 'terminar' },
      ],
    });
    if (r === 'ir') {
      const el = $(`.pl-fila[data-i="${faltan[0].i}"]`, $('#planilla'));
      if (el) {
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        el.classList.add('pl-falta');
        setTimeout(() => el.classList.remove('pl-falta'), 2500);
      }
      return;
    }
    if (r !== 'terminar') return;
  }
  const envio = {
    modo: p.modo, pb: p.pb, pisos: p.pisos, letras: p.letras, unidades: p.unidades, letrasPiso: p.letrasPiso || {},
    hayLocales: p.hayLocales, locales: p.hayLocales ? p.locales : 0,
    filas: p.filas.map(({ u, piso, dto, accion, nombre, obs, esLocal, local }) => ({ u, piso, dto, accion, nombre, obs, ...(esLocal ? { esLocal, local: accion ? local : '' } : {}) })),
  };
  p.terminada = true;
  guardar();
  const envioEnCurso = mandarPlanilla(t, envio); // celular: a la cola (sin esperar); General: al servidor (avisa sola)
  salir(true);
  if (!(envioEnCurso instanceof Promise)) aviso('Planilla guardada', 'ok');
}

/** Cuándo quedó completa la planilla (todos los deptos marcados), en ms; 0 si no está completa. */
export function planillaCompletaEn(t) {
  const p = borradorPlanilla(t.id);
  return p && p.completaEn && p.paso === 'lista' && p.filas.length && !cuenta(p).falta ? p.completaEn : 0;
}

/** Para la tarjeta: estado de la planilla de esa tarea. */
export function estadoPlanilla(t) {
  const p = borradorPlanilla(t.id);
  if (p && p.terminada) return { hecha: true };
  if (p && p.modo && p.filas.length && !p.terminada) {
    const c = cuenta(p);
    return { empezada: true, marcados: p.filas.length - c.falta, total: p.filas.length, yaMandada: !!t.planillaUsada };
  }
  if (t.planillaUsada) return { hecha: true };
  return {};
}

export const hayPlanillaAbierta = () => !!abierta;
// Para la vista previa del tutorial.
export const _armarFilas = armarFilas;

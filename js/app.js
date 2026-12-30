// App "Fumigadora Ariz General" (dueño).
import { CONFIG } from './config.js';
import { traerDelFondo } from './api.js';
import { llamar, llamarYGuardar, memoria, guardarMemoria, conPendientes, limpiarMemoriaVieja, tareaEnviada, tiemposServidor, sesionGuardada, guardarSesion, borrarSesion, eventos, esDeSenal, ErrorApi } from './api.js';
import { encolar, alEnviar, empezar, parar, vaciar, sinSenal, cuantosFaltan } from './envios.js';
import { bloqueoDisponible, bloqueoConfigurado, configurarBloqueo, desbloquear, olvidarBloqueo } from './bloqueo.js';
import {
  esc, $, $$, iso, hoy, deIso, sumarDias, fechaLinda, fechaCorta, diaCorto, fechaDeHoy, saludo, nombreMes, plata, horaDe, normalizar,
  aviso, dialogo, confirmar, cargando,
} from './ui.js';
import { abrirPlanilla, estadoPlanilla } from './planilla.js';
import { traerPlanillaPrevia, alMandarPlanilla, planillaPrevia, borradorPlanilla, guardarBorradorPlanilla } from './planilla-entorno.js';
import { NOVEDADES } from './novedades.js';
import { ico } from './iconos.js';

const DUENO = 'DUENO';

/** Fumigación y desratización tienen las mismas normas (desde 22/12/2026). */
const CON_PLANILLA = ['FUMIGACION', 'DESRATIZACION'];
/** De consorcio o servicio (o cualquiera cargada "con planilla"): puede llevar planilla de control, igual que en el celular. */
const llevaPlanilla = (t) => CON_PLANILLA.includes(t.tipo) && (t.conPlanilla || t.clienteTipo === 'CONSORCIO' || t.clienteTipo === 'SERVICIO');
const TIPOS = { FUMIGACION: 'Fumigación', DESRATIZACION: 'Desratización', TANQUE: 'Limpieza de tanque', COBRAR: 'Cobrar', AVISO: 'Llevar aviso', MANUAL: 'Otra tarea' };
// Tipos con horario obligatorio (un horario puntual o "Sin horario" marcado a propósito).
const HORA_OBLIGATORIA = ['FUMIGACION', 'DESRATIZACION', 'TANQUE'];
const ESTADOS = { PENDIENTE: 'Pendiente', HECHA: 'Hecha', PASADA: 'Pasada', BORRADA: 'Borrada' };
const BLOQUEAR_TRAS_MS = 5 * 60 * 1000;
// Solo para probar en esta PC (localhost): permite saltear el bloqueo.
const ES_LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);

const estado = {
  operarios: [],
  solicitudes: [],
  clientes: [],
  clientesVersion: '',
  mesVisto: null, // Date del 1° del mes
  diaElegido: hoy(),
  hoyVisto: hoy(),
  filtroOp: 'TODOS',
  tareasMes: [],
  ocultoDesde: 0,
  turno: 0, // cada pantalla que se abre suma 1; una carga vieja no dibuja encima de una nueva
  saltarMemoria: false, // después de un cambio propio: no mostrar lo guardado (estaría desactualizado)
  abiertas: {}, // tarea desplegada en cada lista: { agenda, mis, resumen } ('' = la cerró a propósito)
  resaltar: null, // id de la tarea a mostrar resaltada al dibujar el día (viene del buscador)
  // Buscador de tareas de la agenda (rango de fechas + texto + estado).
  busca: { texto: '', desde: '', hasta: '', filtro: 'TODAS', lista: null, clave: '', traidaEn: 0, verLista: true },
};

const mismo = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** true si esta pantalla no debe mostrar lo guardado (hubo un cambio propio recién). */
function saltarMemoria() {
  const s = estado.saltarMemoria || estado.saltarProxima;
  estado.saltarProxima = false;
  return s;
}

// ---------- Arranque ----------

if ('serviceWorker' in navigator && !ES_LOCAL) {
  const habiaVersion = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    // En el celular la app casi nunca se cierra del todo: al volver a ella, fijarse si hay versión nueva.
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    pedirAlDiaPeriodico(reg);
  }).catch(() => {});
  // El service worker trajo datos nuevos por detrás: se muestran.
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data && e.data.tipo === 'datos-al-dia') usarLoDelFondo();
  });
  // Llegó una versión nueva: recargar para usarla ya (si no se está cargando o completando algo).
  let pendiente = false;
  const recargarSiSePuede = () => {
    const ocupado = location.hash.startsWith('#/tarea') || $('.dialogo-fondo') || ($('#planilla') && !$('#planilla').classList.contains('oculto'));
    if (ocupado) { pendiente = true; return; }
    location.reload();
  };
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (habiaVersion) recargarSiSePuede(); });
  document.addEventListener('visibilitychange', () => { if (pendiente && document.visibilityState === 'visible') recargarSiSePuede(); });
  window.addEventListener('hashchange', () => { if (pendiente) setTimeout(recargarSiSePuede, 300); });
}

eventos.addEventListener('sesion-vencida', () => {
  parar(); // lo que falta mandar queda anotado y sale cuando vuelva a entrar
  aviso('La sesión venció. Volvé a entrar con tu cuenta de Google.', 'error');
  mostrarPantalla('entrar');
  prepararGoogle();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { estado.ocultoDesde = Date.now(); return; }
  ponerSaludo(); // si quedó en la entrada, puede haber cambiado la hora o el día
  if (estado.ocultoDesde && Date.now() - estado.ocultoDesde > BLOQUEAR_TRAS_MS && sesionGuardada()) {
    pedirBloqueo();
  } else if (!$('#app').classList.contains('oculto')) {
    // Al volver a la app: primero lo que se trajo por detrás (al instante) y después se pide lo nuevo
    // de la pantalla que está abierta (antes solo se actualizaba la campanita y los números).
    refrescarInicio();
    usarLoDelFondo().finally(() => { if (Date.now() - estado.ocultoDesde > 20000) redibujarSiSePuede(); });
  }
});

/** Lo que trajo el service worker pasa a la memoria y, si cambió algo, se redibuja la pantalla. */
async function usarLoDelFondo() {
  if (await traerDelFondo()) redibujarSiSePuede();
}
/** Redibuja la pantalla abierta (con lo guardado al instante y lo nuevo por detrás), salvo que esté cargando algo. */
function redibujarSiSePuede() {
  const ocupado = location.hash.startsWith('#/tarea') || $('.dialogo-fondo') || ($('#planilla') && !$('#planilla').classList.contains('oculto'))
    || $('#app').classList.contains('oculto') || !appIniciada;
  if (!ocupado) mostrarRuta();
}
/** Pide a Android que la deje actualizarse sola cada tanto (solo si está instalada; Android decide cuándo). */
async function pedirAlDiaPeriodico(reg) {
  try {
    if (!('periodicSync' in reg)) return;
    const p = await navigator.permissions.query({ name: 'periodic-background-sync' });
    if (p.state === 'granted') await reg.periodicSync.register('al-dia', { minInterval: 60 * 60 * 1000 });
  } catch { /* no disponible: se actualiza al abrir */ }
}

async function arrancar() {
  if (!sesionGuardada()) {
    mostrarPantalla('entrar');
    prepararGoogle();
    return;
  }
  pedirBloqueo();
}

function mostrarPantalla(cual) {
  $('#pantalla-entrar').classList.toggle('oculto', cual !== 'entrar');
  $('#pantalla-bloqueo').classList.toggle('oculto', cual !== 'bloqueo');
  $('#app').classList.toggle('oculto', cual !== 'app');
}

// ---------- Entrar con Google ----------

/** El script de Google se baja solo cuando hace falta entrar (no en cada apertura de la app). */
function cargarGoogle() {
  if ((window.google && google.accounts) || document.getElementById('gsi')) return;
  const s = document.createElement('script');
  s.id = 'gsi'; s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
  document.head.appendChild(s);
}

async function prepararGoogle() {
  cargarGoogle();
  const err = $('#entrar-error');
  err.classList.add('oculto');
  let clientId = '';
  try {
    clientId = (await llamar('config.publica', {}, { sinAuth: true })).oauthClientId;
  } catch (e) {
    err.textContent = e.message; err.classList.remove('oculto');
    return;
  }
  if (!clientId) {
    err.textContent = 'Falta configurar el inicio de sesión con Google en el backend.';
    err.classList.remove('oculto');
    return;
  }
  const esperarGoogle = () => new Promise((ok) => {
    const t = setInterval(() => { if (window.google && google.accounts && google.accounts.id) { clearInterval(t); ok(); } }, 100);
  });
  await esperarGoogle();
  google.accounts.id.initialize({ client_id: clientId, callback: alEntrarConGoogle, ux_mode: 'popup' });
  $('#boton-google').innerHTML = '';
  google.accounts.id.renderButton($('#boton-google'), { theme: 'filled_blue', size: 'large', text: 'signin_with', shape: 'pill', locale: 'es' });
}

async function alEntrarConGoogle(respuesta) {
  const equipo = await dialogo({
    titulo: '¿Qué equipo es este?',
    html: '<p>Así lo reconocés después. La PC de casa es donde aparecen los pedidos para el Excel.</p>',
    botones: [
      { texto: 'Celular', valor: 'Celular' },
      { texto: 'PC oficina', valor: 'PC oficina' },
      { texto: 'PC casa', valor: 'PC casa', clase: 'primario' },
    ],
  });
  if (!equipo) return;
  cargando(true);
  try {
    const s = await llamar('sesion.iniciar', { idToken: respuesta.credential, equipo }, { sinAuth: true });
    guardarSesion(s);
    if (equipo === 'PC casa') {
      await llamar('sesion.marcarCasa', { esCasa: true });
      s.esCasa = true; guardarSesion(s);
    }
    olvidarBloqueo();
    await pedirBloqueo();
  } catch (e) {
    aviso(e.message, 'error');
  } finally {
    cargando(false);
  }
}

// ---------- Bloqueo del equipo ----------

/** "Buen día, Darío" y la fecha (esta app la usa solo el dueño). */
function ponerSaludo() {
  $('#bloqueo-saludo').textContent = saludo('Darío');
  $('#bloqueo-fecha').textContent = fechaDeHoy();
}

async function pedirBloqueo() {
  ponerSaludo();
  mostrarPantalla('bloqueo');
  const texto = $('#bloqueo-texto');
  const btn = $('#btn-desbloquear');
  const salir = $('#btn-salir-bloqueo');
  salir.classList.remove('oculto');
  salir.onclick = async () => {
    const n = cuantosFaltan();
    const pierde = n ? ` Ojo: ${n === 1 ? 'hay 1 cambio sin mandar que se pierde' : `hay ${n} cambios sin mandar que se pierden`}.` : '';
    if (await confirmar('¿Salir de la cuenta en este equipo?', 'Después vas a tener que entrar de nuevo con Google.' + pierde)) cerrarSesionLocal();
  };

  if (ES_LOCAL && localStorage.getItem('fa.sinbloqueo') === '1') return entrarALaApp();

  if (!(await bloqueoDisponible())) {
    texto.textContent = 'Este equipo no tiene bloqueo de pantalla. Configurá un PIN, patrón o huella (en la PC: Windows Hello) y volvé a abrir la app.';
    texto.classList.remove('oculto');
    btn.classList.add('oculto');
    return;
  }
  btn.classList.remove('oculto');
  const nuevo = !bloqueoConfigurado();
  texto.classList.toggle('oculto', !nuevo); // con el bloqueo ya activado alcanza con la huella
  $('#btn-desbloquear-texto').textContent = nuevo ? 'Activar bloqueo' : 'Tocá para entrar';
  if (nuevo) {
    texto.textContent = 'Primera vez en este equipo: tocá abajo y confirmá con la huella, el PIN o Windows Hello. Desde ahora te lo va a pedir cada vez que abras la app.';
    btn.onclick = async () => {
      try {
        await configurarBloqueo();
        entrarALaApp();
      } catch {
        aviso('No se pudo activar el bloqueo. Probá de nuevo.', 'error');
      }
    };
    return;
  }
  const intentar = async () => {
    try {
      if (await desbloquear()) entrarALaApp();
    } catch {
      // Cancelado: queda la pantalla con el botón para reintentar.
    }
  };
  btn.onclick = intentar;
  intentar();
}

function cerrarSesionLocal() {
  // Cierra también la sesión en el servidor (si no hay internet, igual sale en este equipo).
  const s = sesionGuardada();
  if (s && s.sesionId) llamar('sesiones.revocar', { id: s.sesionId }).catch(() => {});
  vaciar();
  borrarSesion();
  olvidarBloqueo();
  location.hash = '';
  mostrarPantalla('entrar');
  prepararGoogle();
}

// ---------- App ----------

let appIniciada = false;
const alEntrar = []; // lo que espera a que la app esté desbloqueada
/** Después de cada actualización, una sola vez: "Se actualizó la app" con lo nuevo. */
const K_NOVEDADES = 'fa.novedadesVistas';
async function mostrarNovedades() {
  const ultima = NOVEDADES[NOVEDADES.length - 1];
  if (!ultima) return;
  let vista = '';
  try { vista = localStorage.getItem(K_NOVEDADES) || ''; } catch { /* sin memoria */ }
  if (vista >= ultima.id) return;
  const nuevas = NOVEDADES.filter((n) => n.id > vista).slice(-3);
  const lista = (xs) => `<ul class="novedades">${xs.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>`;
  const enGeneral = nuevas.flatMap((n) => n.cambios || []);
  const deOps = nuevas.filter((n) => n.operarios && Array.isArray(n.operarios.cambios) && n.operarios.cambios.length);
  const html = (enGeneral.length ? `<p><strong>En tu app:</strong></p>${lista(enGeneral)}` : '') +
    deOps.map((n) => `<p><strong>En la app de los operarios (${esc(n.operarios.version || '')}):</strong></p>${lista(n.operarios.cambios)}`).join('');
  // Se marca como visto recién cuando el cartel ya está armado (si algo falla, aparece la próxima vez).
  try { localStorage.setItem(K_NOVEDADES, ultima.id); } catch { /* sin memoria */ }
  await dialogo({ titulo: 'Se actualizó la app', html, botones: [{ texto: 'Entendido', valor: true, clase: 'primario' }] });
}

async function entrarALaApp() {
  estado.ocultoDesde = 0;
  // La app quedó abierta de ayer y se desbloquea hoy: Agenda y Mis trabajos pasan al día de hoy.
  if (estado.hoyVisto !== hoy()) { estado.hoyVisto = hoy(); estado.diaElegido = hoy(); estado.misDia = hoy(); estado.mesVisto = null; }
  mostrarPantalla('app');
  alEntrar.splice(0).forEach((ok) => ok());
  if (!appIniciada) {
    appIniciada = true;
    limpiarMemoriaVieja();
    window.addEventListener('hashchange', mostrarRuta);
    $('#btn-actualizar').onclick = async () => { await refrescarInicio(true); mostrarRuta(); };
    $('#btn-campanita').onclick = abrirCampanita;
    $('#fab').onclick = () => {
      const op = estado.filtroOp !== 'TODOS' ? estado.filtroOp : '';
      const fecha = estado.diaElegido >= hoy() ? estado.diaElegido : hoy();
      location.hash = `#/tarea?fecha=${fecha}${op ? '&op=' + op : ''}`;
    };
    setInterval(() => { if (!document.hidden && !$('#app').classList.contains('oculto')) refrescarInicio(); }, 60000);
    setTimeout(mostrarNovedades, 800);
  }
  // Lo que el service worker trajo por detrás (si es más nuevo) pasa primero a la memoria.
  await traerDelFondo();
  // Con lo guardado de la vez anterior se muestra al instante; lo nuevo llega por detrás.
  const guardado = memoria('inicio');
  if (guardado) {
    aplicarInicio(guardado);
    asegurarClientes(guardado.clientesVersion).catch(() => {});
    refrescarInicio();
  } else {
    await refrescarInicio();
  }
  if (!location.hash) location.hash = '#/agenda';
  else mostrarRuta();
  empezar(); // lo que quedó sin mandar
  setTimeout(precargarTodo, 2500);
}

function aplicarInicio(r) {
  estado.operarios = r.operarios;
  estado.notasClientes = r.notasClientes || {}; // la última nota de cada cliente y tipo de trabajo (se precarga en "+ Tarea")
  // Clientes que ya tuvieron planilla en ese tipo de tarea (viene marcada en "+ Tarea").
  estado.conPlanilla = { FUMIGACION: new Set(r.clientesConPlanilla || []), DESRATIZACION: new Set(r.clientesConPlanillaDesrat || []) };
  estado.solicitudes = r.solicitudes;
  $('#punto-operarios').textContent = r.solicitudes.length;
  $('#punto-operarios').classList.toggle('oculto', !r.solicitudes.length);
  $('#punto-cobros').textContent = r.pendientesDePago;
  $('#punto-cobros').classList.toggle('oculto', !r.pendientesDePago);
  // Campanita y Resumen: resúmenes sin leer.
  const sinLeer = r.notificacionesSinLeer || 0;
  $('#punto-resumen').textContent = sinLeer;
  $('#punto-resumen').classList.toggle('oculto', !sinLeer);
  $('#punto-campana').classList.toggle('oculto', !sinLeer);
  // Pedidos para el Excel: solo en la PC de casa.
  const s = sesionGuardada();
  const pedidos = s && s.esCasa ? (r.pedidosExcel || 0) : 0;
  const banner = $('#banner-pedidos');
  banner.textContent = pedidos === 1 ? 'Hay 1 pedido para pasar al Excel' : `Hay ${pedidos} pedidos para pasar al Excel`;
  banner.classList.toggle('oculto', !pedidos || location.hash.startsWith('#/pedidos'));
}

async function refrescarInicio(conAviso) {
  try {
    const r = await llamarYGuardar('inicio');
    const opsAntes = JSON.stringify(estado.operarios);
    aplicarInicio(r);
    // Si cambiaron los operarios (nombre, alta), se actualizan los botones de la agenda.
    if (opsAntes !== JSON.stringify(estado.operarios) && $('#chips')) dibujarChips();
    await asegurarClientes(r.clientesVersion);
    if (r.solicitudes.length && !location.hash.startsWith('#/operarios')) {
      aviso(`Hay ${r.solicitudes.length} celular(es) esperando autorización (Operarios).`);
    }
    if (conAviso) aviso('Actualizado', 'ok');
  } catch (e) {
    // Se actualiza sola cada minuto: si falla por la señal no se molesta (solo si tocaste Actualizar o no hay nada para mostrar).
    if (e.codigo !== 'SESION_VENCIDA' && (conAviso || !estado.operarios.length)) aviso(e.message, 'error');
  }
}

/** La lista nueva no llegó, pero se está viendo la guardada: se avisa sin alarmar y no a cada rato. */
let avisadoSenal = 0;
function avisarSinSenal() {
  if (Date.now() - avisadoSenal < 120000) return;
  avisadoSenal = Date.now();
  aviso('Sin señal: estás viendo lo último guardado.');
}

async function asegurarClientes(version) {
  if (!estado.clientes.length) {
    try {
      const c = JSON.parse(localStorage.getItem('fa.clientes') || 'null');
      if (c) { estado.clientes = c.clientes; estado.clientesVersion = c.version; }
    } catch { /* sin caché */ }
  }
  if (version && version === estado.clientesVersion && estado.clientes.length) return;
  const r = await llamar('clientes.listar');
  estado.clientes = r.clientes;
  estado.clientesVersion = r.version;
  try { localStorage.setItem('fa.clientes', JSON.stringify({ version: r.version, clientes: r.clientes })); } catch { /* lleno */ }
}

function nombreOperario(id) {
  if (id === DUENO) return 'Yo';
  const o = estado.operarios.find((x) => x.id === id);
  return o ? o.nombre : '?';
}

// ---------- Rutas ----------

function mostrarRuta() {
  const [ruta, query] = (location.hash.replace(/^#\//, '') || 'agenda').split('?');
  const params = new URLSearchParams(query || '');
  const partes = ruta.split('/');
  $$('.pestanas a').forEach((a) => a.classList.toggle('activa', a.dataset.ruta === partes[0]));
  document.body.dataset.vista = partes[0]; // el diseño de cada pantalla (app.css)
  $('#fab').classList.toggle('oculto', !['agenda', 'mis'].includes(partes[0]));
  window.scrollTo(0, 0);
  if (partes[0] === 'pedidos') $('#banner-pedidos').classList.add('oculto');
  else { const m = memoria('inicio'); if (m) aplicarInicio(m); }
  switch (partes[0]) {
    case 'mis': return vistaMisTrabajos();
    case 'resumen': return vistaResumen(partes[1] || null);
    case 'pedidos': return vistaPedidos();
    case 'operarios': return vistaOperarios();
    case 'cobros': return vistaCobros();
    case 'tarea': return vistaFormulario(partes[1] || null, params);
    default: return vistaAgenda();
  }
}

/** Encabezado: título de la pantalla (HTML ya escapado), lo que va antes y los botones propios de esa pantalla. */
function cabecera(titulo, { antes = '', acciones = '' } = {}) {
  $('#cab-izq').innerHTML = antes;
  $('#cab-titulo').innerHTML = titulo;
  $('#cab-acc').innerHTML = acciones;
}

/** Tocar una tarea la despliega (y cierra la que estaba abierta). clave: 'agenda', 'mis' o 'resumen'. */
function conectarAbrir(raiz, clave) {
  $$('button[data-abrir]', raiz).forEach((b) => b.onclick = () => {
    const el = b.closest('.t'), abrir = !el.classList.contains('abierta');
    $$('.t.abierta', raiz).forEach((x) => x.classList.remove('abierta'));
    el.classList.toggle('abierta', abrir);
    estado.abiertas[clave] = abrir ? b.dataset.abrir : '';
    if (abrir) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
}

/** Bloque de un operario: franja azul con su nombre y cuánto va, y sus tareas abajo. */
function bloqueOperario(id, lista, html) {
  const h = lista.filter((t) => t.estado === 'HECHA').length;
  return `<section class="bl"><div class="bl-cab"><b>${esc(id === DUENO ? 'Mis trabajos' : nombreOperario(id))}</b><span>${h} de ${lista.length} ${lista.length === 1 ? 'hecha' : 'hechas'}</span></div>
    <div class="avance"><i style="width:${Math.round(100 * h / lista.length)}%"></i></div><div class="ruta">${html}</div></section>`;
}

// ---------- Agenda (calendario por operario) ----------

async function vistaAgenda() {
  const c = $('#contenido');
  if (!estado.mesVisto) {
    const d = deIso(estado.diaElegido); estado.mesVisto = new Date(d.getFullYear(), d.getMonth(), 1, 12);
  }
  const m = estado.mesVisto;
  const { inicioGrilla, datos } = rangoMes(m);
  c.dataset.vista = 'agenda';
  // El buscador se conserva tal cual al volver a dibujar la agenda (no se pierde lo escrito ni el foco).
  const buscaVieja = $('#busqueda');
  const anio = m.getFullYear() === new Date().getFullYear() ? '' : ' ' + m.getFullYear();
  cabecera(`<button type="button" id="ver-mes" aria-expanded="${!!estado.verMes}" title="Ver el mes entero o la semana">${esc(nombreMes(m.getFullYear(), m.getMonth()).split(' ')[0] + anio)}${ico.abajo}</button>`,
    { acciones: `<button type="button" class="btn-icono" id="btn-buscar" title="Buscar tarea" aria-label="Buscar tarea">${ico.lupa}</button>` });
  c.innerHTML = `<div id="busqueda"></div><div class="cal">
      <button type="button" class="flecha" id="mes-ant">${ico.atras}</button>
      <div class="cal-grilla" id="grilla"></div>
      <button type="button" class="flecha" id="mes-sig">${ico.abrir}</button></div>
    <div class="tabs" id="chips"></div>
    <div id="lista-dia"><p class="vacio">Cargando…</p></div>`;
  // Con el mes entero las flechas cambian de mes; con la semana sola, de semana.
  const flecha = (paso) => {
    if (estado.verMes) { estado.mesVisto = new Date(m.getFullYear(), m.getMonth() + paso, 1, 12); return vistaAgenda(); }
    estado.diaElegido = sumarDias(estado.diaElegido, 7 * paso);
    const dd = deIso(estado.diaElegido);
    if (dd.getMonth() !== m.getMonth() || dd.getFullYear() !== m.getFullYear()) { estado.mesVisto = new Date(dd.getFullYear(), dd.getMonth(), 1, 12); return vistaAgenda(); }
    dibujarGrilla(inicioGrilla, m.getMonth()); dibujarDia();
  };
  $('#mes-ant').onclick = () => flecha(-1);
  $('#mes-sig').onclick = () => flecha(1);
  $('#mes-ant').setAttribute('aria-label', estado.verMes ? 'Mes anterior' : 'Semana anterior');
  $('#mes-sig').setAttribute('aria-label', estado.verMes ? 'Mes siguiente' : 'Semana siguiente');
  $('#ver-mes').onclick = () => {
    estado.verMes = !estado.verMes;
    $('#ver-mes').setAttribute('aria-expanded', String(!!estado.verMes));
    $('#mes-ant').setAttribute('aria-label', estado.verMes ? 'Mes anterior' : 'Semana anterior');
    $('#mes-sig').setAttribute('aria-label', estado.verMes ? 'Mes siguiente' : 'Semana siguiente');
    // Al volver a la semana: la del día elegido (si estaba mirando otro mes, se va a ese mes).
    const dd = deIso(estado.diaElegido);
    if (!estado.verMes && (dd.getMonth() !== m.getMonth() || dd.getFullYear() !== m.getFullYear())) {
      estado.mesVisto = new Date(dd.getFullYear(), dd.getMonth(), 1, 12); return vistaAgenda();
    }
    dibujarGrilla(inicioGrilla, m.getMonth());
  };
  if (buscaVieja) $('#busqueda').replaceWith(buscaVieja); else dibujarBusqueda();
  $('#btn-buscar').onclick = () => {
    estado.busca.visible = !estado.busca.visible;
    $('#busqueda').classList.toggle('oculto', !estado.busca.visible);
    if (estado.busca.visible) $('#b-texto').focus();
  };
  dibujarChips();
  const turno = ++estado.turno;
  // El mes anterior y el siguiente se traen por detrás, así al cambiar de mes se ve al instante.
  setTimeout(() => { precargarMes(m, -1); precargarMes(m, 1); }, 1500);
  // Al instante: lo guardado (o, después de un cambio propio, lo que ya estaba en pantalla).
  const previo = saltarMemoria() ? { tareas: estado.tareasMes } : memoria('tareas.listar', datos);
  notarPrevias(previo);
  if (previo) {
    estado.tareasMes = previo.tareas;
    dibujarGrilla(inicioGrilla, m.getMonth());
    dibujarDia();
  } else {
    dibujarGrilla(inicioGrilla, m.getMonth());
  }
  try {
    cargando(true);
    const r = await llamarYGuardar('tareas.listar', datos);
    notarPrevias(r);
    if (turno !== estado.turno) return; // ya se abrió otra pantalla u otro mes
    if (previo && mismo(previo.tareas, r.tareas) && mismo(previo.obsPrevias, r.obsPrevias)) return;
    estado.tareasMes = r.tareas;
  } catch (e) {
    if (turno !== estado.turno) return;
    if (previo && esDeSenal(e)) { avisarSinSenal(); return; }
    aviso(e.message, 'error');
  } finally { cargando(false); }
  dibujarGrilla(inicioGrilla, m.getMonth());
  dibujarDia();
}

/** Grilla de 6 semanas del mes (empieza en lunes) y el pedido de tareas que le corresponde. */
function rangoMes(m) {
  const inicioGrilla = new Date(m); inicioGrilla.setDate(1 - ((m.getDay() + 6) % 7)); // lunes
  const finGrilla = new Date(inicioGrilla); finGrilla.setDate(inicioGrilla.getDate() + 41);
  return { inicioGrilla, datos: { desde: iso(inicioGrilla), hasta: iso(finGrilla), sinBorradas: true } };
}

/** Trae y guarda por detrás un pedido que todavía no está en el equipo (sin tocar la pantalla). */
const precargando = new Set();
function precargar(accion, datos = {}, siempre = false) {
  const clave = accion + JSON.stringify(datos);
  if (precargando.has(clave) || (!siempre && memoria(accion, datos))) return Promise.resolve();
  precargando.add(clave);
  return llamarYGuardar(accion, datos).catch(() => {}).finally(() => precargando.delete(clave));
}
function precargarMes(m, salto) {
  return precargar('tareas.listar', rangoMes(new Date(m.getFullYear(), m.getMonth() + salto, 1, 12)).datos);
}
/** Al entrar: deja listas las otras pestañas para que se abran al instante. */
function precargarTodo() {
  const m = estado.mesVisto || new Date(deIso(hoy()).getFullYear(), deIso(hoy()).getMonth(), 1, 12);
  precargar('tareas.listar', rangoMes(m).datos);
  precargar('tareas.listar', datosMis(), true);
  precargar('tareas.pendientesDePago', {}, true);
  precargar('sesiones.listar', {}, true);
  precargarMes(m, -1); precargarMes(m, 1);
  // Resumen: las notificaciones y el resumen del día que va a abrir, así la pestaña abre al instante.
  precargar('notificaciones.listar', {}, true)
    .then(() => precargar('resumen.dia', { fecha: fechaDelResumen(memoria('notificaciones.listar') || []) }, true));
}

function dibujarChips() {
  const ops = [{ id: 'TODOS', nombre: 'Todos' }, ...estado.operarios.filter((o) => o.habilitado), { id: DUENO, nombre: 'Yo' }];
  $('#chips').innerHTML = ops.map((o) =>
    `<button type="button" class="${estado.filtroOp === o.id ? 'activo' : ''}" data-op="${esc(o.id)}">${esc(o.nombre)}</button>`).join('');
  $$('#chips button').forEach((b) => b.onclick = () => {
    estado.filtroOp = b.dataset.op; dibujarChips();
    const m = estado.mesVisto;
    const ini = new Date(m); ini.setDate(1 - ((m.getDay() + 6) % 7));
    dibujarGrilla(ini, m.getMonth()); dibujarDia();
  });
}

function tareasVisibles(lista) {
  return lista.filter((t) => (t.estado === 'PENDIENTE' || t.estado === 'HECHA') &&
    (estado.filtroOp === 'TODOS' || t.operarioId === estado.filtroOp));
}

function dibujarGrilla(inicio, mes) {
  const porDia = {};
  tareasVisibles(estado.tareasMes).forEach((t) => { porDia[t.fecha] = (porDia[t.fecha] || 0) + 1; });
  let html = ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d) => `<div class="dsem">${d}</div>`).join('');
  // Semana sola (lo normal): la del día elegido. Mes entero: 6 semanas.
  const semana = !estado.verMes;
  const d = semana ? deIso(estado.diaElegido) : new Date(inicio);
  if (semana) d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // lunes
  for (let i = 0; i < (semana ? 7 : 42); i++) {
    const s = iso(d);
    const cls = ['cal-dia', !semana && d.getMonth() !== mes ? 'otro-mes' : '', s === hoy() ? 'hoy' : '',
      s === estado.diaElegido ? 'elegido' : '', s < hoy() ? 'pasado' : ''].join(' ');
    html += `<button type="button" class="${cls}" data-dia="${s}" aria-label="${esc(diaCorto(s))}${porDia[s] ? ', ' + porDia[s] + (porDia[s] === 1 ? ' tarea' : ' tareas') : ''}"><b>${d.getDate()}</b>${porDia[s] ? `<span class="cant">${porDia[s]}</span>` : ''}</button>`;
    d.setDate(d.getDate() + 1);
  }
  $('#grilla').innerHTML = html;
  $$('#grilla .cal-dia').forEach((b) => b.onclick = () => {
    estado.diaElegido = b.dataset.dia;
    const dd = deIso(b.dataset.dia);
    if (dd.getMonth() !== estado.mesVisto.getMonth()) { estado.mesVisto = new Date(dd.getFullYear(), dd.getMonth(), 1, 12); return vistaAgenda(); }
    $$('#grilla .cal-dia').forEach((x) => x.classList.toggle('elegido', x === b));
    dibujarDia();
  });
}

// ---------- Orden del recorrido (el mismo que ven los operarios en el celular) ----------
// Las tareas con horario quedan fijas y siempre en orden de hora. Las SIN horario se pueden
// subir o bajar (lo hace el operario o Darío) y el orden se guarda en el servidor ("orden").
// Rango horario ("de 9:00 a 13:00"): se puede mover como las sin horario; sin orden guardado va por la hora "desde".
const porHorario = (a, b) => (a.horario || a.rangoDesde || '99:99').localeCompare(b.horario || b.rangoDesde || '99:99');
/** Lo que se muestra como hora de la tarea: "10:30", "9:00 a 13:00" o "Sin horario". */
const textoHora = (t) => t.horario || (t.rangoDesde && t.rangoHasta ? `${t.rangoDesde} a ${t.rangoHasta}` : 'Sin horario');
function ordenDelDia(pend) {
  const guardado = pend.filter((t) => t.orden !== null && t.orden !== undefined && t.orden !== '')
    .sort((a, b) => a.orden - b.orden);
  const orden = guardado.slice();
  pend.filter((t) => !guardado.includes(t)).sort(porHorario).forEach((t) => {
    if (!t.horario) { orden.push(t); return; }
    const i = orden.findIndex((x) => x.horario && x.horario > t.horario);
    if (i < 0) orden.push(t); else orden.splice(i, 0, t);
  });
  const lugares = orden.map((t, i) => (t.horario ? i : -1)).filter((i) => i >= 0);
  const conHora = lugares.map((i) => orden[i]).sort(porHorario);
  lugares.forEach((i, k) => { orden[i] = conHora[k]; });
  return orden;
}

// desde: 'agenda' (Agenda) o 'mis' (Mis trabajos). Mismas reglas que en el celular de los operarios.
// El orden nuevo va en la lista de lo que falta mandar (envios.js), como los demás cambios. Antes quedaba solo en la
// pantalla y, si se estaba guardando otra tarea, al terminar volvía para atrás (lo avisó Darío, 30/12/2026).
function moverTarea(id, paso, desde = 'agenda') {
  const fuente = desde === 'mis' ? estado.misTareas : estado.tareasMes;
  const t = fuente.find((x) => x.id === id);
  if (!t || t.horario) return;
  const pend = ordenDelDia(fuente.filter((x) => x.fecha === t.fecha && x.operarioId === t.operarioId && x.estado === 'PENDIENTE'));
  const i = pend.indexOf(t), j = i + paso;
  if (i < 0 || j < 0 || j >= pend.length) return;
  [pend[i], pend[j]] = [pend[j], pend[i]];
  estado.abiertas[desde] = id; // sigue desplegada, así la puede seguir moviendo
  encolar({ // se ve al instante; con varios toques seguidos se manda solo el último orden
    accion: 'tareas.ordenar', datos: { ids: pend.map((x) => x.id) }, cambios: [], clave: 'orden|' + t.fecha + '|' + t.operarioId,
    textoError: 'No se pudo cambiar el orden', rotulo: `${nombreOperario(t.operarioId)} — ${fechaCorta(t.fecha)}`,
  });
  const el = document.querySelector(`[data-tarjeta="${CSS.escape(id)}"]`);
  if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('movida'); setTimeout(() => el.classList.remove('movida'), 900); }
}

function dibujarDia() {
  const dia = estado.diaElegido;
  // Las tareas corridas a otro día ya no se muestran en el día donde estaban:
  // aparecen en el día nuevo con "Tarea del … corrida al …".
  const lista = estado.tareasMes.filter((t) => t.fecha === dia &&
    t.estado !== 'BORRADA' && t.estado !== 'PASADA' && (estado.filtroOp === 'TODOS' || t.operarioId === estado.filtroOp));
  const cont = $('#lista-dia');
  traerPreviasMias(lista);
  let html = '';
  if (estado.resaltar && lista.some((t) => t.id === estado.resaltar)) estado.abiertas.agenda = estado.resaltar;
  if (!lista.length) {
    html += `<p class="vacio">No hay tareas${estado.filtroOp !== 'TODOS' ? ' para ' + esc(nombreOperario(estado.filtroOp)) : ''} el ${esc(diaCorto(dia).toLowerCase())}.</p>`;
  } else {
    const grupos = {};
    lista.forEach((t) => { (grupos[t.operarioId] = grupos[t.operarioId] || []).push(t); });
    const orden = [...estado.operarios.map((o) => o.id), DUENO].filter((id) => grupos[id]);
    const abierta = estado.abiertas.agenda;
    orden.forEach((id) => {
      const pend = ordenDelDia(grupos[id].filter((t) => t.estado === 'PENDIENTE'));
      const resto = grupos[id].filter((t) => t.estado !== 'PENDIENTE').sort(porHorario);
      const mueve = pend.length > 1 && pend.some((t) => !t.horario);
      html += bloqueOperario(id, grupos[id],
        pend.map((t, i) => tarjetaTarea(t, { abierta, mov: mueve && !t.horario ? { subir: i > 0, bajar: i < pend.length - 1 } : null })).join('')
        + resto.map((t) => tarjetaTarea(t, { abierta })).join(''));
    });
  }
  cont.innerHTML = html;
  $$('button[data-mov]', cont).forEach((b) => b.onclick = () => moverTarea(b.dataset.id, Number(b.dataset.mov)));
  conectarAbrir(cont, 'agenda');
  conectarAcciones(cont, () => vistaAgenda());
  // Tarea elegida en el buscador: se muestra y se resalta.
  if (estado.resaltar) {
    const el = cont.querySelector(`[data-tarjeta="${CSS.escape(estado.resaltar)}"]`);
    if (el) {
      estado.resaltar = null;
      el.scrollIntoView({ block: 'center' });
      el.classList.add('movida');
      setTimeout(() => el.classList.remove('movida'), 2500);
    }
  }
}

// ---------- Buscador de tareas (en la agenda) ----------
// Busca por dirección, razón social o lo que hay que hacer, en el rango de fechas elegido,
// en todas las tareas (de todos, también las mías) y en cualquier estado.

const FILTROS_BUSCA = { TODAS: 'Todas', PENDIENTE: 'A realizar', HECHA: 'Realizadas', PASADA: 'Pasadas', BORRADA: 'Borradas' };
const BUSCA_VIGENTE_MS = 2 * 60 * 1000; // lo traído sirve 2 minutos; después se vuelve a pedir

function dibujarBusqueda() {
  const b = estado.busca;
  if (!b.desde) { b.desde = sumarDias(hoy(), -90); b.hasta = sumarDias(hoy(), 60); }
  const box = $('#busqueda');
  if (b.texto) b.visible = true;
  box.className = 'busca' + (b.visible ? '' : ' oculto');
  box.innerHTML = `<div class="busca-fila">
      <input type="text" id="b-texto" enterkeyhint="search" autocomplete="off" placeholder="Dirección o razón social" aria-label="Buscar tarea" value="${esc(b.texto)}">
      <button type="button" class="btn-icono" id="b-cerrar" aria-label="Cerrar la búsqueda">${ico.no}</button></div>
    <div id="b-mas" class="${b.texto ? '' : 'oculto'}">
      <div class="fila-2">
        <div class="campo"><label for="b-desde">Desde</label><input type="date" id="b-desde" value="${esc(b.desde)}"></div>
        <div class="campo"><label for="b-hasta">Hasta</label><input type="date" id="b-hasta" value="${esc(b.hasta)}"></div></div>
      <div class="tabs" id="b-filtro">${Object.entries(FILTROS_BUSCA).map(([k, n]) =>
        `<button type="button" class="${b.filtro === k ? 'activo' : ''}" data-f="${k}">${n}</button>`).join('')}</div>
      <div id="b-res"></div></div>`;
  const inp = $('#b-texto', box);
  let espera;
  inp.oninput = () => {
    b.texto = inp.value; b.verLista = true;
    $('#b-mas', box).classList.toggle('oculto', !b.texto);
    clearTimeout(espera); espera = setTimeout(buscarTareas, 300);
  };
  inp.onfocus = () => { $('#b-mas', box).classList.remove('oculto'); if (!b.texto) $('#b-res', box).innerHTML = '<p class="ayuda">Escribí parte de la dirección o de la razón social.</p>'; };
  $('#b-cerrar', box).onclick = () => { b.texto = ''; b.verLista = true; b.visible = false; dibujarBusqueda(); };
  const cambioFecha = () => {
    b.desde = $('#b-desde', box).value; b.hasta = $('#b-hasta', box).value;
    b.lista = null; buscarTareas();
  };
  $('#b-desde', box).onchange = cambioFecha;
  $('#b-hasta', box).onchange = cambioFecha;
  $('#b-filtro', box).onclick = (e) => {
    const ch = e.target.closest('[data-f]'); if (!ch) return;
    b.filtro = ch.dataset.f; b.verLista = true;
    $$('#b-filtro button', box).forEach((x) => x.classList.toggle('activo', x === ch));
    pintarResultados();
  };
  if (b.texto) buscarTareas();
}

let turnoBusca = 0;
async function buscarTareas() {
  const b = estado.busca;
  const res = $('#b-res');
  if (!res) return;
  if (normalizar(b.texto).length < 2) { res.innerHTML = b.texto ? '<p class="ayuda">Escribí al menos 2 letras.</p>' : ''; return; }
  if (!b.desde || !b.hasta || b.desde > b.hasta) { res.innerHTML = '<p class="ayuda">Revisá las fechas: "Desde" tiene que ser antes que "Hasta".</p>'; return; }
  const clave = b.desde + '|' + b.hasta;
  if (!b.lista || b.clave !== clave || Date.now() - b.traidaEn > BUSCA_VIGENTE_MS) {
    const turno = ++turnoBusca;
    if (!b.lista || b.clave !== clave) res.innerHTML = '<p class="ayuda">Buscando…</p>';
    else pintarResultados(); // mientras tanto, lo que ya estaba
    try {
      const r = await llamar('tareas.listar', { desde: b.desde, hasta: b.hasta });
      if (turno !== turnoBusca) return;
      b.lista = conPendientes('tareas.listar', { desde: b.desde, hasta: b.hasta }, r).tareas; b.clave = clave; b.traidaEn = Date.now();
    } catch (e) {
      if (turno !== turnoBusca) return;
      if ($('#b-res')) $('#b-res').innerHTML = `<p class="ayuda">No se pudo buscar: ${esc(e.message)}</p>`;
      return;
    }
  }
  pintarResultados();
}

function estadoBusca(t) {
  if (t.estado === 'HECHA') return t.seCobra ? (t.abono === 'SI' ? 'Realizada · abonó' : 'Realizada · no abonó') : 'Realizada';
  if (t.estado === 'PASADA') return 'Pasada al ' + fechaCorta(t.pasadaA);
  if (t.estado === 'BORRADA') return 'Borrada';
  return t.fecha < hoy() ? 'A realizar · atrasada' : 'A realizar';
}

function pintarResultados() {
  const b = estado.busca;
  const res = $('#b-res');
  if (!res || !b.lista || normalizar(b.texto).length < 2) return;
  const palabras = normalizar(b.texto).split(' ');
  const encontradas = b.lista.filter((t) => {
    if (b.filtro !== 'TODAS' && t.estado !== b.filtro) return false;
    const h = normalizar([t.nombre, t.direccion, t.titulo].join(' '));
    return palabras.every((p) => h.includes(p));
  }).sort((x, y) => (x.fecha !== y.fecha ? (x.fecha < y.fecha ? 1 : -1) : porHorario(x, y)));
  const rango = `del ${fechaCorta(b.desde)} al ${fechaCorta(b.hasta)}`;
  if (!encontradas.length) { res.innerHTML = `<p class="ayuda">No hay tareas ${b.filtro !== 'TODAS' ? '(' + FILTROS_BUSCA[b.filtro].toLowerCase() + ') ' : ''}con eso ${esc(rango)}.</p>`; return; }
  if (!b.verLista) {
    res.innerHTML = `<button type="button" class="btn chico" id="b-ver">Ver de nuevo los ${encontradas.length === 1 ? 'resultados (1)' : encontradas.length + ' resultados'}</button>`;
    $('#b-ver').onclick = () => { b.verLista = true; pintarResultados(); };
    return;
  }
  const MAX = 100;
  res.innerHTML = `<p class="ayuda">${encontradas.length === 1 ? '1 tarea' : encontradas.length + ' tareas'} ${esc(rango)}${encontradas.length > MAX ? ` (se ven las ${MAX} más nuevas: escribí algo más para achicar)` : ''}</p>
    <div class="b-lista">${encontradas.slice(0, MAX).map((t) => `<button type="button" class="b-item ${t.estado}" data-id="${esc(t.id)}">
      <span class="b-fecha">${esc(fechaCorta(t.fecha))}${t.horario || t.rangoDesde ? '<br>' + esc(textoHora(t)) : ''}</span>
      <span class="b-cuerpo"><strong>${esc(t.tipo === 'MANUAL' ? (t.titulo || t.nombre) : (t.nombre || t.direccion) || '(sin cliente)')}</strong>
        ${t.direccion && t.direccion !== t.nombre ? `<br><small>${esc(t.direccion)}</small>` : ''}
        <br><small>${esc(TIPOS[t.tipo] || t.tipo)} · ${esc(nombreOperario(t.operarioId))}</small></span>
      <span class="b-estado ${t.estado}">${esc(estadoBusca(t))}</span></button>`).join('')}</div>`;
  $$('.b-item', res).forEach((el) => el.onclick = () => abrirDeBusqueda(b.lista.find((t) => t.id === el.dataset.id)));
}

/** Resultado elegido: va a ese día de la agenda y resalta la tarea (las pasadas o borradas se muestran aparte). */
async function abrirDeBusqueda(t) {
  if (!t) return;
  if (t.estado === 'PASADA' || t.estado === 'BORRADA') {
    const r = await dialogo({
      titulo: t.estado === 'PASADA' ? 'Tarea pasada a otro día' : 'Tarea borrada',
      html: `<p class="ayuda">${esc(fechaLinda(t.fecha))} · ${esc(nombreOperario(t.operarioId))}</p>${tarjetaTarea(t, { soloVer: true, abierta: t.id })}`,
      botones: t.estado === 'PASADA' && t.pasadaA
        ? [{ texto: 'Cerrar', valor: false }, { texto: 'Ir al ' + fechaCorta(t.pasadaA), valor: 'ir', clase: 'primario' }]
        : [{ texto: 'Cerrar', valor: false, clase: 'primario' }],
    });
    if (r !== 'ir') return;
    const nueva = (estado.busca.lista || []).find((x) => x.origenId === t.id);
    t = nueva || { id: null, fecha: t.pasadaA };
  }
  estado.busca.verLista = false;
  estado.resaltar = t.id;
  estado.filtroOp = 'TODOS';
  estado.diaElegido = t.fecha;
  const dd = deIso(t.fecha); estado.mesVisto = new Date(dd.getFullYear(), dd.getMonth(), 1, 12);
  pintarResultados();
  vistaAgenda();
}

// ---------- Tarjeta de tarea ----------

function esAtrasada(t) {
  if (t.estado !== 'PENDIENTE' || t.comenzadaEn) return false; // el operario ya la comenzó
  if (t.fecha < hoy()) return true;
  // Con rango horario: atrasada recién cuando pasó la hora "hasta".
  const limite = t.horario || t.rangoHasta;
  if (t.fecha > hoy() || !limite) return false;
  const ahora = new Date();
  const hm = String(ahora.getHours()).padStart(2, '0') + ':' + String(ahora.getMinutes()).padStart(2, '0');
  return limite < hm;
}

// Teléfonos en las notas: botón verde que abre el chat de WhatsApp (para escribir o chequear el número).
const LOGO_WPP = '<svg class="logo-wpp" viewBox="0 0 32 32" aria-hidden="true"><path fill="#25D366" d="M16 3a13 13 0 0 0-11.2 19.6L3 29l6.6-1.7A13 13 0 1 0 16 3z"/><path fill="#fff" d="M11.6 9.5c-.3-.7-.6-.7-.9-.7h-.8c-.3 0-.7.1-1 .5-.4.4-1.3 1.3-1.3 3.1s1.3 3.6 1.5 3.9c.2.2 2.6 4.1 6.4 5.6 3.2 1.2 3.8 1 4.5.9.7-.1 2.2-.9 2.5-1.8.3-.9.3-1.6.2-1.8-.1-.2-.3-.3-.7-.5l-2.4-1.2c-.3-.1-.6-.2-.8.2-.2.4-.9 1.2-1.1 1.4-.2.2-.4.3-.8.1-.4-.2-1.6-.6-3-1.9-1.1-1-1.9-2.2-2.1-2.6-.2-.4 0-.6.2-.8l.6-.7c.2-.2.3-.4.4-.6.1-.3 0-.5 0-.7l-1.4-3.3z"/></svg>';
function numeroWhatsapp(texto) {
  let n = texto.replace(/\D/g, '');
  if (n.length < 8 || n.length > 13) return null;
  if (n.startsWith('54')) n = n.slice(2);
  if (n.startsWith('9') && n.length === 11) n = n.slice(1);
  if (n.startsWith('0')) n = n.slice(1);
  if (n.length === 10 && n.startsWith('15')) n = '11' + n.slice(2);
  if (n.length === 8) n = '11' + n;
  return n.length === 10 ? '549' + n : null;
}
function conWhatsapp(texto) {
  return esc(texto).replace(/\+?\d[\d \-().]{6,20}\d/g, (m) => {
    const wa = numeroWhatsapp(m);
    return wa ? `<a class="btn-wpp" href="https://wa.me/${wa}" target="_blank" rel="noopener">${LOGO_WPP}<span>${m.trim()}</span></a>` : m;
  });
}

/** Un renglón de los datos de la tarea abierta: ícono y texto. */
const dato = (icono, html) => `<div class="dato">${icono}<div>${html}</div></div>`;
const enlace = (url, texto) => `<a class="btn" href="${url}" target="_blank" rel="noopener">${ico.ver}${texto}</a>`;
const botonCompartir = (t, deTarea) => `<button type="button" class="btn" data-compartir-fotos="${esc(t.id)}" ${deTarea ? 'data-fotos-tarea="1"' : ''}>${ico.compartir}Compartir</button>`;

/**
 * Una tarea: el renglón cerrado (lo importante) y, adentro, la hoja con todos los datos y botones.
 * Se despliega tocándola. mov: { subir, bajar } si se puede acomodar. soloVer: sin botones (resumen y buscador).
 */
function tarjetaTarea(t, { conDueno = true, mov = null, soloVer = false, abierta = '', clase = '' } = {}) {
  const atrasada = esAtrasada(t), hecha = t.estado === 'HECHA', pasada = t.estado === 'PASADA';
  // Pasado su día sin marcar: "No realizada" (el operario ya no la puede tocar; vos sí). Pedido 21/12/2026.
  const noRealizada = t.estado === 'PENDIENTE' && t.fecha < hoy();
  const enCurso = t.estado === 'PENDIENTE' && !!t.comenzadaEn;
  const titulo = t.tipo === 'MANUAL' ? String(t.titulo || '').toUpperCase() : (t.nombre || t.direccion);
  let sub = '';
  if (t.tipo === 'MANUAL' && (t.nombre || t.direccion)) sub = t.nombre === t.direccion ? t.nombre : [t.nombre, t.direccion].filter(Boolean).join(' — ');
  else if (t.nombre && t.direccion && t.direccion !== t.nombre) sub = t.direccion; // sin nombre, la dirección ya es el título
  const cli = t.clienteTipo === 'CONSORCIO' ? 'Consorcio' : t.clienteTipo === 'SERVICIO' ? 'Servicio' : '';
  const fotosT = fotosDeTarea(t), nFotos = (n) => (n === 1 ? '1&nbsp;foto' : n + '&nbsp;fotos');
  const idsAviso = String(t.fotoAvisoId || '').split(',').filter(Boolean);
  const faltanFotos = hecha && t.tipo === 'AVISO' && t.entregaAviso === 'FOTO' && !idsAviso.length; // esperan el wifi del operario
  const dejaAviso = !!t.aviso && t.aviso !== 'NO';
  const faltaCobro = hecha && t.seCobra && t.abono !== 'SI', faltaAviso = hecha && dejaAviso && t.avisoEntregado !== 'SI';
  const faltaPlanilla = hecha && t.conPlanilla && !t.planillaUsada, sinPdf = t.planillaUsada && !t.planillaPdfId && !t._guardando;
  const mal = (x) => `<span class="mal-txt">${x}</span>`;
  const trae = (x) => `<span class="t-trae">${x}</span>`; // planilla, fotos, observación: subrayado y más fuerte (26/12/2026)
  // Tarea corrida de otro día (por el operario o por Darío).
  const desde = t.corridaDesde || (t.origenId && (estado.tareasMes.find((x) => x.id === t.origenId) || {}).fecha);
  const corrida = !pasada && desde && desde !== t.fecha ? desde : '';
  const ddmm = (f) => String(f || '').slice(8, 10) + '/' + String(f || '').slice(5, 7);

  // Estado, en palabras.
  let est = '';
  if (hecha) est = `<span class="bien">Hecha${t.hechaEn ? ' a las ' + esc(horaDe(t.hechaEn)) : ''}</span>`;
  else if (pasada) est = `Pasada al ${esc(ddmm(t.pasadaA))}`;
  else if (t.estado === 'BORRADA') est = 'Borrada';
  else if (noRealizada) est = mal('No realizada');
  else if (atrasada) est = mal('Atrasada');

  // Cambio que todavía no llegó al servidor: la tarea ya se ve como queda.
  const falta = t._guardando ? (sinSenal() ? 'Sin mandar' : 'Guardando…') : '';

  // Renglón cerrado: el estado primero y después qué es. En el resumen y el buscador, qué es va aparte, en su renglón y
  // en todas: en las hechas no salía y no se sabía si era fumigación, tanque, consorcio… (lo pidió Darío, 23/12/2026).
  const que = [TIPOS[t.tipo], cli].filter(Boolean).join(' · ');
  const linea = [est, falta].filter(Boolean);
  if (!hecha && !soloVer) linea.push(TIPOS[t.tipo]);
  if (enCurso) linea.push('En curso desde ' + esc(horaDe(t.comenzadaEn)));
  else if (!hecha) {
    if (cli && !soloVer) linea.push(cli);
    if (t.tipo === 'COBRAR' && t.seCobra) linea.push(`<b>${esc(plata(t.monto))}</b>`);
    if (t.conPlanilla) linea.push(trae('Con planilla'));
    if (corrida) linea.push('Era del ' + esc(ddmm(corrida)));
  } else {
    if (faltaCobro) linea.push(mal('No abonó'));
    if (faltaAviso) linea.push(mal('Aviso no entregado'));
    if (faltaPlanilla) linea.push(mal('Faltó la planilla'));
    if (t.planillaUsada) linea.push(trae('Planilla'));
    if (fotosT.length + idsAviso.length) linea.push(trae(nFotos(fotosT.length + idsAviso.length)));
    if (faltanFotos) linea.push('Fotos en camino');
    if (t.observaciones) linea.push(trae('Observación'));
  }

  if (t.nota && !hecha) linea.push('<span class="con-nota">Nota</span>');

  // Adentro: la nota, resaltada, y los datos.
  const nota = t.nota ? `<div class="nota-hoja">${ico.nota}<div>${conWhatsapp(t.nota.toUpperCase())}</div></div>` : '';
  const datos = [];
  if (falta && sinSenal()) datos.push(dato(ico.antes, 'Guardado en este equipo, se manda solo cuando vuelva la señal'));
  if (corrida) datos.push(dato(ico.pasar, `Tarea del ${esc(fechaCorta(corrida))} corrida al ${esc(fechaCorta(t.fecha))}`));
  if (pasada) {
    // "Tarea del 16/12 pasada al 18/12" y, si la volvieron a pasar, dónde quedó al final.
    const fin = t.destinoFinal;
    let despues = '';
    if (fin && fin.fecha !== t.pasadaA) {
      despues = fin.estado === 'HECHA' ? ` · se hizo el ${ddmm(fin.fecha)}`
        : fin.estado === 'BORRADA' ? ' · después se borró'
          : ` · ahora está para el ${ddmm(fin.fecha)}${fin.fecha === hoy() ? ' (hoy)' : ''}`;
    } else if (fin && fin.estado === 'HECHA') despues = ' · ya se hizo';
    else if (fin && fin.estado === 'BORRADA') despues = ' · después se borró';
    datos.push(dato(ico.pasar, `Tarea del ${esc(ddmm(t.fecha))} pasada al ${esc(ddmm(t.pasadaA))}${esc(despues)}`));
  }
  if (t.tipo === 'AVISO' && t.detalleAviso) datos.push(dato(ico.aviso, 'AVISO: ' + conWhatsapp(t.detalleAviso.toUpperCase())));
  if (t.seCobra) {
    const comp = t.comprobante === 'RECIBO' ? 'recibo' : 'factura', monto = esc(plata(t.monto));
    datos.push(dato(ico.plata, !hecha ? `<strong>Cobrar ${monto}</strong>, ${comp}`
      : faltaCobro ? `${mal('No abonó ' + monto)}, ${comp}${t.cobroConfirmado ? ', cobrado después' : ''}` : `Abonó ${monto}, ${comp}`));
  }
  if (dejaAviso) {
    datos.push(dato(ico.aviso, hecha ? (faltaAviso ? mal('Aviso del mes que viene no entregado') : 'Aviso del mes que viene entregado')
      : t.aviso === 'IMPRESO' ? 'Dejar aviso del mes que viene <strong>impreso</strong>'
        : `Dejar aviso del mes que viene <strong>a mano</strong>${t.avisoProximo ? ': ' + esc(t.avisoProximo) : ''}`));
  }
  if (t.observaciones) datos.push(dato(ico.lapiz, (t.operarioId === DUENO ? 'OBSERVACIÓN: ' : 'OBSERVACIONES DEL OPERARIO: ') + conWhatsapp(t.observaciones.toUpperCase())));
  // Lo de la vez pasada, como dato aparte: tanque (última observación) y fumigación con planilla (por depto).
  const prevTq = t.estado === 'PENDIENTE' && t.tipo === 'TANQUE' ? historialObs(OBS_PREVIAS[t.id], !soloVer) : '';
  const prevPl = t.estado === 'PENDIENTE' && llevaPlanilla(t) && t.operarioId === DUENO ? planillaPrevia(t.id) : null;
  const nObsPl = prevPl && Array.isArray(prevPl.obs) ? prevPl.obs.length : 0;
  if (prevTq) datos.push(dato(ico.antes, prevTq));
  if (nObsPl) datos.push(`<button type="button" class="dato" data-acc="obsprev" data-id="${t.id}">${ico.antes}<div>${nObsPl === 1 ? '1 observación' : nObsPl + ' observaciones'} de la última planilla (${esc(fechaCorta(prevPl.fecha))})</div>${ico.abrir}</button>`);
  // Aviso entregado: en mano o con fotos (un solo link: la carpeta del aviso con todas sus fotos).
  if (hecha && t.tipo === 'AVISO') {
    if (t.entregaAviso !== 'FOTO') datos.push(dato(ico.si, 'Aviso entregado en mano'));
    else if (falta && !idsAviso.length) datos.push(dato(ico.foto, 'Aviso entregado, las fotos se están mandando'));
    else if (faltanFotos) datos.push(dato(ico.foto, 'Aviso entregado con foto. Las fotos llegan cuando el celular tenga wifi'));
    else {
      const url = t.fotosCarpetaId ? `https://drive.google.com/drive/folders/${encodeURIComponent(t.fotosCarpetaId)}`
        : `https://drive.google.com/file/d/${encodeURIComponent(idsAviso[0] || '')}/view`;
      datos.push(dato(ico.foto, `<strong>Aviso entregado, ${nFotos(idsAviso.length || 1)}</strong><div class="par">${enlace(url, idsAviso.length > 1 ? 'Ver fotos' : 'Ver foto')}${botonCompartir(t, false)}</div>`));
    }
  }
  // Fotos que el operario (o vos) agregó a la tarea, con su descripción a la vista.
  if (fotosT.length) {
    datos.push(dato(ico.foto, `<strong>${nFotos(fotosT.length)}</strong><ul>${fotosT.map((f) => `<li>${esc(String(f.desc || '').toUpperCase())}</li>`).join('')}</ul>${t.fotosTareaCarpetaId
      ? `<div class="par">${enlace('https://drive.google.com/drive/folders/' + encodeURIComponent(t.fotosTareaCarpetaId), fotosT.length === 1 ? 'Ver foto' : 'Ver fotos')}${botonCompartir(t, true)}</div>` : ''}`));
  }
  // Planilla de control (la hace el operario en el celular; el PDF queda en el Drive).
  if (t.planillaUsada && t.planillaPdfId) {
    datos.push(dato(ico.planilla, `<strong>${t.conPlanilla ? 'Planilla generada' : 'Planilla extra'}</strong><div class="par">${enlace(`https://drive.google.com/file/d/${encodeURIComponent(t.planillaPdfId)}/view`, 'Ver planilla')}</div>`));
  } else if (t.planillaUsada && t._guardando) datos.push(dato(ico.planilla, '<strong>Planilla terminada</strong>El PDF se arma cuando se mande'));
  else if (sinPdf) datos.push(dato(ico.planilla, mal('Planilla sin PDF')));
  else if (faltaPlanilla) datos.push(dato(ico.planilla, mal('Faltó la planilla')));

  // Botones. Mis trabajos = operarios: observación y fotos en TODAS las tareas, durante (fumigación y tanque: después de "Comencé") y después.
  const mio = t.operarioId === DUENO && conDueno && !soloVer;
  const activa = hecha || enCurso || (t.estado === 'PENDIENTE' && !llevaInicio(t) && t.fecha <= hoy());
  const boton = (acc, texto, cl = 'primario fuerte') => `<button type="button" class="btn ${cl}" data-acc="${acc}" data-id="${t.id}">${texto}</button>`;
  const chico = (acc, icono, texto, cl = '') => `<button type="button" class="${cl}" data-acc="${acc}" data-id="${t.id}">${icono}${texto}</button>`;
  const fuertes = [], chicos = [];
  let avisoPlanilla = '', faltaArmar = false;
  if (!soloVer) {
    if (mio && activa && fotosT.length < FOTOS_TAREA_MAX) chicos.push(chico('fotos', ico.foto, 'Foto'));
    if (mio && activa) chicos.push(chico('obs', ico.lapiz, 'Observación'));
    if (t.estado === 'PENDIENTE') {
      if (mio) {
        // Planilla de control, igual que los operarios en el celular (solo hoy o días pasados).
        const lleva = llevaPlanilla(t), ep = lleva ? estadoPlanilla(t) : {};
        faltaArmar = t.conPlanilla && lleva && !t.planillaUsada && !ep.empezada && !ep.hecha && !t.comenzadaEn;
        if (lleva && t.fecha <= hoy()) {
          if (ep.hecha) chicos.push(chico('planilla', ico.planilla, 'Ver o cambiar planilla'));
          else if (ep.empezada) fuertes.push(boton('planilla', `Seguir la planilla (${ep.marcados} de ${ep.total})`));
          else if (t.conPlanilla) {
            if (faltaArmar) avisoPlanilla = '<p class="primero-planilla">Esta tarea es con planilla: primero armala.</p>';
            fuertes.push(boton('planilla', t.comenzadaEn ? 'Hacer la planilla' : 'Armar la planilla para empezar'));
          } else chicos.push(chico('planilla', ico.planilla, 'Usar planilla'));
        }
        // Fumigación y limpieza de tanque: primero "Comencé la tarea" (o empezar la planilla), después "Finalizar tarea".
        const inicio = llevaInicio(t), cl = fuertes.length ? 'fuerte' : 'primario fuerte'; // un solo botón azul por tarea
        if (inicio && !t.comenzadaEn) { if (t.fecha <= hoy() && !faltaArmar) fuertes.push(boton('comenzar', 'Comencé la tarea', cl)); }
        else fuertes.push(boton('completar', inicio ? 'Finalizar tarea' : t.tipo === 'COBRAR' ? 'Tarea finalizada' : 'Tarea completada', cl));
      }
      chicos.push(chico('editar', mio ? ico.ajustes : ico.lapiz, 'Editar'), chico('pasar', ico.pasar, 'Pasar'));
    }
    if (sinPdf) fuertes.push(boton('pdf', 'Generar el PDF de la planilla', 'fuerte'));
    if (['PENDIENTE', 'HECHA', 'PASADA'].includes(t.estado)) chicos.push(chico('borrar', ico.borrar, 'Borrar', 'rojo'));
  }
  if (t.conPlanilla && !hecha && !faltaArmar && !t.planillaUsada) datos.push(dato(ico.planilla, 'Con planilla de control'));
  const porFila = chicos.length === 4 ? 2 : 3, filas = [];
  for (let k = 0; k < chicos.length; k += porFila) filas.push(`<div class="chicos">${chicos.slice(k, k + porFila).join('')}</div>`);
  const mover = mov && !soloVer ? `<div class="par">
      <button type="button" class="btn" data-mov="-1" data-id="${t.id}" ${mov.subir ? '' : 'disabled'}>${ico.subir}Subir</button>
      <button type="button" class="btn" data-mov="1" data-id="${t.id}" ${mov.bajar ? '' : 'disabled'}>${ico.bajar}Bajar</button></div>` : '';
  const hora = t.horario ? esc(t.horario) : t.rangoDesde ? `${esc(t.rangoDesde)}<small>a ${esc(t.rangoHasta)}</small>` : '<small>sin hora</small>';
  const estLargo = [est, hecha && t.comenzadaEn ? `Comenzó&nbsp;${esc(horaDe(t.comenzadaEn))}` : enCurso ? 'En curso desde las ' + esc(horaDe(t.comenzadaEn)) : '', falta]
    .filter(Boolean).join(' · ');
  const dir = `<span class="dir">${esc(titulo || '(sin cliente)')}</span>`;
  return `<article class="t ${t.estado} ${enCurso ? 'encurso' : ''} ${atrasada || noRealizada ? 'mal' : ''} ${abierta === t.id ? 'abierta' : ''} ${clase}" data-tarjeta="${esc(t.id)}">
    <div class="t-hora">${hora}</div><div class="t-riel"><i></i></div>
    <div class="t-cuerpo">
      <button type="button" class="t-fila" data-abrir="${esc(t.id)}" aria-expanded="false"><span>${dir}${soloVer ? `<span class="t-que">${que}</span>` : ''}${linea.length ? `<span class="t-det">${linea.join('&nbsp;· ')}</span>` : ''}</span>${ico.abrir}</button>
      <div class="hoja"><button type="button" class="hoja-cab" data-abrir="${esc(t.id)}" aria-expanded="true"><span>${dir}
        <span class="t-det">${sub ? esc(sub) + '<br>' : ''}${que}${estLargo ? '<br>' + estLargo : ''}</span></span>${ico.cerrar}</button>
        ${nota}${datos.length ? `<div class="datos">${datos.join('')}</div>` : ''}
        ${mover}${avisoPlanilla}${fuertes.join('')}${filas.join('')}</div>
    </div></article>`;
}

// ---------- Fotos de la tarea (fumigación y limpieza de tanque) ----------
const FOTOS_TAREA_MAX = 5; // el servidor no acepta más
const DESC_FOTO_MAX = 80;
function fotosDeTarea(t) {
  try { const a = JSON.parse(t.fotosTarea || '[]'); return Array.isArray(a) ? a : []; } catch { return []; }
}
/** "📷 Agregar foto" en Mis trabajos: elegir (o sacar) fotos y escribir de qué es cada una. */
/** Tanque: { tareaId: { todas: [{ id, fecha, texto }] } } con las observaciones de ese cliente (lo manda el servidor con las tareas). */
const OBS_PREVIAS = {};
function notarPrevias(r) {
  if (!r || !r.obsPrevias) return;
  (r.tareas || []).forEach((t) => { delete OBS_PREVIAS[t.id]; }); // las que ya no tienen ninguna
  Object.assign(OBS_PREVIAS, r.obsPrevias);
}
const OBS_BORRADAS = new Set(); // las recién borradas no se ven más, aunque falte volver a traer la lista
/** Todas las observaciones de ese tanque, la más nueva arriba y con su tachito (pedido 23/12/2026). '' si no hay. */
function historialObs(o, conTacho = true) {
  const lista = ((o && o.todas) || []).filter((x) => !OBS_BORRADAS.has(x.id));
  if (!lista.length) return '';
  return `<small>${lista.length === 1 ? 'Observación anterior' : 'Observaciones anteriores'}</small><ul class="obs-hist">${lista.map((x) =>
    `<li><div><small>${esc(fechaCorta(x.fecha))}</small><br>${esc(x.texto)}</div>${conTacho ? `<button type="button" class="tacho" data-borrar-obs="${esc(x.id)}" aria-label="Borrar esta observación" title="Borrar esta observación">${ico.borrar}</button>` : ''}</li>`).join('')}</ul>`;
}
/** alBorrar: vuelve a dibujar donde se tocó el tachito. */
function conectarTachos(raiz, alBorrar) {
  $$('[data-borrar-obs]', raiz).forEach((b) => b.onclick = async () => {
    const id = b.dataset.borrarObs, texto = b.closest('li').querySelector('div').innerText.replace(/\s*\n\s*/, ': ');
    if (!(await confirmar('¿Borrar esta observación?', texto + '. No va a aparecer más en las próximas limpiezas de este cliente.', 'Sí, borrar', 'No'))) return;
    b.disabled = true;
    cargando(true);
    try {
      await llamar('obs.borrar', { id });
      OBS_BORRADAS.add(id);
      aviso('Observación borrada', 'ok');
      alBorrar();
    } catch (e) { b.disabled = false; aviso(e.message, 'error'); }
    cargando(false);
  });
}

/** "📝 Agregar observación" en Mis trabajos (igual que los operarios). */
async function observacionDueno(t) {
  const r = await dialogo({
    titulo: 'Observación de la tarea',
    html: `<p>${esc(t.nombre || t.direccion || t.titulo || '')}</p><div class="campo">
      <textarea id="f-obs" maxlength="500" placeholder="Ej.: la tapa está rota, había cucarachas en la baulera…">${esc(t.observaciones || '')}</textarea></div>`,
    volver: true, alAbrir: ajustarTextos,
    botones: [{ texto: 'Guardar', clase: 'primario', validar: (d) => ({ obs: $('#f-obs', d).value.trim().toUpperCase() }) }],
  });
  if (!r || r.obs === (t.observaciones || '')) return;
  porDetras(t, [{ id: t.id, nueva: { ...t, observaciones: r.obs } }], 'tareas.observacion', { id: t.id, texto: r.obs },
    r.obs ? 'Observación guardada' : 'Observación borrada', 'No se pudo guardar la observación');
}

/** "PB-A" → "PB A", "3-B" → "3° B", "7" → "Unidad 7" (como en la planilla). */
const etiquetaU = (u) => { const m = String(u).match(/^(PB|\d+)-(.+)$/), l = String(u).match(/^L(\d+)$/); return l ? 'Local ' + l[1] : m ? (m[1] === 'PB' ? 'PB ' + m[2] : m[1] + '° ' + m[2]) : 'Unidad ' + u; };
async function verObsPrevias(t) {
  const p = planillaPrevia(t.id);
  if (!p || !Array.isArray(p.obs) || !p.obs.length) return;
  await dialogo({
    titulo: `Observaciones de la última planilla (${fechaCorta(p.fecha)})`,
    html: `<p>${esc(t.nombre || t.direccion || '')}</p><ul class="lista-obs">${p.obs.map((o) => `<li><strong>${esc(etiquetaU(o.u) + (o.local ? ' ' + o.local : ''))}:</strong> ${esc(o.obs)}</li>`).join('')}</ul>`,
    volver: true, botones: [{ texto: 'Listo', valor: true, clase: 'primario' }],
  });
}

/**
 * Dos botones para sumar fotos, igual que los operarios: la cámara (de a una) o la galería (una o varias).
 * Van separados porque con uno solo el celular abre la galería y no ofrece la cámara (lo avisó Darío, 22/12/2026).
 * En la PC queda solo el de elegir.
 */
const CON_CAMARA = matchMedia('(pointer: coarse)').matches;
const botonesFotos = () => `<input type="file" data-fotos="camara" accept="image/*" capture="environment" hidden>
  <input type="file" data-fotos="galeria" accept="image/*" multiple hidden>
  <div class="par" data-sumar>${CON_CAMARA ? `<button type="button" class="btn" data-de="camara">${ico.foto}<span>Sacar foto</span></button>` : ''}
    <button type="button" class="btn" data-de="galeria"><span>Elegir de la galería</span></button></div>`;
/** alElegir(archivos). Devuelve una función para actualizar los botones según cuántas fotos hay y si entra otra. */
function conectarFotos(d, alElegir) {
  const caja = $('[data-sumar]', d);
  $$('[data-de]', caja).forEach((b) => b.addEventListener('click', () => $(`input[data-fotos="${b.dataset.de}"]`, d).click()));
  $$('input[data-fotos]', d).forEach((input) => input.addEventListener('change', () => {
    const archivos = Array.from(input.files || []);
    input.value = '';
    if (archivos.length) alElegir(archivos);
  }));
  return (cuantas, lleno) => {
    caja.style.display = lleno ? 'none' : '';
    const camara = $('[data-de="camara"] span', caja), galeria = $('[data-de="galeria"] span', caja);
    if (camara) camara.textContent = cuantas ? 'Sacar otra' : 'Sacar foto';
    galeria.textContent = !CON_CAMARA ? (cuantas ? 'Agregar otra' : 'Elegir fotos') : cuantas ? 'De la galería' : 'Elegir de la galería';
  };
}

async function agregarFotosDueno(t) {
  const libres = FOTOS_TAREA_MAX - fotosDeTarea(t).length;
  if (libres <= 0) { aviso(`Esta tarea ya tiene ${FOTOS_TAREA_MAX} fotos (es el máximo).`, 'error'); return; }
  const elegidas = []; // { archivo, url }
  const r = await dialogo({
    titulo: 'Agregar foto a la tarea',
    html: `<p>${esc(t.nombre || t.direccion || '')}</p><div class="campo">
      <div id="fotos-t-lista"></div>
      ${botonesFotos()}
      <p class="ayuda">Hasta ${libres} ${libres === 1 ? 'foto' : 'fotos'}. Cada una lleva una descripción corta (obligatoria).</p></div>`,
    volver: true,
    alAbrir: (d) => {
      const lista = $('#fotos-t-lista', d);
      const dibujar = () => {
        const textos = $$('textarea[data-desc]', lista).map((x) => x.value);
        lista.innerHTML = elegidas.map((f, i) => `<div class="foto-con-desc">
          <div class="foto-aviso" data-n="Foto ${i + 1}"><img src="${f.url}" alt="Foto ${i + 1}" onerror="this.remove()">
            <button type="button" class="quitar-foto" data-quitar="${i}" aria-label="Sacar foto ${i + 1}">${ico.no}</button></div>
          <textarea data-desc="${i}" maxlength="${DESC_FOTO_MAX}" rows="2" placeholder="¿De qué es la foto? Ej.: CAÑO ROTO EN EL SÓTANO">${esc(textos[i] || f.desc || '')}</textarea></div>`).join('');
        botones(elegidas.length, elegidas.length >= libres);
        $$('textarea[data-desc]', lista).forEach((x) => x.addEventListener('input', () => {
          x.value = x.value.toUpperCase(); elegidas[Number(x.dataset.desc)].desc = x.value;
        }));
      };
      const botones = conectarFotos(d, (nuevas) => {
        const lugar = libres - elegidas.length;
        if (nuevas.length > lugar) { aviso(`Se agregan las primeras ${lugar} (máximo ${FOTOS_TAREA_MAX} por tarea).`, 'error'); nuevas = nuevas.slice(0, lugar); }
        nuevas.forEach((archivo) => elegidas.push({ archivo, url: URL.createObjectURL(archivo), desc: '' }));
        dibujar();
      });
      lista.addEventListener('click', (e) => {
        const b = e.target.closest('[data-quitar]');
        if (!b) return;
        const [q] = elegidas.splice(Number(b.dataset.quitar), 1);
        URL.revokeObjectURL(q.url);
        dibujar();
      });
      dibujar();
    },
    botones: [{
      texto: 'Guardar fotos', clase: 'verde', validar: () => {
        if (!elegidas.length) { aviso('Elegí al menos una foto', 'error'); return false; }
        const falta = elegidas.findIndex((f) => !String(f.desc || '').trim());
        if (falta >= 0) { aviso(`Escribí de qué es la foto ${falta + 1}`, 'error'); return false; }
        return elegidas.map((f) => ({ archivo: f.archivo, desc: String(f.desc).trim().replace(/\s+/g, ' ').toUpperCase().slice(0, DESC_FOTO_MAX) }));
      },
    }],
  });
  elegidas.forEach((f) => URL.revokeObjectURL(f.url));
  if (!r) return;
  cargando(true); // las HEIC tardan unos segundos en convertirse
  try {
    const fotos = [];
    for (const f of r) {
      try { fotos.push({ fotoId: crypto.randomUUID(), desc: f.desc, ...(await achicarFoto(f.archivo)) }); }
      catch {
        const heic = await esHeic(f.archivo).catch(() => false);
        aviso(heic ? 'No se pudo convertir una foto HEIC: elegí otra o sacala de nuevo.' : 'No se pudo leer una de las fotos.', 'error');
        return;
      }
    }
    const ahora = buscarTarea(t.id) || t; // pudo cambiar mientras elegía las fotos
    const todas = [...fotosDeTarea(ahora), ...fotos.map((f) => ({ id: f.fotoId, desc: f.desc }))];
    porDetras(ahora, [{ id: t.id, nueva: { ...ahora, fotosTarea: JSON.stringify(todas) } }], 'tareas.fotos', { id: t.id, fotos },
      fotos.length === 1 ? 'Foto guardada' : `${fotos.length} fotos guardadas`, 'No se pudieron guardar las fotos');
  } catch (e) {
    aviso(e.message || 'No se pudieron guardar las fotos', 'error');
  } finally { cargando(false); }
}

/** Fumigación, desratización y limpieza de tanque llevan "Comencé la tarea" antes de "Finalizar tarea". */
function llevaInicio(t) { return HORA_OBLIGATORIA.includes(t.tipo); }

/** "Comencé la tarea" en Mis trabajos: se ve al instante y se manda por detrás. */
function comenzarTareaDueno(t, callado = false) {
  const d = new Date(); const z = (n) => String(n).padStart(2, '0');
  const en = `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`;
  return porDetras(t, [{ id: t.id, nueva: { ...t, comenzadaEn: en } }], 'tareas.comenzar', { id: t.id, en },
    callado ? '' : 'Tarea comenzada. Cuando termines tocá "Finalizar tarea".', 'No se pudo marcar como comenzada');
}

// Planilla armada en Mis trabajos = ya está fumigando: cuenta como "Comencé la tarea".
window.addEventListener('planilla-armada', (e) => {
  const t = buscarTarea(e.detail.id) || e.detail;
  if (t && t.operarioId === DUENO && llevaInicio(t) && !t.comenzadaEn && t.estado === 'PENDIENTE') comenzarTareaDueno(t, true);
});

// Planilla terminada: se ve hecha al instante y se manda por detrás; el PDF lo arma el servidor al recibirla.
alMandarPlanilla((t, planilla) => {
  const ahora = buscarTarea(t.id) || t; // cambió desde que se abrió la planilla ("Comencé", por ejemplo)
  porDetras(ahora, [{ id: t.id, nueva: { ...ahora, planillaUsada: true, planillaPdfId: '' } }], 'tareas.planilla', { id: t.id, planilla },
    '', 'No se pudo mandar la planilla', 'planilla|' + t.id);
});

function buscarTarea(id) {
  return estado.tareasMes.find((t) => t.id === id) || (estado.misTareas || []).find((t) => t.id === id);
}

function conectarAcciones(raiz, recargar) {
  conectarTachos(raiz, () => { redibujarLocal(); refrescarLista(); });
  $$('button[data-acc]', raiz).forEach((b) => b.onclick = async () => {
    const t = buscarTarea(b.dataset.id);
    if (!t) return;
    const acc = b.dataset.acc;
    if (acc === 'editar') { location.hash = '#/tarea/' + t.id; return; }
    if (acc === 'comenzar') return comenzarTareaDueno(t);
    if (acc === 'fotos') return agregarFotosDueno(t);
    if (acc === 'obs') return observacionDueno(t);
    if (acc === 'obsprev') return verObsPrevias(t);
    if (acc === 'planilla') {
      // Al armar la planilla cuenta como "Comencé la tarea" (evento 'planilla-armada'); solo abrirla, no.
      return abrirPlanillaMia(t);
    }
    if (acc === 'pdf') {
      cargando(true);
      try {
        const nueva = await llamar('planillas.regenerarPdf', { id: t.id });
        tareaEnviada(t.id, nueva);
        aviso(nueva.planillaPdfId ? 'Listo, PDF generado' : 'No se pudo generar el PDF. Probá más tarde.', nueva.planillaPdfId ? 'ok' : 'error');
      } catch (e) { aviso(e.message, 'error'); }
      cargando(false);
      redibujarListas();
      return;
    }
    // Borrar, pasar y completar se ven hechos al instante y se mandan por detrás (envios.js).
    if (acc === 'borrar') {
      const queEs = (t.titulo || t.nombre || t.direccion) + ' — ' + fechaCorta(t.fecha);
      const extra = t.estado === 'HECHA' ? ' Ya está hecha: se borra también lo que marcó el operario (cobro, aviso, planilla).'
        : t.estado === 'PASADA' ? ' Ya estaba pasada a otro día: la tarea nueva de ese día no se borra.' : '';
      if (!(await confirmar('¿Borrar esta tarea?', queEs + extra, 'Sí, borrar', 'No'))) return;
      return porDetras(t, [{ id: t.id, nueva: null }], 'tareas.borrar', { id: t.id }, 'Tarea borrada', 'No se pudo borrar la tarea');
    }
    if (acc === 'pasar') {
      const fecha = await elegirFechaPasar(t);
      if (!fecha) return;
      const nuevaId = crypto.randomUUID();
      return porDetras(t, [
        { id: t.id, nueva: { ...t, estado: 'PASADA', pasadaA: fecha } },
        { id: nuevaId, nueva: { ...t, id: nuevaId, fecha, estado: 'PENDIENTE', origenId: t.id, corridaDesde: t.corridaDesde || t.fecha, orden: null } },
      ], 'tareas.pasar', { id: t.id, fecha, nuevaId }, 'Tarea pasada al ' + fechaCorta(fecha), 'No se pudo pasar la tarea');
    }
    if (acc === 'completar') {
      const datos = await preguntarCompletar(t);
      if (!datos) return;
      const { foto, fotos, ...resto } = datos;
      return porDetras(t, [{ id: t.id, nueva: { ...t, ...resto, estado: 'HECHA' } }],
        'tareas.completar', { id: t.id, ...datos }, 'Tarea completada', 'No se pudo marcar como completada');
    }
  });
}

/**
 * Muestra el cambio al instante y lo deja en la lista de lo que hay que mandar (envios.js).
 * cambios: [{ id, nueva }] — nueva = cómo queda la tarea (null = desaparece).
 */
function porDetras(original, cambios, accion, datos, textoOk, textoError, clave = '') {
  encolar({
    accion, datos, textoError, clave,
    rotulo: `${original.titulo || original.nombre || original.direccion || ''} — ${fechaCorta(original.fecha)}`,
    cambios: cambios.map((c) => ({ ...c, antes: c.id === original.id ? original : null })),
  });
  if (textoOk) aviso(textoOk, 'ok');
}

alEnviar({
  cambio: () => redibujarLocal(),
  enviado(e, r) {
    if (e.accion === 'tareas.planilla') aviso(r && r.planillaPdfId ? 'Planilla guardada y PDF listo' : 'Planilla guardada, pero el PDF falló: tocá "Generar el PDF"', r && r.planillaPdfId ? 'ok' : 'error');
    if (e.accion === 'tareas.fotos') fotosBajadas.delete('T' + e.datos.id);
    const cobros = e.accion === 'tareas.confirmarCobro' && memoria('tareas.pendientesDePago');
    if (cobros) guardarMemoria('tareas.pendientesDePago', {}, cobros.filter((t) => t.id !== e.datos.id));
    redibujarLocal();
    if (cuantosFaltan()) return;
    refrescarLista();
    refrescarInicio();
  },
  /** El servidor no lo aceptó (por ejemplo, la tarea ya no está pendiente): Reintentar o Deshacer. */
  async rechazado(e, error) {
    if (e.accion === 'tareas.ordenar') { aviso('No se pudo cambiar el orden: ' + error.message, 'error'); refrescarLista(); return false; }
    if ($('#app').classList.contains('oculto')) await new Promise((ok) => alEntrar.push(ok));
    const nueva = e.accion === 'tareas.crear';
    const r = await dialogo({
      titulo: e.textoError,
      html: `<p>${esc(error.message)}</p><p class="ayuda">${esc(e.rotulo)}</p>`,
      botones: [{ texto: nueva ? 'Descartar' : 'Deshacer', valor: 'no' }, { texto: 'Reintentar', valor: 'si', clase: 'primario' }],
    });
    if (r === 'si') return true;
    const b = e.accion === 'tareas.planilla' && borradorPlanilla(e.datos.id);
    if (b) { b.terminada = false; guardarBorradorPlanilla(e.datos.id, b); } // lo marcado no se pierde: se puede volver a terminar
    aviso(nueva ? 'Tarea descartada' : 'Se dejó como estaba');
    refrescarLista();
    return false;
  },
  sinSenal() { aviso('Quedó guardado en este equipo. Se manda solo cuando vuelva la señal.'); },
  volvio() { aviso('Volvió la señal: ya se mandó todo.', 'ok'); },
});

async function ejecutar(fn, textoOk, recargar) {
  cargando(true);
  try {
    await fn();
    aviso(textoOk, 'ok');
    refrescarInicio();
    if (recargar) {
      estado.saltarMemoria = true; // lo guardado quedó viejo: esperar lo nuevo sin mostrarlo
      try { await recargar(); } finally { estado.saltarMemoria = false; }
    }
  } catch (e) {
    aviso(e.message, 'error');
  } finally { cargando(false); }
}

/**
 * "Pasar": mañana u otro día. Al elegir otro día queda un solo botón, que dice a qué fecha la pasa. Antes el botón
 * azul seguía diciendo "Mañana" con otra fecha ya elegida, y la pasaba a mañana (lo avisó Darío, 23/12/2026).
 */
async function elegirFechaPasar(t) {
  const manana = sumarDias(hoy(), 1);
  const r = await dialogo({
    titulo: 'Pasar tarea: ¿mañana u otro día?', volver: 'Cancelar',
    botones: [{ texto: 'Otro día', valor: 'otro' }, { texto: 'Mañana', valor: manana, clase: 'primario' }],
  });
  if (r === manana && manana === t.fecha) { aviso('La tarea ya es para mañana', 'error'); return null; }
  if (r !== 'otro') return r;
  const pasado = sumarDias(manana, 1);
  return dialogo({
    titulo: '¿A qué día la pasás?', volver: 'Cancelar', foco: false,
    html: `<div class="campo"><label for="f-pasar">Fecha nueva</label>
      <input type="date" id="f-pasar" min="${hoy()}" value="${pasado === t.fecha ? sumarDias(pasado, 1) : pasado}"></div>`,
    alAbrir: (d) => {
      const f = $('#f-pasar', d), b = $('.dialogo-botones .btn', d);
      const rotular = () => { const x = f.value && fechaLinda(f.value); b.textContent = x ? 'Pasar a: ' + x.charAt(0).toLowerCase() + x.slice(1) : 'Elegí la fecha'; };
      f.oninput = rotular; f.onchange = rotular; rotular();
      try { f.showPicker(); } catch { /* no se pudo abrir solo: se toca la fecha */ }
    },
    botones: [{
      texto: 'Pasar', clase: 'primario', validar: (d) => {
        const v = $('#f-pasar', d).value;
        if (!v || v < hoy()) { aviso('Elegí una fecha de hoy en adelante', 'error'); return false; }
        if (v === t.fecha) { aviso('Es la misma fecha que ya tiene', 'error'); return false; }
        return v;
      },
    }],
  });
}

/** Limpieza de tanque: observaciones opcionales al terminar. Devuelve el texto ('' si nada) o null si cancela. */
async function pedirObservaciones(t) {
  const r = await dialogo({
    titulo: '¿Querés agregar alguna observación?',
    html: `<p>${esc(t.nombre || t.direccion || '')}</p><div class="campo"><label for="f-obs">Si no hay nada para contar, dejalo vacío y tocá Terminar.</label>
      <textarea id="f-obs" maxlength="500" placeholder="Ej.: la tapa está rota, había cucarachas en la baulera…"></textarea></div>`,
    volver: true, alAbrir: ajustarTextos,
    botones: [{ texto: 'Terminar', clase: 'verde', validar: (d) => ({ obs: $('#f-obs', d).value.trim().toUpperCase() }) }],
  });
  return r ? r.obs : null;
}

/** Preguntas al completar una tarea propia (Mis trabajos). */
async function preguntarCompletar(t) {
  const datos = {};
  // Tarea con planilla y todavía sin hacer: avisar antes de completarla (como en el celular).
  if (llevaPlanilla(t) && !t.planillaUsada && (t.conPlanilla || estadoPlanilla(t).empezada)) {
    const ep = estadoPlanilla(t);
    const r = await dialogo({
      titulo: ep.empezada ? 'La planilla quedó sin terminar' : 'Esta tarea es con planilla de control',
      html: `<p>${ep.empezada ? `Marcaste ${ep.marcados} de ${ep.total}.` : 'Todavía no hiciste la planilla.'}</p>` +
        (t.conPlanilla ? '<p>Es <strong>con planilla</strong>: para finalizar, completala toda y tocá "Terminar planilla".</p>' : ''),
      volver: true,
      botones: [
        ...(t.conPlanilla ? [] : [{ texto: 'Terminar sin planilla', valor: 'sin' }]),
        { texto: ep.empezada ? 'Seguir la planilla' : 'Hacer planilla', valor: 'hacer', clase: 'primario' },
      ],
    });
    if (!r) return null;
    if (r === 'hacer') {
      await abrirPlanillaMia(t);
      return null;
    }
  }
  if (t.seCobra) {
    const a = await dialogo({ titulo: `¿Abonó ${plata(t.monto)}?`, botones: [{ texto: 'No abonó', valor: 'NO' }, { texto: 'Sí, abonó', valor: 'SI', clase: 'verde' }] });
    if (!a) return null; datos.abono = a;
  }
  if (t.aviso !== 'NO') {
    const a = await dialogo({ titulo: '¿Entregaste el aviso del mes que viene?', botones: [{ texto: 'No', valor: 'NO' }, { texto: 'Sí', valor: 'SI', clase: 'verde' }] });
    if (!a) return null; datos.avisoEntregado = a;
  }
  if (t.tipo === 'AVISO') {
    const elegidas = []; // { archivo, url }
    const r = await dialogo({
      titulo: '¿Cómo entregaste el aviso?',
      html: `${t.detalleAviso ? `<p>${esc(t.detalleAviso.toUpperCase())}</p>` : ''}<div class="campo">
        <label>Fotos del aviso entregado (hasta ${FOTOS_AVISO_MAX})</label>
        <div class="fotos-aviso" id="fotos-aviso"></div>
        ${botonesFotos()}</div>`,
      alAbrir: (d) => {
        const lista = $('#fotos-aviso', d);
        const dibujar = () => {
          // Las HEIC no se ven acá (se convierten al subir): queda un cuadro con "📷 Foto N".
          lista.innerHTML = elegidas.map((f, i) => `<div class="foto-aviso" data-n="Foto ${i + 1}"><img src="${f.url}" alt="Foto ${i + 1}" onerror="this.remove()">
            <button type="button" class="quitar-foto" data-quitar="${i}" aria-label="Sacar foto ${i + 1}">${ico.no}</button></div>`).join('');
          botones(elegidas.length, elegidas.length >= FOTOS_AVISO_MAX);
          // Sin fotos: "Entregado en mano". Con fotos: "Subir fotos".
          $('[data-i="0"]', d).style.display = elegidas.length ? 'none' : '';
          $('[data-i="1"]', d).style.display = elegidas.length ? '' : 'none';
        };
        const botones = conectarFotos(d, (nuevas) => {
          const lugar = FOTOS_AVISO_MAX - elegidas.length;
          if (nuevas.length > lugar) { aviso(`Son ${FOTOS_AVISO_MAX} fotos como máximo: se agregan las primeras ${lugar}.`, 'error'); nuevas = nuevas.slice(0, lugar); }
          nuevas.forEach((archivo) => elegidas.push({ archivo, url: URL.createObjectURL(archivo) }));
          dibujar();
        });
        lista.addEventListener('click', (e) => {
          const b = e.target.closest('[data-quitar]');
          if (!b) return;
          const [q] = elegidas.splice(Number(b.dataset.quitar), 1);
          URL.revokeObjectURL(q.url);
          dibujar();
        });
        dibujar();
      },
      volver: true,
      botones: [
        { texto: 'Entregado en mano', valor: { entregaAviso: 'MANO' } },
        {
          texto: 'Subir fotos', clase: 'verde', validar: () => {
            if (!elegidas.length) { aviso('Agregá al menos una foto primero', 'error'); return false; }
            return { entregaAviso: 'FOTO', archivos: elegidas.map((f) => f.archivo) };
          },
        },
      ],
    });
    elegidas.forEach((f) => URL.revokeObjectURL(f.url));
    if (!r) return null;
    datos.entregaAviso = r.entregaAviso;
    if (r.archivos) {
      datos.fotos = [];
      cargando(true); // las HEIC tardan unos segundos en convertirse
      try {
        for (const archivo of r.archivos) {
          try { datos.fotos.push(await achicarFoto(archivo)); }
          catch {
            const heic = await esHeic(archivo).catch(() => false);
            aviso(heic ? 'No se pudo convertir una foto HEIC: elegí otra o sacala de nuevo.'
              : 'No se pudo leer una de las fotos (' + (archivo.type || 'formato desconocido') + ').', 'error');
            return null;
          }
        }
      } finally { cargando(false); }
    }
  }
  if (!t.observaciones) {
    const obs = await pedirObservaciones(t);
    if (obs === null) return null;
    if (obs) datos.observaciones = obs;
  }
  datos.hechaEn = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().substring(0, 19);
  return datos;
}

const AVISOS_MANO_MAX = 4; // avisos del mes que viene en una misma tarea
const FOTOS_AVISO_MAX = 5; // el servidor no acepta más

/** Comparte las fotos del aviso (WhatsApp u otra app) como fotos, todas juntas. */
// Las fotos se bajan antes (cuando el aviso aparece en pantalla), así "Compartir" abre al toque.
// Quedan en memoria mientras la app está abierta (como mucho las de 15 avisos).
const fotosBajadas = new Map(); // 'A'/'T' + id de tarea -> Promise<File[]> (A = fotos del aviso, T = fotos de la tarea)
function bajarFotosAviso(id, deTarea = false) {
  const clave = (deTarea ? 'T' : 'A') + id;
  if (!fotosBajadas.has(clave)) {
    const p = llamar(deTarea ? 'tareas.verFotos' : 'avisos.fotos', { id }).then((r) => r.fotos.map((f) => {
      const bin = atob(f.base64), bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new File([bytes], f.nombre, { type: f.tipo });
    }));
    p.listas = false;
    p.then(() => { p.listas = true; }, () => fotosBajadas.delete(clave)); // si falla, se reintenta después
    fotosBajadas.set(clave, p);
    if (fotosBajadas.size > 15) fotosBajadas.delete(fotosBajadas.keys().next().value);
  }
  return fotosBajadas.get(clave);
}
// Cuando un botón "Compartir" se ve en pantalla, se bajan sus fotos de a una por vez.
let colaFotos = Promise.resolve();
const alVerCompartir = 'IntersectionObserver' in window ? new IntersectionObserver((vistos) => {
  vistos.forEach((v) => {
    if (!v.isIntersecting) return;
    alVerCompartir.unobserve(v.target);
    const id = v.target.dataset.compartirFotos, deTarea = !!v.target.dataset.fotosTarea;
    if (!fotosBajadas.has((deTarea ? 'T' : 'A') + id)) colaFotos = colaFotos.then(() => bajarFotosAviso(id, deTarea)).catch(() => {});
  });
}) : null;
if (alVerCompartir) {
  new MutationObserver(() => document.querySelectorAll('[data-compartir-fotos]:not([data-observado])').forEach((b) => {
    b.dataset.observado = '1';
    alVerCompartir.observe(b);
  })).observe(document.body, { childList: true, subtree: true });
}

async function compartirFotosAviso(id, deTarea = false) {
  const p = bajarFotosAviso(id, deTarea);
  const yaEstaban = p.listas;
  let archivos;
  if (!yaEstaban) cargando(true);
  try { archivos = await p; }
  catch (e) { cargando(false); aviso(e.message || 'No se pudieron traer las fotos', 'error'); return; }
  cargando(false);
  if (navigator.canShare && navigator.canShare({ files: archivos })) {
    // Si hubo que esperar, el celular ya no deja abrir "compartir" solo: se pide un toque más.
    if (!yaEstaban) {
      const ok = await dialogo({
        titulo: archivos.length > 1 ? `${archivos.length} fotos listas` : 'Foto lista',
        botones: [{ texto: 'Cancelar', valor: false }, { texto: 'Compartir', valor: true, clase: 'verde' }],
      });
      if (!ok) return;
    }
    try { await navigator.share({ files: archivos }); }
    catch (e) { if (e.name !== 'AbortError') aviso('No se pudo compartir', 'error'); }
    return;
  }
  // Sin "compartir" (algunas compus): se descargan.
  archivos.forEach((a) => {
    const url = URL.createObjectURL(a), el = document.createElement('a');
    el.href = url; el.download = a.name; document.body.appendChild(el); el.click(); el.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  });
  aviso('Este equipo no deja compartir: se descargaron las fotos', 'ok');
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-compartir-fotos]');
  if (!b) return;
  e.preventDefault(); e.stopPropagation();
  compartirFotosAviso(b.dataset.compartirFotos, !!b.dataset.fotosTarea);
});

// Fotos HEIC (muchos celulares guardan así las de la galería): se convierten a JPG con
// heic2any (MIT, js/heic2any.min.js), que se carga solo la primera vez que hace falta.
async function esHeic(archivo) {
  if (/hei[cf]/i.test(archivo.type || '') || /\.hei[cf]$/i.test(archivo.name || '')) return true;
  const c = new Uint8Array(await archivo.slice(4, 12).arrayBuffer());
  return /^ftyp(hei[cxms]|hev[cxms]|mif1|msf1)$/.test(String.fromCharCode(...c));
}
let cargaHeic = null;
function cargarHeic2any() {
  if (window.heic2any) return Promise.resolve(window.heic2any);
  if (!cargaHeic) {
    cargaHeic = new Promise((ok, mal) => {
      const s = document.createElement('script');
      s.src = 'js/heic2any.min.js';
      s.onload = () => (window.heic2any ? ok(window.heic2any) : mal(new Error('heic2any')));
      s.onerror = () => { cargaHeic = null; mal(new Error('No se pudo cargar el convertidor')); };
      document.head.appendChild(s);
    });
  }
  return cargaHeic;
}

/** Achica la foto a 1600 px como máximo y la pasa a JPEG (base64). Las HEIC primero se convierten. */
async function achicarFoto(archivo) {
  if (await esHeic(archivo).catch(() => false)) {
    const heic2any = await cargarHeic2any();
    const r = await heic2any({ blob: archivo, toType: 'image/jpeg', quality: 0.85 });
    archivo = Array.isArray(r) ? r[0] : r;
  }
  return achicarJpg(archivo);
}

function achicarJpg(archivo) {
  return new Promise((ok, mal) => {
    const img = new Image();
    img.onload = () => {
      const max = 1600;
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const cv = document.createElement('canvas');
      cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(img.src);
      ok({ base64: cv.toDataURL('image/jpeg', 0.8).split(',')[1], tipo: 'image/jpeg' });
    };
    img.onerror = () => mal(new Error('No se pudo leer la foto'));
    img.src = URL.createObjectURL(archivo);
  });
}

// ---------- Mis trabajos ----------

/** Lo que pide Mis trabajos: desde 60 días atrás (para ver las que quedaron pendientes). */
function datosMis() { return { operarioId: DUENO, desde: sumarDias(hoy(), -60), sinBorradas: true }; }

async function vistaMisTrabajos() {
  const c = $('#contenido');
  cabecera(esc(diaCorto(estado.misDia || hoy())));
  const turno = ++estado.turno;
  const datos = datosMis();
  const saltar = saltarMemoria();
  const previo = saltar ? null : memoria('tareas.listar', datos);
  notarPrevias(previo);
  if (previo) dibujarMisTrabajos(c, previo.tareas);
  else if (!(saltar && c.dataset.vista === 'mis')) { c.dataset.vista = ''; c.innerHTML = '<p class="vacio">Cargando…</p>'; }
  try {
    cargando(true);
    const r = await llamarYGuardar('tareas.listar', datos);
    notarPrevias(r);
    if (turno !== estado.turno || (previo && mismo(previo.tareas, r.tareas) && mismo(previo.obsPrevias, r.obsPrevias))) return;
    dibujarMisTrabajos(c, r.tareas);
  } catch (e) {
    if (turno !== estado.turno) return;
    if (!previo) c.innerHTML = `<p class="vacio">${esc(e.message)}</p>`;
    else if (esDeSenal(e)) avisarSinSenal();
  } finally { cargando(false); }
}

/** Abre la planilla al instante; la de la vez pasada ("Usar la misma") se busca o se renueva por detrás. */
async function abrirPlanillaMia(t) {
  traerPlanillaPrevia(t);
  await abrirPlanilla(t);
  redibujarListas();
}

/** La última planilla de cada edificio de hoy: para "Usar la misma" y "N observaciones de la última planilla". */
const previasPedidas = new Set();
function traerPreviasMias(lista) {
  const clave = (t) => [t.id, t.clienteId, t.direccion].join('|'); // si le cambian el cliente, se pide de nuevo
  const faltan = lista.filter((t) => t.operarioId === DUENO && t.estado === 'PENDIENTE' && llevaPlanilla(t) && t.fecha <= hoy() && !previasPedidas.has(clave(t)));
  if (!faltan.length) return;
  faltan.forEach((t) => previasPedidas.add(clave(t)));
  Promise.all(faltan.map(traerPlanillaPrevia)).then(() => {
    if (faltan.some((t) => ((planillaPrevia(t.id) || {}).obs || []).length)) redibujarListas();
  });
}

function dibujarMisTrabajos(c, tareas) {
  c.dataset.vista = 'mis';
  estado.misTareas = tareas.filter((t) => t.estado !== 'BORRADA');
  traerPreviasMias(estado.misTareas);
  const h = hoy(), manana = sumarDias(h, 1);
  const pend = estado.misTareas.filter((t) => t.estado === 'PENDIENTE');
  const atrasadas = pend.filter((t) => t.fecha < h);
  // Un cuadradito por día, como en la app de operarios: Hoy, Mañana y todos los días con tareas.
  const dias = [h, manana, ...[...new Set(pend.filter((t) => t.fecha > manana).map((t) => t.fecha))].sort()];
  if (!dias.includes(estado.misDia)) estado.misDia = h;
  const dia = estado.misDia;
  const cuantas = (f) => pend.filter((t) => t.fecha === f).length;
  let html = '<div class="tabs" id="mis-dias">' + dias.map((f) => {
    const nombre = f === h ? 'Hoy' : f === manana ? 'Mañana' : diaCorto(f), n = cuantas(f);
    return `<button type="button" class="${f === dia ? 'activo' : ''}" data-dia="${f}">${esc(nombre)}${f > h && n ? ` (${n})` : ''}</button>`;
  }).join('') + '</div>';
  // Las del día elegido: pendientes y, abajo, las hechas de ese día (en verde).
  const delDia = estado.misTareas.filter((t) => t.fecha === dia && (t.estado === 'PENDIENTE' || t.estado === 'HECHA'));
  // Pendientes en el orden del recorrido: las sin horario o con rango se suben o bajan (igual que los operarios).
  const pendDia = ordenDelDia(delDia.filter((t) => t.estado === 'PENDIENTE'));
  const hechasDia = delDia.filter((t) => t.estado === 'HECHA').sort(porHorario);
  const mueve = pendDia.length > 1 && pendDia.some((t) => !t.horario);
  cabecera(esc(diaCorto(dia)));
  html = `<div class="cab-sub">Mis trabajos, ${delDia.length ? delDia.length + (delDia.length === 1 ? ' tarea' : ' tareas') : 'sin tareas'}</div>` + html;
  // Desplegada: la que tocaste; si no tocaste ninguna, la que está en curso o la primera que falta (solo hoy). Igual que los operarios.
  let abierta = estado.abiertas.mis;
  if (abierta && ![...delDia, ...atrasadas].some((t) => t.id === abierta)) abierta = undefined;
  if (abierta === undefined && dia === h && pendDia.length) abierta = (pendDia.find((t) => t.comenzadaEn) || pendDia[0]).id;
  if (!delDia.length) html += '<p class="vacio">No tenés tareas este día. Tocá + para agregar una.</p>';
  if (pendDia.length) html += `<div class="ruta">${pendDia.map((t, i) => tarjetaTarea(t, { abierta, mov: mueve && !t.horario ? { subir: i > 0, bajar: i < pendDia.length - 1 } : null })).join('')}</div>`;
  if (hechasDia.length) html += `<h3 class="grupo">Hechas</h3><div class="ruta">${hechasDia.map((t) => tarjetaTarea(t, { abierta })).join('')}</div>`;
  // Abajo: solo las que quedaron pendientes de días anteriores.
  if (atrasadas.length) {
    html += '<h2 class="sub atrasadas">Pendientes de días anteriores</h2>';
    [...new Set(atrasadas.map((t) => t.fecha))].forEach((f) => {
      html += `<div class="sub-fecha">${esc(fechaLinda(f))}</div><div class="ruta">${atrasadas.filter((t) => t.fecha === f).map((t) => tarjetaTarea(t, { abierta })).join('')}</div>`;
    });
  }
  c.innerHTML = html;
  $$('button[data-mov]', c).forEach((b) => b.onclick = () => moverTarea(b.dataset.id, Number(b.dataset.mov), 'mis'));
  conectarAbrir(c, 'mis');
  $$('#mis-dias button', c).forEach((b) => b.onclick = () => {
    estado.misDia = b.dataset.dia; estado.abiertas.mis = undefined;
    dibujarMisTrabajos(c, tareas);
  });
  const activo = $('#mis-dias .activo', c);
  if (activo && dia > manana) activo.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  conectarAcciones(c, vistaMisTrabajos);
}

// ---------- Formulario de tarea ----------

/**
 * Textos largos: los cuadros de texto crecen solos para que se lea todo lo escrito,
 * y al acercarse al límite de letras (maxlength) aparece cuántas quedan.
 */
function ajustarTextos(raiz) {
  $$('textarea, input[type=text][maxlength]', raiz).forEach((el) => {
    const max = Number(el.getAttribute('maxlength')) || 0;
    let cuenta = null;
    if (max) {
      cuenta = document.createElement('div');
      cuenta.className = 'cuenta-letras oculto';
      el.after(cuenta);
    }
    const ajustar = () => {
      if (el.tagName === 'TEXTAREA') {
        el.classList.add('crece');
        el.style.height = 'auto';
        el.style.height = el.scrollHeight + 2 + 'px';
      }
      if (cuenta) {
        const n = el.value.length;
        cuenta.textContent = n >= max ? `Llegaste al límite de ${max} letras` : `Quedan ${max - n} letras`;
        cuenta.classList.toggle('oculto', n < max * 0.7);
        cuenta.classList.toggle('cerca', n >= max * 0.9);
      }
    };
    el.addEventListener('input', ajustar);
    requestAnimationFrame(ajustar);
  });
}

/**
 * Cliente cargado a mano: siempre en MAYÚSCULA y con "N°" antes del número
 * ("Calle Falsa 123" → "CALLE FALSA N° 123"). Misma regla que formaDireccion_ del servidor.
 */
function formaDireccion(s) {
  s = String(s || '').trim().replace(/\s+/g, ' ').toUpperCase();
  if (!s) return s;
  s = s.replace(/(^|[\s,])(?:N|NRO|NUM|NUMERO|NÚMERO|NO)\s*[°º.]*\s*(?=\d)/g, '$1N° ').replace(/#\s*(?=\d)/g, 'N° ');
  if (/N° \d/.test(s)) return s;
  const re = /(^|\s)(\d+)(?=$|[\s,])/g;
  let m, pos = -1;
  while ((m = re.exec(s))) {
    const despues = s.slice(m.index + m[0].length), antes = s.slice(0, m.index + m[1].length);
    if (/^\s*DE\b/.test(despues) || !/[A-ZÁÉÍÓÚÑ]/.test(antes)) continue;
    pos = m.index + m[1].length;
  }
  if (pos >= 0) s = s.slice(0, pos) + 'N° ' + s.slice(pos);
  return s.replace(/\s+/g, ' ');
}
function formaNombre(nombre, direccion) {
  const n = String(nombre || '').trim().replace(/\s+/g, ' ');
  return n && formaDireccion(n) === formaDireccion(direccion) ? formaDireccion(n) : n.toUpperCase();
}

function buscarClientes(texto) {
  const q = normalizar(texto);
  if (q.length < 2) return [];
  const palabras = q.split(' ');
  const res = estado.clientes.filter((c) => {
    const h = normalizar(c.nombre + ' ' + c.direccion);
    return palabras.every((p) => h.includes(p));
  });
  // Consorcios arriba, después servicios; dentro, los que empiezan con lo buscado primero.
  res.sort((a, b) => {
    const orden = { CONSORCIO: 0, SERVICIO: 1 };
    if (a.tipo !== b.tipo) return (orden[a.tipo] ?? 2) - (orden[b.tipo] ?? 2);
    const pa = normalizar(a.nombre).startsWith(q) ? 0 : 1, pb = normalizar(b.nombre).startsWith(q) ? 0 : 1;
    return pa - pb;
  });
  return res.slice(0, 30);
}

// ---------- Elegir hora (dos listas: hora y minutos) ----------
// En vez del reloj de Android (en algunos celulares corta el botón "Establecer").
// El valor "HH:MM" queda en un campo oculto con ese id; avisa con el evento "input".
function campoHora(id, valor) {
  const [h, m] = valor && /^\d{2}:\d{2}$/.test(valor) ? valor.split(':') : ['', ''];
  const horas = Array.from({ length: 24 }, (_, i) => String((i + 6) % 24).padStart(2, '0')); // de 06 a 05
  const mins = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'));
  if (m && !mins.includes(m)) mins.push(m);
  const opc = (lista, sel, vacio) => `<option value="">${vacio}</option>` +
    lista.map((x) => `<option value="${x}" ${x === sel ? 'selected' : ''}>${x}</option>`).join('');
  return `<div class="hora-sel" data-para="${id}">
    <select aria-label="Hora">${opc(horas, h, 'Hora')}</select><span>:</span>
    <select aria-label="Minutos">${opc(mins, m, 'Min')}</select>
    <input type="hidden" id="${id}" value="${esc(h && m ? valor : '')}"></div>`;
}
function conectarHoras(raiz) {
  $$('.hora-sel', raiz).forEach((caja) => {
    const [selH, selM] = $$('select', caja);
    const oculto = $('#' + caja.dataset.para, caja);
    caja.onchange = (e) => {
      e.stopPropagation();
      if (e.target === selH && selH.value && !selM.value) selM.value = '00'; // con la hora alcanza
      if (e.target === selH && !selH.value) selM.value = '';
      oculto.value = selH.value && selM.value ? `${selH.value}:${selM.value}` : '';
      oculto.dispatchEvent(new Event('input', { bubbles: true }));
    };
  });
}
function ponerHora(id, valor) {
  const oculto = $('#' + id);
  const [selH, selM] = $$('select', oculto.parentElement);
  const [h, m] = valor ? valor.split(':') : ['', ''];
  selH.value = h; selM.value = m; oculto.value = valor;
}

// Tanda: varias tareas nuevas para el mismo operario y el mismo día, que se guardan juntas.
// "+ Agregar otra" deja la tarea en la tanda y limpia el formulario para la siguiente.
let tanda = [];

async function vistaFormulario(id, params, { seguir = false, pre = null } = {}) {
  const c = $('#contenido');
  c.dataset.vista = 'form';
  cabecera(id ? 'Editar tarea' : 'Nueva tarea', { antes: `<button type="button" class="btn-icono" onclick="history.back()" aria-label="Volver">${ico.no}</button>` });
  ++estado.turno;
  if (!seguir || id) tanda = [];
  window.scrollTo(0, 0);
  let t = null;
  if (id) {
    t = buscarTarea(id);
    if (!t) {
      try {
        t = await llamar('tareas.unaVez', { id }); // solo esa tarea (antes traía todas: tardaba)
      } catch (e) { aviso(e.message, 'error'); }
    }
    if (!t) { c.innerHTML = '<p class="vacio">No se encontró la tarea.</p>'; return; }
    if (t.estado !== 'PENDIENTE') { c.innerHTML = '<p class="vacio">Solo se pueden editar tareas pendientes.</p>'; return; }
  }
  // base: tarea ya respondida (la que se edita, o una de la tanda que se corrige).
  const base = t || pre;
  const v = { // copia: lo que se escribe acá no toca la tarea guardada
    fecha: params.get('fecha') || hoy(), operarioId: params.get('op') || '', tipo: 'FUMIGACION', horario: '',
    clienteId: '', clienteTipo: 'MANUAL', nombre: '', direccion: '', conPlanilla: false, seCobra: false, monto: null,
    comprobante: '', aviso: 'NO', avisoProximo: '', nota: '', detalleAviso: '', titulo: '',
    ...(base || {}),
  };
  let cliente = v.clienteId ? (estado.clientes.find((x) => x.id === v.clienteId) ||
    { id: v.clienteId, tipo: v.clienteTipo, nombre: v.nombre, direccion: v.direccion, importe: v.monto, recibo: v.comprobante === 'RECIBO' }) : null;
  let manual = !v.clienteId && !!(v.nombre || v.direccion);
  let catManual = manual ? v.clienteTipo : ''; // cliente a mano: Consorcio, Servicio o Ninguno (hay que elegirlo)

  // Horario: puntual, "Sin horario" o rango ("se puede hacer de tal hora a tal hora").
  const modoHora0 = v.rangoDesde ? 'RANGO' : v.horario ? 'HORA'
    : (base ? (v.sinHorario || !HORA_OBLIGATORIA.includes(v.tipo)) : false) ? 'SIN' : '';
  const opciones = [...estado.operarios.filter((o) => o.habilitado || o.id === v.operarioId), { id: DUENO, nombre: 'Yo (Mis trabajos)' }];
  // Avisos a mano: uno o varios, hay edificios que se fumigan dos veces por mes (30/12/2026). En la tarea va todo junto
  // como texto ("08/01/2027 09:00 y 22/01/2027 09:00"), así los operarios lo ven sin actualizar su app.
  let avisosMano = [...String(v.avisoProximo || '').matchAll(/(\d{2})\/(\d{2})\/(\d{4}) (\d{2}:\d{2})/g)]
    .map((m) => ({ f: `${m[3]}-${m[2]}-${m[1]}`, h: m[4] }));
  if (!avisosMano.length) avisosMano = [{ f: '', h: '' }];

  cabecera(t ? 'Editar tarea' : 'Nueva tarea', { antes: `<button type="button" class="btn-icono" id="f-cancelar" title="Cancelar" aria-label="Cancelar">${ico.no}</button>` });
  c.innerHTML = `<div id="tanda"></div>
  <form id="form-tarea" class="formu" novalidate>
    <div class="fila-2">
      <div class="campo"><label for="f-op">Para</label>
        <select id="f-op" required ${tanda.length ? 'disabled' : ''}><option value="">Elegí…</option>${opciones.map((o) =>
          `<option value="${esc(o.id)}" ${o.id === v.operarioId ? 'selected' : ''}>${esc(o.nombre)}</option>`).join('')}</select></div>
      <div class="campo"><label for="f-fecha">Día</label>
        <input type="date" id="f-fecha" min="${hoy()}" value="${esc(v.fecha)}" required ${tanda.length ? 'disabled' : ''}></div>
    </div>
    <div class="campo"><span class="etiqueta">Tipo de tarea</span><div class="segmentos sueltos" id="f-tipo">
      ${Object.entries(TIPOS).map(([k, n]) => `<label><input type="radio" name="tipo" value="${k}" ${v.tipo === k ? 'checked' : ''}>${n}</label>`).join('')}
    </div></div>
    <div class="campo" id="que-box"><span class="etiqueta">¿Qué trabajo es?</span><div class="segmentos sueltos" id="f-que">
      ${HORA_OBLIGATORIA.map((k) => `<label><input type="radio" name="manualQue" value="${k}">${TIPOS[k]}</label>`).join('')}
      <label><input type="radio" name="manualQue" value="OTRA" ${base && base.tipo === 'MANUAL' ? 'checked' : ''}>Otra cosa</label></div>
      <div class="falta" id="que-falta"></div></div>
    <div class="campo" id="titulo-box"><label for="f-titulo">¿Qué hay que hacer?</label>
      <input type="text" id="f-titulo" maxlength="120" placeholder="Ej.: Comprar veneno en el depósito" value="${esc(v.titulo)}"></div>
    <div class="campo" id="campo-cliente"><label for="f-buscar">Cliente <span class="ayuda" data-solo="MANUAL">(opcional)</span></label>
      <div id="cliente-box"></div></div>
    ${v.detalleAviso ? `<div class="campo" data-solo="AVISO"><label for="f-detalle-aviso">Detalles del aviso (cargado antes)</label>
      <textarea id="f-detalle-aviso" class="mayus" maxlength="500">${esc(v.detalleAviso)}</textarea></div>` : ''}
    <div class="campo"><span class="etiqueta">Horario</span>
      <div class="segmentos modo-hora">
        <label><input type="radio" name="modoHora" value="HORA" ${modoHora0 === 'HORA' ? 'checked' : ''}>Horario</label>
        <label><input type="radio" name="modoHora" value="SIN" ${modoHora0 === 'SIN' ? 'checked' : ''}>Sin horario</label>
        <label><input type="radio" name="modoHora" value="RANGO" ${modoHora0 === 'RANGO' ? 'checked' : ''}>Rango horario</label></div>
      <div id="hora-puntual" class="hora-caja ${modoHora0 === 'HORA' ? '' : 'oculto'}">${campoHora('f-hora', v.horario)}</div>
      <div id="hora-rango" class="hora-caja ${modoHora0 === 'RANGO' ? '' : 'oculto'}">
        <div class="rango-fila"><span>Desde</span>${campoHora('f-desde', v.rangoDesde || '')}</div>
        <div class="rango-fila"><span>Hasta</span>${campoHora('f-hasta', v.rangoHasta || '')}</div></div>
      <div class="falta" id="hora-falta"></div></div>
    <div class="campo" data-solo="FUMIGACION DESRATIZACION"><span class="etiqueta">¿Va con planilla de control?</span><div class="segmentos">
      <label><input type="radio" name="planilla" value="NO" ${base && !v.conPlanilla ? 'checked' : ''}>No</label>
      <label><input type="radio" name="planilla" value="SI" ${base && v.conPlanilla ? 'checked' : ''}>Sí, con planilla</label></div>
      <div class="falta" id="planilla-falta"></div>
      <p class="ayuda oculto" id="planilla-previa">Viene marcada porque otras veces fue con planilla. Si esta no va, tocá "No".</p></div>
    <div class="campo" data-no="AVISO"><span class="etiqueta">¿Se cobra?</span><div class="segmentos">
      <label><input type="radio" name="cobra" value="NO" ${base && !v.seCobra ? 'checked' : ''}>No se cobra</label>
      <label><input type="radio" name="cobra" value="SI" ${base && v.seCobra ? 'checked' : ''}>Sí, se cobra</label></div>
      <div class="falta" id="cobra-falta"></div></div>
    <div id="cobro-box" class="fila-2">
      <div class="campo"><label for="f-monto">Monto ($)</label>
        <input type="number" id="f-monto" min="0" step="1" inputmode="numeric" value="${v.monto != null ? esc(v.monto) : ''}"></div>
      <div class="campo"><span class="etiqueta">¿Recibo o factura?</span><div class="segmentos">
        <label><input type="radio" name="comp" value="RECIBO" ${v.comprobante === 'RECIBO' ? 'checked' : ''}>Recibo</label>
        <label><input type="radio" name="comp" value="FACTURA" ${v.comprobante === 'FACTURA' ? 'checked' : ''}>Factura</label></div></div>
    </div>
    <div id="aviso-box">
      <div class="campo"><span class="etiqueta">¿Se deja aviso del mes siguiente?</span><div class="segmentos">
        <label><input type="radio" name="aviso" value="NO" ${v.aviso === 'NO' ? 'checked' : ''}>No</label>
        <label><input type="radio" name="aviso" value="MANO" ${v.aviso === 'MANO' ? 'checked' : ''}>A mano</label>
        <label><input type="radio" name="aviso" value="IMPRESO" ${v.aviso === 'IMPRESO' ? 'checked' : ''}>Impreso</label></div>
        <div class="ayuda" id="aviso-ayuda"></div></div>
      <div id="aviso-mano"></div>
    </div>
    <div class="campo"><label for="f-nota">Nota (opcional)</label>
      <textarea id="f-nota" maxlength="500">${esc(v.nota)}</textarea>
      <p class="ayuda oculto" id="f-nota-guardada">Es la última nota de este cliente para este trabajo. Dejala, cambiala o borrala (si la borrás, no vuelve).</p></div>
    <div class="dato-previo oculto" id="f-obs-prev"></div>
    <div class="barra-guardar">
      ${t ? '' : '<button type="button" class="btn" id="f-agregar">Agregar otra</button>'}
      <button type="submit" class="btn primario" id="btn-guardar">${t ? 'Guardar cambios' : 'Guardar tarea'}</button>
    </div>
  </form>`;

  const form = $('#form-tarea');
  dibujarAvisosMano();
  conectarHoras(form);
  ajustarTextos(form);
  // "Otra tarea" con un trabajo elegido (cliente que no está cargado): se queda en "Otra tarea", pero la tarea
  // ES de ese tipo y tiene todas sus normas (pedido del dueño 22/12/2026).
  const esOtra = () => form.querySelector('input[name=tipo]:checked').value === 'MANUAL';
  const queSel = () => { const r = form.querySelector('input[name=manualQue]:checked'); return r ? r.value : ''; };
  const tipoSel = () => (esOtra() && HORA_OBLIGATORIA.includes(queSel()) ? queSel() : form.querySelector('input[name=tipo]:checked').value);
  const modoHora = () => { const r = form.querySelector('input[name=modoHora]:checked'); return r ? r.value : ''; };
  const cobraRespondido = () => !!form.querySelector('input[name=cobra]:checked');
  const cobra = () => cobraRespondido() && form.querySelector('input[name=cobra]:checked').value === 'SI';
  const tipoCliente = () => (cliente ? cliente.tipo : (manual && catManual) || 'MANUAL');
  const tieneCliente = () => ['CONSORCIO', 'SERVICIO'].includes(tipoCliente());
  const avisoSel = () => form.querySelector('input[name=aviso]:checked').value;
  const esConsorcio = () => tipoCliente() === 'CONSORCIO';
  // A mano: apenas se escribe algo (o si el trabajo necesita cliente) hay que decir qué es.
  const faltaCat = () => !cliente && manual && !catManual && (tipoSel() !== 'MANUAL' || !!(v.nombre.trim() || v.direccion.trim()));

  function dibujarCliente() {
    const box = $('#cliente-box');
    if (cliente) {
      box.innerHTML = `<div class="cliente-elegido"><div><strong>${esc(cliente.nombre)}</strong>
        ${cliente.direccion !== cliente.nombre ? `<br><small>${esc(cliente.direccion)}</small>` : ''}
        <br><small>${cliente.tipo === 'CONSORCIO' ? 'Consorcio' : cliente.tipo === 'SERVICIO' ? 'Servicio' : 'Ni consorcio ni servicio'}${cliente.propio ? ' · cargado a mano antes' : ''}${cliente.importe != null ? ' · ' + esc(plata(cliente.importe)) : ''}${cliente.recibo ? ' · RECIBO' : ''}</small></div>
        <button type="button" class="btn chico" id="cli-cambiar">Cambiar</button></div>`;
      $('#cli-cambiar').onclick = () => { cliente = null; manual = false; ponerNota(); dibujarCliente(); actualizar(); mostrarObsPrevia(); $('#f-buscar').focus(); };
      return;
    }
    if (manual) {
      box.innerHTML = `<input type="text" id="f-direccion" maxlength="120" placeholder="Dirección" value="${esc(v.direccion)}" aria-label="Dirección">
        <input type="text" id="f-nombre" maxlength="120" placeholder="Nombre / razón social (opcional)" value="${esc(v.nombre)}" aria-label="Nombre (opcional)" style="margin-top:.5rem">
        <div class="campo" style="margin:.7rem 0 0"><span class="etiqueta">¿Es consorcio o servicio?</span><div class="segmentos" id="f-cat">
          ${[['CONSORCIO', 'Consorcio'], ['SERVICIO', 'Servicio'], ['MANUAL', 'Ninguno']].map(([k, n]) =>
            `<label><input type="radio" name="catManual" value="${k}" ${catManual === k ? 'checked' : ''}>${n}</label>`).join('')}</div>
          <div class="falta" id="cat-falta"></div></div>
        <button type="button" class="btn chico btn-cambio" id="cli-buscar">Mejor buscarlo en la lista de clientes</button>`;
      $('#cli-buscar').onclick = () => { manual = false; dibujarCliente(); actualizar(); };
      // Al salir del campo se ve cómo queda escrito (mayúscula y "N°").
      const dir = $('#f-direccion'), nom = $('#f-nombre');
      dir.oninput = () => { v.direccion = dir.value; actualizar(); };
      nom.oninput = () => { v.nombre = nom.value; actualizar(); };
      dir.onblur = () => { v.direccion = dir.value = formaDireccion(dir.value); };
      nom.onblur = () => { v.nombre = nom.value = formaNombre(nom.value, dir.value); };
      $$('input[name=catManual]', box).forEach((x) => { x.onchange = () => { catManual = x.value; }; });
      return;
    }
    box.innerHTML = `<div class="buscador"><input type="text" id="f-buscar" autocomplete="off"
        placeholder="Escribí calle, número o nombre…" aria-label="Buscar cliente">
      <div class="sugerencias oculto" id="sug"></div></div>
      <button type="button" class="btn chico btn-cambio" id="cli-manual">No está en la lista: cargarlo a mano</button>
      <button type="button" class="btn chico btn-cambio" id="cli-refrescar">Actualizar clientes (si recién lo agregaste a la hoja)</button>`;
    const inp = $('#f-buscar'), sug = $('#sug');
    $('#cli-refrescar').onclick = async (e) => {
      const b = e.currentTarget; b.disabled = true; b.textContent = 'Leyendo la hoja de clientes (unos 30 segundos)…';
      try {
        const antes = estado.clientes.length;
        const r = await llamar('clientes.refrescar', { soloSiCambio: true });
        await asegurarClientes(); // por si la lectura automática ya los trajo y esta pantalla tenía la lista vieja
        if (r && r.actualizado === false && estado.clientes.length === antes) { aviso('La hoja de clientes no cambió: ya estaba al día', 'ok'); return; }
        const nuevos = estado.clientes.length - antes;
        aviso(nuevos > 0 ? `Clientes actualizados (${nuevos} nuevo${nuevos > 1 ? 's' : ''})` : 'Clientes actualizados', 'ok');
        if (inp.value.trim()) inp.oninput();
      } catch (err) { aviso(err.message, 'error'); } finally {
      b.disabled = false; b.textContent = 'Actualizar clientes (si recién lo agregaste a la hoja)'; }
    };
    let lista = [];
    const elegir = (cl) => {
      cliente = cl; manual = false;
      // Precarga monto y recibo/factura desde la hoja.
      if (cl.importe != null) $('#f-monto').value = cl.importe;
      const comp = form.querySelector(`input[name=comp][value=${cl.recibo ? 'RECIBO' : 'FACTURA'}]`);
      if (comp) comp.checked = true;
      ponerNota();
      planillaDeSiempre(cl);
      dibujarCliente(); actualizar(); mostrarObsPrevia();
    };
    inp.oninput = () => {
      lista = buscarClientes(inp.value);
      if (!lista.length) { sug.innerHTML = inp.value.length >= 2 ? '<div class="sec">Sin resultados — usá "Cargar a mano"</div>' : ''; sug.classList.toggle('oculto', inp.value.length < 2); return; }
      let html = '', sec = '';
      lista.forEach((cl, i) => {
        if (cl.tipo !== sec) { sec = cl.tipo; html += `<div class="sec">${sec === 'CONSORCIO' ? 'Consorcios' : sec === 'SERVICIO' ? 'Servicios' : 'Otros'}</div>`; }
        html += `<button type="button" data-i="${i}"><strong>${esc(cl.nombre)}</strong>${cl.direccion !== cl.nombre ? ' — ' + esc(cl.direccion) : ''}
          <br><small>${cl.importe != null ? esc(plata(cl.importe)) : 'sin importe'}${cl.recibo ? ' · RECIBO' : ''}${cl.propio ? ' · cargado a mano' : ''}</small>${cl.propio ? `<span class="quitar-cli" data-quitar="${i}" title="Quitar de la lista">Quitar</span>` : ''}</button>`;
      });
      sug.innerHTML = html; sug.classList.remove('oculto');
    };
    sug.onclick = async (e) => {
      const q = e.target.closest('[data-quitar]');
      if (q) {
        // Cliente cargado a mano antes (con un error, por ejemplo): se puede sacar de la lista.
        const cl = lista[Number(q.dataset.quitar)];
        if (!(await confirmar('¿Quitar de la lista de clientes?', `"${cl.nombre}" se cargó a mano en una tarea. Las tareas ya cargadas no cambian.`, 'Sí, quitar', 'No'))) return;
        try {
          await llamar('clientes.quitarPropio', { id: cl.id });
          estado.clientes = estado.clientes.filter((x) => x.id !== cl.id);
          localStorage.removeItem('fa.clientes'); estado.clientesVersion = '';
          inp.oninput(); aviso('Quitado de la lista', 'ok');
        } catch (err) { aviso(err.message, 'error'); }
        return;
      }
      const b = e.target.closest('button[data-i]'); if (b) elegir(lista[Number(b.dataset.i)]);
    };
    inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); if (lista[0]) elegir(lista[0]); } };
    $('#cli-manual').onclick = () => {
      manual = true;
      const escrito = inp.value.trim();
      if (escrito) { if (/\d/.test(escrito)) v.direccion = formaDireccion(escrito); else v.nombre = formaNombre(escrito, ''); }
      dibujarCliente(); actualizar();
    };
  }

  /**
   * La última nota de ese cliente en ese tipo de trabajo viene puesta (tarea nueva). Al cambiar de cliente o de trabajo
   * se cambia por la que corresponde, salvo que ya la hayas tocado: lo que escribiste no se pisa.
   */
  let notaDe = !t && pre ? claveNota(cliente, tipoSel()) : '';
  if (notaDe && notaGuardada(notaDe)) form.dataset.notaGuardada = notaGuardada(notaDe); // una de la tanda que se corrige
  function ponerNota() {
    const clave = t ? '' : claveNota(cliente, tipoSel());
    if (t || clave === notaDe) return;
    const campo = $('#f-nota'), puesta = form.dataset.notaGuardada || '';
    notaDe = clave;
    const intacta = !campo.value.trim() || campo.value.trim() === puesta;
    const guardada = intacta ? notaGuardada(clave) : '';
    if (intacta && campo.value !== guardada) { campo.value = guardada; campo.dispatchEvent(new Event('input')); }
    form.dataset.notaGuardada = guardada;
    $('#f-nota-guardada').classList.toggle('oculto', !guardada);
  }

  /** A ese cliente ya le cargaste una tarea de este tipo con planilla: viene marcada "Sí" y la podés cambiar (22/12/2026). */
  function planillaDeSiempre(cl) {
    const puesta = form.dataset.planillaPrevia || form.dataset.planillaAuto;
    if (form.querySelector('input[name=planilla]:checked') && !puesta) return; // ya la contestaste
    const dir = String(cl.direccion || cl.nombre || '').replace(/\s+/g, ' ').trim().toUpperCase();
    const ya = (estado.conPlanilla || {})[tipoSel()];
    const va = !!ya && (ya.has('CLI:' + cl.id) || ya.has('DIR:' + dir));
    delete form.dataset.planillaPrevia; delete form.dataset.planillaAuto;
    form.querySelectorAll('input[name=planilla]').forEach((x) => { x.checked = va && x.value === 'SI'; });
    if (va) form.dataset.planillaPrevia = '1';
    $('#planilla-previa').classList.toggle('oculto', !va);
  }

  function actualizar() {
    const tipo = tipoSel();
    $$('[data-solo]', form).forEach((el) => el.classList.toggle('oculto', !el.dataset.solo.split(' ').includes(tipo)));
    // Otra tarea: primero qué trabajo es; "¿Qué hay que hacer?" solo si es otra cosa.
    const otra = esOtra(), que = queSel();
    $('#que-box').classList.toggle('oculto', !otra);
    $('#titulo-box').classList.toggle('oculto', !otra || que !== 'OTRA');
    $('#campo-cliente').classList.toggle('oculto', otra && !que);
    // Llevar aviso: nunca se cobra, siempre sin horario y sin aviso del mes siguiente.
    // (Las "Llevar aviso" cargadas antes del 16/12/2026 se editan como estaban.)
    const avisoSimple = tipo === 'AVISO' && !(t && t.tipo === 'AVISO');
    $$('[data-no]', form).forEach((el) => el.classList.toggle('oculto', avisoSimple && el.dataset.no.split(' ').includes(tipo)));
    if (avisoSimple) {
      form.querySelector('input[name=cobra][value=NO]').checked = true;
      // Llevar aviso: normalmente sin horario (desde 21/12/2026 se le puede poner horario o rango).
      if (!modoHora()) form.querySelector('input[name=modoHora][value=SIN]').checked = true;
    }
    const modo = modoHora();
    $('#hora-puntual').classList.toggle('oculto', modo !== 'HORA');
    $('#hora-rango').classList.toggle('oculto', modo !== 'RANGO');
    // Fumigación: horario puntual, "Sin horario" o rango, sí o sí. Hasta elegir, no se puede guardar.
    const faltaHora = HORA_OBLIGATORIA.includes(tipo) && !modo;
    $('#hora-falta').textContent = faltaHora ? 'Falta elegir: un horario, "Sin horario" o un rango horario.'
      : modo === 'HORA' && !$('#f-hora').value ? 'Falta elegir la hora.'
      : modo === 'RANGO' && (!$('#f-desde').value || !$('#f-hasta').value) ? 'Falta elegir de qué hora a qué hora.'
      : modo === 'RANGO' && $('#f-desde').value >= $('#f-hasta').value ? 'La hora "hasta" tiene que ser después de "desde".' : '';
    // Consorcio o servicio: "¿Se cobra?" hay que contestarlo sí o sí.
    // Lo mismo en la tarea manual ("Otra tarea").
    const faltaCobra = (tieneCliente() || tipo === 'MANUAL' || (manual && !cliente && !avisoSimple)) && !cobraRespondido();
    // Si se cobra, sin valor no se carga.
    const faltaMonto = cobra() && !(Number($('#f-monto').value) > 0);
    $('#cobra-falta').textContent = faltaCobra ? 'Falta responder: ¿se cobra o no?' : faltaMonto ? 'Falta completar el valor a cobrar.' : '';
    // Otra tarea: hay que decir qué trabajo es.
    const faltaQue = otra && !que;
    $('#que-falta').textContent = faltaQue ? 'Falta responder: ¿qué trabajo es?' : '';
    const sinCat = faltaCat();
    if ($('#cat-falta')) $('#cat-falta').textContent = sinCat ? 'Falta elegir: consorcio, servicio o ninguno de los dos.' : '';
    // Fumigación o desratización de consorcio: "¿Va con planilla?" sí o sí. Las demás arrancan en "No".
    // (el "No" puesto solo se saca si después pasa a ser consorcio, para que pregunte)
    if (esConsorcio() && form.dataset.planillaAuto) { form.querySelectorAll('input[name=planilla]').forEach((x) => { x.checked = false; }); delete form.dataset.planillaAuto; }
    if (CON_PLANILLA.includes(tipo) && !esConsorcio() && !form.querySelector('input[name=planilla]:checked')) {
      form.querySelector('input[name=planilla][value=NO]').checked = true; form.dataset.planillaAuto = '1';
    }
    const faltaPlanilla = CON_PLANILLA.includes(tipo) && esConsorcio() && !form.querySelector('input[name=planilla]:checked');
    $('#planilla-falta').textContent = faltaPlanilla ? 'Falta responder: ¿va con planilla o no?' : '';
    const bloqueado = faltaHora || faltaCobra || faltaMonto || faltaQue || faltaPlanilla || sinCat;
    // Con tanda y el formulario sin empezar: "Guardar" guarda solo las de la tanda.
    const soloTanda = tanda.length && formVacio();
    const n = soloTanda ? tanda.length : tanda.length + 1;
    $('#btn-guardar').disabled = soloTanda ? false : bloqueado;
    $('#btn-guardar').textContent = t ? 'Guardar cambios' : !tanda.length ? 'Guardar tarea' : n === 1 ? 'Guardar 1 tarea' : `Guardar las ${n}`;
    if ($('#f-agregar')) $('#f-agregar').disabled = bloqueado;
    $('#btn-guardar').title = soloTanda ? '' : faltaHora ? 'Falta elegir el horario o "Sin horario"' : faltaCobra ? 'Falta responder si se cobra'
      : faltaMonto ? 'Falta el valor a cobrar' : faltaQue ? 'Falta decir qué trabajo es' : faltaPlanilla ? 'Falta responder si va con planilla' : sinCat ? 'Falta decir si es consorcio, servicio o ninguno' : '';
    $('#cobro-box').classList.toggle('oculto', !cobra());
    const cons = esConsorcio();
    $('#aviso-box').classList.toggle('oculto', !cons || tipo === 'TANQUE' || avisoSimple);
    $('#aviso-mano').classList.toggle('oculto', avisoSel() !== 'MANO');
    $('#aviso-ayuda').textContent = avisoSel() === 'MANO' ? 'El operario lo ve resaltado con la fecha y hora que pongas.'
      : avisoSel() === 'IMPRESO' ? 'El operario lo ve en rojo y resaltado.' : '';
  }

  /** Limpieza de tanque: las observaciones anteriores de ese cliente, apenas se elige (dato aparte). */
  let obsPedida = '';
  async function mostrarObsPrevia() {
    const box = $('#f-obs-prev');
    const clave = cliente && tipoSel() === 'TANQUE' ? cliente.id : '';
    if (!clave) { box.classList.add('oculto'); obsPedida = ''; return; }
    if (clave === obsPedida) return;
    obsPedida = clave;
    try {
      const o = await llamar('obs.ultima', { clienteId: clave, tipo: 'TANQUE' });
      if (obsPedida !== clave) return;
      const dibujar = () => {
        const h = historialObs(o);
        box.innerHTML = h; box.classList.toggle('oculto', !h);
        conectarTachos(box, dibujar);
      };
      dibujar();
    } catch { box.classList.add('oculto'); obsPedida = ''; }
  }
  form.addEventListener('change', (e) => { if (['tipo', 'manualQue'].includes(e.target.name)) mostrarObsPrevia(); });
  mostrarObsPrevia(); // al editar una limpieza (o corregir una de la tanda) ya hay cliente

  // Horario, "Sin horario" y rango se excluyen: se elige uno de los tres.
  ['f-hora', 'f-desde', 'f-hasta'].forEach((id) => $('#' + id).addEventListener('input', actualizar));
  $('#f-monto').addEventListener('input', actualizar);
  form.addEventListener('change', (e) => {
    if (e.target.name === 'modoHora') actualizar();
    if (e.target.name === 'cobra' && cobra()) {
      // Al decir "Sí", precarga monto y comprobante si hay cliente de la hoja.
      if (cliente && cliente.importe != null && !$('#f-monto').value) $('#f-monto').value = cliente.importe;
      if (!form.querySelector('input[name=comp]:checked')) {
        const comp = form.querySelector(`input[name=comp][value=${cliente && cliente.recibo ? 'RECIBO' : 'FACTURA'}]`);
        if (comp) comp.checked = true;
      }
    }
    if (e.target.name === 'planilla') { // lo eligió Darío
      delete form.dataset.planillaAuto; delete form.dataset.planillaPrevia;
      $('#planilla-previa').classList.add('oculto');
    }
    if (e.target.name === 'manualQue' && e.target.value !== 'OTRA') {
      // Lo que ya se había escrito en "¿Qué hay que hacer?" no se pierde: va a la nota.
      const escrito = $('#f-titulo').value.trim();
      if (escrito && !$('#f-nota').value.toUpperCase().includes(escrito.toUpperCase())) {
        $('#f-nota').value = (escrito + ($('#f-nota').value ? ' — ' + $('#f-nota').value : '')).toUpperCase();
        $('#f-nota').dispatchEvent(new Event('input'));
      }
      $('#f-titulo').value = '';
      // El cliente no está cargado: directo a escribir la dirección (si hace falta, está "Mejor buscarlo en la lista").
      if (!cliente && !manual) { manual = true; dibujarCliente(); }
    }
    // Se fue de "Otra tarea" (o eligió "Otra cosa") sin escribir el cliente: vuelve el buscador.
    if (['tipo', 'manualQue'].includes(e.target.name) && manual && !HORA_OBLIGATORIA.includes(esOtra() ? queSel() : '')
      && !v.nombre.trim() && !v.direccion.trim()) { manual = false; catManual = ''; dibujarCliente(); }
    // Cambió el trabajo: la planilla que viene marcada es la de ese tipo de tarea.
    if (['tipo', 'manualQue'].includes(e.target.name) && cliente) { planillaDeSiempre(cliente); ponerNota(); }
    if (e.target.name === 'tipo' && e.target.value === 'COBRAR' && !cobra()) {
      form.querySelector('input[name=cobra][value=SI]').checked = true;
      form.dispatchEvent(new Event('change'));
      if (cliente && cliente.importe != null && !$('#f-monto').value) $('#f-monto').value = cliente.importe;
    }
    actualizar();
  });
  // Escribir en "¿Qué hay que hacer?" o en la nota también cuenta como empezar la siguiente.
  form.addEventListener('input', (e) => { if (['f-titulo', 'f-nota'].includes(e.target.id)) actualizar(); });
  $('#f-cancelar').onclick = async () => {
    if (tanda.length && !(await confirmar('¿Salir sin guardar?',
      `Hay ${tanda.length === 1 ? '1 tarea cargada' : tanda.length + ' tareas cargadas'} en esta tanda que todavía no se guardaron.`, 'Salir', 'Seguir cargando'))) return;
    tanda = [];
    history.back();
  };
  if ($('#f-agregar')) {
    $('#f-agregar').onclick = () => {
      const d = leer();
      if (!d) return;
      tanda.push(d);
      aviso(`Agregada a la tanda (${tanda.length}). Cargá la siguiente.`, 'ok');
      vistaFormulario(null, new URLSearchParams({ fecha: d.fecha, op: d.operarioId }), { seguir: true });
    };
  }
  dibujarTanda();
  dibujarCliente();
  actualizar();

  /** El formulario está como recién abierto (no se empezó a cargar otra tarea). */
  function formVacio() {
    return !t && !cliente && !manual && !$('#f-titulo').value.trim() && !$('#f-nota').value.trim();
  }

  function dibujarTanda() {
    const box = $('#tanda');
    if (!tanda.length) { box.innerHTML = ''; return; }
    box.innerHTML = `<div class="tanda">
      <div class="tanda-tit">Ya cargadas en esta tanda (${tanda.length}) · ${esc(nombreOperario(tanda[0].operarioId))} · ${esc(fechaLinda(tanda[0].fecha))}</div>
      ${tanda.map((d, i) => `<div class="tanda-item"><div><strong>${esc(TIPOS[d.tipo])}</strong>${d.horario || d.rangoDesde ? ' · ' + esc(textoHora(d)) : ''}
        <br><small>${esc(d.titulo || d.nombre || d.direccion)}${d.seCobra ? ' · cobrar ' + esc(plata(d.monto)) : ''}</small></div>
        <button type="button" class="btn chico" data-corregir="${i}">Corregir</button>
        <button type="button" class="btn chico peligro" data-sacar="${i}" aria-label="Sacar de la tanda">${ico.no}</button></div>`).join('')}
      <p class="ayuda">Completá la siguiente abajo, o tocá "Guardar" para cargar todas juntas.</p></div>`;
    $$('[data-sacar]', box).forEach((b) => b.onclick = () => {
      tanda.splice(Number(b.dataset.sacar), 1);
      $('#f-op').disabled = $('#f-fecha').disabled = !!tanda.length;
      dibujarTanda(); actualizar();
    });
    $$('[data-corregir]', box).forEach((b) => b.onclick = async () => {
      if (!formVacio() && !(await confirmar('¿Dejar lo que estás cargando?', 'Lo que completaste abajo se pierde.', 'Sí, corregir la otra', 'No'))) return;
      const elegida = tanda.splice(Number(b.dataset.corregir), 1)[0];
      vistaFormulario(null, params, { seguir: true, pre: elegida });
    });
  }

  /** Los días y horas de los avisos a mano, como están en pantalla. */
  function leerAvisosMano() {
    return avisosMano.map((_, i) => ({ f: $('#f-prox-fecha-' + i).value, h: $('#f-prox-hora-' + i).value }));
  }
  function dibujarAvisosMano() {
    const n = avisosMano.length, caja = $('#aviso-mano');
    caja.innerHTML = avisosMano.map((a, i) => `<div class="fila-2">
        <div class="campo"><label for="f-prox-fecha-${i}">${n > 1 ? `Aviso ${i + 1}: día` : 'Próximo servicio: día'}</label><input type="date" id="f-prox-fecha-${i}" value="${esc(a.f)}"></div>
        <div class="campo"><span class="etiqueta">Hora</span>${campoHora('f-prox-hora-' + i, a.h)}</div>
      </div>`).join('') + `<div class="avisos-btns">
        ${n < AVISOS_MANO_MAX ? '<button type="button" class="btn" id="aviso-mas">+ Agregar otro aviso</button>' : ''}
        ${n > 1 ? `<button type="button" class="btn" id="aviso-menos">Quitar el ${n}</button>` : ''}</div>`;
    conectarHoras(caja);
    if ($('#aviso-mas')) $('#aviso-mas').onclick = () => { avisosMano = [...leerAvisosMano(), { f: '', h: '' }]; dibujarAvisosMano(); };
    if ($('#aviso-menos')) $('#aviso-menos').onclick = () => { avisosMano = leerAvisosMano().slice(0, -1); dibujarAvisosMano(); };
  }

  /** Lee y controla el formulario. Devuelve los datos de la tarea, o nada si falta algo (y lo avisa). */
  function leer() {
    const tipo = tipoSel();
    const d = {
      fecha: $('#f-fecha').value, operarioId: $('#f-op').value, tipo,
      horario: modoHora() === 'HORA' ? $('#f-hora').value : '',
      sinHorario: modoHora() === 'SIN' || (!modoHora() && !HORA_OBLIGATORIA.includes(tipo)),
      rangoDesde: modoHora() === 'RANGO' ? $('#f-desde').value : '',
      rangoHasta: modoHora() === 'RANGO' ? $('#f-hasta').value : '',
      nota: $('#f-nota').value.trim().toUpperCase(),
      // Borró la nota que venía puesta: el próximo mes no vuelve.
      olvidarNota: !!form.dataset.notaGuardada && !$('#f-nota').value.trim(),
      conPlanilla: CON_PLANILLA.includes(tipo) && !!form.querySelector('input[name=planilla][value=SI]:checked'),
      seCobra: cobra(),
      titulo: tipo === 'MANUAL' ? $('#f-titulo').value.trim().toUpperCase() : '',
      detalleAviso: tipo === 'AVISO' && $('#f-detalle-aviso') ? $('#f-detalle-aviso').value.trim().toUpperCase() : '',
    };
    if (cliente) {
      Object.assign(d, { clienteId: cliente.id, clienteTipo: cliente.tipo, nombre: cliente.nombre, direccion: cliente.direccion });
    } else if (manual) {
      const dir = formaDireccion($('#f-direccion').value);
      Object.assign(d, { clienteId: '', clienteTipo: catManual || 'MANUAL', nombre: formaNombre($('#f-nombre').value, $('#f-direccion').value), direccion: dir });
    } else {
      Object.assign(d, { clienteId: '', clienteTipo: 'MANUAL', nombre: '', direccion: '' });
    }
    if (d.seCobra) {
      d.monto = $('#f-monto').value === '' ? null : Number($('#f-monto').value);
      const comp = form.querySelector('input[name=comp]:checked');
      d.comprobante = comp ? comp.value : '';
    } else { d.monto = null; d.comprobante = ''; }
    d.aviso = d.clienteTipo === 'CONSORCIO' && tipo !== 'TANQUE' && !(tipo === 'AVISO' && !(t && t.tipo === 'AVISO')) ? avisoSel() : 'NO';
    d.avisoProximo = '';
    if (d.aviso === 'MANO') {
      const xs = leerAvisosMano(), falta = xs.findIndex((x) => !x.f || !x.h);
      if (falta >= 0) return aviso(xs.length > 1 ? `Falta el día o la hora del aviso ${falta + 1}` : 'Poné día y hora del próximo servicio para el aviso a mano', 'error');
      const claves = xs.map((x) => x.f + ' ' + x.h).sort(); // del más cercano al más lejano
      if (new Set(claves).size < claves.length) return aviso('Hay dos avisos con el mismo día y hora', 'error');
      const textos = claves.map((k) => `${fechaCorta(k.slice(0, 10))} ${k.slice(11)}`);
      d.avisoProximo = textos.length > 1 ? textos.slice(0, -1).join(', ') + ' y ' + textos[textos.length - 1] : textos[0];
    }
    // Controles antes de mandar (el backend también controla).
    if (!d.operarioId) return aviso('Elegí para quién es la tarea', 'error');
    if (!d.fecha || d.fecha < hoy()) return aviso('Elegí un día de hoy en adelante', 'error');
    if (HORA_OBLIGATORIA.includes(tipo) && !modoHora()) return aviso('Falta elegir: un horario, "Sin horario" o un rango horario', 'error');
    if (modoHora() === 'HORA' && !d.horario) return aviso('Falta elegir la hora', 'error');
    if (modoHora() === 'RANGO' && (!d.rangoDesde || !d.rangoHasta)) return aviso('Falta elegir de qué hora a qué hora', 'error');
    if (modoHora() === 'RANGO' && d.rangoDesde >= d.rangoHasta) return aviso('La hora "hasta" tiene que ser después de "desde"', 'error');
    if (faltaCat()) return aviso('Falta elegir si es consorcio, servicio o ninguno', 'error');
    if ((['CONSORCIO', 'SERVICIO'].includes(d.clienteTipo) || tipo === 'MANUAL' || (manual && !cliente && tipo !== 'AVISO')) && !cobraRespondido()) return aviso('Falta responder si se cobra', 'error');
    if (d.seCobra && !(d.monto > 0)) return aviso('Falta completar el valor a cobrar', 'error');
    if (tipo === 'MANUAL' && !d.titulo) return aviso('Escribí qué hay que hacer', 'error');
    if (esOtra() && !queSel()) return aviso('Falta decir qué trabajo es', 'error');
    if (tipo !== 'MANUAL' && !cliente && manual && !d.direccion) return aviso('Escribí la dirección', 'error');
    if (tipo !== 'MANUAL' && !d.nombre && !d.direccion) return aviso('Elegí un cliente o cargalo a mano', 'error');
    if (d.seCobra && (d.monto == null || isNaN(d.monto))) return aviso('Poné el monto a cobrar', 'error');
    if (d.seCobra && !d.comprobante) return aviso('Elegí recibo o factura', 'error');
    return d;
  }

  form.onsubmit = async (e) => {
    e.preventDefault();
    if (!t && tanda.length) {
      // Tanda: se guardan todas juntas (más la del formulario, si se empezó a cargar).
      let lista = tanda.slice();
      if (!formVacio()) {
        const d = leer();
        if (!d) return;
        lista.push(d);
      }
      tanda = [];
      return guardarTanda(lista);
    }
    const d = leer();
    if (!d) return;
    // La tarea se ve al instante y se manda por detrás (envios.js).
    const id = t ? t.id : crypto.randomUUID();
    estado.diaElegido = d.fecha; estado.misDia = d.fecha;
    const dd = deIso(d.fecha); estado.mesVisto = new Date(dd.getFullYear(), dd.getMonth(), 1, 12);
    guardarTarea(id, d, t);
    aviso(t ? 'Cambios guardados' : 'Tarea guardada', 'ok');
    location.hash = d.operarioId === DUENO ? '#/mis' : '#/agenda';
  };
}

/** Notas por cliente y tipo de trabajo ("Otra cosa" no entra). Las mismas claves que el servidor (recordarNotaCliente_). */
const claveNota = (cl, tipo) => (cl && cl.id && tipo !== 'MANUAL' ? 'CLI:' + cl.id + '|' + tipo : '');
const notaGuardada = (clave) => (clave && (estado.notasClientes || {})[clave]) || '';
/** Lo recién escrito ya vale para la próxima tarea, sin esperar a que el servidor mande las notas de nuevo. */
function anotarNota(d, t) {
  const clave = claveNota({ id: d.clienteId }, d.tipo), notas = estado.notasClientes || (estado.notasClientes = {});
  if (!clave) return;
  const igual = t && t.nota === d.nota && t.tipo === d.tipo && t.clienteId === d.clienteId;
  if (d.nota) { if (!igual) notas[clave] = d.nota; } else if (t ? t.nota && notas[clave] === t.nota : d.olvidarNota) delete notas[clave];
}

/** t = la tarea que se edita (sin t, es nueva). */
function guardarTarea(id, d, t = null) {
  anotarNota(d, t);
  encolar({
    accion: t ? 'tareas.editar' : 'tareas.crear',
    datos: t ? { id, cambios: d } : { id, ...d },
    cambios: [{ id, nueva: { ...(t || {}), ...d, id, estado: t ? t.estado : 'PENDIENTE' }, antes: t }],
    textoError: t ? 'No se pudieron guardar los cambios' : 'No se pudo guardar la tarea',
    rotulo: `${d.titulo || d.nombre || d.direccion || ''} — ${fechaCorta(d.fecha)}`,
  });
}

/** Tanda de tareas nuevas: se ven todas al instante y se mandan una por una por detrás. */
function guardarTanda(lista) {
  const primera = lista[0];
  estado.diaElegido = primera.fecha; estado.misDia = primera.fecha;
  const dd = deIso(primera.fecha); estado.mesVisto = new Date(dd.getFullYear(), dd.getMonth(), 1, 12);
  lista.forEach((d) => guardarTarea(crypto.randomUUID(), d));
  aviso(lista.length === 1 ? 'Tarea guardada' : `Se guardaron las ${lista.length} tareas`, 'ok');
  location.hash = primera.operarioId === DUENO ? '#/mis' : '#/agenda';
}

/** Redibuja la lista que está en pantalla con lo guardado y lo que falta mandar, sin pedir nada. */
function redibujarLocal() {
  const c = $('#contenido'), v = c.dataset.vista;
  if (v === 'agenda' && estado.mesVisto && $('#lista-dia')) {
    const { inicioGrilla, datos } = rangoMes(estado.mesVisto), r = memoria('tareas.listar', datos);
    if (!r) return vistaAgenda();
    estado.tareasMes = r.tareas;
    dibujarGrilla(inicioGrilla, estado.mesVisto.getMonth());
    dibujarDia();
  } else if (v === 'mis') {
    const r = memoria('tareas.listar', datosMis());
    if (!r) return vistaMisTrabajos();
    dibujarMisTrabajos(c, r.tareas);
  } else if (v === 'cobros') {
    const r = memoria('tareas.pendientesDePago');
    if (r) dibujarCobros(c, r);
  }
}
/** Trae la lista por detrás y redibuja solo si cambió algo. */
async function refrescarLista() {
  const v = $('#contenido').dataset.vista, turno = estado.turno;
  const datos = v === 'agenda' && estado.mesVisto ? rangoMes(estado.mesVisto).datos : v === 'mis' ? datosMis() : null;
  if (!datos) return;
  const antes = memoria('tareas.listar', datos);
  try {
    const r = await llamarYGuardar('tareas.listar', datos);
    notarPrevias(r);
    if (turno === estado.turno && !(antes && mismo(antes.tareas, r.tareas) && mismo(antes.obsPrevias, r.obsPrevias))) redibujarLocal();
  } catch { /* sin señal: queda lo que ya se ve */ }
}

/** Vuelve a dibujar la agenda o Mis trabajos (si es lo que está en pantalla) con lo guardado. */
function redibujarListas() {
  const v = $('#contenido').dataset.vista;
  if (v === 'agenda') vistaAgenda();
  else if (v === 'mis') vistaMisTrabajos();
}

// ---------- Operarios ----------

async function vistaOperarios() {
  const c = $('#contenido');
  const turno = ++estado.turno;
  const saltar = saltarMemoria();
  const sesPrevias = memoria('sesiones.listar');
  cabecera('Operarios');
  // La última versión publicada de la app de operarios (para "Al día" / "Desactualizada").
  if (!infoUltima) traerUltimaVersionOperarios().then((u) => { if (u && turno === estado.turno) { infoUltima = u; dibujarOperarios(c, memoria('sesiones.listar') || []); } });
  // Al instante con lo que ya se sabe; inicio y sesiones se piden a la vez por detrás.
  if (!saltar && estado.operarios.length && sesPrevias) dibujarOperarios(c, sesPrevias);
  else if (!(saltar && c.dataset.vista === 'operarios')) { c.dataset.vista = ''; c.innerHTML = '<p class="vacio">Cargando…</p>'; }
  const antes = JSON.stringify([estado.operarios, estado.solicitudes, sesPrevias]);
  let sesiones = sesPrevias || [];
  cargando(true);
  await Promise.all([
    refrescarInicio(),
    llamarYGuardar('sesiones.listar').then((r) => { sesiones = r; }).catch(() => {}),
  ]);
  cargando(false);
  if (turno !== estado.turno) return;
  if (c.dataset.vista === 'operarios' && JSON.stringify([estado.operarios, estado.solicitudes, sesiones]) === antes) return;
  dibujarOperarios(c, sesiones);
}

function velocidadTexto() {
  const t = tiemposServidor();
  if (!t) return '';
  const s = (ms) => (ms / 1000).toFixed(1).replace('.', ',') + ' s';
  return ` · Servidor en este equipo: ${s(t.promedio)} promedio, ${s(t.maximo)} el más lento (últimos ${t.cantidad})`;
}

function dibujarOperarios(c, sesiones) {
  c.dataset.vista = 'operarios';
  const yo = sesionGuardada() || {};
  cabecera('Operarios');
  let html = '';
  estado.solicitudes.forEach((s) => {
    const op = estado.operarios.find((o) => o.id === s.operarioId);
    html += `<div class="caja solicitud"><strong>Nuevo celular (${esc(s.modelo)}) quiere entrar como ${esc(s.operarioNombre)}</strong>
      <div class="ayuda">Pedido: ${esc(fechaCorta(s.solicitadoEn.substring(0, 10)))} ${esc(horaDe(s.solicitadoEn))}
      ${op && op.dispositivoEstado === 'AUTORIZADO' ? ' · Si lo autorizás, se desactiva el celular anterior (' + esc(op.modelo) + ').' : ''}</div>
      <div class="par"><button type="button" class="btn" data-sol="${esc(s.id)}" data-ok="0">Rechazar</button>
      <button type="button" class="btn primario" data-sol="${esc(s.id)}" data-ok="1">Autorizar</button></div></div>`;
  });
  html += '<div class="caja">' + estado.operarios.map((o) => {
    const est = { AUTORIZADO: 'Celular autorizado', SIN_CELULAR: 'Sin celular todavía', DESACTIVADO: 'Celular desactivado', PENDIENTE: 'Esperando autorización' }[o.dispositivoEstado] || o.dispositivoEstado;
    const dia = o.ultimaSync ? o.ultimaSync.substring(0, 10) : '';
    const sync = dia ? `Sincronizó ${dia === hoy() ? 'hoy' : dia === sumarDias(hoy(), -1) ? 'ayer' : 'el ' + esc(fechaCorta(dia))} ${esc(horaDe(o.ultimaSync))}` : 'Todavía no sincronizó';
    const autorizado = o.dispositivoEstado === 'AUTORIZADO';
    const alDia = autorizado ? versionCorta(o) : '';
    return `<details class="op ${o.habilitado ? '' : 'inhabilitado'}"><summary><span class="letra">${esc(o.nombre.charAt(0).toUpperCase())}</span>
      <div><strong>${esc(o.nombre)}${o.habilitado ? '' : ' (inhabilitado)'}</strong>${autorizado ? sync : esc(est)}${alDia ? '<br>' + alDia : ''}</div>${ico.abrir}</summary>
      <div class="op-mas">Celular: ${esc(o.modelo || '—')} · ${esc(est)}${autorizado ? '' : '<br>' + sync}
        ${autorizado ? `<br>${lineaVersionOperario(o)}` : ''}
        <div class="par"><button type="button" class="btn" data-ren="${esc(o.id)}">Editar nombre</button>
        <button type="button" class="btn ${o.habilitado ? 'peligro' : ''}" data-hab="${esc(o.id)}">${o.habilitado ? 'Inhabilitar' : 'Habilitar'}</button></div></div></details>`;
  }).join('') + '</div><div class="agregar"><button type="button" class="btn" id="op-nuevo">Agregar operario</button></div>';
  html += `<h2 class="sub">Equipos con tu sesión abierta</h2><div class="caja">${sesiones.map((s) =>
    `<div class="ses"><div><strong>${esc(s.equipo)}</strong>${s.id === yo.sesionId ? ' (este equipo)' : ''}${s.esCasa ? ' · PC de casa' : ''}
      <br><small>Último uso: ${esc(fechaCorta(s.ultimoUso.substring(0, 10)) + ' ' + horaDe(s.ultimoUso))}</small></div>
      <button type="button" class="btn chico peligro" data-ses="${esc(s.id)}">${s.id === yo.sesionId ? 'Salir' : 'Cerrar sesión'}</button></div>`).join('') || '<p class="vacio">—</p>'}</div>
    <div class="margen"><label class="check" style="margin-top:.6rem"><input type="checkbox" id="es-casa" ${yo.esCasa ? 'checked' : ''}> Este equipo es la PC de casa (ahí aparecen los pedidos para el Excel)</label>
    <p class="ayuda">Versión de la app: publicada el ${esc(CONFIG.version)}${velocidadTexto()}</p></div>`;
  c.innerHTML = html;

  $$('button[data-sol]', c).forEach((b) => b.onclick = async () => {
    const s = estado.solicitudes.find((x) => x.id === b.dataset.sol);
    const ok = b.dataset.ok === '1';
    if (!(await confirmar(ok ? `¿Autorizar el ${s.modelo} como ${s.operarioNombre}?` : `¿Rechazar el ${s.modelo}?`, '', ok ? 'Autorizar' : 'Rechazar', 'Cancelar'))) return;
    ejecutar(() => llamar('dispositivos.resolver', { id: s.id, autorizar: ok }), ok ? 'Celular autorizado' : 'Celular rechazado', vistaOperarios);
  });
  // Operario nuevo (si sumás personal): después entra desde su celular eligiendo su nombre y lo autorizás acá.
  $('#op-nuevo', c).onclick = async () => {
    const nombre = await dialogo({
      titulo: 'Agregar operario',
      html: `<input type="text" id="op-nombre" maxlength="40" placeholder="Nombre (como lo van a ver)" aria-label="Nombre del operario nuevo">
        <p class="ayuda">Después, en su celular, instala la app, elige su nombre y vos lo autorizás acá.</p>`,
      volver: true,
      botones: [{
        texto: 'Agregar', clase: 'primario', validar: (d) => {
          const v = $('#op-nombre', d).value.trim().replace(/\s+/g, ' ');
          if (!v) { aviso('Escribí el nombre', 'error'); return false; }
          if (estado.operarios.some((o) => o.nombre.toUpperCase() === v.toUpperCase())) { aviso('Ya hay un operario con ese nombre', 'error'); return false; }
          return v;
        },
      }],
    });
    if (!nombre) return;
    ejecutar(() => llamar('operarios.crear', { nombre }), `${nombre} agregado`, vistaOperarios);
  };
  $$('button[data-ren]', c).forEach((b) => b.onclick = async () => {
    const o = estado.operarios.find((x) => x.id === b.dataset.ren);
    const nuevo = await dialogo({
      titulo: 'Editar nombre',
      html: `<input type="text" id="nuevo-nombre" maxlength="40" value="${esc(o.nombre)}" aria-label="Nombre nuevo">
        <p class="ayuda">Lo ya guardado queda con el nombre viejo. El celular sigue siendo el mismo.</p>`,
      botones: [{ texto: 'Cancelar', valor: null }, {
        texto: 'Guardar', clase: 'primario', validar: (d) => {
          const v = $('#nuevo-nombre', d).value.trim();
          if (!v) { aviso('Escribí el nombre', 'error'); return false; }
          return v;
        },
      }],
    });
    if (!nuevo || nuevo === o.nombre) return;
    if (!(await confirmar(`¿Cambiar ${o.nombre} por ${nuevo}?`, '', 'Sí, cambiar', 'No'))) return;
    ejecutar(() => llamar('operarios.renombrar', { id: o.id, nombre: nuevo }), 'Nombre cambiado', vistaOperarios);
  });
  $$('button[data-hab]', c).forEach((b) => b.onclick = async () => {
    const o = estado.operarios.find((x) => x.id === b.dataset.hab);
    const hab = !o.habilitado;
    const texto = hab ? 'Va a poder volver a usar la app.'
      : 'En la próxima conexión se borran las tareas de su celular y no va a poder usar la app. El historial en Drive no se toca.';
    if (!(await confirmar(`¿${hab ? 'Habilitar' : 'Inhabilitar'} a ${o.nombre}?`, texto, hab ? 'Habilitar' : 'Inhabilitar', 'Cancelar'))) return;
    ejecutar(() => llamar('operarios.habilitar', { id: o.id, habilitado: hab }), hab ? 'Operario habilitado' : 'Operario inhabilitado', vistaOperarios);
  });
  $$('button[data-ses]', c).forEach((b) => b.onclick = async () => {
    const esEste = b.dataset.ses === yo.sesionId;
    if (!(await confirmar(esEste ? '¿Salir de la cuenta en este equipo?' : '¿Cerrar la sesión en ese equipo?',
      esEste ? 'Vas a tener que entrar de nuevo con Google.' : 'Ese equipo va a tener que entrar de nuevo con Google.', 'Sí', 'No'))) return;
    try {
      await llamar('sesiones.revocar', { id: b.dataset.ses });
      if (esEste) return cerrarSesionLocal();
      aviso('Sesión cerrada en ese equipo', 'ok'); vistaOperarios();
    } catch (e) { aviso(e.message, 'error'); }
  });
  $('#es-casa').onchange = async (e) => {
    try {
      const r = await llamar('sesion.marcarCasa', { esCasa: e.target.checked });
      const s = sesionGuardada(); s.esCasa = r.esCasa; guardarSesion(s);
      aviso(r.esCasa ? 'Listo: esta es la PC de casa' : 'Listo', 'ok');
    } catch (err) { aviso(err.message, 'error'); e.target.checked = !e.target.checked; }
  };
}

// ---------- Pendientes de pago ----------

async function vistaCobros() {
  const c = $('#contenido');
  const turno = ++estado.turno;
  const saltar = saltarMemoria();
  cabecera('Pendientes de pago');
  const previo = saltar ? null : memoria('tareas.pendientesDePago');
  if (previo) dibujarCobros(c, previo);
  else if (!(saltar && c.dataset.vista === 'cobros')) { c.dataset.vista = ''; c.innerHTML = '<p class="vacio">Cargando…</p>'; }
  try {
    cargando(true);
    const lista = await llamarYGuardar('tareas.pendientesDePago');
    if (turno !== estado.turno || (previo && mismo(previo, lista))) return;
    dibujarCobros(c, lista);
  } catch (e) {
    if (turno === estado.turno && !previo) c.innerHTML = `<p class="vacio">${esc(e.message)}</p>`;
  } finally { cargando(false); }
}

function dibujarCobros(c, lista) {
  c.dataset.vista = 'cobros';
  lista = lista.slice();
  lista.sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
  const total = lista.reduce((s, t) => s + (Number(t.monto) || 0), 0);
  cabecera('Pendientes de pago');
  let html = '';
  if (!lista.length) html += '<p class="vacio">No hay nada pendiente de cobro.</p>';
  else {
    html += `<div class="res-num"><b>${esc(plata(total))}</b><div>${lista.length === 1 ? '1 trabajo sin cobrar' : lista.length + ' trabajos sin cobrar'}</div></div>
      <div class="caja">${lista.map((t) => `<article class="pg"><div class="pg-1"><span class="dir">${esc(t.nombre || t.direccion || t.titulo)}</span><b>${esc(plata(t.monto))}</b></div>
        <div class="pg-2"><span>${t.nombre && t.direccion && t.direccion !== t.nombre ? esc(t.direccion) + '<br>' : ''}${esc(diaCorto(t.fecha))}/${esc(t.fecha.slice(5, 7))} · ${esc(nombreOperario(t.operarioId))} · ${t.comprobante === 'RECIBO' ? 'Recibo' : 'Factura'}</span>
        <button type="button" class="btn chico" data-cob="${esc(t.id)}">Marcar cobrado</button></div></article>`).join('')}</div>`;
  }
  c.innerHTML = html;
  $$('button[data-cob]', c).forEach((b) => b.onclick = async () => {
    const t = lista.find((x) => x.id === b.dataset.cob);
    if (!(await confirmar(`¿Marcar cobrado ${plata(t.monto)}?`, t.nombre || t.direccion, 'Sí, cobrado', 'No'))) return;
    // Al instante: sale de la lista y se manda por detrás.
    encolar({
      accion: 'tareas.confirmarCobro', datos: { id: t.id }, textoError: 'No se pudo marcar como cobrado',
      rotulo: `${t.nombre || t.direccion || t.titulo || ''} — ${plata(t.monto)}`,
      cambios: [{ id: t.id, nueva: { ...t, cobroConfirmado: true }, antes: t }],
    });
    aviso('Marcado como cobrado', 'ok');
    dibujarCobros(c, conPendientes('tareas.pendientesDePago', {}, lista));
  });
}

// ---------- Resumen del día ----------

const DIAS_RESUMEN = 30;

async function traerNotificaciones() {
  const previo = memoria('notificaciones.listar');
  try { return await llamarYGuardar('notificaciones.listar'); } catch { return previo || []; }
}

/** El resumen sin leer más viejo (el que acaba de avisar); si no hay ninguno sin leer, el de hoy. */
function fechaDelResumen(ns) {
  const sinLeer = ns.filter((x) => !x.leida);
  return sinLeer.length ? sinLeer[sinLeer.length - 1].fecha : hoy();
}

// ---------- Versión de la app de cada operario ----------
// La última publicada sale del mismo archivo que consultan los celulares para actualizarse.
let ultimaOperarios = null;
function traerUltimaVersionOperarios() {
  if (!ultimaOperarios) {
    ultimaOperarios = fetch('https://fumigadora-ariz.github.io/operarios/version.json?t=' + Date.now(), { cache: 'no-store' })
      .then((r) => r.json()).catch(() => { ultimaOperarios = null; return null; });
  }
  return ultimaOperarios;
}
const compararVer = (a, b) => {
  const x = String(a || '0').split('.').map(Number), y = String(b || '0').split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; }
  return 0;
};
let infoUltima = null;
/** Para el renglón del operario: "App al día" o qué le falta. */
function versionCorta(o) {
  const u = infoUltima;
  if (!u || !u.web) return '';
  if (o.versionApp && u.apk && o.versionApk && compararVer(o.versionApk, u.apk.version) < 0) return '<span class="ver-mal">Le falta instalar la app nueva</span>';
  return !o.versionApp || compararVer(o.versionApp, u.web.version) < 0 ? '<span class="ver-mal">Le falta actualizar la app</span>' : '<span class="ver-ok">App al día</span>';
}
function lineaVersionOperario(o) {
  const u = infoUltima;
  if (!o.versionApp) {
    return `Versión: anterior a 1.0.23${u ? ' · <span class="ver-mal">Desactualizada</span>' : ''}`;
  }
  // Dos números distintos: las pantallas (se bajan solas con wifi) y el APK (hay que instalarlo).
  const txt = `Pantallas ${esc(o.versionApp)}${o.versionApk ? ` · APK ${esc(o.versionApk)}` : ''}`;
  if (!u || !u.web) return txt;
  const faltas = [];
  if (compararVer(o.versionApp, u.web.version) < 0) faltas.push(`Faltan las pantallas nuevas (${esc(u.web.version)}): se bajan solas con wifi`);
  if (u.apk && o.versionApk && compararVer(o.versionApk, u.apk.version) < 0) faltas.push(`Falta instalar el APK ${esc(u.apk.version)}`);
  if (!faltas.length) return `${txt} · <span class="ver-ok">Al día</span>`;
  return `${txt}${faltas.map((f) => `<br><span class="ver-mal">${f}</span>`).join('')}`;
}

async function vistaResumen(fecha) {
  const c = $('#contenido');
  if (c.dataset.vista !== 'resumen') cabecera('Resumen');
  const turno = ++estado.turno;
  if (!fecha) {
    // Sin fecha (pestaña Resumen o tocar la notificación): el resumen sin leer más viejo
    // (el que acaba de avisar); si no hay ninguno sin leer, el día de hoy.
    // Con lo guardado se decide al instante; las notificaciones se actualizan atrás.
    const guardadas = memoria('notificaciones.listar');
    if (guardadas) traerNotificaciones();
    const ns = guardadas || await traerNotificaciones();
    if (turno !== estado.turno) return;
    fecha = fechaDelResumen(ns);
  }
  const previo = memoria('resumen.dia', { fecha });
  if (previo) dibujarResumen(c, previo);
  else { c.dataset.vista = ''; c.innerHTML = '<p class="vacio">Cargando…</p>'; }
  try {
    cargando(true);
    const r = await llamarYGuardar('resumen.dia', { fecha });
    if (turno !== estado.turno) return;
    if (!previo || !mismo(previo, r)) dibujarResumen(c, r);
    // Si ese resumen estaba sin leer en la campanita, queda leído.
    const n = r.notificacion;
    if (n && n.enviadaEn && !n.leida) {
      llamar('notificaciones.leer', { ids: [n.id] }).then(() => { traerNotificaciones(); refrescarInicio(); }).catch(() => {});
    }
  } catch (e) {
    if (turno === estado.turno && !previo) c.innerHTML = `<p class="vacio">${esc(e.message)}</p>`;
  } finally { cargando(false); }
}

function dibujarResumen(c, r) {
  c.dataset.vista = 'resumen';
  const fecha = r.fecha, min = sumarDias(hoy(), -DIAS_RESUMEN), max = hoy();
  const tareas = r.tareas.slice().sort((a, b) => ((a.horario || a.rangoDesde || '99:99') < (b.horario || b.rangoDesde || '99:99') ? -1 : 1));
  const hechas = tareas.filter((t) => t.estado === 'HECHA');
  const cobrado = hechas.filter((t) => t.seCobra && t.abono === 'SI').reduce((s, t) => s + (Number(t.monto) || 0), 0);
  const noCobrado = hechas.filter((t) => t.seCobra && t.abono === 'NO').reduce((s, t) => s + (Number(t.monto) || 0), 0);
  const noHechas = tareas.filter((t) => t.estado === 'PENDIENTE' && t.fecha < hoy()).length;
  const pasadas = tareas.filter((t) => t.estado === 'PASADA').length;

  cabecera(esc((fecha === hoy() ? 'Hoy, ' + diaCorto(fecha).toLowerCase() : diaCorto(fecha) + '/' + fecha.slice(5, 7))), { acciones:
    `<button type="button" class="btn-icono" data-dia="-1" ${fecha <= min ? 'disabled' : ''} aria-label="Día anterior">${ico.atras}</button>
     <button type="button" class="btn-icono" data-dia="1" ${fecha >= max ? 'disabled' : ''} aria-label="Día siguiente">${ico.abrir}</button>
     <span class="btn-icono dia-cal" title="Elegir fecha">${ico.calendario}<input type="date" id="res-fecha" value="${fecha}" min="${min}" max="${max}" aria-label="Elegir fecha"></span>` });
  let html = '';
  if (r.actualizado) html += '<p class="res-actualizado">Actualizado: algún operario sincronizó después del aviso de las 7:00.</p>';
  if (!tareas.length) {
    html += '<p class="vacio">No hubo tareas este día.</p>';
  } else {
    html += `<div class="res-num"><b>${hechas.length}</b>de ${tareas.length} ${tareas.length === 1 ? 'tarea hecha' : 'tareas hechas'}</div>
      <div class="avance ancho"><i style="width:${Math.round(100 * hechas.length / tareas.length)}%"></i></div>
      <div class="res-mas">
      ${noHechas ? `<button type="button" class="mal-txt" data-ir="r-es-sinhacer">${noHechas} sin hacer${ico.abrir}</button>` : ''}
      ${pasadas ? `<button type="button" data-ir="r-es-pasada">${pasadas} ${pasadas === 1 ? 'pasada' : 'pasadas'}${ico.abrir}</button>` : ''}
      ${cobrado ? `<span>Cobrado <strong>${esc(plata(cobrado))}</strong></span>` : ''}
      ${noCobrado ? `<span class="mal-txt">Sin cobrar <strong>${esc(plata(noCobrado))}</strong></span>` : ''}</div>`;
    const grupos = {};
    tareas.forEach((t) => { (grupos[t.operarioId] = grupos[t.operarioId] || []).push(t); });
    const orden = [...estado.operarios.map((o) => o.id), DUENO, ...Object.keys(grupos)].filter((id, i, a) => grupos[id] && a.indexOf(id) === i);
    orden.forEach((id) => {
      html += bloqueOperario(id, grupos[id], grupos[id].map((t) => tarjetaTarea(t, { soloVer: true, abierta: estado.abiertas.resumen,
        clase: t.estado === 'PASADA' ? 'r-es-pasada' : t.estado === 'PENDIENTE' && t.fecha < hoy() ? 'r-es-sinhacer' : '' })).join(''));
    });
  }
  html += '<div id="aviso-celular" class="res-celular"></div>';
  c.innerHTML = html;
  conectarAbrir(c, 'resumen');
  // "1 pasada" / "2 sin hacer": lleva a esas tareas y las resalta.
  $$('button[data-ir]', c).forEach((b) => b.onclick = () => {
    const els = $$('.' + b.dataset.ir, c);
    if (!els.length) return;
    els[0].scrollIntoView({ block: 'center', behavior: 'smooth' });
    els.forEach((el) => {
      el.classList.toggle('movida', false);
      void el.offsetWidth;
      el.classList.toggle('movida', true);
      setTimeout(() => el.classList.toggle('movida', false), 2500);
    });
  });
  const ir = (f) => { if (f >= min && f <= max) location.hash = '#/resumen/' + f; };
  $$('#cab-acc button[data-dia]').forEach((b) => b.onclick = () => ir(sumarDias(fecha, Number(b.dataset.dia))));
  $('#res-fecha').onclick = (e) => { try { e.target.showPicker(); } catch { /* lo abre el navegador */ } };
  $('#res-fecha').onchange = (e) => { if (e.target.value) ir(e.target.value); };
  prepararAvisoCelular($('#aviso-celular', c));
}

// ---------- Aviso de las 7:00 en el celular (Web Push) ----------

const ES_CELULAR = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);

function claveABytes(b64) {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4));
  return Uint8Array.from(s, (ch) => ch.charCodeAt(0));
}

async function prepararAvisoCelular(el) {
  if (!el) return;
  if (!ES_CELULAR) {
    el.innerHTML = '<p class="ayuda">El aviso de las 7:00 con el resumen llega solo a tu celular (en la PC se ve acá y en la campanita).</p>';
    return;
  }
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window) || ES_LOCAL) {
    el.innerHTML = '<p class="ayuda">Este navegador no puede recibir el aviso de las 7:00. Abrí la app instalada en el celular.</p>';
    return;
  }
  let cfg, sub;
  try {
    cfg = await llamar('push.config');
    const reg = await navigator.serviceWorker.ready;
    sub = await reg.pushManager.getSubscription();
  } catch { el.innerHTML = ''; return; }
  const activo = sub && cfg.registrado && cfg.registrado.endpoint === sub.endpoint && Notification.permission === 'granted';
  if (activo) {
    el.innerHTML = `<p class="ayuda">Este celular recibe el aviso del resumen a las 7:00 (lunes a viernes, menos feriados).</p>
      <button type="button" class="btn chico" id="push-probar">Probar el aviso ahora</button>`;
    $('#push-probar', el).onclick = async () => {
      try {
        const r = await llamar('push.probar');
        aviso(r.ok ? 'Listo: en unos segundos te llega el aviso' : 'No se pudo mandar el aviso (código ' + r.codigo + ')', r.ok ? 'ok' : 'error');
      } catch (e) { aviso(e.message, 'error'); }
    };
    return;
  }
  const otro = cfg.registrado && (!sub || cfg.registrado.endpoint !== sub.endpoint);
  el.innerHTML = `<p class="ayuda">${otro ? `Hoy el aviso llega a otro equipo (${esc(cfg.registrado.equipo || '?')}). ` : ''}Activalo para que te llegue
      la notificación "Resumen del día" a las 7:00 en este celular, aunque la app esté cerrada.</p>
    <button type="button" class="btn primario" id="push-activar">Recibir el aviso de las 7:00 en este celular</button>`;
  $('#push-activar', el).onclick = async () => {
    try {
      const permiso = await Notification.requestPermission();
      if (permiso !== 'granted') { aviso('Sin permiso de notificaciones no puede llegar el aviso. Activalo en los ajustes del celular.', 'error'); return; }
      const reg = await navigator.serviceWorker.ready;
      const viejo = await reg.pushManager.getSubscription();
      if (viejo) await viejo.unsubscribe();
      const nuevo = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: claveABytes(cfg.clavePublica) });
      await llamar('push.registrar', { suscripcion: nuevo.toJSON() });
      aviso('Listo: el aviso de las 7:00 va a llegar a este celular', 'ok');
      prepararAvisoCelular(el);
    } catch (e) { aviso('No se pudo activar: ' + e.message, 'error'); }
  };
}

// ---------- Campanita ----------

async function abrirCampanita() {
  cargando(true);
  const ns = await traerNotificaciones();
  cargando(false);
  const botones = ns.slice(0, 15).map((n) => ({
    texto: `${n.leida ? '' : '● '}Resumen del ${fechaLinda(n.fecha).replace(/^(Hoy|Mañana), /, '').toLowerCase()}`,
    valor: n.fecha, clase: 'item-notif' + (n.leida ? '' : ' sin-leer'),
  }));
  const sinLeer = ns.filter((n) => !n.leida).length;
  if (sinLeer) botones.push({ texto: 'Marcar todas como leídas', valor: '__todas', clase: 'item-notif chico-texto' });
  const r = await dialogo({
    titulo: 'Notificaciones',
    html: ns.length ? '<p class="ayuda">Tocá una para ver el resumen de ese día.</p>'
      : '<p class="ayuda">Todavía no hay notificaciones. Cada día hábil a las 7:00 llega el resumen del día anterior.</p>',
    botones: botones.length ? botones : [{ texto: 'Cerrar', valor: null }],
    volver: botones.length > 0 ? 'Cerrar' : false,
  });
  if (r === '__todas') {
    try { await llamar('notificaciones.leer', {}); await traerNotificaciones(); refrescarInicio(); aviso('Listo', 'ok'); } catch (e) { aviso(e.message, 'error'); }
    return;
  }
  if (r) location.hash = '#/resumen/' + r;
}

// ---------- Pedidos para el Excel (PC de casa) ----------

async function vistaPedidos() {
  const c = $('#contenido');
  const turno = ++estado.turno;
  c.dataset.vista = 'pedidos';
  cabecera('Pedidos para el Excel');
  c.innerHTML = '<p class="vacio">Cargando…</p>';
  try {
    cargando(true);
    const r = await llamar('pedidos.listar');
    if (turno !== estado.turno) return;
    let html = '';
    if (!r.pedidos.length) {
      html += '<p class="vacio">No hay pedidos pendientes.</p>';
    } else {
      html += `<p class="ayuda margen">Copiá el pedido y pegalo en el complemento de Claude en el Excel CONCILIACION BANCARIA (hoja Facturas-Recibos).
        Cuando esté cargado, tocá "Pasado" y la lista se limpia.</p>
        <pre class="pedido-texto" id="pedido-texto">${esc(r.texto)}</pre>
        <div class="margen fila-2">
          <button type="button" class="btn" id="ped-pasado">Pasado</button>
          <button type="button" class="btn primario" id="ped-copiar">Copiar pedido</button>
        </div>`;
    }
    c.innerHTML = html;
    if (!r.pedidos.length) return;
    $('#ped-copiar', c).onclick = async () => {
      try { await navigator.clipboard.writeText(r.texto); aviso('Pedido copiado: pegalo en el Excel', 'ok'); } catch {
        const sel = window.getSelection(), rango = document.createRange();
        rango.selectNodeContents($('#pedido-texto', c)); sel.removeAllRanges(); sel.addRange(rango);
        aviso('Quedó marcado: copialo con Ctrl+C', 'info');
      }
    };
    $('#ped-pasado', c).onclick = async () => {
      if (!(await confirmar('¿Ya está cargado en el Excel?', `Se limpian ${r.pedidos.length} pedido(s) de la lista.`, 'Sí, pasado', 'Todavía no'))) return;
      ejecutar(() => llamar('pedidos.pasados', { ids: r.pedidos.map((p) => p.id) }), 'Listo, pedidos pasados', vistaPedidos);
    };
  } catch (e) {
    if (turno === estado.turno) c.innerHTML = `<p class="vacio">${esc(e.message)}</p>`;
  } finally { cargando(false); }
}

// Para depurar desde la consola si hace falta.
window.__fa = { estado, ErrorApi };

// Arranque (al final, cuando todo el módulo ya está definido).
arrancar();

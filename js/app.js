// App "Fumigadora Ariz General" (dueño).
import { CONFIG } from './config.js';
import { traerDelFondo } from './api.js';
import { llamar, llamarYGuardar, memoria, guardarMemoria, tareaEnviando, tareaEnviada, tareaQuitando, tiemposServidor, sesionGuardada, guardarSesion, borrarSesion, eventos, ErrorApi } from './api.js';
import { bloqueoDisponible, bloqueoConfigurado, configurarBloqueo, desbloquear, olvidarBloqueo } from './bloqueo.js';
import {
  esc, $, $$, iso, hoy, deIso, sumarDias, fechaLinda, fechaCorta, nombreMes, plata, horaDe, normalizar,
  aviso, dialogo, confirmar, cargando,
} from './ui.js';
import { abrirPlanilla, estadoPlanilla } from './planilla.js';
import { traerPlanillaPrevia, alCambiarPlanilla, planillaPrevia } from './planilla-entorno.js';
import { NOVEDADES } from './novedades.js';

const DUENO = 'DUENO';
alCambiarPlanilla(() => redibujarListas());

/** Fumigación de consorcio o servicio: puede llevar planilla de control (igual que en el celular). */
const llevaPlanilla = (t) => t.tipo === 'FUMIGACION' && (t.clienteTipo === 'CONSORCIO' || t.clienteTipo === 'SERVICIO');
const TIPOS = { FUMIGACION: 'Fumigación', TANQUE: 'Limpieza de tanque', COBRAR: 'Cobrar', AVISO: 'Llevar aviso', MANUAL: 'Otra tarea' };
// Tipos con horario obligatorio (un horario puntual o "Sin horario" marcado a propósito).
const HORA_OBLIGATORIA = ['FUMIGACION', 'TANQUE'];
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
  filtroOp: 'TODOS',
  tareasMes: [],
  ocultoDesde: 0,
  turno: 0, // cada pantalla que se abre suma 1; una carga vieja no dibuja encima de una nueva
  saltarMemoria: false, // después de un cambio propio: no mostrar lo guardado (estaría desactualizado)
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
  aviso('La sesión venció. Volvé a entrar con tu cuenta de Google.', 'error');
  mostrarPantalla('entrar');
  prepararGoogle();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { estado.ocultoDesde = Date.now(); return; }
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

async function pedirBloqueo() {
  mostrarPantalla('bloqueo');
  const texto = $('#bloqueo-texto');
  const btn = $('#btn-desbloquear');
  const salir = $('#btn-salir-bloqueo');
  salir.classList.remove('oculto');
  salir.onclick = async () => {
    if (await confirmar('¿Salir de la cuenta en este equipo?', 'Después vas a tener que entrar de nuevo con Google.')) cerrarSesionLocal();
  };

  if (ES_LOCAL && localStorage.getItem('fa.sinbloqueo') === '1') return entrarALaApp();

  if (!(await bloqueoDisponible())) {
    texto.textContent = 'Este equipo no tiene bloqueo de pantalla. Configurá un PIN, patrón o huella (en la PC: Windows Hello) y volvé a abrir la app.';
    btn.classList.add('oculto');
    return;
  }
  btn.classList.remove('oculto');
  if (!bloqueoConfigurado()) {
    texto.textContent = 'Primera vez en este equipo: tocá el botón y confirmá con la huella, el PIN o Windows Hello. Desde ahora te lo va a pedir cada vez que abras la app.';
    btn.textContent = 'Activar bloqueo';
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
  texto.textContent = 'Desbloqueá con la huella, el PIN o Windows Hello de este equipo.';
  btn.textContent = 'Desbloquear';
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
  borrarSesion();
  olvidarBloqueo();
  location.hash = '';
  mostrarPantalla('entrar');
  prepararGoogle();
}

// ---------- App ----------

let appIniciada = false;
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
    deOps.map((n) => `<p><strong>📱 En la app de los operarios (${esc(n.operarios.version || '')}):</strong></p>${lista(n.operarios.cambios)}`).join('');
  // Se marca como visto recién cuando el cartel ya está armado (si algo falla, aparece la próxima vez).
  try { localStorage.setItem(K_NOVEDADES, ultima.id); } catch { /* sin memoria */ }
  await dialogo({ titulo: '✨ Se actualizó la app', html, botones: [{ texto: 'Entendido', valor: true, clase: 'primario' }] });
}

async function entrarALaApp() {
  estado.ocultoDesde = 0;
  mostrarPantalla('app');
  const s = sesionGuardada();
  $('#barra-equipo').textContent = s ? s.equipo : 'General';
  if (!appIniciada) {
    appIniciada = true;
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
  setTimeout(precargarTodo, 2500);
}

function aplicarInicio(r) {
  estado.operarios = r.operarios;
  estado.notasClientes = r.notasClientes || {}; // nota con teléfono de cada cliente (se precarga en "+ Tarea")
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
  banner.textContent = pedidos === 1 ? '📋 Hay 1 pedido para pasar al Excel' : `📋 Hay ${pedidos} pedidos para pasar al Excel`;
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
    if (e.codigo !== 'SESION_VENCIDA') aviso(e.message, 'error');
  }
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
  c.innerHTML =`<div id="busqueda"></div><div class="cal"><div class="cal-cab">
      <button type="button" class="btn chico" id="mes-ant" aria-label="Mes anterior">‹</button>
      <h2>${esc(nombreMes(m.getFullYear(), m.getMonth()))}</h2>
      <button type="button" class="btn chico" id="mes-sig" aria-label="Mes siguiente">›</button></div>
      <div class="cal-grilla" id="grilla"></div>
      <button type="button" class="cal-ver-mes" id="ver-mes">${estado.verMes ? 'Ver solo la semana ▴' : 'Ver el mes entero ▾'}</button></div>
    <div class="chips" id="chips"></div>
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
    $('#ver-mes').textContent = estado.verMes ? 'Ver solo la semana ▴' : 'Ver el mes entero ▾';
    // Al volver a la semana: la del día elegido (si estaba mirando otro mes, se va a ese mes).
    const dd = deIso(estado.diaElegido);
    if (!estado.verMes && (dd.getMonth() !== m.getMonth() || dd.getFullYear() !== m.getFullYear())) {
      estado.mesVisto = new Date(dd.getFullYear(), dd.getMonth(), 1, 12); return vistaAgenda();
    }
    dibujarGrilla(inicioGrilla, m.getMonth());
  };
  if (buscaVieja) $('#busqueda').replaceWith(buscaVieja); else dibujarBusqueda();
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
    `<button type="button" class="chip ${estado.filtroOp === o.id ? 'activo' : ''}" data-op="${esc(o.id)}">${esc(o.nombre)}</button>`).join('');
  $$('#chips .chip').forEach((b) => b.onclick = () => {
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
    html += `<button type="button" class="${cls}" data-dia="${s}">${d.getDate()}${porDia[s] ? `<span class="cant">${porDia[s]}</span>` : ''}</button>`;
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
async function moverTarea(id, paso, desde = 'agenda') {
  const fuente = desde === 'mis' ? estado.misTareas : estado.tareasMes;
  const redibujar = desde === 'mis' ? () => estado.redibujarMis && estado.redibujarMis() : dibujarDia;
  const t = fuente.find((x) => x.id === id);
  if (!t || t.horario) return;
  const pend = ordenDelDia(fuente.filter((x) => x.fecha === t.fecha && x.operarioId === t.operarioId && x.estado === 'PENDIENTE'));
  const i = pend.indexOf(t), j = i + paso;
  if (i < 0 || j < 0 || j >= pend.length) return;
  [pend[i], pend[j]] = [pend[j], pend[i]];
  const ids = pend.map((x) => x.id);
  // Varios toques seguidos: se manda solo el último orden (y de a un pedido), así el servidor no se satura.
  const clave = t.fecha + '|' + t.operarioId;
  const p = ORDEN_PEND[clave] || (ORDEN_PEND[clave] = { antes: new Map(pend.map((x) => [x.id, x.orden])) });
  pend.forEach((x, n) => { x.orden = n; }); // se ve al instante
  redibujar();
  const el = document.querySelector(`[data-tarjeta="${CSS.escape(id)}"]`);
  if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('movida'); setTimeout(() => el.classList.remove('movida'), 900); }
  p.ids = ids; p.pend = pend; p.redibujar = redibujar;
  clearTimeout(p.timer);
  p.timer = setTimeout(() => mandarOrden(clave), 1200);
}
const ORDEN_PEND = {};
let ordenEnviando = Promise.resolve();
function mandarOrden(clave) {
  const p = ORDEN_PEND[clave];
  if (!p) return;
  delete ORDEN_PEND[clave];
  ordenEnviando = ordenEnviando.then(async () => {
    try {
      const r = await llamar('tareas.ordenar', { ids: p.ids });
      (r.tareas || []).forEach((n) => tareaEnviada(n.id, n));
    } catch (e) {
      if (ORDEN_PEND[clave]) return; // ya lo movió de nuevo: vale el orden nuevo
      p.pend.forEach((x) => { x.orden = p.antes.get(x.id); });
      p.redibujar();
      aviso('No se pudo cambiar el orden: ' + e.message, 'error');
    }
  });
}

function dibujarDia() {
  const dia = estado.diaElegido;
  // Las tareas corridas a otro día ya no se muestran en el día donde estaban:
  // aparecen en el día nuevo con "Tarea del … corrida al …".
  const lista = estado.tareasMes.filter((t) => t.fecha === dia &&
    t.estado !== 'BORRADA' && t.estado !== 'PASADA' && (estado.filtroOp === 'TODOS' || t.operarioId === estado.filtroOp));
  const cont = $('#lista-dia');
  let html = `<h2 class="dia">${esc(fechaLinda(dia))}</h2>`;
  if (!lista.length) {
    html += `<p class="vacio">No hay tareas${estado.filtroOp !== 'TODOS' ? ' para ' + esc(nombreOperario(estado.filtroOp)) : ''} este día.</p>`;
  } else {
    const grupos = {};
    lista.forEach((t) => { (grupos[t.operarioId] = grupos[t.operarioId] || []).push(t); });
    const orden = [...estado.operarios.map((o) => o.id), DUENO].filter((id) => grupos[id]);
    orden.forEach((id) => {
      const n = grupos[id].length;
      html += `<h3 class="grupo"><span>${esc(id === DUENO ? 'Mis trabajos' : nombreOperario(id))}</span><span class="cuenta">${n} ${n === 1 ? 'tarea' : 'tareas'}</span></h3>`;
      const pend = ordenDelDia(grupos[id].filter((t) => t.estado === 'PENDIENTE'));
      const resto = grupos[id].filter((t) => t.estado !== 'PENDIENTE').sort(porHorario);
      const mueve = pend.length > 1 && pend.some((t) => !t.horario);
      html += pend.map((t, i) => tarjetaTarea(t, { mov: mueve && !t.horario ? { subir: i > 0, bajar: i < pend.length - 1 } : null })).join('');
      html += resto.map((t) => tarjetaTarea(t)).join('');
    });
  }
  cont.innerHTML = html;
  $$('button[data-mov]', cont).forEach((b) => b.onclick = () => moverTarea(b.dataset.id, Number(b.dataset.mov)));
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
  box.className = 'panel busca';
  box.innerHTML = `<div class="busca-fila">
      <input type="text" id="b-texto" enterkeyhint="search" autocomplete="off" placeholder="🔍 Buscar tarea: dirección o razón social" aria-label="Buscar tarea" value="${esc(b.texto)}">
      <button type="button" class="btn chico ${b.texto ? '' : 'oculto'}" id="b-cerrar" aria-label="Borrar búsqueda">✕</button></div>
    <div id="b-mas" class="${b.texto ? '' : 'oculto'}">
      <div class="fila-2">
        <div class="campo"><label for="b-desde">Desde</label><input type="date" id="b-desde" value="${esc(b.desde)}"></div>
        <div class="campo"><label for="b-hasta">Hasta</label><input type="date" id="b-hasta" value="${esc(b.hasta)}"></div></div>
      <div class="chips" id="b-filtro">${Object.entries(FILTROS_BUSCA).map(([k, n]) =>
        `<button type="button" class="chip ${b.filtro === k ? 'activo' : ''}" data-f="${k}">${n}</button>`).join('')}</div>
      <div id="b-res"></div></div>`;
  const inp = $('#b-texto', box);
  let espera;
  inp.oninput = () => {
    b.texto = inp.value; b.verLista = true;
    $('#b-mas', box).classList.toggle('oculto', !b.texto);
    $('#b-cerrar', box).classList.toggle('oculto', !b.texto);
    clearTimeout(espera); espera = setTimeout(buscarTareas, 300);
  };
  inp.onfocus = () => { $('#b-mas', box).classList.remove('oculto'); if (!b.texto) $('#b-res', box).innerHTML = '<p class="ayuda">Escribí parte de la dirección o de la razón social.</p>'; };
  $('#b-cerrar', box).onclick = () => { b.texto = ''; b.verLista = true; dibujarBusqueda(); };
  const cambioFecha = () => {
    b.desde = $('#b-desde', box).value; b.hasta = $('#b-hasta', box).value;
    b.lista = null; buscarTareas();
  };
  $('#b-desde', box).onchange = cambioFecha;
  $('#b-hasta', box).onchange = cambioFecha;
  $('#b-filtro', box).onclick = (e) => {
    const ch = e.target.closest('[data-f]'); if (!ch) return;
    b.filtro = ch.dataset.f; b.verLista = true;
    $$('#b-filtro .chip', box).forEach((x) => x.classList.toggle('activo', x === ch));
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
      b.lista = r.tareas; b.clave = clave; b.traidaEn = Date.now();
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
      html: `<p class="ayuda">${esc(fechaLinda(t.fecha))} · ${esc(nombreOperario(t.operarioId))}</p>${tarjetaTarea(t, { soloVer: true })}`,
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
function tieneTelefono(texto) { return (String(texto || '').match(/\+?\d[\d \-().]{6,20}\d/g) || []).some((m) => !!numeroWhatsapp(m)); }
function conWhatsapp(texto) {
  return esc(texto).replace(/\+?\d[\d \-().]{6,20}\d/g, (m) => {
    const wa = numeroWhatsapp(m);
    return wa ? `<a class="btn-wpp" href="https://wa.me/${wa}" target="_blank" rel="noopener">${LOGO_WPP}<span>${m.trim()}</span></a>` : m;
  });
}

function tarjetaTarea(t, { conDueno = true, mov = null, soloVer = false } = {}) {
  const atrasada = esAtrasada(t);
  const titulo = t.tipo === 'MANUAL' ? String(t.titulo || '').toUpperCase() : (t.nombre || t.direccion);
  const sub = [];
  if (t.tipo === 'MANUAL' && (t.nombre || t.direccion)) sub.push(t.nombre === t.direccion ? t.nombre : [t.nombre, t.direccion].filter(Boolean).join(' — '));
  else if (t.nombre && t.direccion && t.direccion !== t.nombre) sub.push(t.direccion); // sin nombre, la dirección ya es el título
  // Lo escrito a mano siempre en mayúscula (también en las tareas cargadas antes).
  // Notas: un poco más chicas que la dirección y resaltadas, para que se vean bien.
  const notas = [];
  if (t.tipo === 'AVISO' && t.detalleAviso) notas.push('AVISO: ' + t.detalleAviso.toUpperCase());
  if (t.nota) notas.push('📝 ' + t.nota.toUpperCase());
  if (t.observaciones) notas.push((t.operarioId === DUENO ? '📝 OBSERVACIÓN: ' : 'OBSERVACIONES DEL OPERARIO: ') + t.observaciones.toUpperCase());

  const marcas = [];
  // Consorcio / Servicio: va al lado del tipo de tarea ("FUMIGACIÓN · SERVICIO").
  const cli = t.clienteTipo === 'CONSORCIO' || t.clienteTipo === 'SERVICIO'
    ? `<span class="cli"> · ${t.clienteTipo === 'CONSORCIO' ? 'Consorcio' : 'Servicio'}</span>` : '';
  if (t.conPlanilla) marcas.push('<span class="marca">Con planilla</span>');
  if (t.seCobra) marcas.push(`<span class="marca cobrar">💵 Cobrar ${esc(plata(t.monto))} · ${t.comprobante === 'RECIBO' ? 'Recibo' : 'Factura'}</span>`);
  if (t.aviso === 'MANO') marcas.push(`<span class="marca amarillo">Dejar aviso para el mes que viene A MANO${t.avisoProximo ? ': ' + esc(t.avisoProximo) : ''}</span>`);
  if (t.aviso === 'IMPRESO') marcas.push('<span class="marca rojo">Dejar aviso para el mes que viene IMPRESO</span>');
  if (t.estado === 'HECHA') {
    if (t.seCobra) marcas.push(t.abono === 'SI' ? '<span class="marca verde">Abonó</span>' : '<span class="marca rojo">No abonó</span>');
    if (t.aviso !== 'NO') marcas.push(t.avisoEntregado === 'SI' ? '<span class="marca verde">Aviso entregado</span>' : '<span class="marca rojo">Aviso NO entregado</span>');
    if (t.tipo === 'AVISO') {
      marcas.push(t.entregaAviso === 'FOTO'
        ? marcaFotosAviso(t)
        : '<span class="marca verde">Aviso entregado en mano</span>');
    }
    if (t.conPlanilla && !t.planillaUsada) marcas.push('<span class="marca rojo">❌ Faltó la planilla</span>');
    if (t.hechaEn) marcas.push(`<span class="marca">Marcada ${esc(horaDe(t.hechaEn))}</span>`);
  }
  if (t.estado === 'PASADA') marcas.push(`<span class="marca">Pasada al ${esc(fechaCorta(t.pasadaA))}</span>`);
  // Tarea corrida de otro día (por el operario o por Darío).
  const desde = t.corridaDesde || (t.origenId && (estado.tareasMes.find((x) => x.id === t.origenId) || {}).fecha);
  const corrida = desde && desde !== t.fecha
    ? `<div class="corrida">↪️ Tarea del ${esc(fechaCorta(desde))} corrida al ${esc(fechaCorta(t.fecha))}</div>` : '';
  // Planilla de control (la hace el operario en el celular; el PDF queda en el Drive).
  if (t.planillaUsada && t.planillaPdfId) {
    const link = `<a href="https://drive.google.com/file/d/${encodeURIComponent(t.planillaPdfId)}/view" target="_blank" rel="noopener">ver PDF</a>`;
    marcas.push(t.conPlanilla ? `<span class="marca verde">✅ Planilla generada · ${link}</span>`
      : `<span class="marca amarillo">⚠️ Planilla extra · ${link}</span>`);
  } else if (t.planillaUsada) {
    marcas.push('<span class="marca rojo">Planilla sin PDF</span>');
  }

  const enCurso = t.estado === 'PENDIENTE' && !!t.comenzadaEn;
  // Fotos que el operario (o vos) agregó a la tarea, con su descripción.
  const fotosT = fotosDeTarea(t);
  if (fotosT.length) marcas.push(marcaFotosTarea(t, fotosT));
  // Mis trabajos = operarios: observación y fotos en TODAS las tareas, durante (fumigación y tanque: después de "Comencé") y después.
  const mio = t.operarioId === DUENO && conDueno && !soloVer && !t._guardando;
  const activa = t.estado === 'HECHA' || enCurso || (t.estado === 'PENDIENTE' && !llevaInicio(t) && t.fecha <= hoy());
  const puedeFotos = mio && activa && fotosT.length < FOTOS_TAREA_MAX;
  const botonObs = mio && activa ? `<button type="button" class="btn chico" data-acc="obs" data-id="${t.id}">📝 Observación</button>` : '';
  // Lo de la vez pasada, como dato aparte: tanque (última observación) y fumigación con planilla (por depto).
  const prevTq = t.estado === 'PENDIENTE' && t.tipo === 'TANQUE' ? OBS_PREVIAS[t.id] : null;
  const prevPl = t.estado === 'PENDIENTE' && llevaPlanilla(t) && t.operarioId === DUENO ? planillaPrevia(t.id) : null;
  const nObsPl = prevPl && Array.isArray(prevPl.obs) ? prevPl.obs.length : 0;
  const datosPrevios = (prevTq ? `<div class="dato-previo">🕘 <strong>Última observación (${esc(fechaCorta(prevTq.fecha))}):</strong> ${esc(prevTq.texto)}</div>` : '')
    + (nObsPl ? `<button type="button" class="dato-previo boton" data-acc="obsprev" data-id="${t.id}">🕘 ${nObsPl === 1 ? '1 observación' : nObsPl + ' observaciones'} de la última fumigación (${esc(fechaCorta(prevPl.fecha))}) ›</button>` : '');
  // Pasado su día sin marcar: "No realizada" (el operario ya no la puede tocar; vos sí). Pedido 21/12/2026.
  const noRealizada = t.estado === 'PENDIENTE' && t.fecha < hoy();
  const estadoTxt = t._guardando ? 'Guardando…' : noRealizada ? '✕ No realizada' : enCurso ? '▶ En curso desde ' + horaDe(t.comenzadaEn) : atrasada ? 'Atrasada' : ESTADOS[t.estado];
  if (t.estado === 'HECHA' && t.comenzadaEn) marcas.push(`<span class="marca">Comenzó ${esc(horaDe(t.comenzadaEn))}</span>`);
  // Botones (diseño 19/12): el principal grande a lo ancho; los demás chicos, con contorno, de a dos o tres por fila;
  // borrar es solo el tachito rojo a la derecha.
  const principal = [], secundarios = [], largos = [];
  let avisoPlanilla = '', botonPlanilla = '', borrar = '';
  const btnFoto = `<button type="button" class="btn chico" data-acc="fotos" data-id="${t.id}">📷 Foto</button>`;
  const btnBorrar = `<button type="button" class="btn chico peligro tacho" data-acc="borrar" data-id="${t.id}" aria-label="Borrar" title="Borrar">🗑</button>`;
  if (t.estado === 'PENDIENTE' && !t._guardando) {
    // Mis trabajos: planilla de control, igual que los operarios en el celular (solo hoy o días pasados).
    if (t.operarioId === DUENO && conDueno && llevaPlanilla(t) && t.fecha <= hoy()) {
      const ep = estadoPlanilla(t);
      const texto = ep.hecha ? '📋 Ver o cambiar la planilla'
        : ep.empezada ? `📋 Seguir la planilla (${ep.marcados} de ${ep.total})`
          : t.conPlanilla ? (t.comenzadaEn ? '📋 Hacer la planilla' : '📋 Armar la planilla para empezar') : '📋 Usar planilla';
      if (t.conPlanilla && !ep.hecha && !ep.empezada && !t.comenzadaEn) avisoPlanilla = '<p class="falta-planilla">Esta tarea es con planilla: primero armala.</p>';
      const b = `<button type="button" class="btn chico ${!ep.hecha && t.conPlanilla ? 'primario' : ''}" data-acc="planilla" data-id="${t.id}">${texto}</button>`;
      if (!ep.hecha && t.conPlanilla) principal.push(b); else if (texto === '📋 Usar planilla') botonPlanilla = b; else largos.push(b);
    }
    // Fumigación y limpieza de tanque: primero "Comencé la tarea" (o empezar la planilla), después "Finalizar tarea". Igual que los operarios.
    if (t.operarioId === DUENO && conDueno) {
      const inicio = llevaInicio(t);
      const faltaArmar = t.conPlanilla && llevaPlanilla(t) && !t.planillaUsada && !estadoPlanilla(t).empezada && !estadoPlanilla(t).hecha;
      if (inicio && !t.comenzadaEn) {
        if (t.fecha <= hoy() && !faltaArmar) principal.push(`<button type="button" class="btn primario chico" data-acc="comenzar" data-id="${t.id}">▶ Comencé la tarea</button>`);
      } else {
        principal.push(`<button type="button" class="btn verde chico" data-acc="completar" data-id="${t.id}">${inicio ? '🏁 Finalizar tarea' : t.tipo === 'COBRAR' ? '🏁 Tarea finalizada' : '✓ Completada'}</button>`);
      }
    }
    if (puedeFotos) secundarios.push(btnFoto);
    if (botonObs) secundarios.push(botonObs);
    secundarios.push(`<button type="button" class="btn chico" data-acc="editar" data-id="${t.id}">✎ Editar</button>`);
    secundarios.push(`<button type="button" class="btn chico" data-acc="pasar" data-id="${t.id}">→ Pasar</button>`);
    borrar = btnBorrar;
  } else if (['HECHA', 'PASADA'].includes(t.estado) && !t._guardando) {
    if (puedeFotos) secundarios.push(btnFoto);
    if (botonObs) secundarios.push(botonObs);
    borrar = btnBorrar;
  }
  // "Usar planilla" entra en la fila si hay lugar; si no, va sola arriba.
  if (botonPlanilla) { if (secundarios.length < 3) secundarios.unshift(botonPlanilla); else largos.unshift(botonPlanilla); }
  if (!soloVer && t.planillaUsada && !t.planillaPdfId && !t._guardando) {
    largos.unshift(`<button type="button" class="btn chico" data-acc="pdf" data-id="${t.id}">📋 Generar el PDF de la planilla</button>`);
  }
  let acciones = '';
  if (!soloVer && (principal.length || secundarios.length || largos.length || borrar)) {
    const filas = largos.map((b) => `<div class="sec-fila" style="grid-template-columns:1fr">${b}</div>`);
    const grupos = [];
    if (secundarios.length <= 3) grupos.push(secundarios);
    else for (let k = 0; k < secundarios.length; k += 2) grupos.push(secundarios.slice(k, k + 2));
    grupos.forEach((g, k) => {
      const ult = k === grupos.length - 1 && borrar;
      if (!g.length && !ult) return;
      filas.push(`<div class="sec-fila" style="grid-template-columns:${g.length ? `repeat(${g.length},1fr)` : ''}${ult ? ' auto' : ''}${!g.length ? ';justify-content:end' : ''}">${g.join('')}${ult ? borrar : ''}</div>`);
    });
    acciones = `<div class="acciones">${avisoPlanilla}${principal.join('')}${filas.length ? `<div class="sec">${filas.join('')}</div>` : ''}</div>`;
  }
  const botonesMover = mov ? `<div class="mover">
      <button type="button" class="btn chico" data-mov="-1" data-id="${t.id}" ${mov.subir ? '' : 'disabled'} aria-label="Subir">⬆ Subir</button>
      <button type="button" class="btn chico" data-mov="1" data-id="${t.id}" ${mov.bajar ? '' : 'disabled'} aria-label="Bajar">⬇ Bajar</button></div>` : '';
  return `<article class="tarea ${t.estado} ${atrasada ? 'atrasada' : ''} ${t._guardando ? 'guardando' : ''}" data-tarjeta="${esc(t.id)}">
    <div class="fila1"><span class="tipo t-${t.tipo}">${esc(TIPOS[t.tipo])}${cli}</span>
      <span class="hora ${t.horario ? '' : t.rangoDesde ? 'rango' : 'sin'}">${esc(textoHora(t))}</span>
      ${estadoTxt === 'Pendiente' ? '' : `<span class="estado ${atrasada || noRealizada ? 'atrasada' : enCurso ? 'encurso' : t.estado}">${esc(estadoTxt)}</span>`}</div>
    ${corrida}${botonesMover}
    <div class="titulo">${esc(titulo || '(sin cliente)')}</div>
    ${sub.map((x) => `<div class="detalle">${esc(x)}</div>`).join('')}
    ${notas.map((x) => `<div class="nota-t">${conWhatsapp(x)}</div>`).join('')}
    ${datosPrevios}
    ${marcas.length ? `<div class="marcas">${marcas.join('')}</div>` : ''}
    ${listaFotosTarea(fotosT)}
    ${acciones}
  </article>`;
}

// ---------- Fotos de la tarea (fumigación y limpieza de tanque) ----------
const FOTOS_TAREA_MAX = 5; // el servidor no acepta más
const DESC_FOTO_MAX = 80;
function fotosDeTarea(t) {
  try { const a = JSON.parse(t.fotosTarea || '[]'); return Array.isArray(a) ? a : []; } catch { return []; }
}
/** "📷 2 fotos · ver · 📤 Compartir": un solo link (la carpeta de la tarea). */
function marcaFotosTarea(t, fotosT) {
  const n = fotosT.length;
  const ver = t.fotosTareaCarpetaId
    ? ` · <a href="https://drive.google.com/drive/folders/${encodeURIComponent(t.fotosTareaCarpetaId)}" target="_blank" rel="noopener">ver</a>
      · <button type="button" class="compartir-fotos" data-compartir-fotos="${esc(t.id)}" data-fotos-tarea="1">📤 Compartir</button>` : '';
  return `<span class="marca azul">📷 ${n === 1 ? '1 foto' : n + ' fotos'}${ver}</span>`;
}
/** Las descripciones a la vista, para saber de qué es cada foto sin abrirla. */
function listaFotosTarea(fotosT) {
  return fotosT.length ? `<ul class="fotos-tarea">${fotosT.map((f) => `<li>📷 ${esc(String(f.desc || '').toUpperCase())}</li>`).join('')}</ul>` : '';
}

/** "📷 Agregar foto" en Mis trabajos: elegir (o sacar) fotos y escribir de qué es cada una. */
/** Tanque: { tareaId: { fecha, texto } } con la última observación de ese cliente (lo manda el servidor con las tareas). */
const OBS_PREVIAS = {};
function notarPrevias(r) { if (r && r.obsPrevias) Object.assign(OBS_PREVIAS, r.obsPrevias); }

/** "📝 Agregar observación" en Mis trabajos (igual que los operarios). */
async function observacionDueno(t) {
  const r = await dialogo({
    titulo: '📝 Observación de la tarea',
    html: `<p>${esc(t.nombre || t.direccion || t.titulo || '')}</p><div class="campo">
      <textarea id="f-obs" maxlength="500" placeholder="Ej.: la tapa está rota, había cucarachas en la baulera…">${esc(t.observaciones || '')}</textarea></div>`,
    volver: true, alAbrir: ajustarTextos,
    botones: [{ texto: '✓ Guardar', clase: 'primario', validar: (d) => ({ obs: $('#f-obs', d).value.trim().toUpperCase() }) }],
  });
  if (!r || r.obs === (t.observaciones || '')) return;
  // Al instante en la pantalla; se manda por detrás (si falla, se puede reintentar o deshacer).
  let real = null;
  await porDetras(t, [{ id: t.id, nueva: { ...t, observaciones: r.obs } }],
    async () => { real = await llamar('tareas.observacion', { id: t.id, texto: r.obs }); },
    r.obs ? 'Observación guardada ✓' : 'Observación borrada', 'No se pudo guardar la observación');
  if (real && real.id) { tareaEnviada(t.id, real); redibujarListas(); }
}

/** "PB-A" → "PB A", "3-B" → "3° B", "7" → "Unidad 7" (como en la planilla). */
const etiquetaU = (u) => { const m = String(u).match(/^(PB|\d+)-(.+)$/); return m ? (m[1] === 'PB' ? 'PB ' + m[2] : m[1] + '° ' + m[2]) : 'Unidad ' + u; };
async function verObsPrevias(t) {
  const p = planillaPrevia(t.id);
  if (!p || !Array.isArray(p.obs) || !p.obs.length) return;
  await dialogo({
    titulo: `Observaciones de la última fumigación (${fechaCorta(p.fecha)})`,
    html: `<p>${esc(t.nombre || t.direccion || '')}</p><ul class="lista-obs">${p.obs.map((o) => `<li><strong>${esc(etiquetaU(o.u))}:</strong> ${esc(o.obs)}</li>`).join('')}</ul>`,
    volver: true, botones: [{ texto: 'Listo', valor: true, clase: 'primario' }],
  });
}

async function agregarFotosDueno(t) {
  const libres = FOTOS_TAREA_MAX - fotosDeTarea(t).length;
  if (libres <= 0) { aviso(`Esta tarea ya tiene ${FOTOS_TAREA_MAX} fotos (es el máximo).`, 'error'); return; }
  const elegidas = []; // { archivo, url }
  const r = await dialogo({
    titulo: 'Agregar foto a la tarea',
    html: `<p>${esc(t.nombre || t.direccion || '')}</p><div class="campo">
      <input type="file" id="fotos-t" accept="image/*" multiple hidden>
      <div id="fotos-t-lista"></div>
      <button type="button" class="btn" id="fotos-t-sumar">📷 Elegir o sacar fotos</button>
      <p class="ayuda">Hasta ${libres} ${libres === 1 ? 'foto' : 'fotos'}. Cada una lleva una descripción corta (obligatoria).</p></div>`,
    volver: true,
    alAbrir: (d) => {
      const input = $('#fotos-t', d), lista = $('#fotos-t-lista', d), sumar = $('#fotos-t-sumar', d);
      const dibujar = () => {
        const textos = $$('textarea[data-desc]', lista).map((x) => x.value);
        lista.innerHTML = elegidas.map((f, i) => `<div class="foto-con-desc">
          <div class="foto-aviso" data-n="📷 Foto ${i + 1}"><img src="${f.url}" alt="Foto ${i + 1}" onerror="this.remove()">
            <button type="button" class="quitar-foto" data-quitar="${i}" aria-label="Sacar foto ${i + 1}">✕</button></div>
          <textarea data-desc="${i}" maxlength="${DESC_FOTO_MAX}" rows="2" placeholder="¿De qué es la foto? Ej.: CAÑO ROTO EN EL SÓTANO">${esc(textos[i] || f.desc || '')}</textarea></div>`).join('');
        sumar.hidden = elegidas.length >= libres;
        sumar.textContent = elegidas.length ? '📷 Agregar otra' : '📷 Elegir o sacar fotos';
        $$('textarea[data-desc]', lista).forEach((x) => x.addEventListener('input', () => {
          x.value = x.value.toUpperCase(); elegidas[Number(x.dataset.desc)].desc = x.value;
        }));
      };
      sumar.addEventListener('click', () => input.click());
      input.addEventListener('change', () => {
        let nuevas = Array.from(input.files || []);
        const lugar = libres - elegidas.length;
        if (nuevas.length > lugar) { aviso(`Se agregan las primeras ${lugar} (máximo ${FOTOS_TAREA_MAX} por tarea).`, 'error'); nuevas = nuevas.slice(0, lugar); }
        nuevas.forEach((archivo) => elegidas.push({ archivo, url: URL.createObjectURL(archivo), desc: '' }));
        input.value = '';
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
    const nueva = await llamar('tareas.fotos', { id: t.id, fotos });
    tareaEnviada(t.id, nueva);
    fotosBajadas.delete('T' + t.id);
    aviso(fotos.length === 1 ? 'Foto guardada ✓' : `${fotos.length} fotos guardadas ✓`, 'ok');
  } catch (e) {
    aviso(e.message || 'No se pudieron guardar las fotos', 'error');
  } finally { cargando(false); }
  redibujarListas();
}

/** Fumigación y limpieza de tanque llevan "Comencé la tarea" antes de "Finalizar tarea". */
function llevaInicio(t) { return t.tipo === 'FUMIGACION' || t.tipo === 'TANQUE'; }

/** "Comencé la tarea" en Mis trabajos: se ve al instante y se manda por detrás. */
function comenzarTareaDueno(t, callado = false) {
  const d = new Date(); const z = (n) => String(n).padStart(2, '0');
  const en = `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`;
  return porDetras(t, [{ id: t.id, nueva: { ...t, comenzadaEn: en } }], () => llamar('tareas.comenzar', { id: t.id, en }),
    callado ? '' : 'Tarea comenzada. Cuando termines tocá "Finalizar tarea".', 'No se pudo marcar como comenzada');
}

// Planilla armada en Mis trabajos = ya está fumigando: cuenta como "Comencé la tarea".
window.addEventListener('planilla-armada', (e) => {
  const t = buscarTarea(e.detail.id) || e.detail;
  if (t && t.operarioId === DUENO && llevaInicio(t) && !t.comenzadaEn && t.estado === 'PENDIENTE') comenzarTareaDueno(t, true);
});

function buscarTarea(id) {
  return estado.tareasMes.find((t) => t.id === id) || (estado.misTareas || []).find((t) => t.id === id);
}

function conectarAcciones(raiz, recargar) {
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
      cargando(true);
      await traerPlanillaPrevia(t.id);
      cargando(false);
      await abrirPlanilla(t);
      redibujarListas();
      return;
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
    // Borrar, pasar y completar se ven al instante ("Guardando…") y se mandan por detrás.
    if (acc === 'borrar') {
      const queEs = (t.titulo || t.nombre || t.direccion) + ' — ' + fechaCorta(t.fecha);
      const extra = t.estado === 'HECHA' ? ' Ya está hecha: se borra también lo que marcó el operario (cobro, aviso, planilla).'
        : t.estado === 'PASADA' ? ' Ya estaba pasada a otro día: la tarea nueva de ese día no se borra.' : '';
      if (!(await confirmar('¿Borrar esta tarea?', queEs + extra, 'Sí, borrar', 'No'))) return;
      return porDetras(t, [{ id: t.id, nueva: null }], () => llamar('tareas.borrar', { id: t.id }), 'Tarea borrada', 'No se pudo borrar la tarea');
    }
    if (acc === 'pasar') {
      const fecha = await elegirFechaPasar(t);
      if (!fecha) return;
      const nuevaId = crypto.randomUUID();
      return porDetras(t, [
        { id: t.id, nueva: { ...t, estado: 'PASADA', pasadaA: fecha } },
        { id: nuevaId, nueva: { ...t, id: nuevaId, fecha, estado: 'PENDIENTE', origenId: t.id, corridaDesde: t.corridaDesde || t.fecha, orden: null } },
      ], () => llamar('tareas.pasar', { id: t.id, fecha, nuevaId }), 'Tarea pasada al ' + fechaCorta(fecha), 'No se pudo pasar la tarea');
    }
    if (acc === 'completar') {
      const datos = await preguntarCompletar(t);
      if (!datos) return;
      const { foto, fotos, ...resto } = datos;
      return porDetras(t, [{ id: t.id, nueva: { ...t, ...resto, estado: 'HECHA', hechaEn: new Date().toISOString().slice(0, 19) } }],
        () => llamar('tareas.completar', { id: t.id, ...datos }), 'Tarea completada', 'No se pudo marcar como completada');
    }
  });
}

/**
 * Muestra el cambio al instante (con "Guardando…") y lo manda al servidor por detrás.
 * cambios: [{ id, nueva }] — nueva = cómo queda la tarea (null = desaparece).
 * Si falla: Reintentar, o Deshacer (todo vuelve como estaba).
 */
async function porDetras(original, cambios, llamada, textoOk, textoError) {
  cambios.forEach((c) => (c.nueva ? tareaEnviando({ ...c.nueva, _guardando: true }) : tareaQuitando(c.id)));
  redibujarListas();
  try {
    await llamada();
    cambios.forEach((c) => tareaEnviada(c.id, c.nueva));
    if (textoOk) aviso(textoOk, 'ok');
    refrescarInicio();
  } catch (e) {
    const r = await dialogo({
      titulo: textoError,
      html: `<p>${esc(e.message)}</p><p class="ayuda">${esc(original.titulo || original.nombre || original.direccion || '')} — ${esc(fechaCorta(original.fecha))}</p>`,
      botones: [{ texto: 'Deshacer', valor: 'no' }, { texto: 'Reintentar', valor: 'si', clase: 'primario' }],
    });
    if (r === 'si') return porDetras(original, cambios, llamada, textoOk, textoError);
    cambios.forEach((c) => tareaEnviada(c.id, c.id === original.id ? original : null));
    aviso('Se dejó como estaba');
  }
  redibujarListas();
}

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

async function elegirFechaPasar(t) {
  const manana = sumarDias(hoy(), 1);
  const r = await dialogo({
    titulo: 'Pasar tarea: ¿mañana u otro día?',
    html: `<div class="campo oculto" id="otro-dia"><label for="f-pasar">Fecha nueva</label>
      <input type="date" id="f-pasar" min="${hoy()}" value="${sumarDias(manana, 1)}"></div>`,
    botones: [
      { texto: 'Cancelar', valor: null },
      {
        texto: 'Otro día', validar: (d) => {
          const box = $('#otro-dia', d);
          if (box.classList.contains('oculto')) { box.classList.remove('oculto'); $('#f-pasar', d).focus(); return false; }
          const v = $('#f-pasar', d).value;
          if (!v || v < hoy()) { aviso('Elegí una fecha de hoy en adelante', 'error'); return false; }
          if (v === t.fecha) { aviso('Es la misma fecha que ya tiene', 'error'); return false; }
          return v;
        },
      },
      { texto: 'Mañana', valor: manana, clase: 'primario' },
    ],
  });
  if (r === manana && manana === t.fecha) { aviso('La tarea ya es para mañana', 'error'); return null; }
  return r;
}

/** Limpieza de tanque: observaciones opcionales al terminar. Devuelve el texto ('' si nada) o null si cancela. */
async function pedirObservaciones(t) {
  const r = await dialogo({
    titulo: '¿Querés agregar alguna observación?',
    html: `<p>${esc(t.nombre || t.direccion || '')}</p><div class="campo"><label for="f-obs">Si no hay nada para contar, dejalo vacío y tocá Terminar.</label>
      <textarea id="f-obs" maxlength="500" placeholder="Ej.: la tapa está rota, había cucarachas en la baulera…"></textarea></div>`,
    volver: true, alAbrir: ajustarTextos,
    botones: [{ texto: '✓ Terminar', clase: 'verde', validar: (d) => ({ obs: $('#f-obs', d).value.trim().toUpperCase() }) }],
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
        { texto: ep.empezada ? '📋 Seguir la planilla' : '📋 Hacer planilla', valor: 'hacer', clase: 'primario' },
      ],
    });
    if (!r) return null;
    if (r === 'hacer') {
      cargando(true); await traerPlanillaPrevia(t.id); cargando(false);
      await abrirPlanilla(t);
      redibujarListas();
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
      // Sin "capture": el celular deja elegir entre sacar la foto o tomarla de la galería (una o varias).
      html: `${t.detalleAviso ? `<p>${esc(t.detalleAviso.toUpperCase())}</p>` : ''}<div class="campo">
        <label>Fotos del aviso entregado (sacalas o elegilas de la galería, hasta ${FOTOS_AVISO_MAX})</label>
        <input type="file" id="foto-aviso" accept="image/*" multiple hidden>
        <div class="fotos-aviso" id="fotos-aviso"></div>
        <button type="button" class="btn" id="sumar-fotos">📷 Agregar fotos</button></div>`,
      alAbrir: (d) => {
        const input = $('#foto-aviso', d), lista = $('#fotos-aviso', d), sumar = $('#sumar-fotos', d);
        const dibujar = () => {
          // Las HEIC no se ven acá (se convierten al subir): queda un cuadro con "📷 Foto N".
          lista.innerHTML = elegidas.map((f, i) => `<div class="foto-aviso" data-n="📷 Foto ${i + 1}"><img src="${f.url}" alt="Foto ${i + 1}" onerror="this.remove()">
            <button type="button" class="quitar-foto" data-quitar="${i}" aria-label="Sacar foto ${i + 1}">✕</button></div>`).join('');
          sumar.hidden = elegidas.length >= FOTOS_AVISO_MAX;
          sumar.textContent = elegidas.length ? '📷 Agregar otra' : '📷 Agregar fotos';
        };
        sumar.addEventListener('click', () => input.click());
        input.addEventListener('change', () => {
          let nuevas = Array.from(input.files || []);
          const lugar = FOTOS_AVISO_MAX - elegidas.length;
          if (nuevas.length > lugar) { aviso(`Son ${FOTOS_AVISO_MAX} fotos como máximo: se agregan las primeras ${lugar}.`, 'error'); nuevas = nuevas.slice(0, lugar); }
          nuevas.forEach((archivo) => elegidas.push({ archivo, url: URL.createObjectURL(archivo) }));
          input.value = '';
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
      botones: [
        { texto: 'Cancelar', valor: null },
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

const FOTOS_AVISO_MAX = 5; // el servidor no acepta más

/** "Aviso entregado · ver fotos · 📤 Compartir": un solo link (la carpeta del aviso con todas sus fotos). */
function marcaFotosAviso(t) {
  const ids = String(t.fotoAvisoId || '').split(',').filter(Boolean);
  const link = t.fotosCarpetaId ? `https://drive.google.com/drive/folders/${encodeURIComponent(t.fotosCarpetaId)}`
    : `https://drive.google.com/file/d/${encodeURIComponent(ids[0] || '')}/view`;
  const texto = ids.length > 1 ? `ver las ${ids.length} fotos` : 'ver foto';
  return `<span class="marca verde">Aviso entregado · <a href="${link}" target="_blank" rel="noopener">${texto}</a>
    · <button type="button" class="compartir-fotos" data-compartir-fotos="${esc(t.id)}">📤 Compartir</button></span>`;
}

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
        botones: [{ texto: 'Cancelar', valor: false }, { texto: '📤 Compartir', valor: true, clase: 'verde' }],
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
    if (turno === estado.turno && !previo) c.innerHTML = `<p class="vacio">${esc(e.message)}</p>`;
  } finally { cargando(false); }
}

/** Mis trabajos: la última planilla de cada edificio de hoy (para "N observaciones de la última fumigación"). */
const previasPedidas = new Set();
function traerPreviasMias(lista) {
  const faltan = lista.filter((t) => t.estado === 'PENDIENTE' && llevaPlanilla(t) && t.fecha <= hoy() && !previasPedidas.has(t.id));
  if (!faltan.length) return;
  faltan.forEach((t) => previasPedidas.add(t.id));
  Promise.all(faltan.map((t) => traerPlanillaPrevia(t.id))).then(() => {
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
  let html = '<h2 class="dia">Mis trabajos</h2><div class="dias" id="mis-dias">' + dias.map((f) => {
    const nombre = f === h ? 'Hoy' : f === manana ? 'Mañana' : fechaLinda(f).split(' ').slice(0, 2).join(' ');
    const n = cuantas(f);
    return `<button type="button" class="dia-btn ${f === dia ? 'activo' : ''}" data-dia="${f}">${esc(nombre)}
      <small>${n ? n + (n === 1 ? ' tarea' : ' tareas') : 'sin tareas'}</small></button>`;
  }).join('') + '</div>';
  // Las del día elegido: pendientes y, abajo, las hechas de ese día (en verde).
  const delDia = estado.misTareas.filter((t) => t.fecha === dia && (t.estado === 'PENDIENTE' || t.estado === 'HECHA'));
  // Pendientes en el orden del recorrido: las sin horario o con rango se suben o bajan (igual que los operarios).
  const pendDia = ordenDelDia(delDia.filter((t) => t.estado === 'PENDIENTE'));
  const hechasDia = delDia.filter((t) => t.estado === 'HECHA').sort(porHorario);
  const mueve = pendDia.length > 1 && pendDia.some((t) => !t.horario);
  html += `<h3 class="grupo">${esc(fechaLinda(dia))}</h3>`;
  if (mueve) html += `<p class="ayuda-orden">ⓘ Las tareas sin horario${pendDia.some((t) => t.rangoDesde) ? ' o con rango horario' : ''} las podés subir o bajar.</p>`;
  html += pendDia.length || hechasDia.length
    ? pendDia.map((t, i) => tarjetaTarea(t, { mov: mueve && !t.horario ? { subir: i > 0, bajar: i < pendDia.length - 1 } : null })).join('')
      + hechasDia.map((t) => tarjetaTarea(t)).join('')
    : '<p class="vacio">No tenés tareas este día. Tocá "+ Tarea" para agregar una.</p>';
  // Abajo: solo las que quedaron pendientes de días anteriores.
  if (atrasadas.length) {
    html += '<h3 class="grupo atrasadas">Pendientes de días anteriores</h3>';
    let ultima = '';
    atrasadas.forEach((t) => {
      if (t.fecha !== ultima) { html += `<div class="sub-fecha">${esc(fechaLinda(t.fecha))}</div>`; ultima = t.fecha; }
      html += tarjetaTarea(t);
    });
  }
  c.innerHTML = html;
  estado.redibujarMis = () => dibujarMisTrabajos(c, tareas);
  $$('button[data-mov]', c).forEach((b) => b.onclick = () => moverTarea(b.dataset.id, Number(b.dataset.mov), 'mis'));
  $$('#mis-dias .dia-btn', c).forEach((b) => b.onclick = () => {
    estado.misDia = b.dataset.dia;
    dibujarMisTrabajos(c, tareas);
  });
  const activo = $('#mis-dias .activo', c);
  if (activo) activo.scrollIntoView({ block: 'nearest', inline: 'nearest' });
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
  const v = t || pre || {
    fecha: params.get('fecha') || hoy(), operarioId: params.get('op') || '', tipo: 'FUMIGACION', horario: '',
    clienteId: '', clienteTipo: 'MANUAL', nombre: '', direccion: '', conPlanilla: false, seCobra: false, monto: null,
    comprobante: '', aviso: 'NO', avisoProximo: '', nota: '', detalleAviso: '', titulo: '',
  };
  let cliente = v.clienteId ? (estado.clientes.find((x) => x.id === v.clienteId) ||
    { id: v.clienteId, tipo: v.clienteTipo, nombre: v.nombre, direccion: v.direccion, importe: v.monto, recibo: v.comprobante === 'RECIBO' }) : null;
  let manual = !v.clienteId && !!(v.nombre || v.direccion);

  // Horario: puntual, "Sin horario" o rango ("se puede hacer de tal hora a tal hora").
  const modoHora0 = v.rangoDesde ? 'RANGO' : v.horario ? 'HORA'
    : (base ? (v.sinHorario || !HORA_OBLIGATORIA.includes(v.tipo)) : false) ? 'SIN' : '';
  const opciones = [...estado.operarios.filter((o) => o.habilitado || o.id === v.operarioId), { id: DUENO, nombre: 'Yo (Mis trabajos)' }];
  const [proxFecha, proxHora] = (() => {
    const m = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}:\d{2})$/.exec(v.avisoProximo || '');
    return m ? [`${m[3]}-${m[2]}-${m[1]}`, m[4]] : ['', ''];
  })();

  c.innerHTML = `<h2 class="dia">${t ? 'Editar tarea' : 'Nueva tarea'}</h2>
  <div id="tanda"></div>
  <form id="form-tarea" class="panel" novalidate>
    <div class="fila-2">
      <div class="campo"><label for="f-op">Para</label>
        <select id="f-op" required ${tanda.length ? 'disabled' : ''}><option value="">Elegí…</option>${opciones.map((o) =>
          `<option value="${esc(o.id)}" ${o.id === v.operarioId ? 'selected' : ''}>${esc(o.nombre)}</option>`).join('')}</select></div>
      <div class="campo"><label for="f-fecha">Día</label>
        <input type="date" id="f-fecha" min="${hoy()}" value="${esc(v.fecha)}" required ${tanda.length ? 'disabled' : ''}></div>
    </div>
    <div class="campo"><span class="etiqueta">Tipo de tarea</span><div class="segmentos" id="f-tipo">
      ${Object.entries(TIPOS).map(([k, n]) => `<label><input type="radio" name="tipo" value="${k}" ${v.tipo === k ? 'checked' : ''}>${n}</label>`).join('')}
    </div></div>
    <div class="campo" data-solo="MANUAL"><span class="etiqueta">¿Qué trabajo es?</span><div class="segmentos" id="f-que">
      <label><input type="radio" name="manualQue" value="FUMIGACION">Fumigación</label>
      <label><input type="radio" name="manualQue" value="TANQUE">Limpieza de tanque</label>
      <label><input type="radio" name="manualQue" value="OTRA" ${base && base.tipo === 'MANUAL' ? 'checked' : ''}>Otra cosa</label></div>
      <div class="ayuda" id="que-falta" style="color:var(--rojo);font-weight:600"></div></div>
    <div class="campo" data-solo="MANUAL"><label for="f-titulo">¿Qué hay que hacer?</label>
      <input type="text" id="f-titulo" maxlength="120" placeholder="Ej.: Comprar veneno en el depósito" value="${esc(v.titulo)}"></div>
    <div class="campo"><label for="f-buscar">Cliente <span class="ayuda" data-solo="MANUAL">(opcional)</span></label>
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
      <div class="ayuda" id="hora-falta" style="color:var(--rojo);font-weight:600"></div></div>
    <div class="campo" data-solo="FUMIGACION"><span class="etiqueta">¿Va con planilla de control?</span><div class="segmentos">
      <label><input type="radio" name="planilla" value="NO" ${base && !v.conPlanilla ? 'checked' : ''}>No</label>
      <label><input type="radio" name="planilla" value="SI" ${base && v.conPlanilla ? 'checked' : ''}>Sí, con planilla</label></div>
      <div class="ayuda" id="planilla-falta" style="color:var(--rojo);font-weight:600"></div></div>
    <div class="campo" data-no="AVISO"><span class="etiqueta">¿Se cobra?</span><div class="segmentos">
      <label><input type="radio" name="cobra" value="NO" ${base && !v.seCobra ? 'checked' : ''}>No se cobra</label>
      <label><input type="radio" name="cobra" value="SI" ${base && v.seCobra ? 'checked' : ''}>Sí, se cobra</label></div>
      <div class="ayuda" id="cobra-falta" style="color:var(--rojo);font-weight:600"></div></div>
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
      <div class="fila-2" id="aviso-mano">
        <div class="campo"><label for="f-prox-fecha">Próximo servicio: día</label><input type="date" id="f-prox-fecha" value="${esc(proxFecha)}"></div>
        <div class="campo"><span class="etiqueta">Hora</span>${campoHora('f-prox-hora', proxHora)}</div>
      </div>
    </div>
    <div class="campo"><label for="f-nota">Nota (opcional)</label>
      <textarea id="f-nota" maxlength="500">${esc(v.nota)}</textarea>
      <p class="ayuda oculto" id="f-nota-guardada">📌 Es la nota guardada de este cliente: podés cambiarla o borrarla (si la borrás, se olvida).</p></div>
    <div class="dato-previo oculto" id="f-obs-prev"></div>
    <div class="botonera">
      <button type="button" class="btn" id="f-cancelar">Cancelar</button>
      ${t ? '' : '<button type="button" class="btn" id="f-agregar">+ Agregar otra</button>'}
      <button type="submit" class="btn primario" id="btn-guardar">${t ? 'Guardar cambios' : 'Guardar tarea'}</button>
    </div>
  </form>`;

  const form = $('#form-tarea');
  conectarHoras(form);
  ajustarTextos(form);
  const tipoSel = () => form.querySelector('input[name=tipo]:checked').value;
  const modoHora = () => { const r = form.querySelector('input[name=modoHora]:checked'); return r ? r.value : ''; };
  const cobraRespondido = () => !!form.querySelector('input[name=cobra]:checked');
  const cobra = () => cobraRespondido() && form.querySelector('input[name=cobra]:checked').value === 'SI';
  const tipoCliente = () => (cliente ? cliente.tipo : (manual && $('#f-cat') ? $('#f-cat').value : 'MANUAL'));
  const tieneCliente = () => ['CONSORCIO', 'SERVICIO'].includes(tipoCliente());
  const avisoSel = () => form.querySelector('input[name=aviso]:checked').value;
  const esConsorcio = () => (cliente ? cliente.tipo : (manual ? $('#f-cat') && $('#f-cat').value : '')) === 'CONSORCIO';

  function dibujarCliente() {
    const box = $('#cliente-box');
    if (cliente) {
      box.innerHTML = `<div class="cliente-elegido"><div><strong>${esc(cliente.nombre)}</strong>
        ${cliente.direccion !== cliente.nombre ? `<br><small>${esc(cliente.direccion)}</small>` : ''}
        <br><small>${cliente.tipo === 'CONSORCIO' ? 'Consorcio' : cliente.tipo === 'SERVICIO' ? 'Servicio' : 'Otro'}${cliente.propio ? ' · cargado a mano antes' : ''}${cliente.importe != null ? ' · ' + esc(plata(cliente.importe)) : ''}${cliente.recibo ? ' · RECIBO' : ''}</small></div>
        <button type="button" class="btn chico" id="cli-cambiar">Cambiar</button></div>`;
      $('#cli-cambiar').onclick = () => { cliente = null; manual = false; dibujarCliente(); actualizar(); $('#f-buscar').focus(); };
      return;
    }
    if (manual) {
      box.innerHTML = `<div class="fila-2">
        <input type="text" id="f-nombre" placeholder="Nombre / razón social" value="${esc(v.nombre)}" aria-label="Nombre">
        <input type="text" id="f-direccion" placeholder="Dirección" value="${esc(v.direccion)}" aria-label="Dirección"></div>
        <div class="fila-2" style="margin-top:.5rem"><select id="f-cat" aria-label="Tipo de cliente">
          <option value="MANUAL" ${v.clienteTipo === 'MANUAL' ? 'selected' : ''}>Otro</option>
          <option value="CONSORCIO" ${v.clienteTipo === 'CONSORCIO' ? 'selected' : ''}>Consorcio</option>
          <option value="SERVICIO" ${v.clienteTipo === 'SERVICIO' ? 'selected' : ''}>Servicio</option></select></div>
        <button type="button" class="btn chico btn-cambio" id="cli-buscar">🔍 Mejor buscarlo en la lista de clientes</button>`;
      $('#cli-buscar').onclick = () => { manual = false; dibujarCliente(); actualizar(); };
      // Al salir del campo se ve cómo queda escrito (mayúscula y "N°").
      $('#f-direccion').onblur = (e) => { e.target.value = formaDireccion(e.target.value); };
      $('#f-nombre').onblur = (e) => { e.target.value = formaNombre(e.target.value, $('#f-direccion').value); };
      $('#f-cat').onchange = actualizar;
      return;
    }
    box.innerHTML = `<div class="buscador"><input type="text" id="f-buscar" autocomplete="off"
        placeholder="Escribí calle, número o nombre…" aria-label="Buscar cliente">
      <div class="sugerencias oculto" id="sug"></div></div>
      <button type="button" class="btn chico btn-cambio" id="cli-manual">✍️ No está en la lista: cargarlo a mano</button>
      <button type="button" class="btn chico btn-cambio" id="cli-refrescar">🔄 Actualizar clientes (si recién lo agregaste a la hoja)</button>`;
    const inp = $('#f-buscar'), sug = $('#sug');
    $('#cli-refrescar').onclick = async (e) => {
      const b = e.currentTarget; b.disabled = true; b.textContent = '⏳ Leyendo la hoja de clientes (unos 30 segundos)…';
      try {
        const antes = estado.clientes.length;
        const r = await llamar('clientes.refrescar', { soloSiCambio: true });
        await asegurarClientes(); // por si la lectura automática ya los trajo y esta pantalla tenía la lista vieja
        if (r && r.actualizado === false && estado.clientes.length === antes) { aviso('La hoja de clientes no cambió: ya estaba al día ✓', 'ok'); return; }
        const nuevos = estado.clientes.length - antes;
        aviso(nuevos > 0 ? `Clientes actualizados ✓ (${nuevos} nuevo${nuevos > 1 ? 's' : ''})` : 'Clientes actualizados ✓', 'ok');
        if (inp.value.trim()) inp.oninput();
      } catch (err) { aviso(err.message, 'error'); } finally {
      b.disabled = false; b.textContent = '🔄 Actualizar clientes (si recién lo agregaste a la hoja)'; }
    };
    let lista = [];
    const elegir = (cl) => {
      cliente = cl; manual = false;
      // Precarga monto y recibo/factura desde la hoja.
      if (cl.importe != null) $('#f-monto').value = cl.importe;
      const comp = form.querySelector(`input[name=comp][value=${cl.recibo ? 'RECIBO' : 'FACTURA'}]`);
      if (comp) comp.checked = true;
      // Nota con teléfono guardada de este cliente: se precarga (se puede cambiar o borrar).
      const guardada = !t && (estado.notasClientes || {})['CLI:' + cl.id];
      if (guardada && !$('#f-nota').value.trim()) {
        $('#f-nota').value = guardada; form.dataset.notaGuardada = guardada;
        $('#f-nota-guardada').classList.remove('oculto');
      }
      dibujarCliente(); actualizar(); mostrarObsPrevia();
    };
    inp.oninput = () => {
      lista = buscarClientes(inp.value);
      if (!lista.length) { sug.innerHTML = inp.value.length >= 2 ? '<div class="sec">Sin resultados — usá "Cargar a mano"</div>' : ''; sug.classList.toggle('oculto', inp.value.length < 2); return; }
      let html = '', sec = '';
      lista.forEach((cl, i) => {
        if (cl.tipo !== sec) { sec = cl.tipo; html += `<div class="sec">${sec === 'CONSORCIO' ? 'Consorcios' : sec === 'SERVICIO' ? 'Servicios' : 'Otros'}</div>`; }
        html += `<button type="button" data-i="${i}"><strong>${esc(cl.nombre)}</strong>${cl.direccion !== cl.nombre ? ' — ' + esc(cl.direccion) : ''}
          <br><small>${cl.importe != null ? esc(plata(cl.importe)) : 'sin importe'}${cl.recibo ? ' · RECIBO' : ''}${cl.propio ? ' · cargado a mano' : ''}</small>${cl.propio ? `<span class="quitar-cli" data-quitar="${i}" title="Quitar de la lista">✕ quitar</span>` : ''}</button>`;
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
    $('#cli-manual').onclick = () => { manual = true; v.nombre = inp.value; dibujarCliente(); actualizar(); };
  }

  function actualizar() {
    const tipo = tipoSel();
    $$('[data-solo]', form).forEach((el) => el.classList.toggle('oculto', el.dataset.solo !== tipo));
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
    const faltaCobra = (tieneCliente() || tipo === 'MANUAL') && !cobraRespondido();
    // Si se cobra, sin valor no se carga.
    const faltaMonto = cobra() && !(Number($('#f-monto').value) > 0);
    $('#cobra-falta').textContent = faltaCobra ? 'Falta responder: ¿se cobra o no?' : faltaMonto ? 'Falta completar el valor a cobrar.' : '';
    // Otra tarea: hay que decir qué trabajo es (si es fumigación o tanque, se convierte en esa tarea).
    const faltaQue = tipo === 'MANUAL' && !form.querySelector('input[name=manualQue]:checked');
    $('#que-falta').textContent = faltaQue ? 'Falta responder: ¿es fumigación, limpieza de tanque u otra cosa?' : '';
    // Fumigación de consorcio: "¿Va con planilla?" sí o sí. Las demás arrancan en "No".
    // (el "No" puesto solo se saca si después pasa a ser consorcio, para que pregunte)
    if (esConsorcio() && form.dataset.planillaAuto) { form.querySelectorAll('input[name=planilla]').forEach((x) => { x.checked = false; }); delete form.dataset.planillaAuto; }
    if (tipo === 'FUMIGACION' && !esConsorcio() && !form.querySelector('input[name=planilla]:checked')) {
      form.querySelector('input[name=planilla][value=NO]').checked = true; form.dataset.planillaAuto = '1';
    }
    const faltaPlanilla = tipo === 'FUMIGACION' && esConsorcio() && !form.querySelector('input[name=planilla]:checked');
    $('#planilla-falta').textContent = faltaPlanilla ? 'Falta responder: ¿va con planilla o no?' : '';
    const bloqueado = faltaHora || faltaCobra || faltaMonto || faltaQue || faltaPlanilla;
    // Con tanda y el formulario sin empezar: "Guardar" guarda solo las de la tanda.
    const soloTanda = tanda.length && formVacio();
    const n = soloTanda ? tanda.length : tanda.length + 1;
    $('#btn-guardar').disabled = soloTanda ? false : bloqueado;
    $('#btn-guardar').textContent = t ? 'Guardar cambios' : !tanda.length ? 'Guardar tarea' : n === 1 ? 'Guardar 1 tarea' : `Guardar las ${n}`;
    if ($('#f-agregar')) $('#f-agregar').disabled = bloqueado;
    $('#btn-guardar').title = soloTanda ? '' : faltaHora ? 'Falta elegir el horario o "Sin horario"' : faltaCobra ? 'Falta responder si se cobra'
      : faltaMonto ? 'Falta el valor a cobrar' : faltaQue ? 'Falta decir qué trabajo es' : faltaPlanilla ? 'Falta responder si va con planilla' : '';
    $('#cobro-box').classList.toggle('oculto', !cobra());
    const cons = esConsorcio();
    $('#aviso-box').classList.toggle('oculto', !cons || tipo === 'TANQUE' || avisoSimple);
    $('#aviso-mano').classList.toggle('oculto', avisoSel() !== 'MANO');
    $('#aviso-ayuda').textContent = avisoSel() === 'MANO' ? 'El operario lo ve resaltado con la fecha y hora que pongas.'
      : avisoSel() === 'IMPRESO' ? 'El operario lo ve en rojo y resaltado.' : '';
  }

  /** Limpieza de tanque: la última observación de ese cliente, apenas se elige (dato aparte). */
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
      box.innerHTML = o ? `🕘 <strong>Última observación de la limpieza anterior (${esc(fechaCorta(o.fecha))}):</strong> ${esc(o.texto)}` : '';
      box.classList.toggle('oculto', !o);
    } catch { box.classList.add('oculto'); }
  }
  form.addEventListener('change', (e) => { if (e.target.name === 'tipo') mostrarObsPrevia(); });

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
    // "Otra tarea" que en realidad es fumigación o limpieza de tanque: pasa a ser esa tarea
    // (con cliente, horario, planilla, "Comencé / Finalizar"…). Lo que se escribió va a la nota.
    if (e.target.name === 'planilla') delete form.dataset.planillaAuto; // lo eligió Darío
    if (e.target.name === 'manualQue' && e.target.value !== 'OTRA') {
      const nuevo = e.target.value;
      const escrito = $('#f-titulo').value.trim();
      if (escrito && !$('#f-nota').value.toUpperCase().includes(escrito.toUpperCase())) {
        $('#f-nota').value = (escrito + ($('#f-nota').value ? ' — ' + $('#f-nota').value : '')).toUpperCase();
        $('#f-nota').dispatchEvent(new Event('input'));
      }
      $('#f-titulo').value = '';
      e.target.checked = false;
      form.querySelector(`input[name=tipo][value=${nuevo}]`).checked = true;
      aviso(`Se carga como ${TIPOS[nuevo]}: completá el cliente y el horario.`, 'ok');
    }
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
    box.innerHTML = `<div class="panel tanda">
      <div class="tanda-tit">Ya cargadas en esta tanda (${tanda.length}) · ${esc(nombreOperario(tanda[0].operarioId))} · ${esc(fechaLinda(tanda[0].fecha))}</div>
      ${tanda.map((d, i) => `<div class="tanda-item"><div><strong>${esc(TIPOS[d.tipo])}</strong>${d.horario || d.rangoDesde ? ' · ' + esc(textoHora(d)) : ''}
        <br><small>${esc(d.titulo || d.nombre || d.direccion)}${d.seCobra ? ' · cobrar ' + esc(plata(d.monto)) : ''}</small></div>
        <button type="button" class="btn chico" data-corregir="${i}">✎ Corregir</button>
        <button type="button" class="btn chico peligro" data-sacar="${i}" aria-label="Sacar de la tanda">✕</button></div>`).join('')}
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
      // Borró el teléfono de la nota guardada de este cliente: se olvida.
      olvidarNota: !!form.dataset.notaGuardada && !tieneTelefono($('#f-nota').value),
      conPlanilla: tipo === 'FUMIGACION' && !!form.querySelector('input[name=planilla][value=SI]:checked'),
      seCobra: cobra(),
      titulo: tipo === 'MANUAL' ? $('#f-titulo').value.trim().toUpperCase() : '',
      detalleAviso: tipo === 'AVISO' && $('#f-detalle-aviso') ? $('#f-detalle-aviso').value.trim().toUpperCase() : '',
    };
    if (cliente) {
      Object.assign(d, { clienteId: cliente.id, clienteTipo: cliente.tipo, nombre: cliente.nombre, direccion: cliente.direccion });
    } else if (manual) {
      const dir = formaDireccion($('#f-direccion').value);
      Object.assign(d, { clienteId: '', clienteTipo: $('#f-cat').value, nombre: formaNombre($('#f-nombre').value, $('#f-direccion').value), direccion: dir });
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
      const f = $('#f-prox-fecha').value, h = $('#f-prox-hora').value;
      if (!f || !h) return aviso('Poné día y hora del próximo servicio para el aviso a mano', 'error');
      d.avisoProximo = `${fechaCorta(f)} ${h}`;
    }
    // Controles antes de mandar (el backend también controla).
    if (!d.operarioId) return aviso('Elegí para quién es la tarea', 'error');
    if (!d.fecha || d.fecha < hoy()) return aviso('Elegí un día de hoy en adelante', 'error');
    if (HORA_OBLIGATORIA.includes(tipo) && !modoHora()) return aviso('Falta elegir: un horario, "Sin horario" o un rango horario', 'error');
    if (modoHora() === 'HORA' && !d.horario) return aviso('Falta elegir la hora', 'error');
    if (modoHora() === 'RANGO' && (!d.rangoDesde || !d.rangoHasta)) return aviso('Falta elegir de qué hora a qué hora', 'error');
    if (modoHora() === 'RANGO' && d.rangoDesde >= d.rangoHasta) return aviso('La hora "hasta" tiene que ser después de "desde"', 'error');
    if ((['CONSORCIO', 'SERVICIO'].includes(d.clienteTipo) || tipo === 'MANUAL') && !cobraRespondido()) return aviso('Falta responder si se cobra', 'error');
    if (d.seCobra && !(d.monto > 0)) return aviso('Falta completar el valor a cobrar', 'error');
    if (tipo === 'MANUAL' && !d.titulo) return aviso('Escribí qué hay que hacer', 'error');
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
    // Guardado "por detrás": la tarea se ve al instante con "Guardando…" y se manda al servidor.
    const id = t ? t.id : crypto.randomUUID();
    const provisional = { ...(t || {}), ...d, id, estado: t ? t.estado : 'PENDIENTE', _guardando: true };
    tareaEnviando(provisional);
    estado.diaElegido = d.fecha; estado.misDia = d.fecha;
    const dd = deIso(d.fecha); estado.mesVisto = new Date(dd.getFullYear(), dd.getMonth(), 1, 12);
    location.hash = d.operarioId === DUENO ? '#/mis' : '#/agenda';
    enviarTarea(!!t, id, d, t);
  };
}

/** Manda la tarea al servidor. Si falla, ofrece reintentar; si se descarta, vuelve como estaba. */
async function enviarTarea(esEdicion, id, d, original) {
  try {
    const real = esEdicion ? await llamar('tareas.editar', { id, cambios: d }) : await llamar('tareas.crear', { id, ...d });
    tareaEnviada(id, real);
    aviso(esEdicion ? 'Cambios guardados' : 'Tarea guardada', 'ok');
    refrescarInicio();
  } catch (e) {
    const r = await dialogo({
      titulo: esEdicion ? 'No se pudieron guardar los cambios' : 'No se pudo guardar la tarea',
      html: `<p>${esc(e.message)}</p><p class="ayuda">${esc(d.titulo || d.nombre || d.direccion || '')} — ${esc(fechaCorta(d.fecha))}</p>`,
      botones: [{ texto: 'Descartar', valor: 'no' }, { texto: 'Reintentar', valor: 'si', clase: 'primario' }],
    });
    if (r === 'si') return enviarTarea(esEdicion, id, d, original);
    tareaEnviada(id, original); // nueva: desaparece; edición: vuelve como estaba
    aviso(esEdicion ? 'Cambios descartados' : 'Tarea descartada');
  }
  redibujarListas();
}

/** Tanda de tareas nuevas: se ven al instante con "Guardando…" y se mandan una por una por detrás. */
function guardarTanda(lista) {
  const items = lista.map((d) => ({ id: crypto.randomUUID(), d }));
  items.forEach(({ id, d }) => tareaEnviando({ ...d, id, estado: 'PENDIENTE', _guardando: true }));
  const primera = lista[0];
  estado.diaElegido = primera.fecha; estado.misDia = primera.fecha;
  const dd = deIso(primera.fecha); estado.mesVisto = new Date(dd.getFullYear(), dd.getMonth(), 1, 12);
  location.hash = primera.operarioId === DUENO ? '#/mis' : '#/agenda';
  enviarTanda(items);
}

async function enviarTanda(items) {
  const fallaron = [];
  let error = '';
  for (const it of items) {
    try {
      tareaEnviada(it.id, await llamar('tareas.crear', { id: it.id, ...it.d }));
    } catch (e) { fallaron.push(it); error = e.message; }
  }
  if (!fallaron.length) {
    aviso(items.length === 1 ? 'Tarea guardada' : `Se guardaron las ${items.length} tareas`, 'ok');
    refrescarInicio();
  } else {
    const r = await dialogo({
      titulo: fallaron.length === 1 ? 'No se pudo guardar 1 tarea' : `No se pudieron guardar ${fallaron.length} tareas`,
      html: `<p>${esc(error)}</p><ul>${fallaron.map((it) => `<li>${esc(it.d.titulo || it.d.nombre || it.d.direccion || '')} — ${esc(fechaCorta(it.d.fecha))}</li>`).join('')}</ul>`,
      botones: [{ texto: 'Descartar', valor: 'no' }, { texto: 'Reintentar', valor: 'si', clase: 'primario' }],
    });
    if (r === 'si') return enviarTanda(fallaron);
    fallaron.forEach((it) => tareaEnviada(it.id, null));
    aviso(fallaron.length === 1 ? 'Tarea descartada' : `${fallaron.length} tareas descartadas`);
  }
  redibujarListas();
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
  let html = '';
  estado.solicitudes.forEach((s) => {
    const op = estado.operarios.find((o) => o.id === s.operarioId);
    html += `<div class="solicitud"><strong>Nuevo celular (${esc(s.modelo)}) quiere entrar como ${esc(s.operarioNombre)}</strong>
      <div class="ayuda" style="color:inherit">Pedido: ${esc(fechaCorta(s.solicitadoEn.substring(0, 10)))} ${esc(horaDe(s.solicitadoEn))}
      ${op && op.dispositivoEstado === 'AUTORIZADO' ? ' · Si lo autorizás, se desactiva el celular anterior (' + esc(op.modelo) + ').' : ''}</div>
      <div class="acciones"><button type="button" class="btn verde" data-sol="${esc(s.id)}" data-ok="1">Autorizar</button>
      <button type="button" class="btn peligro" data-sol="${esc(s.id)}" data-ok="0">Rechazar</button></div></div>`;
  });
  html += '<h2 class="dia">Operarios</h2><div class="grilla-op">';
  estado.operarios.forEach((o) => {
    const est = { AUTORIZADO: 'Celular autorizado', SIN_CELULAR: 'Sin celular todavía', DESACTIVADO: 'Celular desactivado', PENDIENTE: 'Esperando autorización' }[o.dispositivoEstado] || o.dispositivoEstado;
    html += `<div class="op ${o.habilitado ? '' : 'inhabilitado'}"><h3>${esc(o.nombre)}${o.habilitado ? '' : ' (inhabilitado)'}</h3>
      <div class="dato">Celular: ${esc(o.modelo || '—')} · ${esc(est)}</div>
      <div class="dato">Última sincronización: ${o.ultimaSync ? esc(fechaCorta(o.ultimaSync.substring(0, 10)) + ' ' + horaDe(o.ultimaSync)) : '—'}</div>
      ${o.dispositivoEstado === 'AUTORIZADO' ? `<div class="dato version-op">${lineaVersionOperario(o)}</div>` : ''}
      <div class="acciones" style="display:flex;gap:.4rem;flex-wrap:wrap;margin-top:.6rem">
        <button type="button" class="btn chico" data-ren="${esc(o.id)}">Editar nombre</button>
        <button type="button" class="btn chico ${o.habilitado ? 'peligro' : 'verde'}" data-hab="${esc(o.id)}">${o.habilitado ? 'Inhabilitar' : 'Habilitar'}</button>
      </div></div>`;
  });
  html += '</div><button type="button" class="btn primario" id="op-nuevo" style="margin-top:.8rem">➕ Agregar operario</button>';
  html += `<h2 class="dia">Equipos con tu sesión abierta</h2><div class="panel">${sesiones.map((s) =>
    `<div style="display:flex;align-items:center;gap:.5rem;padding:.4rem 0;border-bottom:1px solid var(--borde)">
      <div style="flex:1"><strong>${esc(s.equipo)}</strong>${s.id === yo.sesionId ? ' (este equipo)' : ''}${s.esCasa ? ' · PC de casa' : ''}
      <br><small class="ayuda">Último uso: ${esc(fechaCorta(s.ultimoUso.substring(0, 10)) + ' ' + horaDe(s.ultimoUso))}</small></div>
      <button type="button" class="btn chico peligro" data-ses="${esc(s.id)}">${s.id === yo.sesionId ? 'Salir' : 'Cerrar sesión'}</button></div>`).join('') || '<p class="vacio">—</p>'}
    <label class="check" style="margin-top:.6rem"><input type="checkbox" id="es-casa" ${yo.esCasa ? 'checked' : ''}> Este equipo es la PC de casa (ahí aparecen los pedidos para el Excel)</label>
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
      titulo: '➕ Agregar operario',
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
    ejecutar(() => llamar('operarios.crear', { nombre }), `${nombre} agregado ✓`, vistaOperarios);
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
  let html = `<h2 class="dia">Pendientes de pago</h2>`;
  if (!lista.length) html += '<p class="vacio">No hay nada pendiente de cobro.</p>';
  else html += `<p class="ayuda">${lista.length} trabajo(s) sin cobrar · Total ${esc(plata(total))}</p>`;
  html += lista.map((t) => `<article class="tarea atrasada"><div class="fila1">
      <span class="hora">${esc(fechaCorta(t.fecha))}</span><span class="tipo">${esc(nombreOperario(t.operarioId))}</span>
      <span class="estado atrasada">${esc(plata(t.monto))}</span></div>
      <div class="titulo">${esc(t.nombre || t.direccion || t.titulo)}</div>
      ${t.nombre && t.direccion && t.direccion !== t.nombre ? `<div class="detalle">${esc(t.direccion)}</div>` : ''}
      <div class="marcas"><span class="marca">${t.comprobante === 'RECIBO' ? 'Recibo' : 'Factura'}</span></div>
      <div class="acciones"><button type="button" class="btn verde chico" data-cob="${esc(t.id)}">✓ Marcar cobrado</button></div></article>`).join('');
  c.innerHTML = html;
  $$('button[data-cob]', c).forEach((b) => b.onclick = async () => {
    const t = lista.find((x) => x.id === b.dataset.cob);
    if (!(await confirmar(`¿Marcar cobrado ${plata(t.monto)}?`, t.nombre || t.direccion, 'Sí, cobrado', 'No'))) return;
    // Al instante: sale de la lista; se manda por detrás y, si falla, vuelve.
    const resto = lista.filter((x) => x !== t);
    guardarMemoria('tareas.pendientesDePago', {}, resto);
    if (c.dataset.vista === 'cobros') dibujarCobros(c, resto);
    aviso('Marcado como cobrado ✓', 'ok');
    try {
      await llamar('tareas.confirmarCobro', { id: t.id });
      refrescarInicio();
    } catch (e) {
      aviso('No se pudo marcar como cobrado: ' + e.message, 'error');
      guardarMemoria('tareas.pendientesDePago', {}, lista);
      if (c.dataset.vista === 'cobros') dibujarCobros(c, lista);
    }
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
function lineaVersionOperario(o) {
  const u = infoUltima;
  if (!o.versionApp) {
    return `Versión: anterior a 1.0.23${u ? ' · <span class="ver-mal">⚠️ Desactualizada</span>' : ''}`;
  }
  // Dos números distintos: las pantallas (se bajan solas con wifi) y el APK (hay que instalarlo).
  const txt = `Pantallas ${esc(o.versionApp)}${o.versionApk ? ` · APK ${esc(o.versionApk)}` : ''}`;
  if (!u || !u.web) return txt;
  const faltas = [];
  if (compararVer(o.versionApp, u.web.version) < 0) faltas.push(`⚠️ Faltan las pantallas nuevas (${esc(u.web.version)}): se bajan solas con wifi`);
  if (u.apk && o.versionApk && compararVer(o.versionApk, u.apk.version) < 0) faltas.push(`⚠️ Falta instalar el APK ${esc(u.apk.version)}`);
  if (!faltas.length) return `${txt} · <span class="ver-ok">✅ Al día</span>`;
  return `${txt}${faltas.map((f) => `<br><span class="ver-mal">${f}</span>`).join('')}`;
}

async function vistaResumen(fecha) {
  const c = $('#contenido');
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

/** Una línea por tarea: qué pasó, cobro, planilla y aviso. */
function lineaResumen(t) {
  const titulo = t.tipo === 'MANUAL' ? String(t.titulo || '').toUpperCase() : (t.nombre || t.direccion);
  const sinHacer = t.estado === 'PENDIENTE' && t.fecha < hoy();
  const est = t.estado === 'HECHA' ? `<span class="r-est ok">✓ Hecha${t.hechaEn ? ' ' + esc(horaDe(t.hechaEn)) : ''}</span>`
    : t.estado === 'PASADA' ? '<span class="r-est pasada">➡️ Pasada</span>'
      : sinHacer ? '<span class="r-est mal">❌ No se hizo</span>' : '<span class="r-est pend">Pendiente</span>';
  const marcas = [];
  if (t.estado === 'PASADA') {
    // "Tarea del 16/12 pasada al 18/12" y, si la volvieron a pasar, dónde quedó al final.
    const ddmm = (f) => String(f || '').slice(8, 10) + '/' + String(f || '').slice(5, 7);
    const fin = t.destinoFinal;
    let despues = '';
    if (fin && fin.fecha !== t.pasadaA) {
      despues = fin.estado === 'HECHA' ? ` · se hizo el ${ddmm(fin.fecha)}`
        : fin.estado === 'BORRADA' ? ' · después se borró'
          : ` · ahora está para el ${ddmm(fin.fecha)}${fin.fecha === hoy() ? ' (hoy)' : ''}`;
    } else if (fin && fin.estado === 'HECHA') despues = ' · ya se hizo';
    else if (fin && fin.estado === 'BORRADA') despues = ' · después se borró';
    marcas.push(`<span class="marca amarillo">➡️ Tarea del ${esc(ddmm(t.fecha))} pasada al ${esc(ddmm(t.pasadaA))}${esc(despues)}</span>`);
  }
  if (t.estado === 'HECHA') {
    if (t.seCobra) {
      marcas.push(t.abono === 'SI' ? `<span class="marca verde">💵 Cobró ${esc(plata(t.monto))}</span>`
        : `<span class="marca rojo">No cobró ${esc(plata(t.monto))}${t.cobroConfirmado ? ' · cobrado después' : ''}</span>`);
    }
    if (t.aviso !== 'NO') marcas.push(t.avisoEntregado === 'SI' ? '<span class="marca verde">✅ Aviso entregado</span>' : '<span class="marca rojo">❌ Aviso NO entregado</span>');
    if (t.tipo === 'AVISO') {
      marcas.push(t.entregaAviso === 'FOTO'
        ? marcaFotosAviso(t)
        : '<span class="marca verde">Aviso entregado en mano</span>');
    }
    if (t.conPlanilla && !t.planillaUsada) marcas.push('<span class="marca rojo">❌ Faltó la planilla</span>');
  }
  if (t.planillaUsada && t.planillaPdfId) {
    const link = `<a href="https://drive.google.com/file/d/${encodeURIComponent(t.planillaPdfId)}/view" target="_blank" rel="noopener">ver PDF</a>`;
    marcas.push(t.conPlanilla ? `<span class="marca verde">✅ Planilla generada · ${link}</span>` : `<span class="marca amarillo">⚠️ Planilla extra · ${link}</span>`);
  } else if (t.planillaUsada) marcas.push('<span class="marca rojo">❌ Faltó la planilla (el PDF no llegó)</span>');
  const fotosT = fotosDeTarea(t);
  if (fotosT.length) marcas.push(marcaFotosTarea(t, fotosT));
  return `<div class="r-tarea ${t.estado === 'HECHA' ? 'hecha' : ''} ${t.estado === 'PASADA' ? 'r-es-pasada' : sinHacer ? 'r-es-sinhacer' : ''}"><div class="r-fila1"><span class="hora">${esc(textoHora(t))}</span><span class="r-tipo t-${t.tipo}">${esc(TIPOS[t.tipo])}</span>${est}</div>
    <div class="r-titulo">${esc(titulo || '(sin cliente)')}</div>
    ${t.nota ? `<div class="nota-t">📝 ${conWhatsapp(t.nota.toUpperCase())}</div>` : ''}
    ${t.observaciones ? `<div class="nota-t">OBSERVACIONES DEL OPERARIO: ${conWhatsapp(t.observaciones.toUpperCase())}</div>` : ''}
    ${marcas.length ? `<div class="marcas">${marcas.join('')}</div>` : ''}${listaFotosTarea(fotosT)}</div>`;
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

  let html = `<div class="res-nav">
      <button type="button" class="btn chico" data-dia="-1" ${fecha <= min ? 'disabled' : ''} aria-label="Día anterior">←</button>
      <div class="res-fecha"><h2 class="dia">Resumen · ${esc(fechaLinda(fecha))}</h2>
        <input type="date" id="res-fecha" value="${fecha}" min="${min}" max="${max}" aria-label="Elegir fecha"></div>
      <button type="button" class="btn chico" data-dia="1" ${fecha >= max ? 'disabled' : ''} aria-label="Día siguiente">→</button>
    </div>`;
  if (r.actualizado) html += '<p class="res-actualizado">🔄 Actualizado: algún operario sincronizó después del aviso de las 7:00.</p>';
  if (!tareas.length) {
    html += '<p class="vacio">No hubo tareas este día.</p>';
  } else {
    html += `<div class="res-totales">
      <div class="res-total"><strong>${hechas.length} de ${tareas.length} tareas hechas${fecha === hoy() ? ' hoy' : ''}</strong>
        <div class="barra-av"><i style="width:${Math.round(100 * hechas.length / tareas.length)}%"></i></div></div>
      ${noHechas ? `<button type="button" class="r-mal res-ir" data-ir="r-es-sinhacer"><strong>${noHechas}</strong> sin hacer ›</button>` : ''}
      ${pasadas ? `<button type="button" class="res-ir r-pasada" data-ir="r-es-pasada"><strong>${pasadas}</strong> ${pasadas === 1 ? 'pasada' : 'pasadas'} ›</button>` : ''}
      ${cobrado ? `<div class="r-ok">Cobrado <strong>${esc(plata(cobrado))}</strong></div>` : ''}
      ${noCobrado ? `<div class="r-mal">Sin cobrar <strong>${esc(plata(noCobrado))}</strong></div>` : ''}
    </div>`;
    const grupos = {};
    tareas.forEach((t) => { (grupos[t.operarioId] = grupos[t.operarioId] || []).push(t); });
    const orden = [...estado.operarios.map((o) => o.id), DUENO, ...Object.keys(grupos)].filter((id, i, a) => grupos[id] && a.indexOf(id) === i);
    orden.forEach((id) => {
      const ts = grupos[id], h = ts.filter((t) => t.estado === 'HECHA').length;
      html += `<section class="res-op"><h3><span>${esc(id === DUENO ? 'Mis trabajos' : nombreOperario(id))}</span><small>${h} de ${ts.length} hechas</small></h3>
        <div class="barra-av"><i style="width:${Math.round(100 * h / ts.length)}%"></i></div>
        ${ts.map(lineaResumen).join('')}</section>`;
    });
  }
  html += '<div id="aviso-celular" class="res-celular"></div>';
  c.innerHTML = html;
  // "1 pasada ›" / "2 sin hacer ›": lleva a esas tareas y las resalta.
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
  $$('button[data-dia]', c).forEach((b) => b.onclick = () => ir(sumarDias(fecha, Number(b.dataset.dia))));
  $('#res-fecha', c).onchange = (e) => { if (e.target.value) ir(e.target.value); };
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
    el.innerHTML = '<p class="ayuda">🔔 El aviso de las 7:00 con el resumen llega solo a tu celular (en la PC se ve acá y en la campanita).</p>';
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
    el.innerHTML = `<p class="ayuda">🔔 Este celular recibe el aviso del resumen a las 7:00 (lunes a viernes, menos feriados).</p>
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
    <button type="button" class="btn primario" id="push-activar">🔔 Recibir el aviso de las 7:00 en este celular</button>`;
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
    titulo: '🔔 Notificaciones',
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
  c.innerHTML = '<p class="vacio">Cargando…</p>';
  try {
    cargando(true);
    const r = await llamar('pedidos.listar');
    if (turno !== estado.turno) return;
    let html = '<h2 class="dia">Pedidos para el Excel</h2>';
    if (!r.pedidos.length) {
      html += '<p class="vacio">No hay pedidos pendientes. ✓</p>';
    } else {
      html += `<p class="ayuda">Copiá el pedido y pegalo en el complemento de Claude en el Excel CONCILIACION BANCARIA (hoja Facturas-Recibos).
        Cuando esté cargado, tocá "Pasado" y la lista se limpia.</p>
        <pre class="pedido-texto" id="pedido-texto">${esc(r.texto)}</pre>
        <div class="acciones">
          <button type="button" class="btn primario" id="ped-copiar">📋 Copiar pedido</button>
          <button type="button" class="btn verde" id="ped-pasado">✓ Pasado</button>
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

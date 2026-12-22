// Íconos de línea de las dos apps (diseño 21/12/2026). ESTE ARCHIVO ES EL MISMO EN LAS DOS APPS:
// se edita en operarios/www/js/iconos.js y tools/publicar-general.ps1 lo copia a general/js/.
const svg = (d) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
export const ico = {
  mas: svg('<path d="M12 5v14M5 12h14"/>'),
  abrir: svg('<path d="M9 5l7 7-7 7"/>'),
  cerrar: svg('<path d="M6 15l6-6 6 6"/>'),
  abajo: svg('<path d="M6 9l6 6 6-6"/>'),
  atras: svg('<path d="M15 5l-7 7 7 7"/>'),
  subir: svg('<path d="M12 19V5M6 11l6-6 6 6"/>'),
  bajar: svg('<path d="M12 5v14M6 13l6 6 6-6"/>'),
  pasar: svg('<path d="M4 12h15M13 6l6 6-6 6"/>'),
  si: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  no: svg('<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>'),
  puerta: svg('<path d="M7 20V4h10v16M4.5 20h15M14 12h.01"/>'),
  nota: svg('<path d="M5 4h14v11l-5 5H5zM14 20v-5h5M8.5 9h7M8.5 12.5h4"/>'),
  plata: svg('<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/>'),
  aviso: svg('<path d="M4 6h16v12H4zM4 7l8 6 8-6"/>'),
  foto: svg('<path d="M4 8h3.5L9 5.5h6L16.5 8H20v11H4z"/><circle cx="12" cy="13" r="3.3"/>'),
  lapiz: svg('<path d="M4 20l1-4L16.5 4.5l3 3L8 19z"/>'),
  ajustes: svg('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'),
  planilla: svg('<path d="M6 4h12v16H6zM9 9h6M9 12.5h6M9 16h3"/>'),
  antes: svg('<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>'),
  ver: svg('<path d="M3 12s3.500-6 9-6 9 6 9 6-3.500 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="2.500"/>'),
  compartir: svg('<circle cx="6.500" cy="12" r="2.500"/><circle cx="17" cy="6" r="2.500"/><circle cx="17" cy="18" r="2.500"/><path d="M8.800 10.800l6-3.500M8.800 13.200l6 3.500"/>'),
  borrar: svg('<path d="M5 7h14M9.500 7V4.500h5V7M7 7l1 13h8l1-13"/>'),
  lupa: svg('<circle cx="11" cy="11" r="6.500"/><path d="M16 16l4.500 4.500"/>'),
  calendario: svg('<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8.500 3v4M15.500 3v4"/>'),
};

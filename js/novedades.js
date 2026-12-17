// Lo nuevo de cada publicación: se muestra UNA vez, en el cartel "Se actualizó la app" (solo en la General).
// Al publicar algo nuevo, agregar al final una entrada con la fecha (aaaa-mm-dd, o aaaa-mm-dd-2 si hay dos el mismo día).
//   cambios:   lo nuevo en la General.
//   operarios: lo nuevo en la app de los operarios (para que Darío también se entere). El cartel de
//              los operarios es otro (operarios/www/js/novedades.js) y nunca muestra lo de la General.
export const NOVEDADES = [
  {
    id: '2026-12-17',
    cambios: [
      '📅 Mis trabajos: un cuadradito por día (Hoy, Mañana y todos los días con tareas). Al tocarlo ves solo las tareas de ese día. Abajo, las que quedaron pendientes de días anteriores.',
      '📷 Fotos de la tarea: las que agregan los operarios se ven en la Agenda, el Resumen y el buscador, con la descripción, "ver" y "📤 Compartir". Vos también tenés "📷 Agregar foto" en Mis trabajos (fumigación y tanque, después de "Comencé").',
      '💵 En tus tareas de Cobrar, el botón ahora dice "Tarea finalizada".',
      '➡️ Resumen: las tareas pasadas dicen "Tarea del 16/12 pasada al 18/12" (y dónde quedó al final), resaltadas en amarillo. Tocando "1 pasada ›" o "2 sin hacer ›" arriba, te lleva a esas tareas.',
      '✨ Cada vez que se actualice la app vas a ver este cartel con lo nuevo.',
    ],
    operarios: {
      version: '1.0.22',
      cambios: [
        '📷 Botón "Agregar foto" en fumigación y limpieza de tanque, después de "Comencé la tarea" (y con la tarea hecha). Cada foto lleva una descripción obligatoria.',
        '📅 Arriba ven todos los días que tienen tareas (antes eran hasta 12).',
        '💵 En Cobrar, el botón dice "Tarea finalizada".',
        '✨ Ellos también ven un cartel con lo nuevo de su app cuando se actualiza.',
      ],
    },
  },
];

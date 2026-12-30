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
  {
    id: '2026-12-17-2',
    cambios: [
      '⚡ La pestaña Resumen abre al instante (queda cargada de antemano, como las demás).',
      '📋 Mis trabajos: en los edificios con planilla, primero "Armar la planilla para empezar"; para finalizar hay que completarla entera.',
      '📱 Operarios: debajo de cada uno ves qué versión de la app tiene y si está ✅ al día o ⚠️ desactualizada (o si le falta instalar el APK nuevo). Los celulares la empiezan a mandar al recibir esta actualización.',
    ],
    operarios: {
      version: '1.0.23 (APK nuevo 1.0.2)',
      cambios: [
        '📶 Lo que marcan sin conexión (tareas, fotos y planillas) se manda solo cuando el celular agarra wifi, aunque tengan la app cerrada (Android lo revisa cada 15 minutos o más).',
        '📷 Fotos con la cámara y la galería nativas del celular: llegan en JPG, también las HEIC.',
        '💬 Si la nota de la tarea tiene un teléfono, el número es un botón con el logo de WhatsApp que abre el chat.',
        '📋 Edificios con planilla obligatoria: no pueden comenzar sin armar la planilla (o usar la de la vez pasada) ni finalizar sin completarla entera. Con planilla opcional, como antes.',
        '⚠️ Es un APK nuevo: la app les ofrece "Descargar" e "Instalar". NO desinstalar la app vieja.',
      ],
    },
  },
  {
    id: '2026-12-17-3',
    cambios: [
      '💬 Los teléfonos que escribís en las notas (y los del aviso y las observaciones del operario) ahora son un botón verde de WhatsApp: tocalo y se abre el chat. Sirve para escribirles o chequear que el número esté bien. En tus tareas y en las de los operarios.',
    ],
  },
  {
    id: '2026-12-18',
    cambios: [
      '🔄 En "+ Tarea", debajo del buscador de clientes: "Actualizar clientes". Si recién agregaste un cliente a la hoja, tocalo y en unos 30 segundos aparece, sin esperar la hora.',
    ],
  },
  {
    id: '2026-12-19-2',
    cambios: [
      '🎨 Diseño nuevo: fondo azul, tarjetas blancas con borde finito y franja de color, botones con contorno. En el Resumen, líneas más marcadas entre tareas y la dirección subrayada.',
      '📝 Mis trabajos (igual que los operarios): "Agregar observación" y "Agregar foto" en todas las tareas, durante y después. Al terminar, si no escribiste nada, te pregunta si querés agregar alguna.',
      '🕘 Limpieza de tanque: la última observación de ese cliente aparece en la tarjeta y al elegir el cliente en "+ Tarea".',
      '📌 Nota con teléfono: queda guardada por cliente y se precarga en la próxima tarea. Si la borrás, se olvida.',
      '➕ Operarios: botón "Agregar operario" para sumar personal.',
      '⚡ "Guardar" en la Agenda ya no trae todas las tareas: es más rápido.',
      '🔄 La app se pone al día sola cuando llega el aviso de las 7:00 y cuando volvés a abrirla.',
      '🗄️ Las tareas de más de 2 meses pasan a otra hoja (no se borra nada): el buscador las sigue encontrando.',
    ],
    operarios: {
      version: '1.0.24 (APK nuevo 1.0.3)',
      cambios: [
      'Mismo diseño nuevo. Observación y fotos en todas las tareas, y al terminar les pregunta si quieren agregar alguna observación.',
      'Ven la última observación del tanque y las observaciones de la fumigación anterior (también en cada depto de la planilla).',
      'El botón de WhatsApp dice "Enviar WhatsApp". Tienen la última semana guardada y "Días anteriores" para lo más viejo.',
      'APK 1.0.3: sincroniza también con datos (fotos solo con wifi), avisa tareas nuevas o cambiadas con la app cerrada y recuerda sincronizar a las 21 h. El cartel para actualizar aparece una vez sin wifi y siempre con wifi hasta que actualicen.',
      ],
    },
  },
  {
    id: '2026-12-19-3',
    cambios: [
      'Te llega una notificación cuando un operario termina una tarea (avisa si NO ABONÓ), la pasa a otro día o cambia el orden de su día. Si manda varios cambios juntos, te llega uno solo con el resumen.',
    ],
  },
  {
    id: '2026-12-19-4',
    cambios: [],
    operarios: {
      version: '1.0.25 (APK nuevo 1.0.4)',
      cambios: [
        'Cuando haya un APK nuevo les llega una notificación una vez por día (desde las 8) aunque no abran la app, hasta que lo instalen. Funciona desde este APK 1.0.4 en adelante: este lo ven al abrir la app, como siempre.',
      ],
    },
  },
  {
    id: '2026-12-19-5',
    cambios: [
      '🎨 Tarjetas más limpias: el botón principal grande a lo ancho; los demás más chicos, con contorno; borrar es solo el tachito rojo. "Consorcio" o "Servicio" va al lado del tipo de tarea y la dirección ya no sale repetida.',
      '📅 Agenda: se ve solo la semana. Para el mes completo tocá "Ver el mes entero ▾". Cada operario muestra cuántas tareas tiene.',
      '📊 Resumen: cada operario con su encabezado, cuántas hizo y una barra de avance; cada tarea dice qué tipo es.',
      '⚡ Guardar una observación y "Marcar cobrado" ahora son al instante. La app abre un poco más rápido.',
    ],
    operarios: {
      version: '1.0.26',
      cambios: [
        '🎨 Tarjetas más limpias: el botón principal grande arriba y los demás más chicos, de a dos por fila. "Consorcio" o "Servicio" va al lado del tipo de tarea.',
      ],
    },
  },
  {
    id: '2026-12-21',
    cambios: [
      '🕘 Al cargar o editar una tarea, en Horario hay 3 opciones: "Horario", "Sin horario" y "Rango horario" (de qué hora a qué hora se puede hacer). También en "Llevar aviso" (si no elegís nada, va sin horario).',
      '📅 Las tareas con rango se ven como "09:00 a 13:00", se pueden subir o bajar y en la Agenda salen atrasadas recién después de la hora "hasta".',
    ],
    operarios: {
      version: '1.0.27',
      cambios: [
        '🔔 Rango horario: si no la empezaron, aviso 15 min después de la hora "desde" y otro 15 min antes de la hora "hasta".',
        '⏱ "¿Terminaste la tarea?" 2 horas después de "Comencé" si no la finalizaron, con "Todavía estoy" (vuelve en 2 h) y "Ya finalicé". Estos avisos suenan a cualquier hora.',
        '🌙 "Tenés tareas nuevas" / "Te cambiaron tareas" suenan solo de 8 a 19 h (lo de la noche llega a las 8).',
      ],
    },
  },
  {
    id: '2026-12-21b',
    cambios: [],
    operarios: {
      version: '1.0.28',
      cambios: [
        '📋 Planilla completa (todos los deptos marcados) y sin finalizar la tarea: a los 15 min les llega "Te falta finalizar la tarea". "Todavía estoy" vuelve a avisar a los 15 min. Si la planilla no está completa, sigue el aviso de las 2 horas.',
      ],
    },
  },
  {
    id: '2026-12-21c',
    cambios: [
      '✕ Las tareas que el operario no marcó en su día se ven como "No realizada". Vos las podés seguir cambiando como siempre.',
    ],
    operarios: {
      version: '1.0.29',
      cambios: [
        '🚫 Ya no pueden pasar tareas a mañana ni a otro día: eso lo hacés solo vos desde la General.',
        '✕ Durante el día pueden marcar la tarea aunque se haya pasado el horario. Terminado el día, la que no marcaron queda "No realizada" y no la pueden tocar.',
        '📋 La planilla se lee mejor sobre el fondo azul.',
      ],
    },
  },
  {
    id: '2026-12-21d',
    cambios: [],
    operarios: {
      version: '1.0.31',
      cambios: [
        '🔔 Si no comenzaron una tarea, el aviso "Tarea atrasada" les llega a los 5 minutos del horario (antes 15). Con rango horario, a los 5 minutos de la primera hora.',
      ],
    },
  },
  {
    id: '2026-12-22a',
    cambios: [
      'Diseño nuevo: cada tarea ocupa un renglón y se abre al tocarla. Ahí están Subir, Bajar, Editar, Pasar y Borrar.',
      'Agenda y Resumen: cada operario va en su bloque, con cuántas tareas lleva hechas.',
      'Tocá el nombre del mes para ver el mes entero, y la lupa para buscar una tarea.',
      'Ver fotos, Compartir y Ver planilla ahora son botones adentro de cada tarea.',
      'Tareas de prueba para un operario nuevo: cuando la termina, se borra sola.',
    ],
    operarios: {
      version: '1.1.0',
      cambios: [
        'El mismo diseño nuevo. La planilla es una lista con los tres botones de siempre y Observación al lado, por depto.',
        'Las normas son las mismas de antes.',
      ],
    },
  },
  {
    id: '2026-12-22b',
    cambios: [
      'La pantalla para entrar es nueva: el logo suelto sobre el gris de la app, el saludo según la hora, la fecha y la huella.',
      'Si la app quedó abierta de ayer, al desbloquearla pasa sola al día de hoy.',
    ],
    operarios: {
      version: '1.1.1',
      cambios: [
        'La misma pantalla para entrar, con el nombre de cada uno.',
        'Si un celular se saltea una actualización, igual ve el cartel de lo que se perdió.',
      ],
    },
  },
  {
    id: '2026-12-22c',
    cambios: [
      'Planilla: ahora pregunta si el edificio tiene locales y cuántos. En cada local va el nombre y, si se fumigó, quién atendió. También se le puede agregar una observación.',
      'En el PDF los locales salen en un cuadro aparte, con sus propios totales.',
      'Con "Usar la misma" queda la cantidad de locales, y el nombre viene escrito para confirmarlo o cambiarlo.',
    ],
    operarios: {
      version: '1.1.2',
      cambios: [
        'La misma planilla con locales.',
      ],
    },
  },
  {
    id: '2026-12-22d',
    cambios: [
      'Agenda: la cantidad de tareas de cada día ahora está en un globito amarillo, para que no se confunda con el número del día.',
    ],
  },
  {
    id: '2026-12-22e',
    cambios: [
      'Al completar, comenzar, pasar, borrar, editar o crear una tarea, se ve hecho al instante y se manda solo por detrás. Ya no se queda en "Guardando…".',
      'Si se corta la señal, el cambio queda guardado en el celular ("Sin mandar") y sale solo cuando vuelve, aunque cierres la app.',
      'Fotos del aviso y de la tarea: volvió "Sacar foto", que abre la cámara, y al lado "Elegir de la galería".',
    ],
    operarios: {
      version: '1.1.6',
      cambios: [
        'Si se corta la señal mientras manda algo, vuelve a intentar sola. Antes podía quedarse esperando hasta que cerraban la app.',
      ],
    },
  },
  {
    id: '2026-12-22f',
    cambios: [
      'Tarea nueva: si al consorcio ya le cargaste una fumigación con planilla, al elegirlo viene marcado "Sí, con planilla". Si ese día no va, lo cambiás.',
    ],
  },
  {
    id: '2026-12-22g',
    cambios: [
      'Tipo de tarea nuevo: "Desratización". Tiene las mismas normas que la fumigación: horario, planilla y aviso si van, "Comencé la tarea", fotos y observaciones.',
      '"Otra tarea" es para un cliente que no está cargado: elegís qué trabajo es, escribís la dirección ahí mismo y aparecen las preguntas de ese trabajo. Ya no te cambia de tarea.',
      'Al cargar un cliente a mano te pregunta si es consorcio, servicio o ninguno, y queda guardado así. Si después lo agregás a la hoja de clientes, la app lo reconoce y conserva lo que ya sabía de él.',
    ],
    operarios: {
      version: '1.1.7',
      cambios: [
        'Ven las tareas de Desratización, con los mismos botones y la misma planilla que en una fumigación.',
      ],
    },
  },
  {
    id: '2026-12-22h',
    cambios: [],
    operarios: {
      version: '1.1.8',
      cambios: [
        'Arreglado: el aviso "Te cambiaron tareas" o "Tenés tareas nuevas" con la app cerrada no salía en ningún celular. Empieza a andar cuando cada uno abre la app con wifi y le queda la versión 1.1.8. Puede tardar unos 15 minutos o más: lo decide Android.',
      ],
    },
  },
  {
    id: '2026-12-22i',
    cambios: [
      'Planilla: ahora abre al instante. Antes esperaba unos segundos al servidor cada vez que la tocabas.',
      '"Usar la misma" sale solo si ese edificio ya tuvo una planilla hecha en la app. Si no se pudo buscar por falta de señal, ahora te avisa y podés tocar "Probar de nuevo".',
    ],
  },
  {
    id: '2026-12-23',
    cambios: [
      'Notas resaltadas: al abrir la tarea, la nota aparece arriba de todo, en amarillo suave. En la lista, las tareas que tienen nota llevan la marca "Nota".',
    ],
    operarios: {
      version: '1.2.3',
      cambios: ['Ven tus notas resaltadas igual que vos, y la marca "Nota" en la lista.'],
    },
  },
  {
    id: '2026-12-23b',
    cambios: [
      'Arreglado "Pasar" a otro día: al tocar "Otro día" se abre el calendario y el botón azul dice a qué fecha la pasa. Antes seguía diciendo "Mañana" y, si lo tocabas, la pasaba a mañana. Vale para tus tareas y las de los operarios.',
    ],
  },
  {
    id: '2026-12-23c',
    cambios: [
      'Resumen: debajo de cada dirección dice qué es (Fumigación, Limpieza de tanque, Llevar aviso…) y si es consorcio o servicio.',
      'Avisos con foto: te llega que está hecha apenas la terminan, también con datos. Mientras faltan las fotos dice "Fotos en camino"; llegan cuando el celular tiene wifi.',
    ],
    operarios: {
      version: '1.2.4',
      cambios: ['Cuando entregan un aviso con fotos y están sin wifi, la tarea dice "Fotos sin mandar" hasta que se mandan.'],
    },
  },
  {
    id: '2026-12-26',
    cambios: [
      'Limpieza de tanque: quedan guardadas todas las observaciones de cada cliente, con su fecha. Las ves en la tarea y al cargar una nueva. Con el tachito borrás la que ya no sirva.',
      'Notas: la última que pusiste en cada edificio viene puesta sola en la próxima tarea, separada por tipo de trabajo. La dejás, la cambiás o la borrás; si la borrás, no vuelve.',
      'En la lista, "Planilla", "Fotos" y "Observación" se ven subrayados y más fuertes.',
    ],
    operarios: {
      version: '1.2.5',
      cambios: ['En las limpiezas de tanque ven todas las observaciones anteriores de ese cliente. No las pueden borrar.'],
    },
  },
  {
    id: '2026-12-30',
    cambios: [
      'Subir y bajar tareas: ya podés cambiar el orden mientras se está guardando otra tarea. Antes volvía para atrás. Sin señal, el orden también queda guardado y se manda solo cuando vuelve.',
    ],
    operarios: {
      version: '1.2.6',
      cambios: ['Lo que marcan con mala señal, o cerrando la app enseguida, ahora se manda solo sin volver a abrirla.'],
    },
  },
  {
    id: '2026-12-30b',
    cambios: [
      'Planillas sin señal: quedan pendientes y se mandan solas cuando vuelve. Ya no hace falta tocar "Terminar planilla" de nuevo.',
      'Con la app cerrada: lo que quedó sin mandar sale solo cuando vuelve la señal (Android decide el momento). Si no llegó a salir, se manda al abrir la app.',
    ],
  },
  {
    id: '2026-12-30c',
    cambios: [
      'Aviso del mes siguiente a mano: podés cargar hasta 4 en la misma tarea, con "+ Agregar otro aviso". Al operario le aparecen todos juntos.',
    ],
  },
];

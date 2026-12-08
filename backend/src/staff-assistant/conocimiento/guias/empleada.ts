import type { Seccion } from '../tipos';

/**
 * Guia del portal de la modelo. No incluye comisiones, datos de clientes ni la
 * mecanica interna del veto de lugares: solo que lo confirma un coordinador.
 */
const R = ['empleada'] as const;

export const GUIA_EMPLEADA: readonly Seccion[] = [
  {
    id: 'empleada-jornada',
    titulo: 'Abrir y cerrar la jornada',
    texto:
      'En la pestana Resumen de tu portal esta el interruptor de jornada. Abrelo al empezar el dia y cierralo al terminar: tu jefe recibe el aviso de cada cambio y solo se te asignan servicios con la jornada abierta.',
    roles: R,
    pantallas: ['empleada-portal'],
    palabrasClave: [
      'jornada',
      'abrir',
      'cerrar',
      'turno',
      'empezar',
      'terminar',
    ],
  },
  {
    id: 'empleada-ubicacion',
    titulo: 'Compartir tu ubicacion',
    texto:
      'Con Telegram, si esta disponible, tu ubicacion se comparte aunque cierres el portal. Si no, deja el portal abierto y comparte la ubicacion desde el navegador. Con cualquiera de las dos el equipo te ve en el mapa. Ajustes explica como vincular Telegram.',
    roles: R,
    pantallas: ['empleada-portal', 'empleada-ajustes'],
    palabrasClave: [
      'ubicacion',
      'telegram',
      'gps',
      'mapa',
      'compartir',
      'vincular',
    ],
  },
  {
    id: 'empleada-servicio',
    titulo: 'Tu servicio, paso a paso',
    texto:
      'Tu jefe autoriza cada servicio y a ti te toca confirmar que puedes realizarlo. Despues avisas Ya estoy lista, sigues el transporte e inicias el servicio al llegar. Todo aparece arriba del portal y en la pantalla Mi servicio.',
    roles: R,
    pantallas: ['empleada-portal', 'empleada-servicio'],
    palabrasClave: [
      'servicio',
      'confirmar',
      'lista',
      'transporte',
      'iniciar',
      'paso',
      'autoriza',
    ],
  },
  {
    id: 'empleada-durante',
    titulo: 'Durante el servicio',
    texto:
      'En la pantalla del servicio puedes agregar un extra, extender el tiempo y finalizar para registrar el cobro. El boton de panico avisa de inmediato al equipo si algo no esta bien.',
    roles: R,
    pantallas: ['empleada-servicio'],
    palabrasClave: [
      'extra',
      'extender',
      'prorroga',
      'finalizar',
      'cobro',
      'panico',
      'tiempo',
      'emergencia',
    ],
  },
  {
    id: 'empleada-solicitar',
    titulo: 'Solicitar un servicio que cuadraste tu',
    texto:
      'El boton Solicitar servicio, abajo a la derecha del portal, registra un servicio que cuadraste tu. Lo revisa y autoriza tu jefe, igual que los demas. Si el lugar requiere confirmacion, lo confirma un coordinador.',
    roles: R,
    pantallas: ['empleada-portal'],
    palabrasClave: [
      'solicitar',
      'registrar',
      'cuadre',
      'manual',
      'nuevo servicio',
      'lugar',
    ],
  },
  {
    id: 'empleada-mensajes',
    titulo: 'Mensajes con coordinacion',
    texto:
      'El boton Mensajes, abajo a la izquierda del portal, te comunica con coordinacion. El numero marca lo que no has leido.',
    roles: R,
    pantallas: ['empleada-portal'],
    palabrasClave: [
      'mensajes',
      'canal',
      'coordinacion',
      'chat',
      'jefe',
      'escribir',
    ],
  },
  {
    id: 'empleada-dinero',
    titulo: 'Donde ver tus ganancias y tu historial',
    texto:
      'Las pestanas del portal muestran tus ganancias, el ranking, tus servicios, resenas, fotos y retos. El Historial, en la cabecera, lista tus servicios anteriores. Para dudas de un pago concreto, consulta a tu jefe.',
    roles: R,
    pantallas: ['empleada-portal', 'empleada-historial'],
    palabrasClave: [
      'ganancias',
      'dinero',
      'pago',
      'historial',
      'ranking',
      'resenas',
      'retos',
      'fotos',
    ],
  },
  {
    id: 'empleada-publicaciones',
    titulo: 'Publicaciones',
    texto:
      'En Publicaciones, desde la cabecera, subes lo que quieres mostrar en el feed. Cada publicacion la revisa y aprueba tu jefe antes de que se vea.',
    roles: R,
    pantallas: ['empleada-publicaciones'],
    palabrasClave: [
      'publicar',
      'post',
      'feed',
      'foto',
      'aprobacion',
      'publicaciones',
    ],
  },
  {
    id: 'empleada-ajustes',
    titulo: 'Ajustes, avisos y contrasena',
    texto:
      'En Ajustes, arriba a la derecha, activas los avisos, cambias tu contrasena y puedes ver de nuevo el tutorial.',
    roles: R,
    pantallas: ['empleada-ajustes'],
    palabrasClave: [
      'ajustes',
      'avisos',
      'notificaciones',
      'contrasena',
      'tutorial',
      'clave',
    ],
  },
  {
    id: 'empleada-reglamento',
    titulo: 'Reglamento',
    texto:
      'El reglamento vigente esta en la pantalla Reglamento, desde la cabecera del portal. Es la referencia de lo que se espera de ti.',
    roles: R,
    pantallas: ['empleada-reglamento'],
    palabrasClave: ['reglamento', 'reglas', 'normas', 'conducta'],
  },
];

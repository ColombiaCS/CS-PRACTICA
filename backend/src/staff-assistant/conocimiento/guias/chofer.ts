import type { Seccion } from '../tipos';

/**
 * Guia del portal del chofer. No explica como se calcula el pago ni nombra
 * pantallas de otros roles: solo donde ver lo que gana.
 */
const R = ['chofer'] as const;

export const GUIA_CHOFER: readonly Seccion[] = [
  {
    id: 'chofer-jornada',
    titulo: 'Abrir y cerrar la jornada',
    texto:
      'En la pestana Resumen de tu portal esta el interruptor de jornada. Abrelo cuando empieces a trabajar y cierralo al terminar. Solo recibes viajes con la jornada abierta y tu jefe ve cada cambio.',
    roles: R,
    pantallas: ['chofer-portal'],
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
    id: 'chofer-ubicacion',
    titulo: 'Compartir tu ubicacion',
    texto:
      'Mientras el portal siga abierto en tu telefono, el equipo te ve en el mapa y el reparto elige al chofer mas cercano. Acepta el permiso de ubicacion del navegador cuando te lo pida. Si cierras la pantalla o el navegador, la ubicacion deja de actualizarse.',
    roles: R,
    pantallas: ['chofer-portal'],
    palabrasClave: [
      'ubicacion',
      'gps',
      'mapa',
      'permiso',
      'cercano',
      'compartir',
    ],
  },
  {
    id: 'chofer-oferta',
    titulo: 'Aceptar o rechazar un viaje',
    texto:
      'Cuando te toca un viaje aparece arriba del portal con la recogida y el destino. Tiene tiempo limite: pulsa Aceptar para tomarlo o Rechazar para que pase al siguiente chofer. Si no respondes a tiempo, la oferta pasa sola al siguiente.',
    roles: R,
    pantallas: ['chofer-portal', 'chofer-servicio'],
    palabrasClave: [
      'viaje',
      'oferta',
      'aceptar',
      'rechazar',
      'tiempo',
      'recogida',
      'destino',
    ],
  },
  {
    id: 'chofer-pasos',
    titulo: 'Marcar cada paso del viaje',
    texto:
      'En la pantalla del viaje marca cada paso: Ya llegue al punto de recogida cuando llegues, La empleada ya subio cuando suba la modelo y Finalizar viaje al dejarla en su destino. Cada marca avisa al equipo en el momento, asi que marcala cuando ocurra.',
    roles: R,
    pantallas: ['chofer-servicio'],
    palabrasClave: [
      'paso',
      'llegue',
      'subio',
      'finalizar',
      'marcar',
      'viaje',
      'terminar viaje',
    ],
  },
  {
    id: 'chofer-ganancias',
    titulo: 'Donde ver tus ganancias',
    texto:
      'Las pestanas Resumen, Ranking, Viajes, Reputacion y Retos de tu portal muestran lo que ganas y como vas. Para cualquier duda sobre un pago concreto, consulta a tu jefe o al administrador.',
    roles: R,
    pantallas: ['chofer-portal'],
    palabrasClave: [
      'ganancias',
      'ganado',
      'pago',
      'dinero',
      'ranking',
      'reputacion',
      'retos',
      'viajes',
    ],
  },
  {
    id: 'chofer-ajustes',
    titulo: 'Ajustes, avisos y contrasena',
    texto:
      'En Ajustes, arriba a la derecha del portal, activas los avisos del telefono, cambias tu contrasena y puedes ver de nuevo el tutorial.',
    roles: R,
    pantallas: ['chofer-ajustes'],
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
    id: 'chofer-reglamento',
    titulo: 'Reglamento',
    texto:
      'El reglamento vigente esta en la pantalla Reglamento, a la que llegas desde la cabecera del portal. Leelo completo: es la referencia de lo que se espera de ti.',
    roles: R,
    pantallas: ['chofer-reglamento'],
    palabrasClave: ['reglamento', 'reglas', 'normas', 'conducta'],
  },
  {
    id: 'chofer-sin-viajes',
    titulo: 'No me llegan viajes',
    texto:
      'Revisa tres cosas: que la jornada este abierta, que el portal este abierto en tu telefono con la ubicacion compartida y que hayas activado los avisos en Ajustes. Si todo esta en orden y no llegan viajes, avisa a tu jefe.',
    roles: R,
    pantallas: ['chofer-portal', 'chofer-ajustes'],
    palabrasClave: [
      'no llegan',
      'sin viajes',
      'no recibo',
      'ofertas',
      'no aparece',
    ],
  },
];

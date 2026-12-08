import type { Seccion } from './tipos';

/**
 * Reglas del negocio explicadas por rol. Cada rol recibe solo la parte que ya
 * puede ver: nada de tarifas, comisiones ni formulas de pago.
 */
export const REGLAS_DEL_NEGOCIO: readonly Seccion[] = [
  {
    id: 'regla-agencia',
    titulo: 'Todas las modelos son de agencia',
    texto:
      'No existen las modelos independientes: siempre hay un jefe o un administrador que autoriza cada servicio. La modelo nunca acepta su propio servicio ni recibe directamente la solicitud del cliente. Si el jefe principal esta inactivo o cerro su jornada, el servicio pasa a su jefe secundario y, si tampoco hay, a otro jefe o administrador activo.',
    roles: ['admin', 'jefe'],
    pantallas: ['admin-servicios', 'jefe-servicios'],
    palabrasClave: [
      'agencia',
      'independiente',
      'autoriza',
      'jefe secundario',
      'relevo',
      'aceptar',
    ],
  },
  {
    id: 'regla-agencia-modelo',
    titulo: 'Tu jefe autoriza cada servicio',
    texto:
      'Todo servicio lo autoriza tu jefe antes de que te llegue; a ti te toca confirmar que puedes realizarlo. Si tu jefe no esta disponible, otro jefe lo atiende.',
    roles: ['empleada'],
    pantallas: ['empleada-servicio'],
    palabrasClave: ['jefe', 'autoriza', 'confirmar', 'servicio'],
  },
  {
    id: 'regla-reparto',
    titulo: 'Reparto de viajes por cercania',
    texto:
      'El viaje se ofrece al chofer propio mas cercano con la jornada abierta, con un tiempo limite para responder. Si lo rechaza o no responde, pasa al siguiente. El jefe puede detener la busqueda, reanudarla o asignar un chofer a mano.',
    roles: ['admin', 'jefe'],
    pantallas: ['admin-servicios', 'jefe-servicios'],
    palabrasClave: [
      'reparto',
      'cercania',
      'chofer',
      'oferta',
      'detener',
      'busqueda',
    ],
  },
  {
    id: 'regla-reparto-chofer',
    titulo: 'Como te llegan los viajes',
    texto:
      'Los viajes se ofrecen al chofer mas cercano con la jornada abierta, con un tiempo limite para responder. Si rechazas o no respondes, el viaje pasa al siguiente.',
    roles: ['chofer'],
    pantallas: ['chofer-portal'],
    palabrasClave: ['reparto', 'cercania', 'oferta', 'viaje', 'tiempo'],
  },
  {
    id: 'regla-vetados',
    titulo: 'Lugares vetados y cobro por cercania',
    texto:
      'Algunos lugares registrados estan vetados o llevan cargo de transporte. Un servicio cerca de un lugar vetado exige que el jefe apruebe la ubicacion, y en los grupales la aprobacion es obligatoria y bloquea los pagos hasta darla. El administrador administra los lugares en Transporte.',
    roles: ['admin', 'jefe'],
    pantallas: ['admin-transporte', 'jefe-servicios'],
    palabrasClave: [
      'vetado',
      'veto',
      'cercania',
      'cargo',
      'lugar',
      'motel',
      'aprobar ubicacion',
    ],
  },
  {
    id: 'regla-vetados-modelo',
    titulo: 'Lugares que requieren confirmacion',
    texto:
      'Si el lugar de un servicio requiere confirmacion, la hace un coordinador. Tu jefe te avisa cuando el servicio queda autorizado.',
    roles: ['empleada'],
    pantallas: ['empleada-servicio'],
    palabrasClave: ['lugar', 'confirmacion', 'coordinador'],
  },
  {
    id: 'regla-correcciones',
    titulo: 'Correcciones del administrador',
    texto:
      'El administrador puede corregir un servicio o su dinero, siempre con un motivo que queda en el historial. Las personas no se borran: se dan de baja y su historial se conserva.',
    roles: ['admin'],
    pantallas: ['admin-servicios', 'admin-jefes'],
    palabrasClave: [
      'corregir',
      'correccion',
      'motivo',
      'baja',
      'borrar',
      'historial',
    ],
  },
  {
    id: 'regla-ubicacion',
    titulo: 'Ubicacion de la modelo',
    texto:
      'La modelo comparte su ubicacion desde el portal o, de forma opcional, con Telegram. Telegram solo sirve para eso: no es un canal de trabajo.',
    roles: ['admin', 'jefe', 'empleada'],
    pantallas: ['empleada-ajustes'],
    palabrasClave: ['telegram', 'ubicacion', 'gps', 'tiempo real'],
  },
  {
    id: 'regla-zona',
    titulo: 'Zona horaria y cobertura',
    texto:
      'La operacion se rige por la hora de Mexico y se atiende solo en Queretaro. Las horas que ves en pantalla ya estan en esa zona.',
    roles: ['admin', 'jefe', 'empleada', 'chofer', 'auditor'],
    pantallas: [],
    palabrasClave: ['hora', 'zona horaria', 'mexico', 'queretaro', 'cobertura'],
  },
];

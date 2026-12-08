import type { Seccion } from '../tipos';

/** Guia del panel del jefe. Lo exclusivo del admin se nombra como "lo hace un administrador". */
const R = ['jefe'] as const;

export const GUIA_JEFE: readonly Seccion[] = [
  {
    id: 'jefe-jornada',
    titulo: 'Tu jornada',
    texto:
      'El interruptor de jornada esta arriba a la izquierda. Con la jornada cerrada, los servicios de tu equipo pasan a tu jefe secundario o a otro jefe activo; cierrala solo al terminar.',
    roles: R,
    pantallas: ['jefe-hoy'],
    palabrasClave: [
      'jornada',
      'abrir',
      'cerrar',
      'turno',
      'secundario',
      'relevo',
    ],
  },
  {
    id: 'jefe-hoy',
    titulo: 'Hoy: chats y publicaciones',
    texto:
      'Hoy reune las bandejas de chats con clientes y de publicaciones por revisar; cambias entre ellas con el selector de arriba. El numero junto a Hoy indica cuantas publicaciones esperan tu revision.',
    roles: R,
    pantallas: ['jefe-hoy', 'jefe-chats-web', 'jefe-publicaciones'],
    palabrasClave: [
      'hoy',
      'chat',
      'publicaciones',
      'bandeja',
      'pendientes',
      'aprobar publicacion',
    ],
  },
  {
    id: 'jefe-autorizar',
    titulo: 'Autorizar los servicios',
    texto:
      'En Servicios activos aceptas o rechazas cada solicitud y la envias a la modelo, que solo confirma. Si el punto queda junto a un lugar vetado, marcas que apruebas la ubicacion antes de enviarla. Una modelo nunca acepta su propio servicio.',
    roles: R,
    pantallas: ['jefe-servicios'],
    palabrasClave: [
      'aceptar',
      'rechazar',
      'autorizar',
      'solicitud',
      'servicio',
      'vetado',
      'ubicacion',
      'aprobar',
    ],
  },
  {
    id: 'jefe-transporte',
    titulo: 'Transporte del servicio',
    texto:
      'El viaje busca un chofer propio por cercania. Desde la tarjeta del servicio puedes detener esa busqueda, reanudarla, asignar un chofer a mano o resolverlo con Uber o DiDi.',
    roles: R,
    pantallas: ['jefe-servicios'],
    palabrasClave: [
      'transporte',
      'chofer',
      'uber',
      'didi',
      'detener',
      'reanudar',
      'busqueda',
      'asignar',
    ],
  },
  {
    id: 'jefe-registros',
    titulo: 'Registros, mapa, reportes y retos',
    texto:
      'En la barra de navegacion estan Mapa, para ver donde esta tu equipo; Reportes, para quejas y conductas; Registros a mano, para servicios que cuadraste por fuera; y Retos.',
    roles: R,
    pantallas: [
      'jefe-mapa',
      'jefe-reportes',
      'jefe-registros-a-mano',
      'jefe-retos',
    ],
    palabrasClave: [
      'mapa',
      'reportes',
      'quejas',
      'registros',
      'manual',
      'retos',
    ],
  },
  {
    id: 'jefe-caja',
    titulo: 'Equipo, caja, historial y grupales',
    texto:
      'Equipo, Caja e Historial muestran tu equipo, su dinero y sus servicios pasados. Servicios grupales atiende los servicios con varias modelos; si un grupal queda cerca de un lugar vetado, tu aprobacion es obligatoria y hay bloqueo de pagos hasta entonces.',
    roles: R,
    pantallas: ['jefe-equipo', 'jefe-caja', 'jefe-historial', 'jefe-grupos'],
    palabrasClave: [
      'equipo',
      'caja',
      'historial',
      'grupal',
      'grupo',
      'dinero',
      'corte',
      'pagos',
    ],
  },
  {
    id: 'jefe-transferencias',
    titulo: 'Comprobantes de transferencia por autorizar',
    texto:
      'Las transferencias no se comprueban solas. Cuando un cliente manda un comprobante te llega un aviso y el bloque "esperan tu autorizacion" aparece arriba de cada pantalla. Abre Transferencias (en el menu lateral, o en Secciones desde Hoy en el movil) y filtra por Pendientes, Autorizados o Rechazados. En cada tarjeta ves la foto, el monto esperado contra el detectado, el cliente y el servicio. Abre Banxico con el boton Consultar CEP, captura los datos del CEP (la clave de rastreo, o el numero de referencia si el banco no muestra clave) y pulsa Registrar confirmacion manual para autorizar el pago, o marca la transferencia como rechazada con su motivo; al cliente se le pide reenviar el comprobante. Quien atiende el chat tambien puede verificar el comprobante desde la propia conversacion. Sin servicio vinculado, acepta primero la reserva desde el chat.',
    roles: R,
    pantallas: ['jefe-transferencias'],
    palabrasClave: [
      'transferencia',
      'comprobante',
      'autorizar',
      'cep',
      'banxico',
      'rechazar',
      'pago',
    ],
  },
  {
    id: 'jefe-duplicados',
    titulo: 'Comprobantes duplicados',
    texto:
      'Duplicados lista los comprobantes repetidos de tu equipo que el sistema marco para revision.',
    roles: R,
    pantallas: ['jefe-duplicados'],
    palabrasClave: ['duplicado', 'comprobante', 'repetido'],
  },
  {
    id: 'jefe-ajustes',
    titulo: 'Ajustes y reglamento',
    texto:
      'La campana junto a Secciones abre Ajustes: avisos, contrasena y el tutorial. El Reglamento vigente tambien esta en tus secciones. Lo que solo puede hacer un administrador, como altas y bajas de personal, se pide a un administrador.',
    roles: R,
    pantallas: ['jefe-ajustes', 'jefe-reglamento'],
    palabrasClave: [
      'ajustes',
      'avisos',
      'contrasena',
      'tutorial',
      'reglamento',
      'baja',
      'alta',
    ],
  },
];

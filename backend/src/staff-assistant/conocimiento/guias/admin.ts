import type { Seccion } from '../tipos';

/** Guia del panel de administracion. Nada de infraestructura ni de despliegue. */
const R = ['admin'] as const;

export const GUIA_ADMIN: readonly Seccion[] = [
  {
    id: 'admin-menu',
    titulo: 'Como esta organizado el panel',
    texto:
      'El menu lateral agrupa las pantallas en Uso diario, Finanzas, Operacion, Personal y Control. Lo que se abre todos los dias va arriba: Centro de Mando, Servicios, Chats web, Evidencias, Transferencias, Duplicados, Dinero del personal, Modelos, Clientes y Acceso de clientes.',
    roles: R,
    pantallas: ['admin-centro-de-mando', 'admin-servicios'],
    palabrasClave: ['menu', 'panel', 'donde esta', 'navegar', 'secciones'],
  },
  {
    id: 'admin-servicios',
    titulo: 'Servicios en curso y su detalle',
    texto:
      'En Servicios ves lo que esta en curso o por atender. Al abrir uno ves su detalle, el transporte, el dinero y su historial, y puedes corregirlo con un motivo obligatorio. El Historial semanal agrupa los servicios por semana y tiene la papelera.',
    roles: R,
    pantallas: ['admin-servicios', 'admin-historial-semanal'],
    palabrasClave: [
      'servicio',
      'corregir',
      'correccion',
      'detalle',
      'historial',
      'papelera',
      'semana',
    ],
  },
  {
    id: 'admin-chats',
    titulo: 'Chats web',
    texto:
      'Chats web reune las conversaciones con clientes. El asistente automatico atiende primero y el equipo puede tomar la conversacion cuando haga falta.',
    roles: R,
    pantallas: ['admin-chats-web'],
    palabrasClave: ['chat', 'conversacion', 'cliente', 'mensajes', 'tomar'],
  },
  {
    id: 'admin-comprobantes',
    titulo: 'Evidencias, transferencias y duplicados',
    texto:
      'Las transferencias no se comprueban solas: cada comprobante te avisa (aviso y contador arriba) y espera tu autorizacion. En Transferencias, la bandeja filtra por Pendientes, Autorizados y Rechazados; cada tarjeta trae la foto, monto esperado contra detectado, el boton de Banxico para el CEP (clave de rastreo o numero de referencia) y los botones para autorizar o rechazar con motivo. Evidencias es el archivo de fotos. Duplicados muestra los comprobantes repetidos que el sistema marco para que decidas si son validos. Las Cuentas Bancarias, en Finanzas, son donde depositan los clientes.',
    roles: R,
    pantallas: [
      'admin-evidencias',
      'admin-transferencias',
      'admin-duplicados',
      'admin-cuentas-bancarias',
    ],
    palabrasClave: [
      'comprobante',
      'transferencia',
      'duplicado',
      'evidencia',
      'deposito',
      'cuenta',
      'banco',
      'conciliar',
    ],
  },
  {
    id: 'admin-dinero',
    titulo: 'Dinero del personal y cortes',
    texto:
      'Dinero del personal reune en una sola pantalla lo que se paga a cada persona, el efectivo que retiene y lo que debe. Los cortes y la cartera son pestanas y fichas de esa misma pantalla. Todo el dinero se maneja en pesos mexicanos y en hora de Mexico.',
    roles: R,
    pantallas: ['admin-dinero'],
    palabrasClave: [
      'dinero',
      'corte',
      'cartera',
      'pago',
      'efectivo',
      'deuda',
      'liquidacion',
      'saldo',
    ],
  },
  {
    id: 'admin-personas',
    titulo: 'Modelos, clientes y personal',
    texto:
      'Modelos y Clientes guardan las fichas. En Personal estan Choferes, Jefes y admins y Candidatas. Dar de baja a una persona la retira sin borrar su historial. El acceso de los clientes lo concede o revoca el admin en Acceso de clientes.',
    roles: R,
    pantallas: [
      'admin-modelos',
      'admin-clientes',
      'admin-acceso-de-clientes',
      'admin-choferes',
      'admin-jefes',
      'admin-candidatas',
    ],
    palabrasClave: [
      'modelo',
      'cliente',
      'chofer',
      'jefe',
      'candidata',
      'baja',
      'alta',
      'acceso',
      'ficha',
    ],
  },
  {
    id: 'admin-operacion',
    titulo: 'Operacion: lugares, transporte, turnos y mapa',
    texto:
      'Departamentos y Transporte administran los lugares predefinidos, su cargo de transporte y el veto de un lugar. Turnos muestra las jornadas del personal y Mapa la ubicacion en vivo de modelos y choferes. Registros a Mano sirve para dar de alta servicios cuadrados fuera del sistema.',
    roles: R,
    pantallas: [
      'admin-departamentos',
      'admin-transporte',
      'admin-turnos',
      'admin-mapa',
      'admin-registros-a-mano',
    ],
    palabrasClave: [
      'lugar',
      'transporte',
      'veto',
      'vetado',
      'turno',
      'mapa',
      'ubicacion',
      'manual',
      'registro',
    ],
  },
  {
    id: 'admin-control',
    titulo: 'Control: contenido, reportes, indicadores y reglamentos',
    texto:
      'Fotos y Contenido y Publicaciones controlan lo que se muestra. Reportes y Disciplina concentra quejas y medidas. Indicadores muestra las cifras de la operacion, Retos las metas del personal y Reglamentos el reglamento y su examen. Onboarding sigue el ingreso del personal nuevo.',
    roles: R,
    pantallas: [
      'admin-fotos',
      'admin-publicaciones',
      'admin-reportes',
      'admin-indicadores',
      'admin-retos',
      'admin-reglamentos',
      'admin-onboarding',
    ],
    palabrasClave: [
      'fotos',
      'publicaciones',
      'reporte',
      'queja',
      'disciplina',
      'indicadores',
      'kpi',
      'retos',
      'reglamento',
      'onboarding',
    ],
  },
  {
    id: 'admin-ajustes',
    titulo: 'Ajustes y seguridad',
    texto:
      'En Ajustes y seguridad cambias tu contrasena y los avisos. Desde ahi tambien puedes ver de nuevo el tutorial.',
    roles: R,
    pantallas: ['admin-ajustes'],
    palabrasClave: ['ajustes', 'contrasena', 'seguridad', 'avisos', 'tutorial'],
  },
];

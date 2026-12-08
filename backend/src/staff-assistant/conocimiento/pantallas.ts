import type { Pantalla, RolConGuia } from './tipos';

/**
 * Catalogo cerrado de pantallas. Es la unica fuente de enlaces del asistente:
 * el modelo nombra ids y el frontend dibuja la ruta desde aqui, nunca desde su
 * texto. Una prueba exige que cada ruta exista en `catalogo-cs/app` y que cada
 * entrada de los menus este aqui, para que una pantalla nueva se documente.
 */
const A: readonly RolConGuia[] = ['admin'];
const J: readonly RolConGuia[] = ['jefe'];
const E: readonly RolConGuia[] = ['empleada'];
const C: readonly RolConGuia[] = ['chofer'];
const AU: readonly RolConGuia[] = ['auditor'];

export const PANTALLAS: readonly Pantalla[] = [
  // Admin
  {
    id: 'admin-centro-de-mando',
    ruta: '/admin/dashboard',
    titulo: 'Centro de Mando',
    roles: A,
    descripcion:
      'Tablero con el pulso de la operacion: servicios, alertas y totales del dia.',
  },
  {
    id: 'admin-servicios',
    ruta: '/admin/services',
    titulo: 'Servicios',
    roles: A,
    descripcion:
      'Servicios en curso y por atender, con su detalle y correcciones.',
  },
  {
    id: 'admin-chats-web',
    ruta: '/admin/chats-web',
    titulo: 'Chats web',
    roles: A,
    descripcion: 'Conversaciones de clientes que atiende el equipo.',
  },
  {
    id: 'admin-evidencias',
    ruta: '/admin/evidence',
    titulo: 'Evidencias',
    roles: A,
    descripcion: 'Comprobantes y pruebas por revisar.',
  },
  {
    id: 'admin-transferencias',
    ruta: '/admin/transferencias',
    titulo: 'Transferencias',
    roles: A,
    descripcion:
      'Bandeja de comprobantes por autorizar (pendientes, autorizados y rechazados) y control de transferencias; aqui se consulta el CEP en Banxico y se autoriza o rechaza.',
  },
  {
    id: 'admin-duplicados',
    ruta: '/admin/duplicados',
    titulo: 'Duplicados',
    roles: A,
    descripcion: 'Comprobantes repetidos que el sistema marco para revision.',
  },
  {
    id: 'admin-dinero',
    ruta: '/admin/dinero',
    titulo: 'Dinero del personal',
    roles: A,
    descripcion:
      'Lo que se paga, el efectivo que retiene y lo que debe cada persona; incluye cortes y cartera.',
  },
  {
    id: 'admin-modelos',
    ruta: '/admin/modelos',
    titulo: 'Modelos',
    roles: A,
    descripcion: 'Fichas de las modelos del catalogo y su equipo.',
  },
  {
    id: 'admin-clientes',
    ruta: '/admin/clientes',
    titulo: 'Clientes',
    roles: A,
    descripcion: 'Fichas y expedientes de clientes.',
  },
  {
    id: 'admin-acceso-de-clientes',
    ruta: '/admin/clientes/acceso',
    titulo: 'Acceso de clientes',
    roles: A,
    descripcion: 'Solicitudes y estado de acceso de los clientes.',
  },
  {
    id: 'admin-cuentas-bancarias',
    ruta: '/admin/bank-accounts',
    titulo: 'Cuentas Bancarias',
    roles: A,
    descripcion: 'Cuentas donde los clientes depositan.',
  },
  {
    id: 'admin-historial-semanal',
    ruta: '/admin/servicios',
    titulo: 'Historial semanal',
    roles: A,
    descripcion: 'Servicios por semana, con correcciones y papelera.',
  },
  {
    id: 'admin-registros-a-mano',
    ruta: '/admin/servicios-manuales',
    titulo: 'Registros a Mano',
    roles: A,
    descripcion:
      'Servicios cuadrados fuera del sistema que se registran a mano.',
  },
  {
    id: 'admin-departamentos',
    ruta: '/admin/departamentos',
    titulo: 'Departamentos',
    roles: A,
    descripcion: 'Departamentos y lugares de servicio.',
  },
  {
    id: 'admin-transporte',
    ruta: '/admin/transport',
    titulo: 'Transporte',
    roles: A,
    descripcion: 'Lugares predefinidos, cargo de transporte y veto.',
  },
  {
    id: 'admin-turnos',
    ruta: '/admin/turnos',
    titulo: 'Turnos',
    roles: A,
    descripcion: 'Jornadas del personal.',
  },
  {
    id: 'admin-mapa',
    ruta: '/admin/map',
    titulo: 'Mapa',
    roles: A,
    descripcion: 'Ubicacion en vivo de modelos y choferes.',
  },
  {
    id: 'admin-choferes',
    ruta: '/admin/choferes',
    titulo: 'Choferes',
    roles: A,
    descripcion: 'Alta, baja y ficha de choferes.',
  },
  {
    id: 'admin-jefes',
    ruta: '/admin/jefes',
    titulo: 'Jefes y admins',
    roles: A,
    descripcion: 'Alta, baja y equipo de cada jefe.',
  },
  {
    id: 'admin-candidatas',
    ruta: '/admin/candidatas',
    titulo: 'Candidatas',
    roles: A,
    descripcion: 'Postulantes por revisar y aprobar.',
  },
  {
    id: 'admin-ajustes',
    ruta: '/admin/ajustes',
    titulo: 'Ajustes y seguridad',
    roles: A,
    descripcion: 'Contrasena, avisos y ajustes de seguridad.',
  },
  {
    id: 'admin-fotos',
    ruta: '/admin/fotos',
    titulo: 'Fotos y Contenido',
    roles: A,
    descripcion: 'Fotos del catalogo y contenido publicado.',
  },
  {
    id: 'admin-publicaciones',
    ruta: '/admin/publicaciones',
    titulo: 'Publicaciones',
    roles: A,
    descripcion: 'Publicaciones del feed por revisar.',
  },
  {
    id: 'admin-onboarding',
    ruta: '/admin/onboarding',
    titulo: 'Onboarding',
    roles: A,
    descripcion: 'Avance del ingreso de personal nuevo.',
  },
  {
    id: 'admin-reportes',
    ruta: '/admin/reports',
    titulo: 'Reportes y Disciplina',
    roles: A,
    descripcion: 'Reportes, quejas y medidas disciplinarias.',
  },
  {
    id: 'admin-indicadores',
    ruta: '/admin/kpis',
    titulo: 'Indicadores',
    roles: A,
    descripcion: 'Indicadores de la operacion.',
  },
  {
    id: 'admin-retos',
    ruta: '/admin/retos',
    titulo: 'Retos',
    roles: A,
    descripcion: 'Retos y metas del personal.',
  },
  {
    id: 'admin-reglamentos',
    ruta: '/admin/regulations',
    titulo: 'Reglamentos',
    roles: A,
    descripcion: 'Reglamentos y su examen.',
  },
  // Jefe
  {
    id: 'jefe-hoy',
    ruta: '/jefe',
    titulo: 'Hoy',
    roles: J,
    descripcion: 'Bandejas de chats web y de publicaciones por revisar.',
  },
  {
    id: 'jefe-servicios',
    ruta: '/jefe/servicios',
    titulo: 'Servicios activos',
    roles: J,
    descripcion:
      'Aceptar o rechazar solicitudes, transporte y seguimiento de cada servicio.',
  },
  {
    id: 'jefe-mapa',
    ruta: '/jefe/mapa',
    titulo: 'Mapa',
    roles: J,
    descripcion: 'Donde esta tu equipo.',
  },
  {
    id: 'jefe-reportes',
    ruta: '/jefe/reportes',
    titulo: 'Reportes',
    roles: J,
    descripcion: 'Quejas y conductas de tu equipo.',
  },
  {
    id: 'jefe-registros-a-mano',
    ruta: '/jefe/servicios-manuales',
    titulo: 'Registros a mano',
    roles: J,
    descripcion: 'Servicios que cuadraste por fuera del sistema.',
  },
  {
    id: 'jefe-retos',
    ruta: '/jefe/retos',
    titulo: 'Retos',
    roles: J,
    descripcion: 'Retos del equipo.',
  },
  {
    id: 'jefe-equipo',
    ruta: '/jefe/equipo',
    titulo: 'Equipo',
    roles: J,
    descripcion: 'Tu equipo y su estado.',
  },
  {
    id: 'jefe-caja',
    ruta: '/jefe/caja',
    titulo: 'Caja',
    roles: J,
    descripcion: 'Dinero de tu equipo y cortes.',
  },
  {
    id: 'jefe-historial',
    ruta: '/jefe/historial',
    titulo: 'Historial',
    roles: J,
    descripcion: 'Servicios pasados de tu equipo.',
  },
  {
    id: 'jefe-grupos',
    ruta: '/jefe/grupos',
    titulo: 'Servicios grupales',
    roles: J,
    descripcion: 'Servicios con varias modelos.',
  },
  {
    id: 'jefe-chats-web',
    ruta: '/jefe/chats-web',
    titulo: 'Chats web',
    roles: J,
    descripcion: 'Conversaciones con clientes.',
  },
  {
    id: 'jefe-publicaciones',
    ruta: '/jefe/publicaciones',
    titulo: 'Publicaciones',
    roles: J,
    descripcion: 'Cola de publicaciones de tu equipo por aprobar.',
  },
  {
    id: 'jefe-transferencias',
    ruta: '/jefe/transferencias',
    titulo: 'Transferencias',
    roles: J,
    descripcion:
      'Bandeja de comprobantes de tu equipo por autorizar, con filtros pendiente, autorizado y rechazado.',
  },
  {
    id: 'jefe-duplicados',
    ruta: '/jefe/duplicados',
    titulo: 'Duplicados',
    roles: J,
    descripcion: 'Comprobantes repetidos de tu equipo.',
  },
  {
    id: 'jefe-reglamento',
    ruta: '/jefe/reglamento',
    titulo: 'Reglamento',
    roles: J,
    descripcion: 'Reglamento vigente.',
  },
  {
    id: 'jefe-ajustes',
    ruta: '/jefe/ajustes',
    titulo: 'Ajustes',
    roles: J,
    descripcion: 'Avisos, contrasena y tutorial.',
  },
  // Empleada
  {
    id: 'empleada-portal',
    ruta: '/empleada/portal',
    titulo: 'Mi portal',
    roles: E,
    descripcion: 'Resumen, ranking, servicios, resenas, fotos y retos.',
  },
  {
    id: 'empleada-servicio',
    ruta: '/empleada/servicio',
    titulo: 'Mi servicio',
    roles: E,
    descripcion: 'El servicio en curso, paso a paso.',
  },
  {
    id: 'empleada-historial',
    ruta: '/empleada/historial',
    titulo: 'Historial',
    roles: E,
    descripcion: 'Tus servicios anteriores.',
  },
  {
    id: 'empleada-publicaciones',
    ruta: '/empleada/posts',
    titulo: 'Publicaciones',
    roles: E,
    descripcion: 'Tus publicaciones; las aprueba tu jefe.',
  },
  {
    id: 'empleada-reglamento',
    ruta: '/empleada/reglamento',
    titulo: 'Reglamento',
    roles: E,
    descripcion: 'Reglamento vigente.',
  },
  {
    id: 'empleada-ajustes',
    ruta: '/empleada/ajustes',
    titulo: 'Ajustes',
    roles: E,
    descripcion: 'Avisos, contrasena y tutorial.',
  },
  // Chofer
  {
    id: 'chofer-portal',
    ruta: '/chofer/portal',
    titulo: 'Mi portal',
    roles: C,
    descripcion: 'Resumen, ranking, viajes, reputacion y retos.',
  },
  {
    id: 'chofer-servicio',
    ruta: '/chofer/servicio',
    titulo: 'Mi viaje',
    roles: C,
    descripcion: 'El viaje en curso, paso a paso.',
  },
  {
    id: 'chofer-reglamento',
    ruta: '/chofer/reglamento',
    titulo: 'Reglamento',
    roles: C,
    descripcion: 'Reglamento vigente.',
  },
  {
    id: 'chofer-ajustes',
    ruta: '/chofer/ajustes',
    titulo: 'Ajustes',
    roles: C,
    descripcion: 'Avisos, contrasena y tutorial.',
  },
  // Auditor
  {
    id: 'auditor-dinero',
    ruta: '/auditor/dinero',
    titulo: 'Dinero',
    roles: AU,
    descripcion: 'Dinero del personal, en solo lectura.',
  },
  {
    id: 'auditor-cortes',
    ruta: '/auditor/cortes',
    titulo: 'Cortes',
    roles: AU,
    descripcion: 'Cortes de liquidacion, en solo lectura.',
  },
  {
    id: 'auditor-reportes',
    ruta: '/auditor/reportes',
    titulo: 'Reportes',
    roles: AU,
    descripcion: 'Reportes y casos de disciplina.',
  },
  {
    id: 'auditor-quejas',
    ruta: '/auditor/quejas',
    titulo: 'Quejas',
    roles: AU,
    descripcion: 'Quejas registradas.',
  },
  {
    id: 'auditor-calificaciones',
    ruta: '/auditor/calificaciones',
    titulo: 'Calificaciones',
    roles: AU,
    descripcion: 'Calificaciones de modelos y choferes.',
  },
  {
    id: 'auditor-cuenta',
    ruta: '/auditor/cuenta',
    titulo: 'Cuenta',
    roles: AU,
    descripcion: 'Tu perfil y contrasena.',
  },
];

export const IDS_DE_PANTALLAS: ReadonlySet<string> = new Set(
  PANTALLAS.map((p) => p.id),
);

export function pantallasDelRol(rol: RolConGuia): Pantalla[] {
  return PANTALLAS.filter((p) => p.roles.includes(rol));
}

export function pantallaPorId(id: string): Pantalla | undefined {
  return PANTALLAS.find((p) => p.id === id);
}

/**
 * Textos de la linea de tiempo del historial de una modelo.
 *
 * El SQL devuelve una clave por evento (`servicio_cancelado`, `op:SERVICE_STARTED`,
 * `viaje:finalizado`...) y aqui se convierte en lo que lee el admin. Una clave
 * que todavia no tiene texto no rompe nada: sale con la clave legible, para que
 * un tipo de evento nuevo aparezca en la ficha aunque nadie lo haya traducido.
 */

export type CategoriaDelEvento =
  | 'servicio'
  | 'viaje'
  | 'conducta'
  | 'calificacion'
  | 'dinero'
  | 'contenido'
  | 'reglamento'
  | 'reto'
  | 'acceso';

/** Como pesa el evento al leer la trayectoria de la modelo. */
export type TonoDelEvento = 'neutro' | 'bueno' | 'atencion' | 'grave';

interface Descripcion {
  categoria: CategoriaDelEvento;
  titulo: string;
  tono: TonoDelEvento;
}

const d = (
  categoria: CategoriaDelEvento,
  titulo: string,
  tono: TonoDelEvento = 'neutro',
): Descripcion => ({ categoria, titulo, tono });

const FIJOS: Record<string, Descripcion> = {
  alta: d('servicio', 'Se dio de alta en la empresa', 'bueno'),
  servicio_creado: d('servicio', 'Servicio solicitado'),
  servicio_grupal: d('servicio', 'Servicio grupal solicitado'),
  servicio_manual: d('servicio', 'Servicio registrado a mano'),
  servicio_finalizado: d('servicio', 'Servicio completado', 'bueno'),
  servicio_cancelado: d('servicio', 'Servicio cancelado', 'atencion'),
  reasignado_fuera: d(
    'servicio',
    'Le quitaron el servicio y pasó a otra',
    'atencion',
  ),
  reasignado_dentro: d('servicio', 'Recibió un servicio de otra modelo'),
  cierre_oficina: d('servicio', 'La oficina cerró el servicio', 'atencion'),
  anulado: d('servicio', 'Servicio anulado por administración', 'atencion'),
  extension: d('servicio', 'Extendió el servicio', 'bueno'),
  extra: d('servicio', 'Vendió un extra', 'bueno'),
  prorroga: d('servicio', 'Pidió una prórroga'),
  prorroga_aprobada: d('servicio', 'Prórroga aprobada'),
  prorroga_rechazada: d('servicio', 'Prórroga rechazada', 'atencion'),
  solicitud_manual: d('servicio', 'Pidió registrar un servicio a mano'),
  viaje_corregido: d('viaje', 'Se corrigió el chofer del viaje', 'atencion'),
  reporte_recibido: d('conducta', 'Recibió un reporte de conducta', 'grave'),
  descargo: d('conducta', 'Dio su versión de un reporte'),
  reporte_hecho: d('conducta', 'Reportó a alguien'),
  queja: d('conducta', 'Queja sobre ella', 'grave'),
  queja_resuelta: d('conducta', 'Queja cerrada'),
  sancion_revocada: d('conducta', 'Sanción revocada', 'bueno'),
  encuesta_chofer: d('calificacion', 'Encuesta del chofer sobre ella'),
  deuda: d('dinero', 'Se le registró una deuda', 'atencion'),
  abono_deuda: d('dinero', 'Abonó a su deuda', 'bueno'),
  efectivo_entregado: d('dinero', 'Entregó efectivo en mano', 'bueno'),
  efectivo_corte: d('dinero', 'Efectivo descontado del corte'),
  efectivo_deshecho: d(
    'dinero',
    'Se deshizo una entrega de efectivo',
    'atencion',
  ),
  semana_pagada: d('dinero', 'Se le pagó la semana', 'bueno'),
  foto_subida: d('contenido', 'Subió su foto semanal'),
  reglamento_asignado: d('reglamento', 'Se le asignó el reglamento'),
  reglamento_renovado: d('reglamento', 'Se le pidió repasar el reglamento'),
  reglamento_completado: d('reglamento', 'Aprobó el reglamento', 'bueno'),
  cuestionario: d('reglamento', 'Contestó el cuestionario'),
  reto_inscrita: d('reto', 'Entró a un reto'),
  reto_ganado: d('reto', 'Ganó un reto', 'bueno'),
  acceso: d('acceso', 'Inició sesión'),
};

const OPERACION: Record<string, Descripcion> = {
  ASIGNAR: d('servicio', 'Asignada al servicio'),
  EMPLOYEE_ACCEPTANCE_REQUESTED: d(
    'servicio',
    'Se le pidió aceptar el servicio',
  ),
  EMPLOYEE_ACCEPTANCE_REMINDER: d(
    'servicio',
    'Recordatorio para aceptar',
    'atencion',
  ),
  EMPLOYEE_ACCEPTANCE_ESCALATED: d(
    'servicio',
    'No respondió a tiempo',
    'grave',
  ),
  EMPLOYEE_ACCEPTED_SERVICE: d('servicio', 'Aceptó el servicio', 'bueno'),
  EMPLOYEE_REJECTED_SERVICE: d('servicio', 'Rechazó el servicio', 'atencion'),
  EMPLOYEE_EN_ROUTE: d('servicio', 'Salió hacia el servicio'),
  EMPLOYEE_ARRIVED: d('servicio', 'Llegó al servicio'),
  SERVICE_STARTED: d('servicio', 'Empezó el servicio'),
  SERVICE_PANIC_ACTIVATED: d('servicio', 'Activó el botón de pánico', 'grave'),
  RETURN_PREPARATION_STARTED: d('servicio', 'Se preparó para regresar'),
  EMPLOYEE_RETURNING: d('servicio', 'Va de regreso'),
  TRANSPORT_ASSIGNED: d('viaje', 'Se le asignó chofer'),
  EXTERNAL_TRANSPORT_ASSIGNED: d('viaje', 'Se le asignó transporte externo'),
};

const VIAJE: Record<string, Descripcion> = {
  notificado: d('viaje', 'Viaje buscando chofer'),
  aceptado: d('viaje', 'Viaje aceptado por el chofer'),
  en_camino: d('viaje', 'Chofer en camino'),
  llegado: d('viaje', 'Chofer llegó por ella'),
  en_curso: d('viaje', 'Viaje en curso'),
  finalizado: d('viaje', 'Viaje completado'),
  rechazado: d('viaje', 'Viaje rechazado por el chofer', 'atencion'),
  cancelado: d('viaje', 'Viaje cancelado', 'atencion'),
};

const AUDITORIA: Record<string, Descripcion> = {
  cancelled: d('servicio', 'Administración canceló el servicio', 'atencion'),
  soft_deleted: d('servicio', 'Administración archivó el servicio', 'atencion'),
  hard_deleted: d('servicio', 'Administración borró el servicio', 'atencion'),
  restored: d('servicio', 'Administración restauró el servicio'),
};

const SANCION: Record<string, Descripcion> = {
  suspension: d('conducta', 'Suspendida', 'grave'),
  permanent_ban: d('conducta', 'Desvinculada', 'grave'),
  fine: d('conducta', 'Multada', 'grave'),
};

const CALIFICACION: Record<string, Descripcion> = {
  client_to_employee: d('calificacion', 'Un cliente la calificó'),
  driver_to_employee: d('calificacion', 'Un chofer la calificó'),
  employee_to_client: d('calificacion', 'Calificó a un cliente'),
  employee_to_driver: d('calificacion', 'Calificó a un chofer'),
};

const FOTO: Record<string, Descripcion> = {
  aprobada: d('contenido', 'Foto semanal aprobada', 'bueno'),
  aprobada_publica: d(
    'contenido',
    'Foto semanal aprobada para el catálogo',
    'bueno',
  ),
  aprobada_privada: d(
    'contenido',
    'Foto semanal aprobada como exclusiva',
    'bueno',
  ),
  rechazada: d('contenido', 'Foto semanal rechazada', 'atencion'),
  pendiente: d('contenido', 'Foto semanal en revisión'),
};

const SOLICITUD_MANUAL: Record<string, Descripcion> = {
  aprobada: d('servicio', 'Le aprobaron el servicio a mano', 'bueno'),
  rechazada: d('servicio', 'Le rechazaron el servicio a mano', 'atencion'),
};

const PREFIJOS: Array<
  [string, Record<string, Descripcion>, CategoriaDelEvento]
> = [
  ['op:', OPERACION, 'servicio'],
  ['viaje:', VIAJE, 'viaje'],
  ['auditoria:', AUDITORIA, 'servicio'],
  ['sancion:', SANCION, 'conducta'],
  ['calif:', CALIFICACION, 'calificacion'],
  ['foto:', FOTO, 'contenido'],
  ['solicitud_manual:', SOLICITUD_MANUAL, 'servicio'],
];

/**
 * Codigos que el SQL deja en el detalle tal como estan en la base. Se traduce
 * cada trozo entre " · " que coincide entero; el resto (notas, nombres) pasa
 * sin tocar.
 */
const CODIGOS: Record<string, string> = {
  cliente_desistio: 'El cliente desistió',
  cliente_no_responde: 'El cliente no responde',
  modelo_no_disponible: 'La modelo no pudo asistir',
  modelo_tardanza: 'La modelo se retrasó',
  sin_transporte: 'No hubo transporte disponible',
  problema_pago: 'Problema con el pago',
  seguridad: 'Riesgo de seguridad',
  error_operativo: 'Error operativo de la oficina',
  rechazado_por_jefe: 'Rechazado por el jefe',
  otro: 'Otro motivo',
  trato_inadecuado: 'Trato inadecuado',
  demora_impuntualidad: 'Demora o impuntualidad',
  incumplimiento: 'Incumplimiento',
  cobro: 'Problema de cobro',
  nuevo: 'sin revisar',
  en_revision: 'en revisión',
  resuelto: 'resuelto',
  descartado: 'descartado',
  cerrado: 'cerrado',
  confirmado: 'confirmado',
  normal: 'prioridad normal',
  alta: 'prioridad alta',
  urgente: 'urgente',
  efectivo: 'en efectivo',
  tarjeta: 'con tarjeta',
  transferencia: 'por transferencia',
  mixto: 'pago mixto',
  'de client': 'de un cliente',
  'de driver': 'de un chofer',
  'de employee': 'de una modelo',
  'a client': 'a un cliente',
  'a driver': 'a un chofer',
  'a employee': 'a una modelo',
  'de cliente': 'de un cliente',
  'de chofer': 'de un chofer',
  'por admin': 'por administración',
  'por jefe': 'por un jefe',
  'la aceptó cliente': 'la aceptó el cliente',
  'la aceptó empleada': 'la aceptó ella',
};

export function traducirDetalle(detalle: string | null): string | null {
  if (!detalle) return null;
  return detalle
    .split(' · ')
    .map((trozo) => CODIGOS[trozo] ?? trozo)
    .join(' · ');
}

/** Etiqueta de un motivo de cancelacion guardado como codigo. */
export function motivoDeCancelacion(codigo: string): string {
  return CODIGOS[codigo] ?? codigo;
}

/** `EMPLOYEE_SOMETHING_NEW` o `algo_nuevo` como "Employee something new". */
function legible(clave: string): string {
  const texto = clave.replace(/[_:]+/g, ' ').trim().toLowerCase();
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

export function describirEvento(clave: string): Descripcion {
  const fijo = FIJOS[clave];
  if (fijo) return fijo;
  for (const [prefijo, tabla, categoria] of PREFIJOS) {
    if (clave.startsWith(prefijo)) {
      const resto = clave.slice(prefijo.length);
      return tabla[resto] ?? d(categoria, legible(resto));
    }
  }
  return d('servicio', legible(clave));
}

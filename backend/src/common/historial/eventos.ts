/**
 * Textos de la linea de tiempo de las fichas: modelo, chofer, jefe y cliente.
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
  | 'jornada'
  | 'perfil'
  | 'chat'
  | 'equipo'
  | 'acceso';

/** Como pesa el evento al leer la trayectoria de la persona. */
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

  /* Jornada, de cualquier persona del personal. */
  jornada_abierta: d('jornada', 'Abrió su jornada'),
  jornada_cerrada: d('jornada', 'Cerró su jornada'),
  jornada_abierta_sistema: d('jornada', 'El sistema le reabrió la jornada'),
  jornada_cerrada_sistema: d('jornada', 'El sistema le cerró la jornada'),
  alta_personal: d('acceso', 'Se creó su cuenta', 'bueno'),

  /* Chofer. */
  oferta_no_tomada: d(
    'viaje',
    'Le ofrecieron un viaje y no lo tomó',
    'atencion',
  ),
  viaje_quitado: d(
    'viaje',
    'Le quitaron un viaje y pasó a otro chofer',
    'atencion',
  ),
  viaje_recibido: d('viaje', 'Recibió un viaje de otro chofer'),
  encuesta_hecha: d('calificacion', 'Llenó la encuesta de un viaje'),
  semana_pagada_chofer: d('dinero', 'Se le pagó la semana', 'bueno'),
  turno_asignado: d('jornada', 'Se le asignó un turno'),

  /* Jefe y admin: lo que hacen sobre otros. */
  jf_solicitud: d('servicio', 'Le llegó una solicitud'),
  jf_atendio: d('servicio', 'Atendió una solicitud', 'bueno'),
  jf_cancelo: d('servicio', 'Canceló un servicio', 'atencion'),
  jf_rechazo: d('servicio', 'Rechazó una solicitud', 'atencion'),
  jf_chat: d('chat', 'Tomó un chat de cliente'),
  jf_comprobante: d('dinero', 'Revisó un comprobante de pago'),
  jf_pago: d('dinero', 'Confirmó un pago', 'bueno'),
  jf_efectivo: d('dinero', 'Registró una entrega de efectivo'),
  jf_efectivo_deshecho: d(
    'dinero',
    'Deshizo una entrega de efectivo',
    'atencion',
  ),
  jf_manual: d('servicio', 'Resolvió un servicio a mano'),
  jf_deuda: d('dinero', 'Registró una deuda'),
  jf_sancion: d('conducta', 'Aplicó una sanción', 'atencion'),

  /* Cliente. */
  cl_registro: d('acceso', 'Creó su cuenta'),
  cl_primer_contacto: d('chat', 'Primer contacto'),
  cl_conversacion: d('chat', 'Abrió una conversación'),
  cl_servicio: d('servicio', 'Pidió un servicio'),
  cl_servicio_finalizado: d('servicio', 'Servicio completado', 'bueno'),
  cl_servicio_cancelado: d('servicio', 'Servicio cancelado', 'atencion'),
  cl_correo: d('acceso', 'Verificó su correo', 'bueno'),
  cl_telefono: d('acceso', 'Verificó su teléfono', 'bueno'),
  cl_alerta: d('conducta', 'Mensaje con alerta de sentimiento', 'atencion'),
  cl_referido: d('servicio', 'Invitó a un amigo', 'bueno'),
  cl_puntos: d('dinero', 'Movimiento de puntos'),
  cl_acceso_concedido: d('acceso', 'Se le concedió el acceso', 'bueno'),
  cl_acceso_en_espera: d('acceso', 'Pidió acceso: quedó en espera'),
  cl_acceso_rechazado: d(
    'acceso',
    'Su solicitud de acceso no se aprobó',
    'atencion',
  ),
  cl_acceso_revocado: d('acceso', 'Se le revocó el acceso', 'atencion'),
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
  voided: d(
    'servicio',
    'Administración anuló el servicio ya finalizado',
    'atencion',
  ),
  corrected: d('servicio', 'Administración corrigió el servicio', 'atencion'),
  final_state_changed: d(
    'servicio',
    'Administración cambió el estado final del servicio',
    'atencion',
  ),
  extra_updated: d('servicio', 'Administración corrigió un extra'),
  extra_removed: d('servicio', 'Administración quitó un extra', 'atencion'),
  extension_updated: d('servicio', 'Administración corrigió una extensión'),
  extension_removed: d(
    'servicio',
    'Administración quitó una extensión',
    'atencion',
  ),
  trip_corrected: d('viaje', 'Administración corrigió un viaje', 'atencion'),
  uber_fare_corrected: d('viaje', 'Se corrigió la tarifa del Uber', 'atencion'),
};

const SANCION: Record<string, Descripcion> = {
  suspension: d('conducta', 'Suspensión', 'grave'),
  permanent_ban: d('conducta', 'Desvinculación', 'grave'),
  fine: d('conducta', 'Multa', 'grave'),
};

/** Los mismos viajes leidos desde el chofer. */
const VIAJE_DEL_CHOFER: Record<string, Descripcion> = {
  notificado: d('viaje', 'Le llegó un viaje'),
  aceptado: d('viaje', 'Aceptó un viaje', 'bueno'),
  en_camino: d('viaje', 'Va por la modelo'),
  llegado: d('viaje', 'Llegó por la modelo'),
  en_curso: d('viaje', 'Viaje en curso'),
  finalizado: d('viaje', 'Completó un viaje', 'bueno'),
  rechazado: d('viaje', 'Rechazó un viaje', 'atencion'),
  cancelado: d('viaje', 'Viaje cancelado', 'atencion'),
};

const CALIFICACION_DEL_CHOFER: Record<string, Descripcion> = {
  employee_to_driver: d('calificacion', 'Una modelo lo calificó'),
  driver_to_employee: d('calificacion', 'Calificó a una modelo'),
};

const CALIFICACION_DEL_CLIENTE: Record<string, Descripcion> = {
  employee_to_client: d('calificacion', 'Una modelo lo calificó'),
  client_to_employee: d('calificacion', 'Calificó a una modelo'),
};

/** Campos vigilados por `registrar_cambios_de_perfil`, como `entidad.columna`. */
const CAMPOS: Record<string, Descripcion> = {
  'empleada.nombre_artistico': d('perfil', 'Cambió el nombre artístico'),
  'empleada.nombre_real': d('perfil', 'Cambió el nombre real'),
  'empleada.slug_catalogo': d('perfil', 'Cambió la dirección en el catálogo'),
  'empleada.precio_base_hora': d(
    'perfil',
    'Cambió la tarifa por hora',
    'atencion',
  ),
  'empleada.catalogo_activo': d(
    'perfil',
    'Cambió su visibilidad en el catálogo',
    'atencion',
  ),
  'empleada.jefe_id': d('perfil', 'Cambió de jefe', 'atencion'),
  'empleada.jefe_secundario_id': d('perfil', 'Cambió de jefe secundario'),
  'empleada.apartment_id': d('perfil', 'Cambió de departamento'),
  'empleada.politica_besos': d('perfil', 'Cambió su política de besos'),
  'empleada.descripcion': d('perfil', 'Cambió la descripción'),
  'empleada.foto_perfil_url': d('perfil', 'Cambió la foto de perfil'),
  'chofer.nombre': d('perfil', 'Cambió el nombre'),
  'chofer.telefono': d('perfil', 'Cambió el teléfono'),
  'chofer.vehiculo_marca': d('perfil', 'Cambió la marca del vehículo'),
  'chofer.vehiculo_modelo': d('perfil', 'Cambió el modelo del vehículo'),
  'chofer.vehiculo_color': d('perfil', 'Cambió el color del vehículo'),
  'chofer.vehiculo_placa': d(
    'perfil',
    'Cambió la placa del vehículo',
    'atencion',
  ),
  'usuario.email': d('perfil', 'Cambió el correo de acceso', 'atencion'),
  'usuario.rol': d('perfil', 'Cambió el rol', 'atencion'),
  'usuario.activo': d('perfil', 'Se activó o desactivó la cuenta', 'grave'),
  'usuario.nombre': d('perfil', 'Cambió el nombre'),
  'usuario.apellido': d('perfil', 'Cambió el apellido'),
  'usuario.telefono': d('perfil', 'Cambió el teléfono'),
  'usuario.password_hash': d('perfil', 'Se cambió la contraseña'),
  'cliente.nombre': d('perfil', 'Cambió el nombre'),
  'cliente.telefono': d('perfil', 'Cambió el teléfono'),
};

/** Lo que un jefe o admin cambio en el perfil de otra persona. */
const CAMPOS_DE_OTRO: Record<string, Descripcion> = Object.fromEntries(
  Object.entries(CAMPOS).map(([clave, descripcion]) => [
    clave,
    d(
      'equipo',
      `Editó un perfil: ${descripcion.titulo.charAt(0).toLowerCase()}${descripcion.titulo.slice(1)}`,
    ),
  ]),
);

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

/** La linea de tiempo de un servicio: el sujeto de cada frase se dice. */
const DEL_SERVICIO: Record<string, Descripcion> = {
  creado: d('servicio', 'El cliente pidió el servicio'),
  grupal: d('servicio', 'Se pidió como servicio grupal'),
  manual: d('servicio', 'Se registró a mano'),
  finalizado: d('servicio', 'Servicio completado', 'bueno'),
  llegada_casa: d('servicio', 'La modelo llegó a casa', 'bueno'),
  cancelado: d('servicio', 'Servicio cancelado', 'atencion'),
  reasignado: d('servicio', 'Se pasó a otra modelo', 'atencion'),
  extension: d('servicio', 'Se extendió el servicio', 'bueno'),
  extra: d('servicio', 'Se vendió un extra', 'bueno'),
  prorroga: d('servicio', 'La modelo pidió una prórroga'),
  solicitud_manual: d('servicio', 'La modelo pidió registrarlo a mano'),
  viaje_ofrecido: d('viaje', 'Se buscó chofer'),
  viaje_aceptado: d('viaje', 'Un chofer tomó el viaje'),
  viaje_iniciado: d('viaje', 'Empezó el viaje'),
  tarifa_confirmada: d('dinero', 'Se confirmó la tarifa del viaje'),
  comprobante: d('dinero', 'Llegó un comprobante de pago'),
  comprobante_revisado: d('dinero', 'Se revisó el comprobante'),
  pago: d('dinero', 'Se registró un pago', 'bueno'),
  chat_tomado: d('chat', 'Una persona tomó el chat del cliente'),
  reporte: d('conducta', 'Se levantó un reporte de conducta', 'grave'),
  queja: d('conducta', 'Queja sobre la modelo', 'grave'),
  encuesta: d('calificacion', 'El chofer llenó su encuesta'),
  'calif:client_to_employee': d(
    'calificacion',
    'El cliente calificó a la modelo',
  ),
  'calif:employee_to_client': d(
    'calificacion',
    'La modelo calificó al cliente',
  ),
  'calif:driver_to_employee': d(
    'calificacion',
    'El chofer calificó a la modelo',
  ),
  'calif:employee_to_driver': d('calificacion', 'La modelo calificó al chofer'),
  'op:ASIGNAR': d('servicio', 'Se aceptó la solicitud y se asignó la modelo'),
  'op:EMPLOYEE_ACCEPTANCE_REQUESTED': d(
    'servicio',
    'Se le pidió a la modelo que aceptara',
  ),
  'op:EMPLOYEE_ACCEPTANCE_REMINDER': d(
    'servicio',
    'Se le recordó a la modelo',
    'atencion',
  ),
  'op:EMPLOYEE_ACCEPTANCE_ESCALATED': d(
    'servicio',
    'La modelo no respondió a tiempo',
    'grave',
  ),
  'op:EMPLOYEE_ACCEPTED_SERVICE': d('servicio', 'La modelo aceptó', 'bueno'),
  'op:EMPLOYEE_REJECTED_SERVICE': d(
    'servicio',
    'La modelo rechazó',
    'atencion',
  ),
  'op:EMPLOYEE_EN_ROUTE': d('servicio', 'La modelo salió hacia el cliente'),
  'op:EMPLOYEE_ARRIVED': d('servicio', 'La modelo llegó con el cliente'),
  'op:SERVICE_STARTED': d('servicio', 'Empezó el servicio'),
  'op:SERVICE_PANIC_ACTIVATED': d(
    'servicio',
    'La modelo activó el botón de pánico',
    'grave',
  ),
  'op:RETURN_PREPARATION_STARTED': d(
    'servicio',
    'La modelo se preparó para regresar',
  ),
  'op:EMPLOYEE_RETURNING': d('servicio', 'La modelo va de regreso'),
  'op:TRANSPORT_ASSIGNED': d('viaje', 'Se asignó chofer'),
  'op:EXTERNAL_TRANSPORT_ASSIGNED': d('viaje', 'Se asignó transporte externo'),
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
  ['chv:', VIAJE_DEL_CHOFER, 'viaje'],
  ['calif_chofer:', CALIFICACION_DEL_CHOFER, 'calificacion'],
  ['calif_cliente:', CALIFICACION_DEL_CLIENTE, 'calificacion'],
  ['perfil:', CAMPOS, 'perfil'],
  ['editado:', CAMPOS_DE_OTRO, 'equipo'],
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
  'de true a false': 'de sí a no',
  'de false a true': 'de no a sí',
  'de vacío a true': 'a sí',
  'de vacío a false': 'a no',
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
  if (clave.startsWith('sv:')) {
    const resto = clave.slice(3);
    return DEL_SERVICIO[resto] ?? describirEvento(resto);
  }
  for (const [prefijo, tabla, categoria] of PREFIJOS) {
    if (clave.startsWith(prefijo)) {
      const resto = clave.slice(prefijo.length);
      return tabla[resto] ?? d(categoria, legible(resto));
    }
  }
  return d('servicio', legible(clave));
}

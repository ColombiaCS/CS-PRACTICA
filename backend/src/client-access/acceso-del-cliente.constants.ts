/**
 * Estados del acceso de un cliente. `en_espera` es el unico que el cliente ve
 * como "solicitud recibida"; `rechazado` y `revocado` se le muestran con el
 * mismo texto y la palabra "rechazado" no sale nunca en su interfaz.
 */
export const ESTADOS_DE_ACCESO = [
  'concedido',
  'en_espera',
  'rechazado',
  'revocado',
] as const;
export type EstadoDeAcceso = (typeof ESTADOS_DE_ACCESO)[number];

export const MODOS_DE_ACCESO = ['abierto', 'exclusivo'] as const;
export type ModoDeAcceso = (typeof MODOS_DE_ACCESO)[number];

/** Origen de un cambio de estado, para la bitacora y la ficha. */
export type OrigenDeAcceso =
  | 'historico'
  | 'registro_abierto'
  | 'solicitud'
  | 'referido'
  | 'manual'
  | 'purga_omitida';

/** Codigo que el frontend lee en el 403 para llevar al cliente a su cuenta. */
export const CODIGO_ACCESO_INACTIVO = 'ACCESO_CLIENTE_INACTIVO';
/** 403 del registro cuando el modo es exclusivo y la lista de espera esta cerrada. */
export const CODIGO_REGISTRO_POR_INVITACION = 'REGISTRO_POR_INVITACION';

/** Dias tras los que una solicitud sin atender se purga. */
export const DIAS_DE_RETENCION_DE_SOLICITUDES = 90;

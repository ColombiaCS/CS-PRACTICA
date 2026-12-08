/**
 * Control de transferencias: tipos de la respuesta de
 * `GET /services/receipts/control` y el vocabulario de sus estados.
 */

export type EstadoMarcable = "DUPLICADO" | "REBOTADO" | "RECHAZADO";

export type TransferenciasPorEstado = {
  estado: string;
  cantidad: number;
  monto: number;
};

export type TransferenciaMarcada = {
  id: string;
  servicioId: string | null;
  estado: string;
  monto: number | null;
  montoEsperado: number | null;
  cliente: string | null;
  idSpei: string | null;
  creadoAt: string;
  actualizadoAt: string;
};

export type EventoDeTransferencia = {
  id: string;
  receiptId: string;
  servicioId: string | null;
  estadoAnterior: string | null;
  estadoNuevo: string;
  nota: string | null;
  usuario: string | null;
  creadoAt: string;
};

export type ControlDeTransferencias = {
  porEstado: TransferenciasPorEstado[];
  marcados: TransferenciaMarcada[];
  eventos: EventoDeTransferencia[];
};

/** Estados que el control resume arriba, en el orden en que se leen. */
export const ESTADOS_DEL_CONTROL = [
  "CONFIRMADO",
  "APROBADO",
  "PENDIENTE_REVISION",
  "DUPLICADO",
  "REBOTADO",
  "RECHAZADO",
] as const;

const ETIQUETAS: Record<string, string> = {
  CONFIRMADO: "Confirmadas con CEP",
  APROBADO: "Aprobadas",
  PAGO_REGISTRADO: "Pago registrado",
  PENDIENTE_REVISION: "Por revisar",
  DUPLICADO: "Duplicadas",
  DUPLICADO_DETECTADO: "Posible duplicado",
  DUPLICADO_POR_REVISAR: "Duplicado por revisar",
  REBOTADO: "Rebotadas",
  RECHAZADO: "Rechazadas",
  CUENTA_NO_AUTORIZADA: "Cuenta no autorizada",
  PROCESANDO: "Procesando",
  ERROR_VALIDACION: "Error de validación",
  SIN_ESTADO: "Sin estado",
};

/** Etiqueta legible de un estado; si no se conoce, el texto tal cual llega. */
export function etiquetaDeEstado(estado: string): string {
  return ETIQUETAS[estado] ?? estado;
}

/**
 * Titulo del indicador. El resumen cuenta aparte lo confirmado, asi que sus
 * "aprobadas" son las que solo leyo la IA y aun no tienen CEP.
 */
export function etiquetaDeIndicador(estado: string): string {
  return estado === "APROBADO" ? "Por confirmar CEP" : etiquetaDeEstado(estado);
}

/** Cantidad de comprobantes de un estado, 0 si no hay ninguno. */
export function cantidadDe(
  porEstado: TransferenciasPorEstado[],
  estado: string,
): number {
  return porEstado.find((fila) => fila.estado === estado)?.cantidad ?? 0;
}

/** Cuantas transferencias piden atencion: por revisar, duplicadas o rebotadas. */
export function pendientesDeAtencion(porEstado: TransferenciasPorEstado[]): number {
  return (
    cantidadDe(porEstado, "PENDIENTE_REVISION") +
    cantidadDe(porEstado, "DUPLICADO") +
    cantidadDe(porEstado, "REBOTADO")
  );
}

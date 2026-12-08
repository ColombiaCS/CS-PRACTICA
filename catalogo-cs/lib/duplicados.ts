/**
 * Comprobantes duplicados: tipos de `GET /receipt-duplicates` y su vocabulario.
 *
 * El cliente nunca ve nada de esto; solo lo leen jefe, admin y auditor.
 */

export type EstadoDeDuplicado = "pendiente" | "aprobado" | "descartado";

/** Tipo del evento de tiempo real con el que el backend avisa de un duplicado. */
export const DUPLICADO_DETECTADO = "receipt.duplicate.detected";
export const DUPLICADO_RESUELTO = "receipt.duplicate.resolved";

export type FilaDeDuplicado = {
  id: string;
  receiptId: string;
  originalReceiptId: string | null;
  clienteId: string | null;
  cliente: string | null;
  servicioId: string | null;
  claveRastreo: string;
  estado: EstadoDeDuplicado;
  monto: number | null;
  creadoAt: string;
  resueltoAt: string | null;
};

export type ListaDeDuplicados = {
  items: FilaDeDuplicado[];
  pendientes: number;
};

export type ComprobanteDelDuplicado = {
  id: string;
  url: string | null;
  estado: string | null;
  monto: number | null;
  montoEsperado: number | null;
  bancoOrigen: string | null;
  fechaTransferencia: string | null;
  claveRastreo: string | null;
  confirmado: boolean;
  creadoAt: string;
};

export type DetalleDeDuplicado = FilaDeDuplicado & {
  estadoPrevio: string;
  notaResolucion: string | null;
  resueltoPor: string | null;
  comprobante: ComprobanteDelDuplicado | null;
  original: ComprobanteDelDuplicado | null;
  bloqueoDelCliente: {
    bloqueado: boolean;
    tipo: string | null;
    motivo: string | null;
    hasta: string | null;
  };
  duplicadosDelCliente: number;
};

export const ETIQUETA_DE_DUPLICADO: Record<EstadoDeDuplicado, string> = {
  pendiente: "Por revisar",
  aprobado: "Aprobado como válido",
  descartado: "Descartado",
};

/** Base del panel segun el rol: cada uno tiene su propia ruta de la pantalla. */
export type BaseDelPanel = "/admin" | "/jefe";

export function rutaDelDuplicado(base: BaseDelPanel, id?: string): string {
  return id ? `${base}/duplicados/${id}` : `${base}/duplicados`;
}

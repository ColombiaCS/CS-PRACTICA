/**
 * Comprobantes por autorizar: tipos de `GET /receipt-authorizations` y el
 * vocabulario del aviso en tiempo real.
 *
 * Una transferencia no se comprueba sola. Cada comprobante que llega avisa al
 * jefe responsable y al admin, y nada se da por pagado hasta que una persona lo
 * autoriza con el CEP o lo rechaza.
 */

/** Tipo del evento de tiempo real con el que el backend avisa de un comprobante. */
export const COMPROBANTE_POR_AUTORIZAR = "receipt.authorization.requested";

export type ComprobantePorAutorizar = {
  id: string;
  conversationId: string | null;
  servicioId: string | null;
  serviceType: "individual" | "grupal" | null;
  cliente: string | null;
  estado: string;
  tipoCobro: string | null;
  url: string | null;
  monto: number | null;
  montoEsperado: number | null;
  bancoOrigen: string | null;
  bancoDestino: string | null;
  cuentaDestino: string | null;
  claveRastreo: string | null;
  referencia: string | null;
  folio?: string | null;
  fechaTransferencia: string | null;
  observaciones: string | null;
  ubicacionPorAprobar: boolean;
  confirmadoAt: string | null;
  esPrueba: boolean;
  creadoAt: string;
};

export type ListaDeComprobantesPorAutorizar = {
  items: ComprobantePorAutorizar[];
  pendientes: number;
};

/** Pantalla donde se autoriza, segun el panel. */
export function rutaDeComprobantes(base: "/admin" | "/jefe"): string {
  return `${base}/transferencias`;
}

/** Lo que la IA concluyo, dicho para quien va a decidir (no es una confirmación). */
export const LECTURA_DE_LA_FOTO: Record<string, string> = {
  APROBADO: "La foto parece correcta",
  PENDIENTE_REVISION: "La foto necesita revisión",
  RECHAZADO: "La foto no cuadra",
  REBOTADO: "Transferencia rebotada",
  DUPLICADO: "Comprobante duplicado",
};

/** Pestañas de la bandeja; el contador de arriba es siempre el de pendientes. */
export type EstadoDeLaBandeja = "pendiente" | "autorizado" | "rechazado";

export const PESTANAS_DE_LA_BANDEJA: ReadonlyArray<{
  estado: EstadoDeLaBandeja;
  etiqueta: string;
}> = [
  { estado: "pendiente", etiqueta: "Pendientes" },
  { estado: "autorizado", etiqueta: "Autorizados" },
  { estado: "rechazado", etiqueta: "Rechazados" },
];

/** Cualquier valor de la URL que no sea una pestaña conocida cae en pendientes. */
export function estadoDeLaBandeja(valor: string | undefined): EstadoDeLaBandeja {
  return PESTANAS_DE_LA_BANDEJA.some((p) => p.estado === valor)
    ? (valor as EstadoDeLaBandeja)
    : "pendiente";
}

export const TEXTO_VACIO: Record<EstadoDeLaBandeja, string> = {
  pendiente: "No hay comprobantes esperando autorización.",
  autorizado: "Todavía no hay comprobantes autorizados.",
  rechazado: "Todavía no hay comprobantes rechazados.",
};

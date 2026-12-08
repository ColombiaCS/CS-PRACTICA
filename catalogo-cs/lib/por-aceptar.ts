import type { CamposDeCercania } from "@/lib/cobro-por-cercania";

/**
 * Servicios que esperan que un jefe o el admin los acepte o rechace.
 *
 * Es lo que devuelve `GET /services/por-aceptar`: solo lo que hace falta para
 * decidir de un vistazo, sin las colecciones pesadas del servicio completo.
 * Aqui vive lo puro (orden, urgencia, redaccion) para probarlo sin navegador.
 */
export type ServicioPorAceptar = CamposDeCercania & {
  id: string;
  serviceType?: "individual" | "grupal";
  createdAt: string;
  cliente?: { id: string; nombre: string | null } | null;
  clienteNombreLibre?: string | null;
  empleada?: { id: string; nombreArtistico: string } | null;
  duracionPactadaHoras: string | number;
  duracionIndefinida?: boolean;
  tipoAgenda?: "inmediato" | "programado";
  fechaProgramada?: string | null;
  totalFinal: string | number;
  metodoPago: string;
  locationNameSnapshot?: string | null;
  locationAddressSnapshot?: string | null;
  habitacion?: string | null;
};

export type UrgenciaDeEspera = "normal" | "atencion" | "urgente";

/** Desde cuando una espera deja de ser normal (minutos). */
const MINUTOS_ATENCION = 5;
const MINUTOS_URGENTE = 15;

/** El que mas lleva esperando, primero. No muta la lista recibida. */
export function ordenarPorAntiguedad<T extends { createdAt: string }>(
  servicios: readonly T[],
): T[] {
  return [...servicios].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );
}

export function minutosEsperando(createdAt: string, ahora: number): number {
  const desde = new Date(createdAt).getTime();
  if (Number.isNaN(desde)) return 0;
  return Math.max(0, Math.floor((ahora - desde) / 60_000));
}

export function urgenciaDeEspera(minutos: number): UrgenciaDeEspera {
  if (minutos >= MINUTOS_URGENTE) return "urgente";
  if (minutos >= MINUTOS_ATENCION) return "atencion";
  return "normal";
}

/** "Hace un momento", "12 min", "2 h 5 min", "1 día". */
export function textoDeEspera(minutos: number): string {
  if (minutos < 1) return "Hace un momento";
  if (minutos < 60) return `${minutos} min`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) {
    const resto = minutos % 60;
    return resto ? `${horas} h ${resto} min` : `${horas} h`;
  }
  const dias = Math.floor(horas / 24);
  return dias === 1 ? "1 día" : `${dias} días`;
}

/**
 * Eventos en vivo tras los que la lista puede haber cambiado: llega o se
 * edita un servicio, alguien lo acepta, rechaza o cancela, o entra una
 * solicitud manual o de grupo. El resto del flujo (ubicaciones de choferes,
 * mensajes de chat) no la toca y no justifica pedir la pantalla de nuevo.
 */
export function eventoAfectaPorAceptar(tipo: string | undefined): boolean {
  if (!tipo) return false;
  return (
    tipo === "new_service" ||
    tipo.startsWith("service_") ||
    tipo.startsWith("manual_service_") ||
    tipo.startsWith("group_service_") ||
    tipo.startsWith("group_location_")
  );
}

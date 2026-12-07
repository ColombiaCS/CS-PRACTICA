import type { BadgeTone } from "@/components/erp/primitives";
import type {
  ConductReport,
  DisciplinarySanction,
  PersonType,
  RatingDirection,
} from "@/lib/actions/discipline";
import { APP_LOCALE, APP_TIME_ZONE } from "@/lib/locale";

/*
 * Etiquetas de reportes, sanciones y calificaciones para las pantallas de
 * lectura del auditor. Las del panel de admin viven dentro de sus componentes
 * (con sus acciones); estas son la fuente unica del area de solo lectura.
 */

export const PERSONA_LABEL: Record<PersonType, string> = {
  client: "Cliente",
  employee: "Empleada",
  driver: "Chofer",
  boss: "Jefe de zona",
};

export const DIRECCION_LABEL: Record<RatingDirection, string> = {
  client_to_employee: "Cliente a modelo",
  employee_to_client: "Modelo a cliente",
  driver_to_employee: "Chofer a modelo",
  employee_to_driver: "Modelo a chofer",
};

export const MOTIVO_LABEL: Record<string, string> = {
  trato_inadecuado: "Trato inadecuado",
  demora_impuntualidad: "Demora o impuntualidad",
  incumplimiento: "Incumplimiento",
  cobro: "Cobro",
  seguridad: "Seguridad",
  otro: "Otro",
};

export const ESTADO_REPORTE_LABEL: Record<ConductReport["status"], string> = {
  nuevo: "Nuevo",
  en_revision: "En revisión",
  cerrado: "Cerrado",
};

export const ESTADO_REPORTE_TONE: Record<ConductReport["status"], BadgeTone> = {
  nuevo: "amber",
  en_revision: "blue",
  cerrado: "zinc",
};

export const PRIORIDAD_TONE: Record<ConductReport["priority"], BadgeTone> = {
  normal: "zinc",
  alta: "amber",
  urgente: "red",
};

export const SANCION_LABEL: Record<DisciplinarySanction["type"], string> = {
  suspension: "Suspensión",
  permanent_ban: "Baneo permanente",
  fine: "Multa",
};

export const SANCION_ESTADO_LABEL: Record<DisciplinarySanction["status"], string> = {
  active: "Vigente",
  revoked: "Revocada",
  expired: "Vencida",
};

export const SANCION_ESTADO_TONE: Record<DisciplinarySanction["status"], BadgeTone> = {
  active: "red",
  revoked: "zinc",
  expired: "zinc",
};

export const APELACION_LABEL: Record<string, string> = {
  none: "Sin apelación",
  pending: "Apelación pendiente",
  upheld: "Calificación confirmada",
  overturned: "Calificación anulada",
};

export const APELACION_TONE: Record<string, BadgeTone> = {
  none: "zinc",
  pending: "gold",
  upheld: "green",
  overturned: "amber",
};

/** Fecha y hora en la zona del negocio, o null si falta o no se puede leer. */
export function fechaHora(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return null;
  return new Intl.DateTimeFormat(APP_LOCALE, {
    timeZone: APP_TIME_ZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(fecha);
}

/** Nombre de quien aparece en una fila, con el tipo de persona si no hay nombre. */
export function nombreOTipo(nombre: string | null | undefined, tipo: PersonType) {
  return nombre || PERSONA_LABEL[tipo];
}

/** Rutas del area del auditor para los destinos de disciplina. */
export const rutasDeAuditoria = {
  caso: (servicioId: string) => `/auditor/reportes/caso/${servicioId}`,
  expediente: (tipo: PersonType, id: string) =>
    `/auditor/calificaciones/${tipo}/${id}`,
};

/** Destino de una fila: el caso del servicio si lo hay; si no, la persona. */
export function destinoDeFila(
  servicioId: string | null | undefined,
  tipo: PersonType,
  id: string,
) {
  return servicioId
    ? rutasDeAuditoria.caso(servicioId)
    : rutasDeAuditoria.expediente(tipo, id);
}

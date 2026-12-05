import { APP_LOCALE, APP_TIME_ZONE } from "@/lib/locale";
import type { BadgeTone } from "@/components/erp/primitives";

/** Etiquetas y formatos compartidos por las piezas del historial de la modelo. */

export const ESTADO_SERVICIO: Record<string, { label: string; tone: BadgeTone }> = {
  pendiente: { label: "Pendiente", tone: "amber" },
  agendado: { label: "Agendado", tone: "blue" },
  en_curso: { label: "En curso", tone: "blue" },
  finalizado: { label: "Completado", tone: "green" },
  cancelado: { label: "Cancelado", tone: "red" },
};

export const ESTADO_VIAJE: Record<string, string> = {
  notificado: "buscando chofer",
  aceptado: "aceptado",
  en_camino: "en camino",
  llegado: "chofer llegó",
  en_curso: "en curso",
  finalizado: "completado",
  rechazado: "rechazado",
  cancelado: "cancelado",
};

export const METODO_PAGO: Record<string, string> = {
  efectivo: "Efectivo",
  tarjeta: "Tarjeta",
  transferencia: "Transferencia",
  mixto: "Mixto",
};

export const QUIEN_CANCELA: Record<string, string> = {
  admin: "Administración",
  jefe: "Jefe",
  empleada: "Ella",
  cliente: "Cliente",
  chofer: "Chofer",
  sistema: "Sistema",
};

export const ATRIBUCION: Record<string, { label: string; tone: BadgeTone }> = {
  empleada: { label: "Atribuible a ella", tone: "red" },
  cliente: { label: "Del cliente", tone: "zinc" },
  operacion: { label: "De la oficina", tone: "amber" },
  ninguno: { label: "Sin atribuir", tone: "zinc" },
};

export function fechaCorta(iso: string | null | undefined): string {
  if (!iso) return "Sin registro";
  return new Intl.DateTimeFormat(APP_LOCALE, {
    timeZone: APP_TIME_ZONE,
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(iso));
}

export function hora(iso: string): string {
  return new Intl.DateTimeFormat(APP_LOCALE, {
    timeZone: APP_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

/** Clave del dia en hora del negocio, para agrupar la linea de tiempo. */
export function claveDelDia(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

export function diaLargo(iso: string): string {
  return new Intl.DateTimeFormat(APP_LOCALE, {
    timeZone: APP_TIME_ZONE,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(iso));
}

/** "103 días", "3 meses", "1 año y 2 meses": la antigüedad como se dice. */
export function antiguedad(dias: number): string {
  if (dias < 60) return `${dias} ${dias === 1 ? "día" : "días"}`;
  const meses = Math.floor(dias / 30.44);
  if (meses < 12) return `${meses} meses`;
  const anios = Math.floor(meses / 12);
  const resto = meses % 12;
  const a = `${anios} ${anios === 1 ? "año" : "años"}`;
  return resto ? `${a} y ${resto} ${resto === 1 ? "mes" : "meses"}` : a;
}

export function estrellas(valor: number | null): string {
  return valor === null ? "Sin datos" : valor.toFixed(1);
}

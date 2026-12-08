import { APP_LOCALE, APP_TIME_ZONE } from "@/lib/locale";

/**
 * Quien se quita del sistema. Coincide con las tres rutas del backend que
 * terminan en el mismo servicio: `/users`, `/employees` y `/drivers`.
 */
export type TipoDePersona = "usuario" | "empleada" | "chofer";

/** Lo que el panel necesita saber tras quitar o reactivar a alguien. */
export type ResultadoDeBaja =
  | {
      ok: true;
      /** `eliminado`: se borro. `baja`: queda desactivada con su historial. */
      resultado: "eliminado" | "baja" | "reactivada";
      mensaje: string;
    }
  | { ok: false; error: string };

export const RUTA_DE_PERSONA: Record<TipoDePersona, string> = {
  usuario: "/users",
  empleada: "/employees",
  chofer: "/drivers",
};

/** Fecha de la baja tal como se muestra en fichas y listados. */
export function formatearFechaDeBaja(iso: string | null | undefined): string {
  if (!iso) return "";
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return "";
  return new Intl.DateTimeFormat(APP_LOCALE, {
    timeZone: APP_TIME_ZONE,
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(fecha);
}

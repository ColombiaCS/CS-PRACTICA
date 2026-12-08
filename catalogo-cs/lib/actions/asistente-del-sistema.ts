"use server";

import { apiFetch } from "@/lib/api-server";
import { isRedirectError } from "@/lib/auth";
import {
  MENSAJE_SIN_SERVICIO,
  type GuiaDelRol,
  type RespuestaDelAsistente,
  type TurnoDelHistorial,
} from "@/lib/asistente-del-sistema";

/**
 * `apiFetch` no trae tiempo limite propio: sin este, una IA colgada dejaria la
 * peticion abierta. El backend corta a los 20 s; aqui sobra margen.
 */
const TIMEOUT_MS = 30_000;

export type ResultadoDeGuia =
  | { ok: true; guia: GuiaDelRol }
  | { ok: false; mensaje: string };

export type ResultadoDePregunta =
  | { ok: true; respuesta: RespuestaDelAsistente }
  | { ok: false; mensaje: string };

/** La guia no usa IA: es la parte que tiene que funcionar siempre. */
export async function obtenerGuiaAction(): Promise<ResultadoDeGuia> {
  try {
    const guia = await apiFetch<GuiaDelRol>("/staff-assistant/guia", {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return { ok: true, guia };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    return { ok: false, mensaje: "No se pudo cargar la guia. Intenta de nuevo." };
  }
}

export async function preguntarAction(entrada: {
  pregunta: string;
  historial: TurnoDelHistorial[];
  pantalla?: string;
}): Promise<ResultadoDePregunta> {
  try {
    const respuesta = await apiFetch<RespuestaDelAsistente>(
      "/staff-assistant/preguntar",
      {
        method: "POST",
        body: JSON.stringify({
          pregunta: entrada.pregunta,
          historial: entrada.historial.slice(-6),
          ...(entrada.pantalla ? { pantalla: entrada.pantalla } : {}),
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    );
    return { ok: true, respuesta };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    // Nunca se muestra el error crudo del servidor ni del proveedor.
    return { ok: false, mensaje: MENSAJE_SIN_SERVICIO };
  }
}

/** Marca si una respuesta sirvio; un fallo aqui no merece interrumpir a nadie. */
export async function valorarConsultaAction(
  consultaId: string,
  util: boolean,
): Promise<void> {
  try {
    await apiFetch<void>(`/staff-assistant/consultas/${consultaId}/valoracion`, {
      method: "POST",
      body: JSON.stringify({ util }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    if (isRedirectError(error)) throw error;
  }
}

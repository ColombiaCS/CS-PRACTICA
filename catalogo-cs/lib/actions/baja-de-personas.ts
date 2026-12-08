"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { ApiError, apiFetch } from "@/lib/api-server";
import { isRedirectError } from "@/lib/auth";
import { CATALOG_CACHE_TAG } from "@/lib/data/catalog";
import {
  RUTA_DE_PERSONA,
  type ResultadoDeBaja,
  type TipoDePersona,
} from "@/lib/baja-de-personas";

interface RespuestaDelBackend {
  resultado: "eliminado" | "baja" | "reactivada";
  mensaje: string;
}

function motivoDelFallo(error: unknown): string {
  if (error instanceof ApiError) {
    const mensaje = (error.body as { message?: unknown } | undefined)?.message;
    if (Array.isArray(mensaje)) return mensaje.join(". ");
    if (typeof mensaje === "string" && mensaje) return mensaje;
  }
  // Nunca se muestra el texto crudo de un error interno.
  return "No se pudo completar la operación. Intenta de nuevo.";
}

function refrescarPantallas() {
  revalidateTag(CATALOG_CACHE_TAG);
  revalidatePath("/");
  for (const ruta of ["modelos", "choferes", "jefes", "drivers"]) {
    revalidatePath(`/admin/${ruta}`);
  }
}

/**
 * Quita a una persona: el backend la borra si no dejo historial y, si lo dejo,
 * la da de baja. El motivo es obligatorio y queda en la bitacora.
 */
export async function quitarPersonaAction(
  tipo: TipoDePersona,
  id: string,
  motivo: string,
): Promise<ResultadoDeBaja> {
  try {
    const respuesta = await apiFetch<RespuestaDelBackend>(
      `${RUTA_DE_PERSONA[tipo]}/${id}`,
      {
        method: "DELETE",
        body: JSON.stringify({ motivo }),
        authenticated: true,
      },
    );
    refrescarPantallas();
    return { ok: true, resultado: respuesta.resultado, mensaje: respuesta.mensaje };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    return { ok: false, error: motivoDelFallo(error) };
  }
}

/** Devuelve la cuenta de una persona dada de baja; su historial no se tocó. */
export async function reactivarPersonaAction(
  tipo: TipoDePersona,
  id: string,
  motivo: string,
): Promise<ResultadoDeBaja> {
  try {
    const respuesta = await apiFetch<RespuestaDelBackend>(
      `${RUTA_DE_PERSONA[tipo]}/${id}/reactivar`,
      {
        method: "POST",
        body: JSON.stringify({ motivo }),
        authenticated: true,
      },
    );
    refrescarPantallas();
    return { ok: true, resultado: respuesta.resultado, mensaje: respuesta.mensaje };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    return { ok: false, error: motivoDelFallo(error) };
  }
}

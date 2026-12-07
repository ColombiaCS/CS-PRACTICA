"use server";

import { revalidatePath } from "next/cache";
import { apiFetch } from "@/lib/api-server";
import { ejecutarAccion } from "@/lib/ejecutar-accion";
import type { ResultadoAccion } from "@/lib/resultado-accion";
import type { CodigoTelegram, UbicacionTelegram } from "@/lib/types";

/**
 * Telegram solo para que la modelo comparta su ubicacion en tiempo real.
 *
 * Devuelven el fallo como valor: en produccion Next oculta el texto de una
 * excepcion lanzada desde una Server Action.
 */

/** El estado de la modelo que tiene la sesion. */
export async function getEstadoTelegram(): Promise<UbicacionTelegram> {
  return apiFetch<UbicacionTelegram>("/employee-portal/telegram", {
    cache: "no-store",
  });
}

/** Pide el codigo y los enlaces que abren el bot ya con el codigo puesto. */
export async function generarCodigoTelegramAction(): Promise<
  ResultadoAccion<CodigoTelegram>
> {
  return ejecutarAccion(
    () =>
      apiFetch<CodigoTelegram>("/employee-portal/telegram/codigo", {
        method: "POST",
      }),
    "No se pudo preparar la conexión con Telegram.",
  );
}

/** La modelo desconecta su propio Telegram. */
export async function desvincularTelegramAction(): Promise<
  ResultadoAccion<void>
> {
  return ejecutarAccion(async () => {
    await apiFetch("/employee-portal/telegram", { method: "DELETE" });
    revalidatePath("/empleada/portal");
    revalidatePath("/empleada/ajustes");
  }, "No se pudo desconectar Telegram.");
}

/** El admin desconecta el Telegram de una modelo desde su ficha. */
export async function desvincularTelegramDeModeloAction(
  empleadaId: string,
): Promise<ResultadoAccion<void>> {
  return ejecutarAccion(async () => {
    await apiFetch(`/employees/${empleadaId}/telegram`, { method: "DELETE" });
    revalidatePath(`/admin/modelos/${empleadaId}`);
  }, "No se pudo desvincular Telegram.");
}

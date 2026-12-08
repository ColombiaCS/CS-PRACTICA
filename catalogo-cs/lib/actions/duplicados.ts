"use server";

import { revalidatePath } from "next/cache";

import { apiFetch } from "@/lib/api-server";
import { ejecutarAccion } from "@/lib/ejecutar-accion";
import type { ResultadoAccion } from "@/lib/resultado-accion";

/**
 * Aprueba el duplicado como pago valido o lo descarta. Aprobar no confirma el
 * dinero: libera el comprobante al flujo normal, donde se confirma con el CEP.
 * Bloquear al cliente reutiliza `bloquearClienteAction`.
 */
export async function resolverDuplicado(
  id: string,
  decision: "aprobar" | "descartar",
  nota?: string,
): Promise<ResultadoAccion> {
  const resultado = await ejecutarAccion(async () => {
    await apiFetch(`/receipt-duplicates/${id}/${decision}`, {
      method: "POST",
      body: JSON.stringify({ nota: nota?.trim() || undefined }),
    });
  }, "No se pudo resolver el duplicado.");
  if (resultado.ok) {
    revalidatePath("/admin/duplicados");
    revalidatePath("/jefe/duplicados");
    revalidatePath("/admin/transferencias");
  }
  return resultado;
}

"use server";

import { revalidatePath } from "next/cache";

import { apiFetch } from "@/lib/api-server";
import { ejecutarAccion } from "@/lib/ejecutar-accion";
import type { ResultadoAccion } from "@/lib/resultado-accion";
import type { EstadoMarcable } from "@/lib/transferencias";

/**
 * Marca un comprobante como duplicado, rebotado o rechazado. Si el pago ya
 * estaba confirmado, el backend retira la confirmacion y reabre el cobro.
 */
export async function marcarTransferencia(
  comprobanteId: string,
  estado: EstadoMarcable,
  nota?: string,
): Promise<ResultadoAccion> {
  const resultado = await ejecutarAccion(async () => {
    await apiFetch(`/services/receipts/${comprobanteId}/mark`, {
      method: "PATCH",
      body: JSON.stringify({ estado, nota: nota?.trim() || undefined }),
    });
  }, "No se pudo marcar la transferencia.");
  if (resultado.ok) {
    revalidatePath("/admin/transferencias");
    revalidatePath("/admin/dashboard");
  }
  return resultado;
}

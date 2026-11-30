import { apiFetch } from "@/lib/api-server";
import type { ControlDeTransferencias } from "@/lib/transferencias";

/**
 * Control de transferencias para el admin. Las fechas son opcionales y acotan
 * por la de creacion del comprobante (ISO 8601). Para cualquier otro rol el
 * backend responde 403.
 */
export function getControlDeTransferencias(
  desde?: string,
  hasta?: string,
): Promise<ControlDeTransferencias> {
  const params = new URLSearchParams();
  if (desde) params.set("from", desde);
  if (hasta) params.set("to", hasta);
  const consulta = params.size > 0 ? `?${params.toString()}` : "";
  return apiFetch<ControlDeTransferencias>(`/services/receipts/control${consulta}`);
}

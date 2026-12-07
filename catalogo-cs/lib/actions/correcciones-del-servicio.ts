"use server";

import { revalidatePath } from "next/cache";
import { apiFetch } from "@/lib/api-server";
import { ejecutarAccion } from "@/lib/ejecutar-accion";
import type { ResultadoAccion } from "@/lib/resultado-accion";

/**
 * Correcciones del admin sobre un servicio: importes, horas reales, estado
 * final, extras, extensiones y pagos grupales.
 *
 * Todas piden un motivo (el backend exige diez caracteres y lo guarda en la
 * bitacora del servicio) y devuelven el fallo como valor: en produccion Next
 * oculta el texto de una excepcion lanzada desde una Server Action.
 */

/** Lo que cambia una correccion; solo viaja lo que se quiere mover. */
export type CorreccionDelServicio = {
  duracionPactadaHoras?: number;
  precioBaseHoraPactado?: number;
  metodoPago?: "efectivo" | "tarjeta" | "transferencia";
  descuentoClientePorcentaje?: number;
  customerTransportCharge?: number;
  horaInicioServicio?: string;
  horaFinServicio?: string;
  duracionFinalHoras?: number;
};

/** Lo que devuelve el backend tras corregir. `sincronizado` falso es un aviso. */
export type ResultadoDeCorreccion = {
  changed: boolean;
  sincronizado?: boolean;
};

function refrescar(servicioId: string) {
  try {
    revalidatePath(`/admin/services/${servicioId}`);
    revalidatePath("/admin/services");
    revalidatePath("/admin/servicios");
    revalidatePath("/admin/dashboard");
    revalidatePath("/admin/dinero");
    revalidatePath("/jefe/historial");
    revalidatePath("/empleada/historial");
  } catch {
    // Fuera de una peticion no hay cache que invalidar.
  }
}

function enviar(
  servicioId: string,
  ruta: string,
  method: "POST" | "PATCH" | "DELETE",
  body: Record<string, unknown>,
  porDefecto: string,
): Promise<ResultadoAccion<ResultadoDeCorreccion>> {
  return ejecutarAccion(async () => {
    const data = await apiFetch<ResultadoDeCorreccion>(
      `/admin/service-control/${servicioId}${ruta}`,
      { method, body: JSON.stringify(body) },
    );
    refrescar(servicioId);
    return data;
  }, porDefecto);
}

export async function corregirServicioAction(
  servicioId: string,
  cambios: CorreccionDelServicio,
  reason: string,
) {
  return enviar(
    servicioId,
    "/correct",
    "POST",
    { ...cambios, reason },
    "No se pudo corregir el servicio.",
  );
}

export async function cambiarEstadoFinalAction(
  servicioId: string,
  estado: "cancelado" | "finalizado",
  reason: string,
  horas?: { horaInicioServicio: string; horaFinServicio: string },
) {
  return enviar(
    servicioId,
    "/change-final-state",
    "POST",
    { estado, reason, ...horas },
    "No se pudo cambiar el estado del servicio.",
  );
}

export async function corregirExtraAction(
  servicioId: string,
  extraId: string,
  cambios: { precioCobrado?: number; metodoPago?: "tarjeta" | "transferencia" | "efectivo" },
  reason: string,
) {
  return enviar(
    servicioId,
    `/extras/${extraId}`,
    "PATCH",
    { ...cambios, reason },
    "No se pudo corregir el extra.",
  );
}

export async function quitarExtraAction(
  servicioId: string,
  extraId: string,
  reason: string,
) {
  return enviar(
    servicioId,
    `/extras/${extraId}`,
    "DELETE",
    { reason },
    "No se pudo quitar el extra.",
  );
}

export async function corregirExtensionAction(
  servicioId: string,
  extensionId: string,
  cambios: { horasAgregadas?: number; montoAgregado?: number },
  reason: string,
) {
  return enviar(
    servicioId,
    `/extensions/${extensionId}`,
    "PATCH",
    { ...cambios, reason },
    "No se pudo corregir la extensión.",
  );
}

export async function quitarExtensionAction(
  servicioId: string,
  extensionId: string,
  reason: string,
) {
  return enviar(
    servicioId,
    `/extensions/${extensionId}`,
    "DELETE",
    { reason },
    "No se pudo quitar la extensión.",
  );
}

/** Anula un pago grupal aplicado: el comprobante vuelve a aprobado. */
export async function anularPagoGrupalAction(
  servicioId: string,
  pagoId: string,
  reason: string,
): Promise<ResultadoAccion<void>> {
  return ejecutarAccion(async () => {
    await apiFetch(
      `/group-services/services/${servicioId}/payments/${pagoId}/void`,
      { method: "POST", body: JSON.stringify({ reason }) },
    );
    refrescar(servicioId);
  }, "No se pudo anular el pago.");
}

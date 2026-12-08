"use server";

import { revalidatePath } from "next/cache";

import type { EstadoDeAcceso, ModoDeAcceso } from "@/lib/acceso-cliente";
import { ApiError, apiFetch } from "@/lib/api-server";
import { getCurrentUser } from "@/lib/auth";

/** Solo el admin cambia el acceso de un cliente; el jefe y el auditor lo leen. */
async function requireAdmin() {
  const user = await getCurrentUser();
  if (!user || user.rol !== "admin") {
    throw new Error("Acceso no autorizado");
  }
  return user;
}

export type AjustesDeAcceso = ModoDeAcceso & {
  actualizadoAt: string;
  actualizadoPorNombre: string | null;
  enEspera: number;
};

export type SolicitudDeAcceso = {
  clienteId: string;
  nombre: string | null;
  email: string;
  telefonoVerificado: boolean;
  estado: EstadoDeAcceso;
  /** `referido` sube la solicitud en la bandeja; no concede nada. */
  origen: string;
  creadoAt: string;
  actualizadoAt: string | null;
  actualizadoPorNombre: string | null;
};

export type AccionDeAcceso = "conceder" | "rechazar" | "revocar";

export type ResultadoDeAcceso =
  | { ok: true; estado: EstadoDeAcceso }
  | { ok: false; error: string; servicioEnCurso?: boolean };

export async function getAjustesDeAcceso(): Promise<AjustesDeAcceso> {
  await requireAdmin();
  return apiFetch<AjustesDeAcceso>("/client-access/ajustes", {
    authenticated: true,
  });
}

export async function getSolicitudesDeAcceso(
  estado: EstadoDeAcceso,
): Promise<{ items: SolicitudDeAcceso[]; total: number }> {
  await requireAdmin();
  return apiFetch(`/client-access/solicitudes?estado=${estado}&limit=100`, {
    authenticated: true,
  });
}

export async function actualizarAjustesDeAccesoAction(
  cambios: Partial<{ modo: ModoDeAcceso["modo"]; listaDeEsperaAbierta: boolean }>,
): Promise<{ ok: true; ajustes: AjustesDeAcceso } | { ok: false; error: string }> {
  try {
    await requireAdmin();
    const ajustes = await apiFetch<AjustesDeAcceso>("/client-access/ajustes", {
      method: "PATCH",
      body: JSON.stringify(cambios),
      authenticated: true,
    });
    revalidatePath("/admin/clientes/acceso");
    return { ok: true, ajustes };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "No se pudo guardar el ajuste.",
    };
  }
}

export async function cambiarAccesoAction(
  clienteId: string,
  accion: AccionDeAcceso,
  motivo: string,
  confirmarServicioEnCurso = false,
): Promise<ResultadoDeAcceso> {
  try {
    await requireAdmin();
    const respuesta = await apiFetch<{ estado: EstadoDeAcceso }>(
      `/client-access/clientes/${clienteId}/${accion}`,
      {
        method: "POST",
        body: JSON.stringify({
          motivo,
          ...(confirmarServicioEnCurso ? { confirmarServicioEnCurso: true } : {}),
        }),
        authenticated: true,
      },
    );
    revalidatePath(`/admin/clientes/${clienteId}`);
    revalidatePath("/admin/clientes/acceso");
    return { ok: true, estado: respuesta.estado };
  } catch (error) {
    const codigo = (
      error instanceof ApiError ? (error.body as { codigo?: string } | undefined) : undefined
    )?.codigo;
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "No se pudo cambiar el acceso.",
      servicioEnCurso: codigo === "SERVICIO_EN_CURSO",
    };
  }
}

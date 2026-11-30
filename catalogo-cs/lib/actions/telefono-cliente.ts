"use server";

import { apiFetch, ApiError } from "@/lib/api-server";
import { isRedirectError } from "@/lib/auth";

export type EstadoDelTelefono = {
  /** Numero con solo los ultimos cuatro digitos visibles, o `null`. */
  telefono: string | null;
  verificado: boolean;
};

export type ResultadoTelefono =
  | { success: true }
  | { success: false; error: string };

export type ResultadoCambioDeTelefono =
  | { success: true; data: EstadoDelTelefono }
  | { success: false; error: string };

/** Devuelve el mensaje del backend para que el cliente sepa que corregir. */
function falla(error: unknown, porDefecto: string): { success: false; error: string } {
  if (error instanceof ApiError && error.message) {
    return { success: false, error: error.message };
  }
  console.error("telefono-cliente error:", error);
  return { success: false, error: porDefecto };
}

/** Guarda el telefono del cliente. Si cambia, deja de estar verificado. */
export async function cambiarTelefonoAction(
  telefono: string,
): Promise<ResultadoCambioDeTelefono> {
  try {
    const data = await apiFetch<EstadoDelTelefono>("/client-accounts/me/phone", {
      method: "PATCH",
      body: JSON.stringify({ telefono }),
      loginPath: "/ingresar",
    });
    return { success: true, data };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    return falla(error, "No se pudo guardar el teléfono. Intenta de nuevo.");
  }
}

/** Pide el SMS con el codigo de verificacion. */
export async function enviarCodigoDelTelefonoAction(): Promise<ResultadoTelefono> {
  try {
    await apiFetch("/client-accounts/me/phone/send-code", {
      method: "POST",
      loginPath: "/ingresar",
    });
    return { success: true };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    return falla(error, "No se pudo enviar el SMS. Intenta de nuevo.");
  }
}

/** Canjea el codigo de seis digitos. */
export async function verificarTelefonoAction(codigo: string): Promise<ResultadoTelefono> {
  try {
    await apiFetch("/client-accounts/me/phone/verify", {
      method: "POST",
      body: JSON.stringify({ codigo }),
      loginPath: "/ingresar",
    });
    return { success: true };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    return falla(error, "No se pudo verificar el código. Intenta de nuevo.");
  }
}

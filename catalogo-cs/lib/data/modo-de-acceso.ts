import { apiFetch } from "@/lib/api-server";
import { MODO_POR_DEFECTO, type ModoDeAcceso } from "@/lib/acceso-cliente";

/**
 * Modo del registro, publico. Un fallo de red no cierra el formulario: el
 * backend es quien decide al enviar y responde 403 si la lista esta cerrada,
 * asi que mostrar el registro de siempre solo cuesta un mensaje de error.
 */
export async function getModoDeAcceso(): Promise<ModoDeAcceso> {
  try {
    return await apiFetch<ModoDeAcceso>("/client-access/modo", {
      authenticated: false,
    });
  } catch {
    return MODO_POR_DEFECTO;
  }
}

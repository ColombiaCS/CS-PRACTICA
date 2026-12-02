import { getBackendCookieHeader } from "@/lib/auth";
import { getApiBaseUrl } from "@/lib/api-server";
import { ACCESS_COOKIE } from "@/lib/auth-constants";

/**
 * Distingue "tu sesion termino" de "el servidor no responde".
 *
 * `getCurrentUser` devuelve null en los dos casos, y las paginas lo leian como
 * sesion caida: con el backend apagado, el portal mandaba al login a quien
 * seguia con sesion valida. Solo un 401 real del backend es una sesion cortada;
 * un fallo de red, un 5xx o un 429 son una indisponibilidad pasajera y la
 * persona tiene que ver "reintentar", no perder su sesion.
 *
 * Se consulta solo cuando `getCurrentUser` ya devolvio null, para no pagar un
 * `/auth/me` extra en el camino normal.
 */
export async function sesionVigenteSinRespuesta(): Promise<boolean> {
  const cookie = await getBackendCookieHeader();
  if (!cookie.includes(`${ACCESS_COOKIE}=`)) return false;
  try {
    const response = await fetch(`${getApiBaseUrl()}/auth/me`, {
      cache: "no-store",
      headers: { Cookie: cookie },
    });
    // 401 y 403: el backend contesto y rechazo la sesion. Con un 2xx el usuario
    // existe y el null previo fue un tropiezo de esa lectura; tampoco se corta.
    return response.status !== 401 && response.status !== 403;
  } catch {
    return true;
  }
}

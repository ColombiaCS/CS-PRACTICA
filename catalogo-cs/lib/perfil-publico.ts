/**
 * Que perfiles publicos existen, para que el middleware responda 404 de verdad.
 *
 * `notFound()` en la pagina no basta: `app/loading.tsx` envuelve la ruta en un
 * Suspense, la cascara se envia antes de que la pagina resuelva su dato y el
 * estado HTTP ya salio como 200 (con un `noindex`). Un buscador veia una pagina
 * valida para cualquier slug inventado. El middleware corre antes del render, asi
 * que es el unico punto donde todavia se puede decidir el estado.
 */

/** Cuanto vive la lista de slugs en memoria; igual que el ISR del catalogo. */
export const TTL_SLUGS_MS = 30_000;

/**
 * Los slugs con perfil publico: los mismos que `getCatalogModelos(false)`
 * deja en el catalogo (ni inactivas ni fuera del catalogo).
 *
 * Devuelve `null` si la respuesta no tiene la forma esperada: sin lista fiable
 * no se puede afirmar que un perfil no existe, y el middleware lo deja pasar.
 */
export function slugsPublicos(datos: unknown): Set<string> | null {
  if (!Array.isArray(datos)) return null;
  const slugs = new Set<string>();
  for (const item of datos) {
    if (!item || typeof item !== "object") continue;
    const empleada = item as {
      slugCatalogo?: unknown;
      availabilityStatus?: unknown;
      catalogoActivo?: unknown;
    };
    if (typeof empleada.slugCatalogo !== "string" || !empleada.slugCatalogo) {
      continue;
    }
    if (empleada.availabilityStatus === "inactiva") continue;
    if (empleada.catalogoActivo === false) continue;
    slugs.add(empleada.slugCatalogo);
  }
  return slugs;
}

/** El slug del segmento, decodificado igual que la pagina del perfil. */
export function slugDelSegmento(segmento: string): string {
  try {
    return decodeURIComponent(segmento);
  } catch {
    // Una secuencia `%` invalida no es el slug de nadie.
    return segmento;
  }
}

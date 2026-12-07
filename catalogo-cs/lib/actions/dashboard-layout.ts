"use server";

import { apiFetch } from "@/lib/api-server";

/**
 * Disposicion del centro de mando de un administrador.
 *
 * Vive en el backend y no en `localStorage` porque se pidio que sobreviviera al
 * cierre de sesion: quien ordena su tablero en la oficina se lo encuentra igual
 * desde su casa.
 *
 * `orden` guarda los ids en el orden elegido y `ocultos` los que decidio no
 * ver. Los ids que no aparezcan en ninguna de las dos listas --un bloque nuevo
 * que se añada mas adelante-- se muestran al final, para que una pantalla nueva
 * no quede invisible por haberse guardado la disposicion antes de que existiera.
 */
export type DashboardLayout = {
  orden: string[];
  ocultos: string[];
  /**
   * Ancho elegido por bloque, en doceavos de fila (3, 4, 6, 8 o 12). Solo
   * guarda los que se cambiaron: un bloque sin entrada usa el de su rejilla.
   */
  tamanos?: Record<string, number>;
  /** Bloques que solo muestran su resumen. Sin entrada, muestran todo. */
  resumen?: string[];
  /**
   * Zona a la que se movio un bloque, por id de bloque. Solo guarda los que
   * salieron de su zona original: sin entrada, el bloque sigue donde nacio.
   */
  zonas?: Record<string, string>;
};

const CLAVE = "dashboard_layout";

export async function getDashboardLayout(): Promise<DashboardLayout | null> {
  const guardado = await apiFetch<DashboardLayout | null>(
    `/user-preferences/${CLAVE}`,
  );
  if (!guardado || !Array.isArray(guardado.orden)) return null;

  const tamanos: Record<string, number> = {};
  for (const [id, valor] of Object.entries(guardado.tamanos ?? {})) {
    if (typeof valor === "number" && [3, 4, 6, 8, 12].includes(valor)) tamanos[id] = valor;
  }

  const zonas: Record<string, string> = {};
  for (const [id, zona] of Object.entries(guardado.zonas ?? {})) {
    if (typeof zona === "string") zonas[id] = zona;
  }

  return {
    zonas,
    orden: guardado.orden.filter((id) => typeof id === "string"),
    ocultos: Array.isArray(guardado.ocultos)
      ? guardado.ocultos.filter((id) => typeof id === "string")
      : [],
    tamanos,
    resumen: Array.isArray(guardado.resumen)
      ? guardado.resumen.filter((id) => typeof id === "string")
      : [],
  };
}

export async function saveDashboardLayout(layout: DashboardLayout) {
  return await apiFetch<DashboardLayout>(`/user-preferences/${CLAVE}`, {
    method: "PUT",
    body: JSON.stringify({ value: layout }),
  });
}

/** Vuelve al tablero por defecto borrando el ajuste, no guardando uno vacio. */
export async function resetDashboardLayout() {
  await apiFetch<void>(`/user-preferences/${CLAVE}`, { method: "DELETE" });
}

import { apiFetch } from "@/lib/api-server";
import type { ResumenDeReferidos } from "@/lib/referidos";

/** Codigo, cupo y progreso de referidos del cliente con sesion. */
export function getMisReferidos(): Promise<ResumenDeReferidos> {
  return apiFetch<ResumenDeReferidos>("/referrals/me", {
    loginPath: "/ingresar",
  });
}

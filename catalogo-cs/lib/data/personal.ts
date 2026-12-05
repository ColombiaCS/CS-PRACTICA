import { apiFetch } from "@/lib/api-server";
import type { StaffHistory } from "@/lib/types";

/** Todo lo que ha hecho un jefe, admin o auditor. Solo el admin lo recibe. */
export async function getStaffHistory(id: string) {
  return apiFetch<StaffHistory>(`/users/${id}/historial`);
}

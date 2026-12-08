import { apiFetch } from "@/lib/api-server";
import type { DetalleDeDuplicado, EstadoDeDuplicado, ListaDeDuplicados } from "@/lib/duplicados";

/** Duplicados del alcance de quien pregunta: el jefe, su equipo; el admin, todo. */
export function getDuplicados(estado?: EstadoDeDuplicado): Promise<ListaDeDuplicados> {
  const consulta = estado ? `?estado=${estado}` : "";
  return apiFetch<ListaDeDuplicados>(`/receipt-duplicates${consulta}`);
}

export function getDuplicado(id: string): Promise<DetalleDeDuplicado> {
  return apiFetch<DetalleDeDuplicado>(`/receipt-duplicates/${id}`);
}

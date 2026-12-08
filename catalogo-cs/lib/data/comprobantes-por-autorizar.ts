import { apiFetch } from "@/lib/api-server";
import type {
  EstadoDeLaBandeja,
  ListaDeComprobantesPorAutorizar,
} from "@/lib/comprobantes-por-autorizar";

/** Comprobantes del alcance de quien pregunta: el jefe, su equipo; el admin, todo. */
export function getComprobantesPorAutorizar(
  estado: EstadoDeLaBandeja = "pendiente",
): Promise<ListaDeComprobantesPorAutorizar> {
  return apiFetch<ListaDeComprobantesPorAutorizar>(`/receipt-authorizations?estado=${estado}`);
}

import { apiFetch } from "@/lib/api-server";
import type { Driver, DriverHistory, DriverKpi } from "@/lib/types";

export async function getDrivers() {
  return apiFetch<Driver[]>("/drivers");
}

export async function getDriver(id: string) {
  return apiFetch<Driver>(`/drivers/${id}`);
}

/** Todo lo que ha pasado con el chofer. El backend solo lo entrega al admin. */
export async function getDriverHistory(id: string) {
  return apiFetch<DriverHistory>(`/drivers/${id}/historial`);
}

export async function getDriverKpis() {
  return apiFetch<DriverKpi[]>("/drivers/kpis");
}

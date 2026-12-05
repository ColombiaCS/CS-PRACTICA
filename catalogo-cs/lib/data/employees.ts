import { apiFetch } from "@/lib/api-server";
import type { Employee, EmployeeHistory, EmployeeKpi } from "@/lib/types";

export async function getEmployees() {
  return apiFetch<Employee[]>("/employees");
}

export async function getEmployee(id: string) {
  return apiFetch<Employee>(`/employees/${id}`);
}

/** Todo lo que ha pasado con la modelo. El backend solo lo entrega al admin. */
export async function getEmployeeHistory(id: string) {
  return apiFetch<EmployeeHistory>(`/employees/${id}/historial`);
}

export async function getEmployeeKpis() {
  return apiFetch<EmployeeKpi[]>("/employees/kpis");
}

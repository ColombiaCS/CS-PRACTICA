"use server";

import { revalidatePath } from "next/cache";

import { apiFetch } from "@/lib/api-server";
import { isRedirectError } from "@/lib/auth";
import type { FalloDeAccion } from "@/lib/fallo-de-accion";
import type {
  DriversMoneyOverview,
  EmployeeMoneyDetail,
  MoneyOverviewRow,
} from "@/components/erp/dinero/types";

/**
 * Acciones del panel de dinero.
 *
 * Cada operacion que mueve un saldo tiene aqui su pareja para deshacerla. Es
 * deliberado: estos registros los captura el administrador a mano mientras
 * atiende otras cosas, asi que equivocarse de persona o de monto es normal, y
 * hasta ahora un error de esos se quedaba grabado sin salida.
 *
 * Ninguna revalida solo su propia pantalla: el mismo saldo se ve en el listado,
 * en la ficha y en las vistas antiguas, y dejar una con el numero viejo es
 * exactamente el fallo que hacia dudar de si el cambio se habia guardado.
 */
const RUTAS_DE_DINERO = [
  "/admin/dinero",
  "/admin/liquidations",
  "/admin/transport",
  "/auditor/dinero",
];

function refrescarDinero(employeeId?: string) {
  for (const ruta of RUTAS_DE_DINERO) revalidatePath(ruta);
  if (employeeId) {
    revalidatePath(`/admin/dinero/${employeeId}`);
    revalidatePath(`/auditor/dinero/${employeeId}`);
  }
}

/**
 * Ejecuta una mutacion y devuelve su fallo como valor (ver `FalloDeAccion`).
 * Las redirecciones de sesion se reemiten: `apiFetch` corta la sesion con ellas.
 */
async function capturar<T>(
  operacion: () => Promise<T>,
  porDefecto: string,
): Promise<T | FalloDeAccion> {
  try {
    return await operacion();
  } catch (error) {
    if (isRedirectError(error)) throw error;
    return {
      falloDeAccion:
        error instanceof Error && error.message ? error.message : porDefecto,
    };
  }
}

const periodo = (startDate: string, endDate: string) =>
  new URLSearchParams({ startDate, endDate }).toString();

/* -------------------------------------------------------------------------- */
/* Lectura                                                                    */
/* -------------------------------------------------------------------------- */

export async function getMoneyOverview(startDate: string, endDate: string) {
  return await apiFetch<MoneyOverviewRow[]>(
    `/liquidations/money-overview?${periodo(startDate, endDate)}`,
  );
}

/** Corte de choferes de la semana, una fila por chofer (admin y auditor). */
export async function getDriversMoneyOverview(
  startDate: string,
  endDate: string,
) {
  return await apiFetch<DriversMoneyOverview>(
    `/transport-operations/driver-settlements/overview?${periodo(startDate, endDate)}`,
  );
}

export async function getEmployeeMoney(
  employeeId: string,
  startDate: string,
  endDate: string,
) {
  return await apiFetch<EmployeeMoneyDetail>(
    `/liquidations/employees/${employeeId}/money?${periodo(startDate, endDate)}`,
  );
}

/* -------------------------------------------------------------------------- */
/* Efectivo que la empleada debe entregar                                     */
/* -------------------------------------------------------------------------- */

/** Registra el efectivo que la empleada acaba de entregar. */
export async function registrarEfectivo(
  employeeId: string,
  amount: number,
  note?: string,
) {
  return capturar(async () => {
    const resultado = await apiFetch("/transport-operations/cash-payments", {
      method: "POST",
      body: JSON.stringify({ employeeId, amount, note }),
    });
    refrescarDinero(employeeId);
    return resultado;
  }, "No se pudo registrar la entrega");
}

/**
 * Deshace un abono de efectivo.
 *
 * Devuelve a cada obligacion lo que este abono le habia aplicado, usando las
 * asignaciones que quedaron guardadas al registrarlo. El abono no se borra: se
 * marca como revertido y sigue en el historial, porque un saldo que cambia sin
 * dejar rastro es un saldo que nadie puede explicar despues.
 */
export async function deshacerEfectivo(
  paymentId: string,
  employeeId: string,
  reason: string,
) {
  return capturar(async () => {
    const resultado = await apiFetch(
      `/transport-operations/cash-payments/${paymentId}/revert`,
      { method: "POST", body: JSON.stringify({ reason }) },
    );
    refrescarDinero(employeeId);
    return resultado;
  }, "No se pudo deshacer el abono");
}

export async function cerrarObligacion(id: string, employeeId: string) {
  return capturar(async () => {
    const resultado = await apiFetch(
      `/transport-operations/cash-obligations/${id}/close`,
      { method: "POST" },
    );
    refrescarDinero(employeeId);
    return resultado;
  }, "No se pudo cerrar la entrega");
}

/* -------------------------------------------------------------------------- */
/* Liquidacion semanal                                                        */
/* -------------------------------------------------------------------------- */

/**
 * Marca a la empleada como pagada en esta semana.
 *
 * `porcentajeADeuda` es la parte de su paga que se destina a saldar su deuda con
 * la empresa. Antes la ficha confirmaba siempre con 0 %: el unico sitio que
 * dejaba elegirlo era la hoja de corte. Solo se envia cuando es mayor que cero,
 * igual que `confirmWeeklySettlement`.
 */
export async function marcarComoPagada(
  employeeId: string,
  startDate: string,
  endDate: string,
  porcentajeADeuda = 0,
) {
  return capturar(async () => {
    const resultado = await apiFetch("/liquidations/weekly-settlements/confirm", {
      method: "POST",
      body: JSON.stringify({
        employeeId,
        startDate,
        endDate,
        ...(porcentajeADeuda > 0 ? { porcentajeADeuda } : {}),
      }),
    });
    refrescarDinero(employeeId);
    return resultado;
  }, "No se pudo liquidar");
}

/**
 * Deshace la liquidacion de la semana.
 *
 * Confirmarla hace dos cosas —guarda el corte y compensa el efectivo pendiente
 * con un abono automatico—, asi que deshacerla revierte tambien ese abono. Si
 * no, el efectivo seguiria figurando como entregado y el saldo quedaria mal en
 * la direccion mas dificil de notar: a favor de la casa.
 */
export async function deshacerLiquidacion(
  employeeId: string,
  startDate: string,
  endDate: string,
  reason: string,
) {
  return capturar(async () => {
    const resultado = await apiFetch("/liquidations/weekly-settlements/undo", {
      method: "POST",
      body: JSON.stringify({ employeeId, startDate, endDate, reason }),
    });
    refrescarDinero(employeeId);
    return resultado;
  }, "No se pudo deshacer la liquidación");
}

/* -------------------------------------------------------------------------- */
/* Deudas                                                                     */
/* -------------------------------------------------------------------------- */

export async function crearDeuda(
  employeeId: string,
  amount: number,
  description: string,
) {
  return capturar(async () => {
    const deuda = await apiFetch(
      `/liquidations/employees/${employeeId}/debts`,
      { method: "POST", body: JSON.stringify({ amount, description }) },
    );
    refrescarDinero(employeeId);
    return deuda;
  }, "No se pudo registrar la deuda");
}

/** Deshace el alta de una deuda. El backend la marca, no la borra. */
export async function deshacerDeuda(
  employeeId: string,
  debtId: string,
  reason: string,
) {
  return capturar(async () => {
    await apiFetch<void>(
      `/liquidations/employees/${employeeId}/debts/${debtId}`,
      { method: "DELETE", body: JSON.stringify({ reason }) },
    );
    refrescarDinero(employeeId);
  }, "No se pudo deshacer la deuda");
}

export async function abonarDeuda(
  employeeId: string,
  debtId: string,
  amount: number,
  note?: string,
) {
  return capturar(async () => {
    const deuda = await apiFetch(
      `/liquidations/employees/${employeeId}/debts/${debtId}/payments`,
      { method: "POST", body: JSON.stringify({ amount, note }) },
    );
    refrescarDinero(employeeId);
    return deuda;
  }, "No se pudo abonar");
}

/** Deshace un abono a una deuda. */
export async function deshacerAbono(
  employeeId: string,
  debtId: string,
  paymentId: string,
  reason: string,
) {
  return capturar(async () => {
    await apiFetch<void>(
      `/liquidations/employees/${employeeId}/debts/${debtId}/payments/${paymentId}`,
      { method: "DELETE", body: JSON.stringify({ reason }) },
    );
    refrescarDinero(employeeId);
  }, "No se pudo deshacer el abono");
}

/**
 * Corrige el importe o la descripcion de una deuda, con motivo. El importe no
 * puede quedar por debajo de lo ya abonado: lo rechaza el servidor.
 */
export async function corregirDeuda(
  employeeId: string,
  debtId: string,
  cambios: { amount?: number; description?: string },
  reason: string,
) {
  return capturar(async () => {
    const deuda = await apiFetch(
      `/liquidations/employees/${employeeId}/debts/${debtId}`,
      { method: "PATCH", body: JSON.stringify({ ...cambios, reason }) },
    );
    refrescarDinero(employeeId);
    return deuda;
  }, "No se pudo corregir la deuda");
}

/* -------------------------------------------------------------------------- */
/* Ajustes manuales                                                           */
/* -------------------------------------------------------------------------- */

/**
 * Ajuste con signo sobre el corte de una modelo: positivo a su favor. Los
 * bonos y los pagos hechos por fuera son simplemente un ajuste. Entra en la
 * primera semana abierta: una semana ya liquidada no se reescribe.
 */
export async function crearAjuste(
  employeeId: string,
  amount: number,
  reason: string,
) {
  return capturar(async () => {
    const ajuste = await apiFetch(
      `/liquidations/employees/${employeeId}/adjustments`,
      { method: "POST", body: JSON.stringify({ amount, reason }) },
    );
    refrescarDinero(employeeId);
    return ajuste;
  }, "No se pudo registrar el ajuste");
}

/** Ajuste con signo sobre el pago de un chofer; queda en su corte abierto. */
export async function crearAjusteDeChofer(
  driverId: string,
  amount: number,
  reason: string,
) {
  return capturar(async () => {
    const ajuste = await apiFetch(
      `/transport-operations/driver-settlements/${driverId}/adjustments`,
      { method: "POST", body: JSON.stringify({ amount, reason }) },
    );
    refrescarDinero();
    revalidatePath(`/admin/dinero/chofer/${driverId}`);
    return ajuste;
  }, "No se pudo registrar el ajuste");
}

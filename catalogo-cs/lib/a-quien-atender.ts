import type { MoneyOverviewRow } from "@/components/erp/dinero/types";

/**
 * A quien hay que atender hoy, sacado del listado de dinero.
 *
 * El Centro de Mando mostraba totales y no personas: para saber a quien cobrarle
 * o a quien pagarle habia que abrir el listado y ordenarlo a ojo. Aqui se
 * eligen las que piden una accion: quien tiene saldo en contra (debe efectivo o
 * deuda) y a quien ya se le puede pagar pero su semana sigue sin liquidar.
 *
 * Solo ordena y filtra con los campos que el backend ya calculo; no suma
 * importes. Lo provisional no cuenta: no es exigible hasta confirmar el Uber.
 */
export type MotivoDeAtencion = "debe" | "sin_liquidar";

export interface PersonaPorAtender {
  employeeId: string;
  nombre: string;
  motivo: MotivoDeAtencion;
  /** Importe a mostrar: lo que debe o lo que se le paga, siempre positivo. */
  importe: number;
  /** De que esta hecho lo que debe, para escribirlo sin sumar en pantalla. */
  origen: "efectivo" | "deuda" | "efectivo_y_deuda" | null;
}

export const MAXIMO_POR_ATENDER = 5;

export function quienAtender(
  filas: MoneyOverviewRow[],
  maximo = MAXIMO_POR_ATENDER,
): PersonaPorAtender[] {
  const debe: PersonaPorAtender[] = [];
  const sinLiquidar: PersonaPorAtender[] = [];

  for (const fila of filas) {
    if (fila.balance < 0) {
      const hayEfectivo = fila.remainingCashDebt > 0;
      const hayDeuda = fila.debtOutstanding > 0;
      debe.push({
        employeeId: fila.employeeId,
        nombre: fila.employeeName,
        motivo: "debe",
        importe: -fila.balance,
        origen:
          hayEfectivo && hayDeuda
            ? "efectivo_y_deuda"
            : hayEfectivo
              ? "efectivo"
              : hayDeuda
                ? "deuda"
                : null,
      });
    } else if (fila.settlementStatus === "preview" && fila.netEmployeePay > 0) {
      sinLiquidar.push({
        employeeId: fila.employeeId,
        nombre: fila.employeeName,
        motivo: "sin_liquidar",
        importe: fila.netEmployeePay,
        origen: null,
      });
    }
  }

  // Primero quien debe (lo que se puede perder), luego a quien hay que pagar.
  debe.sort((a, b) => b.importe - a.importe);
  sinLiquidar.sort((a, b) => b.importe - a.importe);
  return [...debe, ...sinLiquidar].slice(0, maximo);
}

/** Frase corta de una fila, sin cifras: el importe va en su propia celda. */
export function descripcionDeAtencion(persona: PersonaPorAtender): string {
  if (persona.motivo === "sin_liquidar") return "Sin liquidar. Se le paga";
  switch (persona.origen) {
    case "efectivo":
      return "Debe en efectivo";
    case "deuda":
      return "Debe en deuda";
    case "efectivo_y_deuda":
      return "Debe entre efectivo y deuda";
    default:
      return "Saldo en contra";
  }
}

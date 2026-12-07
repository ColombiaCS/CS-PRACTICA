import { fromCents, toCents } from '../common/money';
import { calculateCut } from './liquidation-calculator';
import type { LiquidationRecord } from './entities/liquidation-record.entity';

/**
 * Campos numericos de un registro de servicio de los que un ajuste guarda la
 * diferencia. Son los que la conciliacion compara contra el servicio, y los que
 * pueden cambiar al corregir uno.
 */
export const CAMPOS_DE_DIFERENCIA = [
  'serviceTotal',
  'extraAmount',
  'electronicExtraAmount',
  'cardExtraAmount',
  'customerTransportCharge',
  'employeeUberReimbursement',
  'employeeCashDue',
] as const;
export type CampoDeDiferencia = (typeof CAMPOS_DE_DIFERENCIA)[number];

export interface AjusteCalculado {
  /** Importe con signo a favor de la modelo; puede ser cero si solo cambia un campo. */
  adjustmentAmount: number;
  /** Diferencia por campo respecto a lo que ya contaban el registro y sus ajustes. */
  diferencias: Record<CampoDeDiferencia, number>;
}

/**
 * Registro base mas la diferencia por campo de sus ajustes: lo que el servicio
 * "vale" hoy segun el corte. Solo mueve los campos numericos; el resto del
 * registro queda como lo dejo el servicio.
 */
export function registroEfectivo(
  base: LiquidationRecord,
  ajustes: LiquidationRecord[],
): LiquidationRecord {
  const efectivo = { ...base } as LiquidationRecord;
  for (const campo of CAMPOS_DE_DIFERENCIA) {
    efectivo[campo] = fromCents(
      toCents(base[campo]) +
        ajustes.reduce((suma, ajuste) => suma + toCents(ajuste[campo]), 0),
    );
  }
  return efectivo;
}

/**
 * Lo que hay que ajustar para que el corte de la modelo refleje `objetivo`.
 *
 * La semana del registro base ya esta pagada y no se toca. Se compara lo que
 * `objetivo` pagaria con lo que ya pagaron el base y sus ajustes anteriores, de
 * modo que repetir el calculo con el mismo objetivo da cero: la resincronizacion
 * de un servicio corre muchas veces y no puede apilar ajustes iguales.
 *
 * Devuelve `null` si no hay diferencia de dinero ni de ningun campo.
 */
export function calcularAjuste(
  base: LiquidationRecord,
  previos: LiquidationRecord[],
  objetivo: LiquidationRecord,
): AjusteCalculado | null {
  // `result` es negativo cuando se le debe a la modelo: lo que se le paga de
  // mas con `objetivo` es lo que baja ese resultado respecto al del base.
  const pagoBase = -toCents(calculateCut([base]).result);
  const pagoObjetivo = -toCents(calculateCut([objetivo]).result);
  const yaAjustado = previos.reduce(
    (suma, ajuste) => suma + toCents(ajuste.adjustmentAmount),
    0,
  );
  const dinero = pagoObjetivo - pagoBase - yaAjustado;

  const efectivo = registroEfectivo(base, previos);
  const diferencias = {} as Record<CampoDeDiferencia, number>;
  let hayDiferencia = dinero !== 0;
  for (const campo of CAMPOS_DE_DIFERENCIA) {
    const centavos = toCents(objetivo[campo]) - toCents(efectivo[campo]);
    diferencias[campo] = fromCents(centavos);
    if (centavos !== 0) hayDiferencia = true;
  }
  if (!hayDiferencia) return null;
  return { adjustmentAmount: fromCents(dinero), diferencias };
}

/** Texto de la columna `place` de un ajuste, acotado a su largo maximo. */
export function lugarDeAjuste(motivo: string): string {
  return `Ajuste: ${motivo.trim()}`.slice(0, 120);
}

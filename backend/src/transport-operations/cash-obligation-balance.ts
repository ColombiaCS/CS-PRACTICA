import { fromCents, toCents } from '../common/money';

type ObligacionConSaldo = {
  amount: number | string;
  paidAmount: number | string;
  calculationStatus: 'provisional' | 'ready' | 'paid';
};

/**
 * Saldo vivo del efectivo que una empleada debe entregar.
 *
 * Es la unica cuenta de "efectivo por entregar": el portal de la empleada, la
 * ficha de dinero y el corte la usaban cada una por su lado, y mientras unas
 * sumaban todas las obligaciones otras solo las calculadas, asi que la misma
 * persona "debia" 1.022.519 en una pantalla y 0 en la otra.
 *
 * Solo las obligaciones `ready` cuentan como deuda exigible: las `provisional`
 * esperan a que el jefe confirme el Uber y su importe todavia puede cambiar, y
 * `registerCashPayment` ya se niega a abonarles. Se informan aparte para que
 * nadie las pierda de vista, pero no se suman al saldo.
 */
export function resumirEfectivoPendiente(obligaciones: ObligacionConSaldo[]): {
  exigible: number;
  provisional: number;
} {
  let exigible = 0;
  let provisional = 0;
  for (const fila of obligaciones) {
    const vivo = Math.max(0, toCents(fila.amount) - toCents(fila.paidAmount));
    if (fila.calculationStatus === 'ready') exigible += vivo;
    else if (fila.calculationStatus === 'provisional') provisional += vivo;
  }
  return { exigible: fromCents(exigible), provisional: fromCents(provisional) };
}

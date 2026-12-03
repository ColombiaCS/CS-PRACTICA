type ObligacionConSaldo = {
  amount: number | string;
  paidAmount: number | string;
  calculationStatus: "provisional" | "ready" | "paid";
};

const aCentavos = (valor: number | string) => Math.round(Number(valor) * 100);

/**
 * Espejo de `resumirEfectivoPendiente` del backend: la caja del jefe tiene que
 * dar la misma cifra que el portal y la ficha. Solo las obligaciones `ready`
 * son deuda exigible y admiten abono; las `provisional` esperan a que se
 * confirme el Uber y se informan aparte. Se opera en centavos enteros.
 */
export function resumirEfectivoPendiente(obligaciones: ObligacionConSaldo[]): {
  exigible: number;
  provisional: number;
} {
  let exigible = 0;
  let provisional = 0;
  for (const fila of obligaciones) {
    const vivo = Math.max(0, aCentavos(fila.amount) - aCentavos(fila.paidAmount));
    if (fila.calculationStatus === "ready") exigible += vivo;
    else if (fila.calculationStatus === "provisional") provisional += vivo;
  }
  return { exigible: exigible / 100, provisional: provisional / 100 };
}

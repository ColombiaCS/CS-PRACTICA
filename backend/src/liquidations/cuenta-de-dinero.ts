import { fromCents, toCents } from '../common/money';
import type { CutResult } from './liquidation-calculator';

/**
 * La cuenta de dinero de una persona, en una sola formula.
 *
 * El listado y la ficha calculaban el saldo cada uno por su lado: uno restaba
 * el efectivo que sigue en su poder y el otro no, asi que la misma persona salia
 * "Debe" en una pantalla y "A favor" en la otra. Todo lo que mezcla neto, deuda
 * y efectivo vive aqui para que haya una sola cuenta.
 */

/**
 * Efectivo que sigue en su poder despues del corte.
 *
 * En una semana sin liquidar es lo exigible menos lo que el corte compensa. En
 * una liquidada la compensacion ya se aplico a las obligaciones, asi que el
 * efectivo exigible VIVO es justo lo que queda: leer el `remaining_cash_debt`
 * guardado dejaba la cifra congelada y no bajaba cuando la empleada entregaba el
 * resto en mano.
 */
export function efectivoPorEntregar(datos: {
  confirmada: boolean;
  exigibleVivo: number;
  compensado: number;
}): number {
  if (datos.confirmada) return Math.max(0, datos.exigibleVivo);
  return fromCents(
    Math.max(0, toCents(datos.exigibleVivo) - toCents(datos.compensado)),
  );
}

/**
 * Saldo: lo que se le paga, menos lo que debe, menos el efectivo que no ha
 * entregado. Positivo es a favor de ella; negativo, a favor de la casa.
 */
export function calcularSaldo(
  neto: number,
  deudaViva: number,
  efectivoPorEntregarVivo: number,
): number {
  return fromCents(
    toCents(neto) - toCents(deudaViva) - toCents(efectivoPorEntregarVivo),
  );
}

export type SignoDeCuenta = '+' | '-' | '=';

export interface FilaDeCuenta {
  clave: string;
  etiqueta: string;
  signo: SignoDeCuenta;
  /** Magnitud sin signo: el signo de la fila dice si suma o resta. */
  importe: number;
}

export interface SeccionDeCuenta {
  filas: FilaDeCuenta[];
  /** Subtotal ya calculado aqui: el cliente no suma importes. */
  total: number;
}

export interface CuentaDeDinero {
  generado: SeccionDeCuenta & {
    comoSeCobro: { efectivo: number; transferencia: number; tarjeta: number };
  };
  ganancia: SeccionDeCuenta & {
    /** Multa que supera lo generado: no se convierte en deuda por si sola. */
    multaNoCubierta: number;
    /** Ganancia del corte guardado menos la que dan hoy los registros. */
    diferenciaConLoLiquidado: number;
  };
  corte: SeccionDeCuenta & {
    /** Efectivo exigible que tenia antes del corte. */
    efectivoExigible: number;
    /** Porcentaje de abono a deuda con que se liquido (0 si no hay corte). */
    porcentajeADeuda: number;
  };
  pendiente: {
    efectivoPorEntregar: number;
    deudaViva: number;
    efectivoProvisional: number;
  };
  saldo: SeccionDeCuenta;
  paraLaCasa: {
    comision: number;
    transporteNeto: number;
    promocion: number;
  };
}

export interface DatosDeCuenta {
  cut: Pick<
    CutResult,
    | 'servicesBase'
    | 'promotionTotal'
    | 'promotionHouseShare'
    | 'rawExtrasTotal'
    | 'calculatedExtras'
    | 'cardExtraCommission'
    | 'customerTransportCharges'
    | 'membershipTotal'
    | 'totalCollected'
    | 'employeeServiceShare'
    | 'employeeUberReimbursements'
    | 'finesTotal'
    | 'uncoveredFines'
    | 'employeeGrossPay'
    | 'cashTotal'
    | 'transferTotal'
    | 'cardTotal'
    | 'companyCommission'
    | 'netTransportBalance'
    | 'count'
  > & {
    /** Ajustes con signo del periodo; ausente en cuentas anteriores a los ajustes. */
    adjustmentsTotal?: number;
  };
  /** Lo que de verdad se uso para pagar: el corte guardado o la simulacion. */
  corte: {
    grossEmployeePay: number;
    cashOffset: number;
    debtOffset: number;
    debtPercentage: number;
    netEmployeePay: number;
  };
  efectivoPorEntregar: number;
  deudaViva: number;
  efectivoProvisional: number;
}

/** Suma las filas con su signo, en centavos, para que el subtotal cuadre. */
function sumarFilas(filas: FilaDeCuenta[]): number {
  return fromCents(
    filas.reduce(
      (suma, fila) =>
        suma +
        (fila.signo === '-' ? -toCents(fila.importe) : toCents(fila.importe)),
      0,
    ),
  );
}

const fila = (
  clave: string,
  etiqueta: string,
  signo: SignoDeCuenta,
  importe: number,
): FilaDeCuenta => ({ clave, etiqueta, signo, importe });

/**
 * Arma las secciones A a E de la cuenta de la semana.
 *
 * Cada subtotal sale de sumar sus filas en centavos y los tests comprueban que
 * coincide con la cifra del corte: la ficha, el auditor y, mas adelante, el
 * portal leen esta misma cuenta en vez de volver a restar en cada cliente.
 */
export function armarCuenta(datos: DatosDeCuenta): CuentaDeDinero {
  const { cut, corte } = datos;

  const generadoFilas = [
    fila('servicios', 'Servicios', '+', cut.servicesBase),
    fila('promociones', 'Promociones', '+', cut.promotionTotal),
    fila('extras', 'Extras cobrados', '+', cut.rawExtrasTotal),
    fila(
      'transporte',
      'Transporte cobrado al cliente',
      '+',
      cut.customerTransportCharges,
    ),
    fila('membresias', 'Membresías', '+', cut.membershipTotal),
  ];

  /*
   * Los extras se muestran brutos y la comision de tarjeta aparte. El bruto se
   * reconstruye como lo que ella conserva mas lo que se retuvo, para que la
   * suma cuadre con `employeeGrossPay` aunque un snapshot antiguo no sume
   * exactamente lo cobrado.
   */
  const extrasBrutos = fromCents(
    toCents(cut.calculatedExtras) + toCents(cut.cardExtraCommission),
  );
  const multasCubiertas = fromCents(
    toCents(cut.finesTotal) - toCents(cut.uncoveredFines),
  );
  const gananciaFilas = [
    fila(
      'parte-servicios',
      'Su parte de los servicios',
      '+',
      cut.employeeServiceShare,
    ),
    fila('extras-brutos', 'Extras', '+', extrasBrutos),
    fila(
      'comision-tarjeta',
      'Comisión de tarjeta sobre extras',
      '-',
      cut.cardExtraCommission,
    ),
    fila('uber', 'Reembolso de Uber', '+', cut.employeeUberReimbursements),
    ...(toCents(cut.adjustmentsTotal) === 0
      ? []
      : [
          fila(
            'ajustes',
            'Ajustes',
            toCents(cut.adjustmentsTotal) > 0 ? '+' : '-',
            Math.abs(cut.adjustmentsTotal ?? 0),
          ),
        ]),
    fila('multas', 'Multas', '-', multasCubiertas),
  ];

  const efectivoExigible = fromCents(
    toCents(corte.cashOffset) + toCents(datos.efectivoPorEntregar),
  );
  const corteFilas = [
    fila('ganancia', 'Su ganancia', '+', corte.grossEmployeePay),
    fila('efectivo-compensado', 'Efectivo compensado', '-', corte.cashOffset),
    fila('abono-deuda', 'Abono a deuda', '-', corte.debtOffset),
  ];

  const saldoFilas = [
    fila('se-le-paga', 'Se le paga', '+', corte.netEmployeePay),
    fila(
      'efectivo-por-entregar',
      'Efectivo por entregar',
      '-',
      datos.efectivoPorEntregar,
    ),
    fila('deuda-viva', 'Deuda viva', '-', datos.deudaViva),
  ];

  return {
    generado: {
      filas: generadoFilas,
      total: sumarFilas(generadoFilas),
      comoSeCobro: {
        efectivo: cut.cashTotal,
        transferencia: cut.transferTotal,
        tarjeta: cut.cardTotal,
      },
    },
    ganancia: {
      filas: gananciaFilas,
      total: sumarFilas(gananciaFilas),
      multaNoCubierta: cut.uncoveredFines,
      diferenciaConLoLiquidado: fromCents(
        toCents(corte.grossEmployeePay) - toCents(cut.employeeGrossPay),
      ),
    },
    corte: {
      filas: corteFilas,
      total: sumarFilas(corteFilas),
      efectivoExigible,
      porcentajeADeuda: corte.debtPercentage,
    },
    pendiente: {
      efectivoPorEntregar: datos.efectivoPorEntregar,
      deudaViva: datos.deudaViva,
      efectivoProvisional: datos.efectivoProvisional,
    },
    saldo: { filas: saldoFilas, total: sumarFilas(saldoFilas) },
    paraLaCasa: {
      comision: cut.companyCommission,
      transporteNeto: cut.netTransportBalance,
      promocion: cut.promotionHouseShare,
    },
  };
}

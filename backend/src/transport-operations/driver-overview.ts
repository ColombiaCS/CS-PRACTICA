import { fromCents, sumMoney, toCents } from '../common/money';

/**
 * Corte de un chofer en una fila, agregado en el servidor.
 *
 * El cliente recibia los viajes sueltos y los agrupaba por chofer sumando
 * importes: aritmetica de dinero fuera de `money.ts` y una cuenta distinta en
 * cada pantalla que la repetia.
 */
export interface FilaDeChofer {
  driverId: string;
  driverName: string;
  outboundCount: number;
  outboundAmount: number;
  returnCount: number;
  returnAmount: number;
  tripsCount: number;
  /** Multas del chofer que este corte descuenta. */
  finesTotal: number;
  /** Ajustes manuales con signo que este corte aplica (a su favor, positivo). */
  adjustmentsTotal: number;
  /** Lo que se le paga: viajes, ajustes y multas, como en su reporte individual. */
  totalPay: number;
  status: 'preview' | 'pending' | 'paid';
  confirmedAt: Date | null;
}

export interface ReporteDeChoferParaAgregar {
  driver: { id: string; name: string };
  trips: Array<{ tipo: 'ida' | 'regreso'; driverPayout: number }>;
  finesTotal: number;
  adjustmentsTotal?: number;
  weeklySettlement: {
    status: 'preview' | 'pending' | 'paid';
    totalPay: number;
    confirmedAt: Date | null;
  };
}

export function filaDeChofer(
  reporte: ReporteDeChoferParaAgregar,
): FilaDeChofer {
  const ida = reporte.trips.filter((viaje) => viaje.tipo === 'ida');
  const regreso = reporte.trips.filter((viaje) => viaje.tipo === 'regreso');
  return {
    driverId: reporte.driver.id,
    driverName: reporte.driver.name,
    outboundCount: ida.length,
    outboundAmount: sumMoney(ida.map((viaje) => viaje.driverPayout)),
    returnCount: regreso.length,
    returnAmount: sumMoney(regreso.map((viaje) => viaje.driverPayout)),
    tripsCount: reporte.trips.length,
    finesTotal: reporte.finesTotal,
    adjustmentsTotal: reporte.adjustmentsTotal ?? 0,
    totalPay: reporte.weeklySettlement.totalPay,
    status: reporte.weeklySettlement.status,
    confirmedAt: reporte.weeklySettlement.confirmedAt,
  };
}

/** Filas por chofer y los totales de la semana, listos para la pestana. */
export function corteDeChoferes(reportes: ReporteDeChoferParaAgregar[]) {
  const filas = reportes
    .map(filaDeChofer)
    .sort(
      (a, b) =>
        b.totalPay - a.totalPay || a.driverName.localeCompare(b.driverName),
    );
  const sumaCentavos = (valor: (fila: FilaDeChofer) => number) =>
    fromCents(filas.reduce((suma, fila) => suma + toCents(valor(fila)), 0));
  return {
    drivers: filas,
    totals: {
      driversCount: filas.length,
      tripsCount: filas.reduce((suma, fila) => suma + fila.tripsCount, 0),
      outboundAmount: sumaCentavos((fila) => fila.outboundAmount),
      returnAmount: sumaCentavos((fila) => fila.returnAmount),
      finesTotal: sumaCentavos((fila) => fila.finesTotal),
      adjustmentsTotal: sumaCentavos((fila) => fila.adjustmentsTotal),
      totalPay: sumaCentavos((fila) => fila.totalPay),
      pendingPay: sumaCentavos((fila) =>
        fila.status === 'paid' ? 0 : fila.totalPay,
      ),
      paidCount: filas.filter((fila) => fila.status === 'paid').length,
    },
  };
}

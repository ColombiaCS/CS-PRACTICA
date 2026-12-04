import { toCents } from '../common/money';
import {
  armarCuenta,
  calcularSaldo,
  efectivoPorEntregar,
  type SeccionDeCuenta,
} from './cuenta-de-dinero';
import type { LiquidationRecord } from './entities/liquidation-record.entity';
import { calculateCut } from './liquidation-calculator';

function registro(parcial: Partial<LiquidationRecord> = {}) {
  return {
    sourceRole: 'admin',
    serviceTotal: 1000,
    paymentMethod: 'efectivo',
    cashAmount: 0,
    cardAmounts: [],
    companyPercentage: 40,
    extraAmount: 0,
    electronicExtraAmount: 0,
    cardExtraAmount: 0,
    cardExtraItems: [],
    excludedFromCut: false,
    promotion: false,
    membershipAmount: 0,
    companyTransportExpense: 0,
    customerTransportCharge: 0,
    transportExcess: 0,
    employeeUberReimbursement: 0,
    place: null,
    hasOutboundDriver: false,
    hasReturnDriver: false,
    cancelled: false,
    isFine: false,
    fineAmount: 0,
    ...parcial,
  } as LiquidationRecord;
}

/** Suma de las filas con su signo, hecha aparte para no confiar en la propia. */
function sumaIndependiente(seccion: SeccionDeCuenta) {
  return seccion.filas.reduce(
    (suma, fila) =>
      suma + (fila.signo === '-' ? -1 : 1) * toCents(fila.importe),
    0,
  );
}

function cuentaDe(
  registros: LiquidationRecord[],
  extra: {
    cashOffset?: number;
    debtOffset?: number;
    efectivoPorEntregar?: number;
    deudaViva?: number;
    efectivoProvisional?: number;
  } = {},
) {
  const cut = calculateCut(registros);
  const cashOffset = extra.cashOffset ?? 0;
  const debtOffset = extra.debtOffset ?? 0;
  return {
    cut,
    cuenta: armarCuenta({
      cut,
      corte: {
        grossEmployeePay: cut.employeeGrossPay,
        cashOffset,
        debtOffset,
        debtPercentage: debtOffset > 0 ? 20 : 0,
        netEmployeePay:
          Math.round((cut.employeeGrossPay - cashOffset - debtOffset) * 100) /
          100,
      },
      efectivoPorEntregar: extra.efectivoPorEntregar ?? 0,
      deudaViva: extra.deudaViva ?? 0,
      efectivoProvisional: extra.efectivoProvisional ?? 0,
    }),
  };
}

describe('efectivoPorEntregar', () => {
  it('sin liquidar es lo exigible menos lo que el corte compensa', () => {
    expect(
      efectivoPorEntregar({
        confirmada: false,
        exigibleVivo: 1000,
        compensado: 600,
      }),
    ).toBe(400);
  });

  it('sin liquidar nunca baja de cero', () => {
    expect(
      efectivoPorEntregar({
        confirmada: false,
        exigibleVivo: 100,
        compensado: 300,
      }),
    ).toBe(0);
  });

  it('liquidada es el efectivo vivo: la compensacion ya se aplico', () => {
    expect(
      efectivoPorEntregar({
        confirmada: true,
        exigibleVivo: 400,
        compensado: 600,
      }),
    ).toBe(400);
  });
});

describe('calcularSaldo', () => {
  it('resta la deuda y el efectivo por entregar al neto', () => {
    expect(calcularSaldo(400, 100, 250)).toBe(50);
  });

  it('no arrastra error de flotante', () => {
    expect(calcularSaldo(0.3, 0.1, 0.1)).toBe(0.1);
  });

  it('queda en contra cuando lo que debe supera lo que se le paga', () => {
    expect(calcularSaldo(0, 0, 15500)).toBe(-15500);
  });
});

describe('armarCuenta: cada subtotal cuadra con sus filas', () => {
  it('una semana con promocion, extras de tarjeta, Uber y multa', () => {
    const { cut, cuenta } = cuentaDe(
      [
        registro({
          serviceTotal: 2000,
          promotion: true,
          extraAmount: 1500,
          electronicExtraAmount: 1500,
          cardExtraAmount: 1500,
          customerTransportCharge: 200,
          employeeUberReimbursement: 150,
          membershipAmount: 100,
        }),
        registro({ serviceTotal: 1000 }),
        registro({ isFine: true, fineAmount: 500 }),
      ],
      {
        cashOffset: 300,
        debtOffset: 100,
        efectivoPorEntregar: 50,
        deudaViva: 80,
      },
    );

    expect(cuenta.generado.total).toBe(cut.totalCollected);
    expect(toCents(cuenta.generado.total)).toBe(
      sumaIndependiente(cuenta.generado),
    );
    expect(cuenta.ganancia.total).toBe(cut.employeeGrossPay);
    expect(toCents(cuenta.ganancia.total)).toBe(
      sumaIndependiente(cuenta.ganancia),
    );
    expect(toCents(cuenta.corte.total)).toBe(sumaIndependiente(cuenta.corte));
    expect(toCents(cuenta.saldo.total)).toBe(sumaIndependiente(cuenta.saldo));
    expect(cuenta.saldo.total).toBe(calcularSaldo(cuenta.corte.total, 80, 50));
  });

  it('el efectivo exigible del corte es lo compensado mas lo que sigue por entregar', () => {
    const { cuenta } = cuentaDe([registro()], {
      cashOffset: 600,
      efectivoPorEntregar: 400,
    });

    expect(cuenta.corte.efectivoExigible).toBe(1000);
  });

  it('la multa que supera lo generado se muestra aparte y la ganancia sigue en cero', () => {
    const { cut, cuenta } = cuentaDe([
      registro({ serviceTotal: 1000 }),
      registro({ isFine: true, fineAmount: 1000 }),
    ]);

    expect(cut.employeeGrossPay).toBe(0);
    expect(cuenta.ganancia.multaNoCubierta).toBe(400);
    // Solo se descuenta la parte cubierta: la suma de filas es la ganancia.
    expect(cuenta.ganancia.total).toBe(0);
    expect(toCents(cuenta.ganancia.total)).toBe(
      sumaIndependiente(cuenta.ganancia),
    );
    const multas = cuenta.ganancia.filas.find(
      (fila) => fila.clave === 'multas',
    );
    expect(multas?.importe).toBe(600);
  });

  it('la promocion deja su parte de la casa en el bloque para la casa', () => {
    const { cuenta } = cuentaDe([
      registro({ serviceTotal: 1000, promotion: true }),
    ]);

    expect(cuenta.paraLaCasa.promocion).toBe(180);
    expect(cuenta.paraLaCasa.comision).toBe(520);
  });

  it('avisa si lo liquidado ya no coincide con lo que dan hoy los registros', () => {
    const cut = calculateCut([registro()]);
    const cuenta = armarCuenta({
      cut,
      corte: {
        grossEmployeePay: 650,
        cashOffset: 0,
        debtOffset: 0,
        debtPercentage: 0,
        netEmployeePay: 650,
      },
      efectivoPorEntregar: 0,
      deudaViva: 0,
      efectivoProvisional: 0,
    });

    expect(cuenta.ganancia.diferenciaConLoLiquidado).toBe(50);
  });

  it('el provisional se informa en lo pendiente y no entra en el saldo', () => {
    const { cuenta } = cuentaDe([registro()], { efectivoProvisional: 300 });

    expect(cuenta.pendiente.efectivoProvisional).toBe(300);
    expect(cuenta.saldo.total).toBe(600);
  });
});

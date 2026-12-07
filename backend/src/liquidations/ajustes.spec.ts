import { calcularAjuste, registroEfectivo } from './ajustes';
import type { LiquidationRecord } from './entities/liquidation-record.entity';

function registro(sobre: Partial<LiquidationRecord> = {}) {
  return {
    id: 'base-1',
    sourceRole: 'admin',
    serviceTotal: 2500,
    paymentMethod: 'efectivo',
    cashAmount: 0,
    cardAmounts: [],
    companyPercentage: 40,
    extraAmount: 0,
    electronicExtraAmount: 0,
    cardExtraAmount: 0,
    cardExtraItems: [],
    customerTransportCharge: 0,
    employeeUberReimbursement: 0,
    employeeCashDue: 0,
    excludedFromCut: false,
    promotion: false,
    membershipAmount: 0,
    companyTransportExpense: 0,
    transportExcess: 0,
    place: null,
    hasOutboundDriver: false,
    hasReturnDriver: false,
    cancelled: false,
    isFine: false,
    fineAmount: 0,
    adjustmentAmount: 0,
    adjustsRecordId: null,
    ...sobre,
  } as LiquidationRecord;
}

describe('calcularAjuste', () => {
  it('no hay ajuste si el servicio no cambio', () => {
    const base = registro();

    expect(calcularAjuste(base, [], { ...base })).toBeNull();
  });

  it('un servicio mas caro es un ajuste a favor por el 60 % de la diferencia', () => {
    const base = registro();
    const objetivo = registro({ serviceTotal: 3000 });

    const ajuste = calcularAjuste(base, [], objetivo);

    // 3000 * 60 % - 2500 * 60 % = 300
    expect(ajuste?.adjustmentAmount).toBe(300);
    expect(ajuste?.diferencias.serviceTotal).toBe(500);
  });

  it('un servicio mas barato es un ajuste en contra', () => {
    const ajuste = calcularAjuste(
      registro(),
      [],
      registro({ serviceTotal: 2000 }),
    );

    expect(ajuste?.adjustmentAmount).toBe(-300);
    expect(ajuste?.diferencias.serviceTotal).toBe(-500);
  });

  it('es idempotente: con el ajuste ya anotado, el mismo objetivo da cero', () => {
    const base = registro();
    const objetivo = registro({ serviceTotal: 3000 });
    const primero = calcularAjuste(base, [], objetivo);
    const anotado = registro({
      id: 'ajuste-1',
      adjustsRecordId: 'base-1',
      adjustmentAmount: primero!.adjustmentAmount,
      serviceTotal: primero!.diferencias.serviceTotal,
    });

    expect(calcularAjuste(base, [anotado], objetivo)).toBeNull();
  });

  it('un segundo cambio ajusta solo lo que falta', () => {
    const base = registro();
    const anotado = registro({
      id: 'ajuste-1',
      adjustsRecordId: 'base-1',
      adjustmentAmount: 300,
      serviceTotal: 500,
    });

    const ajuste = calcularAjuste(
      base,
      [anotado],
      registro({ serviceTotal: 3500 }),
    );

    // Total pagado debe ser 3500 * 60 % - 2500 * 60 % = 600; ya van 300.
    expect(ajuste?.adjustmentAmount).toBe(300);
    expect(ajuste?.diferencias.serviceTotal).toBe(500);
  });

  it('cambiar un campo que no mueve dinero deja un ajuste de cero con su diferencia', () => {
    const base = registro({ employeeCashDue: 100 });

    const ajuste = calcularAjuste(base, [], registro({ employeeCashDue: 0 }));

    expect(ajuste?.adjustmentAmount).toBe(0);
    expect(ajuste?.diferencias.employeeCashDue).toBe(-100);
  });

  it('un porcentaje distinto de la casa mueve el pago sin tocar los campos', () => {
    const ajuste = calcularAjuste(
      registro(),
      [],
      registro({ companyPercentage: 30 }),
    );

    // 70 % - 60 % de 2500
    expect(ajuste?.adjustmentAmount).toBe(250);
    expect(ajuste?.diferencias.serviceTotal).toBe(0);
  });

  it('redondea en centavos sin arrastrar error de flotante', () => {
    const ajuste = calcularAjuste(
      registro({ serviceTotal: 0.1 }),
      [],
      registro({ serviceTotal: 0.3 }),
    );

    expect(ajuste?.diferencias.serviceTotal).toBe(0.2);
  });
});

describe('registroEfectivo', () => {
  it('suma las diferencias de los ajustes a los campos del base', () => {
    const base = registro({ serviceTotal: 2500, employeeCashDue: 100 });
    const efectivo = registroEfectivo(base, [
      registro({ serviceTotal: 500, employeeCashDue: 50 }),
      registro({ serviceTotal: -200, employeeCashDue: 0 }),
    ]);

    expect(efectivo.serviceTotal).toBe(2800);
    expect(efectivo.employeeCashDue).toBe(150);
    expect(base.serviceTotal).toBe(2500);
  });
});

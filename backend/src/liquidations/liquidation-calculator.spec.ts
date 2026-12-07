import { LiquidationRecord } from './entities/liquidation-record.entity';
import {
  buildCutReport,
  calculateCut,
  calculateOfficialCut,
  esAjuste,
} from './liquidation-calculator';

function record(overrides: Partial<LiquidationRecord> = {}) {
  return {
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
    ...overrides,
  } as LiquidationRecord;
}

describe('liquidation calculator', () => {
  it('calcula la participación semanal sin aplicar la entrega de efectivo', () => {
    const result = calculateCut([record()]);

    expect(result.result).toBe(-1500);
    expect(result.employeeGrossPay).toBe(1500);
    expect(result.direction).toBe('company_owes_employee');
    expect(result.cashTotal).toBe(2500);
  });

  it('no acumula error de flotante al sumar muchos importes con decimales', () => {
    // 0.1 + 0.2 !== 0.3 en flotante binario. Con 300 registros de 0.10 el
    // acumulador anterior se desviaba del total exacto; en centavos no.
    const records = Array.from({ length: 300 }, () =>
      record({ serviceTotal: 0.1, companyPercentage: 0 }),
    );

    const result = calculateCut(records);

    expect(result.salesTotal).toBe(30);
    expect(result.cashTotal).toBe(30);
  });

  it('redondea la comision al centavo en vez de arrastrar decimales', () => {
    const result = calculateCut([
      record({ serviceTotal: 33.33, companyPercentage: 33 }),
    ]);

    // 33.33 * 0.33 = 10.9989 -> 11.00
    expect(result.companyCommission).toBe(11);
    // La parte de la empleada es el resto: 33.33 * 0.67 = 22.3311 -> 22.33
    expect(result.result).toBe(-22.33);
  });

  it('identifica tarjeta que la empresa debe pagar a la empleada', () => {
    const result = calculateCut([
      record({ paymentMethod: 'tarjeta', cardAmounts: [2500] }),
    ]);

    expect(result.result).toBe(-1500);
    expect(result.direction).toBe('company_owes_employee');
  });

  it('ignora venta y comisión de cancelados pero conserva transporte', () => {
    const result = calculateCut([
      record({ cancelled: true, companyTransportExpense: 120 }),
    ]);

    expect(result.salesTotal).toBe(0);
    expect(result.companyCommission).toBe(0);
    expect(result.transportTotal).toBe(120);
    expect(result.result).toBe(0);
  });

  it('calcula transporte cercano cuando no existe gasto manual', () => {
    const result = calculateCut([
      record({
        place: 'Majestic',
        hasOutboundDriver: true,
        hasReturnDriver: true,
      }),
    ]);

    expect(result.nearbyTripsCount).toBe(1);
    expect(result.nearbyTripsCost).toBe(120);
    expect(result.transportTotal).toBe(120);
  });

  it('aplica 85 por ciento a extras con tarjeta desde mil', () => {
    const result = calculateCut([
      record({
        extraAmount: 1000,
        electronicExtraAmount: 1000,
        cardExtraAmount: 1000,
      }),
    ]);

    expect(result.calculatedExtras).toBe(850);
    expect(result.cardExtrasTotal).toBe(1000);
    expect(result.cardExtraCommission).toBe(150);
    expect(result.result).toBe(-2350);
  });

  /*
   * Lo que se le retiene tiene que poder cuadrarse con lo que se cobro. El
   * corte mostraba antes solo el numero ya recortado, asi que nadie podia ver
   * de donde salia la diferencia.
   */
  it('deja ver la retencion junto al extra cobrado', () => {
    const result = calculateCut([
      record({
        extraAmount: 5000,
        electronicExtraAmount: 5000,
        cardExtraAmount: 5000,
      }),
    ]);

    expect(result.rawExtrasTotal).toBe(5000);
    expect(result.calculatedExtras + result.cardExtraCommission).toBe(
      result.rawExtrasTotal,
    );
  });

  it('no retiene nada de un extra que no se cobro con tarjeta', () => {
    const result = calculateCut([
      record({ extraAmount: 5000, electronicExtraAmount: 5000 }),
    ]);

    expect(result.calculatedExtras).toBe(result.rawExtrasTotal);
    expect(result.cardExtraCommission).toBe(0);
  });

  it('no cobra comisión sobre extras pagados por transferencia', () => {
    // La transferencia no le cuesta nada a la empresa: antes pagaba comisión
    // igual que la tarjeta solo por no ser efectivo.
    const result = calculateCut([
      record({
        extraAmount: 1000,
        electronicExtraAmount: 1000,
        cardExtraAmount: 0,
      }),
    ]);

    expect(result.calculatedExtras).toBe(1000);
    expect(result.cardExtraCommission).toBe(0);
  });

  it('cobra comisión solo sobre la parte con tarjeta de un mismo servicio', () => {
    const result = calculateCut([
      record({
        extraAmount: 1800,
        electronicExtraAmount: 1800,
        cardExtraAmount: 1200,
      }),
    ]);

    // 1200 con tarjeta alcanzan el umbral y dejan 1020; los 600 restantes,
    // cobrados por transferencia, van íntegros.
    expect(result.calculatedExtras).toBe(1620);
    expect(result.cardExtraCommission).toBe(180);
  });

  it('no cobra comisión por debajo del umbral', () => {
    const result = calculateCut([
      record({
        extraAmount: 999,
        electronicExtraAmount: 999,
        cardExtraAmount: 999,
      }),
    ]);

    expect(result.calculatedExtras).toBe(999);
    expect(result.cardExtraCommission).toBe(0);
  });

  it('respeta snapshots individuales para dos extras de 600', () => {
    const result = calculateCut([
      record({
        extraAmount: 1200,
        electronicExtraAmount: 1200,
        cardExtraAmount: 1200,
        cardExtraItems: [
          {
            amount: 600,
            companyCommission: 0,
            employeeNet: 600,
            snapshotStatus: 'captured',
          },
          {
            amount: 600,
            companyCommission: 0,
            employeeNet: 600,
            snapshotStatus: 'captured',
          },
        ],
      }),
    ]);
    expect(result.calculatedExtras).toBe(1200);
    expect(result.cardExtraCommission).toBe(0);
  });

  it('excluye del corte un servicio enviado a papelera o anulado', () => {
    const result = calculateCut([record({ excludedFromCut: true })]);
    expect(result.count).toBe(0);
    expect(result.salesTotal).toBe(0);
    expect(result.employeeGrossPay).toBe(0);
  });

  it('respeta el porcentaje y el umbral configurados', () => {
    const registros = [
      record({
        extraAmount: 800,
        electronicExtraAmount: 800,
        cardExtraAmount: 800,
      }),
    ];

    // Con el umbral por defecto de 1000 este extra no paga nada.
    expect(calculateCut(registros).calculatedExtras).toBe(800);

    const result = calculateCut(registros, { percentage: 20, threshold: 500 });
    expect(result.calculatedExtras).toBe(640);
    expect(result.cardExtraCommission).toBe(160);
  });

  it('usa únicamente el corte de oficina sin generar discrepancia', () => {
    const report = buildCutReport([
      record({ sourceRole: 'admin', isFine: true, fineAmount: 200 }),
      record({ sourceRole: 'empleada' }),
    ]);

    expect(report.officeCut.finesTotal).toBe(200);
    expect(report.employeeCut.finesTotal).toBe(0);
    expect(report.discrepancy).toEqual({ exists: false, difference: 0 });
    // Sin serviceId de ningun lado, no hay con que emparejar: no es que
    // "coincida", es que no hay nada que comparar.
    expect(report.serviceDiscrepancies).toEqual([]);
  });

  it('detecta un servicio con montos distintos entre oficina y empleada', () => {
    const report = buildCutReport([
      record({
        sourceRole: 'admin',
        serviceId: 'srv-1',
        serviceTotal: 2500,
      }),
      record({
        sourceRole: 'empleada',
        serviceId: 'srv-1',
        serviceTotal: 2000,
      }),
    ]);

    expect(report.discrepancy).toEqual({ exists: true, difference: 500 });
    expect(report.serviceDiscrepancies).toEqual([
      {
        serviceId: 'srv-1',
        officeTotal: 2500,
        employeeTotal: 2000,
        difference: 500,
      },
    ]);
  });

  it('detecta un servicio que solo registro un lado', () => {
    const report = buildCutReport([
      record({ sourceRole: 'admin', serviceId: 'srv-2', serviceTotal: 1800 }),
    ]);

    expect(report.discrepancy).toEqual({ exists: true, difference: 1800 });
    expect(report.serviceDiscrepancies).toEqual([
      {
        serviceId: 'srv-2',
        officeTotal: 1800,
        employeeTotal: null,
        difference: 1800,
      },
    ]);
  });

  it('no marca discrepancia cuando ambos lados registran el mismo total', () => {
    const report = buildCutReport([
      record({ sourceRole: 'admin', serviceId: 'srv-3', serviceTotal: 3200 }),
      record({
        sourceRole: 'empleada',
        serviceId: 'srv-3',
        serviceTotal: 3200,
      }),
    ]);

    expect(report.discrepancy).toEqual({ exists: false, difference: 0 });
    expect(report.serviceDiscrepancies).toEqual([]);
  });

  it('calcula correctamente los nuevos campos detallados de liquidación', () => {
    const result = calculateCut([
      record({
        serviceTotal: 2000,
        paymentMethod: 'transferencia',
        customerTransportCharge: 150,
        companyTransportExpense: 100,
        employeeUberReimbursement: 40,
        electronicExtraAmount: 200,
      }),
    ]);

    expect(result.totalCollected).toBe(2350);
    expect(result.transferTotal).toBe(2000);
    expect(result.companyCommission).toBe(800);
    expect(result.companyTransportExpenses).toBe(60);
    expect(result.employeeUberReimbursements).toBe(40);
    expect(result.netTransportBalance).toBe(50);
    expect(result.netCompanyShare).toBe(850);
  });
});

/**
 * "N servicios" tiene que significar lo mismo en todas partes.
 *
 * Contaba las filas del periodo, y ahi dentro van tambien las multas y los
 * servicios cancelados. El panel de dinero llego a enseñar "3 servicios" justo
 * debajo de un ingreso de cero: los tres estaban cancelados.
 */
describe('calculateCut: cuantos servicios cuenta', () => {
  const base = {
    serviceTotal: 1000,
    companyPercentage: 40,
    paymentMethod: 'efectivo' as const,
    occurredAt: new Date('2026-09-01T10:00:00Z'),
  };

  it('no cuenta las multas ni los cancelados', () => {
    const cut = calculateCut([
      { ...base } as never,
      { ...base, cancelled: true } as never,
      { ...base, isFine: true, fineAmount: 200 } as never,
    ]);

    expect(cut.count).toBe(1);
  });

  it('un periodo entero de cancelados no cuenta ningun servicio', () => {
    const cut = calculateCut([
      { ...base, cancelled: true } as never,
      { ...base, cancelled: true } as never,
    ]);

    expect(cut.count).toBe(0);
    expect(cut.salesTotal).toBe(0);
  });
});

/**
 * La cuenta de la ficha escribe "su parte de los servicios" y "multa no
 * cubierta" sin restar nada en el cliente: el calculador expone esas cifras.
 */
describe('calculateCut: cifras para desglosar la ganancia', () => {
  it('separa su parte de los servicios de la base y de las promociones', () => {
    const cut = calculateCut([
      record({ serviceTotal: 1000, promotion: true }),
      record({ serviceTotal: 500 }),
    ]);

    // 1500 de servicios mas 300 de promocion en ventas.
    expect(cut.salesTotal).toBe(1800);
    expect(cut.servicesBase).toBe(1500);
    // 60 % de lo que costaron los servicios; la promocion no entra.
    expect(cut.employeeServiceShare).toBe(900);
    expect(cut.employeeGrossPay).toBe(900);
  });

  it('la promocion deja un resto de la casa que no se asigna a la empleada', () => {
    const cut = calculateCut([record({ serviceTotal: 1000, promotion: true })]);

    // 60 % de 300.
    expect(cut.promotionHouseShare).toBe(180);
    // Ventas = comision + parte de ella + resto de la promocion: cuadra.
    expect(
      cut.companyCommission +
        cut.employeeServiceShare +
        cut.promotionHouseShare,
    ).toBe(cut.salesTotal);
  });

  it('muestra la multa que no cubre lo generado en vez de perderla', () => {
    const cut = calculateCut([
      record({ serviceTotal: 1000 }),
      record({ isFine: true, fineAmount: 1000 }),
    ]);

    // Gano 600 y la multa es de 1000: se cubren 600 y faltan 400.
    expect(cut.employeeGrossPay).toBe(0);
    expect(cut.finesTotal).toBe(1000);
    expect(cut.uncoveredFines).toBe(400);
  });

  it('sin exceso de multas no hay multa no cubierta', () => {
    const cut = calculateCut([
      record({ serviceTotal: 1000 }),
      record({ isFine: true, fineAmount: 200 }),
    ]);

    expect(cut.employeeGrossPay).toBe(400);
    expect(cut.uncoveredFines).toBe(0);
  });
});

describe('calculateOfficialCut', () => {
  it('ignora los registros de la propia empleada: son su version, no un servicio mas', () => {
    const oficina = record({ sourceRole: 'jefe', serviceTotal: 1000 });
    const propio = record({ sourceRole: 'empleada', serviceTotal: 1000 });

    // Sumarlos contaria dos veces el mismo servicio.
    expect(calculateCut([oficina, propio]).count).toBe(2);

    const oficial = calculateOfficialCut([oficina, propio]);
    expect(oficial.count).toBe(1);
    expect(oficial.salesTotal).toBe(1000);
  });

  it('coincide con el corte final del reporte', () => {
    const registros = [
      record({ sourceRole: 'admin', serviceTotal: 1500 }),
      record({ sourceRole: 'empleada', serviceTotal: 900 }),
    ];
    expect(calculateOfficialCut(registros)).toEqual(
      buildCutReport(registros).finalCut,
    );
  });
});

describe('ajustes en el corte', () => {
  it('un ajuste a favor suma a lo que se le paga a la modelo', () => {
    const cut = calculateCut([
      record(),
      record({ adjustmentAmount: 300, serviceTotal: 0 }),
    ]);

    expect(cut.adjustmentsTotal).toBe(300);
    expect(cut.employeeGrossPay).toBe(1800);
  });

  it('un ajuste en contra descuenta, y lo que supera lo ganado queda visible', () => {
    const descuento = calculateCut([
      record(),
      record({ adjustmentAmount: -500, serviceTotal: 0 }),
    ]);
    expect(descuento.employeeGrossPay).toBe(1000);
    expect(descuento.uncoveredFines).toBe(0);

    const excedido = calculateCut([
      record(),
      record({ adjustmentAmount: -2000, serviceTotal: 0 }),
    ]);
    expect(excedido.employeeGrossPay).toBe(0);
    expect(excedido.uncoveredFines).toBe(500);
  });

  it('un ajuste no cuenta como servicio ni toca ventas, efectivo o conteo', () => {
    const cut = calculateCut([
      record(),
      record({
        adjustsRecordId: 'base-1',
        adjustmentAmount: 100,
        // La diferencia por campo es solo para la conciliacion.
        serviceTotal: 250,
        employeeCashDue: 250,
      }),
    ]);

    expect(cut.count).toBe(1);
    expect(cut.salesTotal).toBe(2500);
    expect(cut.employeeCashDue).toBe(0);
    expect(cut.employeeGrossPay).toBe(1600);
  });

  it('un ajuste enlazado a un registro con importe cero tambien es un ajuste', () => {
    expect(esAjuste(record({ adjustsRecordId: 'base-1' }))).toBe(true);
    expect(esAjuste(record({ adjustmentAmount: -0.01 }))).toBe(true);
    expect(esAjuste(record())).toBe(false);
  });

  it('se suma en centavos exactos', () => {
    const cut = calculateCut([
      record({ serviceTotal: 0, adjustmentAmount: 0.1 }),
      record({ serviceTotal: 0, adjustmentAmount: 0.2 }),
    ]);

    expect(cut.adjustmentsTotal).toBe(0.3);
  });

  it('los ajustes de oficina entran al corte oficial; los de la empleada no', () => {
    const oficial = calculateOfficialCut([
      record({ sourceRole: 'admin', adjustmentAmount: 100, serviceTotal: 0 }),
      record({
        sourceRole: 'empleada',
        adjustmentAmount: 900,
        serviceTotal: 0,
      }),
    ]);

    expect(oficial.adjustmentsTotal).toBe(100);
  });
});

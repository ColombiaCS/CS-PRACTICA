import { OfficeLiquidationSyncService } from './office-liquidation-sync.service';
import { LiquidationRecord } from './entities/liquidation-record.entity';
import { LiquidationAudit } from './entities/liquidation-audit.entity';

/*
 * Una semana ya liquidada no se reescribe: si el servicio cambia despues, el
 * registro se queda como se pago y la diferencia entra como un ajuste en la
 * primera semana abierta. Lo mismo para el efectivo: si el pago deja de ser
 * efectivo, la obligacion deja de contar y lo ya entregado vuelve a la
 * empleada como ajuste a su favor.
 */

const CIERRE = new Date('2026-11-23T06:00:00Z');

function servicio(sobre: Record<string, unknown> = {}) {
  return {
    id: 'svc-1',
    estado: 'finalizado',
    horaFinServicio: new Date('2026-11-18T20:00:00Z'),
    empleadaId: 'emp-1',
    jefeId: 'jefe-1',
    jefe: { rol: 'jefe' },
    metodoPago: 'tarjeta',
    serviceType: 'individual',
    totalBase: '3000.00',
    totalExtras: '0.00',
    totalFinal: '3000.00',
    extrasServicios: [],
    participantes: [],
    viajes: [],
    ...sobre,
  };
}

function registroBase(sobre: Partial<LiquidationRecord> = {}) {
  return {
    id: 'base-1',
    serviceId: 'svc-1',
    historicalServiceId: 'svc-1',
    employeeId: 'emp-1',
    sourceRole: 'jefe',
    // Dentro de la semana ya liquidada.
    occurredAt: new Date('2026-11-18T20:00:00Z'),
    serviceTotal: 2500,
    paymentMethod: 'tarjeta',
    cashAmount: 0,
    cardAmounts: [2500],
    cardExtraItems: [],
    companyPercentage: 40,
    extraAmount: 0,
    electronicExtraAmount: 0,
    cardExtraAmount: 0,
    customerTransportCharge: 0,
    employeeUberReimbursement: 0,
    employeeCashDue: 0,
    promotion: false,
    membershipAmount: 0,
    companyTransportExpense: 0,
    transportExcess: 0,
    cancelled: false,
    isFine: false,
    fineAmount: 0,
    excludedFromCut: false,
    adjustmentAmount: 0,
    adjustsRecordId: null,
    companyPercentageOverride: null,
    ...sobre,
  } as LiquidationRecord;
}

function armar(
  svc: Record<string, unknown>,
  existente: LiquidationRecord | null,
  obligacion: Record<string, unknown> | null = null,
  previos: LiquidationRecord[] = [],
) {
  const creados: Array<Record<string, unknown>> = [];
  const asientos: Array<Record<string, unknown>> = [];
  const repositorioTransaccional = {
    find: jest.fn().mockResolvedValue(previos),
    create: jest.fn((valor: Record<string, unknown>) => valor),
    save: jest.fn((valor: Record<string, unknown>) => {
      creados.push(valor);
      return Promise.resolve({ id: 'ajuste-nuevo', ...valor });
    }),
  };
  const manager: Record<string, unknown> = {
    query: jest.fn((sql: string, params: unknown[]) => {
      if (sql.includes('employee_weekly_settlements')) {
        // Cerradas todas las semanas hasta el cierre del corte del 17 al 22.
        return Promise.resolve(
          (params[1] as Date).getTime() < CIERRE.getTime() ? [{ uno: 1 }] : [],
        );
      }
      if (sql.includes('COALESCE(SUM(adjustment_amount')) {
        return Promise.resolve([{ total: '0' }]);
      }
      return Promise.resolve([]);
    }),
    getRepository: (entidad: unknown) =>
      entidad === LiquidationAudit
        ? {
            create: (valor: Record<string, unknown>) => valor,
            save: (valor: Record<string, unknown>) => {
              asientos.push(valor);
              return Promise.resolve(valor);
            },
          }
        : repositorioTransaccional,
  };
  manager.transaction = (trabajo: (m: unknown) => unknown) => trabajo(manager);

  const records = {
    findOne: jest.fn().mockResolvedValue(existente),
    create: jest.fn((valor: object) => valor),
    merge: jest.fn((base: object, valor: object) => ({ ...base, ...valor })),
    save: jest.fn((valor: object) => Promise.resolve(valor)),
    findOneOrFail: jest.fn().mockResolvedValue({ id: 'registro' }),
    manager,
  };
  const cashObligations = {
    findOneBy: jest.fn().mockResolvedValue(obligacion),
    save: jest.fn((valor: object) => Promise.resolve(valor)),
    upsert: jest.fn().mockResolvedValue(undefined),
  };
  const services = { findOne: jest.fn().mockResolvedValue(svc) };
  const sync = new OfficeLiquidationSyncService(
    services as never,
    records as never,
    cashObligations as never,
  );
  return { sync, records, cashObligations, creados, asientos };
}

describe('syncOfficeRecord en una semana ya liquidada', () => {
  it('no reescribe el registro: anota la diferencia como un ajuste', async () => {
    const { sync, records, creados, asientos } = armar(
      servicio(),
      registroBase(),
    );

    await sync.syncOfficeRecord('svc-1');

    expect(records.save).not.toHaveBeenCalled();
    expect(creados).toHaveLength(1);
    expect(creados[0]).toMatchObject({
      adjustsRecordId: 'base-1',
      // 3000 - 2500 = 500 de servicio; 60 % a la modelo.
      adjustmentAmount: 300,
      serviceTotal: 500,
      sourceRole: 'jefe',
    });
    expect((creados[0].occurredAt as Date).getTime()).toBeGreaterThanOrEqual(
      CIERRE.getTime(),
    );
    expect(asientos[0]).toMatchObject({
      entityType: 'adjustment',
      action: 'created',
    });
    expect(asientos[0].motivo).toContain('Ajuste automatico');
  });

  it('si el servicio ya coincide con el registro y sus ajustes, no crea nada', async () => {
    const anotado = registroBase({
      id: 'ajuste-1',
      serviceId: null,
      adjustsRecordId: 'base-1',
      adjustmentAmount: 300,
      serviceTotal: 500,
    });
    const { sync, creados, records } = armar(servicio(), registroBase(), null, [
      anotado,
    ]);

    await sync.syncOfficeRecord('svc-1');

    expect(creados).toHaveLength(0);
    expect(records.save).not.toHaveBeenCalled();
  });

  it('respeta el porcentaje de la casa fijado por el admin', async () => {
    const { sync, creados } = armar(
      servicio({ totalBase: '2500.00', totalFinal: '2500.00' }),
      registroBase({ companyPercentageOverride: 30 }),
    );

    await sync.syncOfficeRecord('svc-1');

    // El base se pago al 40 %; con el 30 fijado, la modelo gana 250 mas.
    expect(creados[0]).toMatchObject({ adjustmentAmount: 250 });
  });
});

describe('syncOfficeRecord en una semana abierta', () => {
  it('conserva el porcentaje fijado por el admin al reescribir el registro', async () => {
    const abierto = registroBase({
      occurredAt: new Date('2026-12-01T20:00:00Z'),
      companyPercentageOverride: 30,
    });
    const { sync, records } = armar(servicio(), abierto);

    await sync.syncOfficeRecord('svc-1');

    expect(records.merge).toHaveBeenCalledWith(
      abierto,
      expect.objectContaining({ companyPercentage: 30, serviceTotal: 3000 }),
    );
  });
});

describe('syncOfficeRecord tras deshacer una semana con ajustes ligados', () => {
  // El ajuste nacio cuando la semana estaba liquidada y vive en otra semana.
  const ajusteVivo = () =>
    registroBase({
      id: 'ajuste-1',
      serviceId: null,
      adjustsRecordId: 'base-1',
      adjustmentAmount: 300,
      serviceTotal: 500,
    });
  const baseReabierto = () =>
    registroBase({ occurredAt: new Date('2026-12-01T20:00:00Z') });

  it('anota el inverso del ajuste para que el servicio no cuente doble', async () => {
    const { sync, records, creados, asientos } = armar(
      servicio(),
      baseReabierto(),
      null,
      [ajusteVivo()],
    );

    await sync.syncOfficeRecord('svc-1');

    // El base se reescribe con el valor completo del servicio...
    expect(records.merge).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ serviceTotal: 3000 }),
    );
    // ...y el ajuste, que ya esta incluido en ese valor, se neutraliza.
    expect(creados).toHaveLength(1);
    expect(creados[0]).toMatchObject({
      adjustsRecordId: 'base-1',
      adjustmentAmount: -300,
      serviceTotal: -500,
    });
    expect(asientos[0].motivo).toContain('semana liquidada se deshizo');
  });

  it('repetir la sincronizacion no apila otro inverso: el neto ya es cero', async () => {
    const inverso = registroBase({
      id: 'ajuste-2',
      serviceId: null,
      adjustsRecordId: 'base-1',
      adjustmentAmount: -300,
      serviceTotal: -500,
    });
    const { sync, creados } = armar(servicio(), baseReabierto(), null, [
      ajusteVivo(),
      inverso,
    ]);

    await sync.syncOfficeRecord('svc-1');

    expect(creados).toHaveLength(0);
  });

  it('sin ajustes ligados no crea nada al reescribir el registro', async () => {
    const { sync, creados } = armar(servicio(), baseReabierto());

    await sync.syncOfficeRecord('svc-1');

    expect(creados).toHaveLength(0);
  });
});

describe('syncOfficeRecord y el efectivo', () => {
  const efectivoPagado = (pagado: number, importe = 500) => ({
    id: 'obl-1',
    serviceId: 'svc-1',
    employeeId: 'emp-1',
    amount: importe,
    paidAmount: pagado,
    status: pagado >= importe ? 'paid' : 'pending',
    administrativelyExcluded: false,
  });

  it('si el pago deja de ser efectivo y la obligacion esta pendiente, la excluye sin ajuste', async () => {
    const { sync, cashObligations, creados } = armar(
      servicio({ metodoPago: 'tarjeta' }),
      registroBase({ occurredAt: new Date('2026-12-01T20:00:00Z') }),
      efectivoPagado(0),
    );

    await sync.syncOfficeRecord('svc-1');

    expect(cashObligations.save).toHaveBeenCalledWith(
      expect.objectContaining({ administrativelyExcluded: true }),
    );
    expect(creados).toHaveLength(0);
  });

  it('si ya estaba pagada, la excluye y devuelve lo entregado como ajuste a favor', async () => {
    const { sync, cashObligations, creados, asientos } = armar(
      servicio({ metodoPago: 'tarjeta' }),
      registroBase({ occurredAt: new Date('2026-12-01T20:00:00Z') }),
      efectivoPagado(500),
    );

    await sync.syncOfficeRecord('svc-1');

    expect(cashObligations.save).toHaveBeenCalledWith(
      expect.objectContaining({ administrativelyExcluded: true }),
    );
    const devolucion = creados.find(
      (fila) => fila.place === 'Devolucion de efectivo cobrado de mas',
    );
    expect(devolucion).toMatchObject({
      adjustmentAmount: 500,
      historicalServiceId: 'svc-1',
      serviceTotal: 0,
    });
    expect(asientos.some((a) => a.entityType === 'adjustment')).toBe(true);
  });

  it('si baja el importe de una obligacion pagada, devuelve solo el sobrante', async () => {
    const { sync, cashObligations, creados } = armar(
      servicio({
        metodoPago: 'efectivo',
        totalBase: '300.00',
        totalFinal: '300.00',
        viajes: [{ tipo: 'regreso', proveedorTransporte: 'interno' }],
      }),
      registroBase({ occurredAt: new Date('2026-12-01T20:00:00Z') }),
      efectivoPagado(500, 500),
    );

    await sync.syncOfficeRecord('svc-1');

    expect(cashObligations.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 300, paidAmount: 500 }),
      ['serviceId'],
    );
    expect(creados.find((fila) => fila.adjustmentAmount === 200)).toBeDefined();
  });

  it('si sube el importe de una obligacion pagada, la reabre por la diferencia', async () => {
    const { sync, cashObligations, creados } = armar(
      servicio({
        metodoPago: 'efectivo',
        totalBase: '800.00',
        totalFinal: '800.00',
        viajes: [{ tipo: 'regreso', proveedorTransporte: 'interno' }],
      }),
      registroBase({ occurredAt: new Date('2026-12-01T20:00:00Z') }),
      efectivoPagado(500, 500),
    );

    await sync.syncOfficeRecord('svc-1');

    expect(cashObligations.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 800,
        paidAmount: 500,
        status: 'pending',
        calculationStatus: 'ready',
      }),
      ['serviceId'],
    );
    expect(creados).toHaveLength(0);
  });
});

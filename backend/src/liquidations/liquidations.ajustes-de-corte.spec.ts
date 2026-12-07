import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { LiquidationsService } from './liquidations.service';
import { LiquidationRecord } from './entities/liquidation-record.entity';
import { LiquidationAudit } from './entities/liquidation-audit.entity';

/*
 * Corregir el corte de una modelo: en una semana abierta se edita el registro;
 * en una semana ya liquidada no se reescribe, la diferencia entra como un
 * ajuste en la primera semana abierta, con su asiento y su motivo.
 */

const ADMIN = { id: 'admin-1', rol: 'admin' } as never;
const JEFE = { id: 'jefe-1', rol: 'jefe' } as never;
const EMPLEADA = '11111111-1111-4111-8111-111111111111';
const MOTIVO = 'El cliente pago otro importe';

function base(sobre: Partial<LiquidationRecord> = {}) {
  return {
    id: 'base-1',
    serviceId: 'svc-1',
    historicalServiceId: 'svc-1',
    employeeId: EMPLEADA,
    sourceRole: 'admin',
    occurredAt: new Date('2026-11-17T18:00:00Z'),
    serviceTotal: 2500,
    paymentMethod: 'efectivo',
    cardAmounts: [],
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
  registro: LiquidationRecord | null,
  semanaCerrada: boolean,
  previos: LiquidationRecord[] = [],
) {
  const guardados: Array<Record<string, unknown>> = [];
  const asientos: Array<Record<string, unknown>> = [];
  const actualizaciones: unknown[] = [];
  const repositorio = {
    find: jest.fn().mockResolvedValue(previos),
    create: jest.fn((valor: Record<string, unknown>) => valor),
    save: jest.fn((valor: Record<string, unknown>) => {
      guardados.push(valor);
      return Promise.resolve({ id: 'nuevo-1', ...valor });
    }),
    update: jest.fn((...args: unknown[]) => {
      actualizaciones.push(args);
      return Promise.resolve();
    }),
  };
  // Se cuenta aparte: el mock no puede leer sus propias llamadas sin que
  // TypeScript pierda el tipo de `manager`.
  let consultas = 0;
  const manager = {
    // Primera consulta: la semana del registro esta cerrada o no. Las demas
    // son el bloqueo del registro y la busqueda de la primera semana abierta.
    query: jest.fn((sql: string) => {
      consultas += 1;
      if (sql.includes('employee_weekly_settlements')) {
        // Con la semana cerrada, solo la semana del registro lo esta: la
        // busqueda del primer momento abierto ya encuentra libre la siguiente.
        return Promise.resolve(
          semanaCerrada && consultas === 1 ? [{ '?column?': 1 }] : [],
        );
      }
      return Promise.resolve([]);
    }),
    getRepository: (entidad: unknown) => {
      if (entidad === LiquidationAudit) {
        return {
          create: (valor: Record<string, unknown>) => valor,
          save: (valor: Record<string, unknown>) => {
            asientos.push(valor);
            return Promise.resolve(valor);
          },
        };
      }
      return repositorio;
    },
  };
  const guardarRegistro = jest.fn((valor: unknown) => Promise.resolve(valor));
  const auditar = jest.fn().mockResolvedValue(undefined);
  const servicio = Object.create(LiquidationsService.prototype) as never as {
    updateRecord: LiquidationsService['updateRecord'];
    createAdjustment: LiquidationsService['createAdjustment'];
  };
  Object.assign(servicio, {
    repository: {
      findRecord: jest.fn().mockResolvedValue(registro),
      saveRecord: guardarRegistro,
    },
    assertEmployeeAccess: jest.fn().mockResolvedValue(undefined),
    audit: auditar,
    dataSource: {
      manager,
      transaction: jest.fn((trabajo: (m: unknown) => unknown) =>
        trabajo(manager),
      ),
    },
  });
  return {
    servicio,
    guardados,
    asientos,
    actualizaciones,
    guardarRegistro,
    auditar,
    manager,
  };
}

describe('LiquidationsService.updateRecord', () => {
  it('en una semana abierta edita el registro y guarda el motivo en el asiento', async () => {
    const registro = base();
    const { servicio, guardarRegistro, auditar } = armar(registro, false);

    await servicio.updateRecord(
      'base-1',
      { serviceTotal: 3000, reason: MOTIVO },
      ADMIN,
    );

    expect(guardarRegistro).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'base-1', serviceTotal: 3000 }),
    );
    expect(auditar).toHaveBeenCalledWith(
      'record',
      'base-1',
      'updated',
      'admin-1',
      expect.objectContaining({ serviceTotal: 2500 }),
      expect.anything(),
      MOTIVO,
    );
  });

  it('un porcentaje fijado a mano se guarda tambien como override', async () => {
    const registro = base();
    const { servicio, guardarRegistro } = armar(registro, false);

    await servicio.updateRecord(
      'base-1',
      { companyPercentage: 30, reason: MOTIVO },
      ADMIN,
    );

    expect(guardarRegistro).toHaveBeenCalledWith(
      expect.objectContaining({
        companyPercentage: 30,
        companyPercentageOverride: 30,
      }),
    );
  });

  it('en una semana cerrada no toca el registro: crea un ajuste en la semana abierta', async () => {
    const registro = base();
    const { servicio, guardados, guardarRegistro, asientos } = armar(
      registro,
      true,
    );

    const ajuste = await servicio.updateRecord(
      'base-1',
      { serviceTotal: 3000, reason: MOTIVO },
      ADMIN,
    );

    expect(guardarRegistro).not.toHaveBeenCalled();
    expect(registro.serviceTotal).toBe(2500);
    expect(guardados).toHaveLength(1);
    expect(guardados[0]).toMatchObject({
      adjustsRecordId: 'base-1',
      adjustmentAmount: 300,
      serviceTotal: 500,
      employeeId: EMPLEADA,
      sourceRole: 'admin',
      registeredByUserId: 'admin-1',
    });
    expect((guardados[0].place as string).startsWith('Ajuste: ')).toBe(true);
    expect(ajuste).toMatchObject({ id: 'nuevo-1' });
    expect(asientos[0]).toMatchObject({
      entityType: 'adjustment',
      action: 'created',
      motivo: MOTIVO,
    });
  });

  it('en una semana cerrada, repetir la correccion ya anotada no apila otro ajuste', async () => {
    const anotado = base({
      id: 'ajuste-1',
      serviceId: null,
      adjustsRecordId: 'base-1',
      adjustmentAmount: 300,
      serviceTotal: 500,
    });
    const { servicio, guardados } = armar(base(), true, [anotado]);

    await expect(
      servicio.updateRecord(
        'base-1',
        { serviceTotal: 3000, reason: MOTIVO },
        ADMIN,
      ),
    ).rejects.toThrow(BadRequestException);
    expect(guardados).toHaveLength(0);
  });

  it('no deja editar un ajuste: se corrige con otro en sentido contrario', async () => {
    const { servicio } = armar(
      base({ adjustmentAmount: 100, serviceId: null }),
      false,
    );

    await expect(
      servicio.updateRecord(
        'base-1',
        { serviceTotal: 1, reason: MOTIVO },
        ADMIN,
      ),
    ).rejects.toThrow(ConflictException);
  });
});

describe('LiquidationsService.createAdjustment', () => {
  it('crea un ajuste con signo en la semana abierta y lo asienta con su motivo', async () => {
    const { servicio, guardados, asientos } = armar(null, false);

    await servicio.createAdjustment(
      EMPLEADA,
      { amount: -250.5, reason: 'Pago hecho por fuera de la plataforma' },
      ADMIN,
    );

    expect(guardados[0]).toMatchObject({
      employeeId: EMPLEADA,
      adjustmentAmount: -250.5,
      serviceTotal: 0,
      sourceRole: 'admin',
    });
    expect(asientos[0]).toMatchObject({
      entityType: 'adjustment',
      motivo: 'Pago hecho por fuera de la plataforma',
    });
  });

  it('rechaza un ajuste de cero', async () => {
    const { servicio } = armar(null, false);

    await expect(
      servicio.createAdjustment(
        EMPLEADA,
        { amount: 0, reason: 'Un ajuste sin importe' },
        ADMIN,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('solo el admin puede ajustar', async () => {
    const { servicio } = armar(null, false);

    await expect(
      servicio.createAdjustment(
        EMPLEADA,
        { amount: 10, reason: 'Un ajuste que no le toca al jefe' },
        JEFE,
      ),
    ).rejects.toThrow(ForbiddenException);
  });
});

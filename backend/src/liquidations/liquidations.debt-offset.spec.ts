import { LiquidationsService } from './liquidations.service';
import { EmployeeCashObligation } from '../transport-operations/entities/employee-cash-obligation.entity';
import { EmployeeWeeklySettlement } from './entities/employee-weekly-settlement.entity';
import { LiquidationDebt } from './entities/liquidation-debt.entity';
import { LiquidationPayment } from './entities/liquidation-payment.entity';

jest.mock('./liquidation-calculator', () => ({
  ...jest.requireActual('./liquidation-calculator'),
  calculateOfficialCut: jest.fn(() => ({ employeeGrossPay: 1000 })),
}));

/*
 * Descuento de la deuda de la empleada desde su pago semanal: el admin elige un
 * porcentaje de lo que le toca, la deuda lo recibe como abonos ligados al corte
 * y deshacer el corte los revierte.
 */

const ADMIN = { id: 'admin-1', rol: 'admin' } as never;
const EMPLEADA = '11111111-1111-4111-8111-111111111111';
const PERIODO = {
  startDate: new Date('2026-11-16T06:00:00Z'),
  endDate: new Date('2026-11-23T05:59:59Z'),
  employeeId: EMPLEADA,
};

function deuda(id: string, monto: number, abonado = 0) {
  return {
    id,
    employeeId: EMPLEADA,
    amount: monto,
    status: 'pending',
    deletedAt: null,
    payments: abonado > 0 ? [{ amount: abonado, deletedAt: null }] : [],
  };
}

function armar(deudas: ReturnType<typeof deuda>[]) {
  const abonos: Array<Record<string, unknown>> = [];
  const deudasGuardadas: Array<Record<string, unknown>> = [];
  let liquidacion: Record<string, unknown> | null = null;
  const repos = new Map<unknown, unknown>([
    [
      EmployeeWeeklySettlement,
      {
        findOneBy: jest.fn().mockResolvedValue(null),
        save: jest.fn((datos: Record<string, unknown>) => {
          liquidacion = { id: 'corte-1', ...datos };
          return Promise.resolve(liquidacion);
        }),
      },
    ],
    [EmployeeCashObligation, { find: jest.fn().mockResolvedValue([]) }],
    [
      LiquidationDebt,
      {
        find: jest.fn().mockResolvedValue(deudas),
        // Un UPDATE del estado y no `save(deuda)`: guardar la entidad con sus
        // abonos cargados borraba los abonos que el corte acababa de insertar.
        update: jest.fn(
          (criterio: { id: string }, cambios: Record<string, unknown>) => {
            deudasGuardadas.push({ id: criterio.id, ...cambios });
            return Promise.resolve();
          },
        ),
      },
    ],
    [
      LiquidationPayment,
      {
        // Los abonos se leen aparte de las deudas bloqueadas: FOR UPDATE no
        // admite el LEFT JOIN de `relations`.
        find: jest
          .fn()
          .mockResolvedValue(
            deudas.flatMap((d) =>
              d.payments.map((p) => ({ ...p, debtId: d.id })),
            ),
          ),
        save: jest.fn((datos: Record<string, unknown>) => {
          abonos.push(datos);
          return Promise.resolve(datos);
        }),
      },
    ],
  ]);
  const manager = {
    getRepository: (entidad: unknown) => repos.get(entidad),
    save: jest.fn(),
  };
  const servicio = Object.create(LiquidationsService.prototype) as never as {
    confirmWeeklySettlement: LiquidationsService['confirmWeeklySettlement'];
  };
  Object.assign(servicio, {
    validatePeriod: jest.fn(),
    assertEmployeeAccess: jest.fn().mockResolvedValue(undefined),
    getRecords: jest.fn().mockResolvedValue([]),
    commissionPolicy: jest.fn().mockReturnValue({}),
    auditWithManager: jest.fn().mockResolvedValue(undefined),
    dataSource: {
      transaction: jest.fn((trabajo: (m: typeof manager) => unknown) =>
        trabajo(manager),
      ),
    },
  });
  return { servicio, abonos, deudasGuardadas, liquidacion: () => liquidacion };
}

describe('LiquidationsService.confirmWeeklySettlement con deuda', () => {
  it('destina el porcentaje elegido de la paga a la deuda mas antigua', async () => {
    const { servicio, abonos } = armar([deuda('d1', 300), deuda('d2', 500)]);

    const corte = await servicio.confirmWeeklySettlement(
      { ...PERIODO, porcentajeADeuda: 50 } as never,
      ADMIN,
    );

    // 1000 de paga: 50 % son 500; la primera deuda recibe 300 y la segunda 200.
    expect(abonos.map((a) => [a.debtId, a.amount])).toEqual([
      ['d1', 300],
      ['d2', 200],
    ]);
    expect(abonos.every((a) => a.settlementId === 'corte-1')).toBe(true);
    expect(corte).toMatchObject({
      debtOffset: 500,
      debtPercentage: 50,
      netEmployeePay: 500,
    });
  });

  it('nunca descuenta mas que el saldo de la deuda', async () => {
    const { servicio, abonos } = armar([deuda('d1', 200, 50)]);

    const corte = await servicio.confirmWeeklySettlement(
      { ...PERIODO, porcentajeADeuda: 100 } as never,
      ADMIN,
    );

    // Saldo de 150: aunque el 100 % serian 1000, solo se descuentan 150.
    expect(abonos.map((a) => a.amount)).toEqual([150]);
    expect(corte).toMatchObject({ debtOffset: 150, netEmployeePay: 850 });
  });

  it('marca como pagada la deuda que queda saldada', async () => {
    const { servicio, deudasGuardadas } = armar([deuda('d1', 300)]);
    await servicio.confirmWeeklySettlement(
      { ...PERIODO, porcentajeADeuda: 100 } as never,
      ADMIN,
    );
    expect(deudasGuardadas).toHaveLength(1);
    expect(deudasGuardadas[0]).toMatchObject({ id: 'd1', status: 'paid' });
  });

  it('sin porcentaje no toca la deuda y entrega todo', async () => {
    const { servicio, abonos } = armar([deuda('d1', 300)]);
    const corte = await servicio.confirmWeeklySettlement(
      PERIODO as never,
      ADMIN,
    );
    expect(abonos).toHaveLength(0);
    expect(corte).toMatchObject({
      debtOffset: 0,
      debtPercentage: 0,
      netEmployeePay: 1000,
    });
  });

  it('sin deudas, el porcentaje no descuenta nada', async () => {
    const { servicio, abonos } = armar([]);
    const corte = await servicio.confirmWeeklySettlement(
      { ...PERIODO, porcentajeADeuda: 40 } as never,
      ADMIN,
    );
    expect(abonos).toHaveLength(0);
    expect(corte).toMatchObject({ debtOffset: 0, netEmployeePay: 1000 });
  });

  it('un porcentaje que no cae en centavos enteros se trunca hacia abajo', async () => {
    const { servicio } = armar([deuda('d1', 5000)]);
    // 33 % de 1000 son 330, exacto; con 1/3 de centavo no puede haber residuo.
    const corte = await servicio.confirmWeeklySettlement(
      { ...PERIODO, porcentajeADeuda: 33 } as never,
      ADMIN,
    );
    expect(corte).toMatchObject({ debtOffset: 330, netEmployeePay: 670 });
  });
});

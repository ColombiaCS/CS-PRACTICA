import { LiquidationsService } from './liquidations.service';
import { EmployeeWeeklySettlement } from './entities/employee-weekly-settlement.entity';
import { LiquidationDebt } from './entities/liquidation-debt.entity';
import { LiquidationPayment } from './entities/liquidation-payment.entity';

/*
 * Deshacer la liquidacion semanal tiene que devolver cada deuda a su estado y
 * saldo anteriores. El `UPDATE ... RETURNING` crudo anterior no lo hacia: en
 * un UPDATE TypeORM devuelve `[filas, afectadas]`, el `debt_id` salia
 * `undefined` y las deudas se quedaban en `paid` con saldo pendiente.
 */

const ADMIN = { id: 'admin-1', rol: 'admin' } as never;
const EMPLEADA = '11111111-1111-4111-8111-111111111111';
const PERIODO = {
  startDate: new Date('2026-11-16T06:00:00Z'),
  endDate: new Date('2026-11-23T05:59:59Z'),
  employeeId: EMPLEADA,
};

function armar(abonos: Array<Record<string, unknown>>, deudas: unknown[]) {
  const guardadosAbonos: Array<Array<Record<string, unknown>>> = [];
  const guardadasDeudas: Array<Array<Record<string, unknown>>> = [];
  const borradas: unknown[] = [];
  const repos = new Map<unknown, unknown>([
    [
      LiquidationPayment,
      {
        // La primera lectura trae los abonos del corte; la segunda, los que le
        // quedan vivos a cada deuda una vez anulados los del corte.
        find: jest
          .fn()
          .mockResolvedValueOnce(abonos.filter((abono) => abono.settlementId))
          .mockImplementation(() =>
            Promise.resolve(abonos.filter((abono) => !abono.deletedAt)),
          ),
        save: jest.fn((datos: Array<Record<string, unknown>>) => {
          guardadosAbonos.push(datos);
          return Promise.resolve(datos);
        }),
      },
    ],
    [
      LiquidationDebt,
      {
        find: jest.fn().mockResolvedValue(deudas),
        // El estado se escribe con un UPDATE y no con `save`: guardar la
        // entidad con sus abonos cargados los sincronizaba y borraba los nuevos.
        update: jest.fn(
          (criterio: { id: string }, cambios: Record<string, unknown>) => {
            guardadasDeudas.push([{ id: criterio.id, ...cambios }]);
            return Promise.resolve();
          },
        ),
      },
    ],
    [
      EmployeeWeeklySettlement,
      {
        delete: jest.fn((criterio: unknown) => {
          borradas.push(criterio);
          return Promise.resolve();
        }),
      },
    ],
  ]);
  const manager = {
    getRepository: (entidad: unknown) => repos.get(entidad),
    query: jest.fn(),
  };
  const servicio = Object.create(LiquidationsService.prototype) as never as {
    undoWeeklySettlement: LiquidationsService['undoWeeklySettlement'];
  };
  Object.assign(servicio, {
    validatePeriod: jest.fn(),
    assertEmployeeAccess: jest.fn().mockResolvedValue(undefined),
    auditWithManager: jest.fn().mockResolvedValue(undefined),
    weeklySettlements: {
      findOneBy: jest.fn().mockResolvedValue({
        id: 'corte-1',
        employeeId: EMPLEADA,
        cashOffset: 0,
      }),
    },
    dataSource: {
      transaction: jest.fn((trabajo: (m: typeof manager) => unknown) =>
        trabajo(manager),
      ),
    },
  });
  return { servicio, guardadosAbonos, guardadasDeudas, borradas };
}

describe('LiquidationsService.undoWeeklySettlement con deuda', () => {
  it('anula los abonos del corte y reabre la deuda con su saldo', async () => {
    const abono = {
      id: 'a1',
      debtId: 'd1',
      amount: 300,
      settlementId: 'corte-1',
      deletedAt: null as Date | null,
    };
    const deuda = {
      id: 'd1',
      amount: 300,
      status: 'paid',
      payments: [] as unknown[],
      updatedAt: null as Date | null,
    };
    const { servicio, guardadosAbonos, guardadasDeudas, borradas } = armar(
      [abono],
      [deuda],
    );

    await servicio.undoWeeklySettlement(
      PERIODO as never,
      ADMIN,
      'Se deshace por una prueba',
    );

    expect(guardadosAbonos[0][0].deletedAt).toBeInstanceOf(Date);
    expect(guardadasDeudas[0][0]).toMatchObject({
      id: 'd1',
      status: 'pending',
    });
    expect(borradas).toEqual([{ id: 'corte-1' }]);
  });

  it('deja saldada la deuda que sigue cubierta por otros abonos', async () => {
    const delCorte = {
      id: 'a1',
      debtId: 'd1',
      amount: 100,
      settlementId: 'corte-1',
      deletedAt: null as Date | null,
    };
    const manual = {
      id: 'a2',
      debtId: 'd1',
      amount: 300,
      settlementId: null,
      deletedAt: null as Date | null,
    };
    const deuda = {
      id: 'd1',
      amount: 300,
      status: 'paid',
      payments: [] as unknown[],
      updatedAt: null as Date | null,
    };
    const { servicio, guardadasDeudas } = armar([delCorte, manual], [deuda]);

    await servicio.undoWeeklySettlement(
      PERIODO as never,
      ADMIN,
      'Se deshace por una prueba',
    );

    expect(guardadasDeudas[0][0].status).toBe('paid');
  });
});

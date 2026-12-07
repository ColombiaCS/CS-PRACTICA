import { ConflictException } from '@nestjs/common';
import { LiquidationsService } from './liquidations.service';
import { LiquidationDebt } from './entities/liquidation-debt.entity';

/*
 * Un abono o una deuda con descuentos de una liquidacion semanal confirmada no
 * se borran a mano: el corte guardo "se le descontaron X" y la empleada cobro
 * neto de ello. Borrarlos dejaba la deuda reabierta con el corte diciendo que
 * ya se descontó. Se corrige deshaciendo la liquidacion de la semana.
 */

const ADMIN = { id: 'admin-1', rol: 'admin' } as never;
const EMPLEADA = '11111111-1111-4111-8111-111111111111';
const MOTIVO = 'Se borra por una prueba del flujo';

function armar(abonos: Array<Record<string, unknown>>) {
  const deuda = {
    id: 'deuda-1',
    employeeId: EMPLEADA,
    amount: 1000,
    status: 'paid',
    deletedAt: null as Date | null,
    payments: undefined as unknown,
  };
  const deudas = {
    findOne: jest.fn().mockResolvedValue(deuda),
    save: jest.fn((d: unknown) => Promise.resolve(d)),
    update: jest.fn().mockResolvedValue(undefined),
  };
  const pagos = {
    find: jest.fn().mockResolvedValue(abonos),
    save: jest.fn((d: unknown) => Promise.resolve(d)),
  };
  const manager = {
    getRepository: (entidad: unknown) =>
      entidad === LiquidationDebt ? deudas : pagos,
  };
  const servicio = Object.create(LiquidationsService.prototype) as never as {
    deletePayment: LiquidationsService['deletePayment'];
    deleteDebt: LiquidationsService['deleteDebt'];
  };
  const auditWithManager = jest.fn().mockResolvedValue(undefined);
  Object.assign(servicio, {
    assertEmployeeAccess: jest.fn().mockResolvedValue(undefined),
    auditWithManager,
    dataSource: {
      transaction: jest.fn((trabajo: (m: unknown) => unknown) =>
        trabajo(manager),
      ),
    },
  });
  return { servicio, deudas, pagos, auditWithManager };
}

describe('Borrar abonos y deudas con descuentos de un corte', () => {
  it('deletePayment responde 409 si el abono salio de una liquidacion semanal', async () => {
    const { servicio, pagos } = armar([
      {
        id: 'a1',
        debtId: 'deuda-1',
        amount: 400,
        deletedAt: null,
        settlementId: 'corte-1',
      },
    ]);

    await expect(
      servicio.deletePayment(EMPLEADA, 'deuda-1', 'a1', MOTIVO, ADMIN),
    ).rejects.toThrow(ConflictException);
    await expect(
      servicio.deletePayment(EMPLEADA, 'deuda-1', 'a1', MOTIVO, ADMIN),
    ).rejects.toThrow('deshaz la liquidación de la semana');
    expect(pagos.save).not.toHaveBeenCalled();
  });

  it('deletePayment borra un abono manual y guarda el motivo en el asiento', async () => {
    const { servicio, pagos, auditWithManager } = armar([
      {
        id: 'a1',
        debtId: 'deuda-1',
        amount: 400,
        deletedAt: null,
        settlementId: null,
      },
    ]);

    await servicio.deletePayment(EMPLEADA, 'deuda-1', 'a1', MOTIVO, ADMIN);

    expect(pagos.save).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'a1', deletedAt: expect.any(Date) }),
    );
    expect(auditWithManager).toHaveBeenCalledWith(
      expect.anything(),
      'payment',
      'a1',
      'deleted',
      'admin-1',
      expect.anything(),
      null,
      MOTIVO,
    );
  });

  it('deleteDebt responde 409 si la deuda tiene un descuento de corte vivo', async () => {
    const { servicio, deudas } = armar([
      {
        id: 'a1',
        debtId: 'deuda-1',
        amount: 400,
        deletedAt: null,
        settlementId: 'corte-1',
      },
    ]);

    await expect(
      servicio.deleteDebt(EMPLEADA, 'deuda-1', MOTIVO, ADMIN),
    ).rejects.toThrow(ConflictException);
    expect(deudas.save).not.toHaveBeenCalled();
  });

  it('deleteDebt ignora los descuentos de corte ya anulados y borra la deuda', async () => {
    const { servicio, deudas } = armar([
      {
        id: 'a1',
        debtId: 'deuda-1',
        amount: 400,
        deletedAt: new Date(),
        settlementId: 'corte-1',
      },
    ]);

    await servicio.deleteDebt(EMPLEADA, 'deuda-1', MOTIVO, ADMIN);

    expect(deudas.save).toHaveBeenCalledWith(
      expect.objectContaining({ deletedAt: expect.any(Date) }),
    );
  });
});

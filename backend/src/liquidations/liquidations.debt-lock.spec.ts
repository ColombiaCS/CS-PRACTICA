import { NotFoundException } from '@nestjs/common';
import { LiquidationsService } from './liquidations.service';
import { LiquidationDebt } from './entities/liquidation-debt.entity';

/*
 * Abonar y deshacer una deuda. PostgreSQL rechaza FOR UPDATE sobre el lado
 * nulable de un outer join, asi que la deuda se bloquea sin `relations` y los
 * abonos se leen en una consulta aparte.
 */

const ADMIN = { id: 'admin-1', rol: 'admin' } as never;
const EMPLEADA = '11111111-1111-4111-8111-111111111111';

function armar(abonos: Array<Record<string, unknown>>) {
  const deuda = {
    id: 'deuda-1',
    employeeId: EMPLEADA,
    amount: 1000,
    status: 'pending',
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
    create: jest.fn((d: Record<string, unknown>) => d),
    save: jest.fn((d: Record<string, unknown>) =>
      Promise.resolve({ id: 'abono-nuevo', ...d }),
    ),
  };
  const manager = {
    getRepository: (entidad: unknown) =>
      entidad === LiquidationDebt ? deudas : pagos,
  };
  const servicio = Object.create(LiquidationsService.prototype) as never as {
    addPayment: LiquidationsService['addPayment'];
    deletePayment: LiquidationsService['deletePayment'];
    deleteDebt: LiquidationsService['deleteDebt'];
  };
  Object.assign(servicio, {
    assertEmployeeAccess: jest.fn().mockResolvedValue(undefined),
    auditWithManager: jest.fn().mockResolvedValue(undefined),
    dataSource: {
      transaction: jest.fn((trabajo: (m: unknown) => unknown) =>
        trabajo(manager),
      ),
    },
  });
  return { servicio, deudas, pagos, deuda };
}

function opcionesDelBloqueo(findOne: jest.Mock) {
  return findOne.mock.calls[0][0] as Record<string, unknown>;
}

describe('Deudas de liquidacion: bloqueo sin outer join', () => {
  it('addPayment bloquea la deuda sin relations y lee los abonos aparte', async () => {
    const { servicio, deudas, pagos } = armar([
      { id: 'a1', debtId: 'deuda-1', amount: 400, deletedAt: null },
    ]);

    const resultado = await servicio.addPayment(
      EMPLEADA,
      'deuda-1',
      { amount: 600 } as never,
      ADMIN,
    );

    const opciones = opcionesDelBloqueo(deudas.findOne);
    expect(opciones.lock).toEqual({ mode: 'pessimistic_write' });
    expect(opciones).not.toHaveProperty('relations');
    expect(pagos.find).toHaveBeenCalledTimes(1);
    expect(resultado.status).toBe('paid');
  });

  it('addPayment rechaza un abono que supera el saldo calculado con los abonos aparte', async () => {
    const { servicio } = armar([
      { id: 'a1', debtId: 'deuda-1', amount: 900, deletedAt: null },
    ]);

    await expect(
      servicio.addPayment(EMPLEADA, 'deuda-1', { amount: 200 } as never, ADMIN),
    ).rejects.toThrow('El abono supera el saldo pendiente');
  });

  it('deletePayment encuentra el abono y vuelve la deuda a pendiente', async () => {
    const { servicio, deudas, pagos, deuda } = armar([
      { id: 'a1', debtId: 'deuda-1', amount: 1000, deletedAt: null },
    ]);
    deuda.status = 'paid';

    const resultado = await servicio.deletePayment(
      EMPLEADA,
      'deuda-1',
      'a1',
      'Se borra por una prueba del flujo',
      ADMIN,
    );

    expect(opcionesDelBloqueo(deudas.findOne)).not.toHaveProperty('relations');
    expect(pagos.save).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'a1', deletedAt: expect.any(Date) }),
    );
    expect(resultado.status).toBe('pending');
  });

  it('deleteDebt bloquea sin relations y responde 404 si la deuda no existe', async () => {
    const { servicio, deudas } = armar([]);
    deudas.findOne.mockResolvedValue(null);

    await expect(
      servicio.deleteDebt(EMPLEADA, 'nada', 'Se borra por una prueba', ADMIN),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(opcionesDelBloqueo(deudas.findOne)).not.toHaveProperty('relations');
  });
});

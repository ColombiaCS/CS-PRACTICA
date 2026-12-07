import { BadRequestException, ConflictException } from '@nestjs/common';
import { LiquidationsService } from './liquidations.service';
import { LiquidationDebt } from './entities/liquidation-debt.entity';

/*
 * Corregir una deuda: el importe nunca baja de lo ya abonado y el estado se
 * recalcula con los abonos vivos.
 */

const ADMIN = { id: 'admin-1', rol: 'admin' } as never;
const EMPLEADA = '11111111-1111-4111-8111-111111111111';
const MOTIVO = 'Se corrigio el importe capturado';

function armar(abonos: Array<Record<string, unknown>>, amount = 1000) {
  const deuda = {
    id: 'deuda-1',
    employeeId: EMPLEADA,
    amount,
    description: 'Adelanto',
    status: 'pending',
    deletedAt: null as Date | null,
    payments: undefined as unknown,
  };
  const deudas = {
    findOne: jest.fn().mockResolvedValue(deuda),
    update: jest.fn().mockResolvedValue(undefined),
  };
  const pagos = { find: jest.fn().mockResolvedValue(abonos) };
  const manager = {
    getRepository: (entidad: unknown) =>
      entidad === LiquidationDebt ? deudas : pagos,
  };
  const servicio = Object.create(LiquidationsService.prototype) as never as {
    updateDebt: LiquidationsService['updateDebt'];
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
  return { servicio, deudas, auditWithManager };
}

describe('LiquidationsService.updateDebt', () => {
  it('rechaza un importe menor que lo ya abonado', async () => {
    const { servicio, deudas } = armar([
      { id: 'a1', debtId: 'deuda-1', amount: 600, deletedAt: null },
    ]);

    await expect(
      servicio.updateDebt(
        EMPLEADA,
        'deuda-1',
        { amount: 500, reason: MOTIVO },
        ADMIN,
      ),
    ).rejects.toThrow(ConflictException);
    expect(deudas.update).not.toHaveBeenCalled();
  });

  it('un importe igual a lo abonado la salda', async () => {
    const { servicio, deudas } = armar([
      { id: 'a1', debtId: 'deuda-1', amount: 600, deletedAt: null },
    ]);

    const resultado = await servicio.updateDebt(
      EMPLEADA,
      'deuda-1',
      { amount: 600, reason: MOTIVO },
      ADMIN,
    );

    expect(resultado.status).toBe('paid');
    expect(deudas.update).toHaveBeenCalledWith(
      { id: 'deuda-1' },
      expect.objectContaining({ status: 'paid' }),
    );
  });

  it('subir el importe de una deuda saldada la reabre, y el asiento lleva el motivo', async () => {
    const { servicio, auditWithManager } = armar(
      [{ id: 'a1', debtId: 'deuda-1', amount: 1000, deletedAt: null }],
      1000,
    );

    const resultado = await servicio.updateDebt(
      EMPLEADA,
      'deuda-1',
      { amount: 1500, description: '  Adelanto y prestamo ', reason: MOTIVO },
      ADMIN,
    );

    expect(resultado.status).toBe('pending');
    expect(resultado.remainingAmount).toBe(500);
    expect(resultado.description).toBe('Adelanto y prestamo');
    expect(auditWithManager).toHaveBeenCalledWith(
      expect.anything(),
      'debt',
      'deuda-1',
      'updated',
      'admin-1',
      expect.objectContaining({ amount: 1000 }),
      expect.objectContaining({ amount: 1500 }),
      MOTIVO,
    );
  });

  it('exige corregir algo', async () => {
    const { servicio } = armar([]);

    await expect(
      servicio.updateDebt(EMPLEADA, 'deuda-1', { reason: MOTIVO }, ADMIN),
    ).rejects.toThrow(BadRequestException);
  });
});

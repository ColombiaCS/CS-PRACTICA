import { asentar } from './asiento';
import { LiquidationAudit } from './entities/liquidation-audit.entity';

describe('asentar', () => {
  it('escribe el asiento con el manager de la transaccion y recorta el motivo', async () => {
    const guardado: Array<Record<string, unknown>> = [];
    const manager = {
      getRepository: (entidad: unknown) => {
        expect(entidad).toBe(LiquidationAudit);
        return {
          create: (valor: Record<string, unknown>) => valor,
          save: (valor: Record<string, unknown>) => {
            guardado.push(valor);
            return Promise.resolve(valor);
          },
        };
      },
    };

    await asentar(manager as never, {
      entityType: 'driver_settlement',
      entityId: 'corte-1',
      action: 'reverted',
      actorUserId: 'admin-1',
      antes: { status: 'paid' },
      despues: { status: 'pending' },
      motivo: '  Faltaba un viaje  ',
    });

    expect(guardado[0]).toEqual({
      entityType: 'driver_settlement',
      entityId: 'corte-1',
      action: 'reverted',
      actorUserId: 'admin-1',
      beforeValue: { status: 'paid' },
      afterValue: { status: 'pending' },
      motivo: 'Faltaba un viaje',
    });
  });

  it('sin motivo guarda null', async () => {
    const guardado: Array<Record<string, unknown>> = [];
    const manager = {
      getRepository: () => ({
        create: (valor: Record<string, unknown>) => valor,
        save: (valor: Record<string, unknown>) => {
          guardado.push(valor);
          return Promise.resolve(valor);
        },
      }),
    };

    await asentar(manager as never, {
      entityType: 'debt',
      entityId: 'd-1',
      action: 'created',
      actorUserId: 'admin-1',
      antes: null,
      despues: { amount: 1 },
    });

    expect(guardado[0].motivo).toBeNull();
  });
});

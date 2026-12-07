import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { LiquidationAudit } from '../liquidations/entities/liquidation-audit.entity';
import { DriverAdjustment } from './entities/driver-adjustment.entity';
import { SettlementsService } from './settlements.service';

/*
 * Ajustes manuales al pago de un chofer: un importe con signo y un motivo que
 * el corte suma. Los positivos siempre; los negativos como las multas, solo
 * mientras quepan en lo ganado. Revocar una multa ya descontada la devuelve
 * como un ajuste a su favor.
 */

const ADMIN = { id: 'admin-1', rol: 'admin' } as never;
const JEFE = { id: 'jefe-1', rol: 'jefe' } as never;
const CHOFER = '22222222-2222-4222-8222-222222222222';
const MOTIVO = 'Bono por completar la semana sin faltas';

function armar() {
  const guardados: Array<Record<string, unknown>> = [];
  const asientos: Array<Record<string, unknown>> = [];
  const repoAjustes = {
    create: (valor: Record<string, unknown>) => valor,
    save: jest.fn((valor: Record<string, unknown>) => {
      guardados.push(valor);
      return Promise.resolve({
        id: 'ajuste-1',
        occurredAt: new Date('2026-11-25T18:00:00Z'),
        ...valor,
      });
    }),
    findOneBy: jest.fn().mockResolvedValue(null),
  };
  const manager = {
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
      if (entidad === DriverAdjustment) return repoAjustes;
      throw new Error('Repositorio inesperado');
    },
  };
  const driverSettlements = {
    findOneBy: jest.fn().mockResolvedValue(null),
    save: jest.fn((valor: unknown) => Promise.resolve(valor)),
  };
  const servicio = Object.create(
    SettlementsService.prototype,
  ) as SettlementsService;
  const recalcular = jest.fn().mockResolvedValue(undefined);
  Object.assign(servicio, {
    dataSource: {
      manager,
      transaction: (trabajo: (m: unknown) => unknown) => trabajo(manager),
      query: jest.fn(),
    },
    drivers: { findOneBy: jest.fn().mockResolvedValue({ id: CHOFER }) },
    driverSettlements,
    recalcularCorteAbierto: recalcular,
  });
  return { servicio, guardados, asientos, recalcular, repoAjustes };
}

describe('SettlementsService.createDriverAdjustment', () => {
  it('guarda el ajuste con signo, lo asienta con su motivo y recalcula el corte abierto', async () => {
    const { servicio, guardados, asientos, recalcular } = armar();

    await servicio.createDriverAdjustment(
      CHOFER,
      { amount: -150.25, reason: MOTIVO },
      ADMIN,
    );

    expect(guardados[0]).toMatchObject({
      driverId: CHOFER,
      amount: -150.25,
      reason: MOTIVO,
      createdByUserId: 'admin-1',
    });
    expect(asientos[0]).toMatchObject({
      entityType: 'driver_adjustment',
      action: 'created',
      motivo: MOTIVO,
    });
    expect(recalcular).toHaveBeenCalledWith(CHOFER, expect.any(Date));
  });

  it('rechaza un ajuste de cero', async () => {
    const { servicio } = armar();

    await expect(
      servicio.createDriverAdjustment(
        CHOFER,
        { amount: 0, reason: MOTIVO },
        ADMIN,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('solo un admin ajusta el pago de un chofer', async () => {
    const { servicio, guardados } = armar();

    await expect(
      servicio.createDriverAdjustment(
        CHOFER,
        { amount: 50, reason: MOTIVO },
        JEFE,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(guardados).toHaveLength(0);
  });
});

describe('SettlementsService corte del chofer con ajustes', () => {
  // Acceso privado: es la unica cuenta de lo que se le paga a un chofer.
  type ConCorte = {
    corteDelChofer: (
      manager: unknown,
      driverId: string,
      weekStart: string,
      weekEnd: string,
      bloquear?: boolean,
    ) => Promise<{
      total: number;
      ajustes: Array<{ id: string; amount: number }>;
      multas: Array<{ id: string }>;
    }>;
  };

  function armarCorte(viajes: number[], multas: number[], ajustes: number[]) {
    const manager = {
      getRepository: () => ({
        createQueryBuilder: () => {
          const consulta: Record<string, unknown> = {};
          for (const metodo of ['where', 'andWhere', 'setLock']) {
            consulta[metodo] = () => consulta;
          }
          consulta.getMany = () =>
            Promise.resolve(
              viajes.map((pago, i) => ({ id: `v${i}`, driverPayout: pago })),
            );
          return consulta;
        },
      }),
      query: jest.fn((sql: string) =>
        Promise.resolve(
          sql.includes('driver_adjustments')
            ? ajustes.map((monto, i) => ({
                id: `a${i}`,
                amount: monto.toFixed(2),
              }))
            : multas.map((monto, i) => ({
                id: `m${i}`,
                fine_amount: monto.toFixed(2),
              })),
        ),
      ),
    };
    const servicio = Object.create(
      SettlementsService.prototype,
    ) as unknown as ConCorte;
    return { servicio, manager };
  }

  it('suma los ajustes a favor siempre y descuenta los de en contra si caben', async () => {
    const { servicio, manager } = armarCorte([400, 600], [100], [250, -300]);

    const corte = await servicio.corteDelChofer(
      manager,
      CHOFER,
      '2026-11-23',
      '2026-11-29',
    );

    // 1000 + 250 - 100 (multa) - 300 (ajuste en contra)
    expect(corte.total).toBe(850);
    expect(corte.ajustes.map((a) => a.id)).toEqual(['a0', 'a1']);
  });

  it('un ajuste en contra que no cabe espera al corte siguiente', async () => {
    const { servicio, manager } = armarCorte([200], [], [-500]);

    const corte = await servicio.corteDelChofer(
      manager,
      CHOFER,
      '2026-11-23',
      '2026-11-29',
    );

    expect(corte.total).toBe(200);
    expect(corte.ajustes).toHaveLength(0);
  });

  it('un ajuste a favor paga aunque no haya viajes esa semana', async () => {
    const { servicio, manager } = armarCorte([], [], [120.5]);

    const corte = await servicio.corteDelChofer(
      manager,
      CHOFER,
      '2026-11-23',
      '2026-11-29',
    );

    expect(corte.total).toBe(120.5);
  });
});

describe('SettlementsService.devolverMultaRevocada', () => {
  function armarRevocacion(fila: Record<string, unknown> | undefined) {
    const base = armar();
    (
      base.servicio as unknown as { dataSource: { query: jest.Mock } }
    ).dataSource.query = jest.fn().mockResolvedValue(fila ? [fila] : []);
    return base;
  }

  it('si un corte pagado ya la descontó, anota un ajuste a favor enlazado a la multa', async () => {
    const { servicio, guardados, asientos, recalcular } = armarRevocacion({
      subject_id: CHOFER,
      fine_amount: '200.00',
      driver_settlement_id: 'corte-1',
    });

    await servicio.devolverMultaRevocada('multa-1', 'admin-1', 'Fue un error');

    expect(guardados[0]).toMatchObject({
      driverId: CHOFER,
      amount: 200,
      sanctionId: 'multa-1',
    });
    expect(String(guardados[0].reason)).toContain('Fue un error');
    expect(asientos[0]).toMatchObject({ entityType: 'driver_adjustment' });
    expect(recalcular).toHaveBeenCalled();
  });

  it('no la devuelve dos veces', async () => {
    const { servicio, guardados, repoAjustes } = armarRevocacion({
      subject_id: CHOFER,
      fine_amount: '200.00',
      driver_settlement_id: 'corte-1',
    });
    repoAjustes.findOneBy.mockResolvedValue({ id: 'ya-devuelta' });

    await servicio.devolverMultaRevocada('multa-1', 'admin-1', 'Fue un error');

    expect(guardados).toHaveLength(0);
  });

  it('si la multa aun no se habia descontado no hay nada que devolver', async () => {
    const { servicio, guardados } = armarRevocacion({
      subject_id: CHOFER,
      fine_amount: '200.00',
      driver_settlement_id: null,
    });

    await servicio.devolverMultaRevocada('multa-1', 'admin-1', 'Fue un error');

    expect(guardados).toHaveLength(0);
  });
});

describe('SettlementsService.recalcularCorteAbiertoDe', () => {
  it('recalcula el corte abierto del chofer en la fecha dada, sin viaje de por medio', async () => {
    const { servicio, recalcular } = armar();
    const momento = new Date('2026-12-02T10:00:00Z');

    await servicio.recalcularCorteAbiertoDe(CHOFER, momento);

    expect(recalcular).toHaveBeenCalledWith(CHOFER, momento);
  });
});

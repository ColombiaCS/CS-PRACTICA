import { corteDeChoferes, filaDeChofer } from './driver-overview';
import { SettlementsService } from './settlements.service';

const reporte = (
  id: string,
  name: string,
  viajes: Array<['ida' | 'regreso', number]>,
  extra: {
    finesTotal?: number;
    totalPay?: number;
    status?: 'preview' | 'pending' | 'paid';
  } = {},
) => ({
  driver: { id, name },
  trips: viajes.map(([tipo, driverPayout]) => ({ tipo, driverPayout })),
  finesTotal: extra.finesTotal ?? 0,
  weeklySettlement: {
    status: extra.status ?? ('preview' as const),
    totalPay:
      extra.totalPay ?? viajes.reduce((suma, [, importe]) => suma + importe, 0),
    confirmedAt: null,
  },
});

describe('Corte de choferes agregado por chofer', () => {
  it('separa los viajes de ida y de regreso con su importe', () => {
    const fila = filaDeChofer(
      reporte('c1', 'Jorge', [
        ['ida', 210],
        ['ida', 210],
        ['regreso', 240],
      ]),
    );

    expect(fila.outboundCount).toBe(2);
    expect(fila.outboundAmount).toBe(420);
    expect(fila.returnCount).toBe(1);
    expect(fila.returnAmount).toBe(240);
    expect(fila.tripsCount).toBe(3);
    expect(fila.totalPay).toBe(660);
  });

  it('suma importes con decimales sin error de flotante', () => {
    const fila = filaDeChofer(
      reporte('c1', 'Jorge', [
        ['ida', 0.1],
        ['ida', 0.2],
      ]),
    );

    expect(fila.outboundAmount).toBe(0.3);
  });

  it('los totales suman las filas y separan lo que falta por pagar', () => {
    const { drivers, totals } = corteDeChoferes([
      reporte('c1', 'Jorge', [['ida', 200]], { status: 'paid' }),
      reporte('c2', 'Luis', [['regreso', 300]], {
        finesTotal: 50,
        totalPay: 250,
      }),
    ]);

    expect(drivers.map((fila) => fila.driverName)).toEqual(['Luis', 'Jorge']);
    expect(totals.driversCount).toBe(2);
    expect(totals.tripsCount).toBe(2);
    expect(totals.totalPay).toBe(450);
    expect(totals.pendingPay).toBe(250);
    expect(totals.finesTotal).toBe(50);
    expect(totals.paidCount).toBe(1);
  });

  it('sin choferes activos devuelve ceros y lista vacia', () => {
    const { drivers, totals } = corteDeChoferes([]);

    expect(drivers).toEqual([]);
    expect(totals.totalPay).toBe(0);
  });
});

describe('SettlementsService getDriversOverview', () => {
  it('arma una fila por chofer activo con el reporte individual de cada uno', async () => {
    const servicio = Object.create(
      SettlementsService.prototype,
    ) as SettlementsService;
    const interno = servicio as unknown as Record<string, unknown>;
    interno.getActiveDrivers = jest
      .fn()
      .mockResolvedValue([{ id: 'c1', name: 'Jorge' }]);
    const individual = jest
      .fn()
      .mockResolvedValue(reporte('c1', 'Jorge', [['ida', 210]]));
    interno.getDriverReport = individual;

    const resultado = await servicio.getDriversOverview(
      '2026-11-23',
      '2026-11-29',
    );

    expect(individual).toHaveBeenCalledWith('c1', '2026-11-23', '2026-11-29');
    expect(resultado.drivers).toHaveLength(1);
    expect(resultado.totals.totalPay).toBe(210);
  });
});

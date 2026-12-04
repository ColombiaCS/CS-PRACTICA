import { GodEyeService } from './god-eye.service';

/**
 * "Facturado en la semana" del tablero sale de los registros del corte, la
 * misma fuente que el "Generado" de /admin/dinero, y no de sumar servicios.
 */
describe('GodEyeService: ingreso de la semana', () => {
  function armar(registros: Array<Record<string, unknown>>) {
    const consultas: string[] = [];
    const dataSource = {
      query: jest.fn((sql: string) => {
        consultas.push(sql);
        if (sql.includes('active_services')) {
          // Fila de metricas; sin `revenue_week`: ya no sale de aqui.
          return Promise.resolve([{ revenue_today: '120' }]);
        }
        return Promise.resolve([]);
      }),
      getRepository: jest.fn(() => ({
        find: jest.fn().mockResolvedValue(registros),
      })),
    };
    const servicio = new GodEyeService(dataSource as never);
    return { servicio, consultas };
  }

  const registro = (serviceTotal: number, extra = {}) => ({
    serviceTotal,
    paymentMethod: 'efectivo',
    companyPercentage: 40,
    cardAmounts: [],
    cardExtraItems: [],
    excludedFromCut: false,
    cancelled: false,
    isFine: false,
    sourceRole: 'admin',
    ...extra,
  });

  it('suma lo generado de los registros, con extras, transporte y membresia', async () => {
    const { servicio } = armar([
      registro(1000, { extraAmount: 100, customerTransportCharge: 50 }),
      registro(500, { membershipAmount: 200 }),
    ]);

    const { metrics } = await servicio.getOverview();

    expect(metrics.revenueWeek).toBe(1850);
  });

  it('las multas y los cancelados no cuentan como generado', async () => {
    const { servicio } = armar([
      registro(1000),
      registro(900, { cancelled: true }),
      registro(0, { isFine: true, fineAmount: 300 }),
    ]);

    const { metrics } = await servicio.getOverview();

    expect(metrics.revenueWeek).toBe(1000);
  });

  it('ya no suma servicios en SQL para la semana; el dia de hoy se queda', async () => {
    const { servicio, consultas } = armar([registro(1000)]);

    const { metrics } = await servicio.getOverview();

    expect(consultas.join('\n')).not.toContain('revenue_week');
    expect(metrics.revenueToday).toBe(120);
  });
});

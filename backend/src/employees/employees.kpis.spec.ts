import { EmployeesService } from './employees.service';

/*
 * ADM-30: una calificacion perfecta con los bonos de ingresos y disponibilidad
 * sumaba 115 y el panel decia "Puntuacion promedio 115/100".
 */
describe('EmployeesService.getKpis', () => {
  it('nunca pasa de 100 puntos', async () => {
    const servicio = Object.create(
      EmployeesService.prototype,
    ) as EmployeesService & Record<string, unknown>;
    Object.assign(servicio, {
      empleadasRepository: {
        find: jest.fn().mockResolvedValue([
          {
            id: 'e1',
            nombreArtistico: 'Valentina',
            fotoPerfilUrl: null,
            promedioCalificacion: 5,
            totalServiciosValorados: 10,
            disponible: true,
          },
        ]),
      },
      dataSource: {
        query: jest
          .fn()
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([{ empleada_id: 'e1', revenue: '9000' }]),
      },
    });

    const [kpi] = await servicio.getKpis();

    expect(kpi.score).toBe(100);
  });
});

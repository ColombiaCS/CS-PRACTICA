import { SettlementsService } from './settlements.service';
import type { Usuarios } from '../users/entities/user.entity';

/**
 * Caja del jefe: el total que titula la pantalla es el efectivo exigible, el
 * mismo que muestran el portal y la ficha; lo provisional va aparte.
 */
const admin = { id: 'admin-1', rol: 'admin' } as Usuarios;

function armar(filas: Array<Record<string, unknown>>) {
  const service = Object.create(
    SettlementsService.prototype,
  ) as SettlementsService;
  Object.assign(service, {
    obligations: { find: () => Promise.resolve(filas) },
    employees: {
      findBy: () => Promise.resolve([{ id: 'emp-1', nombreArtistico: 'Ana' }]),
    },
  });
  return service;
}

describe('SettlementsService.cashSummary', () => {
  it('el total es lo exigible y lo provisional se informa aparte', async () => {
    const service = armar([
      {
        id: 'o1',
        employeeId: 'emp-1',
        amount: '100.00',
        paidAmount: '0',
        calculationStatus: 'ready',
      },
      {
        id: 'o2',
        employeeId: 'emp-1',
        amount: '1022419.00',
        paidAmount: '0',
        calculationStatus: 'provisional',
      },
      {
        id: 'o3',
        employeeId: 'emp-1',
        amount: '50.00',
        paidAmount: '50.00',
        calculationStatus: 'paid',
      },
    ]);

    const resumen = await service.cashSummary(admin);

    expect(resumen.total).toBe(100);
    expect(resumen.provisionalTotal).toBe(1022419);
    expect(resumen.obligations).toHaveLength(3);
  });

  it('un abono parcial baja el exigible sin tocar lo provisional', async () => {
    const service = armar([
      {
        id: 'o1',
        employeeId: 'emp-1',
        amount: '0.30',
        paidAmount: '0.10',
        calculationStatus: 'ready',
      },
      {
        id: 'o2',
        employeeId: 'emp-1',
        amount: '10.00',
        paidAmount: '0',
        calculationStatus: 'provisional',
      },
    ]);

    const resumen = await service.cashSummary(admin);

    expect(resumen.total).toBe(0.2);
    expect(resumen.provisionalTotal).toBe(10);
  });
});

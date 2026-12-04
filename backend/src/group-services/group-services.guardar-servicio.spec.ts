import { GroupServicesService } from './group-services.service';
import { Servicios } from '../services/entities/service.entity';

/*
 * Total grupal: la entidad cargada al bloquear el servicio queda vieja cuando
 * los triggers recalculan la suma de participantes, y guardarla tal cual
 * devolvia la base vieja a la fila.
 */
function montar(filas: unknown[]) {
  const manager = {
    query: jest.fn().mockResolvedValue(filas),
    save: jest.fn((_e: unknown, v: unknown) => Promise.resolve(v)),
  };
  const instancia = Object.create(
    GroupServicesService.prototype,
  ) as unknown as {
    guardarServicio: (m: unknown, s: Servicios) => Promise<Servicios>;
  };
  return { instancia, manager };
}

describe('GroupServicesService.guardarServicio', () => {
  it('relee los importes vivos antes de guardar y conserva el campo que cambio el flujo', async () => {
    const { instancia, manager } = montar([
      {
        total_base: '27500.00',
        total_extras: '0.00',
        total_final: '27700.00',
        total_paid: '10000.00',
        pending_balance: '17700.00',
      },
    ]);
    const servicio = {
      id: 's1',
      totalBase: 15000,
      totalExtras: 0,
      totalFinal: 15200,
      totalPaid: 0,
      pendingBalance: 0,
      totalTransporte: 200,
      estado: 'en_curso',
    } as unknown as Servicios;

    await instancia.guardarServicio(manager, servicio);

    expect(manager.save).toHaveBeenCalledWith(
      Servicios,
      expect.objectContaining({
        totalBase: 27500,
        totalFinal: 27700,
        totalPaid: 10000,
        pendingBalance: 17700,
        estado: 'en_curso',
        totalTransporte: 200,
      }),
    );
  });

  it('sin fila viva guarda la entidad como esta', async () => {
    const { instancia, manager } = montar([]);
    const servicio = { id: 's1', totalBase: 1 } as unknown as Servicios;

    await instancia.guardarServicio(manager, servicio);

    expect(manager.save).toHaveBeenCalledWith(Servicios, servicio);
  });
});

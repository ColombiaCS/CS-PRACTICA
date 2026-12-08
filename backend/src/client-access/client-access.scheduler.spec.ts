import { DataSource } from 'typeorm';
import { ADVISORY_LOCKS } from '../common/scheduling/advisory-lock';
import { ClientAccessScheduler } from './client-access.scheduler';
import { ClientAccessService } from './client-access.service';

describe('ClientAccessScheduler', () => {
  function crear(lockConseguido: boolean) {
    const query = jest
      .fn()
      .mockResolvedValueOnce([{ locked: lockConseguido }])
      .mockResolvedValue([]);
    const runner = {
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      release: jest.fn().mockResolvedValue(undefined),
    };
    const dataSource = {
      createQueryRunner: () => runner,
    } as unknown as DataSource;
    const purgar = jest.fn().mockResolvedValue(3);
    const servicio = {
      purgarSolicitudesVencidas: purgar,
    } as unknown as ClientAccessService;
    return {
      scheduler: new ClientAccessScheduler(servicio, dataSource),
      purgar,
      query,
    };
  }

  it('purga bajo la clave 811_030 registrada en ADVISORY_LOCKS', async () => {
    const { scheduler, purgar, query } = crear(true);

    await scheduler.runCycle();

    expect(ADVISORY_LOCKS.accesoDeClientes).toBe(811_030);
    expect(query).toHaveBeenCalledWith(
      'SELECT pg_try_advisory_lock($1) AS locked',
      [811_030],
    );
    expect(purgar).toHaveBeenCalledTimes(1);
  });

  it('si otra replica tiene el lock, se salta el turno', async () => {
    const { scheduler, purgar } = crear(false);

    await scheduler.runCycle();

    expect(purgar).not.toHaveBeenCalled();
  });

  it('la clave no se repite con ninguna otra del registro', () => {
    const claves = Object.values(ADVISORY_LOCKS);
    expect(new Set(claves).size).toBe(claves.length);
  });
});

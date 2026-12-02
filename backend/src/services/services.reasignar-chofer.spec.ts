import { ConflictException } from '@nestjs/common';
import { ServicesService } from './services.service';

/*
 * SRV-26: reasignar a un chofer no disponible dejaba el viaje `aceptado` sin
 * pasar por oferta y sin que nadie lo fuera a atender.
 */
function montar(nuevo: Record<string, unknown> | null) {
  const viaje = {
    id: 'viaje-1',
    choferId: 'chofer-viejo',
    estado: 'aceptado',
    chofer: { usuarioId: 'u-viejo' },
    servicio: { id: 'srv-1' },
  };
  const viajesRepository = {
    findOne: jest.fn().mockResolvedValue(viaje),
    update: jest.fn().mockResolvedValue(undefined),
  };
  const choferesRepository = { findOne: jest.fn().mockResolvedValue(nuevo) };
  const servicio = Object.create(ServicesService.prototype) as ServicesService;
  Object.assign(servicio, {
    viajesRepository,
    choferesRepository,
    assertActorCanManageService: jest.fn(),
    avisar: jest.fn().mockResolvedValue(undefined),
  });
  return { servicio, viajesRepository };
}

const ACTOR = { id: 'admin-1', rol: 'admin' } as never;

describe('ServicesService.reasignarChofer', () => {
  it('rechaza a un chofer que no esta disponible y no toca el viaje', async () => {
    const { servicio, viajesRepository } = montar({
      id: 'chofer-nuevo',
      disponible: false,
      usuarioId: 'u-nuevo',
      usuario: { activo: true },
    });

    await expect(
      servicio.reasignarChofer('viaje-1', 'chofer-nuevo', ACTOR, 'motivo'),
    ).rejects.toThrow(ConflictException);
    expect(viajesRepository.update).not.toHaveBeenCalled();
  });

  it('rechaza a un chofer con la cuenta apagada', async () => {
    const { servicio } = montar({
      id: 'chofer-nuevo',
      disponible: true,
      usuarioId: 'u-nuevo',
      usuario: { activo: false },
    });

    await expect(
      servicio.reasignarChofer('viaje-1', 'chofer-nuevo', ACTOR, 'motivo'),
    ).rejects.toThrow(/no está disponible/);
  });

  it('reasigna a un chofer disponible', async () => {
    const { servicio, viajesRepository } = montar({
      id: 'chofer-nuevo',
      disponible: true,
      usuarioId: 'u-nuevo',
      usuario: { activo: true },
    });

    await servicio.reasignarChofer('viaje-1', 'chofer-nuevo', ACTOR, 'motivo');

    expect(viajesRepository.update).toHaveBeenCalledWith(
      'viaje-1',
      expect.objectContaining({ choferId: 'chofer-nuevo', estado: 'aceptado' }),
    );
  });
});

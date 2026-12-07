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
    // `liberarChoferesDe` busca otros viajes abiertos del chofer anterior.
    find: jest.fn().mockResolvedValue([]),
  };
  const choferesRepository = {
    findOne: jest.fn().mockResolvedValue(nuevo),
    update: jest.fn().mockResolvedValue(undefined),
  };
  const realtimeEventsService = { emitToDriver: jest.fn() };
  const clearDispatchTimeout = jest.fn();
  const servicio = Object.create(ServicesService.prototype) as ServicesService;
  Object.assign(servicio, {
    viajesRepository,
    choferesRepository,
    realtimeEventsService,
    clearDispatchTimeout,
    assertActorCanManageService: jest.fn(),
    avisar: jest.fn().mockResolvedValue(undefined),
  });
  return {
    servicio,
    viajesRepository,
    choferesRepository,
    realtimeEventsService,
    clearDispatchTimeout,
    viaje,
  };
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
      expect.objectContaining({
        choferId: 'chofer-nuevo',
        estado: 'aceptado',
        ofertaExpiraEn: null,
      }),
    );
  });

  it('deja ocupado al nuevo y libera al anterior si no le queda otro viaje', async () => {
    const { servicio, choferesRepository } = montar({
      id: 'chofer-nuevo',
      disponible: true,
      usuarioId: 'u-nuevo',
      usuario: { activo: true },
    });

    await servicio.reasignarChofer('viaje-1', 'chofer-nuevo', ACTOR, 'motivo');

    expect(choferesRepository.update).toHaveBeenCalledWith('chofer-nuevo', {
      disponible: false,
    });
    expect(choferesRepository.update).toHaveBeenCalledWith(
      { id: expect.anything() },
      { disponible: true },
    );
  });

  it('el anterior sigue ocupado si conserva otro viaje abierto', async () => {
    const { servicio, viajesRepository, choferesRepository } = montar({
      id: 'chofer-nuevo',
      disponible: true,
      usuarioId: 'u-nuevo',
      usuario: { activo: true },
    });
    viajesRepository.find.mockResolvedValue([
      { id: 'otro', choferId: 'chofer-viejo' },
    ]);

    await servicio.reasignarChofer('viaje-1', 'chofer-nuevo', ACTOR, 'motivo');

    expect(choferesRepository.update).not.toHaveBeenCalledWith(
      { id: expect.anything() },
      { disponible: true },
    );
  });

  it('si el viaje venia ofertado apaga el temporizador y libera la tarjeta del anterior', async () => {
    const { servicio, viaje, realtimeEventsService, clearDispatchTimeout } =
      montar({
        id: 'chofer-nuevo',
        disponible: true,
        usuarioId: 'u-nuevo',
        usuario: { activo: true },
      });
    viaje.estado = 'notificado';

    await servicio.reasignarChofer('viaje-1', 'chofer-nuevo', ACTOR, 'motivo');

    expect(clearDispatchTimeout).toHaveBeenCalledWith('viaje-1');
    expect(realtimeEventsService.emitToDriver).toHaveBeenCalledWith(
      'chofer-viejo',
      { type: 'trip_offer_released', data: { tripId: 'viaje-1' } },
    );
  });
});

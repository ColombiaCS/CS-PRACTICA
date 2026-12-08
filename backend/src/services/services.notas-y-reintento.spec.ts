import { ConflictException, NotFoundException } from '@nestjs/common';
import { ServicesService } from './services.service';
import {
  REPARTO_MAX_INTENTOS,
  repartoAgotado,
} from '../trips/reparto.constants';
import type { Usuarios } from '../users/entities/user.entity';

const JEFE = { id: 'jefe-1', rol: 'jefe' } as Usuarios;
const OTRO_JEFE = { id: 'jefe-2', rol: 'jefe' } as Usuarios;
const ADMIN = { id: 'admin-1', rol: 'admin' } as Usuarios;

function crear() {
  const serviciosRepository = { findOne: jest.fn() };
  const viajesRepository = { findOne: jest.fn(), update: jest.fn() };
  const service = Object.create(ServicesService.prototype) as ServicesService;
  Object.assign(service, { serviciosRepository, viajesRepository });
  const despachar = jest
    .spyOn(service, 'dispatchViaje')
    .mockResolvedValue(undefined);
  return { service, serviciosRepository, viajesRepository, despachar };
}

describe('ServicesService.findNotesForActor', () => {
  const servicio = {
    id: 's1',
    jefeId: 'jefe-1',
    notas: 'x'.repeat(100_000),
    notasJefe: 'interna',
    empleada: { jefeId: 'jefe-1', jefeSecundarioId: null },
  };

  it('devuelve el texto completo de ambas notas a quien gestiona el servicio', async () => {
    const { service, serviciosRepository } = crear();
    serviciosRepository.findOne.mockResolvedValue(servicio);

    const notas = await service.findNotesForActor('s1', JEFE);

    expect(notas.notas).toHaveLength(100_000);
    expect(notas.notasJefe).toBe('interna');
  });

  it('el admin ve cualquier servicio', async () => {
    const { service, serviciosRepository } = crear();
    serviciosRepository.findOne.mockResolvedValue(servicio);

    await expect(service.findNotesForActor('s1', ADMIN)).resolves.toBeDefined();
  });

  it('niega a un jefe ajeno al servicio', async () => {
    const { service, serviciosRepository } = crear();
    serviciosRepository.findOne.mockResolvedValue(servicio);

    await expect(service.findNotesForActor('s1', OTRO_JEFE)).rejects.toThrow(
      ConflictException,
    );
  });

  it('responde 404 si el servicio no existe', async () => {
    const { service, serviciosRepository } = crear();
    serviciosRepository.findOne.mockResolvedValue(null);

    await expect(service.findNotesForActor('s1', JEFE)).rejects.toThrow(
      NotFoundException,
    );
  });
});

describe('ServicesService.retryDispatch', () => {
  const viajeAgotado = {
    id: 'v1',
    estado: 'notificado',
    choferId: null,
    proveedorTransporte: 'interno',
    repartoReintentos: REPARTO_MAX_INTENTOS,
    servicio: {
      jefeId: 'jefe-1',
      empleada: { jefeId: 'jefe-1', jefeSecundarioId: null },
    },
  };

  it('reinicia el contador y reparte de inmediato', async () => {
    const { service, viajesRepository, despachar } = crear();
    viajesRepository.findOne.mockResolvedValue(viajeAgotado);

    await service.retryDispatch('v1', JEFE);

    expect(viajesRepository.update).toHaveBeenCalledWith('v1', {
      repartoReintentos: 0,
      repartoUltimoIntentoAt: null,
      // Vaciar la lista permite volver a ofrecer a quien ya vencio o rechazo.
      choferesNotificados: [],
    });
    expect(despachar).toHaveBeenCalledWith('v1');
  });

  it('rechaza un viaje que aun se esta buscando o ya tiene chofer', async () => {
    const { service, viajesRepository, despachar } = crear();
    viajesRepository.findOne.mockResolvedValue({
      ...viajeAgotado,
      repartoReintentos: 2,
    });

    await expect(service.retryDispatch('v1', JEFE)).rejects.toThrow(
      ConflictException,
    );
    expect(despachar).not.toHaveBeenCalled();
  });

  it('niega a un jefe ajeno al servicio', async () => {
    const { service, viajesRepository, despachar } = crear();
    viajesRepository.findOne.mockResolvedValue(viajeAgotado);

    await expect(service.retryDispatch('v1', OTRO_JEFE)).rejects.toThrow(
      ConflictException,
    );
    expect(despachar).not.toHaveBeenCalled();
  });
});

describe('ServicesService: detener la busqueda de chofer', () => {
  const servicio = {
    jefeId: 'jefe-1',
    empleada: { jefeId: 'jefe-1', jefeSecundarioId: null },
  };
  const ofrecido = {
    id: 'v1',
    servicioId: 's1',
    estado: 'notificado',
    choferId: 'chofer-1',
    proveedorTransporte: 'interno',
    repartoReintentos: 0,
    repartoDetenidoAt: null,
    servicio,
  };
  const JEFE_CON_NOMBRE = {
    id: 'jefe-1',
    rol: 'jefe',
    nombre: 'Ana Jefa',
  } as Usuarios;

  function armar(actual: Record<string, unknown> = ofrecido) {
    const manager = {
      query: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue(actual),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    const viajesRepository = {
      findOne: jest.fn().mockResolvedValue(ofrecido),
      update: jest.fn(),
      manager: {
        transaction: jest.fn((fn: (m: typeof manager) => unknown) =>
          fn(manager),
        ),
      },
    };
    const realtimeEventsService = {
      emitToDriver: jest.fn(),
      emitToBoss: jest.fn(),
    };
    const serviceOperations = {
      recordEvent: jest.fn().mockResolvedValue(undefined),
    };
    const service = Object.create(ServicesService.prototype) as ServicesService;
    Object.assign(service, {
      viajesRepository,
      realtimeEventsService,
      serviceOperations,
      dispatchTimeouts: new Map(),
    });
    const despachar = jest
      .spyOn(service, 'dispatchViaje')
      .mockResolvedValue(undefined);
    return {
      service,
      manager,
      viajesRepository,
      realtimeEventsService,
      serviceOperations,
      despachar,
    };
  }

  it('suelta la oferta viva, deja la marca y avisa al chofer y al panel', async () => {
    const { service, manager, realtimeEventsService, serviceOperations } =
      armar();

    await service.detenerBusquedaDeChofer(
      'v1',
      JEFE_CON_NOMBRE,
      ' ya no sirve ',
    );

    expect(manager.update).toHaveBeenCalledWith(
      expect.anything(),
      'v1',
      expect.objectContaining({
        choferId: null,
        ofertaExpiraEn: null,
        repartoDetenidoPor: 'jefe-1',
        repartoDetenidoPorNombre: 'Ana Jefa',
        repartoDetenidoMotivo: 'ya no sirve',
        repartoDetenidoAt: expect.any(Date),
      }),
    );
    expect(realtimeEventsService.emitToDriver).toHaveBeenCalledWith(
      'chofer-1',
      { type: 'trip_offer_released', data: { tripId: 'v1' } },
    );
    expect(realtimeEventsService.emitToBoss).toHaveBeenCalledWith(
      'jefe-1',
      expect.objectContaining({ type: 'trip_search_stopped' }),
    );
    expect(serviceOperations.recordEvent).toHaveBeenCalledWith(
      's1',
      'TRIP_SEARCH_STOPPED',
      expect.objectContaining({ userId: 'jefe-1' }),
      expect.objectContaining({ tripId: 'v1' }),
      manager,
    );
  });

  it('sin oferta viva no avisa a ningun chofer', async () => {
    const { service, realtimeEventsService } = armar({
      ...ofrecido,
      choferId: null,
    });

    await service.detenerBusquedaDeChofer('v1', JEFE_CON_NOMBRE);

    expect(realtimeEventsService.emitToDriver).not.toHaveBeenCalled();
  });

  it('responde 409 si un chofer ya acepto el viaje', async () => {
    const { service, manager } = armar({ ...ofrecido, estado: 'aceptado' });

    await expect(
      service.detenerBusquedaDeChofer('v1', JEFE_CON_NOMBRE),
    ).rejects.toThrow(/ya aceptó/);
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('responde 409 si la busqueda ya estaba detenida', async () => {
    const { service } = armar({ ...ofrecido, repartoDetenidoAt: new Date() });

    await expect(
      service.detenerBusquedaDeChofer('v1', JEFE_CON_NOMBRE),
    ).rejects.toThrow(ConflictException);
  });

  it('niega a un jefe ajeno al servicio sin tocar nada', async () => {
    const { service, manager } = armar();

    await expect(
      service.detenerBusquedaDeChofer('v1', OTRO_JEFE),
    ).rejects.toThrow(ConflictException);
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('el admin puede detener cualquier busqueda', async () => {
    const { service, manager } = armar();

    await service.detenerBusquedaDeChofer('v1', {
      ...ADMIN,
      nombre: 'Admin',
    } as Usuarios);

    expect(manager.update).toHaveBeenCalled();
  });

  it('dispatchViaje no reparte un viaje con la busqueda detenida', async () => {
    const { service, viajesRepository } = armar();
    jest.restoreAllMocks();
    viajesRepository.findOne.mockResolvedValue({
      ...ofrecido,
      choferId: null,
      repartoDetenidoAt: new Date(),
    });
    const reclamar = jest.fn();
    Object.assign(service, { reclamarOferta: reclamar });

    await service.dispatchViaje('v1');

    expect(reclamar).not.toHaveBeenCalled();
  });

  it('el barrido de reintentos excluye los viajes detenidos', async () => {
    const { service, viajesRepository } = armar();
    const buscar = jest.fn().mockResolvedValue([]);
    Object.assign(viajesRepository, { find: buscar });

    await service.sweepUnassignedDispatches();

    const { where } = buscar.mock.calls[0][0] as {
      where: Record<string, unknown>;
    };
    expect(where.repartoDetenidoAt).toBeDefined();
  });

  it('volver a buscar reanuda: quita la marca, registra y reparte', async () => {
    const { service, viajesRepository, despachar, serviceOperations } = armar();
    viajesRepository.findOne.mockResolvedValue({
      ...ofrecido,
      choferId: null,
      repartoDetenidoAt: new Date(),
    });

    await service.retryDispatch('v1', JEFE_CON_NOMBRE);

    expect(viajesRepository.update).toHaveBeenCalledWith(
      'v1',
      expect.objectContaining({
        repartoReintentos: 0,
        repartoDetenidoAt: null,
        repartoDetenidoPor: null,
        repartoDetenidoPorNombre: null,
        repartoDetenidoMotivo: null,
      }),
    );
    expect(serviceOperations.recordEvent).toHaveBeenCalledWith(
      's1',
      'TRIP_SEARCH_RESUMED',
      expect.anything(),
      { tripId: 'v1' },
    );
    expect(despachar).toHaveBeenCalledWith('v1');
  });

  it('repartoAgotado no cuenta como agotado un viaje detenido a mano', () => {
    expect(
      repartoAgotado({
        estado: 'notificado',
        choferId: null,
        proveedorTransporte: 'interno',
        repartoReintentos: REPARTO_MAX_INTENTOS,
        repartoDetenidoAt: new Date(),
      }),
    ).toBe(false);
  });
});

describe('ServicesService.getPorAceptar', () => {
  function armar() {
    const qb: Record<string, jest.Mock> = {};
    for (const nombre of [
      'leftJoin',
      'select',
      'where',
      'andWhere',
      'orderBy',
      'take',
    ]) {
      qb[nombre] = jest.fn().mockReturnValue(qb);
    }
    qb.getMany = jest.fn().mockResolvedValue([]);
    const service = Object.create(ServicesService.prototype) as ServicesService;
    Object.assign(service, {
      serviciosRepository: { createQueryBuilder: jest.fn(() => qb) },
    });
    return { service, qb };
  }

  it('ordena por antiguedad y limita a los pendientes sin borrar', async () => {
    const { service, qb } = armar();

    await service.getPorAceptar(ADMIN);

    expect(qb.where).toHaveBeenCalledWith('servicio.estado = :estado', {
      estado: 'pendiente',
    });
    expect(qb.orderBy).toHaveBeenCalledWith('servicio.createdAt', 'ASC');
    // El admin ve todo: no se añade ningun filtro por jefe.
    expect(qb.andWhere).toHaveBeenCalledTimes(1);
  });

  it('un jefe solo recibe los suyos', async () => {
    const { service, qb } = armar();

    await service.getPorAceptar(JEFE);

    expect(qb.andWhere).toHaveBeenCalledWith(
      expect.stringContaining('servicio.jefeId = :actorId'),
      { actorId: 'jefe-1' },
    );
  });
});

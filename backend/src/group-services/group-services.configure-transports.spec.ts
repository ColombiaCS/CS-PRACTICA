import { GroupServicesService } from './group-services.service';
import { Choferes } from '../drivers/entities/driver.entity';
import { Viajes } from '../trips/entities/trip.entity';
import { TripPassenger } from './entities/trip-passenger.entity';

/*
 * `configureTransports` bloquea los viajes existentes. FOR UPDATE no puede
 * aplicarse al lado nulable del LEFT JOIN de `relations`, asi que los viajes se
 * bloquean solos y los pasajeros se leen despues en otra consulta.
 */
describe('GroupServicesService.configureTransports', () => {
  it('bloquea los viajes sin relations y les adjunta los pasajeros', async () => {
    const viaje = {
      id: 'viaje-1',
      tipo: 'ida',
      unitNumber: 1,
      estado: 'notificado',
      choferId: null,
      proveedorTransporte: 'interno',
    } as Record<string, unknown>;
    const manager = {
      find: jest.fn((entidad: unknown, _opciones?: unknown) => {
        if (entidad === Viajes) return Promise.resolve([viaje]);
        if (entidad === TripPassenger)
          return Promise.resolve([
            { tripId: 'viaje-1', employeeId: 'e1' },
            { tripId: 'otro', employeeId: 'e2' },
          ]);
        return Promise.resolve([{ employeeId: 'e1' }]);
      }),
      save: jest.fn((_e: unknown, v: unknown) => Promise.resolve(v)),
      create: jest.fn((_e: unknown, v: object) => ({ id: 'nuevo', ...v })),
      delete: jest.fn(),
      count: jest.fn().mockResolvedValue(0),
      update: jest.fn(),
    };
    const servicio = Object.create(
      GroupServicesService.prototype,
    ) as GroupServicesService & Record<string, unknown>;
    Object.assign(servicio, {
      lockGroupService: jest
        .fn()
        .mockResolvedValue({ id: 's1', estado: 'pendiente' }),
      validateTransportConfiguration: jest.fn(),
      recalculateTransportCharge: jest.fn(),
      resolverSaldoAFavor: jest.fn(),
      findService: jest.fn().mockResolvedValue({ estado: 'pendiente' }),
      notifyPendingTransfer: jest.fn(),
      dataSource: {
        transaction: jest.fn((trabajo: (m: unknown) => unknown) =>
          trabajo(manager),
        ),
      },
    });

    await servicio.configureTransports(
      's1',
      {
        transportUnits: [
          {
            direction: 'ida',
            unitNumber: 1,
            provider: 'chofer',
            employeeIds: ['e1'],
          },
        ],
      } as never,
      { id: 'u1', rol: 'admin' } as never,
    );

    const llamadaViajes = manager.find.mock.calls.find(
      ([entidad]) => entidad === Viajes,
    )![1] as Record<string, unknown>;
    expect(llamadaViajes.lock).toEqual({ mode: 'pessimistic_write' });
    expect(llamadaViajes).not.toHaveProperty('relations');
    expect(viaje.passengers).toEqual([{ tripId: 'viaje-1', employeeId: 'e1' }]);
  });
});

/*
 * C12: la interfaz manda siempre todas las unidades. Reescribir una que no
 * cambio mandaba al chofer que ya la habia aceptado de vuelta a `notificado`
 * sin chofer, y lo dejaba ocupado para siempre sin que nadie le avisara.
 */
describe('GroupServicesService.configureTransports con unidades ya repartidas', () => {
  type Viaje = Record<string, any>;

  function montar(viajes: Viaje[], pasajeros: Record<string, string[]>) {
    const manager = {
      find: jest.fn((entidad: unknown) => {
        if (entidad === Viajes) return Promise.resolve(viajes);
        if (entidad === TripPassenger)
          return Promise.resolve(
            Object.entries(pasajeros).flatMap(([tripId, ids]) =>
              ids.map((employeeId) => ({ tripId, employeeId })),
            ),
          );
        return Promise.resolve([{ employeeId: 'e1' }, { employeeId: 'e2' }]);
      }),
      save: jest.fn((_e: unknown, v: unknown) => Promise.resolve(v)),
      create: jest.fn((_e: unknown, v: object) => ({ id: 'nuevo', ...v })),
      delete: jest.fn(),
      count: jest.fn().mockResolvedValue(0),
      update: jest.fn(),
    };
    const instancia = Object.create(GroupServicesService.prototype) as any;
    Object.assign(instancia, {
      lockGroupService: jest.fn().mockResolvedValue({
        id: 's1',
        estado: 'en_curso',
        transportFeeSnapshot: 200,
      }),
      validateTransportConfiguration: jest.fn(),
      recalculateTransportCharge: jest.fn(),
      resolverSaldoAFavor: jest.fn(),
      findService: jest
        .fn()
        .mockResolvedValue({ estado: 'pendiente', viajes: [] }),
      notifyPendingTransfer: jest.fn(),
      servicesService: { clearDispatchTimeout: jest.fn() },
      realtime: { emitToDriver: jest.fn() },
      dataSource: {
        transaction: jest.fn((trabajo: (m: unknown) => unknown) =>
          trabajo(manager),
        ),
      },
    });
    return { instancia, manager };
  }

  const aceptado = (extra: Viaje = {}): Viaje => ({
    id: 'v1',
    tipo: 'ida',
    unitNumber: 1,
    estado: 'aceptado',
    choferId: 'c1',
    proveedorTransporte: 'interno',
    ...extra,
  });
  const unidad = (provider: 'chofer' | 'uber', ids: string[]) => ({
    transportUnits: [
      { direction: 'ida', unitNumber: 1, provider, employeeIds: ids },
    ],
  });
  const ACTOR = { id: 'u1', rol: 'admin' } as never;

  it('una unidad igual no se reescribe ni se toca a su chofer', async () => {
    const { instancia, manager } = montar([aceptado()], { v1: ['e1'] });

    await instancia.configureTransports(
      's1',
      unidad('chofer', ['e1']) as never,
      ACTOR,
    );

    expect(manager.save).not.toHaveBeenCalledWith(Viajes, expect.anything());
    expect(manager.delete).not.toHaveBeenCalled();
    expect(manager.update).not.toHaveBeenCalled();
    expect(instancia.realtime.emitToDriver).not.toHaveBeenCalled();
  });

  it('si solo cambian las pasajeras conserva al chofer', async () => {
    const { instancia, manager } = montar([aceptado()], { v1: ['e1'] });

    await instancia.configureTransports(
      's1',
      unidad('chofer', ['e1', 'e2']) as never,
      ACTOR,
    );

    expect(manager.delete).toHaveBeenCalledWith(TripPassenger, {
      tripId: 'v1',
    });
    expect(manager.save).not.toHaveBeenCalledWith(Viajes, expect.anything());
    expect(manager.update).not.toHaveBeenCalled();
    expect(instancia.realtime.emitToDriver).not.toHaveBeenCalled();
  });

  it('cambiar de proveedor un viaje aceptado libera al chofer, avisa y limpia la oferta', async () => {
    const { instancia, manager } = montar([aceptado()], { v1: ['e1'] });

    await instancia.configureTransports(
      's1',
      unidad('uber', ['e1']) as never,
      ACTOR,
    );

    const guardado = manager.save.mock.calls.find(
      ([entidad]) => entidad === Viajes,
    )![1] as Viaje;
    expect(guardado).toEqual(
      expect.objectContaining({
        id: 'v1',
        choferId: null,
        proveedorTransporte: 'uber',
        ofertaExpiraEn: null,
        choferesNotificados: [],
        repartoReintentos: 0,
        repartoUltimoIntentoAt: null,
        repartoDetenidoAt: null,
      }),
    );
    expect(manager.update).toHaveBeenCalledWith(Choferes, 'c1', {
      disponible: true,
    });
    expect(instancia.realtime.emitToDriver).toHaveBeenCalledWith('c1', {
      type: 'trip_cancelled',
      data: { tripIds: ['v1'] },
    });
    expect(instancia.servicesService.clearDispatchTimeout).toHaveBeenCalledWith(
      'v1',
    );
  });

  it('no libera al chofer que conserva otro viaje abierto', async () => {
    const { instancia, manager } = montar([aceptado()], { v1: ['e1'] });
    manager.count.mockResolvedValue(1);

    await instancia.configureTransports(
      's1',
      unidad('uber', ['e1']) as never,
      ACTOR,
    );

    expect(manager.update).not.toHaveBeenCalledWith(
      Choferes,
      'c1',
      expect.anything(),
    );
  });

  it('una oferta pendiente se suelta con su propio evento y sin tocar la disponibilidad', async () => {
    const { instancia, manager } = montar(
      [aceptado({ estado: 'notificado', ofertaExpiraEn: new Date() })],
      { v1: ['e1'] },
    );

    await instancia.configureTransports(
      's1',
      unidad('uber', ['e1']) as never,
      ACTOR,
    );

    expect(instancia.realtime.emitToDriver).toHaveBeenCalledWith('c1', {
      type: 'trip_offer_released',
      data: { tripId: 'v1' },
    });
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('eliminar una unidad con chofer lo libera y emite trip_cancelled', async () => {
    const { instancia, manager } = montar(
      [aceptado(), aceptado({ id: 'v2', unitNumber: 2, choferId: 'c2' })],
      { v1: ['e1'], v2: ['e2'] },
    );

    await instancia.configureTransports(
      's1',
      unidad('chofer', ['e1', 'e2']) as never,
      ACTOR,
    );

    expect(manager.update).toHaveBeenCalledWith(Choferes, 'c2', {
      disponible: true,
    });
    expect(instancia.realtime.emitToDriver).toHaveBeenCalledWith('c2', {
      type: 'trip_cancelled',
      data: { tripIds: ['v2'] },
    });
    expect(instancia.servicesService.clearDispatchTimeout).toHaveBeenCalledWith(
      'v2',
    );
  });

  it('una unidad ya operando no admite cambios', async () => {
    const { instancia } = montar([aceptado({ estado: 'en_camino' })], {
      v1: ['e1'],
    });
    await expect(
      instancia.configureTransports(
        's1',
        unidad('uber', ['e1']) as never,
        ACTOR,
      ),
    ).rejects.toThrow('ya está operando');
  });
});

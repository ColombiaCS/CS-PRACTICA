import { GroupServicesService } from './group-services.service';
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

import { GroupServicesService } from './group-services.service';
import { GroupServiceRequest } from './entities/group-service-request.entity';

/*
 * GRP-03: la cabecera del organizador lee las horas de la solicitud, y al
 * cambiar las horas comunes solo se movia el servicio.
 */
function montar(servicio: Record<string, unknown>) {
  const manager = {
    find: jest.fn().mockResolvedValue([]),
    save: jest.fn((_e: unknown, v: unknown) => Promise.resolve(v)),
    create: jest.fn((_e: unknown, v: object) => v),
    update: jest.fn(),
    query: jest.fn().mockResolvedValue([]),
  };
  const instancia = Object.create(
    GroupServicesService.prototype,
  ) as GroupServicesService & Record<string, unknown>;
  Object.assign(instancia, {
    lockGroupService: jest.fn().mockResolvedValue(servicio),
    findService: jest.fn().mockResolvedValue({}),
    notifyPendingTransfer: jest.fn(),
    dataSource: {
      transaction: jest.fn((trabajo: (m: unknown) => unknown) =>
        trabajo(manager),
      ),
    },
  });
  return { instancia, manager };
}

const ACTOR = { id: 'u1', rol: 'admin' } as never;

describe('GroupServicesService.changeDuration', () => {
  it('sincroniza las horas de la solicitud con las del servicio', async () => {
    const { instancia, manager } = montar({
      id: 's1',
      estado: 'pendiente',
      metodoPago: 'efectivo',
      duracionPactadaHoras: 3,
      pendingBalance: 0,
    });

    await instancia.changeDuration('s1', { durationHours: 4 } as never, ACTOR);

    expect(manager.update).toHaveBeenCalledWith(
      GroupServiceRequest,
      { serviceId: 's1' },
      { durationHours: 4 },
    );
  });

  it('con un cobro pendiente no toca la solicitud hasta que se pague', async () => {
    const { instancia, manager } = montar({
      id: 's1',
      estado: 'en_curso',
      metodoPago: 'transferencia',
      duracionPactadaHoras: 3,
      pendingBalance: 0,
    });

    await instancia.changeDuration('s1', { durationHours: 4 } as never, ACTOR);

    expect(manager.update).not.toHaveBeenCalled();
  });
});

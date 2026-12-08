import { GroupServicesService } from './group-services.service';
import { GroupServiceRequest } from './entities/group-service-request.entity';
import { ServiceParticipant } from './entities/service-participant.entity';
import { Servicios } from '../services/entities/service.entity';

/**
 * Liberacion de reservas de grupo vencidas.
 *
 * Lo que se protege: las escrituras de una solicitud van en una transaccion
 * con la fila bloqueada, una solicitud que otro ya resolvio no se libera dos
 * veces, un fallo del ciclo se registra en vez de tumbar el proceso, y una
 * reserva con dinero o una revision en camino se alarga en vez de cancelarse.
 */
describe('GroupServicesService.releaseExpiredHolds', () => {
  const vencida = {
    id: 'sol-1',
    bossId: 'jefe-1',
    serviceId: 'serv-1',
    status: 'reservada',
    holdExpiresAt: new Date(Date.now() - 60_000),
  };
  const cancelacion = { serviceId: 'serv-1', jefeId: 'jefe-1' };

  let service: any;
  let manager: Record<string, jest.Mock>;
  let servicioVivo: Record<string, unknown>;
  let requests: { find: jest.Mock };
  let realtime: { emitToBoss: jest.Mock };
  let notifications: { notificar: jest.Mock };

  beforeEach(() => {
    servicioVivo = { id: 'serv-1', estado: 'pendiente', totalPaid: 0 };
    manager = {
      findOne: jest.fn((entidad: unknown) =>
        Promise.resolve(
          entidad === Servicios ? { ...servicioVivo } : { ...vencida },
        ),
      ),
      update: jest.fn().mockResolvedValue(undefined),
      query: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      save: jest.fn((_entidad: unknown, valor: object) =>
        Promise.resolve(valor),
      ),
    };
    requests = { find: jest.fn().mockResolvedValue([{ ...vencida }]) };
    realtime = { emitToBoss: jest.fn() };
    notifications = { notificar: jest.fn().mockResolvedValue(1) };

    service = Object.create(GroupServicesService.prototype);
    Object.assign(service, {
      requests,
      realtime,
      notifications,
      cancelarGrupo: jest.fn().mockResolvedValue(cancelacion),
      despuesDeCancelar: jest.fn(),
      logger: { warn: jest.fn(), error: jest.fn() },
      dataSource: {
        transaction: jest.fn((trabajo: (m: unknown) => unknown) =>
          trabajo(manager),
        ),
      },
    });
  });

  it('libera la solicitud y cancela el servicio sin pagos en una transaccion', async () => {
    await service.releaseExpiredHolds();

    expect(service.dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(manager.findOne).toHaveBeenCalledWith(
      GroupServiceRequest,
      expect.objectContaining({ lock: { mode: 'pessimistic_write' } }),
    );
    // La cancelacion es la rutina comun, con el servicio bloqueado.
    expect(manager.findOne).toHaveBeenCalledWith(
      Servicios,
      expect.objectContaining({ lock: { mode: 'pessimistic_write' } }),
    );
    expect(service.cancelarGrupo).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({ id: 'serv-1' }),
      expect.objectContaining({
        actorId: null,
        reason: 'problema_pago',
        solicitud: 'vencida',
      }),
    );
    expect(service.despuesDeCancelar).toHaveBeenCalledWith(cancelacion);
    const guardados = manager.save.mock.calls.map(([, valor]) => valor);
    expect(guardados).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'sol-1',
          status: 'vencida',
          holdExpiresAt: null,
        }),
      ]),
    );
    expect(realtime.emitToBoss).toHaveBeenCalledTimes(1);
    expect(notifications.notificar).toHaveBeenCalledTimes(1);
  });

  it('no libera ni avisa una solicitud que otro ya resolvio', async () => {
    // Entre la lectura y el bloqueo otra replica la dejo vencida.
    manager.findOne.mockResolvedValue({
      ...vencida,
      status: 'vencida',
      holdExpiresAt: null,
    });

    await service.releaseExpiredHolds();

    expect(manager.save).not.toHaveBeenCalled();
    expect(service.cancelarGrupo).not.toHaveBeenCalled();
    expect(realtime.emitToBoss).not.toHaveBeenCalled();
    expect(notifications.notificar).not.toHaveBeenCalled();
  });

  it('el ciclo registra el error en lugar de dejar un rechazo sin atender', async () => {
    service.dataSource.createQueryRunner = jest.fn(() => {
      throw new Error('sin conexion');
    });

    await expect(service.cicloDeLiberacion()).resolves.toBeUndefined();
    expect(service.logger.error).toHaveBeenCalledWith(
      expect.stringContaining('sin conexion'),
    );
  });

  describe('con dinero o una revision en camino', () => {
    async function ciclo(servicio: Record<string, unknown>, enRevision = 0) {
      servicioVivo = { id: 'serv-1', ...servicio };
      manager.count.mockResolvedValue(enRevision);
      await service.releaseExpiredHolds();
    }

    it.each([
      ['un comprobante en revision', { estado: 'pendiente', totalPaid: 0 }, 1],
      ['un pago ya abonado', { estado: 'pendiente', totalPaid: 500 }, 0],
      [
        'una ubicacion por aprobar',
        { estado: 'pendiente', totalPaid: 0, cercaDeVetadoId: 'lugar-1' },
        0,
      ],
    ])('con %s no cancela: alarga la reserva y avisa', async (_n, srv, rev) => {
      await ciclo(srv, rev);

      expect(service.cancelarGrupo).not.toHaveBeenCalled();
      const solicitud = manager.save.mock.calls
        .map(([, valor]) => valor)
        .find((valor) => valor?.id === 'sol-1');
      expect(solicitud.status).toBe('reservada');
      expect(solicitud.holdExpiresAt.getTime()).toBeGreaterThan(Date.now());
      expect(manager.update).toHaveBeenCalledWith(
        ServiceParticipant,
        { serviceId: 'serv-1', status: 'pendiente_pago' },
        { holdExpiresAt: solicitud.holdExpiresAt },
      );
      expect(realtime.emitToBoss).toHaveBeenCalledTimes(1);
      expect(realtime.emitToBoss).toHaveBeenCalledWith(
        'jefe-1',
        expect.objectContaining({ type: 'group_service_hold_needs_attention' }),
      );
      expect(notifications.notificar).toHaveBeenCalledWith(
        'jefe-1',
        expect.objectContaining({ dedupeKey: 'group_hold_attention:sol-1' }),
      );
    });

    it('sin nada en camino cancela con la rutina comun', async () => {
      await ciclo({ estado: 'pendiente', totalPaid: 0 }, 0);
      expect(service.cancelarGrupo).toHaveBeenCalledTimes(1);
    });
  });
});

import { GroupServicesService } from './group-services.service';

/*
 * Un grupo cancelado o finalizado ya no se modifica. Antes un pago tardio se
 * abonaba a un servicio cancelado y su solicitud volvia a `confirmada`.
 */
type Instancia = any;

const ACTOR = { id: 'u1', rol: 'admin' } as never;

function montar(servicio: Record<string, unknown>) {
  const manager = {
    findOneBy: jest.fn().mockResolvedValue(null),
    findOneByOrFail: jest.fn().mockResolvedValue({ ...servicio }),
    find: jest.fn().mockResolvedValue([]),
    save: jest.fn((_e: unknown, v: unknown) => Promise.resolve(v)),
    create: jest.fn((_e: unknown, v: object) => v),
    update: jest.fn(),
    query: jest.fn().mockResolvedValue([]),
  };
  const instancia = Object.create(GroupServicesService.prototype) as Instancia;
  Object.assign(instancia, {
    lockGroupService: jest.fn().mockResolvedValue(servicio),
    findService: jest.fn().mockResolvedValue({ ...servicio }),
    notifyPendingTransfer: jest.fn(),
    dispatchPendingTrips: jest.fn(),
    sincronizarOficina: jest.fn(),
    guardarServicio: jest.fn(),
    dataSource: {
      transaction: jest.fn((trabajo: (m: unknown) => unknown) =>
        trabajo(manager),
      ),
    },
    logger: { warn: jest.fn(), error: jest.fn() },
  });
  return { instancia, manager };
}

const PAGO = { amount: 100, fingerprint: 'huella' } as never;

describe('GroupServicesService: guarda de estado', () => {
  it('rechaza un pago en un servicio cancelado', async () => {
    const { instancia, manager } = montar({
      id: 's1',
      estado: 'cancelado',
      metodoPago: 'efectivo',
    });
    await expect(instancia.registerPayment('s1', PAGO, ACTOR)).rejects.toThrow(
      'cancelado',
    );
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('acepta un pago en un servicio finalizado y sincroniza la oficina', async () => {
    const { instancia, manager } = montar({
      id: 's1',
      estado: 'finalizado',
      metodoPago: 'efectivo',
      pendingBalance: 0,
    });
    await instancia.registerPayment('s1', PAGO, ACTOR);
    expect(manager.save).toHaveBeenCalled();
    expect(instancia.sincronizarOficina).toHaveBeenCalledWith('s1');
    expect(instancia.dispatchPendingTrips).not.toHaveBeenCalled();
  });

  it('applyPaidPendingChanges no toca la solicitud de un servicio cancelado', async () => {
    const { instancia, manager } = montar({ id: 's1', estado: 'cancelado' });
    await instancia.applyPaidPendingChanges(manager, {
      id: 's1',
      estado: 'cancelado',
    });
    expect(manager.update).not.toHaveBeenCalled();
    expect(manager.find).not.toHaveBeenCalled();
  });

  it.each([
    [
      'cargo manual de transporte',
      (i: Instancia) =>
        i.addManualTransportCharge(
          's1',
          { amount: 50, reason: 'x' } as never,
          ACTOR,
        ),
    ],
    [
      'cambio de duración',
      (i: Instancia) =>
        i.changeDuration('s1', { durationHours: 5 } as never, ACTOR),
    ],
    [
      'cambio de responsable',
      (i: Instancia) =>
        i.changeResponsible('s1', { employeeId: 'e1' } as never, ACTOR),
    ],
    [
      'retiro de participante',
      (i: Instancia) =>
        i.removeParticipant('s1', 'e1', { reason: 'x' } as never, ACTOR),
    ],
  ])('rechaza %s en un servicio finalizado', async (_n, accion) => {
    const { instancia, manager } = montar({
      id: 's1',
      estado: 'finalizado',
      metodoPago: 'efectivo',
      duracionPactadaHoras: 3,
    });
    await expect(accion(instancia)).rejects.toThrow('finalizado');
    expect(manager.save).not.toHaveBeenCalled();
  });
});

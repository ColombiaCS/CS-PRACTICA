import { BadRequestException, ConflictException } from '@nestjs/common';
import { ServicesService } from './services.service';

/*
 * Correccion de un viaje por el admin: estado (tambien de viajes cerrados),
 * pago al chofer y hora de fin. Lo que se protege: un viaje cerrado solo pasa
 * entre finalizado y cancelado, un corte pagado no se reescribe (la diferencia
 * va como ajuste), y el estado operativo del servicio sigue al viaje (CHO-13).
 */
function montar(
  viaje: Record<string, unknown>,
  servicio: Record<string, unknown> = {},
) {
  const viajeBase = {
    id: 'viaje-1',
    servicioId: 'srv-1',
    choferId: 'chofer-1',
    tipo: 'ida',
    estado: 'en_curso',
    proveedorTransporte: 'interno',
    driverPayout: 0,
    driverSettlementId: null,
    horaInicioViaje: new Date('2026-12-01T10:00:00Z'),
    horaFinViaje: null,
    servicio: { id: 'srv-1' },
    ...viaje,
  };
  const servicioBase = {
    id: 'srv-1',
    estado: 'en_curso',
    operationalState: 'empleada_en_camino',
    deletedAt: null,
    ...servicio,
  };

  const tripRepo = { update: jest.fn().mockResolvedValue(undefined) };
  const serviceRepo = {
    update: jest.fn().mockResolvedValue(undefined),
    createQueryBuilder: jest.fn(() => {
      const b: any = {
        setLock: jest.fn(() => b),
        where: jest.fn(() => b),
        getOne: jest.fn().mockResolvedValue(servicioBase),
      };
      return b;
    }),
  };
  const auditRepo = {
    create: jest.fn((v) => v),
    save: jest.fn((v) => Promise.resolve(v)),
  };
  const manager: any = {
    getRepository: jest.fn((entidad: { name: string }) => {
      if (entidad.name === 'Viajes') return tripRepo;
      if (entidad.name === 'Servicios') return serviceRepo;
      if (entidad.name === 'ServiceAdminAudit') return auditRepo;
      throw new Error(`Repositorio inesperado ${entidad.name}`);
    }),
  };
  const viajesRepository: any = {
    findOne: jest.fn().mockResolvedValue(viajeBase),
    query: jest.fn().mockResolvedValue([{ total: 0 }]),
    manager: { transaction: (fn: any) => fn(manager) },
  };
  const settlements = {
    createDriverAdjustment: jest.fn().mockResolvedValue({ id: 'aj-1' }),
    syncDriverSettlement: jest.fn().mockResolvedValue(undefined),
    recalcularCorteAbiertoDe: jest.fn().mockResolvedValue(undefined),
  };
  const serviceOperations = {
    currentState: jest.fn(
      (s: { operationalState: string }) => s.operationalState,
    ),
    recordEvent: jest.fn().mockResolvedValue(undefined),
  };
  const liberar = jest.fn().mockResolvedValue(undefined);
  const servicioSvc = Object.create(ServicesService.prototype) as any;
  Object.assign(servicioSvc, {
    viajesRepository,
    choferesRepository: {
      findOne: jest
        .fn()
        .mockResolvedValue({ id: 'chofer-1', usuarioId: 'u-1' }),
    },
    settlements,
    serviceOperations,
    logger: { log: jest.fn(), warn: jest.fn(), error: jest.fn() },
    assertActorCanManageService: jest.fn(),
    avisar: jest.fn().mockResolvedValue(undefined),
    liberarChoferesDe: liberar,
  });
  return {
    servicio: servicioSvc as ServicesService,
    viajesRepository,
    tripRepo,
    serviceRepo,
    auditRepo,
    settlements,
    serviceOperations,
    liberar,
  };
}

const ACTOR = { id: 'admin-1', rol: 'admin' } as never;
const MOTIVO = 'Correccion comprobada con el chofer';

describe('ServicesService.corregirEstadoDeViaje', () => {
  it('exige que se corrija algo', async () => {
    const { servicio } = montar({});
    await expect(
      servicio.corregirEstadoDeViaje('viaje-1', { motivo: MOTIVO }, ACTOR),
    ).rejects.toThrow(BadRequestException);
  });

  it('devuelve un viaje al paso anterior y deja coherente el estado operativo (CHO-13)', async () => {
    const { servicio, tripRepo, serviceRepo, serviceOperations, auditRepo } =
      montar({ estado: 'en_curso' });

    await servicio.corregirEstadoDeViaje(
      'viaje-1',
      { estado: 'aceptado', motivo: MOTIVO },
      ACTOR,
    );

    expect(tripRepo.update).toHaveBeenCalledWith(
      'viaje-1',
      expect.objectContaining({
        estado: 'aceptado',
        horaInicioViaje: null,
        horaFinViaje: null,
        corregidoPorUserId: 'admin-1',
      }),
    );
    expect(serviceRepo.update).toHaveBeenCalledWith('srv-1', {
      operationalState: 'transporte_ida_asignado',
    });
    expect(serviceOperations.recordEvent).toHaveBeenCalledWith(
      'srv-1',
      'TRIP_STATE_CORRECTED',
      expect.objectContaining({ type: 'admin' }),
      expect.objectContaining({ to: 'transporte_ida_asignado' }),
      expect.anything(),
    );
    expect(auditRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'trip_corrected',
        reason: MOTIVO,
        financialSnapshot: expect.objectContaining({ estado: 'en_curso' }),
      }),
    );
  });

  it('un viaje cerrado no vuelve a un estado abierto', async () => {
    const { servicio, tripRepo } = montar({ estado: 'finalizado' });
    await expect(
      servicio.corregirEstadoDeViaje(
        'viaje-1',
        { estado: 'en_curso', motivo: MOTIVO },
        ACTOR,
      ),
    ).rejects.toThrow(/solo pasa entre finalizado y cancelado/);
    expect(tripRepo.update).not.toHaveBeenCalled();
  });

  it('pasa un viaje cancelado a finalizado con su pago y recalcula el corte pendiente', async () => {
    const { servicio, tripRepo, settlements } = montar({
      estado: 'cancelado',
      horaFinViaje: null,
    });

    await servicio.corregirEstadoDeViaje(
      'viaje-1',
      {
        estado: 'finalizado',
        driverPayout: 120.5,
        horaFinViaje: '2026-12-01T11:00:00Z',
        motivo: MOTIVO,
      },
      ACTOR,
    );

    expect(tripRepo.update).toHaveBeenCalledWith(
      'viaje-1',
      expect.objectContaining({
        estado: 'finalizado',
        driverPayout: 120.5,
        horaFinViaje: new Date('2026-12-01T11:00:00Z'),
      }),
    );
    expect(settlements.syncDriverSettlement).toHaveBeenCalledWith('viaje-1');
    expect(settlements.createDriverAdjustment).not.toHaveBeenCalled();
  });

  it('el pago y la hora de fin solo se corrigen en un viaje finalizado', async () => {
    const { servicio } = montar({ estado: 'en_curso' });
    await expect(
      servicio.corregirEstadoDeViaje(
        'viaje-1',
        { driverPayout: 100, motivo: MOTIVO },
        ACTOR,
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('un viaje externo se corrige por su propio camino', async () => {
    const { servicio } = montar({
      estado: 'finalizado',
      proveedorTransporte: 'uber',
    });
    await expect(
      servicio.corregirEstadoDeViaje(
        'viaje-1',
        { estado: 'cancelado', motivo: MOTIVO },
        ACTOR,
      ),
    ).rejects.toThrow(/externo/);
  });

  it('en un corte pagado conserva el pago y anota la diferencia como ajuste', async () => {
    const { servicio, tripRepo, settlements } = montar({
      estado: 'finalizado',
      driverPayout: 100,
      driverSettlementId: 'corte-1',
    });

    await servicio.corregirEstadoDeViaje(
      'viaje-1',
      { driverPayout: 130, motivo: MOTIVO },
      ACTOR,
    );

    const cambios = tripRepo.update.mock.calls[0][1];
    expect(cambios).not.toHaveProperty('driverPayout');
    expect(settlements.createDriverAdjustment).toHaveBeenCalledWith(
      'chofer-1',
      expect.objectContaining({ amount: 30 }),
      ACTOR,
    );
  });

  it('un viaje de un corte pagado que se cancela descuenta lo pagado en la semana abierta', async () => {
    const { servicio, settlements } = montar({
      estado: 'finalizado',
      driverPayout: 100,
      driverSettlementId: 'corte-1',
    });

    await servicio.corregirEstadoDeViaje(
      'viaje-1',
      { estado: 'cancelado', motivo: MOTIVO },
      ACTOR,
    );

    expect(settlements.createDriverAdjustment).toHaveBeenCalledWith(
      'chofer-1',
      expect.objectContaining({ amount: -100 }),
      ACTOR,
    );
  });

  it('no cuenta dos veces un ajuste previo del mismo viaje', async () => {
    const { servicio, settlements, viajesRepository } = montar({
      estado: 'finalizado',
      driverPayout: 100,
      driverSettlementId: 'corte-1',
    });
    // Ya se le habian sumado 30 en una correccion anterior: ahora vale 130.
    viajesRepository.query.mockResolvedValue([{ total: 30 }]);

    await servicio.corregirEstadoDeViaje(
      'viaje-1',
      { driverPayout: 130, motivo: MOTIVO },
      ACTOR,
    );

    expect(settlements.createDriverAdjustment).not.toHaveBeenCalled();
  });

  it('libera al chofer cuando el viaje se cierra', async () => {
    const { servicio, liberar } = montar({ estado: 'en_curso' });
    await servicio.corregirEstadoDeViaje(
      'viaje-1',
      { estado: 'cancelado', motivo: MOTIVO },
      ACTOR,
    );
    expect(liberar).toHaveBeenCalled();
  });

  it('un viaje finalizado que aun no esta en un corte y se cancela recalcula el corte pendiente', async () => {
    const fin = new Date('2026-12-02T10:00:00Z');
    const { servicio, settlements } = montar({
      estado: 'finalizado',
      driverPayout: 100,
      horaFinViaje: fin,
    });

    await servicio.corregirEstadoDeViaje(
      'viaje-1',
      { estado: 'cancelado', motivo: MOTIVO },
      ACTOR,
    );

    expect(settlements.recalcularCorteAbiertoDe).toHaveBeenCalledWith(
      'chofer-1',
      fin,
    );
    expect(settlements.createDriverAdjustment).not.toHaveBeenCalled();
  });

  it('si el recalculo del corte falla, la correccion ya hecha no se pierde', async () => {
    const { servicio, settlements } = montar({
      estado: 'finalizado',
      horaFinViaje: new Date('2026-12-02T10:00:00Z'),
    });
    settlements.recalcularCorteAbiertoDe.mockRejectedValue(new Error('caido'));

    await expect(
      servicio.corregirEstadoDeViaje(
        'viaje-1',
        { estado: 'cancelado', motivo: MOTIVO },
        ACTOR,
      ),
    ).resolves.toBeDefined();
  });

  it('un viaje en un corte pagado no dispara el recalculo directo: va por el ajuste', async () => {
    const { servicio, settlements } = montar({
      estado: 'finalizado',
      driverPayout: 100,
      driverSettlementId: 'corte-1',
    });

    await servicio.corregirEstadoDeViaje(
      'viaje-1',
      { estado: 'cancelado', motivo: MOTIVO },
      ACTOR,
    );

    expect(settlements.recalcularCorteAbiertoDe).not.toHaveBeenCalled();
  });
});

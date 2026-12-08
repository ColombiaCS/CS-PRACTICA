import { ConflictException, ForbiddenException } from '@nestjs/common';
import { GroupServicesService } from './group-services.service';
import { ServiceGroupAudit } from './entities/service-group-audit.entity';
import { ServiceParticipant } from './entities/service-participant.entity';

/*
 * Un grupo por transferencia en curso con saldo (una hora mas sin pagar) no lo
 * cerraba nadie: la responsable no puede con saldo y la oficina rechazaba los
 * grupales. Ahora el jefe del servicio o el admin lo cierran con motivo, y el
 * saldo queda asentado como deuda del cliente.
 */
type Instancia = any;
const JEFE = { id: 'jefe-1', rol: 'jefe' } as never;
const ADMIN = { id: 'admin-1', rol: 'admin' } as never;
const MOTIVO = { motivo: ' El cliente no pago la hora extra ' } as never;

function montarCierre(servicio: Record<string, any>) {
  const guardados: Array<{ entidad: unknown; valor: any }> = [];
  const manager = {
    findOne: jest.fn().mockResolvedValue(servicio),
    find: jest.fn().mockResolvedValue([]),
    count: jest.fn().mockResolvedValue(0),
    exists: jest.fn().mockResolvedValue(false),
    update: jest.fn(),
    create: jest.fn((_e: unknown, v: object) => v),
    save: jest.fn((entidad: unknown, valor: unknown) => {
      guardados.push({ entidad, valor });
      return Promise.resolve(valor);
    }),
  };
  const instancia = Object.create(GroupServicesService.prototype) as Instancia;
  Object.assign(instancia, {
    guardarServicio: jest.fn(),
    liquidationSync: {
      syncOfficeRecord: jest.fn().mockResolvedValue(undefined),
    },
    repartirRegresosAlCerrar: jest.fn(),
    avisarCierre: jest.fn(),
    findService: jest.fn().mockResolvedValue({ id: 's1' }),
    services: {
      findOne: jest
        .fn()
        .mockImplementation(({ select }: { select?: object }) =>
          Promise.resolve(
            select ? { id: 's1', jefeId: 'jefe-1', estado: 'en_curso' } : {},
          ),
        ),
    },
    logger: { warn: jest.fn(), error: jest.fn() },
    dataSource: {
      transaction: jest.fn((trabajo: (m: unknown) => unknown) =>
        trabajo(manager),
      ),
    },
  });
  return { instancia, manager, guardados };
}

const enCursoConSaldo = () => ({
  id: 's1',
  jefeId: 'jefe-1',
  estado: 'en_curso',
  metodoPago: 'transferencia',
  pendingBalance: 3500,
  duracionPactadaHoras: 3,
  horaInicioServicio: new Date(Date.now() - 3 * 3_600_000),
});

describe('GroupServicesService.finishByOffice', () => {
  it('cierra con saldo por transferir, deja quien y por que, y asienta la deuda', async () => {
    const servicio = enCursoConSaldo();
    const { instancia, guardados } = montarCierre(servicio);

    await instancia.finishByOffice('s1', MOTIVO, JEFE);

    expect(servicio).toEqual(
      expect.objectContaining({
        estado: 'finalizado',
        estadoLiquidacion: 'transporte_pendiente',
        cerradoPorOficinaUserId: 'jefe-1',
        motivoCierreOficina: 'El cliente no pago la hora extra',
      }),
    );
    expect((servicio as any).cerradoPorOficinaAt).toBeInstanceOf(Date);
    const acciones = guardados
      .filter((g) => g.entidad === ServiceGroupAudit)
      .map((g) => g.valor);
    expect(acciones.map((a) => a.action)).toEqual([
      'servicio_finalizado',
      'cerrado_con_saldo',
    ]);
    expect(acciones[1].after).toEqual({ saldoPendiente: 3500 });
    expect(instancia.repartirRegresosAlCerrar).toHaveBeenCalledWith('s1');
    expect(instancia.avisarCierre).toHaveBeenCalledWith('s1', 'jefe-1');
  });

  it('un jefe ajeno al servicio recibe 403', async () => {
    const { instancia, manager } = montarCierre(enCursoConSaldo());
    await expect(
      instancia.finishByOffice('s1', MOTIVO, { id: 'otro', rol: 'jefe' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('el admin puede cerrar el de cualquier jefe', async () => {
    const { instancia } = montarCierre(enCursoConSaldo());
    await instancia.finishByOffice('s1', MOTIVO, ADMIN);
    expect(instancia.avisarCierre).toHaveBeenCalled();
  });

  it('la responsable sigue sin poder cerrar con saldo pendiente', async () => {
    const { instancia, manager } = montarCierre(enCursoConSaldo());
    await expect(
      instancia.cerrarComoResponsable('s1', 'usuario-modelo'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('un grupo que no esta en curso no se cierra', async () => {
    const { instancia } = montarCierre({
      ...enCursoConSaldo(),
      estado: 'finalizado',
    });
    await expect(
      instancia.finishByOffice('s1', MOTIVO, ADMIN),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('si la oficina no se sincroniza el cierre no falla', async () => {
    const { instancia } = montarCierre({
      ...enCursoConSaldo(),
      metodoPago: 'efectivo',
    });
    instancia.liquidationSync.syncOfficeRecord.mockRejectedValue(
      new Error('oficina caida'),
    );
    await expect(
      instancia.finishByOffice('s1', MOTIVO, ADMIN),
    ).resolves.toBeDefined();
    expect(instancia.logger.error).toHaveBeenCalledWith(
      expect.stringContaining('oficina caida'),
    );
  });
});

describe('GroupServicesService.avisarCierre', () => {
  it('avisa al jefe en vivo y al cliente por su chat', async () => {
    const instancia = Object.create(
      GroupServicesService.prototype,
    ) as Instancia;
    Object.assign(instancia, {
      realtime: { emitToBoss: jest.fn() },
      origenWeb: jest.fn().mockResolvedValue({ conversationId: 'c1' }),
      grupoWeb: { avisarCierre: jest.fn() },
      services: { findOne: jest.fn().mockResolvedValue(null) },
      notifyPendingTransfer: jest.fn(),
      logger: { error: jest.fn() },
    });
    await instancia.avisarCierre('s1', 'jefe-1');
    expect(instancia.realtime.emitToBoss).toHaveBeenCalledWith(
      'jefe-1',
      expect.objectContaining({ type: 'group_service_finished' }),
    );
    expect(instancia.grupoWeb.avisarCierre).toHaveBeenCalledWith({
      conversationId: 'c1',
    });
  });
});

describe('GroupServicesService.revertPendingDuration', () => {
  function montar(servicio: Record<string, any>) {
    const participantes = [
      {
        id: 'p1',
        status: 'activa',
        hourlyRateSnapshot: 1000,
        billableHours: 4,
        confirmedSubtotal: 4000,
      },
      {
        id: 'p2',
        status: 'activa',
        hourlyRateSnapshot: 2000,
        billableHours: 4,
        confirmedSubtotal: 8000,
      },
    ];
    const guardados: Array<{ entidad: unknown; valor: any }> = [];
    const manager = {
      find: jest.fn().mockResolvedValue(participantes),
      create: jest.fn((_e: unknown, v: object) => v),
      save: jest.fn((entidad: unknown, valor: unknown) => {
        guardados.push({ entidad, valor });
        return Promise.resolve(valor);
      }),
    };
    const instancia = Object.create(
      GroupServicesService.prototype,
    ) as Instancia;
    Object.assign(instancia, {
      lockGroupService: jest.fn().mockResolvedValue(servicio),
      guardarServicio: jest.fn(),
      resolverSaldoAFavor: jest.fn(),
      findService: jest.fn().mockResolvedValue({}),
      notifyPendingTransfer: jest.fn(),
      dataSource: {
        transaction: jest.fn((trabajo: (m: unknown) => unknown) =>
          trabajo(manager),
        ),
      },
    });
    return { instancia, participantes, guardados };
  }

  it('devuelve a las participantes las horas de antes y limpia la ampliacion', async () => {
    const servicio = {
      id: 's1',
      estado: 'en_curso',
      duracionPactadaHoras: 3,
      pendingDurationHours: 4,
    };
    const { instancia, participantes, guardados } = montar(servicio);

    await instancia.revertPendingDuration('s1', {}, ADMIN);

    expect(participantes.map((p) => p.billableHours)).toEqual([3, 3]);
    expect(participantes.map((p) => p.confirmedSubtotal)).toEqual([3000, 6000]);
    expect((servicio as any).pendingDurationHours).toBeNull();
    expect(
      guardados.some(
        (g) =>
          g.entidad === ServiceGroupAudit &&
          g.valor.action === 'ampliacion_revertida',
      ),
    ).toBe(true);
    expect(instancia.resolverSaldoAFavor).toHaveBeenCalled();
    void ServiceParticipant;
  });

  it('sin una ampliacion por pagar responde 409', async () => {
    const { instancia } = montar({
      id: 's1',
      estado: 'en_curso',
      duracionPactadaHoras: 3,
      pendingDurationHours: null,
    });
    await expect(
      instancia.revertPendingDuration('s1', {}, ADMIN),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('solo se revierte en un grupo en curso', async () => {
    const { instancia } = montar({
      id: 's1',
      estado: 'finalizado',
      pendingDurationHours: 4,
    });
    await expect(
      instancia.revertPendingDuration('s1', {}, ADMIN),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

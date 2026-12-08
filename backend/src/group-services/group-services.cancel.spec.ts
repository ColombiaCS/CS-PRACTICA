import { ConflictException } from '@nestjs/common';
import { GroupServicesService } from './group-services.service';
import { GroupServiceRequest } from './entities/group-service-request.entity';
import { GroupServiceRequestSelection } from './entities/group-service-request-selection.entity';
import { ServiceGroupAudit } from './entities/service-group-audit.entity';
import { ServiceParticipant } from './entities/service-participant.entity';
import { ServiceRefund } from './entities/service-refund.entity';
import { Empleadas } from '../employees/entities/employee.entity';
import { Servicios } from '../services/entities/service.entity';
import { Viajes } from '../trips/entities/trip.entity';

/*
 * La cancelacion de un grupo es una sola rutina: bloquea la fila, cancela los
 * viajes y a las participantes, libera lo reservado, asienta el dinero cobrado
 * como reembolso pendiente y deja la auditoria dentro de la transaccion.
 */
type Instancia = any;
const ACTOR = { id: 'jefe-1', rol: 'jefe' } as never;

function montar(opciones: {
  servicio: Record<string, unknown>;
  viajes?: Array<Record<string, unknown>>;
  participantes?: Array<Record<string, unknown>>;
  reembolsado?: number;
  vivo?: boolean;
}) {
  const guardados: Array<{ entidad: unknown; valor: any }> = [];
  const manager = {
    find: jest.fn((entidad: unknown) => {
      if (entidad === Viajes) return Promise.resolve(opciones.viajes ?? []);
      if (entidad === ServiceParticipant)
        return Promise.resolve(opciones.participantes ?? []);
      return Promise.resolve([]);
    }),
    findOneBy: jest.fn((entidad: unknown) =>
      Promise.resolve(
        entidad === GroupServiceRequest
          ? { id: 'sol-1', conversationId: 'conv-1' }
          : null,
      ),
    ),
    update: jest.fn(),
    create: jest.fn((_e: unknown, v: object) => v),
    save: jest.fn((entidad: unknown, valor: unknown) => {
      guardados.push({ entidad, valor });
      return Promise.resolve(valor);
    }),
    query: jest.fn((sql: string) => {
      if (sql.includes('reembolsos_de_servicio'))
        return Promise.resolve([{ ya: String(opciones.reembolsado ?? 0) }]);
      return Promise.resolve([{ vivo: opciones.vivo ?? false }]);
    }),
  };
  const instancia = Object.create(GroupServicesService.prototype) as Instancia;
  Object.assign(instancia, {
    lockGroupService: jest.fn().mockResolvedValue(opciones.servicio),
    dataSource: {
      transaction: jest.fn((trabajo: (m: unknown) => unknown) =>
        trabajo(manager),
      ),
    },
    despuesDeCancelar: jest.fn(),
    logger: { warn: jest.fn(), error: jest.fn() },
  });
  return { instancia, manager, guardados };
}

const SERVICIO = {
  id: 's1',
  jefeId: 'jefe-1',
  estado: 'pendiente',
  totalPaid: 0,
};
const DTO = { reason: 'cliente_desistio', note: ' no quiere ' } as never;

describe('GroupServicesService.cancelService', () => {
  it('bloquea el servicio y cancela con motivo, estado operativo y autor', async () => {
    const { instancia, manager, guardados } = montar({ servicio: SERVICIO });

    await instancia.cancelService('s1', DTO, ACTOR);

    expect(instancia.lockGroupService).toHaveBeenCalledWith(
      manager,
      's1',
      ACTOR,
    );
    expect(manager.update).toHaveBeenCalledWith(
      Servicios,
      's1',
      expect.objectContaining({
        estado: 'cancelado',
        operationalState: 'cancelado',
        motivoCancelacion: 'cliente_desistio',
        notaCancelacion: 'no quiere',
        canceladoPorUserId: 'jefe-1',
      }),
    );
    // La auditoria viaja en la misma transaccion, no despues.
    expect(
      guardados.some(
        (g) =>
          g.entidad === ServiceGroupAudit &&
          g.valor.action === 'servicio_grupal_cancelado',
      ),
    ).toBe(true);
    expect(instancia.despuesDeCancelar).toHaveBeenCalledTimes(1);
  });

  it('cancela los viajes abiertos sin oferta y libera selecciones y solicitud', async () => {
    const { instancia, manager } = montar({
      servicio: SERVICIO,
      viajes: [{ id: 't1', choferId: 'c1' }],
    });

    await instancia.cancelService('s1', DTO, ACTOR);

    expect(manager.update).toHaveBeenCalledWith(
      Viajes,
      expect.objectContaining({ servicioId: 's1' }),
      { estado: 'cancelado', ofertaExpiraEn: null },
    );
    expect(manager.update).toHaveBeenCalledWith(
      GroupServiceRequestSelection,
      expect.objectContaining({ requestId: 'sol-1' }),
      { status: 'liberada' },
    );
    expect(manager.update).toHaveBeenCalledWith(
      GroupServiceRequest,
      { id: 'sol-1' },
      { status: 'cancelada', holdExpiresAt: null },
    );
    const info = instancia.despuesDeCancelar.mock.calls[0][0];
    expect(info.viajes).toEqual([{ id: 't1', choferId: 'c1' }]);
  });

  it('solo devuelve la disponibilidad a quien el grupo habia marcado como ocupada', async () => {
    const { instancia, manager } = montar({
      servicio: SERVICIO,
      participantes: [
        { id: 'p1', employeeId: 'e1', status: 'reservada' },
        { id: 'p2', employeeId: 'e2', status: 'activa' },
      ],
      vivo: false,
    });

    await instancia.cancelService('s1', DTO, ACTOR);

    const liberadas = manager.update.mock.calls.filter(
      ([entidad]) => entidad === Empleadas,
    );
    expect(liberadas).toEqual([[Empleadas, 'e2', { disponible: true }]]);
  });

  it('no libera a la que tiene otro servicio vivo', async () => {
    const { instancia, manager } = montar({
      servicio: SERVICIO,
      participantes: [{ id: 'p2', employeeId: 'e2', status: 'activa' }],
      vivo: true,
    });

    await instancia.cancelService('s1', DTO, ACTOR);

    expect(
      manager.update.mock.calls.some(([entidad]) => entidad === Empleadas),
    ).toBe(false);
  });

  it('con dinero cobrado asienta un reembolso pendiente por lo pagado', async () => {
    const { instancia, guardados } = montar({
      servicio: { ...SERVICIO, totalPaid: 1500.5 },
    });

    const resultado = await instancia.cancelService('s1', DTO, ACTOR);

    const reembolso = guardados.find((g) => g.entidad === ServiceRefund);
    expect(reembolso?.valor).toEqual(
      expect.objectContaining({
        serviceId: 's1',
        monto: 1500.5,
        estado: 'pendiente',
        creadoPor: 'jefe-1',
      }),
    );
    expect(resultado.reembolsoPendiente).toBe(1500.5);
  });

  it('descuenta lo que una reduccion previa ya mando a devolver', async () => {
    const { instancia, guardados } = montar({
      servicio: { ...SERVICIO, totalPaid: 1500 },
      reembolsado: 500,
    });

    await instancia.cancelService('s1', DTO, ACTOR);

    expect(
      guardados.find((g) => g.entidad === ServiceRefund)?.valor.monto,
    ).toBe(1000);
  });

  it('sin dinero cobrado no asienta nada', async () => {
    const { instancia, guardados } = montar({ servicio: SERVICIO });
    await instancia.cancelService('s1', DTO, ACTOR);
    expect(guardados.some((g) => g.entidad === ServiceRefund)).toBe(false);
  });

  it('un grupo en curso no se cancela: se cierra', async () => {
    const { instancia, manager } = montar({
      servicio: { ...SERVICIO, estado: 'en_curso' },
    });
    await expect(
      instancia.cancelService('s1', DTO, ACTOR),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('un grupo finalizado no se cancela', async () => {
    const { instancia } = montar({
      servicio: { ...SERVICIO, estado: 'finalizado' },
    });
    await expect(instancia.cancelService('s1', DTO, ACTOR)).rejects.toThrow(
      'finalizado',
    );
  });

  it('cancelar dos veces es inocuo', async () => {
    const { instancia, manager } = montar({
      servicio: { ...SERVICIO, estado: 'cancelado' },
    });
    await expect(instancia.cancelService('s1', DTO, ACTOR)).resolves.toEqual({
      cancelled: true,
      reembolsoPendiente: 0,
    });
    expect(manager.update).not.toHaveBeenCalled();
    expect(instancia.despuesDeCancelar).not.toHaveBeenCalled();
  });
});

describe('GroupServicesService.despuesDeCancelar', () => {
  function montarAvisos() {
    const instancia = Object.create(
      GroupServicesService.prototype,
    ) as Instancia;
    Object.assign(instancia, {
      servicesService: {
        clearDispatchTimeout: jest.fn(),
        liberarChoferesDe: jest.fn(),
      },
      realtime: { emitToBoss: jest.fn(), emitToEmployee: jest.fn() },
      grupoWeb: { avisarCancelacion: jest.fn() },
      notifications: { notificar: jest.fn().mockResolvedValue(1) },
      dataSource: {
        getRepository: jest.fn(() => ({
          find: jest.fn().mockResolvedValue([{ usuarioId: 'u-chofer' }]),
        })),
      },
      logger: { warn: jest.fn(), error: jest.fn() },
    });
    return instancia;
  }
  const INFO = {
    serviceId: 's1',
    jefeId: 'jefe-1',
    conversationId: 'conv-1',
    porVencimiento: false,
    viajes: [{ id: 't1', choferId: 'c1' }],
    employeeIds: ['e1'],
    usuarioIds: ['u1'],
    reembolsoPendiente: 0,
  };

  it('suelta a los choferes, apaga los temporizadores y avisa a todos', async () => {
    const instancia = montarAvisos();

    await instancia.despuesDeCancelar(INFO);

    expect(instancia.servicesService.clearDispatchTimeout).toHaveBeenCalledWith(
      't1',
    );
    expect(instancia.servicesService.liberarChoferesDe).toHaveBeenCalledWith(
      INFO.viajes,
    );
    expect(instancia.realtime.emitToBoss).toHaveBeenCalledWith(
      'jefe-1',
      expect.objectContaining({ type: 'group_service_cancelled' }),
    );
    expect(instancia.realtime.emitToEmployee).toHaveBeenCalledWith(
      'e1',
      expect.objectContaining({ type: 'group_service_cancelled' }),
    );
    expect(instancia.grupoWeb.avisarCancelacion).toHaveBeenCalledWith(
      { conversationId: 'conv-1' },
      { porVencimiento: false },
    );
    const destinatarios = instancia.notifications.notificar.mock.calls.map(
      ([id]: [string]) => id,
    );
    expect(destinatarios).toEqual(expect.arrayContaining(['u-chofer', 'u1']));
  });

  it('un aviso que falla no impide los demas', async () => {
    const instancia = montarAvisos();
    instancia.servicesService.liberarChoferesDe.mockRejectedValue(
      new Error('base caida'),
    );
    instancia.notifications.notificar.mockRejectedValue(new Error('push'));

    await expect(instancia.despuesDeCancelar(INFO)).resolves.toBeUndefined();
    expect(instancia.grupoWeb.avisarCancelacion).toHaveBeenCalled();
    expect(instancia.logger.error).toHaveBeenCalled();
  });
});

describe('GroupServicesService.resolveRefund', () => {
  function montarReembolso(estado = 'pendiente') {
    const reembolso: Record<string, unknown> = {
      id: 'r1',
      serviceId: 's1',
      monto: 800,
      estado,
    };
    const manager = {
      findOne: jest.fn().mockResolvedValue(reembolso),
      save: jest.fn((_e: unknown, v: unknown) => Promise.resolve(v)),
      create: jest.fn((_e: unknown, v: object) => v),
    };
    const instancia = Object.create(
      GroupServicesService.prototype,
    ) as Instancia;
    instancia.dataSource = {
      transaction: jest.fn((trabajo: (m: unknown) => unknown) =>
        trabajo(manager),
      ),
    };
    return { instancia, manager, reembolso };
  }
  const ADMIN = { id: 'admin-1', rol: 'admin' } as never;

  it('lo marca pagado con quien y cuando, y lo audita', async () => {
    const { instancia, manager, reembolso } = montarReembolso();
    await instancia.resolveRefund('r1', { estado: 'pagado' }, ADMIN);
    expect(reembolso).toEqual(
      expect.objectContaining({ estado: 'pagado', resueltoPor: 'admin-1' }),
    );
    expect(reembolso.resueltoAt).toBeInstanceOf(Date);
    expect(manager.save).toHaveBeenCalledWith(
      ServiceGroupAudit,
      expect.objectContaining({ action: 'reembolso_resuelto' }),
    );
  });

  it('descartarlo exige un motivo', async () => {
    const { instancia } = montarReembolso();
    await expect(
      instancia.resolveRefund(
        'r1',
        { estado: 'descartado', nota: 'no' },
        ADMIN,
      ),
    ).rejects.toThrow('Explica por qué');
  });

  it('uno ya resuelto no se reabre', async () => {
    const { instancia } = montarReembolso('pagado');
    await expect(
      instancia.resolveRefund('r1', { estado: 'pagado' }, ADMIN),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('solo administracion lo resuelve', async () => {
    const { instancia } = montarReembolso();
    await expect(
      instancia.resolveRefund('r1', { estado: 'pagado' }, {
        id: 'j',
        rol: 'jefe',
      } as never),
    ).rejects.toThrow('Solo administración');
  });
});

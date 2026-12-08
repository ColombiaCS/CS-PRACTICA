import { BadRequestException, ConflictException } from '@nestjs/common';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { ParseUUIDPipe } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { GroupServicesController } from './group-services.controller';
import { GroupServicesService } from './group-services.service';
import { GrupoEnChatWebService } from './grupo-en-chat-web.service';
import { UpdateGroupRequestDto } from './dto/group-service.dto';
import { PaymentReceiptValidations } from '../services/entities/payment-receipt-validation.entity';
import { ServiceGroupAudit } from './entities/service-group-audit.entity';
import { TripPassenger } from './entities/trip-passenger.entity';
import { Viajes } from '../trips/entities/trip.entity';
import { Empleadas } from '../employees/entities/employee.entity';
import { Usuarios } from '../users/entities/user.entity';
import { Choferes } from '../drivers/entities/driver.entity';

/*
 * Fallos menores de la auditoria de servicios grupales (M1-M4, M8, M10, M11,
 * M13, M16, M17, M20).
 */
type Instancia = any;
const JEFE = { id: 'jefe-1', rol: 'jefe' } as never;
const instancia = () =>
  Object.create(GroupServicesService.prototype) as Instancia;

describe('M1: las lecturas no escriben', () => {
  it('findAll, findOne y availableEmployees no liberan reservas', async () => {
    const i = instancia();
    Object.assign(i, {
      releaseExpiredHolds: jest.fn(),
      requests: {
        find: jest.fn().mockResolvedValue([]),
        findOne: jest.fn().mockResolvedValue({ id: 'r1', bossId: 'jefe-1' }),
      },
      employees: { find: jest.fn().mockResolvedValue([]) },
    });
    await i.findAll(JEFE);
    await i.findOne('r1', JEFE);
    await i.availableEmployees(JEFE);
    // Solo el ciclo con candado de la base libera: un GET que escribe abria N
    // transacciones por lectura.
    expect(i.releaseExpiredHolds).not.toHaveBeenCalled();
  });
});

describe('M3: iniciar solo avisa a quienes entraron', () => {
  it('no manda el aviso de inicio a las canceladas', async () => {
    const i = instancia();
    const servicio = {
      id: 's1',
      jefeId: 'jefe-1',
      estado: 'pendiente',
      metodoPago: 'efectivo',
      pendingBalance: 0,
    };
    const manager = {
      find: jest.fn((entidad: unknown) =>
        Promise.resolve(
          entidad === Viajes
            ? []
            : [
                { id: 'p1', employeeId: 'e1', role: 'responsable' },
                { id: 'p2', employeeId: 'e2', role: 'participante' },
              ],
        ),
      ),
      save: jest.fn(),
      create: jest.fn((_e: unknown, v: object) => v),
      update: jest.fn(),
    };
    Object.assign(i, {
      lockGroupService: jest.fn().mockResolvedValue(servicio),
      assertPersonasHabilitadas: jest.fn(),
      assertEmployeeFree: jest.fn(),
      guardarServicio: jest.fn(),
      dispatchPendingTrips: jest.fn(),
      avisarInicioALaParticipante: jest.fn(),
      notifyExternalBoss: jest.fn(),
      findService: jest.fn().mockResolvedValue({
        jefeId: 'jefe-1',
        participantes: [
          { employeeId: 'e1', status: 'activa', role: 'responsable' },
          { employeeId: 'e2', status: 'activa', role: 'participante' },
          { employeeId: 'e3', status: 'cancelada', role: 'participante' },
        ],
      }),
      realtime: { emitToEmployee: jest.fn() },
      dataSource: {
        transaction: jest.fn((trabajo: (m: unknown) => unknown) =>
          trabajo(manager),
        ),
      },
    });

    await i.start('s1', JEFE);

    const avisadas = i.realtime.emitToEmployee.mock.calls.map(
      ([id]: [string]) => id,
    );
    expect(avisadas).toEqual(['e1', 'e2']);
    // `start` tambien revisa a las personas antes de iniciar (M11).
    expect(i.assertPersonasHabilitadas).toHaveBeenCalledWith(manager, [
      'e1',
      'e2',
    ]);
  });
});

describe('M4: retirar a una participante la saca de sus unidades', () => {
  function montar(unidades: Array<Record<string, any>>, pasajeras: string[][]) {
    const manager = {
      find: jest.fn((entidad: unknown, opciones: any) => {
        if (entidad === Viajes) return Promise.resolve(unidades);
        if (entidad === TripPassenger) {
          const indice = unidades.findIndex(
            (u) => u.id === opciones.where.tripId,
          );
          return Promise.resolve(
            pasajeras[indice].map((employeeId) => ({ employeeId })),
          );
        }
        return Promise.resolve([]);
      }),
      delete: jest.fn(),
      save: jest.fn((_e: unknown, v: unknown) => Promise.resolve(v)),
      count: jest.fn().mockResolvedValue(0),
      update: jest.fn(),
    };
    const i = instancia();
    return { i, manager };
  }
  const unidad = (extra: object = {}) => ({
    id: 'u1',
    tipo: 'ida',
    estado: 'aceptado',
    choferId: 'c1',
    ...extra,
  });

  it('la quita de la unidad y, si se queda vacia, la cancela y suelta al chofer', async () => {
    const { i, manager } = montar([unidad()], [['e1']]);
    const r = await i.quitarDeLasUnidades(manager, 's1', 'e1', true);

    expect(manager.delete).toHaveBeenCalledWith(TripPassenger, {
      tripId: 'u1',
      employeeId: 'e1',
    });
    expect(r.canceladas).toBe(1);
    expect(r.sueltas).toEqual([
      { tripId: 'u1', choferId: 'c1', aceptado: true },
    ]);
    expect(manager.update).toHaveBeenCalledWith(Choferes, 'c1', {
      disponible: true,
    });
  });

  it('una unidad con otras pasajeras sigue operando', async () => {
    const { i, manager } = montar([unidad()], [['e1', 'e2']]);
    const r = await i.quitarDeLasUnidades(manager, 's1', 'e1', true);
    expect(manager.delete).toHaveBeenCalled();
    expect(r.canceladas).toBe(0);
    expect(manager.save).not.toHaveBeenCalledWith(Viajes, expect.anything());
  });

  it('retirada en curso conserva su regreso: solo busca unidades de ida', async () => {
    const { i, manager } = montar([], []);
    await i.quitarDeLasUnidades(manager, 's1', 'e1', false);
    expect(manager.find).toHaveBeenCalledWith(
      Viajes,
      expect.objectContaining({
        where: expect.objectContaining({ tipo: 'ida' }),
      }),
    );
  });

  it('cancelada antes de iniciar sale de todas las unidades', async () => {
    const { i, manager } = montar([], []);
    await i.quitarDeLasUnidades(manager, 's1', 'e1', true);
    const donde = manager.find.mock.calls[0][1].where;
    expect(donde).not.toHaveProperty('tipo');
  });
});

describe('M8: una conversacion sigue un solo servicio', () => {
  it('corta antes de crear el grupo si la conversacion ya tiene otro abierto', async () => {
    const grupoWeb = Object.create(
      GrupoEnChatWebService.prototype,
    ) as GrupoEnChatWebService;
    const manager = { query: jest.fn().mockResolvedValue([{ '?column?': 1 }]) };
    await expect(
      grupoWeb.assertConversacionSinOtroServicio(manager as never, 'conv-1'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('sin otro servicio abierto deja pasar', async () => {
    const grupoWeb = Object.create(
      GrupoEnChatWebService.prototype,
    ) as GrupoEnChatWebService;
    const manager = { query: jest.fn().mockResolvedValue([]) };
    await expect(
      grupoWeb.assertConversacionSinOtroServicio(manager as never, 'conv-1'),
    ).resolves.toBeUndefined();
  });
});

describe('M10: dos revisiones a la vez no ganan las dos', () => {
  it('bloquea la fila del comprobante al leerla', async () => {
    const i = instancia();
    const manager = {
      findOne: jest.fn().mockResolvedValue(null),
    };
    Object.assign(i, {
      dataSource: {
        transaction: jest.fn((trabajo: (m: unknown) => unknown) =>
          trabajo(manager),
        ),
      },
    });
    await expect(i.reviewReceipt('v1', 'aprobado', JEFE)).rejects.toThrow(
      'Comprobante no encontrado',
    );
    expect(manager.findOne).toHaveBeenCalledWith(
      PaymentReceiptValidations,
      expect.objectContaining({ lock: { mode: 'pessimistic_write' } }),
    );
  });
});

describe('M11: las personas se vuelven a comprobar', () => {
  function montar(enJornada: boolean) {
    const i = instancia();
    const manager = {
      find: jest.fn((entidad: unknown) =>
        Promise.resolve(
          entidad === Empleadas
            ? [{ id: 'e1', usuarioId: 'u1', nombreArtistico: 'Luna' }]
            : [{ id: 'u1', enJornada }],
        ),
      ),
    };
    i.discipline = { assertOperationallyAllowed: jest.fn() };
    return { i, manager };
  }

  it('una modelo fuera de jornada frena la reserva', async () => {
    const { i, manager } = montar(false);
    await expect(i.assertPersonasHabilitadas(manager, ['e1'])).rejects.toThrow(
      'no está en jornada',
    );
    expect(Usuarios).toBeDefined();
  });

  it('una sancionada la frena la disciplina', async () => {
    const { i, manager } = montar(true);
    i.discipline.assertOperationallyAllowed.mockRejectedValue(
      new ConflictException('sancionada'),
    );
    await expect(i.assertPersonasHabilitadas(manager, ['e1'])).rejects.toThrow(
      'sancionada',
    );
  });

  it('una modelo en jornada y sin sancion pasa', async () => {
    const { i, manager } = montar(true);
    await expect(
      i.assertPersonasHabilitadas(manager, ['e1']),
    ).resolves.toBeUndefined();
    expect(i.discipline.assertOperationallyAllowed).toHaveBeenCalledWith(
      'employee',
      'e1',
    );
  });
});

describe('M13: los ids de la ruta se validan', () => {
  it('todo parametro de ruta del controller lleva ParseUUIDPipe', () => {
    const sinPipe: string[] = [];
    const proto = GroupServicesController.prototype as unknown as Record<
      string,
      unknown
    >;
    for (const nombre of Object.getOwnPropertyNames(proto)) {
      if (nombre === 'constructor') continue;
      const args = (Reflect.getMetadata(
        ROUTE_ARGS_METADATA,
        GroupServicesController,
        nombre,
      ) ?? {}) as Record<string, { data?: string; pipes: unknown[] }>;
      for (const [clave, arg] of Object.entries(args)) {
        // Los de tipo `param` llevan la clave `<tipo>:<indice>`; el tipo 5 es @Param.
        if (!clave.startsWith('5:') || !arg.data) continue;
        if (!arg.pipes.some((pipe) => pipe === ParseUUIDPipe))
          sinPipe.push(`${nombre}(${arg.data})`);
      }
    }
    expect(sinPipe).toEqual([]);
  });
});

describe('M16: el pago mixto no existe en grupales', () => {
  it('el DTO de la solicitud lo rechaza', async () => {
    const dto = plainToInstance(UpdateGroupRequestDto, {
      paymentMethod: 'mixto',
    });
    const errores = await validate(dto);
    expect(errores.map((e) => e.property)).toContain('paymentMethod');
  });

  it('el DTO sigue aceptando los tres metodos reales', async () => {
    for (const paymentMethod of ['efectivo', 'tarjeta', 'transferencia']) {
      const errores = await validate(
        plainToInstance(UpdateGroupRequestDto, { paymentMethod }),
      );
      expect(errores).toEqual([]);
    }
  });

  it('un pedido viejo en mixto no se cotiza', async () => {
    const i = instancia();
    const manager = {
      findOne: jest.fn().mockResolvedValue({
        id: 'r1',
        bossId: 'jefe-1',
        serviceId: null,
        durationHours: 2,
        paymentMethod: 'mixto',
        locationLat: 1,
        locationLng: 1,
      }),
    };
    i.dataSource = {
      transaction: jest.fn((trabajo: (m: unknown) => unknown) =>
        trabajo(manager),
      ),
    };
    await expect(
      i.confirmQuote('r1', { responsibleEmployeeId: 'e1' }, JEFE),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('M17: cancelar la solicitud audita dentro de la transaccion', () => {
  it('el asiento viaja con la cancelacion', async () => {
    const i = instancia();
    const guardados: Array<{ entidad: unknown; valor: any }> = [];
    const manager = {
      save: jest.fn((entidad: unknown, valor: unknown) => {
        guardados.push({ entidad, valor });
        return Promise.resolve(valor);
      }),
      create: jest.fn((_e: unknown, v: object) => v),
      update: jest.fn(),
    };
    Object.assign(i, {
      findRequestForMutation: jest
        .fn()
        .mockResolvedValue({ id: 'r1', serviceId: null }),
      audit: jest.fn(),
      dataSource: {
        transaction: jest.fn((trabajo: (m: unknown) => unknown) =>
          trabajo(manager),
        ),
      },
    });
    await i.cancelRequest('r1', JEFE);
    expect(
      guardados.some(
        (g) =>
          g.entidad === ServiceGroupAudit &&
          g.valor.action === 'solicitud_cancelada',
      ),
    ).toBe(true);
    expect(i.audit).not.toHaveBeenCalled();
  });
});

describe('M20: un grupo sin pago pendiente que no inicia avisa a las 2 h', () => {
  function montar(servicios: Array<Record<string, any>>) {
    const i = instancia();
    Object.assign(i, {
      services: { find: jest.fn().mockResolvedValue(servicios) },
      realtime: { emitToBoss: jest.fn() },
      notifications: { notificar: jest.fn().mockResolvedValue(1) },
      logger: { warn: jest.fn(), error: jest.fn() },
    });
    return i;
  }

  it('avisa una vez por grupo, con clave de deduplicacion, y no lo vence', async () => {
    const i = montar([
      { id: 's1', jefeId: 'jefe-1', metodoPago: 'efectivo' },
      { id: 's2', jefeId: 'jefe-1', metodoPago: 'transferencia' },
    ]);
    await i.avisarGruposSinIniciar();

    // El de transferencia ya tiene su propio plazo de pago: no se avisa aqui.
    expect(i.notifications.notificar).toHaveBeenCalledTimes(1);
    expect(i.notifications.notificar).toHaveBeenCalledWith(
      'jefe-1',
      expect.objectContaining({ dedupeKey: 'group_not_started:s1' }),
    );
    expect(i.realtime.emitToBoss).toHaveBeenCalledWith(
      'jefe-1',
      expect.objectContaining({ type: 'group_service_not_started' }),
    );
  });

  it('busca solo pendientes con mas de 2 horas', async () => {
    const i = montar([]);
    await i.avisarGruposSinIniciar();
    const { where } = i.services.find.mock.calls[0][0];
    expect(where).toEqual(
      expect.objectContaining({ serviceType: 'grupal', estado: 'pendiente' }),
    );
    const limite = (where.createdAt as { value: Date }).value;
    const hace = Date.now() - limite.getTime();
    expect(hace).toBeGreaterThan(2 * 3_600_000 - 5_000);
    expect(hace).toBeLessThan(2 * 3_600_000 + 5_000);
  });

  it('un fallo del aviso no detiene a los demas', async () => {
    const i = montar([
      { id: 's1', jefeId: 'jefe-1', metodoPago: 'efectivo' },
      { id: 's2', jefeId: 'jefe-2', metodoPago: 'tarjeta' },
    ]);
    i.notifications.notificar
      .mockRejectedValueOnce(new Error('push'))
      .mockResolvedValueOnce(1);
    await expect(i.avisarGruposSinIniciar()).resolves.toBeUndefined();
    expect(i.notifications.notificar).toHaveBeenCalledTimes(2);
  });
});

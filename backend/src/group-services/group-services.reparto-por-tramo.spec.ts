import { ConflictException } from '@nestjs/common';
import { GroupServicesService } from './group-services.service';
import { ServiceParticipant } from './entities/service-participant.entity';
import { Viajes } from '../trips/entities/trip.entity';

/*
 * Cada tramo sale cuando le toca: la ida al iniciar (o al sumar una unidad en
 * curso) y el regreso al cerrar. Un grupo en efectivo o tarjeta siempre tiene
 * saldo hasta el final, asi que solo una transferencia con saldo frena el
 * reparto.
 */
type Instancia = any;
const ACTOR = { id: 'u1', rol: 'admin' } as never;

const viaje = (tipo: 'ida' | 'regreso', extra: object = {}) => ({
  id: `${tipo}-1`,
  tipo,
  proveedorTransporte: 'interno',
  estado: 'notificado',
  choferId: null,
  ofertaExpiraEn: null,
  ...extra,
});

function montarInstancia() {
  const instancia = Object.create(GroupServicesService.prototype) as Instancia;
  Object.assign(instancia, {
    servicesService: {
      dispatchViaje: jest.fn().mockResolvedValue(undefined),
      clearDispatchTimeout: jest.fn(),
    },
    realtime: { emitToDriver: jest.fn() },
    logger: { warn: jest.fn(), error: jest.fn() },
  });
  return instancia;
}

describe('reparto por tramo', () => {
  it('dispatchPendingTrips reparte solo el tramo pedido, sin chofer ni oferta', async () => {
    const instancia = montarInstancia();
    await instancia.dispatchPendingTrips(
      {
        viajes: [
          viaje('ida'),
          viaje('regreso'),
          { ...viaje('ida'), id: 'ida-2', choferId: 'c1' },
          { ...viaje('ida'), id: 'ida-3', ofertaExpiraEn: new Date() },
          { ...viaje('ida'), id: 'ida-4', proveedorTransporte: 'uber' },
        ],
      },
      'ida',
    );
    expect(instancia.servicesService.dispatchViaje).toHaveBeenCalledTimes(1);
    expect(instancia.servicesService.dispatchViaje).toHaveBeenCalledWith(
      'ida-1',
    );
  });

  it.each([
    ['transferencia', 5000, true],
    ['transferencia', 0, false],
    ['efectivo', 5000, false],
    ['tarjeta', 5000, false],
  ])('saldoBloqueaReparto(%s, saldo %s) = %s', (metodoPago, saldo, espera) => {
    const instancia = montarInstancia();
    expect(
      instancia.saldoBloqueaReparto({ metodoPago, pendingBalance: saldo }),
    ).toBe(espera);
  });
});

describe('configureTransports reparte por tramo', () => {
  function montar(opciones: {
    servicio: Record<string, unknown>;
    resultado: Record<string, unknown>;
    participantes?: Array<Record<string, unknown>>;
  }) {
    const manager = {
      find: jest.fn((entidad: unknown) => {
        if (entidad === Viajes) return Promise.resolve([]);
        if (entidad === ServiceParticipant)
          return Promise.resolve(
            opciones.participantes ?? [{ employeeId: 'e1' }],
          );
        return Promise.resolve([]);
      }),
      save: jest.fn((_e: unknown, v: unknown) => Promise.resolve(v)),
      create: jest.fn((_e: unknown, v: any) => ({
        id: v.tipo ? `${v.tipo}-${v.unitNumber}` : undefined,
        ...v,
      })),
      delete: jest.fn(),
      count: jest.fn().mockResolvedValue(0),
      update: jest.fn(),
    };
    const instancia = montarInstancia();
    Object.assign(instancia, {
      lockGroupService: jest.fn().mockResolvedValue(opciones.servicio),
      validateTransportConfiguration: jest.fn(),
      recalculateTransportCharge: jest.fn(),
      resolverSaldoAFavor: jest.fn(),
      findService: jest.fn().mockResolvedValue(opciones.resultado),
      notifyPendingTransfer: jest.fn(),
      dataSource: {
        transaction: jest.fn((trabajo: (m: unknown) => unknown) =>
          trabajo(manager),
        ),
      },
    });
    return { instancia, manager };
  }

  const UNIDADES: any = {
    transportUnits: [
      {
        direction: 'ida',
        unitNumber: 1,
        provider: 'chofer',
        employeeIds: ['e1'],
      },
      {
        direction: 'regreso',
        unitNumber: 1,
        provider: 'chofer',
        employeeIds: ['e1'],
      },
    ],
  };

  it('en curso y en efectivo con saldo reparte la ida y deja el regreso', async () => {
    const { instancia } = montar({
      servicio: { id: 's1', estado: 'en_curso' },
      resultado: {
        estado: 'en_curso',
        metodoPago: 'efectivo',
        pendingBalance: 8000,
        viajes: [viaje('ida'), viaje('regreso')],
      },
    });
    await instancia.configureTransports('s1', UNIDADES, ACTOR);
    expect(instancia.servicesService.dispatchViaje).toHaveBeenCalledTimes(1);
    expect(instancia.servicesService.dispatchViaje).toHaveBeenCalledWith(
      'ida-1',
    );
  });

  it('por transferencia con saldo no reparte nada todavia', async () => {
    const { instancia } = montar({
      servicio: { id: 's1', estado: 'en_curso' },
      resultado: {
        estado: 'en_curso',
        metodoPago: 'transferencia',
        pendingBalance: 8000,
        viajes: [viaje('ida'), viaje('regreso')],
      },
    });
    await instancia.configureTransports('s1', UNIDADES, ACTOR);
    expect(instancia.servicesService.dispatchViaje).not.toHaveBeenCalled();
  });

  it('antes de iniciar no reparte: sale al iniciar', async () => {
    const { instancia } = montar({
      servicio: { id: 's1', estado: 'pendiente' },
      resultado: {
        estado: 'pendiente',
        metodoPago: 'efectivo',
        viajes: [viaje('ida'), viaje('regreso')],
      },
    });
    await instancia.configureTransports('s1', UNIDADES, ACTOR);
    expect(instancia.servicesService.dispatchViaje).not.toHaveBeenCalled();
  });

  describe('tras el cierre', () => {
    const cerrado = {
      id: 's1',
      estado: 'finalizado',
      estadoLiquidacion: 'transporte_pendiente',
      horaFinServicio: new Date('2026-12-08T20:00:00Z'),
    };
    const SOLO_REGRESO = {
      transportUnits: [UNIDADES.transportUnits[1]],
    } as never;

    it('admite un regreso, lo reparte y no vuelve a cobrar transporte', async () => {
      const { instancia, manager } = montar({
        servicio: cerrado,
        resultado: {
          estado: 'finalizado',
          metodoPago: 'efectivo',
          viajes: [viaje('regreso')],
        },
        participantes: [
          {
            employeeId: 'e1',
            removedAt: new Date('2026-12-08T20:00:01Z'),
          },
        ],
      });
      await instancia.configureTransports('s1', SOLO_REGRESO, ACTOR);

      expect(manager.find).toHaveBeenCalledWith(
        ServiceParticipant,
        expect.objectContaining({
          where: { serviceId: 's1', status: 'retirada' },
        }),
      );
      expect(instancia.servicesService.dispatchViaje).toHaveBeenCalledWith(
        'regreso-1',
      );
      expect(instancia.recalculateTransportCharge).not.toHaveBeenCalled();
    });

    it('una unidad de ida ya no se puede tocar', async () => {
      const { instancia } = montar({
        servicio: cerrado,
        resultado: { estado: 'finalizado' },
      });
      await expect(
        instancia.configureTransports('s1', UNIDADES, ACTOR),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('sin la liquidacion esperando transporte tampoco', async () => {
      const { instancia } = montar({
        servicio: { ...cerrado, estadoLiquidacion: 'cerrada' },
        resultado: { estado: 'finalizado' },
      });
      await expect(
        instancia.configureTransports('s1', SOLO_REGRESO, ACTOR),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });
});

describe('repartirRegresosAlCerrar', () => {
  it('reparte los regresos internos sin chofer ni oferta', async () => {
    const instancia = montarInstancia();
    instancia.trips = {
      find: jest
        .fn()
        .mockResolvedValue([
          viaje('regreso'),
          { ...viaje('regreso'), id: 'regreso-2', choferId: 'c1' },
        ]),
    };
    await instancia.repartirRegresosAlCerrar('s1');
    expect(instancia.trips.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tipo: 'regreso',
          proveedorTransporte: 'interno',
          estado: 'notificado',
        }),
      }),
    );
    expect(instancia.servicesService.dispatchViaje).toHaveBeenCalledTimes(1);
    expect(instancia.servicesService.dispatchViaje).toHaveBeenCalledWith(
      'regreso-1',
    );
  });

  it('un fallo no deshace el cierre', async () => {
    const instancia = montarInstancia();
    instancia.trips = { find: jest.fn().mockRejectedValue(new Error('caida')) };
    await expect(
      instancia.repartirRegresosAlCerrar('s1'),
    ).resolves.toBeUndefined();
    expect(instancia.logger.error).toHaveBeenCalled();
  });
});

describe('cerrarComoResponsable arma el regreso', () => {
  function montar(regresosArmados: number) {
    const servicio: Record<string, any> = {
      id: 's1',
      estado: 'en_curso',
      metodoPago: 'efectivo',
      pendingBalance: 0,
      duracionPactadaHoras: 2,
      horaInicioServicio: new Date(Date.now() - 3_600_000),
    };
    const manager = {
      findOne: jest.fn().mockResolvedValue(servicio),
      find: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(regresosArmados),
      exists: jest.fn().mockResolvedValue(false),
      update: jest.fn(),
      save: jest.fn(),
      create: jest.fn((_e: unknown, v: object) => v),
    };
    const instancia = montarInstancia();
    Object.assign(instancia, {
      guardarServicio: jest.fn(),
      liquidationSync: { syncOfficeRecord: jest.fn() },
      repartirRegresosAlCerrar: jest.fn(),
      avisarCierre: jest.fn(),
      sincronizarOficina: jest.fn(),
      services: { findOne: jest.fn().mockResolvedValue({}) },
      dataSource: {
        transaction: jest.fn((trabajo: (m: unknown) => unknown) =>
          trabajo(manager),
        ),
      },
    });
    return { instancia, servicio };
  }

  it('sin regreso armado deja el recordatorio y reparte lo que haya', async () => {
    const { instancia, servicio } = montar(0);
    await instancia.cerrarComoResponsable('s1', 'u1');
    expect(servicio.proximoRecordatorioRegresoAt).toBeInstanceOf(Date);
    expect(instancia.repartirRegresosAlCerrar).toHaveBeenCalledWith('s1');
  });

  it('con el regreso ya armado no hay nada que recordar', async () => {
    const { instancia, servicio } = montar(2);
    await instancia.cerrarComoResponsable('s1', 'u1');
    expect(servicio.proximoRecordatorioRegresoAt).toBeNull();
    expect(servicio.estadoLiquidacion).toBe('transporte_pendiente');
    expect(instancia.repartirRegresosAlCerrar).toHaveBeenCalledWith('s1');
  });
});

import { ConflictException } from '@nestjs/common';
import { GroupServicesService } from './group-services.service';
import { ServiceParticipant } from './entities/service-participant.entity';
import { GroupServiceRequest } from './entities/group-service-request.entity';
import { GroupServiceRequestSelection } from './entities/group-service-request-selection.entity';
import { Servicios } from '../services/entities/service.entity';
import { Viajes } from '../trips/entities/trip.entity';
import { TransportSetting } from '../transport-operations/entities/transport-setting.entity';
import {
  PLAZO_DE_PAGO_MINUTOS,
  textoDeCotizacion,
  type ServicioCotizable,
} from './grupo-en-chat-web.service';

/*
 * La reserva tras cotizar: solo corre cuando hay un pago que esperar, y se
 * puede alargar mientras tanto. En efectivo o tarjeta no vence nunca, porque a
 * los 30 min las modelos se veian libres para otro jefe.
 */
type Instancia = any;

const JEFE = { id: 'jefe-1', rol: 'jefe' } as never;

function montarCotizacion(metodoPago: 'efectivo' | 'transferencia') {
  const guardados: Array<{ entidad: unknown; valor: any }> = [];
  const solicitud = {
    id: 'sol-1',
    bossId: 'jefe-1',
    clientId: 'cli-1',
    serviceId: null,
    conversationId: null,
    status: 'reservada',
    durationHours: 2,
    paymentMethod: metodoPago,
    locationLat: 20.5,
    locationLng: -100.4,
    holdExpiresAt: new Date(),
  };
  const seleccion = (employeeId: string) => ({
    requestId: 'sol-1',
    employeeId,
    hourlyRateSnapshot: 1000,
    status: 'reservada',
    expiresAt: new Date(Date.now() + 60_000),
    employee: { id: employeeId },
  });
  const manager = {
    findOne: jest.fn().mockResolvedValue(solicitud),
    find: jest.fn((entidad: unknown) =>
      Promise.resolve(
        entidad === GroupServiceRequestSelection
          ? [seleccion('e1'), seleccion('e2')]
          : [],
      ),
    ),
    findOneBy: jest.fn((entidad: unknown) =>
      Promise.resolve(
        entidad === TransportSetting ? { externalLocationFee: 0 } : null,
      ),
    ),
    query: jest.fn().mockResolvedValue([]),
    create: jest.fn((_e: unknown, v: object) => v),
    save: jest.fn((entidad: unknown, valor: any) => {
      guardados.push({ entidad, valor });
      if (entidad === Servicios) return Promise.resolve({ ...valor, id: 's1' });
      if (entidad === Viajes) return Promise.resolve({ ...valor, id: 't1' });
      return Promise.resolve(valor);
    }),
    update: jest.fn(),
  };
  const instancia = Object.create(GroupServicesService.prototype) as Instancia;
  Object.assign(instancia, {
    dataSource: {
      transaction: jest.fn((trabajo: (m: unknown) => unknown) =>
        trabajo(manager),
      ),
    },
    assertEmployeeFree: jest.fn(),
    assertPersonasHabilitadas: jest.fn(),
    discipline: { assertOperationallyAllowed: jest.fn() },
    findService: jest.fn().mockResolvedValue({}),
    realtime: { emitToBoss: jest.fn() },
    grupoWeb: {
      avisarCotizacion: jest.fn(),
      enlazarServicio: jest.fn(),
      assertConversacionSinOtroServicio: jest.fn(),
    },
    logger: { warn: jest.fn(), error: jest.fn() },
  });
  return { instancia, manager, guardados, solicitud };
}

const COTIZACION = {
  responsibleEmployeeId: 'e1',
  transportUnits: [
    {
      direction: 'ida',
      unitNumber: 1,
      provider: 'chofer',
      employeeIds: ['e1', 'e2'],
    },
  ],
} as never;

describe('GroupServicesService.confirmQuote: plazo de la reserva', () => {
  it('en efectivo las participantes y la solicitud quedan sin plazo', async () => {
    const { instancia, guardados, solicitud } = montarCotizacion('efectivo');
    await instancia.confirmQuote('sol-1', COTIZACION, JEFE);

    const participantes = guardados
      .filter((g) => g.entidad === ServiceParticipant)
      .map((g) => g.valor);
    expect(participantes).toHaveLength(2);
    for (const participante of participantes) {
      expect(participante.status).toBe('reservada');
      expect(participante.holdExpiresAt).toBeNull();
    }
    expect(solicitud.status).toBe('confirmada');
    expect(solicitud.holdExpiresAt).toBeNull();
  });

  it('en transferencia llevan 30 minutos para pagar', async () => {
    const { instancia, guardados, solicitud } =
      montarCotizacion('transferencia');
    await instancia.confirmQuote('sol-1', COTIZACION, JEFE);

    const participantes = guardados
      .filter((g) => g.entidad === ServiceParticipant)
      .map((g) => g.valor);
    for (const participante of participantes) {
      expect(participante.status).toBe('pendiente_pago');
      expect(participante.holdExpiresAt).toBeInstanceOf(Date);
    }
    expect(solicitud.status).toBe('esperando_pago');
    expect(solicitud.holdExpiresAt).toBeInstanceOf(Date);
  });
});

describe('GroupServicesService.extendHold tras cotizar', () => {
  function montar(estado: string, serviceId: string | null) {
    const solicitud = {
      id: 'sol-1',
      bossId: 'jefe-1',
      serviceId,
      status: estado,
      holdExpiresAt: new Date(Date.now() + 1000),
    };
    const manager = {
      update: jest.fn(),
      save: jest.fn((_e: unknown, v: unknown) => Promise.resolve(v)),
    };
    const instancia = Object.create(
      GroupServicesService.prototype,
    ) as Instancia;
    Object.assign(instancia, {
      findRequestForMutation: jest.fn().mockResolvedValue(solicitud),
      findOne: jest.fn().mockResolvedValue(solicitud),
      audit: jest.fn(),
      dataSource: {
        transaction: jest.fn((trabajo: (m: unknown) => unknown) =>
          trabajo(manager),
        ),
      },
    });
    return { instancia, manager, solicitud };
  }

  it('en esperando_pago mueve el plazo de las que faltan por pagar', async () => {
    const { instancia, manager, solicitud } = montar('esperando_pago', 's1');
    await instancia.extendHold('sol-1', JEFE);

    expect(manager.update).toHaveBeenCalledWith(
      ServiceParticipant,
      { serviceId: 's1', status: 'pendiente_pago' },
      { holdExpiresAt: solicitud.holdExpiresAt },
    );
    expect(manager.update).not.toHaveBeenCalledWith(
      GroupServiceRequestSelection,
      expect.anything(),
      expect.anything(),
    );
    expect(solicitud.holdExpiresAt.getTime()).toBeGreaterThan(
      Date.now() + 29 * 60_000,
    );
  });

  it('con el servicio ya confirmado sigue rechazando', async () => {
    const { instancia } = montar('confirmada', 's1');
    await expect(instancia.extendHold('sol-1', JEFE)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('antes de cotizar alarga las selecciones como siempre', async () => {
    const { instancia, manager } = montar('reservada', null);
    await instancia.extendHold('sol-1', JEFE);
    expect(manager.update).toHaveBeenCalledWith(
      GroupServiceRequestSelection,
      { requestId: 'sol-1', status: 'reservada' },
      expect.objectContaining({ expiresAt: expect.any(Date) }),
    );
    void GroupServiceRequest;
  });
});

describe('texto de la cotizacion: plazo de pago', () => {
  const base = {
    id: 's1',
    metodoPago: 'transferencia',
    duracionPactadaHoras: 2,
    totalFinal: 5000,
    totalPaid: 0,
    pendingBalance: 5000,
    customerTransportCharge: 0,
    participantes: [],
  } as unknown as ServicioCotizable;

  it('en transferencia dice cuanto se guarda el lugar y que el comprobante no lo pierde', () => {
    const texto = textoDeCotizacion(base, null);
    expect(texto).toContain(
      `Tu lugar queda reservado ${PLAZO_DE_PAGO_MINUTOS} minutos`,
    );
    expect(texto).toContain('la reserva no se pierde');
  });

  it('en efectivo no habla de plazo', () => {
    const texto = textoDeCotizacion(
      { ...base, metodoPago: 'efectivo' } as ServicioCotizable,
      null,
    );
    expect(texto).not.toContain('reservado');
  });
});

import { ConflictException } from '@nestjs/common';
import { GroupServicesService } from './group-services.service';
import { ServiceParticipant } from './entities/service-participant.entity';
import { ServiceRefund } from './entities/service-refund.entity';

/*
 * `GREATEST(..., 0)` escondia lo pagado de mas y el dinero quedaba atrapado.
 * Un pago mayor que el saldo ya no pasa (salvo admin) y las reducciones que
 * dejan dinero a favor piden confirmacion y asientan un reembolso pendiente.
 */
type Instancia = any;
const JEFE = { id: 'jefe-1', rol: 'jefe' } as never;
const ADMIN = { id: 'admin-1', rol: 'admin' } as never;

describe('tope del pago al saldo', () => {
  function montar(rol: 'jefe' | 'admin') {
    const manager = {
      findOneBy: jest.fn().mockResolvedValue(null),
      findOneByOrFail: jest.fn().mockResolvedValue({
        id: 's1',
        estado: 'pendiente',
        pendingBalance: 0,
      }),
      find: jest.fn().mockResolvedValue([]),
      save: jest.fn((_e: unknown, v: unknown) => Promise.resolve(v)),
      create: jest.fn((_e: unknown, v: object) => v),
      update: jest.fn(),
      query: jest.fn().mockResolvedValue([]),
    };
    const instancia = Object.create(
      GroupServicesService.prototype,
    ) as Instancia;
    Object.assign(instancia, {
      lockGroupService: jest.fn().mockResolvedValue({
        id: 's1',
        estado: 'pendiente',
        metodoPago: 'efectivo',
        pendingBalance: 1000,
      }),
      applyPaidPendingChanges: jest.fn(),
      findService: jest.fn().mockResolvedValue({ estado: 'pendiente' }),
      notifyPendingTransfer: jest.fn(),
      dispatchPendingTrips: jest.fn(),
      dataSource: {
        transaction: jest.fn((trabajo: (m: unknown) => unknown) =>
          trabajo(manager),
        ),
      },
    });
    return { instancia, manager, actor: rol === 'jefe' ? JEFE : ADMIN };
  }

  it('el jefe no puede registrar mas de lo que se debe', async () => {
    const { instancia, manager, actor } = montar('jefe');
    await expect(
      instancia.registerPayment('s1', { amount: 1000.5 }, actor),
    ).rejects.toThrow('supera el saldo');
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('el saldo exacto pasa', async () => {
    const { instancia, manager, actor } = montar('jefe');
    await instancia.registerPayment('s1', { amount: 1000 }, actor);
    expect(manager.save).toHaveBeenCalled();
  });

  it('administracion si puede pasarse', async () => {
    const { instancia, manager, actor } = montar('admin');
    await instancia.registerPayment('s1', { amount: 1500 }, actor);
    expect(manager.save).toHaveBeenCalled();
  });
});

describe('resolverSaldoAFavor', () => {
  function montar(saldo: string, reembolsado = '0') {
    const guardados: Array<{ entidad: unknown; valor: any }> = [];
    const manager = {
      query: jest.fn((sql: string) => {
        if (sql.includes('saldo_a_favor'))
          return Promise.resolve([{ saldo_a_favor: saldo }]);
        return Promise.resolve([{ ya: reembolsado }]);
      }),
      create: jest.fn((_e: unknown, v: object) => v),
      save: jest.fn((entidad: unknown, valor: unknown) => {
        guardados.push({ entidad, valor });
        return Promise.resolve(valor);
      }),
    };
    const instancia = Object.create(
      GroupServicesService.prototype,
    ) as Instancia;
    return { instancia, manager, guardados };
  }
  const DATOS = {
    serviceId: 's1',
    actorId: 'jefe-1',
    motivo: 'Retiro de una participante',
  };

  it('sin saldo a favor no hace nada', async () => {
    const { instancia, manager, guardados } = montar('0.00');
    await instancia.resolverSaldoAFavor(manager, {
      ...DATOS,
      confirmar: false,
    });
    expect(guardados).toEqual([]);
  });

  it('con saldo y sin confirmar rechaza el cambio entero', async () => {
    const { instancia, manager, guardados } = montar('4500.00');
    await expect(
      instancia.resolverSaldoAFavor(manager, { ...DATOS, confirmar: false }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(guardados).toEqual([]);
  });

  it('confirmado deja un reembolso pendiente por el saldo', async () => {
    const { instancia, manager, guardados } = montar('4500.00');
    await instancia.resolverSaldoAFavor(manager, { ...DATOS, confirmar: true });
    expect(guardados).toHaveLength(1);
    expect(guardados[0].entidad).toBe(ServiceRefund);
    expect(guardados[0].valor).toEqual(
      expect.objectContaining({
        serviceId: 's1',
        monto: 4500,
        estado: 'pendiente',
        creadoPor: 'jefe-1',
      }),
    );
  });

  it('no repite lo que otra reduccion ya mando devolver', async () => {
    const { instancia, manager, guardados } = montar('6000.00', '4500.00');
    await instancia.resolverSaldoAFavor(manager, { ...DATOS, confirmar: true });
    expect(guardados[0].valor.monto).toBe(1500);
  });

  it('si todo el saldo ya tiene reembolso no crea otro', async () => {
    const { instancia, manager, guardados } = montar('4500.00', '4500.00');
    await instancia.resolverSaldoAFavor(manager, { ...DATOS, confirmar: true });
    expect(guardados).toEqual([]);
  });
});

describe('retirar en curso: prorratear (D3)', () => {
  function montar(dto: Record<string, unknown>) {
    const participante: Record<string, any> = {
      id: 'p1',
      serviceId: 's1',
      employeeId: 'e1',
      role: 'participante',
      status: 'activa',
      hourlyRateSnapshot: 1000,
      billableHours: 4,
      confirmedSubtotal: 4000,
      joinedAt: new Date(Date.now() - 3_600_000),
    };
    const manager = {
      findOneBy: jest.fn().mockResolvedValue(participante),
      find: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(3),
      exists: jest.fn().mockResolvedValue(false),
      save: jest.fn((_e: unknown, v: unknown) => Promise.resolve(v)),
      create: jest.fn((_e: unknown, v: object) => v),
      update: jest.fn(),
    };
    const instancia = Object.create(
      GroupServicesService.prototype,
    ) as Instancia;
    Object.assign(instancia, {
      lockGroupService: jest.fn().mockResolvedValue({
        id: 's1',
        estado: 'en_curso',
        horaInicioServicio: new Date(Date.now() - 2 * 3_600_000),
      }),
      resolverSaldoAFavor: jest.fn(),
      findService: jest.fn().mockResolvedValue({}),
      dataSource: {
        transaction: jest.fn((trabajo: (m: unknown) => unknown) =>
          trabajo(manager),
        ),
      },
    });
    return {
      instancia,
      participante,
      run: () =>
        instancia.removeParticipant(
          's1',
          'e1',
          { reason: 'se fue', ...dto },
          JEFE,
        ),
    };
  }

  it('por defecto cobra el subtotal completo', async () => {
    const { run, participante } = montar({});
    await run();
    expect(participante.status).toBe('retirada');
    expect(participante.billableHours).toBe(4);
    expect(participante.confirmedSubtotal).toBe(4000);
  });

  it('prorrateada cobra solo las horas que estuvo', async () => {
    const { run, participante } = montar({ prorratear: true });
    await run();
    expect(participante.status).toBe('retirada');
    expect(participante.billableHours).toBeCloseTo(1, 1);
    expect(participante.confirmedSubtotal).toBeCloseTo(1000, -1);
    expect(participante.confirmedSubtotal).toBeLessThan(4000);
  });

  it('pide confirmar el saldo a favor que deje el retiro', async () => {
    const { run, instancia } = montar({ confirmarSaldoAFavor: true });
    await run();
    expect(instancia.resolverSaldoAFavor).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ serviceId: 's1', confirmar: true }),
    );
    void ServiceParticipant;
  });
});

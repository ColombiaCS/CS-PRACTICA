import { ForbiddenException, NotFoundException } from '@nestjs/common';
import {
  LARGO_OBSERVACION_HISTORIAL,
  ServiceHistoryService,
} from './service-history.service';

describe('ServiceHistoryService permisos', () => {
  const builder = {
    leftJoinAndSelect: jest.fn(),
    where: jest.fn(),
    andWhere: jest.fn(),
    orderBy: jest.fn(),
    getMany: jest.fn().mockResolvedValue([]),
  } as any;

  beforeEach(() => {
    jest.clearAllMocks();
    for (const key of ['leftJoinAndSelect', 'where', 'andWhere', 'orderBy']) {
      builder[key].mockReturnValue(builder);
    }
  });

  function subject(
    input: {
      employee?: any;
      employeeExists?: boolean;
      visibleEmployees?: any[];
    } = {},
  ) {
    const services = { createQueryBuilder: jest.fn(() => builder) };
    const employees = {
      findOne: jest.fn().mockResolvedValue(input.employee ?? null),
      exists: jest.fn().mockResolvedValue(input.employeeExists ?? false),
      find: jest.fn().mockResolvedValue(input.visibleEmployees ?? []),
    };
    const audit = {};
    return {
      service: new ServiceHistoryService(
        services as any,
        employees as any,
        audit as any,
      ),
      employees,
    };
  }

  it('la empleada queda forzada a sus propios servicios', async () => {
    const { service } = subject({
      employee: { id: 'employee-own', usuarioId: 'user-1' },
      visibleEmployees: [],
    });
    const result = await service.weekly(
      { id: 'user-1', rol: 'empleada' } as any,
      { weekStart: undefined, employeeId: 'employee-other' },
    );
    expect(result.selectedEmployeeId).toBe('employee-own');
    expect(builder.andWhere).toHaveBeenCalledWith(
      'service.empleadaId = :employeeId',
      { employeeId: 'employee-own' },
    );
  });

  it('el jefe no puede pedir una empleada ajena', async () => {
    const { service } = subject({ employeeExists: false });
    await expect(
      service.weekly({ id: 'boss-1', rol: 'jefe' } as any, {
        employeeId: 'employee-other',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('el jefe siempre recibe filtro de equipo en la consulta', async () => {
    const { service } = subject();
    await service.weekly({ id: 'boss-1', rol: 'jefe' } as any, {});
    expect(builder.andWhere).toHaveBeenCalledWith(
      expect.stringContaining('employee.jefeId = :actorId'),
      { actorId: 'boss-1' },
    );
  });

  it('admin puede consultar todos sin filtro de equipo', async () => {
    const { service } = subject();
    await service.weekly({ id: 'admin-1', rol: 'admin' } as any, {});
    expect(builder.andWhere).not.toHaveBeenCalledWith(
      expect.stringContaining('employee.jefeId = :actorId'),
      expect.anything(),
    );
  });
});

describe('ServiceHistoryService observaciones largas', () => {
  const larga = 'x'.repeat(100_000);

  function subject(service: any) {
    const builder = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue(service ? [service] : []),
    };
    const services = {
      createQueryBuilder: jest.fn(() => builder),
      findOne: jest.fn().mockResolvedValue(service),
    };
    const employees = { find: jest.fn().mockResolvedValue([]) };
    return new ServiceHistoryService(
      services as any,
      employees as any,
      {} as any,
    );
  }

  const base = {
    id: '11111111-1111-1111-1111-111111111111',
    empleadaId: 'e1',
    empleada: {
      id: 'e1',
      nombreArtistico: 'Ana',
      usuarioId: 'u-ana',
      jefeId: 'b1',
    },
    jefeId: 'b1',
    notas: larga,
    notasJefe: null,
    estado: 'finalizado',
    metodoPago: 'efectivo',
    createdAt: new Date('2026-12-01T10:00:00Z'),
    horaFinServicio: new Date('2026-12-01T10:00:00Z'),
    duracionPactadaHoras: 1,
    serviceBaseAmountSnapshot: 100,
    employeePercentageSnapshot: 60,
    extensionesServicios: [],
    extrasServicios: [],
  };

  it('el historial semanal recorta la observacion y avisa que hay mas', async () => {
    const result = await subject({ ...base }).weekly(
      { id: 'admin-1', rol: 'admin' } as any,
      { weekStart: '2026-11-30' },
    );
    expect(result.rows[0].observations).toHaveLength(
      LARGO_OBSERVACION_HISTORIAL,
    );
    expect(result.rows[0].observationsTruncated).toBe(true);
  });

  it('una observacion corta viaja entera', async () => {
    const result = await subject({ ...base, notas: 'Torre B' }).weekly(
      { id: 'admin-1', rol: 'admin' } as any,
      { weekStart: '2026-11-30' },
    );
    expect(result.rows[0].observations).toBe('Torre B');
    expect(result.rows[0].observationsTruncated).toBe(false);
  });

  it('la observacion completa se entrega al admin, al jefe del equipo y a la empleada', async () => {
    const svc = subject({ ...base });
    for (const actor of [
      { id: 'admin-1', rol: 'admin' },
      { id: 'b1', rol: 'jefe' },
      { id: 'u-ana', rol: 'empleada' },
    ]) {
      await expect(svc.observation(actor as any, base.id)).resolves.toEqual({
        observations: larga,
      });
    }
  });

  it('fuera de su alcance responde 404 y no confirma que existe', async () => {
    const svc = subject({ ...base });
    for (const actor of [
      { id: 'b2', rol: 'jefe' },
      { id: 'u-otra', rol: 'empleada' },
    ]) {
      await expect(
        svc.observation(actor as any, base.id),
      ).rejects.toBeInstanceOf(NotFoundException);
    }
  });
});

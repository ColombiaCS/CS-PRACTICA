import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { AdminServiceLifecycleService } from './admin-service-lifecycle.service';

/*
 * Correcciones del admin sobre un servicio: importes, horas reales, estado
 * final, extras y extensiones. Lo que se protege: motivo y rol, una sola
 * transaccion con la fila bloqueada, el antes y el despues en el asiento, que
 * la base (no el codigo) calcule los totales, y que lo derivado se rehaga
 * despues sin deshacer la correccion si falla.
 */
const ADMIN = { id: 'admin-1', rol: 'admin' } as any;
const ID = '11111111-1111-4111-8111-111111111111';
const MOTIVO = 'Correccion comprobada con el cliente';

function montar(sobre: Record<string, unknown> = {}) {
  const actual: any = {
    id: ID,
    estado: 'finalizado',
    operationalState: 'preparando_regreso',
    serviceType: 'individual',
    empleadaId: 'emp-1',
    jefeId: 'jefe-1',
    deletedAt: null,
    administrativeVoidAt: null,
    metodoPago: 'efectivo',
    duracionPactadaHoras: 2,
    precioBaseHoraPactado: 1000,
    descuentoClientePorcentaje: 0,
    customerTransportCharge: 100,
    totalTransporte: 100,
    horaInicioServicio: new Date('2026-12-01T10:00:00Z'),
    horaFinServicio: new Date('2026-12-01T12:00:00Z'),
    duracionFinalHoras: 2,
    totalBase: 2000,
    totalExtras: 0,
    descuentoCliente: 0,
    totalFinal: 2100,
    serviceBaseAmountSnapshot: 2000,
    employeePercentageSnapshot: 60,
    ...sobre,
  };
  const serviceRepo = {
    createQueryBuilder: jest.fn(() => {
      const b: any = {
        setLock: jest.fn(() => b),
        where: jest.fn(() => b),
        getOne: jest.fn().mockResolvedValue(actual),
      };
      return b;
    }),
    // El trigger de la base recalcula al guardar: se simula aqui.
    save: jest.fn((valor: any) => {
      valor.totalBase =
        Number(valor.duracionPactadaHoras) *
        Number(valor.precioBaseHoraPactado);
      valor.descuentoCliente =
        (valor.totalBase * Number(valor.descuentoClientePorcentaje)) / 100;
      valor.totalFinal =
        valor.totalBase +
        Number(valor.totalExtras) +
        Number(valor.totalTransporte) -
        valor.descuentoCliente;
      return Promise.resolve(valor);
    }),
    findOneByOrFail: jest.fn(() => Promise.resolve(actual)),
  };
  const extra: any = {
    id: 'extra-1',
    servicioId: ID,
    precioCobrado: 500,
    metodoPago: 'efectivo',
    companyCommissionSnapshot: 0,
    employeeNetSnapshot: 500,
  };
  const extension: any = {
    id: 'ext-1',
    servicioId: ID,
    horasAgregadas: 1,
    montoAgregado: 1000,
    employeePercentageSnapshot: 60,
    employeeExpectedSnapshot: 600,
  };
  const extraRepo = {
    findOne: jest.fn().mockResolvedValue(extra),
    save: jest.fn((v) => Promise.resolve(v)),
    delete: jest.fn().mockResolvedValue({ affected: 1 }),
  };
  const extensionRepo = {
    findOne: jest.fn().mockResolvedValue(extension),
    save: jest.fn((v) => Promise.resolve(v)),
    delete: jest.fn().mockResolvedValue({ affected: 1 }),
  };
  const liquidationRepo = { update: jest.fn() };
  const cashRepo = { update: jest.fn() };
  const auditRepo = {
    create: jest.fn((v) => v),
    save: jest.fn((v) => Promise.resolve(v)),
  };
  const manager: any = {
    getRepository: jest.fn((entidad: { name: string }) => {
      switch (entidad.name) {
        case 'Servicios':
          return serviceRepo;
        case 'ExtrasServicio':
          return extraRepo;
        case 'ExtensionesServicio':
          return extensionRepo;
        case 'LiquidationRecord':
          return liquidationRepo;
        case 'EmployeeCashObligation':
          return cashRepo;
        case 'ServiceAdminAudit':
          return auditRepo;
        default:
          throw new Error(`Repositorio inesperado ${entidad.name}`);
      }
    }),
    query: jest.fn((sql: string) => {
      if (sql.includes('horas_agregadas'))
        return Promise.resolve([{ horas: 1 }]);
      if (sql.includes('SELECT')) return Promise.resolve([{}]);
      return Promise.resolve([]);
    }),
  };
  const transaction = jest.fn((fn: any) => fn(manager));
  const operativo = { cancel: jest.fn() };
  const realtime = {
    emitToBoss: jest.fn(),
    emitToEmployee: jest.fn(),
    emitToDriver: jest.fn(),
    emitToJefes: jest.fn(),
  };
  const sync = { syncOfficeRecord: jest.fn().mockResolvedValue(null) };
  const servicio = new AdminServiceLifecycleService(
    { transaction } as any,
    { findOne: jest.fn().mockResolvedValue({ ...actual, viajes: [] }) } as any,
    auditRepo as any,
    operativo as any,
    realtime as any,
    { notificar: jest.fn() } as any,
    sync as any,
  );
  return {
    servicio,
    actual,
    serviceRepo,
    extraRepo,
    extensionRepo,
    liquidationRepo,
    cashRepo,
    auditRepo,
    transaction,
    realtime,
    sync,
    operativo,
    extra,
    extension,
  };
}

describe('AdminServiceLifecycleService.correct', () => {
  it('solo el admin corrige', async () => {
    const { servicio } = montar();
    await expect(
      servicio.correct(ID, { id: 'u', rol: 'jefe' } as any, {
        reason: MOTIVO,
        precioBaseHoraPactado: 1200,
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('exige al menos un campo', async () => {
    const { servicio, transaction } = montar();
    await expect(
      servicio.correct(ID, ADMIN, { reason: MOTIVO }),
    ).rejects.toThrow(BadRequestException);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('corrige el precio y la duracion, deja el antes y el despues y rehace la base de la modelo', async () => {
    const { servicio, actual, auditRepo, sync, realtime, serviceRepo } =
      montar();

    const resultado = await servicio.correct(ID, ADMIN, {
      reason: MOTIVO,
      precioBaseHoraPactado: 1200,
      duracionPactadaHoras: 2.5,
    });

    expect(actual.totalBase).toBe(3000);
    // 2.5 horas pactadas, 1 de extension: la base de la modelo son 1.5 horas.
    expect(actual.serviceBaseAmountSnapshot).toBe(1800);
    expect(serviceRepo.save).toHaveBeenCalledTimes(1);
    const asiento = auditRepo.save.mock.calls[0][0];
    expect(asiento.action).toBe('corrected');
    expect(asiento.reason).toBe(MOTIVO);
    expect(asiento.financialSnapshot).toEqual(
      expect.objectContaining({
        precioBaseHoraPactado: 1000,
        totalFinal: 2100,
      }),
    );
    expect(asiento.result.despues).toEqual(
      expect.objectContaining({ precioBaseHoraPactado: 1200, totalBase: 3000 }),
    );
    expect(sync.syncOfficeRecord).toHaveBeenCalledWith(ID);
    expect(realtime.emitToBoss).toHaveBeenCalledWith(
      'jefe-1',
      expect.objectContaining({ type: 'service_total_updated' }),
    );
    expect(resultado).toEqual(
      expect.objectContaining({ changed: true, sincronizado: true }),
    );
  });

  it('el cargo de transporte se guarda en las dos columnas', async () => {
    const { servicio, actual } = montar();
    await servicio.correct(ID, ADMIN, {
      reason: MOTIVO,
      customerTransportCharge: 250,
    });
    expect(actual.customerTransportCharge).toBe(250);
    expect(actual.totalTransporte).toBe(250);
    expect(actual.totalFinal).toBe(2250);
  });

  it('deriva las horas reales de la hora de inicio y de fin', async () => {
    const { servicio, actual } = montar();
    await servicio.correct(ID, ADMIN, {
      reason: MOTIVO,
      horaFinServicio: '2026-12-01T12:30:00Z',
    });
    expect(actual.duracionFinalHoras).toBe(2.5);
  });

  it('rechaza una hora de fin anterior al inicio', async () => {
    const { servicio, auditRepo } = montar();
    await expect(
      servicio.correct(ID, ADMIN, {
        reason: MOTIVO,
        horaFinServicio: '2026-12-01T09:00:00Z',
      }),
    ).rejects.toThrow(BadRequestException);
    expect(auditRepo.save).not.toHaveBeenCalled();
  });

  it('las horas reales solo se corrigen en un servicio finalizado', async () => {
    const { servicio } = montar({ estado: 'en_curso' });
    await expect(
      servicio.correct(ID, ADMIN, {
        reason: MOTIVO,
        duracionFinalHoras: 3,
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('un servicio grupal solo admite horas reales', async () => {
    const { servicio } = montar({ serviceType: 'grupal' });
    await expect(
      servicio.correct(ID, ADMIN, {
        reason: MOTIVO,
        precioBaseHoraPactado: 900,
      }),
    ).rejects.toThrow(/grupal/);
  });

  it('un servicio anulado o en la papelera no se corrige', async () => {
    const anulado = montar({ administrativeVoidAt: new Date() });
    await expect(
      anulado.servicio.correct(ID, ADMIN, {
        reason: MOTIVO,
        precioBaseHoraPactado: 900,
      }),
    ).rejects.toThrow(/anulado/);
    const papelera = montar({ deletedAt: new Date() });
    await expect(
      papelera.servicio.correct(ID, ADMIN, {
        reason: MOTIVO,
        precioBaseHoraPactado: 900,
      }),
    ).rejects.toThrow(/papelera/);
  });

  it('un fallo al rehacer lo derivado no deshace la correccion', async () => {
    const { servicio, sync, auditRepo } = montar();
    sync.syncOfficeRecord.mockRejectedValue(new Error('caido'));
    const resultado = await servicio.correct(ID, ADMIN, {
      reason: MOTIVO,
      metodoPago: 'tarjeta',
    });
    expect(auditRepo.save).toHaveBeenCalled();
    expect(resultado.sincronizado).toBe(false);
  });

  it('un fallo del aviso en tiempo real no rompe la respuesta', async () => {
    const { servicio, realtime } = montar();
    realtime.emitToBoss.mockImplementation(() => {
      throw new Error('sin canal');
    });
    await expect(
      servicio.correct(ID, ADMIN, { reason: MOTIVO, metodoPago: 'tarjeta' }),
    ).resolves.toEqual(expect.objectContaining({ changed: true }));
  });

  it('no rehace el registro de un servicio que no esta finalizado', async () => {
    const { servicio, sync } = montar({ estado: 'en_curso' });
    await servicio.correct(ID, ADMIN, {
      reason: MOTIVO,
      precioBaseHoraPactado: 1100,
    });
    expect(sync.syncOfficeRecord).not.toHaveBeenCalled();
  });
});

describe('AdminServiceLifecycleService.changeFinalState', () => {
  it('finalizado a cancelado reutiliza la anulacion administrativa', async () => {
    const { servicio } = montar({ estado: 'finalizado' });
    const anular = jest
      .spyOn(servicio, 'administrativelyCancel')
      .mockResolvedValue({ changed: true, serviceId: ID });
    await servicio.changeFinalState(ID, ADMIN, {
      reason: MOTIVO,
      estado: 'cancelado',
    });
    expect(anular).toHaveBeenCalledWith(ID, ADMIN, MOTIVO);
  });

  it('solo un servicio finalizado pasa a cancelado', async () => {
    const { servicio } = montar({ estado: 'cancelado' });
    await expect(
      servicio.changeFinalState(ID, ADMIN, {
        reason: MOTIVO,
        estado: 'cancelado',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('cancelado a finalizado pide las horas', async () => {
    const { servicio, transaction } = montar({ estado: 'cancelado' });
    await expect(
      servicio.changeFinalState(ID, ADMIN, {
        reason: MOTIVO,
        estado: 'finalizado',
      }),
    ).rejects.toThrow(/hora de inicio y la de fin/);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('cancelado a finalizado quita las exclusiones y mantiene coherentes los dos estados', async () => {
    const { servicio, actual, liquidationRepo, cashRepo, auditRepo, sync } =
      montar({
        estado: 'cancelado',
        operationalState: 'cancelado',
        administrativeVoidAt: new Date(),
        administrativeVoidReason: 'error',
        canceladoAt: new Date(),
      });

    await servicio.changeFinalState(ID, ADMIN, {
      reason: MOTIVO,
      estado: 'finalizado',
      horaInicioServicio: '2026-12-01T10:00:00Z',
      horaFinServicio: '2026-12-01T12:00:00Z',
    });

    expect(actual.estado).toBe('finalizado');
    expect(actual.operationalState).toBe('finalizado');
    expect(actual.administrativeVoidAt).toBeNull();
    expect(actual.canceladoAt).toBeNull();
    expect(actual.duracionFinalHoras).toBe(2);
    expect(liquidationRepo.update).toHaveBeenCalledWith(
      { serviceId: ID },
      { excludedFromCut: false },
    );
    expect(cashRepo.update).toHaveBeenCalledWith(
      { serviceId: ID },
      { administrativelyExcluded: false },
    );
    expect(auditRepo.save.mock.calls[0][0].action).toBe('final_state_changed');
    expect(auditRepo.save.mock.calls[0][0].previousState).toBe('cancelado');
    expect(sync.syncOfficeRecord).toHaveBeenCalledWith(ID);
  });

  it('un servicio grupal no se finaliza por aqui', async () => {
    const { servicio } = montar({ estado: 'cancelado', serviceType: 'grupal' });
    await expect(
      servicio.changeFinalState(ID, ADMIN, {
        reason: MOTIVO,
        estado: 'finalizado',
        horaInicioServicio: '2026-12-01T10:00:00Z',
        horaFinServicio: '2026-12-01T12:00:00Z',
      }),
    ).rejects.toThrow(/grupal/);
  });
});

describe('AdminServiceLifecycleService extras y extensiones', () => {
  it('cambiar un extra a tarjeta rehace la comision de la casa', async () => {
    const { servicio, extra, auditRepo } = montar();
    await servicio.updateExtra(ID, 'extra-1', ADMIN, {
      reason: MOTIVO,
      precioCobrado: 1000,
      metodoPago: 'tarjeta',
    });
    expect(extra.companyCommissionSnapshot).toBe(150);
    expect(extra.employeeNetSnapshot).toBe(850);
    const asiento = auditRepo.save.mock.calls[0][0];
    expect(asiento.action).toBe('extra_updated');
    expect(asiento.result.extraAntes.precioCobrado).toBe(500);
  });

  it('un extra que no es del servicio da 404', async () => {
    const { servicio, extraRepo } = montar();
    extraRepo.findOne.mockResolvedValue(null);
    await expect(
      servicio.removeExtra(ID, 'otro', ADMIN, MOTIVO),
    ).rejects.toThrow(NotFoundException);
  });

  it('quitar un extra deja su asiento y rehace lo derivado', async () => {
    const { servicio, extraRepo, auditRepo, sync } = montar();
    await servicio.removeExtra(ID, 'extra-1', ADMIN, MOTIVO);
    expect(extraRepo.delete).toHaveBeenCalledWith({
      id: 'extra-1',
      servicioId: ID,
    });
    expect(auditRepo.save.mock.calls[0][0].action).toBe('extra_removed');
    expect(sync.syncOfficeRecord).toHaveBeenCalledWith(ID);
  });

  it('editar las horas de una extension mueve la duracion pactada por la diferencia', async () => {
    const { servicio, actual, extension } = montar();
    await servicio.updateExtension(ID, 'ext-1', ADMIN, {
      reason: MOTIVO,
      horasAgregadas: 1.5,
      montoAgregado: 1500,
    });
    expect(actual.duracionPactadaHoras).toBe(2.5);
    expect(extension.employeeExpectedSnapshot).toBe(900);
  });

  it('quitar una extension resta sus horas', async () => {
    const { servicio, actual, extensionRepo, auditRepo } = montar();
    await servicio.removeExtension(ID, 'ext-1', ADMIN, MOTIVO);
    expect(actual.duracionPactadaHoras).toBe(1);
    expect(extensionRepo.delete).toHaveBeenCalled();
    expect(auditRepo.save.mock.calls[0][0].action).toBe('extension_removed');
  });

  it('no deja la duracion pactada por debajo de un cuarto de hora', async () => {
    const { servicio, extensionRepo } = montar({ duracionPactadaHoras: 1 });
    await expect(
      servicio.removeExtension(ID, 'ext-1', ADMIN, MOTIVO),
    ).rejects.toThrow(/entre 0.25 y 24/);
    expect(extensionRepo.delete).not.toHaveBeenCalled();
  });

  it('un servicio grupal no tiene extensiones individuales', async () => {
    const { servicio } = montar({ serviceType: 'grupal' });
    await expect(
      servicio.removeExtension(ID, 'ext-1', ADMIN, MOTIVO),
    ).rejects.toThrow(/grupal/);
  });
});

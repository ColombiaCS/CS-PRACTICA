import { ConflictException } from '@nestjs/common';
import { GroupServicesService } from './group-services.service';
import { textoDeCotizacion } from './grupo-en-chat-web.service';

/*
 * Un grupo junto a un lugar vetado queda pendiente: iniciarlo es aceptarlo, y
 * sin la confirmacion expresa del jefe responde 409 antes de tocar nada.
 */
function montar(servicio: Record<string, unknown>) {
  const manager = {
    find: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
  };
  const instancia = Object.create(
    GroupServicesService.prototype,
  ) as unknown as {
    dataSource: unknown;
    logger: { warn: jest.Mock };
    lockGroupService: jest.Mock;
    start: (
      id: string,
      actor: unknown,
      confirmar?: boolean,
    ) => Promise<unknown>;
  };
  instancia.dataSource = {
    transaction: (cb: (m: unknown) => unknown) => cb(manager),
  };
  instancia.logger = { warn: jest.fn() };
  instancia.lockGroupService = jest.fn().mockResolvedValue(servicio);
  return { instancia, manager };
}

describe('GroupServicesService.start con ubicacion vetada', () => {
  const actor = { id: 'jefe-1', rol: 'jefe' };

  it('sin confirmar responde 409 con la advertencia y no escribe nada', async () => {
    const { instancia, manager } = montar({
      estado: 'pendiente',
      cercaDeVetadoId: 'lugar-1',
      cercaDeVetadoNombre: 'Motel Vetado',
      cercaDeVetadoDistanciaM: 100,
      cercaDeVetadoAprobadoAt: null,
    });

    const intento = instancia.start('s1', actor);

    await expect(intento).rejects.toBeInstanceOf(ConflictException);
    await expect(intento).rejects.toThrow(/Motel Vetado/);
    expect(manager.find).not.toHaveBeenCalled();
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('confirmada deja quien aprobo y cuando antes de seguir', async () => {
    const servicio: Record<string, unknown> = {
      estado: 'pendiente',
      metodoPago: 'efectivo',
      cercaDeVetadoId: 'lugar-1',
      cercaDeVetadoNombre: 'Motel Vetado',
      cercaDeVetadoAprobadoAt: null,
    };
    const { instancia, manager } = montar(servicio);
    // Corta justo despues de la aprobacion: aqui solo importa lo anotado.
    manager.find.mockResolvedValue([]);

    await expect(instancia.start('s1', actor, true)).rejects.toThrow(
      /dos participantes/,
    );

    expect(servicio.cercaDeVetadoAprobadoAt).toBeInstanceOf(Date);
    expect(servicio.cercaDeVetadoAprobadoPor).toBe('jefe-1');
  });
});

/*
 * Con la ubicacion por aprobar no se acredita dinero: un grupo por
 * transferencia podria cobrarse y luego rechazarse. Aprobar la ubicacion es un
 * paso aparte de `start` para que ese grupo no quede atrapado.
 */
describe('pagos de un grupo con ubicacion por aprobar', () => {
  const actor = { id: 'jefe-1', rol: 'jefe' };
  const porAprobar = {
    id: 's1',
    estado: 'pendiente',
    metodoPago: 'transferencia',
    jefeId: 'jefe-1',
    pendingBalance: 5000,
    cercaDeVetadoId: 'lugar-1',
    cercaDeVetadoNombre: 'Motel Vetado',
    cercaDeVetadoAprobadoAt: null,
  };

  function armar(servicio: Record<string, unknown>) {
    const manager = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn(),
      findOneBy: jest.fn(),
      findOneByOrFail: jest.fn(),
      save: jest.fn(),
      create: jest.fn((_: unknown, datos: unknown) => datos),
      query: jest.fn(),
      update: jest.fn(),
    };
    const instancia = Object.create(
      GroupServicesService.prototype,
    ) as unknown as Record<string, any>;
    instancia.dataSource = {
      transaction: (cb: (m: unknown) => unknown) => cb(manager),
    };
    instancia.logger = { warn: jest.fn() };
    instancia.realtime = { emitToBoss: jest.fn() };
    instancia.lockGroupService = jest.fn().mockResolvedValue(servicio);
    instancia.guardarServicio = jest.fn();
    instancia.findService = jest.fn().mockResolvedValue(servicio);
    return { instancia, manager };
  }

  it('registerPayment responde 409 y no toca nada', async () => {
    const { instancia, manager } = armar({ ...porAprobar });
    const intento = instancia.registerPayment('s1', { amount: 100 }, actor);
    await expect(intento).rejects.toBeInstanceOf(ConflictException);
    await expect(intento).rejects.toThrow(/pendiente de aprobación/);
    expect(manager.save).not.toHaveBeenCalled();
    expect(manager.findOneBy).not.toHaveBeenCalled();
  });

  it('aprobar un comprobante pendiente responde 409', async () => {
    const { instancia, manager } = armar({ ...porAprobar });
    manager.findOne.mockResolvedValue({
      id: 'v1',
      estado: 'PENDIENTE_REVISION',
      servicioId: 's1',
    });
    await expect(
      instancia.reviewReceipt('v1', 'aprobado', actor),
    ).rejects.toThrow(/pendiente de aprobación/);
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('rechazar un comprobante sigue permitido', async () => {
    const { instancia, manager } = armar({ ...porAprobar });
    instancia.grupoWeb = { avisarComprobanteRechazado: jest.fn() };
    instancia.origenWeb = jest.fn().mockResolvedValue(null);
    manager.findOne.mockResolvedValue({
      id: 'v1',
      estado: 'PENDIENTE_REVISION',
      servicioId: 's1',
    });
    await instancia.reviewReceipt('v1', 'rechazado', actor, 'borroso');
    expect(manager.save).toHaveBeenCalled();
  });

  it('tras aprobar la ubicacion el pago ya no se bloquea', async () => {
    const { instancia } = armar({
      ...porAprobar,
      cercaDeVetadoAprobadoAt: new Date(),
    });
    // Llega a la regla siguiente (transferencia sin CEP), no al bloqueo.
    await expect(
      instancia.registerPayment('s1', { amount: 100 }, actor),
    ).rejects.toThrow(/requiere un CEP/);
  });

  it('sin ubicacion vetada nada cambia', async () => {
    const { instancia } = armar({
      ...porAprobar,
      cercaDeVetadoId: null,
    });
    await expect(
      instancia.registerPayment('s1', { amount: 100 }, actor),
    ).rejects.toThrow(/requiere un CEP/);
  });

  it('rechazar la ubicacion (cancelar) no pasa por el bloqueo de pagos', async () => {
    const { instancia } = armar({ ...porAprobar });
    instancia.cancelarGrupo = jest.fn().mockResolvedValue({
      reembolsoPendiente: 0,
    });
    instancia.despuesDeCancelar = jest.fn();
    await expect(
      instancia.cancelService('s1', { reason: 'rechazado_por_jefe' }, actor),
    ).resolves.toEqual({ cancelled: true, reembolsoPendiente: 0 });
    expect(instancia.cancelarGrupo).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: 's1' }),
      expect.objectContaining({ reason: 'rechazado_por_jefe' }),
    );
  });

  it('aprobarUbicacion deja quien y cuando, audita y avisa, con saldo pendiente', async () => {
    const servicio: Record<string, any> = {
      ...porAprobar,
      pendingBalance: 500,
    };
    const { instancia, manager } = armar(servicio);
    await instancia.aprobarUbicacion('s1', actor);
    expect(servicio.cercaDeVetadoAprobadoAt).toBeInstanceOf(Date);
    expect(servicio.cercaDeVetadoAprobadoPor).toBe('jefe-1');
    expect(instancia.guardarServicio).toHaveBeenCalled();
    expect(manager.save).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'ubicacion_aprobada' }),
    );
    expect(instancia.realtime.emitToBoss).toHaveBeenCalledWith(
      'jefe-1',
      expect.objectContaining({ type: 'group_location_approved' }),
    );
  });

  it('aprobarUbicacion rechaza si no hay nada por aprobar o ya no esta pendiente', async () => {
    const aprobada = armar({
      ...porAprobar,
      cercaDeVetadoAprobadoAt: new Date(),
    });
    await expect(
      aprobada.instancia.aprobarUbicacion('s1', actor),
    ).rejects.toBeInstanceOf(ConflictException);
    const enCurso = armar({ ...porAprobar, estado: 'en_curso' });
    await expect(
      enCurso.instancia.aprobarUbicacion('s1', actor),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('cotizacion al cliente con ubicacion por aprobar', () => {
  const base = {
    id: 's1',
    metodoPago: 'efectivo' as const,
    duracionPactadaHoras: 2,
    totalFinal: 5000,
    totalPaid: 0,
    pendingBalance: 0,
    customerTransportCharge: 150,
  };

  it('avisa que un coordinador confirma la ubicacion sin mencionar el veto', () => {
    const texto = textoDeCotizacion(
      { ...base, cercaDeVetadoId: 'lugar-1', cercaDeVetadoAprobadoAt: null },
      null,
    );
    expect(texto).toContain('Un coordinador debe confirmar la ubicación');
    expect(texto.toLowerCase()).not.toContain('vetad');
  });

  it('no dice nada si no hay nada por aprobar', () => {
    expect(textoDeCotizacion(base, null)).not.toContain('coordinador');
  });
});

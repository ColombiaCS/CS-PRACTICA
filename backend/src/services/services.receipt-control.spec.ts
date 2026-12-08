import { ConflictException, NotFoundException } from '@nestjs/common';
import {
  avisoDeTransferenciaMarcada,
  ServicesService,
} from './services.service';
import { PaymentReceiptEvent } from './entities/payment-receipt-event.entity';
import { PaymentReceiptValidations } from './entities/payment-receipt-validation.entity';
import { Servicios } from './entities/service.entity';

/*
 * Control de transferencias: marcar un comprobante como duplicado, rebotado o
 * rechazado deja rastro, y uno ya confirmado que rebota vuelve a figurar con el
 * cobro pendiente.
 */

const ACTOR = { id: 'admin-1', rol: 'admin' } as never;

function armar(opciones: {
  receipt?: Record<string, unknown> | null;
  servicio?: Record<string, unknown> | null;
}) {
  const guardados: Array<[unknown, unknown]> = [];
  const sets: unknown[] = [];
  const receipt =
    opciones.receipt === null
      ? null
      : {
          id: 'r1',
          servicioId: 's1',
          estado: 'PENDIENTE_REVISION',
          tipoCobro: 'reserva',
          pagoConfirmadoAt: undefined,
          ...opciones.receipt,
        };
  const servicio =
    opciones.servicio === null
      ? null
      : {
          id: 's1',
          serviceType: 'individual',
          comprobantePendiente: false,
          cobroFinalPendiente: false,
          ...opciones.servicio,
        };
  const repoDe = (entidad: unknown) => ({
    findOne: jest
      .fn()
      .mockResolvedValue(
        entidad === PaymentReceiptValidations ? receipt : servicio,
      ),
    save: jest.fn((datos: unknown) => {
      guardados.push([entidad, datos]);
      return Promise.resolve(datos);
    }),
  });
  const manager = {
    getRepository: jest.fn((entidad: unknown) => repoDe(entidad)),
    createQueryBuilder: jest.fn(() => ({
      update: jest.fn().mockReturnThis(),
      set: jest.fn((valores: unknown) => {
        sets.push(valores);
        return {
          where: jest.fn().mockReturnValue({
            execute: jest.fn().mockResolvedValue(undefined),
          }),
        };
      }),
    })),
  };
  const repoComprobantes = {
    manager: {
      transaction: jest.fn((trabajo: (m: typeof manager) => unknown) =>
        trabajo(manager),
      ),
    },
  };
  const servicio_ = Object.create(ServicesService.prototype) as ServicesService;
  Object.assign(servicio_, {
    paymentReceiptValidationsRepository: repoComprobantes,
    assertActorCanManageService: jest.fn(),
  });
  return {
    servicio: servicio_,
    guardados,
    sets,
    receipt,
    servicioEntidad: servicio,
  };
}

describe('ServicesService.markReceipt', () => {
  it('un jefe ajeno no marca un comprobante sin servicio', async () => {
    const { servicio, guardados } = armar({
      receipt: { servicioId: undefined },
      servicio: null,
    });
    Object.assign(servicio, {
      exigirAlcanceSinServicio: jest
        .fn()
        .mockRejectedValue(new ConflictException('No puedes')),
    });

    await expect(
      servicio.markReceipt('r1', { estado: 'RECHAZADO' }, {
        id: 'jefe-2',
        rol: 'jefe',
      } as never),
    ).rejects.toThrow(ConflictException);
    expect(guardados).toHaveLength(0);
  });

  it('marca el comprobante y deja el evento con quien y por que', async () => {
    const { servicio, guardados } = armar({});

    await servicio.markReceipt(
      'r1',
      { estado: 'DUPLICADO', nota: 'Ya estaba' },
      ACTOR,
    );

    const evento = guardados.find(([e]) => e === PaymentReceiptEvent)?.[1];
    expect(evento).toEqual({
      receiptId: 'r1',
      servicioId: 's1',
      estadoAnterior: 'PENDIENTE_REVISION',
      estadoNuevo: 'DUPLICADO',
      nota: 'Ya estaba',
      usuarioId: 'admin-1',
    });
    const receipt = guardados.find(
      ([e]) => e === PaymentReceiptValidations,
    )?.[1] as {
      estado: string;
    };
    expect(receipt.estado).toBe('DUPLICADO');
  });

  it('un pago confirmado que rebota libera la clave y reabre el cobro', async () => {
    const { servicio, guardados, sets, servicioEntidad } = armar({
      receipt: { estado: 'APROBADO', pagoConfirmadoAt: new Date() },
    });

    await servicio.markReceipt('r1', { estado: 'REBOTADO' }, ACTOR);

    expect(sets).toHaveLength(1);
    expect(Object.keys(sets[0] as object).sort()).toEqual([
      'idSpei',
      'pagoConfirmacionFuente',
      'pagoConfirmadoAt',
      'pagoConfirmadoPorUserId',
    ]);
    expect(servicioEntidad?.comprobantePendiente).toBe(true);
    expect(guardados.some(([e]) => e === Servicios)).toBe(true);
  });

  it('no toca un pago grupal ya aplicado', async () => {
    const { servicio } = armar({ receipt: { estado: 'PAGO_REGISTRADO' } });
    await expect(
      servicio.markReceipt('r1', { estado: 'REBOTADO' }, ACTOR),
    ).rejects.toThrow(ConflictException);
  });

  it('un posible duplicado se resuelve desde su alerta, no con la marca manual', async () => {
    const { servicio, guardados } = armar({
      receipt: { estado: 'DUPLICADO_POR_REVISAR' },
    });
    await expect(
      servicio.markReceipt('r1', { estado: 'RECHAZADO' }, ACTOR),
    ).rejects.toThrow(ConflictException);
    expect(guardados).toHaveLength(0);
  });

  it('un comprobante inexistente es 404', async () => {
    const { servicio } = armar({ receipt: null });
    await expect(
      servicio.markReceipt('r1', { estado: 'RECHAZADO' }, ACTOR),
    ).rejects.toThrow(NotFoundException);
  });

  it('marcar con el mismo estado no repite el evento', async () => {
    const { servicio, guardados } = armar({ receipt: { estado: 'DUPLICADO' } });
    await servicio.markReceipt('r1', { estado: 'DUPLICADO' }, ACTOR);
    expect(guardados).toHaveLength(0);
  });
});

describe('aviso al cliente de una transferencia marcada', () => {
  it('distingue la rebotada de la duplicada', () => {
    expect(avisoDeTransferenciaMarcada('REBOTADO', true)).toContain('rebotó');
    expect(avisoDeTransferenciaMarcada('DUPLICADO', true)).toContain(
      'duplicado',
    );
  });

  it('solo pide otro comprobante si el servicio todavia lo admite', () => {
    expect(avisoDeTransferenciaMarcada('REBOTADO', true)).toContain(
      'Envía por aquí',
    );
    expect(avisoDeTransferenciaMarcada('REBOTADO', false)).toContain(
      'Escríbenos',
    );
  });
});

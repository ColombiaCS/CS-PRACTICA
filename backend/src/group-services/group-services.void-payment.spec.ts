import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { GroupServicesService } from './group-services.service';
import { ServicePayment } from './entities/service-payment.entity';
import { ServiceGroupAudit } from './entities/service-group-audit.entity';
import { PaymentReceiptEvent } from '../services/entities/payment-receipt-event.entity';
import { PaymentReceiptValidations } from '../services/entities/payment-receipt-validation.entity';

/*
 * Anular un pago grupal ya aplicado: el pago queda rechazado (el trigger rehace
 * lo pagado), el comprobante vuelve a aprobado y la huella del pago se libera
 * para poder registrarlo de nuevo. Antes el mensaje mandaba a "revertir desde el
 * servicio" y esa ruta no existia.
 */
const ADMIN = { id: 'admin-1', rol: 'admin' } as any;
const MOTIVO = 'Se aplico al servicio equivocado';

function montar(pago: Record<string, unknown> | null, comprobante: any = null) {
  const guardados: Array<{ entidad: unknown; valor: any }> = [];
  const manager: any = {
    findOne: jest.fn((entidad: unknown) => {
      if (entidad === ServicePayment) return Promise.resolve(pago);
      if (entidad === PaymentReceiptValidations)
        return Promise.resolve(comprobante);
      return Promise.resolve(null);
    }),
    save: jest.fn((entidad: unknown, valor: any) => {
      guardados.push({ entidad, valor });
      return Promise.resolve(valor);
    }),
    create: jest.fn((_entidad: unknown, valor: any) => valor),
    query: jest.fn().mockResolvedValue([]),
  };
  const servicio = Object.create(GroupServicesService.prototype) as any;
  Object.assign(servicio, {
    dataSource: { transaction: (fn: any) => fn(manager) },
    realtime: { emitToBoss: jest.fn() },
    logger: { warn: jest.fn() },
    lockGroupService: jest.fn().mockResolvedValue({ id: 'srv-1' }),
    findService: jest.fn().mockResolvedValue({ id: 'srv-1', jefeId: 'jefe-1' }),
  });
  return { servicio, manager, guardados };
}

describe('GroupServicesService.voidPayment', () => {
  it('solo el admin anula un pago', async () => {
    const { servicio } = montar({});
    await expect(
      servicio.voidPayment('srv-1', 'pago-1', { id: 'j', rol: 'jefe' }, MOTIVO),
    ).rejects.toThrow(ForbiddenException);
  });

  it('un pago que no existe da 404', async () => {
    const { servicio } = montar(null);
    await expect(
      servicio.voidPayment('srv-1', 'pago-1', ADMIN, MOTIVO),
    ).rejects.toThrow(NotFoundException);
  });

  it('un pago ya rechazado no se anula dos veces', async () => {
    const { servicio } = montar({ id: 'pago-1', status: 'rechazado' });
    await expect(
      servicio.voidPayment('srv-1', 'pago-1', ADMIN, MOTIVO),
    ).rejects.toThrow(ConflictException);
  });

  it('rechaza el pago, libera su huella, devuelve el comprobante a aprobado y deja el asiento', async () => {
    const pago = {
      id: 'pago-1',
      status: 'aprobado',
      amount: 500,
      fingerprint: 'bbva:123',
      notes: null,
      receiptValidationId: 'comp-1',
    };
    const comprobante = { id: 'comp-1', estado: 'PAGO_REGISTRADO' };
    const { servicio, guardados, manager } = montar(pago, comprobante);

    await servicio.voidPayment('srv-1', 'pago-1', ADMIN, MOTIVO);

    expect(pago.status).toBe('rechazado');
    expect(pago.fingerprint).toBeNull();
    expect(comprobante.estado).toBe('APROBADO');
    const evento = guardados.find((g) => g.entidad === PaymentReceiptEvent);
    expect(evento?.valor).toEqual(
      expect.objectContaining({
        estadoAnterior: 'PAGO_REGISTRADO',
        estadoNuevo: 'APROBADO',
      }),
    );
    const asiento = guardados.find((g) => g.entidad === ServiceGroupAudit);
    expect(asiento?.valor).toEqual(
      expect.objectContaining({
        action: 'pago_anulado',
        reason: MOTIVO,
        before: expect.objectContaining({ fingerprint: 'bbva:123' }),
      }),
    );
    // El saldo se rehace en la misma transaccion.
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining('total_paid = total_paid'),
      ['srv-1'],
    );
  });

  it('un pago sin comprobante tambien se anula', async () => {
    const pago = {
      id: 'pago-1',
      status: 'aprobado',
      amount: 500,
      fingerprint: null,
      notes: 'efectivo',
      receiptValidationId: null,
    };
    const { servicio, guardados } = montar(pago);
    await servicio.voidPayment('srv-1', 'pago-1', ADMIN, MOTIVO);
    expect(pago.status).toBe('rechazado');
    expect(pago.notes).toContain('Anulado');
    expect(guardados.some((g) => g.entidad === PaymentReceiptEvent)).toBe(
      false,
    );
  });

  it('un fallo del aviso en tiempo real no rompe la anulacion', async () => {
    const pago = {
      id: 'pago-1',
      status: 'aprobado',
      amount: 500,
      fingerprint: null,
      notes: null,
      receiptValidationId: null,
    };
    const { servicio } = montar(pago);
    servicio.realtime.emitToBoss.mockImplementation(() => {
      throw new Error('sin canal');
    });
    await expect(
      servicio.voidPayment('srv-1', 'pago-1', ADMIN, MOTIVO),
    ).resolves.toEqual(expect.objectContaining({ id: 'srv-1' }));
  });
});

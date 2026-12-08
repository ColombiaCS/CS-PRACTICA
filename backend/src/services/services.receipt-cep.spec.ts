import { ServicesService } from './services.service';
import { PaymentReceiptValidations } from './entities/payment-receipt-validation.entity';
import { Servicios } from './entities/service.entity';
import { AuthorizedBankAccounts } from './entities/authorized-bank-account.entity';
import { PaymentReceiptEvent } from './entities/payment-receipt-event.entity';

describe('ServicesService.confirmReceiptWithCep', () => {
  const actor = { id: 'boss-1', rol: 'admin' } as any;
  const input = {
    claveRastreo: 'TEST123456',
    fechaTransferencia: '2026-10-16',
    bancoOrigen: 'Banco de prueba',
    cuentaDestinoId: 'account-1',
    monto: 1200,
  };
  let service: any;
  let receipt: any;
  let booking: any;
  let saveReceipt: jest.Mock;
  let saveService: jest.Mock;
  let query: jest.Mock;

  beforeEach(() => {
    receipt = {
      id: 'receipt-1',
      servicioId: 'service-1',
      estado: 'APROBADO',
      montoEsperado: 1200,
      tipoCobro: 'reserva',
    };
    booking = {
      id: 'service-1',
      estado: 'pendiente',
      serviceType: 'individual',
      metodoPago: 'transferencia',
      comprobantePendiente: true,
      cobroFinalPendiente: false,
    };
    saveReceipt = jest
      .fn()
      .mockImplementation((value) => Promise.resolve(value));
    saveService = jest
      .fn()
      .mockImplementation((value) => Promise.resolve(value));
    query = jest.fn().mockResolvedValue([]);
    const manager = {
      query,
      getRepository: (entity: unknown) => {
        if (entity === PaymentReceiptValidations)
          return {
            findOne: jest.fn().mockResolvedValue(receipt),
            save: saveReceipt,
          };
        if (entity === Servicios)
          return {
            findOne: jest.fn().mockResolvedValue(booking),
            save: saveService,
          };
        if (entity === AuthorizedBankAccounts)
          return {
            findOneBy: jest.fn().mockResolvedValue({
              id: 'account-1',
              activa: true,
              banco: 'Banco destino',
              clabe: '000000000000000000',
            }),
          };
        if (entity === PaymentReceiptEvent)
          return { save: jest.fn().mockResolvedValue({}) };
        throw new Error('Repositorio inesperado');
      },
    };
    service = Object.create(ServicesService.prototype);
    service.cerrarLiquidacionSiProcede = jest.fn().mockResolvedValue(undefined);
    service.paymentReceiptValidationsRepository = {
      manager: {
        transaction: (run: (value: typeof manager) => unknown) =>
          Promise.resolve(run(manager)),
      },
    };
  });

  it('confirma con CEP, audita al jefe y levanta el pago pendiente', async () => {
    await service.confirmReceiptWithCep('receipt-1', input, actor);
    expect(receipt.pagoConfirmadoPorUserId).toBe(actor.id);
    expect(receipt.pagoConfirmacionFuente).toBe('cep');
    expect(receipt.pagoConfirmadoAt).toBeInstanceOf(Date);
    expect(booking.comprobantePendiente).toBe(false);
    expect(saveReceipt).toHaveBeenCalled();
    expect(saveService).toHaveBeenCalled();
  });

  const porReferencia = {
    ...input,
    claveRastreo: undefined,
    numeroReferencia: '1234567',
  };

  it('confirma con número de referencia cuando no hay clave', async () => {
    receipt.idSpei = 'LEIDA-POR-LA-IA';
    await service.confirmReceiptWithCep('receipt-1', porReferencia, actor);
    expect(receipt.referencia).toBe('1234567');
    expect(receipt.idSpei).toBeNull();
    expect(receipt.pagoConfirmadoAt).toBeInstanceOf(Date);
  });

  it('no confirma dos veces la misma referencia, fecha y monto', async () => {
    query.mockResolvedValue([{}]);
    await expect(
      service.confirmReceiptWithCep('receipt-1', porReferencia, actor),
    ).rejects.toThrow('usa la clave de rastreo');
    expect(saveReceipt).not.toHaveBeenCalled();
  });

  it('exige clave de rastreo o número de referencia', async () => {
    await expect(
      service.confirmReceiptWithCep(
        'receipt-1',
        { ...input, claveRastreo: undefined },
        actor,
      ),
    ).rejects.toThrow('incompletos');
  });

  const porFolio = {
    ...input,
    claveRastreo: undefined,
    folio: '0044305672',
    bancoOrigen: 'Banco destino',
  };

  it('entre cuentas del mismo banco confirma el abono con el folio', async () => {
    await service.confirmReceiptWithCep('receipt-1', porFolio, actor);
    expect(receipt.pagoConfirmacionFuente).toBe('banco');
    expect(receipt.folio).toBe('0044305672');
    expect(booking.comprobantePendiente).toBe(false);
  });

  it('el folio no vale desde otro banco', async () => {
    await expect(
      service.confirmReceiptWithCep(
        'receipt-1',
        { ...porFolio, bancoOrigen: 'Mercado Pago' },
        actor,
      ),
    ).rejects.toThrow('mismo banco');
    expect(saveReceipt).not.toHaveBeenCalled();
  });

  it('no confirma un CEP por debajo del monto esperado', async () => {
    await expect(
      service.confirmReceiptWithCep(
        'receipt-1',
        { ...input, monto: 1000 },
        actor,
      ),
    ).rejects.toThrow('debe cubrir al menos');
    expect(saveReceipt).not.toHaveBeenCalled();
    expect(booking.comprobantePendiente).toBe(true);
  });

  it('no permite confirmar si falta el monto esperado', async () => {
    receipt.montoEsperado = null;
    await expect(
      service.confirmReceiptWithCep('receipt-1', input, actor),
    ).rejects.toThrow('no tiene un monto esperado');
    expect(saveReceipt).not.toHaveBeenCalled();
    expect(booking.comprobantePendiente).toBe(true);
  });

  it('cierra la revisión de imagen al confirmar el CEP', async () => {
    receipt.estado = 'PENDIENTE_REVISION';
    await service.confirmReceiptWithCep('receipt-1', input, actor);
    expect(receipt.estado).toBe('APROBADO');
  });

  it('en el cobro final sólo quita la marca del cobro final', async () => {
    receipt.tipoCobro = 'final';
    booking.cobroFinalPendiente = true;
    await service.confirmReceiptWithCep('receipt-1', input, actor);
    expect(booking.cobroFinalPendiente).toBe(false);
    expect(booking.comprobantePendiente).toBe(true);
    expect(service.cerrarLiquidacionSiProcede).toHaveBeenCalledWith(
      'service-1',
    );
  });

  it('acepta un pago de más', async () => {
    await service.confirmReceiptWithCep(
      'receipt-1',
      { ...input, monto: 1300 },
      actor,
    );
    expect(receipt.monto).toBe(1300);
    expect(booking.comprobantePendiente).toBe(false);
  });

  it('una persona puede dar por bueno lo que rechazó la IA', async () => {
    receipt.estado = 'RECHAZADO';
    await service.confirmReceiptWithCep('receipt-1', input, actor);
    expect(receipt.estado).toBe('APROBADO');
  });

  it('lo que rechazó una persona no se confirma', async () => {
    receipt.estado = 'RECHAZADO';
    receipt.revisadoPorUserId = 'boss-2';
    await expect(
      service.confirmReceiptWithCep('receipt-1', input, actor),
    ).rejects.toThrow('terminar su revisión');
  });

  it('en mixto compara con la parte pactada', async () => {
    receipt.montoEsperado = null;
    booking.metodoPago = 'mixto';
    booking.montoTransferenciaPactado = 1500;
    await expect(
      service.confirmReceiptWithCep('receipt-1', input, actor),
    ).rejects.toThrow('debe cubrir al menos');
  });

  it('en mixto sin parte pactada la fija quien comprueba el CEP', async () => {
    receipt.montoEsperado = null;
    booking.metodoPago = 'mixto';
    booking.totalFinal = 2400;
    await service.confirmReceiptWithCep('receipt-1', input, actor);
    expect(booking.montoTransferenciaPactado).toBe(1200);
    expect(booking.comprobantePendiente).toBe(false);
  });

  it('rechaza a un jefe ajeno al servicio', async () => {
    booking.jefeId = 'boss-2';
    await expect(
      service.confirmReceiptWithCep('receipt-1', input, {
        id: 'boss-1',
        rol: 'jefe',
      }),
    ).rejects.toThrow('No puedes gestionar este servicio');
    expect(saveReceipt).not.toHaveBeenCalled();
  });

  it('en grupo no inventa un pago; éste se registra después de comprobar el CEP', async () => {
    booking.serviceType = 'grupal';
    await service.confirmReceiptWithCep('receipt-1', input, actor);
    expect(saveService).not.toHaveBeenCalled();
    expect(booking.comprobantePendiente).toBe(true);
  });

  it('una cuenta de prueba no cobra un servicio real, ni al reves', async () => {
    booking.empleada = { esPrueba: true };
    await expect(
      service.confirmReceiptWithCep('receipt-1', input, actor),
    ).rejects.toThrow('Cuenta beneficiaria no autorizada');
    expect(saveReceipt).not.toHaveBeenCalled();
  });
});

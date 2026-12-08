import { montoPorTransferencia } from './monto-por-transferencia';

describe('montoPorTransferencia', () => {
  const individual = {
    serviceType: 'individual',
    metodoPago: 'transferencia',
    totalBase: 5000,
    descuentoCliente: 500,
    customerTransportCharge: 200,
    totalFinal: 6100,
  };

  it('por adelantado: base con descuento mas transporte', () => {
    expect(montoPorTransferencia(individual, 'reserva')).toBe(4700);
  });

  it('el cobro final es el total del servicio', () => {
    expect(montoPorTransferencia(individual, 'final')).toBe(6100);
  });

  it('en mixto manda la parte pactada', () => {
    const mixto = { ...individual, metodoPago: 'mixto' };
    expect(montoPorTransferencia(mixto, 'reserva')).toBeNull();
    expect(
      montoPorTransferencia(
        { ...mixto, montoTransferenciaPactado: '1500.00' },
        'final',
      ),
    ).toBe(1500);
  });

  it('en grupo es el saldo', () => {
    expect(
      montoPorTransferencia(
        { serviceType: 'grupal', pendingBalance: 3600.5 },
        'grupal',
      ),
    ).toBe(3600.5);
  });

  it('sin totales no inventa una cifra', () => {
    expect(
      montoPorTransferencia({ metodoPago: 'transferencia' }, 'reserva'),
    ).toBeNull();
  });
});

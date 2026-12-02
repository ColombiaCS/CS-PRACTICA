import { resumirEfectivoPendiente } from './cash-obligation-balance';

describe('resumirEfectivoPendiente', () => {
  it('separa lo exigible de lo provisional y descarta lo entregado', () => {
    const resumen = resumirEfectivoPendiente([
      { amount: 100, paidAmount: 40, calculationStatus: 'ready' },
      { amount: 1_019_919, paidAmount: 0, calculationStatus: 'provisional' },
      { amount: 500, paidAmount: 500, calculationStatus: 'paid' },
    ]);
    expect(resumen).toEqual({ exigible: 60, provisional: 1_019_919 });
  });

  it('suma en centavos sin arrastrar error de flotante', () => {
    const resumen = resumirEfectivoPendiente([
      { amount: '0.10', paidAmount: 0, calculationStatus: 'ready' },
      { amount: '0.20', paidAmount: 0, calculationStatus: 'ready' },
    ]);
    expect(resumen.exigible).toBe(0.3);
  });

  it('nunca devuelve saldo negativo si se abono de mas', () => {
    expect(
      resumirEfectivoPendiente([
        { amount: 10, paidAmount: 12, calculationStatus: 'ready' },
      ]),
    ).toEqual({ exigible: 0, provisional: 0 });
  });
});

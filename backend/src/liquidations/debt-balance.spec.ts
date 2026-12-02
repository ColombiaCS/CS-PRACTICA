import { deudaVivaPorEmpleada } from './debt-balance';

describe('deudaVivaPorEmpleada', () => {
  it('suma el saldo de las deudas pendientes y descuenta los abonos vivos', () => {
    const mapa = deudaVivaPorEmpleada([
      {
        employeeId: 'a',
        amount: 1000,
        status: 'pending',
        payments: [{ amount: 250.1 }, { amount: 100, deletedAt: new Date() }],
      },
      { employeeId: 'a', amount: '300.20', status: 'pending' },
      { employeeId: 'b', amount: 50, status: 'pending' },
    ]);
    // 1000 - 250.10 = 749.90, mas 300.20: 1050.10 en centavos.
    expect(mapa.get('a')).toBe(105010);
    expect(mapa.get('b')).toBe(5000);
  });

  it('ignora las saldadas y las borradas', () => {
    const mapa = deudaVivaPorEmpleada([
      { employeeId: 'a', amount: 500, status: 'paid' },
      {
        employeeId: 'a',
        amount: 500,
        status: 'pending',
        deletedAt: new Date(),
      },
    ]);
    expect(mapa.size).toBe(0);
  });

  it('nunca devuelve saldo negativo si los abonos superan la deuda', () => {
    const mapa = deudaVivaPorEmpleada([
      {
        employeeId: 'a',
        amount: 100,
        status: 'pending',
        payments: [{ amount: 150 }],
      },
    ]);
    expect(mapa.get('a')).toBe(0);
  });
});

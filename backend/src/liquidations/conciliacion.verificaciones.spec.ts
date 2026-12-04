import { VERIFICACIONES } from './conciliacion.verificaciones';

describe('verificaciones de la conciliacion', () => {
  const corteSemanal = VERIFICACIONES.find(
    (v) => v.id === 'corte-semanal-empleada',
  );

  it('el neto del corte semanal descuenta tambien el abono a deuda', () => {
    // El corte confirmado guarda neto = bruto - compensacion - abono a deuda
    // (liquidations.service); comparar sin el abono marcaba una falsa
    // discrepancia en cada semana liquidada con deuda.
    expect(corteSemanal).toBeDefined();
    expect(corteSemanal!.sql).toContain(
      'w.gross_employee_pay - w.cash_offset - w.debt_offset',
    );
    expect(corteSemanal!.titulo).toContain('abono a deuda');
  });
});

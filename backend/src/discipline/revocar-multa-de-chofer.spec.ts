import { DisciplineService } from './discipline.service';

/*
 * Revocar la multa de un chofer le devuelve lo que ya se le descontó: la
 * disciplina no calcula nada de dinero, le pide a transporte que lo devuelva.
 */
describe('DisciplineService.revokeSanction de una multa de chofer', () => {
  const ADMIN = { id: 'admin-1', rol: 'admin' } as never;

  function armar(sancion: Record<string, unknown>) {
    const devolverMultaRevocada = jest.fn().mockResolvedValue(undefined);
    const servicio = Object.create(
      DisciplineService.prototype,
    ) as DisciplineService;
    Object.assign(servicio, {
      logger: { error: jest.fn(), warn: jest.fn(), log: jest.fn() },
      sanctions: {
        findOneBy: jest.fn().mockResolvedValue(sancion),
        save: jest.fn((valor: unknown) => Promise.resolve(valor)),
      },
      dataSource: { query: jest.fn() },
      realtime: { emitToJefes: jest.fn() },
      settlements: { devolverMultaRevocada },
    });
    return { servicio, devolverMultaRevocada };
  }

  it('pide a transporte devolver lo descontado', async () => {
    const { servicio, devolverMultaRevocada } = armar({
      id: 'multa-1',
      status: 'active',
      type: 'fine',
      subjectType: 'driver',
      subjectId: 'chofer-1',
    });

    await servicio.revokeSanction(
      'multa-1',
      { reason: 'La multa fue un error de captura' },
      ADMIN,
    );

    expect(devolverMultaRevocada).toHaveBeenCalledWith(
      'multa-1',
      'admin-1',
      'La multa fue un error de captura',
    );
  });

  it('no toca el dinero del chofer al revocar una suspension', async () => {
    const { servicio, devolverMultaRevocada } = armar({
      id: 'sus-1',
      status: 'active',
      type: 'warning',
      subjectType: 'driver',
      subjectId: 'chofer-1',
    });

    await servicio.revokeSanction(
      'sus-1',
      { reason: 'Se levanta la advertencia' },
      ADMIN,
    );

    expect(devolverMultaRevocada).not.toHaveBeenCalled();
  });
});

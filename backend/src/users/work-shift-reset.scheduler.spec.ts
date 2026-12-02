import { WorkShiftResetScheduler } from './work-shift-reset.scheduler';

describe('WorkShiftResetScheduler', () => {
  it('reabre la jornada solo de los roles que tienen jornada', async () => {
    const query = jest.fn().mockResolvedValue([]);
    const dataSource = {
      // El cerrojo consultivo corre su callback sin tocar la base.
      query,
      createQueryRunner: () => ({
        connect: jest.fn(),
        query,
        release: jest.fn(),
      }),
    };
    const scheduler = new WorkShiftResetScheduler(dataSource as never);

    await (
      scheduler as unknown as { reabrirJornadas: () => Promise<void> }
    ).reabrirJornadas();

    const llamada = query.mock.calls.find(([sql]) =>
      String(sql).includes('SET en_jornada = true'),
    ) as [string, [string, string[]]];
    expect(llamada[0]).toContain('rol::text = ANY($2)');
    // El auditor nace fuera de jornada y el barrido no debe abrirsela.
    expect(llamada[1][1]).toEqual(['admin', 'jefe', 'empleada', 'chofer']);
    expect(llamada[1][1]).not.toContain('auditor');
  });
});

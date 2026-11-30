import { ReferralsService } from './referrals.service';

const REFERIDOR = 'cliente-referidor';
const AMIGO = 'cliente-amigo';

type Consulta = [string, unknown[]];

function armar(respuestas: Array<[string, unknown]>) {
  const consultas: Consulta[] = [];
  const query = jest.fn((sql: string, params: unknown[] = []) => {
    consultas.push([sql, params]);
    const hallada = respuestas.find(([fragmento]) => sql.includes(fragmento));
    return Promise.resolve(hallada ? hallada[1] : []);
  });
  const manager = { query };
  const dataSource = {
    query,
    transaction: jest.fn((trabajo: (m: typeof manager) => unknown) =>
      trabajo(manager),
    ),
  };
  const servicio = new ReferralsService(dataSource as never);
  return { servicio, manager, consultas };
}

describe('ReferralsService.vincular', () => {
  it('un codigo con formato invalido no vincula ni consulta', async () => {
    const { servicio, manager, consultas } = armar([]);
    await expect(
      servicio.vincular(manager as never, AMIGO, 'abc'),
    ).resolves.toBe('codigo_invalido');
    expect(consultas).toHaveLength(0);
  });

  it('un codigo que no existe es invalido', async () => {
    const { servicio, manager } = armar([
      ['FROM clientes WHERE codigo_referido', []],
    ]);
    await expect(
      servicio.vincular(manager as never, AMIGO, 'ABCD2345'),
    ).resolves.toBe('codigo_invalido');
  });

  it('con el ciclo lleno no admite otro referido', async () => {
    const { servicio, manager, consultas } = armar([
      ['FROM clientes WHERE codigo_referido', [{ id: REFERIDOR }]],
      ['FROM referidos', [{ total: 3 }]],
    ]);
    await expect(
      servicio.vincular(manager as never, AMIGO, 'ABCD2345'),
    ).resolves.toBe('sin_cupo');
    expect(
      consultas.some(([sql]) => sql.includes('INSERT INTO referidos')),
    ).toBe(false);
  });

  it('con cupo, enlaza al amigo con quien lo invito', async () => {
    const { servicio, manager, consultas } = armar([
      ['FROM clientes WHERE codigo_referido', [{ id: REFERIDOR }]],
      ['FROM referidos', [{ total: 2 }]],
    ]);
    await expect(
      servicio.vincular(manager as never, AMIGO, ' abcd-2345 '),
    ).resolves.toBe('vinculado');
    const insercion = consultas.find(([sql]) =>
      sql.includes('INSERT INTO referidos'),
    );
    expect(insercion?.[1]).toEqual([REFERIDOR, AMIGO]);
  });

  it('nadie se refiere a si mismo', async () => {
    const { servicio, manager } = armar([
      ['FROM clientes WHERE codigo_referido', [{ id: AMIGO }]],
    ]);
    await expect(
      servicio.vincular(manager as never, AMIGO, 'ABCD2345'),
    ).resolves.toBe('codigo_invalido');
  });
});

describe('ReferralsService.alFinalizarServicio', () => {
  it('un cliente que no fue referido no cuenta para nadie', async () => {
    const { servicio, consultas } = armar([['UPDATE referidos', []]]);
    await servicio.alFinalizarServicio(AMIGO, 's1');
    expect(consultas.some(([sql]) => sql.includes('beneficios_cliente'))).toBe(
      false,
    );
  });

  it('con menos de tres que cuadraron no hay premio', async () => {
    const { servicio, consultas } = armar([
      ['UPDATE referidos', [{ referidor_id: REFERIDOR }]],
      ["estado = 'servicio_cuadrado'", [{ id: 'r1' }, { id: 'r2' }]],
    ]);
    await servicio.alFinalizarServicio(AMIGO, 's1');
    expect(consultas.some(([sql]) => sql.includes('beneficios_cliente'))).toBe(
      false,
    );
  });

  it('con el tercero se premia al referidor con un servicio gratis', async () => {
    const { servicio, consultas } = armar([
      [
        'UPDATE referidos\n              SET estado',
        [{ referidor_id: REFERIDOR }],
      ],
      [
        "estado = 'servicio_cuadrado'",
        [{ id: 'r1' }, { id: 'r2' }, { id: 'r3' }],
      ],
      ['recompensa_otorgada_at IS NOT NULL', [{ total: 3 }]],
    ]);
    await servicio.alFinalizarServicio(AMIGO, 's1');
    const premio = consultas.find(([sql]) =>
      sql.includes('INSERT INTO beneficios_cliente'),
    );
    expect(premio?.[1]).toEqual([REFERIDOR, 'referidos_1', 90]);
  });

  it('un servicio sin cliente no hace nada', async () => {
    const { servicio, consultas } = armar([]);
    await servicio.alFinalizarServicio(null, 's1');
    expect(consultas).toHaveLength(0);
  });

  it('nunca lanza aunque la base falle', async () => {
    const dataSource = {
      query: jest.fn(),
      transaction: jest.fn().mockRejectedValue(new Error('caida')),
    };
    const servicio = new ReferralsService(dataSource as never);
    await expect(
      servicio.alFinalizarServicio(AMIGO, 's1'),
    ).resolves.toBeUndefined();
  });
});

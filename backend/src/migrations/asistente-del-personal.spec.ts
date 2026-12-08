import { AsistenteDelPersonal1900000000041 } from './1900000000041-AsistenteDelPersonal';

async function sentencias(fase: 'up' | 'down'): Promise<string[]> {
  const query = jest.fn();
  await new AsistenteDelPersonal1900000000041()[fase]({ query } as any);
  return query.mock.calls.map(([sql]) => String(sql));
}

describe('AsistenteDelPersonal migration', () => {
  it('crea las dos tablas y los indices con IF NOT EXISTS', async () => {
    const sql = (await sentencias('up')).join('\n');
    expect(sql).toContain(
      'CREATE TABLE IF NOT EXISTS "uso_asistente_personal"',
    );
    expect(sql).toContain(
      'CREATE TABLE IF NOT EXISTS "consultas_asistente_personal"',
    );
    expect(sql).toContain('PRIMARY KEY ("usuario_id", "dia")');
    expect(sql).toContain('CREATE INDEX IF NOT EXISTS');
  });

  it('ambas filas mueren con el usuario y el texto es nulable', async () => {
    const sql = (await sentencias('up')).join('\n');
    expect(sql.match(/ON DELETE CASCADE/g)).toHaveLength(2);
    expect(sql).toMatch(/"pregunta" varchar\(500\),/);
    expect(sql).toMatch(/"respuesta" varchar\(2000\),/);
  });

  it('el rollback usa IF EXISTS en todo', async () => {
    const sqls = await sentencias('down');
    expect(sqls.length).toBeGreaterThan(0);
    for (const sql of sqls) expect(sql).toContain('IF EXISTS');
  });
});

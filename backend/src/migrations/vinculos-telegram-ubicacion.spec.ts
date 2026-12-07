import { VinculosTelegramUbicacion1900000000031 } from './1900000000031-VinculosTelegramUbicacion';

async function sentencias(fase: 'up' | 'down'): Promise<string[]> {
  const query = jest.fn();
  await new VinculosTelegramUbicacion1900000000031()[fase]({ query } as any);
  return query.mock.calls.map(([sql]) => String(sql));
}

describe('VinculosTelegramUbicacion migration', () => {
  it('crea la tabla y los dos indices unicos parciales con IF NOT EXISTS', async () => {
    const sql = (await sentencias('up')).join('\n');

    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "vinculos_telegram"');
    expect(sql).toMatch(
      /CREATE UNIQUE INDEX IF NOT EXISTS "uq_vinculos_telegram_chat_id"[\s\S]*WHERE "chat_id" IS NOT NULL/,
    );
    expect(sql).toMatch(
      /CREATE UNIQUE INDEX IF NOT EXISTS "uq_vinculos_telegram_codigo_hash"[\s\S]*WHERE "codigo_hash" IS NOT NULL/,
    );
  });

  it('la fila muere con la empleada y no guarda datos personales de Telegram', async () => {
    const sql = (await sentencias('up'))[0];

    expect(sql).toContain('ON DELETE CASCADE');
    for (const prohibida of ['username', 'first_name', 'telefono', 'nombre']) {
      expect(sql).not.toContain(prohibida);
    }
  });

  it('el rollback borra solo lo suyo y con IF EXISTS', async () => {
    const sqls = await sentencias('down');

    expect(sqls).toHaveLength(3);
    for (const sql of sqls) expect(sql).toContain('IF EXISTS');
    expect(sqls.join('\n')).toContain(
      'DROP TABLE IF EXISTS "vinculos_telegram"',
    );
  });
});

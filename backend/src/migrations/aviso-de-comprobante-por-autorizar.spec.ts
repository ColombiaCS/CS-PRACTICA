import { AvisoDeComprobantePorAutorizar1900000000049 } from './1900000000049-AvisoDeComprobantePorAutorizar';

describe('AvisoDeComprobantePorAutorizar migration', () => {
  async function sqlDe(direccion: 'up' | 'down') {
    const query = jest.fn();
    const migration = new AvisoDeComprobantePorAutorizar1900000000049();
    await migration[direccion]({ query } as any);
    return query.mock.calls.map(([statement]) => String(statement)).join('\n');
  }

  it('el up es idempotente', async () => {
    const sql = await sqlDe('up');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS autorizacion_avisada_at');
    expect(sql).toContain(
      'CREATE INDEX IF NOT EXISTS idx_receipt_por_autorizar',
    );
  });

  it('el down tambien: IF EXISTS en el indice y la columna', async () => {
    const sql = await sqlDe('down');
    expect(sql).toContain('DROP INDEX IF EXISTS idx_receipt_por_autorizar');
    expect(sql).toContain('DROP COLUMN IF EXISTS autorizacion_avisada_at');
  });
});

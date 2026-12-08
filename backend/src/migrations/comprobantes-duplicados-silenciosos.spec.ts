import { ComprobantesDuplicadosSilenciosos1900000000037 } from './1900000000037-ComprobantesDuplicadosSilenciosos';

describe('ComprobantesDuplicadosSilenciosos migration', () => {
  async function sqlDe(direccion: 'up' | 'down') {
    const query = jest.fn();
    const migration = new ComprobantesDuplicadosSilenciosos1900000000037();
    await migration[direccion]({ query } as any);
    return query.mock.calls.map(([statement]) => String(statement));
  }

  it('el up es idempotente: IF NOT EXISTS en tabla e indices', async () => {
    const sql = (await sqlDe('up')).join('\n');
    expect(sql).toContain(
      'CREATE TABLE IF NOT EXISTS receipt_duplicate_incidents',
    );
    expect(sql).toContain('CREATE UNIQUE INDEX IF NOT EXISTS');
  });

  it('el down devuelve los comprobantes retenidos a su estado previo antes de borrar la tabla', async () => {
    const consultas = await sqlDe('down');
    const restaura = consultas.findIndex(
      (c) =>
        c.includes('UPDATE payment_receipt_validations') &&
        c.includes('SET estado = i.estado_previo') &&
        c.includes(`v.estado = 'DUPLICADO_POR_REVISAR'`),
    );
    const borra = consultas.findIndex((c) =>
      c.includes('DROP TABLE IF EXISTS receipt_duplicate_incidents'),
    );
    expect(restaura).toBeGreaterThan(-1);
    expect(borra).toBeGreaterThan(-1);
    expect(restaura).toBeLessThan(borra);
  });
});

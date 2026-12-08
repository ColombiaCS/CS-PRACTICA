import { AccesoExclusivoDeClientes1900000000038 } from './1900000000038-AccesoExclusivoDeClientes';

describe('AccesoExclusivoDeClientes migration', () => {
  async function sqlDe(direccion: 'up' | 'down') {
    const query = jest.fn();
    const migration = new AccesoExclusivoDeClientes1900000000038();
    await migration[direccion]({ query } as any);
    return query.mock.calls.map(([statement]) => String(statement)).join('\n');
  }

  it('rellena a los clientes existentes como concedidos y luego cierra el default', async () => {
    const sql = await sqlDe('up');
    // El orden importa: el ADD COLUMN con default concedido rellena la tabla y
    // solo despues el default pasa a en_espera.
    const agrega = sql.indexOf(`"acceso_estado" "acceso_cliente_estado"`);
    const cierra = sql.indexOf(`SET DEFAULT 'en_espera'`);
    expect(agrega).toBeGreaterThan(-1);
    expect(sql).toContain(`NOT NULL DEFAULT 'concedido'`);
    expect(sql).toContain(`NOT NULL DEFAULT 'historico'`);
    expect(cierra).toBeGreaterThan(agrega);
  });

  it('es idempotente: IF NOT EXISTS y ON CONFLICT en todo', async () => {
    const sql = await sqlDe('up');
    expect(sql).toContain('duplicate_object');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS "acceso_estado"');
    expect(sql).toContain(
      'CREATE TABLE IF NOT EXISTS "ajustes_de_acceso_cliente"',
    );
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "accesos_de_cliente"');
    expect(sql).toContain(
      'CREATE INDEX IF NOT EXISTS "idx_clientes_acceso_estado"',
    );
    expect(sql).toContain('ON CONFLICT ("id") DO NOTHING');
  });

  it('el interruptor nace apagado (modo abierto)', async () => {
    const sql = await sqlDe('up');
    expect(sql).toContain(`VALUES (1, 'abierto', true)`);
  });

  it('el rollback deshace todo con IF EXISTS', async () => {
    const sql = await sqlDe('down');
    expect(sql).toContain('DROP TABLE IF EXISTS "accesos_de_cliente"');
    expect(sql).toContain('DROP TABLE IF EXISTS "ajustes_de_acceso_cliente"');
    expect(sql).toContain('DROP COLUMN IF EXISTS "acceso_estado"');
    expect(sql).toContain('DROP TYPE IF EXISTS "acceso_cliente_estado"');
  });
});

import { MotivoEnLaBitacoraDeDinero1900000000021 } from './1900000000021-MotivoEnLaBitacoraDeDinero';
import { AjustesDeLiquidacion1900000000022 } from './1900000000022-AjustesDeLiquidacion';
import { AjustesDeChofer1900000000023 } from './1900000000023-AjustesDeChofer';

/*
 * Las migraciones se reintentan y se revierten: todas usan IF [NOT] EXISTS y
 * cada `up` tiene su `down`.
 */
async function sqlDe(migracion: {
  up: (q: never) => Promise<void>;
  down: (q: never) => Promise<void>;
}) {
  const consultas: string[] = [];
  const queryRunner = {
    query: jest.fn((sql: string) => {
      consultas.push(sql);
      return Promise.resolve();
    }),
  } as never;
  await migracion.up(queryRunner);
  const subida = consultas.splice(0).join('\n');
  await migracion.down(queryRunner);
  return { subida, bajada: consultas.join('\n') };
}

describe('migraciones de correcciones de dinero', () => {
  it('el motivo de la bitacora es idempotente y reversible', async () => {
    const { subida, bajada } = await sqlDe(
      new MotivoEnLaBitacoraDeDinero1900000000021(),
    );

    expect(subida).toContain('ADD COLUMN IF NOT EXISTS motivo text');
    expect(bajada).toContain('DROP COLUMN IF EXISTS motivo');
  });

  it('los ajustes de liquidacion son idempotentes y reversibles', async () => {
    const { subida, bajada } = await sqlDe(
      new AjustesDeLiquidacion1900000000022(),
    );

    expect(subida).toContain('adjustment_amount numeric(12,2)');
    expect(subida).toContain('ADD COLUMN IF NOT EXISTS adjusts_record_id uuid');
    expect(subida).toContain('company_percentage_override numeric(5,2)');
    expect(subida).toContain('CREATE INDEX IF NOT EXISTS');
    expect(bajada).toContain('DROP COLUMN IF EXISTS adjustment_amount');
    expect(bajada).toContain('DROP INDEX IF EXISTS');
  });

  it('los ajustes de chofer son idempotentes y reversibles', async () => {
    const { subida, bajada } = await sqlDe(new AjustesDeChofer1900000000023());

    expect(subida).toContain('CREATE TABLE IF NOT EXISTS driver_adjustments');
    expect(subida).toContain('amount numeric(12,2) NOT NULL');
    expect(subida).toContain('CHECK (amount <> 0)');
    expect(bajada).toContain('DROP TABLE IF EXISTS driver_adjustments');
  });
});

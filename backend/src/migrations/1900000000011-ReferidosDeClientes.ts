import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Referidos entre clientes.
 *
 * Cada cliente tiene un codigo (`clientes.codigo_referido`, se genera la primera
 * vez que lo pide) que comparte con sus amigos. Quien se registra con el codigo
 * queda enlazado en `referidos`; un cliente solo puede ser referido una vez
 * (`referido_id` unico). El referido pasa a `servicio_cuadrado` cuando su primer
 * servicio termina bien, y cuando tres referidos de un mismo ciclo lo logran, el
 * referidor recibe un beneficio (`beneficios_cliente`, tipo `referidos_N`).
 *
 * `recompensa_otorgada_at` marca los referidos que ya contaron para un premio:
 * mientras sea nulo pertenecen al ciclo en curso, que admite tres como maximo.
 */
export class ReferidosDeClientes1900000000011 implements MigrationInterface {
  name = 'ReferidosDeClientes1900000000011';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE clientes
        ADD COLUMN IF NOT EXISTS codigo_referido character varying(12)
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_clientes_codigo_referido
        ON clientes (codigo_referido) WHERE codigo_referido IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS referidos (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        referidor_id uuid NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
        referido_id uuid NOT NULL UNIQUE REFERENCES clientes(id) ON DELETE CASCADE,
        estado character varying(20) NOT NULL DEFAULT 'registrado'
          CHECK (estado IN ('registrado', 'servicio_cuadrado')),
        servicio_id uuid REFERENCES servicios(id) ON DELETE SET NULL,
        cuadrado_at timestamp with time zone,
        recompensa_otorgada_at timestamp with time zone,
        created_at timestamp with time zone NOT NULL DEFAULT now(),
        CONSTRAINT referidos_no_a_si_mismo CHECK (referidor_id <> referido_id)
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_referidos_referidor
        ON referidos (referidor_id, created_at DESC)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS referidos`);
    await queryRunner.query(`DROP INDEX IF EXISTS uq_clientes_codigo_referido`);
    await queryRunner.query(
      `ALTER TABLE clientes DROP COLUMN IF EXISTS codigo_referido`,
    );
  }
}

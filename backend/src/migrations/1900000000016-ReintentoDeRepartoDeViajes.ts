import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Cuenta los intentos del reparto que no encontraron chofer.
 *
 * Un viaje sin choferes con ubicacion reciente quedaba `notificado` y sin
 * chofer, y nada lo volvia a intentar: el reparto solo se disparaba al crear el
 * viaje o al vencer una oferta. El barrido reintenta con un tope y necesita
 * recordar cuantas veces lo hizo y cuando fue la ultima, para no depender de la
 * memoria de un proceso (hay mas de una replica).
 */
export class ReintentoDeRepartoDeViajes1900000000016 implements MigrationInterface {
  name = 'ReintentoDeRepartoDeViajes1900000000016';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE viajes
        ADD COLUMN IF NOT EXISTS reparto_reintentos smallint NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS reparto_ultimo_intento_at timestamptz
    `);
    // El barrido solo mira viajes sin chofer que ya fallaron una vez.
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_viajes_reparto_pendiente
        ON viajes (reparto_ultimo_intento_at)
        WHERE estado = 'notificado' AND chofer_id IS NULL
          AND reparto_ultimo_intento_at IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS idx_viajes_reparto_pendiente`,
    );
    await queryRunner.query(`
      ALTER TABLE viajes
        DROP COLUMN IF EXISTS reparto_ultimo_intento_at,
        DROP COLUMN IF EXISTS reparto_reintentos
    `);
  }
}

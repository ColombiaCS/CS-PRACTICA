import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * El asiento de dinero guarda ahora el motivo de la correccion.
 *
 * Hasta aqui el motivo viajaba dentro de `before_value` / `after_value`, o no
 * se guardaba: deshacer una liquidacion o un abono dejaba el cambio sin
 * explicacion consultable. Una columna propia permite leerlo y filtrarlo sin
 * abrir el json de cada fila.
 */
export class MotivoEnLaBitacoraDeDinero1900000000021 implements MigrationInterface {
  name = 'MotivoEnLaBitacoraDeDinero1900000000021';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE liquidation_audit_log
        ADD COLUMN IF NOT EXISTS motivo text
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE liquidation_audit_log DROP COLUMN IF EXISTS motivo
    `);
  }
}

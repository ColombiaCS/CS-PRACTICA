import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Ajustes sobre el corte de una modelo.
 *
 * Una semana ya liquidada no se reescribe: si despues se corrige un servicio o
 * el admin quiere mover dinero a favor o en contra de la modelo, la diferencia
 * se anota como un registro nuevo en la primera semana abierta.
 *
 * - `adjustment_amount`: importe con signo, positivo a favor de la modelo. Es lo
 *   unico que el calculo del corte suma de un ajuste.
 * - `adjusts_record_id`: registro que corrige, cuando el ajuste nace de un
 *   servicio. Los demas campos numericos del ajuste guardan la diferencia por
 *   campo, para que la conciliacion pueda comparar el registro base mas sus
 *   ajustes contra el servicio.
 * - `company_percentage_override`: porcentaje de la casa fijado por el admin.
 *   La resincronizacion del servicio lo respeta en vez de volver al 40 %.
 */
export class AjustesDeLiquidacion1900000000022 implements MigrationInterface {
  name = 'AjustesDeLiquidacion1900000000022';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE liquidation_records
        ADD COLUMN IF NOT EXISTS adjustment_amount numeric(12,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS adjusts_record_id uuid
          REFERENCES liquidation_records(id) ON DELETE RESTRICT,
        ADD COLUMN IF NOT EXISTS company_percentage_override numeric(5,2)
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_liquidation_records_adjusts
        ON liquidation_records (adjusts_record_id)
        WHERE adjusts_record_id IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS idx_liquidation_records_adjusts`,
    );
    await queryRunner.query(`
      ALTER TABLE liquidation_records
        DROP COLUMN IF EXISTS company_percentage_override,
        DROP COLUMN IF EXISTS adjusts_record_id,
        DROP COLUMN IF EXISTS adjustment_amount
    `);
  }
}

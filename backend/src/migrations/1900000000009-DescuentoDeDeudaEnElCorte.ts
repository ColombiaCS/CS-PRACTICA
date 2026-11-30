import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Descuento de la deuda de la empleada desde su pago semanal.
 *
 * Al confirmar el corte el admin elige que porcentaje de lo que le toca a la
 * empleada esa semana se destina a liquidar su deuda con la empresa.
 * `employee_weekly_settlements` guarda el porcentaje elegido y el importe que de
 * verdad se descontio (`debt_offset`, acotado por el saldo de la deuda), y cada
 * abono que se genera apunta al corte que lo origino (`settlement_id`) para poder
 * revertirlo con exactitud si se deshace el corte.
 *
 * `net_employee_pay` ya es lo que se le entrega: pago bruto menos el efectivo
 * pendiente menos esta deuda.
 */
export class DescuentoDeDeudaEnElCorte1900000000009 implements MigrationInterface {
  name = 'DescuentoDeDeudaEnElCorte1900000000009';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE employee_weekly_settlements
        ADD COLUMN IF NOT EXISTS debt_offset numeric(12,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS debt_percentage smallint NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`
      ALTER TABLE liquidation_payments
        ADD COLUMN IF NOT EXISTS settlement_id uuid
          REFERENCES employee_weekly_settlements(id) ON DELETE SET NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_liquidation_payments_settlement
        ON liquidation_payments (settlement_id) WHERE settlement_id IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS idx_liquidation_payments_settlement`,
    );
    await queryRunner.query(
      `ALTER TABLE liquidation_payments DROP COLUMN IF EXISTS settlement_id`,
    );
    await queryRunner.query(`
      ALTER TABLE employee_weekly_settlements
        DROP COLUMN IF EXISTS debt_percentage,
        DROP COLUMN IF EXISTS debt_offset
    `);
  }
}

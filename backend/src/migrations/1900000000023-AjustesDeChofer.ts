import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Ajustes manuales al pago de un chofer.
 *
 * Los bonos, los pagos hechos por fuera y la devolucion de una multa revocada
 * son lo mismo: un importe con signo y un motivo que el corte semanal del
 * chofer suma. Mientras `driver_settlement_id` esta vacio el ajuste sigue por
 * aplicar; al pagar el corte se engancha a el, y deshacer el corte lo libera,
 * igual que las multas.
 *
 * `sanction_id` enlaza la devolucion con la multa que la origino, para no
 * devolver dos veces la misma.
 */
export class AjustesDeChofer1900000000023 implements MigrationInterface {
  name = 'AjustesDeChofer1900000000023';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS driver_adjustments (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        driver_id uuid NOT NULL REFERENCES choferes(id) ON DELETE RESTRICT,
        amount numeric(12,2) NOT NULL CHECK (amount <> 0),
        reason text NOT NULL,
        occurred_at timestamptz NOT NULL DEFAULT now(),
        driver_settlement_id uuid REFERENCES driver_settlements(id) ON DELETE SET NULL,
        sanction_id uuid REFERENCES disciplinary_sanctions(id) ON DELETE SET NULL,
        created_by_user_id uuid NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
        created_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_driver_adjustments_driver_pending
        ON driver_adjustments (driver_id, occurred_at)
        WHERE driver_settlement_id IS NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_driver_adjustments_settlement
        ON driver_adjustments (driver_settlement_id)
        WHERE driver_settlement_id IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_driver_adjustments_sanction
        ON driver_adjustments (sanction_id)
        WHERE sanction_id IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS driver_adjustments`);
  }
}

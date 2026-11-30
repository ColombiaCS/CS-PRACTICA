import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Historial de lo que le pasa a cada comprobante de transferencia.
 *
 * Hasta ahora el estado de `payment_receipt_validations` se sobrescribia y solo
 * el flujo grupal dejaba auditoria: si una transferencia se marcaba como
 * duplicada o rebotada no quedaba rastro de quien, cuando ni por que, y cuando
 * el dinero no cuadraba no habia por donde empezar a buscar.
 *
 * `payment_receipt_events` guarda un renglon por cambio (estado anterior y
 * nuevo, quien, nota). Los estados nuevos `DUPLICADO` y `REBOTADO` no necesitan
 * migrar la columna: `estado` es un `varchar` libre.
 */
export class ControlDeTransferencias1900000000006 implements MigrationInterface {
  name = 'ControlDeTransferencias1900000000006';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS payment_receipt_events (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        receipt_id uuid NOT NULL
          REFERENCES payment_receipt_validations(id) ON DELETE CASCADE,
        servicio_id uuid REFERENCES servicios(id) ON DELETE SET NULL,
        estado_anterior character varying(50),
        estado_nuevo character varying(50) NOT NULL,
        nota character varying(300),
        usuario_id uuid REFERENCES usuarios(id) ON DELETE SET NULL,
        created_at timestamp with time zone NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_receipt_events_receipt
        ON payment_receipt_events (receipt_id, created_at DESC)
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_receipt_events_estado
        ON payment_receipt_events (estado_nuevo, created_at DESC)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS payment_receipt_events`);
  }
}

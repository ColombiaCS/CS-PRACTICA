import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * No todos los bancos muestran la clave de rastreo, y el CEP tambien se
 * consulta por numero de referencia. La referencia sola no es unica (muchos
 * bancos repiten la misma), asi que lo irrepetible es la combinacion de
 * referencia, fecha, banco emisor, cuenta y monto.
 */
export class ConfirmacionPorReferencia1900000000037 implements MigrationInterface {
  name = 'ConfirmacionPorReferencia1900000000037';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "uq_receipt_confirmed_reference"
        ON "payment_receipt_validations" (
          "referencia",
          "fecha_transferencia",
          UPPER("banco_origen"),
          (COALESCE("clabe", "cuenta_destino", '')),
          "monto"
        )
       WHERE "pago_confirmado_at" IS NOT NULL
         AND "id_spei" IS NULL
         AND "referencia" IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "uq_receipt_confirmed_reference"`,
    );
  }
}

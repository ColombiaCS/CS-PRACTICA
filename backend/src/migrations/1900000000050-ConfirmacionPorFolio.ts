import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Entre cuentas del mismo banco no hay clave ni CEP: el pago se confirma
 * viendo el abono, y lo que no se puede repetir es el folio.
 */
export class ConfirmacionPorFolio1900000000050 implements MigrationInterface {
  name = 'ConfirmacionPorFolio1900000000050';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "uq_receipt_confirmed_folio"
        ON "payment_receipt_validations" ("folio")
       WHERE "pago_confirmado_at" IS NOT NULL
         AND "pago_confirmacion_fuente" = 'banco'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "uq_receipt_confirmed_folio"`,
    );
  }
}

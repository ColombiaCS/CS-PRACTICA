import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPaymentReceiptValidations1785400000000 implements MigrationInterface {
  name = 'AddPaymentReceiptValidations1785400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Las cuentas autorizadas se dan de alta desde el panel, nunca en el codigo.
    await queryRunner.query(`
            CREATE TABLE "authorized_bank_accounts" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "banco" character varying(100) NOT NULL,
                "titular" character varying(255) NOT NULL,
                "cuenta" character varying(50),
                "ultimos4" character varying(4),
                "clabe" character varying(18),
                "alias" character varying(100),
                "activa" boolean NOT NULL DEFAULT true,
                "created_at" TIMESTAMP NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
                CONSTRAINT "PK_authorized_bank_accounts" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE TABLE "payment_receipt_validations" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "fecha_recepcion" date,
                "hora_recepcion" character varying(10),
                "cliente_telegram" character varying(255),
                "chat_id" character varying(50),
                "es_comprobante" boolean NOT NULL DEFAULT false,
                "banco_origen" character varying(100),
                "banco_destino" character varying(100),
                "titular_destino" character varying(255),
                "cuenta_destino" character varying(50),
                "clabe" character varying(18),
                "monto" numeric(10,2),
                "fecha_transferencia" character varying(50),
                "hora_transferencia" character varying(20),
                "referencia" character varying(50),
                "folio" character varying(50),
                "id_spei" character varying(100),
                "concepto" character varying(255),
                "confianza" integer,
                "estado" character varying(50),
                "observaciones" text,
                "json_ia" jsonb,
                "servicio_id" uuid,
                "created_at" TIMESTAMP NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
                CONSTRAINT "PK_payment_receipt_validations" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            ALTER TABLE "payment_receipt_validations"
            ADD CONSTRAINT "FK_payment_receipt_validations_servicio_id" FOREIGN KEY ("servicio_id") REFERENCES "servicios"("id") ON DELETE SET NULL ON UPDATE NO ACTION
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "payment_receipt_validations" DROP CONSTRAINT "FK_payment_receipt_validations_servicio_id"`,
    );
    await queryRunner.query(`DROP TABLE "payment_receipt_validations"`);
    await queryRunner.query(`DROP TABLE "authorized_bank_accounts"`);
  }
}

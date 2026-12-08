import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Marca de "ya se aviso al equipo" en cada comprobante de transferencia.
 *
 * Las transferencias no se comprueban solas: cada comprobante que llega se le
 * avisa al jefe para que lo autorice a mano. El aviso sale una sola vez por
 * comprobante aunque se reanalice o se reintente el envio, y la marca es lo que
 * lo garantiza (un UPDATE condicionado, atomico entre replicas). La lista de
 * "comprobantes por autorizar" solo cuenta los que traen la marca, asi que los
 * comprobantes anteriores a este cambio no inundan la bandeja.
 *
 * `IF [NOT] EXISTS` en todo: reintentar el despliegue es seguro.
 */
export class AvisoDeComprobantePorAutorizar1900000000049 implements MigrationInterface {
  name = 'AvisoDeComprobantePorAutorizar1900000000049';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE payment_receipt_validations
        ADD COLUMN IF NOT EXISTS autorizacion_avisada_at timestamp with time zone
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_receipt_por_autorizar
        ON payment_receipt_validations (autorizacion_avisada_at DESC)
        WHERE autorizacion_avisada_at IS NOT NULL
          AND pago_confirmado_at IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS idx_receipt_por_autorizar`);
    await queryRunner.query(`
      ALTER TABLE payment_receipt_validations
        DROP COLUMN IF EXISTS autorizacion_avisada_at
    `);
  }
}

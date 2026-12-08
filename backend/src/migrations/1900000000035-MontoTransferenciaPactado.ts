import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Cuanto del pago mixto llega por transferencia.
 *
 * Sin esta cifra el comprobante de un servicio mixto no tenia con que
 * compararse y la confirmacion del CEP lo rechazaba siempre. La captura el jefe
 * al aceptar la reserva o, si el servicio nacio sin ella, quien confirma el CEP.
 */
export class MontoTransferenciaPactado1900000000035 implements MigrationInterface {
  name = 'MontoTransferenciaPactado1900000000035';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE servicios
        ADD COLUMN IF NOT EXISTS monto_transferencia_pactado numeric(10, 2)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE servicios
        DROP COLUMN IF EXISTS monto_transferencia_pactado
    `);
  }
}

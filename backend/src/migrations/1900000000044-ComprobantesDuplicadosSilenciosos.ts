import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Incidentes de comprobantes de transferencia duplicados, detectados en
 * silencio.
 *
 * Antes un comprobante con una clave de rastreo ya usada se rechazaba y se le
 * decia al cliente, lo que le ensenaba a cambiar la captura. Ahora el
 * comprobante se acepta sin senal alguna hacia el cliente, pero queda retenido
 * (estado `DUPLICADO_POR_REVISAR`, que ningun flujo de pago reconoce) y se abre
 * un incidente para que un jefe o un admin decida: aprobarlo como pago valido o
 * descartarlo. El incidente guarda al cliente para armar su expediente.
 *
 * `receipt_id` es unico: una foto abre como mucho un incidente. Los usuarios y
 * el servicio se desvinculan al borrarse (SET NULL) para que el historial del
 * cliente sobreviva a la baja de quien lo reviso.
 *
 * `IF [NOT] EXISTS` en todo: reintentar el despliegue es seguro.
 */
export class ComprobantesDuplicadosSilenciosos1900000000044 implements MigrationInterface {
  name = 'ComprobantesDuplicadosSilenciosos1900000000044';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS receipt_duplicate_incidents (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        receipt_id uuid NOT NULL
          REFERENCES payment_receipt_validations(id) ON DELETE CASCADE,
        original_receipt_id uuid
          REFERENCES payment_receipt_validations(id) ON DELETE SET NULL,
        cliente_id uuid REFERENCES clientes(id) ON DELETE SET NULL,
        servicio_id uuid REFERENCES servicios(id) ON DELETE SET NULL,
        jefe_id uuid REFERENCES usuarios(id) ON DELETE SET NULL,
        jefe_secundario_id uuid REFERENCES usuarios(id) ON DELETE SET NULL,
        clave_rastreo character varying(100) NOT NULL,
        estado_previo character varying(50) NOT NULL,
        estado character varying(20) NOT NULL DEFAULT 'pendiente',
        resuelto_por_user_id uuid REFERENCES usuarios(id) ON DELETE SET NULL,
        resuelto_at timestamp with time zone,
        nota_resolucion character varying(500),
        created_at timestamp with time zone NOT NULL DEFAULT now(),
        CONSTRAINT ck_receipt_duplicate_estado
          CHECK (estado IN ('pendiente', 'aprobado', 'descartado'))
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_receipt_duplicate_receipt
        ON receipt_duplicate_incidents (receipt_id)
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_receipt_duplicate_pendientes
        ON receipt_duplicate_incidents (created_at DESC)
        WHERE estado = 'pendiente'
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_receipt_duplicate_cliente
        ON receipt_duplicate_incidents (cliente_id, created_at DESC)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Sin esto, borrar la tabla deja comprobantes huerfanos en
    // DUPLICADO_POR_REVISAR, un estado que ningun flujo reconoce y que nadie
    // podria resolver. Se devuelven al estado que el incidente guardo; los que
    // ya se resolvieron salieron de ese estado y no se tocan.
    await queryRunner.query(`
      UPDATE payment_receipt_validations v
         SET estado = i.estado_previo
        FROM receipt_duplicate_incidents i
       WHERE i.receipt_id = v.id
         AND v.estado = 'DUPLICADO_POR_REVISAR'
    `);
    await queryRunner.query(`DROP TABLE IF EXISTS receipt_duplicate_incidents`);
  }
}

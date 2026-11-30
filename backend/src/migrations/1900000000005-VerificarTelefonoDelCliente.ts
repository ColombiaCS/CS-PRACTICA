import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Telefono del cliente y su verificacion por SMS.
 *
 * Para recibir el descuento por instalar la app el cliente tiene que haber
 * verificado correo y telefono. `clientes.telefono` guarda el numero en E.164 y
 * `telefono_verificado_at` la fecha en que canjeo el codigo. Un indice unico
 * parcial impide que dos cuentas verifiquen el mismo numero: es lo que frena
 * que una persona abra cuentas nuevas para repetir el descuento. Los numeros sin
 * verificar si pueden repetirse, porque nadie ha demostrado que sean suyos.
 *
 * `verificaciones_telefono` solo guarda la huella del codigo, como
 * `verificaciones_correo` con el token: un volcado no permite verificar nada.
 */
export class VerificarTelefonoDelCliente1900000000005 implements MigrationInterface {
  name = 'VerificarTelefonoDelCliente1900000000005';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE clientes
        ADD COLUMN IF NOT EXISTS telefono character varying(20),
        ADD COLUMN IF NOT EXISTS telefono_verificado_at timestamp with time zone
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_clientes_telefono_verificado
        ON clientes (telefono) WHERE telefono_verificado_at IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS verificaciones_telefono (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        cliente_id uuid NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
        telefono character varying(20) NOT NULL,
        codigo_hash character(64) NOT NULL,
        expira_at timestamp with time zone NOT NULL,
        intentos smallint NOT NULL DEFAULT 0,
        usado_at timestamp with time zone,
        created_at timestamp with time zone NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_verificaciones_telefono_cliente
        ON verificaciones_telefono (cliente_id, created_at DESC)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS verificaciones_telefono`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS uq_clientes_telefono_verificado`,
    );
    await queryRunner.query(`
      ALTER TABLE clientes
        DROP COLUMN IF EXISTS telefono_verificado_at,
        DROP COLUMN IF EXISTS telefono
    `);
  }
}

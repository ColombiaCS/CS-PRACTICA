import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Acceso exclusivo de clientes, fase A: interruptor global y estado por cliente.
 *
 * Cada ficha con cuenta pasa a tener un estado de acceso (concedido, en espera,
 * rechazado, revocado). Las fichas que ya existen se rellenan como concedidas
 * con origen `historico`: encender el modo exclusivo nunca expulsa a nadie, solo
 * cambia como nacen las cuentas nuevas. Despues del relleno el DEFAULT de la
 * columna pasa a `en_espera` para que cualquier camino de insercion que se
 * olvide falle cerrado; el registro fija el estado de forma explicita.
 *
 * `ajustes_de_acceso_cliente` es un singleton (id = 1) y arranca en `abierto`:
 * con el interruptor apagado nadie nota ningun cambio. `accesos_de_cliente` es
 * la bitacora de solo insercion de cada cambio, con quien y por que.
 *
 * `IF [NOT] EXISTS` en todo: reintentar el despliegue es seguro.
 */
export class AccesoExclusivoDeClientes1900000000038 implements MigrationInterface {
  name = 'AccesoExclusivoDeClientes1900000000038';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // CREATE TYPE no admite IF NOT EXISTS: se atrapa el duplicado.
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "acceso_cliente_estado"
          AS ENUM ('concedido', 'en_espera', 'rechazado', 'revocado');
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$
    `);
    await queryRunner.query(`
      ALTER TABLE "clientes"
        ADD COLUMN IF NOT EXISTS "acceso_estado" "acceso_cliente_estado"
          NOT NULL DEFAULT 'concedido',
        ADD COLUMN IF NOT EXISTS "acceso_origen" varchar(30)
          NOT NULL DEFAULT 'historico',
        ADD COLUMN IF NOT EXISTS "acceso_actualizado_at" timestamptz,
        ADD COLUMN IF NOT EXISTS "acceso_actualizado_por" uuid
          REFERENCES "usuarios"("id") ON DELETE SET NULL
    `);
    // Ya rellenadas las filas existentes: de aqui en adelante, cerrado por defecto.
    await queryRunner.query(
      `ALTER TABLE "clientes" ALTER COLUMN "acceso_estado" SET DEFAULT 'en_espera'`,
    );
    await queryRunner.query(
      `ALTER TABLE "clientes" ALTER COLUMN "acceso_origen" SET DEFAULT 'solicitud'`,
    );
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_clientes_acceso_estado"
        ON "clientes" ("acceso_estado", "created_at" DESC)
        WHERE "usuario_id" IS NOT NULL
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "ajustes_de_acceso_cliente" (
        "id" smallint PRIMARY KEY DEFAULT 1,
        "modo" varchar(20) NOT NULL DEFAULT 'abierto',
        "lista_de_espera_abierta" boolean NOT NULL DEFAULT true,
        "updated_by_user_id" uuid REFERENCES "usuarios"("id") ON DELETE SET NULL,
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "ck_ajustes_de_acceso_cliente_singleton" CHECK ("id" = 1),
        CONSTRAINT "ck_ajustes_de_acceso_cliente_modo"
          CHECK ("modo" IN ('abierto', 'exclusivo'))
      )
    `);
    await queryRunner.query(`
      INSERT INTO "ajustes_de_acceso_cliente" ("id", "modo", "lista_de_espera_abierta")
      VALUES (1, 'abierto', true)
      ON CONFLICT ("id") DO NOTHING
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "accesos_de_cliente" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "cliente_id" uuid NOT NULL REFERENCES "clientes"("id") ON DELETE CASCADE,
        "estado_anterior" "acceso_cliente_estado",
        "estado_nuevo" "acceso_cliente_estado" NOT NULL,
        "origen" varchar(30) NOT NULL,
        "motivo" text NOT NULL,
        "actor_user_id" uuid REFERENCES "usuarios"("id") ON DELETE SET NULL,
        "created_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_accesos_de_cliente_cliente"
        ON "accesos_de_cliente" ("cliente_id", "created_at" DESC)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "accesos_de_cliente"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "ajustes_de_acceso_cliente"`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "idx_clientes_acceso_estado"`,
    );
    await queryRunner.query(`
      ALTER TABLE "clientes"
        DROP COLUMN IF EXISTS "acceso_actualizado_por",
        DROP COLUMN IF EXISTS "acceso_actualizado_at",
        DROP COLUMN IF EXISTS "acceso_origen",
        DROP COLUMN IF EXISTS "acceso_estado"
    `);
    await queryRunner.query(`DROP TYPE IF EXISTS "acceso_cliente_estado"`);
  }
}

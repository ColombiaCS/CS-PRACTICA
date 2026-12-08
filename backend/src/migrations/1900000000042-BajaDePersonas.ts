import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Baja de personas: lo que permite dar de baja en vez de borrar.
 *
 * Una persona con historial (servicios, viajes, cortes, deudas, sanciones...)
 * no se puede borrar sin romper el dinero y la auditoria. En lugar de un error
 * de clave foranea, se desactiva la cuenta (`activo = false`, que el login, el
 * catalogo y el reparto ya respetan) y se anota cuando y por que en
 * `dado_de_baja_*`. Que haya fecha es lo que distingue una baja de una cuenta
 * que solo se desactivo a mano, y lo que permite reactivarla con un toque.
 *
 * `bajas_de_personas` es la bitacora de las tres acciones (eliminacion, baja y
 * reactivacion) con su motivo. No lleva clave foranea hacia la persona porque
 * debe sobrevivir a su eliminacion; guarda el nombre tal como era.
 * `IF [NOT] EXISTS` en todo: reintentar el despliegue es seguro.
 */
export class BajaDePersonas1900000000042 implements MigrationInterface {
  name = 'BajaDePersonas1900000000042';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "usuarios"
         ADD COLUMN IF NOT EXISTS "dado_de_baja_at" timestamp with time zone,
         ADD COLUMN IF NOT EXISTS "dado_de_baja_motivo" text`,
    );
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "bajas_de_personas" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "usuario_id" uuid NOT NULL,
        "persona_tipo" varchar(20) NOT NULL,
        "persona_id" uuid NOT NULL,
        "nombre" text NOT NULL,
        "accion" varchar(20) NOT NULL,
        "motivo" text NOT NULL,
        "detalle" text,
        "actor_user_id" uuid REFERENCES "usuarios"("id") ON DELETE SET NULL,
        "registrado_at" timestamp with time zone NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_bajas_de_personas_usuario"
         ON "bajas_de_personas" ("usuario_id", "registrado_at" DESC)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "bajas_de_personas"`);
    await queryRunner.query(
      `ALTER TABLE "usuarios"
         DROP COLUMN IF EXISTS "dado_de_baja_motivo",
         DROP COLUMN IF EXISTS "dado_de_baja_at"`,
    );
  }
}

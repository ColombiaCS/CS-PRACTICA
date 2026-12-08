import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Asistente de IA del personal.
 *
 * `uso_asistente_personal` lleva el cupo diario por usuario: una fila por
 * (usuario, dia) que se incrementa con un upsert atomico, de modo que dos
 * consultas simultaneas no se cuelen por encima del limite.
 *
 * `consultas_asistente_personal` guarda cada consulta con la pregunta y la
 * respuesta ya enmascaradas, solo visibles para el admin y purgadas a los 30
 * dias. El texto es nulable para poder borrarlo sin perder las metricas.
 *
 * Ambas cuelgan del usuario con `ON DELETE CASCADE`: son datos propios del
 * usuario y no deben impedir su baja.
 */
export class AsistenteDelPersonal1900000000041 implements MigrationInterface {
  name = 'AsistenteDelPersonal1900000000041';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "uso_asistente_personal" (
        "usuario_id" uuid NOT NULL REFERENCES "usuarios"("id") ON DELETE CASCADE,
        "dia" date NOT NULL,
        "consultas" integer NOT NULL DEFAULT 0 CHECK ("consultas" >= 0),
        PRIMARY KEY ("usuario_id", "dia")
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "consultas_asistente_personal" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "usuario_id" uuid NOT NULL REFERENCES "usuarios"("id") ON DELETE CASCADE,
        "rol" varchar(20) NOT NULL,
        "pantalla" varchar(60),
        "pregunta" varchar(500),
        "respuesta" varchar(2000),
        "pantallas_sugeridas" text[] NOT NULL DEFAULT '{}',
        "resultado" varchar(20) NOT NULL
          CHECK ("resultado" IN ('respondida', 'desviada', 'sin_ia', 'limite', 'saturado', 'error')),
        "latencia_ms" integer,
        "tokens_entrada" integer,
        "tokens_salida" integer,
        "version_conocimiento" integer NOT NULL,
        "version_prompt" integer NOT NULL,
        "util" boolean,
        "created_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_consultas_asistente_created"
        ON "consultas_asistente_personal" ("created_at" DESC)
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_consultas_asistente_usuario"
        ON "consultas_asistente_personal" ("usuario_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "idx_consultas_asistente_usuario"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "idx_consultas_asistente_created"`,
    );
    await queryRunner.query(
      `DROP TABLE IF EXISTS "consultas_asistente_personal"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "uso_asistente_personal"`);
  }
}

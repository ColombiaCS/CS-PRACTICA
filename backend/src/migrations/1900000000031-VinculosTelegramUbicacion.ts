import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Vinculo de cada modelo con su chat de Telegram, que se usa solo para recibir
 * su ubicacion en vivo.
 *
 * Una fila por empleada. No guarda nombre, usuario ni telefono de Telegram: el
 * unico dato que se necesita es el `chat_id` para recibir lo que ella comparte y
 * mandarle el aviso cuando deje de hacerlo.
 *
 * El codigo de vinculacion se guarda como hash (sha256) y caduca; el indice es
 * parcial para que muchas filas sin codigo no choquen entre si. Todo con
 * `IF NOT EXISTS`: reintentar tras un fallo parcial es seguro.
 */
export class VinculosTelegramUbicacion1900000000031 implements MigrationInterface {
  name = 'VinculosTelegramUbicacion1900000000031';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "vinculos_telegram" (
         "empleada_id" uuid NOT NULL,
         "chat_id" bigint,
         "codigo_hash" character varying(64),
         "codigo_expira_at" timestamp with time zone,
         "vinculado_at" timestamp with time zone,
         "bloqueado_at" timestamp with time zone,
         "live_mensaje_id" bigint,
         "live_inicio_at" timestamp with time zone,
         "live_periodo_s" integer,
         "detenida_at" timestamp with time zone,
         "ultimo_update_at" timestamp with time zone,
         "ultima_marca_telegram" timestamp with time zone,
         "ultimo_aviso_at" timestamp with time zone,
         "avisos_en_episodio" integer NOT NULL DEFAULT 0,
         "created_at" timestamp with time zone NOT NULL DEFAULT now(),
         "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
         CONSTRAINT "pk_vinculos_telegram" PRIMARY KEY ("empleada_id"),
         CONSTRAINT "fk_vinculos_telegram_empleada" FOREIGN KEY ("empleada_id")
           REFERENCES "empleadas"("id") ON DELETE CASCADE
       )`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "uq_vinculos_telegram_chat_id"
         ON "vinculos_telegram" ("chat_id") WHERE "chat_id" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "uq_vinculos_telegram_codigo_hash"
         ON "vinculos_telegram" ("codigo_hash") WHERE "codigo_hash" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "uq_vinculos_telegram_codigo_hash"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "uq_vinculos_telegram_chat_id"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "vinculos_telegram"`);
  }
}

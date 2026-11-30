import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Condiciones y desbloqueo de los retos.
 *
 * Hasta ahora un reto solo era una competencia con ganador. Ahora el admin
 * puede poner una lista de condiciones que el personal tiene que cumplir para
 * desbloquearlo, marcar cuales cumplio cada quien y desbloquear el reto a cada
 * participante. Un reto que no pide desbloqueo (`requiere_desbloqueo` falso)
 * funciona como antes: todos sus participantes nacen desbloqueados.
 *
 * `meta_encuestas` es la condicion automatica de los retos de choferes: cuantas
 * encuestas de fin de viaje tienen que contestar dentro del periodo del reto.
 */
export class CondicionesDeRetos1900000000008 implements MigrationInterface {
  name = 'CondicionesDeRetos1900000000008';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE challenges
        ADD COLUMN IF NOT EXISTS requiere_desbloqueo boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS meta_encuestas integer
    `);
    await queryRunner.query(`
      ALTER TABLE challenge_participants
        ADD COLUMN IF NOT EXISTS desbloqueado_at timestamp with time zone,
        ADD COLUMN IF NOT EXISTS desbloqueado_por_user_id uuid
    `);
    // Los retos que ya existian no piden desbloqueo: sus participantes ya
    // competian, asi que nacen desbloqueados desde que entraron.
    await queryRunner.query(`
      UPDATE challenge_participants
         SET desbloqueado_at = created_at
       WHERE desbloqueado_at IS NULL
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS challenge_conditions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        challenge_id uuid NOT NULL
          REFERENCES challenges(id) ON DELETE CASCADE,
        texto character varying(300) NOT NULL,
        orden integer NOT NULL DEFAULT 0,
        created_at timestamp with time zone NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_challenge_conditions_challenge
        ON challenge_conditions (challenge_id, orden)
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS challenge_condition_progress (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        condition_id uuid NOT NULL
          REFERENCES challenge_conditions(id) ON DELETE CASCADE,
        participant_id uuid NOT NULL,
        cumplida_por_user_id uuid,
        cumplida_at timestamp with time zone NOT NULL DEFAULT now(),
        CONSTRAINT challenge_condition_progress_key
          UNIQUE (condition_id, participant_id)
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TABLE IF EXISTS challenge_condition_progress`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS challenge_conditions`);
    await queryRunner.query(`
      ALTER TABLE challenge_participants
        DROP COLUMN IF EXISTS desbloqueado_por_user_id,
        DROP COLUMN IF EXISTS desbloqueado_at
    `);
    await queryRunner.query(`
      ALTER TABLE challenges
        DROP COLUMN IF EXISTS meta_encuestas,
        DROP COLUMN IF EXISTS requiere_desbloqueo
    `);
  }
}

import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Bitacora de las personas: jornada, ubicacion y cambios de perfil.
 *
 * Hasta ahora solo se guardaba el estado actual: si alguien esta en jornada,
 * su ultima posicion y su perfil tal como esta hoy. Para leer la trayectoria
 * de una modelo o de un chofer hace falta lo de antes: cuantos dias abrio
 * jornada, por donde anduvo, quien le cambio la tarifa o el jefe y cuando.
 *
 * Las tres tablas se llenan con triggers y no desde el backend: la jornada la
 * cambia el boton, la reapertura automatica de cada dia y cualquier correccion
 * a mano, y la ubicacion llega por dos caminos. Un trigger no se salta
 * ninguno.
 *
 * Quien hizo un cambio de perfil no lo sabe la base; el backend lo anota
 * despues en `actor_user_id` (ver `CambiosDePerfilService`).
 */
export class BitacoraDePersonas1900000000017 implements MigrationInterface {
  name = 'BitacoraDePersonas1900000000017';

  public async up(queryRunner: QueryRunner): Promise<void> {
    /* ---------------------------------------------------------------- */
    /* Jornada                                                          */
    /* ---------------------------------------------------------------- */
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS registro_de_jornada (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        usuario_id uuid NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
        en_jornada boolean NOT NULL,
        motivo text,
        origen varchar(20) NOT NULL,
        registrado_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_registro_de_jornada_usuario
        ON registro_de_jornada (usuario_id, registrado_at DESC)
    `);
    /*
     * El boton (`WorkShiftStatusService`) siempre mueve
     * `jornada_actualizada_at`; la reapertura de cada dia no lo toca. Asi se
     * distingue quien abrio: la persona o el sistema.
     */
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION registrar_cambio_de_jornada()
      RETURNS trigger AS $$
      BEGIN
        INSERT INTO registro_de_jornada (usuario_id, en_jornada, motivo, origen)
        VALUES (
          NEW.id,
          NEW.en_jornada,
          CASE WHEN NEW.en_jornada THEN NULL ELSE NEW.jornada_motivo END,
          CASE WHEN NEW.jornada_actualizada_at IS DISTINCT FROM OLD.jornada_actualizada_at
               THEN 'persona' ELSE 'sistema' END
        );
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS trg_registro_de_jornada ON usuarios`,
    );
    await queryRunner.query(`
      CREATE TRIGGER trg_registro_de_jornada
        AFTER UPDATE OF en_jornada ON usuarios
        FOR EACH ROW
        WHEN (OLD.en_jornada IS DISTINCT FROM NEW.en_jornada)
        EXECUTE FUNCTION registrar_cambio_de_jornada()
    `);

    /* ---------------------------------------------------------------- */
    /* Ubicacion                                                        */
    /* ---------------------------------------------------------------- */
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS historial_de_ubicacion (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        sujeto_tipo varchar(10) NOT NULL,
        sujeto_id uuid NOT NULL,
        lat double precision NOT NULL,
        lng double precision NOT NULL,
        registrado_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_historial_de_ubicacion_sujeto
        ON historial_de_ubicacion (sujeto_tipo, sujeto_id, registrado_at DESC)
    `);
    /*
     * La posicion llega cada pocos segundos mientras la app esta abierta.
     * Guardarla toda seria una tabla enorme para responder "por donde anduvo":
     * se guarda un punto si pasaron 10 minutos o si se movio mas de 150 m
     * desde el ultimo. Y se olvida lo de mas de 90 dias de esa misma persona,
     * aprovechando que ya se esta escribiendo (el indice hace barato el borrado).
     */
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION registrar_ubicacion()
      RETURNS trigger AS $$
      DECLARE
        tipo varchar(10) := TG_ARGV[0];
        ultimo record;
      BEGIN
        IF NEW.ubicacion_lat IS NULL OR NEW.ubicacion_lng IS NULL THEN
          RETURN NEW;
        END IF;

        SELECT lat, lng, registrado_at INTO ultimo
          FROM historial_de_ubicacion
         WHERE sujeto_tipo = tipo AND sujeto_id = NEW.id
         ORDER BY registrado_at DESC
         LIMIT 1;

        IF ultimo IS NULL
           OR ultimo.registrado_at < now() - interval '10 minutes'
           OR calcular_distancia_haversine(
                ultimo.lat, ultimo.lng,
                NEW.ubicacion_lat::double precision, NEW.ubicacion_lng::double precision
              ) > 0.15
        THEN
          INSERT INTO historial_de_ubicacion (sujeto_tipo, sujeto_id, lat, lng)
          VALUES (tipo, NEW.id, NEW.ubicacion_lat, NEW.ubicacion_lng);

          DELETE FROM historial_de_ubicacion
           WHERE sujeto_tipo = tipo AND sujeto_id = NEW.id
             AND registrado_at < now() - interval '90 days';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);
    for (const [tabla, tipo] of [
      ['empleadas', 'empleada'],
      ['choferes', 'chofer'],
    ]) {
      await queryRunner.query(
        `DROP TRIGGER IF EXISTS trg_historial_de_ubicacion ON ${tabla}`,
      );
      await queryRunner.query(`
        CREATE TRIGGER trg_historial_de_ubicacion
          AFTER UPDATE OF ultima_ubicacion_at ON ${tabla}
          FOR EACH ROW
          WHEN (NEW.ultima_ubicacion_at IS DISTINCT FROM OLD.ultima_ubicacion_at)
          EXECUTE FUNCTION registrar_ubicacion('${tipo}')
      `);
    }

    /* ---------------------------------------------------------------- */
    /* Cambios de perfil                                                */
    /* ---------------------------------------------------------------- */
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS cambios_de_perfil (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        entidad varchar(20) NOT NULL,
        entidad_id uuid NOT NULL,
        campo varchar(60) NOT NULL,
        antes text,
        despues text,
        actor_user_id uuid REFERENCES usuarios(id) ON DELETE SET NULL,
        registrado_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_cambios_de_perfil_entidad
        ON cambios_de_perfil (entidad, entidad_id, registrado_at DESC)
    `);
    /*
     * Argumentos: la entidad y las columnas a vigilar. Una columna que empieza
     * con `*` es sensible (la contrasena, una descripcion larga, la foto): se
     * anota que cambio, sin guardar el valor.
     */
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION registrar_cambios_de_perfil()
      RETURNS trigger AS $$
      DECLARE
        i int;
        arg text;
        columna text;
        sensible boolean;
        antes jsonb := to_jsonb(OLD);
        despues jsonb := to_jsonb(NEW);
      BEGIN
        FOR i IN 1 .. TG_NARGS - 1 LOOP
          arg := TG_ARGV[i];
          sensible := left(arg, 1) = '*';
          columna := CASE WHEN sensible THEN substr(arg, 2) ELSE arg END;
          IF (antes -> columna) IS DISTINCT FROM (despues -> columna) THEN
            INSERT INTO cambios_de_perfil (entidad, entidad_id, campo, antes, despues)
            VALUES (
              TG_ARGV[0], NEW.id, columna,
              CASE WHEN sensible THEN NULL ELSE antes ->> columna END,
              CASE WHEN sensible THEN NULL ELSE despues ->> columna END
            );
          END IF;
        END LOOP;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);
    const vigiladas: Array<[string, string, string[]]> = [
      [
        'empleadas',
        'empleada',
        [
          'nombre_artistico',
          'nombre_real',
          'slug_catalogo',
          'precio_base_hora',
          'catalogo_activo',
          'jefe_id',
          'jefe_secundario_id',
          'apartment_id',
          'politica_besos',
          '*descripcion',
          '*foto_perfil_url',
        ],
      ],
      [
        'choferes',
        'chofer',
        [
          'nombre',
          'telefono',
          'vehiculo_marca',
          'vehiculo_modelo',
          'vehiculo_color',
          'vehiculo_placa',
        ],
      ],
      [
        'usuarios',
        'usuario',
        [
          'email',
          'rol',
          'activo',
          'nombre',
          'apellido',
          'telefono',
          '*password_hash',
        ],
      ],
      ['clientes', 'cliente', ['nombre', 'telefono']],
    ];
    for (const [tabla, entidad, columnas] of vigiladas) {
      const argumentos = [entidad, ...columnas]
        .map((valor) => `'${valor}'`)
        .join(', ');
      await queryRunner.query(
        `DROP TRIGGER IF EXISTS trg_cambios_de_perfil ON ${tabla}`,
      );
      await queryRunner.query(`
        CREATE TRIGGER trg_cambios_de_perfil
          AFTER UPDATE ON ${tabla}
          FOR EACH ROW
          EXECUTE FUNCTION registrar_cambios_de_perfil(${argumentos})
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const tabla of ['empleadas', 'choferes', 'usuarios', 'clientes']) {
      await queryRunner.query(
        `DROP TRIGGER IF EXISTS trg_cambios_de_perfil ON ${tabla}`,
      );
    }
    for (const tabla of ['empleadas', 'choferes']) {
      await queryRunner.query(
        `DROP TRIGGER IF EXISTS trg_historial_de_ubicacion ON ${tabla}`,
      );
    }
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS trg_registro_de_jornada ON usuarios`,
    );
    await queryRunner.query(
      `DROP FUNCTION IF EXISTS registrar_cambios_de_perfil()`,
    );
    await queryRunner.query(`DROP FUNCTION IF EXISTS registrar_ubicacion()`);
    await queryRunner.query(
      `DROP FUNCTION IF EXISTS registrar_cambio_de_jornada()`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS cambios_de_perfil`);
    await queryRunner.query(`DROP TABLE IF EXISTS historial_de_ubicacion`);
    await queryRunner.query(`DROP TABLE IF EXISTS registro_de_jornada`);
  }
}

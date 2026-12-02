import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Tres correcciones que salieron del QA en navegador.
 *
 * 1. `servicios.updated_at` solo se movia cuando el codigo se acordaba de
 *    escribirlo, y aceptar, rechazar o cancelar no lo hacian: la fila conservaba
 *    la hora de la siembra. Un disparador lo fija en cada UPDATE, igual que el
 *    resto de calculos que viven en la base.
 * 2. Las opciones de `screening_questions` sembradas eran cadenas sueltas y la
 *    evaluacion espera objetos `{ text }`: la candidata veia botones vacios.
 *    Solo se convierten las cadenas; lo que ya es objeto no se toca.
 * 3. El reglamento basico sembrado hablaba de manipular alimentos y recetas, un
 *    negocio que no es este. Se reescribe SOLO si conserva el texto original:
 *    si alguien ya lo edito desde el panel, su version manda.
 */
export class CorregirDatosSembradosDelQA1900000000012 implements MigrationInterface {
  name = 'CorregirDatosSembradosDelQA1900000000012';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION touch_servicios_updated_at() RETURNS trigger AS $$
      BEGIN
        NEW.updated_at = now();
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS trg_servicios_touch_updated_at ON servicios`,
    );
    await queryRunner.query(`
      CREATE TRIGGER trg_servicios_touch_updated_at
        BEFORE UPDATE ON servicios
        FOR EACH ROW
        EXECUTE FUNCTION touch_servicios_updated_at()
    `);

    await queryRunner.query(`
      UPDATE screening_questions
         SET options = (
           SELECT jsonb_agg(
             CASE WHEN jsonb_typeof(e.o) = 'string'
                  THEN jsonb_build_object('text', e.o #>> '{}')
                  ELSE e.o END
             ORDER BY e.n)
             FROM jsonb_array_elements(screening_questions.options)
                  WITH ORDINALITY AS e(o, n)
         )
       WHERE jsonb_typeof(options) = 'array'
         AND EXISTS (
           SELECT 1 FROM jsonb_array_elements(screening_questions.options) AS x(o)
            WHERE jsonb_typeof(x.o) = 'string')
    `);

    await queryRunner.query(
      `UPDATE employee_regulations
          SET content = $1
        WHERE id = '00000000-0000-4000-8000-000000001000'
          AND content LIKE '%manipular alimentos%'`,
      [
        '1. Sé puntual: llega a cada servicio a la hora acordada y avisa a tu jefe con tiempo si algo cambia.\n\n2. Registra todo cobro en la plataforma. No cobres ni recibas pagos por fuera del servicio registrado.\n\n3. Respeta lo pactado: la tarifa, la duración y las condiciones que autorizó tu jefe no se cambian por tu cuenta.\n\n4. Cuida tu seguridad: comparte tu ubicación cuando la plataforma lo pida y usa el botón de pánico ante cualquier riesgo.\n\n5. Trata con respeto a clientes, choferes y compañeras, y guarda la confidencialidad de los datos de las personas.',
      ],
    );

    // Preguntas y opciones: se pisan por id, y solo mientras conserven su texto
    // original, para no deshacer una edicion hecha desde el panel.
    const preguntas: Array<[string, string, string]> = [
      [
        '00000000-0000-4000-8000-000000001001',
        '¿Qué debes hacer antes de manipular alimentos?',
        '¿Qué debes hacer si vas a llegar tarde a un servicio?',
      ],
      [
        '00000000-0000-4000-8000-000000001002',
        '¿Cómo se evita la contaminación cruzada?',
        '¿Dónde debes registrar un cobro?',
      ],
      [
        '00000000-0000-4000-8000-000000001003',
        '¿Puedes cambiar una receta sin autorización?',
        '¿Puedes cambiar la tarifa o la duración pactadas por tu cuenta?',
      ],
      [
        '00000000-0000-4000-8000-000000001004',
        '¿Qué debes hacer si detectas un equipo dañado?',
        '¿Qué haces si sientes riesgo durante un servicio?',
      ],
      [
        '00000000-0000-4000-8000-000000001005',
        '¿Cómo debe mantenerse el área de trabajo?',
        '¿Cómo debes tratar los datos de clientes y compañeras?',
      ],
    ];
    for (const [id, viejo, nuevo] of preguntas) {
      await queryRunner.query(
        `UPDATE regulation_questions SET text = $1 WHERE id = $2 AND text = $3`,
        [nuevo, id, viejo],
      );
    }

    const opciones: Array<[string, string, string]> = [
      [
        '1101',
        'Lavarte las manos y usar uniforme limpio.',
        'Avisar a tu jefe con tiempo.',
      ],
      [
        '1102',
        'Revisar tu teléfono.',
        'Esperar a llegar y explicarlo después.',
      ],
      ['1103', 'Probar todos los ingredientes.', 'Cancelar sin avisar.'],
      [
        '1104',
        'Utilizando los mismos utensilios para todo.',
        'En una nota personal.',
      ],
      [
        '1105',
        'Separando ingredientes, productos y utensilios.',
        'En la plataforma, dentro del servicio.',
      ],
      [
        '1106',
        'Guardando todos los alimentos juntos.',
        'No hace falta registrarlo si es pequeño.',
      ],
      [
        '1107',
        'Sí, siempre que el cambio sea pequeño.',
        'Sí, si el cliente lo pide.',
      ],
      ['1108', 'Sí, cuando tengas prisa.', 'Sí, cuando tengas prisa.'],
      [
        '1109',
        'No, deben respetarse las recetas y medidas establecidas.',
        'No, solo con la autorización de tu jefe.',
      ],
      ['1110', 'Continuar usándolo.', 'Continuar el servicio sin decir nada.'],
      [
        '1111',
        'Reportarlo inmediatamente.',
        'Usar el botón de pánico y avisar a tu jefe.',
      ],
      ['1112', 'Guardarlo sin avisar.', 'Esperar al final del servicio.'],
      ['1113', 'Limpia y ordenada.', 'Con confidencialidad.'],
      [
        '1114',
        'Solamente limpia al terminar la semana.',
        'Compartiéndolos con quien los pida.',
      ],
      [
        '1115',
        'Con todos los utensilios sobre la mesa.',
        'Publicándolos para que todas los vean.',
      ],
    ];
    for (const [sufijo, viejo, nuevo] of opciones) {
      await queryRunner.query(
        `UPDATE regulation_options SET text = $1
          WHERE id = $2 AND text = $3`,
        [nuevo, `00000000-0000-4000-8000-00000000${sufijo}`, viejo],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Los textos y las opciones corregidos no se restauran: volver al contenido
    // de alimentos no tiene sentido. Solo se retira el disparador.
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS trg_servicios_touch_updated_at ON servicios`,
    );
    await queryRunner.query(
      `DROP FUNCTION IF EXISTS touch_servicios_updated_at()`,
    );
  }
}

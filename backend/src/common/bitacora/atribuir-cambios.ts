import { Logger } from '@nestjs/common';
import type { DataSource } from 'typeorm';

/** Una fila de `cambios_de_perfil` se identifica por entidad e id. */
export interface ObjetivoDeCambio {
  entidad: 'empleada' | 'chofer' | 'usuario' | 'cliente';
  id: string | null | undefined;
}

/** Ventana en la que un cambio sin autor se le atribuye a esta peticion. */
const VENTANA = '2 minutes';

const logger = new Logger('AtribuirCambiosDePerfil');

/**
 * Pone el autor a los cambios de perfil que el trigger acaba de registrar.
 *
 * El trigger `registrar_cambios_de_perfil` ve el antes y el despues pero no
 * sabe quien hizo la peticion. Al terminar la edicion, el controlador llama
 * aqui con el usuario de la sesion y se queda con los cambios sin autor de los
 * ultimos minutos de esa misma persona editada.
 *
 * Nunca falla la peticion: si no se puede atribuir, el cambio queda registrado
 * sin autor, que es mejor que deshacer una edicion que ya se guardo.
 */
export async function atribuirCambiosDePerfil(
  dataSource: DataSource,
  actorId: string | null | undefined,
  objetivos: ObjetivoDeCambio[],
): Promise<void> {
  const validos = objetivos.filter(
    (
      objetivo,
    ): objetivo is { entidad: ObjetivoDeCambio['entidad']; id: string } =>
      Boolean(objetivo.id),
  );
  if (!actorId || validos.length === 0) return;
  try {
    await dataSource.query(
      `UPDATE cambios_de_perfil
          SET actor_user_id = $1
        WHERE actor_user_id IS NULL
          AND registrado_at > now() - interval '${VENTANA}'
          AND (entidad, entidad_id) IN (
            SELECT * FROM unnest($2::text[], $3::uuid[])
          )`,
      [
        actorId,
        validos.map((objetivo) => objetivo.entidad),
        validos.map((objetivo) => objetivo.id),
      ],
    );
  } catch (error) {
    logger.warn(`No se pudo atribuir el cambio de perfil: ${String(error)}`);
  }
}

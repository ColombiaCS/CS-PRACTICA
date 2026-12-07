/**
 * Cuando la ubicacion de un chofer sirve para el reparto, en un solo sitio.
 *
 * El reparto ordena por cercania, y una posicion de hace horas pone primero a
 * quien ya no esta ahi: el viaje se le ofrece al que "esta a dos cuadras" y en
 * realidad cruzo la ciudad. Con la plataforma como unico canal, el portal manda
 * la posicion sola mientras esta abierto (como mucho una escritura por minuto
 * con el telefono quieto), asi que quince minutos sin noticias ya no es un
 * telefono parado: es un portal cerrado o sin permiso de ubicacion.
 *
 * Las modelos tienen ademas Telegram, donde pueden compartir su ubicacion en
 * tiempo real sin tener el portal abierto. Llega por el mismo camino y deja la
 * misma marca (`ultima_ubicacion_at`), asi que esta regla no distingue el canal:
 * el aviso de "falta tu ubicacion" salta mucho antes (3 a 14 minutos, por
 * entorno), para que a los quince minutos el viaje no tenga que esperar.
 *
 * Vive aparte, como `turno-vigente.ts`, porque la misma condicion la aplican el
 * reparto, el diagnostico de "no hay choferes" y la ficha que ve el jefe; con
 * tres copias, alguna acabaria diciendo que un chofer entra cuando no entra.
 */

/** Minutos que puede tener la ultima posicion antes de dejar de contar. */
export const MINUTOS_DE_UBICACION_FRESCA = 15;

/**
 * La misma regla evaluada en memoria, para decidir si repartir un viaje a
 * partir de la ubicacion de una modelo ya cargada (no hay consulta de choferes
 * donde meter el SQL). Usa el reloj del backend; el margen de quince minutos
 * absorbe cualquier desfase con la base.
 */
export function ubicacionEsFresca(
  ultimaUbicacionAt: Date | string | null | undefined,
  ahora: number = Date.now(),
): boolean {
  if (!ultimaUbicacionAt) return false;
  const marca = new Date(ultimaUbicacionAt).getTime();
  if (Number.isNaN(marca)) return false;
  return ahora - marca <= MINUTOS_DE_UBICACION_FRESCA * 60_000;
}

/**
 * El SQL que decide si la posicion guardada de un chofer es reciente.
 *
 * Se compara contra `now()` de PostgreSQL y no contra el reloj del backend:
 * la marca la escribe la base y la consulta corre en la base, asi que un
 * desfase entre maquinas no mueve el corte.
 *
 * Una marca nula cuenta como vieja. Es la posicion que alguien tecleo a mano
 * en el alta o en la edicion del chofer, y esa no dice donde esta ahora.
 *
 * `alias` es el de la tabla `choferes` en la consulta que lo use. No lleva
 * parametros, asi que sirve igual para el query builder y para la consulta
 * suelta.
 */
export function sqlUbicacionFresca(alias: string): string {
  return `(${alias}.ultima_ubicacion_at IS NOT NULL
    AND ${alias}.ultima_ubicacion_at >= now() - interval '${MINUTOS_DE_UBICACION_FRESCA} minutes')`;
}

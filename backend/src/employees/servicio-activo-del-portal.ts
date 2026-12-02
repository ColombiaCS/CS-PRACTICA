/**
 * Que servicio enseña la tarjeta del portal de la empleada.
 *
 * La lista llega ordenada por fecha de inicio descendente y los servicios que
 * aun no empiezan la llevan vacia, que Postgres pone primero: con un servicio
 * pendiente de aceptar y otro en curso, la tarjeta enseñaba el pendiente y
 * escondia el que la empleada tenia en marcha. Manda el que esta en curso; si no
 * hay ninguno, el primero de la lista.
 */
export function elegirServicioActivo<T extends { estado: string }>(
  candidatos: T[],
): T | undefined {
  return candidatos.find((s) => s.estado === 'en_curso') ?? candidatos[0];
}

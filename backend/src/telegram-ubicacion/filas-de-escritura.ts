/**
 * Las filas que devuelve un `UPDATE ... RETURNING` o un `DELETE ... RETURNING`
 * lanzado con `dataSource.query`.
 *
 * El driver de PostgreSQL de TypeORM no devuelve ahi la lista de filas sino un
 * par `[filas, cantidad]` (un `SELECT` o un `INSERT` si devuelven la lista). Sin
 * esta normalizacion, `resultado[0]` es la lista entera --siempre verdadera,
 * aunque no se haya tocado nada-- y un reclamo atomico "ganaria" siempre.
 */
export function filasDeEscritura<T>(resultado: unknown): T[] {
  if (
    Array.isArray(resultado) &&
    resultado.length === 2 &&
    Array.isArray(resultado[0]) &&
    typeof resultado[1] === 'number'
  ) {
    return resultado[0] as T[];
  }
  return (resultado as T[]) ?? [];
}

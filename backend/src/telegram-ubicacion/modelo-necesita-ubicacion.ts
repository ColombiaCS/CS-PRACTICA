/**
 * Quien tiene que estar compartiendo su ubicacion por Telegram, en un solo
 * sitio.
 *
 * Una modelo la necesita durante toda su jornada, no solo con un viaje activo:
 * el reparto de un servicio nuevo se decide en el momento, y si en ese instante
 * su posicion es vieja el viaje se queda esperando. Sin jornada (cerro el dia o
 * esta inactiva) no hay nada que pedirle.
 *
 * Exige vinculo y que el bot no este bloqueado: sin chat o con el bot
 * bloqueado, el unico remedio es desbloquear o reconectar, y eso ya lo dice la
 * pantalla de la modelo, no un aviso que se repite.
 *
 * Es un fragmento de SQL sin parametros: `vinculo` y `usuario` son los alias de
 * `vinculos_telegram` y `usuarios` en la consulta que lo use.
 */
export function sqlModeloNecesitaUbicacion(
  vinculo: string,
  usuario: string,
): string {
  return `(${vinculo}.chat_id IS NOT NULL
    AND ${vinculo}.bloqueado_at IS NULL
    AND ${usuario}.activo
    AND ${usuario}.en_jornada)`;
}

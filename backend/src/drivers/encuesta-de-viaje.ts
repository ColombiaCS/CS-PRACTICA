export const RESPUESTAS_DE_ENCUESTA = ['bien', 'mal'] as const;
export type RespuestaDeEncuesta = (typeof RESPUESTAS_DE_ENCUESTA)[number];

/**
 * Estrellas que equivalen a las respuestas de la encuesta de fin de viaje.
 *
 * La encuesta alimenta la misma calificacion del chofer a la empleada que ya
 * existia (`driver_to_employee`), asi que las dos respuestas se traducen a
 * estrellas: todo bien son cinco, una cosa mal son dos y las dos mal, una. Con
 * una o dos estrellas el sistema ya abre un reporte automatico, que es lo que
 * se busca cuando la empleada llego mal vestida o trato mal al chofer.
 */
export function estrellasDeEncuesta(
  vestimenta: RespuestaDeEncuesta,
  trato: RespuestaDeEncuesta,
): number {
  const malas = [vestimenta, trato].filter((r) => r === 'mal').length;
  return malas === 0 ? 5 : malas === 1 ? 2 : 1;
}

/** Texto que queda como comentario de la calificacion y se lee en la ficha. */
export function comentarioDeEncuesta(
  vestimenta: RespuestaDeEncuesta,
  trato: RespuestaDeEncuesta,
  comentario?: string | null,
): string {
  const partes = [
    `Vestimenta: ${vestimenta === 'bien' ? 'bien' : 'mal'}.`,
    `Trato al chofer: ${trato === 'bien' ? 'bien' : 'mal'}.`,
  ];
  const extra = comentario?.trim();
  if (extra) partes.push(extra);
  return partes.join(' ');
}

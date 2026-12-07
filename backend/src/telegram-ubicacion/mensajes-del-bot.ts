/**
 * Lo que dice el bot. Es neutro a proposito: el chat de Telegram queda en el
 * telefono de la modelo y puede verlo cualquiera que lo tenga en las manos, asi
 * que no lleva nombres, clientes, lugares ni importes.
 */

export const PASOS_PARA_COMPARTIR =
  'Para compartir tu ubicación: toca el clip (Adjuntar), elige Ubicación, ' +
  'luego Compartir ubicación en tiempo real y elige Hasta que la desactive.';

export const MENSAJES_DEL_BOT = {
  vinculada: 'Listo, tu Telegram quedó conectado. ' + PASOS_PARA_COMPARTIR,
  codigoInvalido:
    'Este enlace ya no sirve. Vuelve a tu portal y toca Conectar Telegram para generar uno nuevo.',
  chatYaVinculado:
    'Este Telegram ya está conectado a otra cuenta. Si es tuyo, pide que lo desvinculen primero.',
  sinVincular:
    'Este chat no está conectado a ninguna cuenta. Abre tu portal y toca Conectar Telegram.',
  ayuda: PASOS_PARA_COMPARTIR,
} as const;

/** Aviso por el bot cuando la ubicacion dejo de llegar. */
export function avisoDeUbicacion(minutosSinUbicacion: number | null): string {
  const desde =
    minutosSinUbicacion === null
      ? 'No recibimos tu ubicación todavía.'
      : `No recibimos tu ubicación desde hace ${minutosSinUbicacion} min.`;
  return (
    `${desde} Si dejaste de compartirla, vuelve a compartirla en tiempo real ` +
    'en Telegram; si la sigues compartiendo, toca Enviar ubicación actual en el bot.'
  );
}

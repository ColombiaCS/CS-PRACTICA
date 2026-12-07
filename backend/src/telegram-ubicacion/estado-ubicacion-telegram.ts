/**
 * En que anda la ubicacion por Telegram de una modelo, en un solo sitio.
 *
 * Lo leen el portal de la modelo, la ficha del admin y el aviso, y una condicion
 * copiada en tres lados acabaria diciendo cosas distintas. Es pura: recibe la
 * fila y la hora, y no toca la base.
 *
 * No se usan "coordenadas identicas" para decir que dejo de compartir: una
 * modelo parada en el mismo sitio manda siempre el mismo punto, y se le avisaria
 * por estar donde debe. Las unicas senales son que se detuvo (Telegram lo
 * informa), que el periodo de la comparticion vencio, o que no llega nada.
 */

export type EstadoUbicacionTelegram =
  'sin_vincular' | 'bloqueado' | 'compartiendo' | 'sin_compartir';

export type MotivoSinCompartir =
  'detenida' | 'vencida' | 'sin_noticias' | 'nunca';

export type VinculoParaEstado = {
  chatId: string | null;
  bloqueadoAt: Date | null;
  liveMensajeId: string | null;
  liveInicioAt: Date | null;
  livePeriodoS: number | null;
  detenidaAt: Date | null;
  ultimoUpdateAt: Date | null;
};

export type ResultadoDeEstado = {
  estado: EstadoUbicacionTelegram;
  motivo: MotivoSinCompartir | null;
};

export function estadoDeUbicacionTelegram(
  vinculo: VinculoParaEstado | null | undefined,
  silencioMin: number,
  ahora: Date = new Date(),
): ResultadoDeEstado {
  if (!vinculo || !vinculo.chatId) {
    return { estado: 'sin_vincular', motivo: null };
  }
  if (vinculo.bloqueadoAt) return { estado: 'bloqueado', motivo: null };

  const sinCompartir = (motivo: MotivoSinCompartir): ResultadoDeEstado => ({
    estado: 'sin_compartir',
    motivo,
  });

  if (!vinculo.ultimoUpdateAt && !vinculo.liveMensajeId) {
    return sinCompartir('nunca');
  }

  if (vinculo.liveMensajeId) {
    // Una comparticion nueva limpia `detenidaAt`; si sigue puesta, la ultima
    // que hubo termino por decision de la modelo.
    if (vinculo.detenidaAt) return sinCompartir('detenida');

    if (vinculo.liveInicioAt && vinculo.livePeriodoS) {
      const venceEn =
        vinculo.liveInicioAt.getTime() + vinculo.livePeriodoS * 1000;
      if (venceEn <= ahora.getTime()) return sinCompartir('vencida');
    }
  }

  const ultimo = vinculo.ultimoUpdateAt?.getTime();
  const silencio = silencioMin * 60_000;
  if (ultimo === undefined || ahora.getTime() - ultimo > silencio) {
    return sinCompartir('sin_noticias');
  }

  // Sin comparticion en vivo, una ubicacion suelta reciente no es "compartir":
  // la modelo tiene que seguir mandandola.
  if (!vinculo.liveMensajeId) return sinCompartir('sin_noticias');

  return { estado: 'compartiendo', motivo: null };
}

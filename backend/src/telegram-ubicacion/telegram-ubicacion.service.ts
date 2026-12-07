import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { describeError } from '../common/errors/error-message';
import { LocationsService } from '../locations/locations.service';
import { filasDeEscritura } from './filas-de-escritura';
import { MENSAJES_DEL_BOT } from './mensajes-del-bot';
import { TelegramApi } from './telegram-api';
import { parsearUpdate, type EventoTelegram } from './telegram-update.parser';
import { TelegramVinculoService } from './telegram-vinculo.service';

/** Updates por chat y por minuto: una ubicacion en vivo manda pocos por minuto. */
const LIMITE_POR_CHAT = 30;
const VENTANA_MS = 60_000;
/** Para que el mapa de ventanas no crezca sin fin con chats que no vuelven. */
const MAXIMO_DE_VENTANAS = 5_000;

type EventoDeUbicacion = Extract<
  EventoTelegram,
  { tipo: 'inicio_vivo' | 'ubicacion' | 'edicion' | 'detenida' }
>;

/**
 * Lo que se hace con cada update que llega de Telegram.
 *
 * Nada de aqui lanza hacia el webhook: un update que falla no puede devolver un
 * error a Telegram, que lo reintentaria sin parar. Se registra el tipo de fallo
 * --nunca el update, que lleva coordenadas-- y se sigue.
 */
@Injectable()
export class TelegramUbicacionService {
  private readonly logger = new Logger(TelegramUbicacionService.name);

  /*
   * Limite por chat. Es local a la replica y se puede perder sin consecuencia:
   * esta para que un chat que se descontrola no sature la base, no para medir.
   */
  private readonly ventanas = new Map<
    string,
    { desde: number; cuenta: number }
  >();

  constructor(
    private readonly dataSource: DataSource,
    private readonly vinculos: TelegramVinculoService,
    private readonly locations: LocationsService,
    private readonly api: TelegramApi,
  ) {}

  async procesar(update: unknown): Promise<void> {
    try {
      const evento = parsearUpdate(update);
      if (evento.tipo === 'ignorado') return;
      if (!this.permitido(evento.chatId)) return;
      await this.despachar(evento);
    } catch (error) {
      this.logger.error(
        `No se pudo procesar un update de Telegram: ${describeError(error)}`,
      );
    }
  }

  private async despachar(
    evento: Exclude<EventoTelegram, { tipo: 'ignorado' }>,
  ) {
    switch (evento.tipo) {
      case 'start':
        return evento.codigo
          ? this.vincular(evento.chatId, evento.codigo)
          : this.responderSegunVinculo(evento.chatId);
      case 'texto':
        return this.responderSegunVinculo(evento.chatId);
      case 'bloqueo':
        return this.marcarBloqueo(evento.chatId, evento.bloqueado);
      default:
        return this.guardarUbicacion(evento);
    }
  }

  private permitido(chatId: string): boolean {
    const ahora = Date.now();
    const ventana = this.ventanas.get(chatId);
    if (!ventana || ahora - ventana.desde >= VENTANA_MS) {
      if (this.ventanas.size >= MAXIMO_DE_VENTANAS) {
        for (const [clave, valor] of this.ventanas) {
          if (ahora - valor.desde >= VENTANA_MS) this.ventanas.delete(clave);
        }
      }
      this.ventanas.set(chatId, { desde: ahora, cuenta: 1 });
      return true;
    }
    ventana.cuenta += 1;
    return ventana.cuenta <= LIMITE_POR_CHAT;
  }

  private async vincular(chatId: string, codigo: string): Promise<void> {
    const resultado = await this.vinculos.consumirCodigo(chatId, codigo);
    const texto =
      resultado.resultado === 'vinculada'
        ? MENSAJES_DEL_BOT.vinculada
        : resultado.resultado === 'chat_ya_vinculado'
          ? MENSAJES_DEL_BOT.chatYaVinculado
          : MENSAJES_DEL_BOT.codigoInvalido;
    await this.responder(chatId, texto);
  }

  /** Un chat no vinculado recibe una sola pista; uno vinculado, los pasos. */
  private async responderSegunVinculo(chatId: string): Promise<void> {
    const vinculada = await this.vinculos.empleadaDelChat(chatId);
    await this.responder(
      chatId,
      vinculada ? MENSAJES_DEL_BOT.ayuda : MENSAJES_DEL_BOT.sinVincular,
    );
  }

  private async responder(chatId: string, texto: string): Promise<void> {
    try {
      await this.api.enviarMensaje(chatId, texto);
    } catch (error) {
      this.logger.warn(
        `No se pudo responder a un chat de Telegram: ${describeError(error)}`,
      );
    }
  }

  private async marcarBloqueo(
    chatId: string,
    bloqueado: boolean,
  ): Promise<void> {
    await this.dataSource.query(
      `UPDATE vinculos_telegram
          SET bloqueado_at = CASE WHEN $2::boolean THEN COALESCE(bloqueado_at, now()) END,
              updated_at = now()
        WHERE chat_id = $1`,
      [chatId, bloqueado],
    );
  }

  /**
   * Guarda lo que llego y, si es una posicion, la pasa al mapa y al reparto.
   *
   * Siempre se guarda, este o no la modelo en jornada: el aviso es el que
   * distingue la jornada, y una posicion de mas no estorba a nadie.
   *
   * Cada UPDATE lleva la guarda de orden: Telegram puede entregar fuera de
   * turno, y una edicion vieja que llega tarde no debe pisar la posicion nueva.
   * Si el chat no esta vinculado o la guarda falla no devuelve filas, y el
   * update se descarta sin ruido.
   */
  private async guardarUbicacion(evento: EventoDeUbicacion): Promise<void> {
    // La ubicacion suelta no trae mensaje ni periodo que guardar: su marca es $2.
    const marca = evento.tipo === 'ubicacion' ? '$2' : '$3';
    const guarda = `(ultima_marca_telegram IS NULL OR ultima_marca_telegram <= ${marca})`;
    const comunes = `ultimo_update_at = now(), ultima_marca_telegram = ${marca},
              bloqueado_at = NULL, updated_at = now()`;
    const resultado: unknown = await this.dataSource.query(
      evento.tipo === 'inicio_vivo'
        ? `UPDATE vinculos_telegram
              SET live_mensaje_id = $2, live_inicio_at = $3, live_periodo_s = $4,
                  detenida_at = NULL, ${comunes}
            WHERE chat_id = $1 AND ${guarda}
            RETURNING empleada_id`
        : evento.tipo === 'edicion'
          ? `UPDATE vinculos_telegram
                SET live_mensaje_id = COALESCE(live_mensaje_id, $2),
                    live_inicio_at = COALESCE(live_inicio_at, $3),
                    live_periodo_s = COALESCE(live_periodo_s, $4),
                    ${comunes}
              WHERE chat_id = $1 AND ${guarda}
              RETURNING empleada_id`
          : evento.tipo === 'detenida'
            ? `UPDATE vinculos_telegram
                  SET detenida_at = now(), ultima_marca_telegram = $3,
                      updated_at = now()
                WHERE chat_id = $1 AND live_mensaje_id = $2 AND ${guarda}
                RETURNING empleada_id`
            : `UPDATE vinculos_telegram
                  SET ${comunes}
                WHERE chat_id = $1 AND ${guarda}
                RETURNING empleada_id`,
      this.parametros(evento),
    );

    const fila = filasDeEscritura<{ empleada_id: string }>(resultado)[0];
    if (!fila || evento.tipo === 'detenida') return;

    await this.locations.registrarEmpleadaPorTelegram(
      fila.empleada_id,
      evento.lat,
      evento.lng,
      evento.chatId,
    );
  }

  private parametros(evento: EventoDeUbicacion): unknown[] {
    switch (evento.tipo) {
      case 'inicio_vivo':
      case 'edicion':
        return [evento.chatId, evento.mensajeId, evento.marca, evento.periodoS];
      case 'detenida':
        return [evento.chatId, evento.mensajeId, evento.marca];
      case 'ubicacion':
        return [evento.chatId, evento.marca];
    }
  }
}

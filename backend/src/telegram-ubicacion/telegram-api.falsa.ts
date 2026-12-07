import {
  OpcionesDeMensaje,
  TelegramApi,
  TelegramApiError,
  UpdateCrudo,
} from './telegram-api';

/**
 * Doble de la Bot API para pruebas: guarda lo que se le pide enviar y puede
 * simular que el usuario bloqueo el bot.
 */
export class TelegramApiFalsa extends TelegramApi {
  readonly activa = true;

  readonly enviados: Array<{
    chatId: string;
    texto: string;
    opciones: OpcionesDeMensaje;
  }> = [];
  webhook: { url: string; secreto: string } | null = null;
  /** Chats a los que el envio responde 403, como un bot bloqueado. */
  readonly bloqueados = new Set<string>();
  /** Lo que devolveria el siguiente `getUpdates`. */
  pendientes: UpdateCrudo[] = [];

  enviarMensaje(
    chatId: string,
    texto: string,
    opciones: OpcionesDeMensaje = {},
  ): Promise<void> {
    if (this.bloqueados.has(chatId)) {
      return Promise.reject(
        new TelegramApiError(403, 'Forbidden: bot was blocked by the user'),
      );
    }
    this.enviados.push({ chatId, texto, opciones });
    return Promise.resolve();
  }

  configurarWebhook(url: string, secreto: string): Promise<void> {
    this.webhook = { url, secreto };
    return Promise.resolve();
  }

  borrarWebhook(): Promise<void> {
    this.webhook = null;
    return Promise.resolve();
  }

  obtenerActualizaciones(): Promise<UpdateCrudo[]> {
    const actuales = this.pendientes;
    this.pendientes = [];
    return Promise.resolve(actuales);
  }
}

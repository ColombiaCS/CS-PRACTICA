import { Injectable, Logger } from '@nestjs/common';
import { TelegramConfig } from './telegram.config';

/**
 * Un fallo de la Bot API. Solo lleva el codigo y la descripcion que da
 * Telegram: nunca la URL de la peticion, que contiene el token del bot.
 */
export class TelegramApiError extends Error {
  constructor(
    readonly codigo: number | null,
    readonly descripcion: string,
  ) {
    super(`Telegram: ${descripcion}`);
    this.name = 'TelegramApiError';
  }

  /** El usuario bloqueo el bot o borro el chat: no se le puede escribir. */
  get chatInaccesible(): boolean {
    return this.codigo === 403;
  }
}

export type OpcionesDeMensaje = {
  /** Teclado con un boton que pide la ubicacion actual (request_location). */
  botonUbicacion?: boolean;
};

/** Un update sin tipar: lo valida el parser, no el cliente. */
export type UpdateCrudo = { update_id: number } & Record<string, unknown>;

/**
 * Lo que el backend necesita de la Bot API, y nada mas.
 *
 * Clase abstracta y no interfaz para poder usarla como token de inyeccion: el
 * modulo entrega la implementacion HTTP, la desactivada o, en pruebas, una
 * falsa. Ningun servicio habla con `fetch` directamente.
 */
export abstract class TelegramApi {
  /** Si hay un bot detras. Con `false` los metodos no hacen nada. */
  abstract readonly activa: boolean;

  abstract enviarMensaje(
    chatId: string,
    texto: string,
    opciones?: OpcionesDeMensaje,
  ): Promise<void>;

  abstract configurarWebhook(url: string, secreto: string): Promise<void>;

  abstract borrarWebhook(): Promise<void>;

  abstract obtenerActualizaciones(
    offset: number | undefined,
    esperaSegundos: number,
  ): Promise<UpdateCrudo[]>;
}

/** Los tipos de update que se piden: nada mas llega, nada mas se procesa. */
export const UPDATES_PERMITIDOS = [
  'message',
  'edited_message',
  'my_chat_member',
];

/** Cliente de la Bot API con `fetch` nativo. */
@Injectable()
export class TelegramApiHttp extends TelegramApi {
  readonly activa = true;
  private readonly logger = new Logger(TelegramApiHttp.name);

  constructor(private readonly config: TelegramConfig) {
    super();
  }

  async enviarMensaje(
    chatId: string,
    texto: string,
    opciones: OpcionesDeMensaje = {},
  ): Promise<void> {
    await this.llamar('sendMessage', {
      chat_id: chatId,
      text: texto,
      reply_markup: opciones.botonUbicacion
        ? {
            keyboard: [
              [{ text: 'Enviar ubicación actual', request_location: true }],
            ],
            resize_keyboard: true,
          }
        : undefined,
    });
  }

  async configurarWebhook(url: string, secreto: string): Promise<void> {
    await this.llamar('setWebhook', {
      url,
      secret_token: secreto,
      allowed_updates: UPDATES_PERMITIDOS,
    });
  }

  async borrarWebhook(): Promise<void> {
    await this.llamar('deleteWebhook', {});
  }

  async obtenerActualizaciones(
    offset: number | undefined,
    esperaSegundos: number,
  ): Promise<UpdateCrudo[]> {
    const resultado = await this.llamar(
      'getUpdates',
      {
        offset,
        timeout: esperaSegundos,
        allowed_updates: UPDATES_PERMITIDOS,
      },
      esperaSegundos * 1000,
    );
    return Array.isArray(resultado) ? (resultado as UpdateCrudo[]) : [];
  }

  /**
   * Una llamada a la Bot API.
   *
   * La URL lleva el token, asi que ni se registra ni sale en ningun error: lo
   * unico que se propaga es el codigo y la descripcion que devuelve Telegram.
   */
  private async llamar(
    metodo: string,
    cuerpo: Record<string, unknown>,
    esperaExtraMs = 0,
  ): Promise<unknown> {
    let respuesta: Response;
    try {
      respuesta = await fetch(
        `https://api.telegram.org/bot${this.config.token}/${metodo}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(cuerpo),
          signal: AbortSignal.timeout(10_000 + esperaExtraMs),
        },
      );
    } catch {
      // El error original puede arrastrar la URL: se descarta a proposito.
      throw new TelegramApiError(null, `sin respuesta en ${metodo}`);
    }

    const datos = (await respuesta.json().catch(() => null)) as {
      ok?: boolean;
      result?: unknown;
      error_code?: number;
      description?: string;
    } | null;

    if (!respuesta.ok || !datos?.ok) {
      const error = new TelegramApiError(
        datos?.error_code ?? respuesta.status,
        datos?.description ?? `HTTP ${respuesta.status} en ${metodo}`,
      );
      this.logger.warn(`${metodo} fallo: ${error.descripcion}`);
      throw error;
    }
    return datos.result;
  }
}

/** Sin bot: todo es un no-op, y el sistema funciona con la ubicacion web. */
@Injectable()
export class TelegramApiDesactivada extends TelegramApi {
  readonly activa = false;

  enviarMensaje(): Promise<void> {
    return Promise.resolve();
  }

  configurarWebhook(): Promise<void> {
    return Promise.resolve();
  }

  borrarWebhook(): Promise<void> {
    return Promise.resolve();
  }

  obtenerActualizaciones(): Promise<UpdateCrudo[]> {
    return Promise.resolve([]);
  }
}

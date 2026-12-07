import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * desactivado: no hay bot; el reparto sigue con la ubicacion del navegador.
 * webhook: produccion, Telegram llama al backend.
 * polling: desarrollo local, sin URL publica; el backend pregunta a Telegram.
 */
export type TelegramModo = 'desactivado' | 'webhook' | 'polling';

/** Lo que se espera sin noticias antes de avisar, y su rango permitido. */
export const SILENCIO_POR_DEFECTO_MIN = 10;
export const SILENCIO_MINIMO_MIN = 3;
/** Tope por debajo de `MINUTOS_DE_UBICACION_FRESCA`: avisar despues no sirve. */
export const SILENCIO_MAXIMO_MIN = 14;
export const REAVISO_POR_DEFECTO_MIN = 10;
/** Avisos por episodio: mas que esto es insistir a quien ya lo sabe. */
export const MAXIMO_AVISOS_POR_EPISODIO = 3;

/**
 * La configuracion de Telegram, leida una vez y con su valor por defecto.
 *
 * El esquema Joi de `AppModule` ya valido y completo las variables; aqui solo
 * se agrupan para que ningun servicio lea `ConfigService` suelto.
 */
@Injectable()
export class TelegramConfig {
  readonly modo: TelegramModo;
  readonly token: string;
  readonly botUsername: string;
  readonly webhookSecret: string;
  readonly silencioMin: number;
  readonly reavisoMin: number;
  readonly maxAvisos = MAXIMO_AVISOS_POR_EPISODIO;
  /** Origen publico del frontend: Telegram llama a `<webUrl>/api/telegram/webhook`. */
  readonly webUrl: string;
  /** Los ciclos periodicos no arrancan en pruebas: se lanzan a mano. */
  readonly cicloActivo: boolean;

  constructor(config: ConfigService) {
    this.modo = config.get<TelegramModo>('TELEGRAM_MODO') ?? 'desactivado';
    this.token = config.get<string>('TELEGRAM_BOT_TOKEN') ?? '';
    this.botUsername = (config.get<string>('TELEGRAM_BOT_USERNAME') ?? '')
      .trim()
      .replace(/^@/, '');
    this.webhookSecret = config.get<string>('TELEGRAM_WEBHOOK_SECRET') ?? '';
    this.silencioMin = Number(
      config.get<number>('TELEGRAM_UBICACION_SILENCIO_MIN') ??
        SILENCIO_POR_DEFECTO_MIN,
    );
    this.reavisoMin = Number(
      config.get<number>('TELEGRAM_UBICACION_REAVISO_MIN') ??
        REAVISO_POR_DEFECTO_MIN,
    );
    // WEB_URL admite varios origenes separados por coma (CORS): el primero es
    // el publico.
    this.webUrl = (config.get<string>('WEB_URL') ?? '').split(',')[0].trim();
    this.cicloActivo = config.get<string>('NODE_ENV') !== 'test';
  }

  get activo(): boolean {
    return this.modo !== 'desactivado';
  }
}

import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { describeError } from '../common/errors/error-message';
import {
  ADVISORY_LOCKS,
  withAdvisoryLock,
} from '../common/scheduling/advisory-lock';
import { TelegramApi } from './telegram-api';
import { TelegramUbicacionService } from './telegram-ubicacion.service';
import { TelegramConfig } from './telegram.config';

/** Espera de cada `getUpdates`: Telegram contesta antes si llega algo. */
const ESPERA_DEL_SONDEO_S = 25;
const PAUSA_TRAS_FALLO_MS = 5_000;

/**
 * Por donde le llegan los updates al backend.
 *
 * En `webhook` registra la URL en Telegram al arrancar; en `polling` --desarrollo
 * local, sin URL publica-- pregunta a Telegram en bucle. Con `desactivado` no
 * hace nada.
 *
 * Un fallo de Telegram al arrancar no tumba el backend: la ubicacion por el
 * navegador sigue funcionando, y el aviso queda en el registro.
 */
@Injectable()
export class TelegramEntradaService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(TelegramEntradaService.name);
  private detenido = false;
  private offset: number | undefined;

  constructor(
    private readonly config: TelegramConfig,
    private readonly api: TelegramApi,
    private readonly ubicacion: TelegramUbicacionService,
    private readonly dataSource: DataSource,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (this.config.modo === 'webhook') {
      await this.registrarWebhook();
    } else if (this.config.modo === 'polling') {
      await this.api.borrarWebhook().catch((error: unknown) => {
        this.logger.warn(
          `No se pudo quitar el webhook: ${describeError(error)}`,
        );
      });
      void this.sondear();
    }
  }

  onModuleDestroy(): void {
    this.detenido = true;
  }

  /** Telegram llama a la URL publica del frontend, que reenvia al backend. */
  async registrarWebhook(): Promise<void> {
    const url = `${this.config.webUrl}/api/telegram/webhook`;
    try {
      await this.api.configurarWebhook(url, this.config.webhookSecret);
      this.logger.log(`Webhook de Telegram registrado en ${url}`);
    } catch (error) {
      this.logger.error(
        `No se pudo registrar el webhook de Telegram: ${describeError(error)}`,
      );
    }
  }

  /**
   * Un `getUpdates` por vuelta, cada uno bajo el advisory lock: dos replicas en
   * polling se estorbarian --Telegram solo entrega a un consumidor-- y se
   * llevarian cada una la mitad de los updates.
   */
  private async sondear(): Promise<void> {
    while (!this.detenido) {
      let hizoLaVuelta = false;
      try {
        hizoLaVuelta = await withAdvisoryLock(
          this.dataSource,
          ADVISORY_LOCKS.telegramPolling,
          () => this.unaVuelta(),
        );
      } catch (error) {
        this.logger.warn(`Fallo el sondeo: ${describeError(error)}`);
      }
      if (!hizoLaVuelta) await this.pausa(PAUSA_TRAS_FALLO_MS);
    }
  }

  /** Una vuelta del sondeo: pide los updates pendientes y los procesa en orden. */
  async unaVuelta(): Promise<void> {
    const updates = await this.api.obtenerActualizaciones(
      this.offset,
      ESPERA_DEL_SONDEO_S,
    );
    for (const update of updates) {
      await this.ubicacion.procesar(update);
      this.offset = update.update_id + 1;
    }
  }

  private pausa(ms: number): Promise<void> {
    return new Promise((resolver) => {
      const t = setTimeout(resolver, ms);
      t.unref?.();
    });
  }
}

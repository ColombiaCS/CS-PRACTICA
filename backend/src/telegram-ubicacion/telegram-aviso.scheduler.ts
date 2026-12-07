import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { describeError } from '../common/errors/error-message';
import {
  ADVISORY_LOCKS,
  withAdvisoryLock,
} from '../common/scheduling/advisory-lock';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeEventsService } from '../realtime/realtime.service';
import { sqlModeloNecesitaUbicacion } from './modelo-necesita-ubicacion';
import { filasDeEscritura } from './filas-de-escritura';
import { avisoDeUbicacion } from './mensajes-del-bot';
import { TelegramApi, TelegramApiError } from './telegram-api';
import { TelegramConfig } from './telegram.config';

/** Cada cuanto se revisa. Mucho menos que el silencio, para no llegar tarde. */
const CADA_MS = 60_000;

/** Tag del push: el aviso nuevo reemplaza al anterior en la pantalla. */
export const TAG_UBICACION_MODELO = 'ubicacion-modelo';
export const EVENTO_UBICACION_POR_TELEGRAM = 'EMPLOYEE_TELEGRAM_UBICACION';

type Candidata = {
  empleada_id: string;
  chat_id: string;
  usuario_id: string;
  jefe_id: string | null;
  ultima_ubicacion_at: Date | null;
};

/**
 * Avisa a la modelo en jornada cuya ubicacion dejo de llegar.
 *
 * Cuenta la ubicacion de cualquier via (`empleadas.ultima_ubicacion_at`): si
 * llega por el navegador, el aviso por Telegram sobra. La condicion de quien la
 * necesita esta en `sqlModeloNecesitaUbicacion`.
 *
 * Los avisos de un mismo episodio de silencio estan acotados: se reclaman con un
 * UPDATE atomico que respeta el enfriamiento y el maximo, de modo que dos
 * replicas --o un reintento-- no avisan dos veces. El episodio termina cuando
 * llega una ubicacion despues del ultimo aviso.
 */
@Injectable()
export class TelegramAvisoScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TelegramAvisoScheduler.name);
  private timer?: ReturnType<typeof setInterval>;
  private running = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly config: TelegramConfig,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeEventsService,
    private readonly api: TelegramApi,
  ) {}

  onModuleInit() {
    // En pruebas el ciclo se lanza a mano: un temporizador suelto competiria
    // con la prueba por el mismo aviso.
    if (!this.config.cicloActivo) return;
    this.timer = setInterval(() => void this.runCycle(), CADA_MS);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async runCycle(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      // Sin el lock, dos replicas reclamarian candidatas distintas a la vez y la
      // misma modelo recibiria el aviso de las dos en la misma vuelta.
      await withAdvisoryLock(
        this.dataSource,
        ADVISORY_LOCKS.telegramUbicacionAviso,
        () => this.avisarSinUbicacion(),
      );
    } catch (error) {
      this.logger.error(`Error en el ciclo de avisos: ${describeError(error)}`);
    } finally {
      this.running = false;
    }
  }

  private async avisarSinUbicacion(): Promise<void> {
    const candidatas: Candidata[] = await this.dataSource.query(
      `SELECT v.empleada_id, v.chat_id, e.usuario_id, e.jefe_id,
              e.ultima_ubicacion_at
         FROM vinculos_telegram v
         JOIN empleadas e ON e.id = v.empleada_id
         JOIN usuarios u ON u.id = e.usuario_id
        WHERE ${sqlModeloNecesitaUbicacion('v', 'u')}
          AND v.vinculado_at < now() - make_interval(mins => $1)
          AND (e.ultima_ubicacion_at IS NULL
               OR e.ultima_ubicacion_at < now() - make_interval(mins => $1))`,
      [this.config.silencioMin],
    );

    for (const candidata of candidatas) {
      // Un fallo con una no puede dejar sin aviso a las demas.
      try {
        await this.avisar(candidata);
      } catch (error) {
        this.logger.error(
          `No se pudo avisar a una modelo sin ubicacion: ${describeError(error)}`,
        );
      }
    }
  }

  private async avisar(candidata: Candidata): Promise<void> {
    const reclamo = await this.reclamar(candidata.empleada_id);
    if (!reclamo) return;

    const minutos = candidata.ultima_ubicacion_at
      ? Math.floor(
          (Date.now() - new Date(candidata.ultima_ubicacion_at).getTime()) /
            60_000,
        )
      : null;
    const texto = avisoDeUbicacion(minutos);
    const evento = {
      type: EVENTO_UBICACION_POR_TELEGRAM,
      empleadaId: candidata.empleada_id,
      minutosSinUbicacion: minutos,
    };

    // Sin `tipo`: es un aviso de nivel 1, que no se puede silenciar. Quien no
    // comparte su ubicacion no recibe viajes.
    await this.notifications.notificar(candidata.usuario_id, {
      titulo: 'Comparte tu ubicación',
      cuerpo: texto,
      url: '/empleada/portal',
      tag: TAG_UBICACION_MODELO,
      requireInteraction: true,
      relatedEntityId: candidata.empleada_id,
      dedupeKey: `employee:telegram_ubicacion:${candidata.empleada_id}:${reclamo.epoca}`,
    });
    this.realtime.emitToEmployee(candidata.empleada_id, evento);
    // Al jefe solo en el primer aviso del episodio: los demas son insistencia
    // con la modelo, no noticia nueva para el.
    if (reclamo.avisos === 1) {
      this.realtime.emitToBoss(candidata.jefe_id, evento);
    }

    await this.avisarPorElBot(candidata, texto);
  }

  /**
   * Reclama un aviso del episodio, o nada.
   *
   * Un episodio es nuevo si nunca se aviso o si llego una ubicacion despues del
   * ultimo aviso (por cualquier via); entonces el contador vuelve a uno. Dentro
   * de un episodio solo se reaviso pasado el enfriamiento y sin pasar del tope.
   */
  private async reclamar(
    empleadaId: string,
  ): Promise<{ avisos: number; epoca: number } | null> {
    const nuevo = `(v.ultimo_aviso_at IS NULL
      OR (e.ultima_ubicacion_at IS NOT NULL
          AND e.ultima_ubicacion_at > v.ultimo_aviso_at))`;
    const filas = filasDeEscritura<{ avisos: number; aviso_at: Date }>(
      await this.dataSource.query(
        `UPDATE vinculos_telegram v
            SET avisos_en_episodio =
                  CASE WHEN ${nuevo} THEN 1 ELSE v.avisos_en_episodio + 1 END,
                ultimo_aviso_at = now(), updated_at = now()
           FROM empleadas e
          WHERE v.empleada_id = $1 AND e.id = v.empleada_id
            AND (${nuevo}
                 OR (v.avisos_en_episodio < $3
                     AND v.ultimo_aviso_at < now() - make_interval(mins => $2)))
        RETURNING v.avisos_en_episodio AS avisos, v.ultimo_aviso_at AS aviso_at`,
        [empleadaId, this.config.reavisoMin, this.config.maxAvisos],
      ),
    );
    const fila = filas[0];
    return fila
      ? { avisos: fila.avisos, epoca: new Date(fila.aviso_at).getTime() }
      : null;
  }

  /** Segundo canal: el propio bot, con el boton que pide la ubicacion actual. */
  private async avisarPorElBot(
    candidata: Candidata,
    texto: string,
  ): Promise<void> {
    if (!this.api.activa) return;
    try {
      await this.api.enviarMensaje(candidata.chat_id, texto, {
        botonUbicacion: true,
      });
    } catch (error) {
      if (error instanceof TelegramApiError && error.chatInaccesible) {
        // El bot esta bloqueado: se anota para que la pantalla de la modelo lo
        // diga y no se le vuelva a escribir.
        await this.dataSource.query(
          `UPDATE vinculos_telegram
              SET bloqueado_at = COALESCE(bloqueado_at, now()), updated_at = now()
            WHERE empleada_id = $1`,
          [candidata.empleada_id],
        );
        return;
      }
      this.logger.warn(`No se pudo avisar por el bot: ${describeError(error)}`);
    }
  }
}

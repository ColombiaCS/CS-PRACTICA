import {
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { DataSource } from 'typeorm';
import {
  estadoDeUbicacionTelegram,
  type EstadoUbicacionTelegram,
  type MotivoSinCompartir,
} from './estado-ubicacion-telegram';
import { filasDeEscritura } from './filas-de-escritura';
import { TelegramApi } from './telegram-api';
import { TelegramConfig } from './telegram.config';

/** Lo que dura un codigo: lo justo para abrir Telegram y tocar Iniciar. */
const MINUTOS_DE_VIDA_DEL_CODIGO = 10;

export type CodigoDeVinculacion = {
  /** Enlace https de respaldo: abre Telegram desde cualquier navegador. */
  enlace: string;
  /** Esquema `tg://`: abre la aplicacion directamente desde el telefono. */
  enlaceApp: string;
  expiraAt: string;
};

export type EstadoTelegramDeLaModelo = {
  /** Hay un bot configurado; si no, el portal no ofrece conectar. */
  disponible: boolean;
  botUsername: string | null;
  estado: EstadoUbicacionTelegram;
  motivo: MotivoSinCompartir | null;
  vinculadoAt: string | null;
  ultimoUpdateAt: string | null;
  /** Minutos desde la ultima noticia por Telegram, para decirlo en pantalla. */
  minutosSinNoticias: number | null;
};

export type ResultadoDeVinculacion =
  | { resultado: 'vinculada'; empleadaId: string }
  | { resultado: 'codigo_invalido' }
  | { resultado: 'chat_ya_vinculado' };

type FilaDeVinculo = {
  chat_id: string | null;
  vinculado_at: Date | null;
  bloqueado_at: Date | null;
  live_mensaje_id: string | null;
  live_inicio_at: Date | null;
  live_periodo_s: number | null;
  detenida_at: Date | null;
  ultimo_update_at: Date | null;
};

const hashDelCodigo = (codigo: string) =>
  createHash('sha256').update(codigo).digest('hex');

/** `23505`: violacion de unicidad; llega en el error o en su `driverError`. */
function esViolacionDeUnicidad(error: unknown): boolean {
  const e = error as { code?: string; driverError?: { code?: string } };
  return e?.code === '23505' || e?.driverError?.code === '23505';
}

/**
 * Vincula y desvincula el chat de Telegram de una modelo, y dice en que estado
 * va su ubicacion.
 *
 * El codigo se entrega una sola vez y solo se guarda su hash: quien lea la base
 * no puede vincular un chat propio a la cuenta de otra.
 */
@Injectable()
export class TelegramVinculoService {
  private readonly logger = new Logger(TelegramVinculoService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly config: TelegramConfig,
    private readonly api: TelegramApi,
  ) {}

  async generarCodigo(usuarioId: string): Promise<CodigoDeVinculacion> {
    if (!this.config.activo || !this.config.botUsername) {
      throw new ServiceUnavailableException(
        'Telegram no esta disponible por ahora.',
      );
    }
    const empleadaId = await this.empleadaDeUsuario(usuarioId);

    const codigo = randomBytes(24).toString('base64url');
    const [fila]: Array<{ expira: Date }> = await this.dataSource.query(
      `INSERT INTO vinculos_telegram (empleada_id, codigo_hash, codigo_expira_at)
       VALUES ($1, $2, now() + make_interval(mins => $3))
       ON CONFLICT (empleada_id) DO UPDATE
         SET codigo_hash = EXCLUDED.codigo_hash,
             codigo_expira_at = EXCLUDED.codigo_expira_at,
             updated_at = now()
       RETURNING codigo_expira_at AS expira`,
      [empleadaId, hashDelCodigo(codigo), MINUTOS_DE_VIDA_DEL_CODIGO],
    );

    const bot = this.config.botUsername;
    return {
      enlace: `https://t.me/${bot}?start=${codigo}`,
      enlaceApp: `tg://resolve?domain=${bot}&start=${codigo}`,
      expiraAt: new Date(fila.expira).toISOString(),
    };
  }

  async estadoDeUsuario(usuarioId: string): Promise<EstadoTelegramDeLaModelo> {
    return this.estadoDeEmpleada(await this.empleadaDeUsuario(usuarioId));
  }

  async estadoDeEmpleada(
    empleadaId: string,
  ): Promise<EstadoTelegramDeLaModelo> {
    const [fila]: FilaDeVinculo[] = await this.dataSource.query(
      `SELECT chat_id, vinculado_at, bloqueado_at, live_mensaje_id,
              live_inicio_at, live_periodo_s, detenida_at, ultimo_update_at
         FROM vinculos_telegram WHERE empleada_id = $1`,
      [empleadaId],
    );
    return this.describir(fila ?? null);
  }

  /** La modelo se desvincula sola. */
  async desvincularUsuario(usuarioId: string): Promise<{ desvinculada: true }> {
    await this.desvincular(await this.empleadaDeUsuario(usuarioId));
    return { desvinculada: true };
  }

  /**
   * Borra el vinculo entero, no solo el chat: el codigo pendiente y el rastro
   * del episodio de avisos no tienen sentido sin el.
   */
  async desvincular(empleadaId: string): Promise<{ desvinculada: boolean }> {
    const filas = filasDeEscritura<{ chat_id: string | null }>(
      await this.dataSource.query(
        `DELETE FROM vinculos_telegram WHERE empleada_id = $1 RETURNING chat_id`,
        [empleadaId],
      ),
    );
    const chatId = filas[0]?.chat_id;
    if (chatId) {
      // Cortesia: que la modelo sepa que el bot ya no le va a pedir nada. Si el
      // chat esta bloqueado o Telegram no responde, no cambia el resultado.
      await this.api
        .enviarMensaje(
          chatId,
          'Tu Telegram se desvinculó de tu cuenta. Ya no recibiremos tu ubicación por aquí.',
        )
        .catch(() => undefined);
    }
    return { desvinculada: filas.length > 0 };
  }

  /**
   * Cierra la vinculacion cuando la modelo toca Iniciar en el bot.
   *
   * El consumo es un solo UPDATE condicionado al hash y a la caducidad: dos
   * toques simultaneos con el mismo codigo no pueden vincular dos chats. Si el
   * chat ya es de otra modelo, el indice unico parcial lo rechaza y el codigo
   * queda sin gastar.
   */
  async consumirCodigo(
    chatId: string,
    codigo: string,
  ): Promise<ResultadoDeVinculacion> {
    try {
      const filas = filasDeEscritura<{ empleada_id: string }>(
        await this.dataSource.query(
          `UPDATE vinculos_telegram
            SET chat_id = $1, vinculado_at = now(), bloqueado_at = NULL,
                codigo_hash = NULL, codigo_expira_at = NULL,
                live_mensaje_id = NULL, live_inicio_at = NULL,
                live_periodo_s = NULL, detenida_at = NULL,
                ultimo_update_at = NULL, ultima_marca_telegram = NULL,
                ultimo_aviso_at = NULL, avisos_en_episodio = 0,
                updated_at = now()
          WHERE codigo_hash = $2 AND codigo_expira_at > now()
          RETURNING empleada_id`,
          [chatId, hashDelCodigo(codigo)],
        ),
      );
      return filas[0]
        ? { resultado: 'vinculada', empleadaId: filas[0].empleada_id }
        : { resultado: 'codigo_invalido' };
    } catch (error) {
      if (esViolacionDeUnicidad(error)) {
        return { resultado: 'chat_ya_vinculado' };
      }
      throw error;
    }
  }

  /** Quien es la modelo de este chat, o `null` si no esta vinculado. */
  async empleadaDelChat(chatId: string): Promise<string | null> {
    const [fila]: Array<{ empleada_id: string }> = await this.dataSource.query(
      `SELECT empleada_id FROM vinculos_telegram WHERE chat_id = $1`,
      [chatId],
    );
    return fila?.empleada_id ?? null;
  }

  private describir(fila: FilaDeVinculo | null): EstadoTelegramDeLaModelo {
    const ahora = new Date();
    const fecha = (valor: Date | null) => (valor ? new Date(valor) : null);
    const ultimo = fecha(fila?.ultimo_update_at ?? null);

    const { estado, motivo } = estadoDeUbicacionTelegram(
      fila
        ? {
            chatId: fila.chat_id,
            bloqueadoAt: fecha(fila.bloqueado_at),
            liveMensajeId: fila.live_mensaje_id,
            liveInicioAt: fecha(fila.live_inicio_at),
            livePeriodoS: fila.live_periodo_s,
            detenidaAt: fecha(fila.detenida_at),
            ultimoUpdateAt: ultimo,
          }
        : null,
      this.config.silencioMin,
      ahora,
    );

    return {
      disponible: this.config.activo && Boolean(this.config.botUsername),
      botUsername: this.config.botUsername || null,
      estado,
      motivo,
      vinculadoAt: fila?.vinculado_at
        ? new Date(fila.vinculado_at).toISOString()
        : null,
      ultimoUpdateAt: ultimo ? ultimo.toISOString() : null,
      minutosSinNoticias: ultimo
        ? Math.max(0, Math.floor((ahora.getTime() - ultimo.getTime()) / 60_000))
        : null,
    };
  }

  private async empleadaDeUsuario(usuarioId: string): Promise<string> {
    const [fila]: Array<{ id: string }> = await this.dataSource.query(
      `SELECT id FROM empleadas WHERE usuario_id = $1`,
      [usuarioId],
    );
    if (!fila) {
      throw new NotFoundException('No se encontró tu perfil de modelo.');
    }
    return fila.id;
  }
}

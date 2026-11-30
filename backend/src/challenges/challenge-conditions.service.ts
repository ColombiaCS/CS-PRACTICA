import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { describeError } from '../common/errors/error-message';
import { AVISO_RETOS } from '../notifications/avisos-catalogo';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeEventsService } from '../realtime/realtime.service';
import { Usuarios } from '../users/entities/user.entity';

type Actor = Pick<Usuarios, 'id' | 'rol'>;
type TipoDeParticipante = 'employee' | 'driver';

export type CondicionDeReto = { id: string; texto: string; orden: number };

export type AvanceDeParticipante = {
  participantId: string;
  nombre: string;
  desbloqueado: boolean;
  desbloqueadoAt: string | null;
  /** Ids de las condiciones que el admin ya marco como cumplidas. */
  cumplidas: string[];
  /** Solo en retos de choferes con meta: encuestas contestadas en el periodo. */
  encuestas: { respondidas: number; meta: number; cumplida: boolean } | null;
};

/**
 * Condiciones y desbloqueo de los retos.
 *
 * El admin define que tiene que cumplir el personal para desbloquear un reto,
 * marca cuales cumplio cada quien y desbloquea el reto a cada participante. Es
 * una decision manual a proposito: las condiciones son texto libre que solo una
 * persona puede comprobar. La unica condicion automatica es la meta de
 * encuestas de los choferes, que se cuenta sola.
 *
 * Al desbloquearse un reto se avisa al resto del personal de la misma categoria
 * (modelos o choferes) para mantener el ambiente de competencia.
 */
@Injectable()
export class ChallengeConditionsService {
  private readonly logger = new Logger(ChallengeConditionsService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeEventsService,
  ) {}

  /** Lista de condiciones del reto, en el orden que puso el admin. */
  async condiciones(challengeId: string): Promise<CondicionDeReto[]> {
    return this.dataSource.query(
      `SELECT id, texto, orden FROM challenge_conditions
        WHERE challenge_id = $1 ORDER BY orden, created_at`,
      [challengeId],
    );
  }

  /** Quien ha cumplido que, para la vista del admin. */
  async avance(challengeId: string): Promise<{
    condiciones: CondicionDeReto[];
    participantes: AvanceDeParticipante[];
  }> {
    const reto = await this.reto(challengeId);
    const condiciones = await this.condiciones(challengeId);
    const filas: Array<{
      participant_id: string;
      desbloqueado_at: Date | null;
    }> = await this.dataSource.query(
      `SELECT participant_id, desbloqueado_at FROM challenge_participants
        WHERE challenge_id = $1`,
      [challengeId],
    );
    const ids = filas.map((fila) => fila.participant_id);
    const [nombres, cumplidas, encuestas] = await Promise.all([
      this.nombres(reto.participant_type, ids),
      this.cumplidasPorParticipante(challengeId),
      this.encuestasPorChofer(reto, ids),
    ]);
    return {
      condiciones,
      participantes: filas.map((fila) => {
        const respondidas = encuestas.get(fila.participant_id) ?? 0;
        return {
          participantId: fila.participant_id,
          nombre: nombres.get(fila.participant_id) ?? 'Desconocido',
          desbloqueado: fila.desbloqueado_at !== null,
          desbloqueadoAt: fila.desbloqueado_at?.toISOString() ?? null,
          cumplidas: cumplidas.get(fila.participant_id) ?? [],
          encuestas:
            reto.participant_type === 'driver' && reto.meta_encuestas
              ? {
                  respondidas,
                  meta: reto.meta_encuestas,
                  cumplida: respondidas >= reto.meta_encuestas,
                }
              : null,
        };
      }),
    };
  }

  /** Marca o desmarca una condicion de un participante. Solo el admin. */
  async marcarCondicion(
    challengeId: string,
    participantId: string,
    conditionId: string,
    cumplida: boolean,
    actor: Actor,
  ): Promise<void> {
    this.soloAdmin(actor);
    await this.reto(challengeId);
    await this.participante(challengeId, participantId);
    const condicion: unknown[] = await this.dataSource.query(
      `SELECT 1 FROM challenge_conditions WHERE id = $1 AND challenge_id = $2`,
      [conditionId, challengeId],
    );
    if (condicion.length === 0) {
      throw new NotFoundException('Condición no encontrada en este reto');
    }
    if (cumplida) {
      await this.dataSource.query(
        `INSERT INTO challenge_condition_progress
           (condition_id, participant_id, cumplida_por_user_id)
         VALUES ($1, $2, $3)
         ON CONFLICT (condition_id, participant_id) DO NOTHING`,
        [conditionId, participantId, actor.id],
      );
    } else {
      await this.dataSource.query(
        `DELETE FROM challenge_condition_progress
          WHERE condition_id = $1 AND participant_id = $2`,
        [conditionId, participantId],
      );
    }
  }

  /**
   * Desbloquea el reto a un participante. Solo el admin, y sin exigir que todas
   * las condiciones esten marcadas: decide el, y el avance es lo que consulta
   * para decidir. Repetirlo no cambia nada ni vuelve a avisar.
   */
  async desbloquear(
    challengeId: string,
    participantId: string,
    actor: Actor,
  ): Promise<void> {
    this.soloAdmin(actor);
    const reto = await this.reto(challengeId);
    if (reto.status === 'finished' || reto.status === 'cancelled') {
      throw new BadRequestException('Este reto ya terminó');
    }
    await this.participante(challengeId, participantId);
    const filas: unknown[] = await this.dataSource.query(
      `UPDATE challenge_participants
          SET desbloqueado_at = now(), desbloqueado_por_user_id = $3
        WHERE challenge_id = $1 AND participant_id = $2
          AND desbloqueado_at IS NULL
        RETURNING id`,
      [challengeId, participantId, actor.id],
    );
    if (filas.length === 0) return;
    await this.avisarDelDesbloqueo(reto, participantId);
  }

  /** Cuantas condiciones cumplio cada participante, para el portal propio. */
  async misCondiciones(
    challengeId: string,
    participantId: string,
  ): Promise<Array<{ texto: string; cumplida: boolean }>> {
    return this.dataSource
      .query(
        `SELECT c.texto,
                (p.id IS NOT NULL) AS cumplida
           FROM challenge_conditions c
           LEFT JOIN challenge_condition_progress p
             ON p.condition_id = c.id AND p.participant_id = $2
          WHERE c.challenge_id = $1
          ORDER BY c.orden, c.created_at`,
        [challengeId, participantId],
      )
      .then((filas: Array<{ texto: string; cumplida: boolean }>) => filas);
  }

  /** Encuestas contestadas por un chofer dentro del periodo del reto. */
  async encuestasDelChofer(
    reto: { starts_at: Date; ends_at: Date },
    choferId: string,
  ): Promise<number> {
    const filas: Array<{ total: number }> = await this.dataSource.query(
      `SELECT COUNT(*)::int AS total FROM driver_trip_surveys
        WHERE chofer_id = $1 AND created_at BETWEEN $2 AND $3`,
      [choferId, reto.starts_at, reto.ends_at],
    );
    return filas[0]?.total ?? 0;
  }

  private async avisarDelDesbloqueo(
    reto: RetoFila,
    participantId: string,
  ): Promise<void> {
    try {
      const tipo = reto.participant_type;
      const tabla = tipo === 'employee' ? 'empleadas' : 'choferes';
      const columnaNombre = tipo === 'employee' ? 'nombre_artistico' : 'nombre';
      const nombre =
        (await this.nombres(tipo, [participantId])).get(participantId) ??
        'Una compañera';
      // Todo el personal activo de la categoria, salvo quien lo desbloqueo.
      const resto: Array<{ id: string; usuario_id: string }> =
        await this.dataSource.query(
          `SELECT t.id, t.usuario_id
             FROM ${tabla} t
             JOIN usuarios u ON u.id = t.usuario_id
            WHERE u.activo = true AND t.id <> $1
              AND t.${columnaNombre} IS NOT NULL`,
          [participantId],
        );
      const url =
        tipo === 'employee'
          ? '/empleada/portal?seccion=retos'
          : '/chofer/portal?seccion=retos';
      for (const persona of resto) {
        try {
          await this.notifications.notificar(persona.usuario_id, {
            titulo: `${nombre} desbloqueó un reto`,
            cuerpo: `Desbloqueó "${reto.title}". Revisa tus retos y alcánzala.`,
            url,
            tag: `reto-desbloqueado-${reto.id}`,
            tipo: AVISO_RETOS,
            relatedEntityId: reto.id,
            dedupeKey: `reto-desbloqueado:${reto.id}:${participantId}:${persona.id}`,
          });
          if (tipo === 'employee') {
            this.realtime.emitToEmployee(persona.id, {
              type: 'challenges.unlocked',
              challengeId: reto.id,
            });
          } else {
            this.realtime.emitToDriver(persona.id, {
              type: 'challenges.unlocked',
              challengeId: reto.id,
            });
          }
        } catch (error) {
          this.logger.warn(
            `No se pudo avisar del desbloqueo a ${persona.usuario_id}: ${describeError(error)}`,
          );
        }
      }
    } catch (error) {
      // El desbloqueo ya quedo guardado: avisar es accesorio.
      this.logger.error(
        `No se pudo avisar del desbloqueo del reto ${reto.id}: ${describeError(error)}`,
      );
    }
  }

  private async cumplidasPorParticipante(
    challengeId: string,
  ): Promise<Map<string, string[]>> {
    const filas: Array<{ participant_id: string; condition_id: string }> =
      await this.dataSource.query(
        `SELECT p.participant_id, p.condition_id
           FROM challenge_condition_progress p
           JOIN challenge_conditions c ON c.id = p.condition_id
          WHERE c.challenge_id = $1`,
        [challengeId],
      );
    const mapa = new Map<string, string[]>();
    for (const fila of filas) {
      mapa.set(fila.participant_id, [
        ...(mapa.get(fila.participant_id) ?? []),
        fila.condition_id,
      ]);
    }
    return mapa;
  }

  private async encuestasPorChofer(
    reto: RetoFila,
    ids: string[],
  ): Promise<Map<string, number>> {
    if (reto.participant_type !== 'driver' || !reto.meta_encuestas) {
      return new Map();
    }
    const filas: Array<{ chofer_id: string; total: number }> =
      await this.dataSource.query(
        `SELECT chofer_id, COUNT(*)::int AS total FROM driver_trip_surveys
          WHERE chofer_id = ANY($1::uuid[]) AND created_at BETWEEN $2 AND $3
          GROUP BY chofer_id`,
        [ids, reto.starts_at, reto.ends_at],
      );
    return new Map(filas.map((fila) => [fila.chofer_id, fila.total]));
  }

  private async nombres(
    tipo: TipoDeParticipante,
    ids: string[],
  ): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const tabla = tipo === 'employee' ? 'empleadas' : 'choferes';
    const columna = tipo === 'employee' ? 'nombre_artistico' : 'nombre';
    const filas: Array<{ id: string; nombre: string }> =
      await this.dataSource.query(
        `SELECT id, ${columna} AS nombre FROM ${tabla} WHERE id = ANY($1::uuid[])`,
        [ids],
      );
    return new Map(filas.map((fila) => [fila.id, fila.nombre]));
  }

  private async reto(challengeId: string): Promise<RetoFila> {
    const filas: RetoFila[] = await this.dataSource.query(
      `SELECT id, title, participant_type, status, starts_at, ends_at,
              requiere_desbloqueo, meta_encuestas
         FROM challenges WHERE id = $1`,
      [challengeId],
    );
    if (!filas[0]) throw new NotFoundException('Reto no encontrado');
    return filas[0];
  }

  private async participante(
    challengeId: string,
    participantId: string,
  ): Promise<void> {
    const filas: unknown[] = await this.dataSource.query(
      `SELECT 1 FROM challenge_participants
        WHERE challenge_id = $1 AND participant_id = $2`,
      [challengeId, participantId],
    );
    if (filas.length === 0) {
      throw new NotFoundException('Esa persona no participa en este reto');
    }
  }

  private soloAdmin(actor: Actor): void {
    if (actor.rol !== 'admin') {
      throw new ForbiddenException(
        'Solo un administrador puede marcar condiciones y desbloquear retos',
      );
    }
  }
}

type RetoFila = {
  id: string;
  title: string;
  participant_type: TipoDeParticipante;
  status: string;
  starts_at: Date;
  ends_at: Date;
  requiere_desbloqueo: boolean;
  meta_encuestas: number | null;
};

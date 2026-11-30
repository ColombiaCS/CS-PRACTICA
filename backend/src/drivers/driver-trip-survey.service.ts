import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { DisciplineService } from '../discipline/discipline.service';
import {
  comentarioDeEncuesta,
  estrellasDeEncuesta,
  type RespuestaDeEncuesta,
} from './encuesta-de-viaje';

export type RespuestasDeEncuesta = {
  vestimenta: RespuestaDeEncuesta;
  trato: RespuestaDeEncuesta;
  comentario?: string;
};

/**
 * Encuesta de fin de viaje: el chofer dice como iba vestida la empleada y como
 * lo trato. Deja evidencia del comportamiento de las modelos y alimenta el
 * conteo de encuestas respondidas que piden los retos de choferes.
 *
 * Reutiliza la calificacion `driver_to_employee` que ya existia: la encuesta es
 * una forma estructurada de darla, asi lo malo abre solo el reporte y aparece
 * en la ficha de la empleada sin otro canal.
 */
@Injectable()
export class DriverTripSurveyService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly disciplineService: DisciplineService,
  ) {}

  /** Cuantas encuestas ha contestado el chofer, para sus retos. */
  async respondidas(usuarioId: string): Promise<{ respondidas: number }> {
    const choferId = await this.choferDe(usuarioId);
    const filas: Array<{ total: number }> = await this.dataSource.query(
      `SELECT COUNT(*)::int AS total FROM driver_trip_surveys WHERE chofer_id = $1`,
      [choferId],
    );
    return { respondidas: filas[0]?.total ?? 0 };
  }

  async responder(
    usuarioId: string,
    viajeId: string,
    respuestas: RespuestasDeEncuesta,
  ): Promise<{ respondidas: number }> {
    const choferId = await this.choferDe(usuarioId);
    const viajes: Array<{ empleada_id: string | null }> =
      await this.dataSource.query(
        `SELECT s.empleada_id
           FROM viajes v
           JOIN servicios s ON s.id = v.servicio_id
          WHERE v.id = $1 AND v.chofer_id = $2 AND v.estado = 'finalizado'`,
        [viajeId, choferId],
      );
    if (!viajes[0]) {
      throw new NotFoundException(
        'No encontramos ese viaje entre tus viajes terminados',
      );
    }
    const yaContestada: unknown[] = await this.dataSource.query(
      `SELECT 1 FROM driver_trip_surveys WHERE viaje_id = $1`,
      [viajeId],
    );
    if (yaContestada.length > 0) {
      throw new ConflictException('Ya contestaste la encuesta de este viaje');
    }

    const hayMala =
      respuestas.vestimenta === 'mal' || respuestas.trato === 'mal';
    const extra = respuestas.comentario?.trim() ?? '';
    // Una mala respuesta sin explicacion no sirve de evidencia.
    if (hayMala && extra.length < 3) {
      throw new BadRequestException(
        'Cuenta qué pasó cuando algo salió mal en el viaje',
      );
    }

    const rating = await this.crearCalificacion(usuarioId, viajeId, {
      ...respuestas,
      comentario: extra,
    });

    try {
      await this.dataSource.query(
        `INSERT INTO driver_trip_surveys
           (viaje_id, chofer_id, empleada_id, vestimenta, trato, comentario, rating_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          viajeId,
          choferId,
          viajes[0].empleada_id,
          respuestas.vestimenta,
          respuestas.trato,
          extra || null,
          rating,
        ],
      );
    } catch (error) {
      // Dos envios a la vez: gana uno y el otro cae contra el indice unico.
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException('Ya contestaste la encuesta de este viaje');
      }
      throw error;
    }
    return this.respondidas(usuarioId);
  }

  /**
   * Crea la calificacion equivalente. Si el chofer ya habia calificado ese
   * viaje por el camino anterior no se repite: la encuesta se guarda igual y
   * cuenta, sin segunda calificacion.
   */
  private async crearCalificacion(
    usuarioId: string,
    viajeId: string,
    respuestas: RespuestasDeEncuesta,
  ): Promise<string | null> {
    try {
      const rating = await this.disciplineService.createRating(
        { id: usuarioId, rol: 'chofer' },
        {
          direction: 'driver_to_employee',
          interactionId: viajeId,
          stars: estrellasDeEncuesta(respuestas.vestimenta, respuestas.trato),
          comment: comentarioDeEncuesta(
            respuestas.vestimenta,
            respuestas.trato,
            respuestas.comentario,
          ),
        },
      );
      return (rating as { id?: string } | null)?.id ?? null;
    } catch (error) {
      if (error instanceof ConflictException) return null;
      throw error;
    }
  }

  private async choferDe(usuarioId: string): Promise<string> {
    const filas: Array<{ id: string }> = await this.dataSource.query(
      `SELECT id FROM choferes WHERE usuario_id = $1`,
      [usuarioId],
    );
    if (!filas[0])
      throw new ForbiddenException('Esta cuenta no es de un chofer');
    return filas[0].id;
  }
}

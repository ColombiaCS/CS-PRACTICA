import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { DriverTripSurveyService } from './driver-trip-survey.service';

const USUARIO = 'usuario-1';
const CHOFER = 'chofer-1';
const VIAJE = 'viaje-1';

function armar(opciones: {
  viaje?: boolean;
  yaContestada?: boolean;
  ratingConflicto?: boolean;
  total?: number;
}) {
  const consultas: Array<[string, unknown[]]> = [];
  const dataSource = {
    query: jest.fn((sql: string, params: unknown[] = []) => {
      consultas.push([sql, params]);
      if (sql.includes('FROM choferes'))
        return Promise.resolve([{ id: CHOFER }]);
      if (sql.includes('FROM viajes v')) {
        return Promise.resolve(
          opciones.viaje === false ? [] : [{ empleada_id: 'emp-1' }],
        );
      }
      if (sql.includes('SELECT 1 FROM driver_trip_surveys')) {
        return Promise.resolve(opciones.yaContestada ? [{}] : []);
      }
      if (sql.includes('COUNT(*)')) {
        return Promise.resolve([{ total: opciones.total ?? 1 }]);
      }
      return Promise.resolve([]);
    }),
  };
  const discipline = {
    createRating: opciones.ratingConflicto
      ? jest.fn().mockRejectedValue(new ConflictException('ya calificado'))
      : jest.fn().mockResolvedValue({ id: 'rating-1' }),
  };
  const servicio = new DriverTripSurveyService(
    dataSource as never,
    discipline as never,
  );
  return { servicio, dataSource, discipline, consultas };
}

describe('DriverTripSurveyService.responder', () => {
  it('traduce las respuestas a una calificacion y guarda la encuesta', async () => {
    const { servicio, discipline, consultas } = armar({});

    const r = await servicio.responder(USUARIO, VIAJE, {
      vestimenta: 'bien',
      trato: 'bien',
    });

    expect(r).toEqual({ respondidas: 1 });
    expect(discipline.createRating).toHaveBeenCalledWith(
      { id: USUARIO, rol: 'chofer' },
      expect.objectContaining({
        direction: 'driver_to_employee',
        interactionId: VIAJE,
        stars: 5,
      }),
    );
    const insercion = consultas.find(([sql]) =>
      sql.includes('INSERT INTO driver_trip_surveys'),
    );
    expect(insercion?.[1]).toEqual([
      VIAJE,
      CHOFER,
      'emp-1',
      'bien',
      'bien',
      null,
      'rating-1',
    ]);
  });

  it('una respuesta mala exige contar que paso', async () => {
    const { servicio, discipline } = armar({});
    await expect(
      servicio.responder(USUARIO, VIAJE, { vestimenta: 'mal', trato: 'bien' }),
    ).rejects.toThrow(BadRequestException);
    expect(discipline.createRating).not.toHaveBeenCalled();
  });

  it('con una respuesta mala manda dos estrellas y el motivo', async () => {
    const { servicio, discipline } = armar({});
    await servicio.responder(USUARIO, VIAJE, {
      vestimenta: 'mal',
      trato: 'bien',
      comentario: 'Llegó sin zapatos',
    });
    expect(discipline.createRating).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        stars: 2,
        comment: expect.stringContaining('Llegó sin zapatos') as string,
      }),
    );
  });

  it('un viaje ajeno o sin terminar es 404', async () => {
    const { servicio } = armar({ viaje: false });
    await expect(
      servicio.responder(USUARIO, VIAJE, { vestimenta: 'bien', trato: 'bien' }),
    ).rejects.toThrow(NotFoundException);
  });

  it('no se contesta dos veces', async () => {
    const { servicio, discipline } = armar({ yaContestada: true });
    await expect(
      servicio.responder(USUARIO, VIAJE, { vestimenta: 'bien', trato: 'bien' }),
    ).rejects.toThrow(ConflictException);
    expect(discipline.createRating).not.toHaveBeenCalled();
  });

  it('si el viaje ya estaba calificado por el camino anterior, la encuesta igual cuenta', async () => {
    const { servicio, consultas } = armar({ ratingConflicto: true });
    await servicio.responder(USUARIO, VIAJE, {
      vestimenta: 'bien',
      trato: 'bien',
    });
    const insercion = consultas.find(([sql]) =>
      sql.includes('INSERT INTO driver_trip_surveys'),
    );
    expect(insercion?.[1]).toContain(null);
  });
});

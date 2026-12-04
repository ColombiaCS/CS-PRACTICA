import { ServicesService } from './services.service';

/**
 * Las condiciones con las que el reparto elige choferes (Fase 5).
 *
 * `modo_bot` ya no excluye a nadie, porque todos reciben la oferta en la
 * plataforma, y una posicion de hace mas de quince minutos no cuenta: ordenar
 * por cercania con ella le ofreceria el viaje a quien ya no esta ahi.
 */
describe('ServicesService.dispatchViaje: a quien se le ofrece el viaje', () => {
  function crear() {
    const condiciones: string[] = [];
    const consulta: Record<string, jest.Mock> = {};
    for (const metodo of [
      'innerJoinAndSelect',
      'where',
      'andWhere',
      'setParameter',
      'select',
      'addSelect',
      'orderBy',
    ]) {
      consulta[metodo] = jest.fn((arg: unknown) => {
        if (
          (metodo === 'where' || metodo === 'andWhere') &&
          typeof arg === 'string'
        ) {
          condiciones.push(arg);
        }
        return consulta;
      });
    }
    consulta.getRawAndEntities = jest
      .fn()
      .mockResolvedValue({ entities: [], raw: [] });

    const choferesRepository = {
      createQueryBuilder: jest.fn(() => consulta),
      // Lo usa el diagnostico cuando la lista sale vacia.
      query: jest.fn().mockResolvedValue([{}]),
    };
    // `.update().set().where().returning().execute()` del contador de intentos.
    const intentos = { valor: 1 };
    const constructor: Record<string, jest.Mock> = {};
    for (const metodo of ['update', 'set', 'where', 'returning']) {
      constructor[metodo] = jest.fn(() => constructor);
    }
    constructor.execute = jest.fn(() =>
      Promise.resolve({ raw: [{ reparto_reintentos: intentos.valor }] }),
    );
    const viajesRepository = {
      createQueryBuilder: jest.fn(() => constructor),
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue({
        id: 'viaje',
        tipo: 'ida',
        estado: 'notificado',
        choferesNotificados: [],
        passengers: [],
        servicio: {
          id: 'servicio',
          jefeId: 'jefe',
          empleada: { ubicacionLat: 20.59, ubicacionLng: -100.39 },
        },
      }),
    };

    const service = Object.create(ServicesService.prototype) as ServicesService;
    Object.assign(service, {
      logger: { error: jest.fn(), warn: jest.fn(), log: jest.fn() },
      waitTimeouts: new Map(),
      dispatchTimeouts: new Map(),
      viajesRepository,
      choferesRepository,
      configService: { get: jest.fn() },
    });
    const sinChoferes = jest
      .spyOn(service as any, 'notifyNoDriversAvailable')
      .mockResolvedValue(undefined);
    const agotado = jest
      .spyOn(service as any, 'notifyDispatchRetriesExhausted')
      .mockResolvedValue(undefined);

    return {
      service,
      condiciones,
      sinChoferes,
      agotado,
      consulta,
      intentos,
      viajesRepository,
    };
  }

  it('no filtra por modo_bot', async () => {
    const { service, condiciones } = crear();

    await service.dispatchViaje('viaje');

    expect(condiciones.join('\n')).not.toContain('modo_bot');
  });

  it('trae el usuario del chofer: sin el, el aviso push de la oferta no tiene a quien llegar', async () => {
    const { service, consulta } = crear();

    await service.dispatchViaje('viaje');

    // `.select` sustituye al join con el usuario; si falta `usuarioId`, el push
    // se mandaba a `undefined` y fallaba al reservar el evento.
    expect(consulta.select).toHaveBeenCalledWith(
      expect.arrayContaining(['chofer.usuarioId']),
    );
  });

  it('exige una ubicacion de los ultimos quince minutos', async () => {
    const { service, condiciones } = crear();

    await service.dispatchViaje('viaje');

    expect(condiciones).toEqual(
      expect.arrayContaining([
        expect.stringContaining(
          "chofer.ultima_ubicacion_at >= now() - interval '15 minutes'",
        ),
      ]),
    );
  });

  it('sin choferes elegibles avisa al jefe en vez de pasar solo a Uber', async () => {
    const { service, sinChoferes } = crear();

    await service.dispatchViaje('viaje');

    expect(sinChoferes).toHaveBeenCalledTimes(1);
  });

  describe('reintentos del reparto', () => {
    it('avisa solo en el primer intento sin chofer', async () => {
      const { service, sinChoferes, agotado, intentos } = crear();

      intentos.valor = 1;
      await service.dispatchViaje('viaje');
      expect(sinChoferes).toHaveBeenCalledTimes(1);

      intentos.valor = 3;
      await service.dispatchViaje('viaje');
      expect(sinChoferes).toHaveBeenCalledTimes(1);
      expect(agotado).not.toHaveBeenCalled();
    });

    it('al agotar los intentos avisa al jefe con el aviso propio', async () => {
      const { service, sinChoferes, agotado, intentos } = crear();

      intentos.valor = 5;
      await service.dispatchViaje('viaje');

      expect(agotado).toHaveBeenCalledTimes(1);
      expect(sinChoferes).not.toHaveBeenCalled();
    });

    it('el barrido solo toma viajes sin chofer que ya fallaron y tienen intentos', async () => {
      const { service, viajesRepository } = crear();
      viajesRepository.find.mockResolvedValue([{ id: 'v1' }, { id: 'v2' }]);
      const despachar = jest
        .spyOn(service, 'dispatchViaje')
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new Error('falla un viaje'));

      await service.sweepUnassignedDispatches();

      const { where } = viajesRepository.find.mock.calls[0][0];
      expect(where.estado).toBe('notificado');
      expect(where.choferId).toBeDefined();
      expect(where.repartoReintentos).toBeDefined();
      expect(where.repartoUltimoIntentoAt).toBeDefined();
      // Un viaje que falla no frena a los demas.
      expect(despachar).toHaveBeenCalledTimes(2);
    });
  });
});

import { ServicesService } from './services.service';

/**
 * Las condiciones con las que el reparto elige choferes (Fase 5) y como les
 * ofrece el viaje.
 *
 * `modo_bot` ya no excluye a nadie, porque todos reciben la oferta en la
 * plataforma, y una posicion de hace mas de quince minutos no cuenta: ordenar
 * por cercania con ella le ofreceria el viaje a quien ya no esta ahi.
 */
describe('ServicesService.dispatchViaje: a quien se le ofrece el viaje', () => {
  function crear(
    elegidos: Array<Record<string, unknown>> = [],
    filasAfectadas = 1,
  ) {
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
      'addOrderBy',
      'limit',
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
      .mockResolvedValue({ entities: elegidos, raw: [] });

    const choferesRepository = {
      // Lo usa el diagnostico cuando la lista sale vacia.
      query: jest.fn().mockResolvedValue([{}]),
    };

    // La transaccion del reclamo: lock, comprobacion del viaje, seleccion del
    // chofer y UPDATE condicionado, todo sobre el mismo `manager`.
    const escritura: Record<string, jest.Mock> = {};
    for (const metodo of ['update', 'set', 'where']) {
      escritura[metodo] = jest.fn(() => escritura);
    }
    escritura.execute = jest.fn(() =>
      Promise.resolve({ affected: filasAfectadas }),
    );
    const manager = {
      // Los parametros se declaran para poder leer el de la clave del lock.
      query: jest.fn((sql: string, ..._parametros: unknown[]) =>
        Promise.resolve(sql.includes('FROM viajes') ? [{ uno: 1 }] : []),
      ),
      getRepository: jest.fn(() => ({ createQueryBuilder: () => consulta })),
      createQueryBuilder: jest.fn(() => escritura),
      transaction: jest.fn(),
    };
    manager.transaction.mockImplementation((tarea: (m: unknown) => unknown) =>
      Promise.resolve(tarea(manager)),
    );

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
      manager,
      createQueryBuilder: jest.fn(() => constructor),
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue({
        id: 'viaje',
        servicioId: 'servicio',
        tipo: 'ida',
        estado: 'notificado',
        choferesNotificados: [],
        passengers: [],
        servicio: {
          id: 'servicio',
          jefeId: 'jefe',
          empleada: {
            ubicacionLat: 20.59,
            ubicacionLng: -100.39,
            ultimaUbicacionAt: new Date(),
          },
        },
      }),
    };
    const realtimeEventsService = { emitToDriver: jest.fn() };
    const notificationsService = {
      notificar: jest.fn().mockResolvedValue(1),
    };
    const configService = { get: jest.fn() };

    const service = Object.create(ServicesService.prototype) as ServicesService;
    Object.assign(service, {
      logger: { error: jest.fn(), warn: jest.fn(), log: jest.fn() },
      waitTimeouts: new Map(),
      dispatchTimeouts: new Map(),
      viajesRepository,
      choferesRepository,
      realtimeEventsService,
      notificationsService,
      configService,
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
      manager,
      escritura,
      realtimeEventsService,
      notificationsService,
      configService,
    };
  }

  // La oferta deja un setTimeout de vencimiento: se limpia para que Jest cierre.
  const servicios: ServicesService[] = [];
  afterEach(() => {
    for (const servicio of servicios.splice(0)) {
      for (const timeout of (servicio as any).dispatchTimeouts.values()) {
        clearTimeout(timeout);
      }
    }
  });
  function crearConLimpieza(...args: Parameters<typeof crear>) {
    const montaje = crear(...args);
    servicios.push(montaje.service);
    return montaje;
  }

  it('no filtra por modo_bot', async () => {
    const { service, condiciones } = crearConLimpieza();

    await service.dispatchViaje('viaje');

    expect(condiciones.join('\n')).not.toContain('modo_bot');
  });

  it('trae el usuario del chofer: sin el, el aviso push de la oferta no tiene a quien llegar', async () => {
    const { service, consulta } = crearConLimpieza();

    await service.dispatchViaje('viaje');

    // `.select` sustituye al join con el usuario; si falta `usuarioId`, el push
    // se mandaba a `undefined` y fallaba al reservar el evento.
    expect(consulta.select).toHaveBeenCalledWith(
      expect.arrayContaining(['chofer.usuarioId']),
    );
  });

  it('exige una ubicacion de los ultimos quince minutos', async () => {
    const { service, condiciones } = crearConLimpieza();

    await service.dispatchViaje('viaje');

    expect(condiciones).toEqual(
      expect.arrayContaining([
        expect.stringContaining(
          "chofer.ultima_ubicacion_at >= now() - interval '15 minutes'",
        ),
      ]),
    );
  });

  it('excluye a los choferes con otra oferta viva', async () => {
    const { service, condiciones } = crearConLimpieza();

    await service.dispatchViaje('viaje');

    expect(condiciones).toEqual(
      expect.arrayContaining([
        expect.stringContaining(
          "vo.estado = 'notificado' AND vo.chofer_id = chofer.id",
        ),
      ]),
    );
  });

  it('ordena en SQL por cercania, con la calificacion solo como desempate y el id al final', async () => {
    const { service, consulta } = crearConLimpieza();

    await service.dispatchViaje('viaje');

    const orden = [
      ...consulta.orderBy.mock.calls,
      ...consulta.addOrderBy.mock.calls,
    ].map(([columna, sentido]) => `${columna} ${sentido}`);
    expect(orden).toEqual([
      'tramo ASC',
      'score DESC',
      'distancia ASC',
      'chofer.id ASC',
    ]);
    // Un solo candidato sale de la base: no se baraja nada en memoria.
    expect(consulta.limit).toHaveBeenCalledWith(1);
    // Y el tramo del desempate es de 300 m, no la banda de kilometros de antes.
    expect(consulta.setParameter).toHaveBeenCalledWith('tieKm', 0.3);
  });

  it('el reclamo toma el lock de transaccion antes de elegir', async () => {
    const { service, manager } = crearConLimpieza();

    await service.dispatchViaje('viaje');

    expect(manager.query.mock.calls[0][0]).toContain('pg_advisory_xact_lock');
    expect(manager.query.mock.calls[0][1]).toEqual([811_026]);
  });

  it('sin choferes elegibles avisa al jefe en vez de pasar solo a Uber', async () => {
    const { service, sinChoferes } = crearConLimpieza();

    await service.dispatchViaje('viaje');

    expect(sinChoferes).toHaveBeenCalledTimes(1);
  });

  describe('la oferta', () => {
    const chofer = { id: 'chofer-1', usuarioId: 'usuario-1' };

    it('escribe chofer, vencimiento, notificados y hora en una sola sentencia condicionada', async () => {
      const { service, escritura, configService } = crearConLimpieza([chofer]);
      configService.get.mockReturnValue(45);
      const antes = Date.now();

      await service.dispatchViaje('viaje');

      const cambios = escritura.set.mock.calls[0][0];
      expect(cambios).toEqual(
        expect.objectContaining({
          choferId: 'chofer-1',
          choferesNotificados: ['chofer-1'],
          repartoReintentos: 0,
          repartoUltimoIntentoAt: null,
        }),
      );
      expect(cambios.horaNotificacion).toBeInstanceOf(Date);
      // El plazo sale de DRIVER_OFFER_TTL_SECONDS (45 s en este caso).
      const plazo = (cambios.ofertaExpiraEn as Date).getTime() - antes;
      expect(plazo).toBeGreaterThanOrEqual(44_000);
      expect(plazo).toBeLessThanOrEqual(46_000);
      // La condicion del WHERE es la que decide la carrera.
      expect(escritura.where.mock.calls[0][0]).toContain(
        'estado = :estado AND chofer_id IS NULL',
      );
    });

    it('sin configuracion vive 90 segundos', async () => {
      const { service, escritura } = crearConLimpieza([chofer]);
      const antes = Date.now();

      await service.dispatchViaje('viaje');

      const plazo =
        (escritura.set.mock.calls[0][0].ofertaExpiraEn as Date).getTime() -
        antes;
      expect(plazo).toBeGreaterThanOrEqual(89_000);
      expect(plazo).toBeLessThanOrEqual(91_000);
    });

    it('el evento y el push salen despues del commit, no antes', async () => {
      const { service, manager, realtimeEventsService, notificationsService } =
        crearConLimpieza([chofer]);
      const orden: string[] = [];
      manager.transaction.mockImplementation(
        async (tarea: (m: unknown) => unknown) => {
          const resultado = await tarea(manager);
          orden.push('commit');
          return resultado;
        },
      );
      realtimeEventsService.emitToDriver.mockImplementation(() =>
        orden.push('sse'),
      );
      notificationsService.notificar.mockImplementation(() => {
        orden.push('push');
        return Promise.resolve(1);
      });

      await service.dispatchViaje('viaje');

      expect(orden).toEqual(['commit', 'sse', 'push']);
      expect(realtimeEventsService.emitToDriver).toHaveBeenCalledWith(
        'chofer-1',
        expect.objectContaining({ type: 'trip_offered' }),
      );
    });

    it('si el viaje ya no es reclamable no emite nada ni cuenta un intento fallido', async () => {
      const { service, realtimeEventsService, sinChoferes, viajesRepository } =
        crearConLimpieza([chofer], 0);

      await service.dispatchViaje('viaje');

      expect(realtimeEventsService.emitToDriver).not.toHaveBeenCalled();
      expect(sinChoferes).not.toHaveBeenCalled();
      expect(viajesRepository.createQueryBuilder).not.toHaveBeenCalled();
    });
  });

  describe('ubicacion de la modelo', () => {
    it('no reparte si esta vieja: registra el intento y avisa al jefe', async () => {
      const { service, viajesRepository, manager, sinChoferes } =
        crearConLimpieza();
      const viaje = await viajesRepository.findOne();
      viaje.servicio.empleada.ultimaUbicacionAt = new Date(
        Date.now() - 20 * 60_000,
      );
      viajesRepository.findOne.mockResolvedValue(viaje);

      await service.dispatchViaje('viaje');

      expect(manager.transaction).not.toHaveBeenCalled();
      expect(viajesRepository.createQueryBuilder).toHaveBeenCalled();
      expect(sinChoferes).toHaveBeenCalledWith(
        viaje,
        expect.stringContaining('hace más de 15 minutos'),
      );
    });

    it('en el regreso solo exige que exista la ubicacion del cliente, que no tiene marca de tiempo', async () => {
      const { service, viajesRepository, manager } = crearConLimpieza();
      const viaje = await viajesRepository.findOne();
      viaje.tipo = 'regreso';
      viaje.servicio.ubicacionClienteLat = 20.6;
      viaje.servicio.ubicacionClienteLng = -100.4;
      // La modelo tiene la ubicacion vieja: en el regreso no importa.
      viaje.servicio.empleada.ultimaUbicacionAt = null;
      viajesRepository.findOne.mockResolvedValue(viaje);

      await service.dispatchViaje('viaje');

      expect(manager.transaction).toHaveBeenCalled();
    });
  });

  describe('reintentos del reparto', () => {
    it('avisa solo en el primer intento sin chofer', async () => {
      const { service, sinChoferes, agotado, intentos } = crearConLimpieza();

      intentos.valor = 1;
      await service.dispatchViaje('viaje');
      expect(sinChoferes).toHaveBeenCalledTimes(1);

      intentos.valor = 3;
      await service.dispatchViaje('viaje');
      expect(sinChoferes).toHaveBeenCalledTimes(1);
      expect(agotado).not.toHaveBeenCalled();
    });

    it('al agotar los intentos avisa al jefe con el aviso propio', async () => {
      const { service, sinChoferes, agotado, intentos } = crearConLimpieza();

      intentos.valor = 5;
      await service.dispatchViaje('viaje');

      expect(agotado).toHaveBeenCalledTimes(1);
      expect(sinChoferes).not.toHaveBeenCalled();
    });

    it('el barrido solo toma viajes sin chofer que ya fallaron y tienen intentos', async () => {
      const { service, viajesRepository } = crearConLimpieza();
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

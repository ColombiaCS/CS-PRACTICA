import { BadRequestException, ConflictException } from '@nestjs/common';
import { ServicesService } from './services.service';
import { operationStateFromLegacy } from './operations/service-operation-state';

describe('ServicesService transport settlement', () => {
  const serviciosRepository = {
    update: jest.fn(),
    findOne: jest.fn(),
    findOneBy: jest.fn(),
  };
  // `.update().set().where().returning().execute()` del contador de intentos
  // del reparto: el primer intento sin chofer es el que avisa al jefe.
  const contador: Record<string, jest.Mock> = {};
  for (const metodo of ['update', 'set', 'where', 'returning']) {
    contador[metodo] = jest.fn(() => contador);
  }
  contador.execute = jest.fn(() =>
    Promise.resolve({ raw: [{ reparto_reintentos: 1 }] }),
  );
  const viajesRepository = {
    update: jest.fn(),
    findOne: jest.fn(),
    createQueryBuilder: jest.fn(() => contador),
  };
  const usuariosRepository = { findOneBy: jest.fn() };
  const conversationsRepository = {
    create: jest.fn((value) => value),
    save: jest.fn(),
  };
  const realtime = {
    emitToJefes: jest.fn(),
    emitToBoss: jest.fn(),
    emitToClient: jest.fn(),
    emitToEmployee: jest.fn(),
  };
  const loyalty = { awardForFinalizedService: jest.fn() };
  const aiMessageService = {
    generate: jest.fn().mockResolvedValue('Mensaje IA'),
    generateAgencyMessage: jest.fn().mockResolvedValue('Mensaje Agencia'),
  };
  const liquidationSync = {
    syncOfficeRecord: jest.fn().mockResolvedValue(null),
  };
  const uploadService = {
    uploadEvidence: jest.fn(),
  };
  const serviceOperations = {
    currentState: jest.fn(
      (item) => item.operationalState ?? operationStateFromLegacy(item),
    ),
    transition: jest.fn().mockResolvedValue(undefined),
    recordEvent: jest.fn().mockResolvedValue(undefined),
  };

  /*
   * Se construye por nombre y no con `new`.
   *
   * Con la lista posicional, cada dependencia nueva del servicio --y son mas de
   * veinte-- desplazaba todos los dobles y estas pruebas fallaban por un motivo
   * ajeno a lo que probaban. El registro y los dos relojes en memoria entran como
   * dobles porque `Object.create` no ejecuta los campos inicializados.
   */
  const service = Object.create(ServicesService.prototype) as ServicesService;
  Object.assign(service, {
    logger: { error: jest.fn(), warn: jest.fn(), log: jest.fn() },
    waitTimeouts: new Map(),
    dispatchTimeouts: new Map(),
    serviciosRepository,
    viajesRepository,
    choferesRepository: {},
    usuariosRepository,
    conversationsRepository,
    bankAccountsRepository: {},
    paymentReceiptValidationsRepository: {},
    realtimeEventsService: realtime,
    aiMessageService,
    loyaltyService: loyalty,
    liquidationSync,
    configService: { get: jest.fn() },
    disciplineService: {},
    uploadService,
    // empleadas: solo las usa el cierre por la empleada.
    empleadasRepository: { findOne: jest.fn() },
    // catalogo de extras, extras cobrados y participantes: solo los usa
    // agregar un extra. Ninguna de las dos cosas se ejercita aqui.
    extrasCatalogoRepository: {},
    extrasServicioRepository: {},
    serviceParticipantsRepository: {},
    serviceOperations,
    notificationsService: { notificar: jest.fn().mockResolvedValue(1) },
  });

  beforeEach(() => jest.clearAllMocks());

  it('does not calculate a route or coerce NULL coordinates to 0,0', () => {
    expect(
      (service as any).travelMinutes(
        { ubicacionClienteLat: null, ubicacionClienteLng: null },
        { ubicacionClienteLat: 20, ubicacionClienteLng: -100 },
      ),
    ).toBe(0);
    const link = (service as any).buildUberLinkForTrip(
      {
        ubicacionClienteLat: null,
        ubicacionClienteLng: null,
        empleada: { ubicacionLat: 20, ubicacionLng: -100 },
      },
      'regreso',
    );
    expect(link).not.toContain('latitude]=null');
    expect(link).not.toContain('longitude]=null');
  });

  it('rechaza una tarifa inválida sin modificar el viaje', async () => {
    await expect(
      service.confirmUberFare('trip', 'boss', 0),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(viajesRepository.update).not.toHaveBeenCalled();
  });

  /*
   * La captura queda en R2 y ella la ve en su portal tras el push.
   */
  it('almacena en R2 y avisa por push una captura cargada desde el panel', async () => {
    viajesRepository.findOne.mockResolvedValue({
      id: 'trip',
      tipo: 'ida',
      proveedorTransporte: 'uber',
      servicio: {
        jefeId: 'boss',
        empleada: { usuarioId: 'employee-user', usuario: {} },
      },
    });
    usuariosRepository.findOneBy.mockResolvedValue({ id: 'boss', rol: 'jefe' });
    uploadService.uploadEvidence.mockResolvedValue({
      url: 'https://media.example.com/evidencias/uber/trip/image.jpg',
    });

    const result = await service.saveUberScreenshotFromDashboard(
      'trip',
      'boss',
      {
        buffer: Buffer.from('image'),
        mimetype: 'image/jpeg',
        originalname: 'uber.jpg',
      },
    );

    expect(uploadService.uploadEvidence).toHaveBeenCalledWith(
      expect.objectContaining({ folder: 'uber', scopeId: 'trip' }),
    );
    expect(
      uploadService.uploadEvidence.mock.invocationCallOrder[0],
    ).toBeLessThan(viajesRepository.update.mock.invocationCallOrder[0]);
    expect(viajesRepository.update).toHaveBeenCalledTimes(1);
    expect(viajesRepository.update).toHaveBeenCalledWith(
      'trip',
      expect.objectContaining({
        uberScreenshotUrl:
          'https://media.example.com/evidencias/uber/trip/image.jpg',
      }),
    );
    expect(
      (service as any).notificationsService.notificar,
    ).toHaveBeenCalledWith(
      'employee-user',
      expect.objectContaining({ url: '/empleada/portal' }),
    );
    expect(result).toEqual({
      imageUrl: 'https://media.example.com/evidencias/uber/trip/image.jpg',
    });
  });

  it('no envía ni registra la captura si falla R2', async () => {
    viajesRepository.findOne.mockResolvedValue({
      id: 'trip',
      tipo: 'ida',
      proveedorTransporte: 'uber',
      servicio: {
        jefeId: 'boss',
        empleada: { usuario: {} },
      },
    });
    usuariosRepository.findOneBy.mockResolvedValue({ id: 'boss', rol: 'jefe' });
    uploadService.uploadEvidence.mockRejectedValue(new Error('R2 unavailable'));

    await expect(
      service.saveUberScreenshotFromDashboard('trip', 'boss', {
        buffer: Buffer.from('image'),
        mimetype: 'image/jpeg',
        originalname: 'uber.jpg',
      }),
    ).rejects.toThrow('R2 unavailable');
    expect(viajesRepository.update).not.toHaveBeenCalled();
  });

  it('reemplaza la tarifa del regreso sin cerrar la liquidación', async () => {
    viajesRepository.findOne.mockResolvedValue({
      id: 'trip',
      tipo: 'regreso',
      servicioId: 'service',
      proveedorTransporte: 'uber',
      servicio: { jefeId: 'boss', empleada: { usuario: {} } },
    });
    usuariosRepository.findOneBy.mockResolvedValue({ id: 'boss', rol: 'jefe' });
    serviciosRepository.findOneBy.mockResolvedValue({
      totalTransporte: 235.5,
      totalFinal: 1235.5,
    });
    const receiptSpy = jest
      .spyOn(service, 'sendFinalReceiptAndAward')
      .mockResolvedValue();

    await service.confirmUberFare('trip', 'boss', 185.5);

    expect(viajesRepository.update).toHaveBeenCalledWith(
      'trip',
      expect.objectContaining({ tarifa: 185.5 }),
    );
    expect(serviciosRepository.update).not.toHaveBeenCalled();
    expect(receiptSpy).toHaveBeenCalledWith('service');
  });

  describe('correccion de una tarifa ya confirmada', () => {
    const tripConfirmado = () => ({
      id: 'trip',
      tipo: 'ida',
      estado: 'finalizado',
      servicioId: 'service',
      proveedorTransporte: 'uber',
      tarifa: 100,
      fareConfirmedAt: new Date('2026-12-01T10:00:00Z'),
      servicio: {
        jefeId: 'boss',
        estado: 'finalizado',
        empleada: { usuario: {} },
      },
    });

    it('exige motivo de al menos 10 caracteres y no toca nada sin el', async () => {
      viajesRepository.findOne.mockResolvedValue(tripConfirmado());
      usuariosRepository.findOneBy.mockResolvedValue({
        id: 'boss',
        rol: 'jefe',
      });

      await expect(
        service.confirmUberFare('trip', 'boss', 150, 'corto'),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(viajesRepository.update).not.toHaveBeenCalled();
      expect(liquidationSync.syncOfficeRecord).not.toHaveBeenCalled();
    });

    it('con el efectivo ya saldado corrige por la sincronizacion y deja asiento', async () => {
      viajesRepository.findOne.mockResolvedValue(tripConfirmado());
      usuariosRepository.findOneBy.mockResolvedValue({
        id: 'boss',
        rol: 'jefe',
      });
      serviciosRepository.findOneBy.mockResolvedValue({});
      const tripRepo = { update: jest.fn().mockResolvedValue(undefined) };
      const auditoria = {
        create: jest.fn((v) => v),
        save: jest.fn().mockResolvedValue(undefined),
      };
      const manager = {
        getRepository: jest.fn((entidad: { name: string }) =>
          entidad.name === 'Viajes' ? tripRepo : auditoria,
        ),
      };
      (viajesRepository as any).manager = {
        transaction: (fn: (m: unknown) => unknown) => fn(manager),
      };

      await service.confirmUberFare(
        'trip',
        'boss',
        150,
        'El conductor cobro peaje no registrado',
      );

      expect(tripRepo.update).toHaveBeenCalledWith(
        'trip',
        expect.objectContaining({ tarifa: 150 }),
      );
      expect(auditoria.save).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'uber_fare_corrected',
          reason: 'El conductor cobro peaje no registrado',
          result: { tarifa: 150, diferencia: 50 },
        }),
      );
      expect(liquidationSync.syncOfficeRecord).toHaveBeenCalledWith('service');
    });

    it('repetir la misma tarifa no es una correccion y no pide motivo', async () => {
      viajesRepository.findOne.mockResolvedValue(tripConfirmado());
      usuariosRepository.findOneBy.mockResolvedValue({
        id: 'boss',
        rol: 'jefe',
      });
      serviciosRepository.findOneBy.mockResolvedValue({});

      await expect(
        service.confirmUberFare('trip', 'boss', 100),
      ).resolves.toBeDefined();
    });
  });

  it('impide que otra empleada actualice el estado del Uber', async () => {
    viajesRepository.findOne.mockResolvedValue({
      id: 'trip',
      estado: 'aceptado',
      proveedorTransporte: 'uber',
      servicio: {
        jefeId: 'boss',
        empleada: { usuarioId: 'assigned-user', usuario: {} },
      },
    });
    usuariosRepository.findOneBy.mockResolvedValue({
      id: 'other-user',
      rol: 'empleada',
    });

    await expect(
      service.updateUberStatus('trip', 'other-user', 'employee_en_route'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(viajesRepository.update).not.toHaveBeenCalled();
  });

  it('permite al jefe marcar que el Uber llegó después de ir en camino', async () => {
    viajesRepository.findOne.mockResolvedValue({
      id: 'trip',
      estado: 'en_camino',
      proveedorTransporte: 'uber',
      servicioId: 'service',
      servicio: {
        jefeId: 'boss',
        empleadaId: 'employee',
        empleada: { usuarioId: 'employee-user', usuario: {} },
      },
    });
    usuariosRepository.findOneBy.mockResolvedValue({
      id: 'boss',
      rol: 'jefe',
    });

    await service.updateUberStatus('trip', 'boss', 'uber_arrived');

    expect(viajesRepository.update).toHaveBeenCalledWith('trip', {
      estado: 'llegado',
    });
    // La modelo se entera en su portal y por push.
    expect(realtime.emitToEmployee).toHaveBeenCalledWith(
      'employee',
      expect.objectContaining({ type: 'uber_arrived' }),
    );
    expect(
      (service as any).notificationsService.notificar,
    ).toHaveBeenCalledWith(
      'employee-user',
      expect.objectContaining({
        titulo: 'Tu Uber ya llegó',
        dedupeKey: 'employee:uber_arrived:trip',
      }),
    );
  });

  it('exige tarifa antes de marcar el Uber en camino', async () => {
    viajesRepository.findOne.mockResolvedValue({
      id: 'trip',
      estado: 'aceptado',
      tarifa: 0,
      proveedorTransporte: 'uber',
      servicio: { jefeId: 'boss', empleada: { usuario: {} } },
    });
    usuariosRepository.findOneBy.mockResolvedValue({ id: 'boss', rol: 'jefe' });

    await expect(
      service.updateUberStatus('trip', 'boss', 'uber_en_route'),
    ).rejects.toThrow('Primero registra la tarifa');
    expect(viajesRepository.update).not.toHaveBeenCalled();
  });

  it('crea y despacha un viaje interno de ida cuando todavía no existe', async () => {
    const serviceRow = {
      id: 'service',
      jefeId: 'boss',
      empleadaId: 'employee',
      operationalState: 'esperando_transporte_ida',
      customerTransportCharge: 200,
    };
    const serviceRepository = {
      createQueryBuilder: jest.fn(() => ({
        setLock: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(serviceRow),
      })),
    };
    const manager = {
      getRepository: jest.fn(() => serviceRepository),
      findOneBy: jest
        .fn()
        .mockResolvedValueOnce({ id: 'boss', rol: 'jefe' })
        .mockResolvedValueOnce({
          id: 'employee',
          jefeId: 'boss',
          jefeSecundarioId: null,
        }),
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((_entity, value) => ({
        ...value,
        id: 'internal-trip',
      })),
      save: jest.fn((_entity, value) => value),
    };
    (serviciosRepository as any).manager = {
      transaction: jest.fn((callback) => callback(manager)),
    };
    const dispatch = jest
      .spyOn(service as any, 'dispatchViaje')
      .mockResolvedValue(undefined);

    const result = await service.assignInternalTransport('service', 'boss');

    expect(result.id).toBe('internal-trip');
    expect(manager.save).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        tipo: 'ida',
        proveedorTransporte: 'interno',
        estado: 'notificado',
        choferId: null,
      }),
    );
    expect(dispatch).toHaveBeenCalledWith('internal-trip');
    expect(realtime.emitToBoss).toHaveBeenCalledWith(
      'boss',
      expect.objectContaining({ type: 'internal_transport_selected' }),
    );
    expect(realtime.emitToEmployee).toHaveBeenCalledWith(
      'employee',
      expect.objectContaining({ type: 'internal_transport_selected' }),
    );
    dispatch.mockRestore();
  });

  it('registra plataforma, enlace y costo externo sin finalizar el viaje', async () => {
    const serviceRow = {
      id: 'service',
      jefeId: 'boss',
      empleadaId: 'employee',
      operationalState: 'esperando_transporte_ida',
    };
    const tripRow = {
      id: 'trip',
      servicioId: 'service',
      tipo: 'ida',
      estado: 'aceptado',
      proveedorTransporte: 'uber',
      externalPlatform: null,
      externalSharedLink: null,
      tarifa: 0,
      fareConfirmedAt: null,
      choferId: null,
    };
    const serviceRepository = {
      createQueryBuilder: jest.fn(() => ({
        setLock: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(serviceRow),
      })),
    };
    const manager = {
      getRepository: jest.fn(() => serviceRepository),
      findOneBy: jest
        .fn()
        .mockResolvedValueOnce({ id: 'boss', rol: 'jefe' })
        .mockResolvedValueOnce({
          id: 'employee',
          usuarioId: 'employee-user',
          jefeId: 'boss',
          jefeSecundarioId: null,
        }),
      findOne: jest.fn().mockResolvedValue(tripRow),
      create: jest.fn((_entity, value) => value),
      save: jest.fn((_entity, value) => value),
    };
    (serviciosRepository as any).manager = {
      transaction: jest.fn((callback) => callback(manager)),
    };
    (service as any).empleadasRepository.findOne = jest.fn().mockResolvedValue({
      usuario: {},
    });

    await service.assignExternalTransport('service', 'boss', {
      platform: 'DiDi',
      sharedLink: 'https://example.test/trip/123',
      amount: 175.5,
    });

    expect(manager.save).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        externalPlatform: 'DiDi',
        externalSharedLink: 'https://example.test/trip/123',
        tarifa: 175.5,
        fareConfirmedAt: expect.any(Date),
      }),
    );
    expect(serviceOperations.transition).toHaveBeenCalledWith(
      'service',
      'asignar_transporte_ida',
      { userId: 'boss', type: 'jefe' },
      expect.objectContaining({
        eventType: 'EXTERNAL_TRANSPORT_ASSIGNED',
      }),
    );
    serviceRow.operationalState = 'transporte_ida_asignado';
    manager.findOneBy
      .mockResolvedValueOnce({ id: 'boss', rol: 'jefe' })
      .mockResolvedValueOnce({
        id: 'employee',
        usuarioId: 'employee-user',
        jefeId: 'boss',
        jefeSecundarioId: null,
      });
    const saves = manager.save.mock.calls.length;
    await service.assignExternalTransport('service', 'boss', {
      platform: 'DiDi',
      sharedLink: 'https://example.test/trip/123',
      amount: 175.5,
    });
    expect(manager.save).toHaveBeenCalledTimes(saves);
  });

  it.each([
    [
      { platform: '', sharedLink: 'https://example.test/trip', amount: 10 },
      'plataforma',
    ],
    [{ platform: 'Uber', sharedLink: '', amount: 10 }, 'enlace'],
    [
      { platform: 'Uber', sharedLink: 'https://example.test/trip', amount: 0 },
      'costo',
    ],
    [
      { platform: 'Uber', sharedLink: 'http://example.test/trip', amount: 10 },
      'HTTPS',
    ],
  ])('rechaza transporte externo sin %s', async (input) => {
    await expect(
      service.assignExternalTransport('service', 'boss', input),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('asigna regreso externo sin crear un paso de captura', async () => {
    const serviceRow = {
      id: 'service',
      jefeId: 'boss',
      empleadaId: 'employee',
      operationalState: 'preparando_regreso',
    };
    const serviceRepository = {
      createQueryBuilder: jest.fn(() => ({
        setLock: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(serviceRow),
      })),
    };
    const manager = {
      getRepository: jest.fn(() => serviceRepository),
      findOneBy: jest
        .fn()
        .mockResolvedValueOnce({ id: 'boss', rol: 'jefe' })
        .mockResolvedValueOnce({
          id: 'employee',
          usuarioId: 'employee-user',
          jefeId: 'boss',
          jefeSecundarioId: null,
        }),
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((_entity, value) => ({
        ...value,
        id: 'return-trip',
        proveedorTransporte: 'uber',
      })),
      save: jest.fn((_entity, value) => value),
    };
    (serviciosRepository as any).manager = {
      transaction: jest.fn((callback) => callback(manager)),
    };
    (service as any).empleadasRepository.findOne = jest.fn().mockResolvedValue({
      usuario: {},
    });

    const result = await service.assignExternalTransport('service', 'boss', {
      platform: 'Otro',
      sharedLink: 'https://example.test/return',
      amount: 88.25,
    });

    expect(result.id).toBe('return-trip');
    expect(manager.save).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        externalPlatform: 'Otro',
        externalSharedLink: 'https://example.test/return',
        tarifa: 88.25,
        fareConfirmedAt: expect.any(Date),
      }),
    );
    expect(serviceOperations.transition).toHaveBeenCalledWith(
      'service',
      'asignar_transporte_regreso',
      { userId: 'boss', type: 'jefe' },
      expect.objectContaining({ eventType: 'EXTERNAL_TRANSPORT_ASSIGNED' }),
    );
  });

  /*
   * El cierre de la liquidacion se comprueba sobre el servicio entero.
   *
   * Antes lo decidia cada paso por su cuenta mirando solo el viaje que tenia
   * delante, y de ahi salian las dos formas de romperlo: cerrar con el Uber de
   * ida sin tarifa, o no cerrar nunca por haber hecho los pasos en otro orden.
   */
  const servicioConViajes = (viajes: Record<string, unknown>[]) => ({
    id: 'service',
    jefeId: 'boss',
    estado: 'finalizado',
    estadoLiquidacion: 'transporte_pendiente',
    viajes,
  });

  const llegadaDelRegreso = () => {
    viajesRepository.findOne.mockResolvedValue({
      id: 'trip',
      servicioId: 'service',
      tipo: 'regreso',
      estado: 'en_curso',
      proveedorTransporte: 'uber',
      fareConfirmedAt: null,
      servicio: {
        jefeId: 'boss',
        clienteId: 'client',
        empleadaId: 'employee',
        empleada: { usuarioId: 'employee-user', usuario: {} },
      },
    });
    usuariosRepository.findOneBy.mockResolvedValue({
      id: 'employee-user',
      rol: 'empleada',
    });
  };

  it('no cierra el regreso en Uber hasta que se confirme la tarifa', async () => {
    llegadaDelRegreso();
    serviciosRepository.findOne.mockResolvedValue(
      servicioConViajes([
        {
          tipo: 'regreso',
          estado: 'finalizado',
          proveedorTransporte: 'uber',
          fareConfirmedAt: null,
        },
      ]),
    );

    await service.updateUberStatus('trip', 'employee-user', 'employee_arrived');

    expect(viajesRepository.update).toHaveBeenCalledWith(
      'trip',
      expect.objectContaining({ estado: 'finalizado' }),
    );
    expect(serviciosRepository.update).not.toHaveBeenCalledWith(
      'service',
      expect.objectContaining({ estadoLiquidacion: 'cerrada' }),
    );
  });

  it('no cierra mientras el Uber de ida siga sin tarifa', async () => {
    llegadaDelRegreso();
    serviciosRepository.findOne.mockResolvedValue(
      servicioConViajes([
        {
          tipo: 'ida',
          estado: 'finalizado',
          proveedorTransporte: 'uber',
          fareConfirmedAt: null,
        },
        {
          tipo: 'regreso',
          estado: 'finalizado',
          proveedorTransporte: 'uber',
          fareConfirmedAt: new Date(),
        },
      ]),
    );

    await service.updateUberStatus('trip', 'employee-user', 'employee_arrived');

    expect(serviciosRepository.update).not.toHaveBeenCalledWith(
      'service',
      expect.objectContaining({ estadoLiquidacion: 'cerrada' }),
    );
  });

  it('cierra cuando los dos viajes estan terminados y con tarifa', async () => {
    llegadaDelRegreso();
    serviciosRepository.findOne.mockResolvedValue(
      servicioConViajes([
        {
          tipo: 'ida',
          estado: 'finalizado',
          proveedorTransporte: 'uber',
          fareConfirmedAt: new Date(),
        },
        {
          tipo: 'regreso',
          estado: 'finalizado',
          proveedorTransporte: 'uber',
          fareConfirmedAt: new Date(),
        },
      ]),
    );

    await service.updateUberStatus('trip', 'employee-user', 'employee_arrived');

    expect(serviciosRepository.update).toHaveBeenCalledWith('service', {
      estadoLiquidacion: 'cerrada',
    });
  });

  it('permite repetir la llegada si el viaje ya se guardó como finalizado', async () => {
    viajesRepository.findOne.mockResolvedValue({
      id: 'trip',
      servicioId: 'service',
      tipo: 'regreso',
      estado: 'finalizado',
      proveedorTransporte: 'uber',
      servicio: {
        jefeId: 'boss',
        clienteId: 'client',
        empleadaId: 'employee',
        horaLlegadaCasa: new Date(),
        empleada: { usuarioId: 'employee-user', usuario: {} },
      },
    });
    usuariosRepository.findOneBy.mockResolvedValue({
      id: 'employee-user',
      rol: 'empleada',
    });

    await expect(
      service.updateUberStatus('trip', 'employee-user', 'employee_arrived'),
    ).resolves.toBeUndefined();

    expect(viajesRepository.update).not.toHaveBeenCalled();
    expect(liquidationSync.syncOfficeRecord).toHaveBeenCalledWith('service');
  });

  // El jefe se entera por el evento del panel.
  it('avisa al jefe por el evento cuando la empleada sube al Uber', async () => {
    viajesRepository.findOne.mockResolvedValue({
      id: 'trip',
      servicioId: 'service',
      tipo: 'ida',
      estado: 'aceptado',
      proveedorTransporte: 'uber',
      servicio: {
        id: 'service',
        jefeId: 'boss',
        clienteId: 'client',
        empleadaId: 'employee',
        empleada: {
          nombreArtistico: 'Andrea',
          usuarioId: 'employee-user',
          usuario: {},
        },
      },
    });
    usuariosRepository.findOneBy.mockResolvedValue({
      id: 'employee-user',
      rol: 'empleada',
    });

    await service.updateUberStatus(
      'trip',
      'employee-user',
      'employee_en_route',
    );

    expect(realtime.emitToBoss).toHaveBeenCalledWith(
      'boss',
      expect.objectContaining({
        type: 'trip_status_updated',
        data: expect.objectContaining({ action: 'employee_en_route' }),
      }),
    );
  });

  it('cambia un viaje pendiente de chofer a Uber', async () => {
    const trip = {
      id: 'trip',
      servicioId: 'service',
      tipo: 'ida',
      estado: 'notificado',
      proveedorTransporte: 'interno',
      choferId: null,
      choferesNotificados: [],
    };
    const manager = {
      findOne: jest.fn().mockResolvedValue(trip),
      findOneBy: jest
        .fn()
        .mockResolvedValueOnce({ id: 'service', jefeId: 'boss' })
        .mockResolvedValueOnce({ id: 'boss', rol: 'jefe' }),
      save: jest.fn().mockImplementation((_entity, value) => value),
      update: jest.fn(),
    };
    (serviciosRepository as any).manager = {
      transaction: jest.fn((callback) => callback(manager)),
    };
    serviciosRepository.findOne.mockResolvedValue({
      id: 'service',
      jefeId: 'boss',
      ubicacionClienteLat: 1,
      ubicacionClienteLng: 2,
      empleada: { ubicacionLat: 3, ubicacionLng: 4, usuario: {} },
      jefe: {},
    });

    const result = await service.changeTripTransport('trip', 'boss', 'uber');

    expect(result.trip.proveedorTransporte).toBe('uber');
    expect(result.trip.estado).toBe('aceptado');
    expect(result.trip.tarifa).toBe(0);
    expect(result.uberLink).toBeUndefined();
    expect(realtime.emitToBoss).toHaveBeenCalledWith(
      'boss',
      expect.objectContaining({ type: 'trip_transport_changed' }),
    );
  });

  it('al pasar a Uber un viaje ofertado libera la tarjeta del chofer que la tenia', async () => {
    const trip = {
      id: 'trip',
      servicioId: 'service',
      tipo: 'ida',
      estado: 'notificado',
      proveedorTransporte: 'interno',
      choferId: 'chofer-1',
      ofertaExpiraEn: new Date(),
      choferesNotificados: ['chofer-1'],
    };
    const manager = {
      findOne: jest.fn().mockResolvedValue(trip),
      findOneBy: jest
        .fn()
        .mockResolvedValueOnce({ id: 'service', jefeId: 'boss' })
        .mockResolvedValueOnce({ id: 'boss', rol: 'jefe' }),
      save: jest.fn().mockImplementation((_entity, value) => value),
      update: jest.fn(),
    };
    (serviciosRepository as any).manager = {
      transaction: jest.fn((callback) => callback(manager)),
    };
    serviciosRepository.findOne.mockResolvedValue({
      id: 'service',
      jefeId: 'boss',
      empleada: { usuario: {} },
      jefe: {},
    });
    (realtime as any).emitToDriver = jest.fn();

    const result = await service.changeTripTransport('trip', 'boss', 'uber');

    expect(result.trip.ofertaExpiraEn).toBeNull();
    expect((realtime as any).emitToDriver).toHaveBeenCalledWith('chofer-1', {
      type: 'trip_offer_released',
      data: { tripId: 'trip' },
    });
  });

  it('impide cambiar el transporte cuando el viaje está en curso', async () => {
    const manager = {
      findOne: jest.fn().mockResolvedValue({
        id: 'trip',
        servicioId: 'service',
        estado: 'en_curso',
        proveedorTransporte: 'interno',
      }),
      findOneBy: jest
        .fn()
        .mockResolvedValueOnce({ id: 'service', jefeId: 'boss' })
        .mockResolvedValueOnce({ id: 'boss', rol: 'jefe' }),
    };
    (serviciosRepository as any).manager = {
      transaction: jest.fn((callback) => callback(manager)),
    };

    await expect(
      service.changeTripTransport('trip', 'boss', 'uber'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('impide cambiar el transporte si ya existe un chofer asignado que aceptó el viaje', async () => {
    const manager = {
      findOne: jest.fn().mockResolvedValue({
        id: 'trip',
        servicioId: 'service',
        estado: 'aceptado',
        proveedorTransporte: 'interno',
        choferId: 'driver',
      }),
      findOneBy: jest
        .fn()
        .mockResolvedValueOnce({ id: 'service', jefeId: 'boss' })
        .mockResolvedValueOnce({ id: 'boss', rol: 'jefe' }),
    };
    (serviciosRepository as any).manager = {
      transaction: jest.fn((callback) => callback(manager)),
    };

    await expect(
      service.changeTripTransport('trip', 'boss', 'uber'),
    ).rejects.toThrow('el viaje ya tiene un chofer asignado');
  });

  it('deja el inicio en manos de la empleada después de llegar en Uber', async () => {
    const assignedService = {
      id: 'service',
      jefeId: 'boss',
      estado: 'en_curso',
      operationalState: 'empleada_en_camino',
      empleadaId: 'employee',
      empleada: { usuarioId: 'employee-user', usuario: {} },
    };
    viajesRepository.findOne.mockResolvedValue({
      id: 'trip',
      servicioId: 'service',
      tipo: 'ida',
      estado: 'en_curso',
      proveedorTransporte: 'uber',
      servicio: assignedService,
    });
    usuariosRepository.findOneBy.mockResolvedValue({
      id: 'employee-user',
      rol: 'empleada',
    });
    serviciosRepository.findOne.mockResolvedValue(assignedService);

    await service.updateUberStatus('trip', 'employee-user', 'employee_arrived');

    expect(serviciosRepository.update).not.toHaveBeenCalledWith(
      'service',
      expect.objectContaining({ horaInicioServicio: expect.any(Date) }),
    );
    expect(serviceOperations.transition).toHaveBeenCalledWith(
      'service',
      'empleada_llega',
      expect.objectContaining({ type: 'empleada' }),
      expect.objectContaining({ eventType: 'EMPLOYEE_ARRIVED' }),
    );
    expect(realtime.emitToBoss).not.toHaveBeenCalledWith(
      'boss',
      expect.objectContaining({ type: 'scheduled_service_started' }),
    );
  });

  it('tampoco inicia automáticamente una cita agendada al llegar en Uber', async () => {
    const scheduledService = {
      id: 'service',
      jefeId: 'boss',
      estado: 'agendado',
      operationalState: 'empleada_en_camino',
      empleadaId: 'employee',
      empleada: { usuarioId: 'employee-user', usuario: {} },
    };
    viajesRepository.findOne.mockResolvedValue({
      id: 'trip',
      servicioId: 'service',
      tipo: 'ida',
      estado: 'en_curso',
      proveedorTransporte: 'uber',
      servicio: scheduledService,
    });
    usuariosRepository.findOneBy.mockResolvedValue({
      id: 'employee-user',
      rol: 'empleada',
    });
    serviciosRepository.findOne.mockResolvedValue(scheduledService);

    await service.updateUberStatus('trip', 'employee-user', 'employee_arrived');

    expect(serviciosRepository.update).not.toHaveBeenCalledWith(
      'service',
      expect.objectContaining({ estado: 'en_curso' }),
    );
  });

  it('avisa al jefe cuando falta la ubicación de la empleada para despachar el viaje de ida', async () => {
    viajesRepository.findOne.mockResolvedValue({
      id: 'trip',
      tipo: 'ida',
      estado: 'notificado',
      choferesNotificados: [],
      servicio: {
        id: 'service',
        jefeId: 'boss',
        empleada: {
          usuarioId: 'employee-user',
          ubicacionLat: null,
          ubicacionLng: null,
        },
      },
      passengers: [],
    });

    await service.dispatchViaje('trip');

    // El motivo viaja en el evento del panel.
    expect(realtime.emitToBoss).toHaveBeenCalledWith(
      'boss',
      expect.objectContaining({
        type: 'no_drivers_available',
        data: expect.objectContaining({
          motivo: expect.stringContaining('ubicación de la modelo'),
        }),
      }),
    );
    // El viaje no se queda parado: el intento queda registrado para el barrido.
    expect(contador.execute).toHaveBeenCalled();
    // Y se le pide a la modelo que comparta su ubicacion, una vez por viaje.
    expect(
      (service as any).notificationsService.notificar,
    ).toHaveBeenCalledWith(
      'employee-user',
      expect.objectContaining({
        dedupeKey: 'employee:compartir_ubicacion:trip',
        url: '/empleada/portal',
      }),
    );
  });

  it('no reparte con una ubicacion de la modelo de hace mas de 15 minutos: espera y avisa', async () => {
    viajesRepository.findOne.mockResolvedValue({
      id: 'trip',
      tipo: 'ida',
      estado: 'notificado',
      choferesNotificados: [],
      servicio: {
        id: 'service',
        jefeId: 'boss',
        empleada: {
          usuarioId: 'employee-user',
          ubicacionLat: 20.59,
          ubicacionLng: -100.39,
          ultimaUbicacionAt: new Date(Date.now() - 20 * 60_000),
        },
      },
      passengers: [],
    });
    const reclamar = jest.spyOn(service as any, 'reclamarOferta');

    await service.dispatchViaje('trip');

    expect(reclamar).not.toHaveBeenCalled();
    expect(contador.execute).toHaveBeenCalled();
    expect(realtime.emitToBoss).toHaveBeenCalledWith(
      'boss',
      expect.objectContaining({
        data: expect.objectContaining({
          motivo: expect.stringContaining('hace más de 15 minutos'),
        }),
      }),
    );
    reclamar.mockRestore();
  });

  it('una ubicacion de la modelo sin marca de tiempo cuenta como vieja', async () => {
    viajesRepository.findOne.mockResolvedValue({
      id: 'trip',
      tipo: 'ida',
      estado: 'notificado',
      choferesNotificados: [],
      servicio: {
        id: 'service',
        jefeId: 'boss',
        empleada: {
          usuarioId: 'employee-user',
          ubicacionLat: 20.59,
          ubicacionLng: -100.39,
          ultimaUbicacionAt: null,
        },
      },
      passengers: [],
    });
    const reclamar = jest.spyOn(service as any, 'reclamarOferta');

    await service.dispatchViaje('trip');

    expect(reclamar).not.toHaveBeenCalled();
    reclamar.mockRestore();
  });

  it('avisa al jefe cuando falta la ubicación del cliente para despachar el viaje de regreso', async () => {
    viajesRepository.findOne.mockResolvedValue({
      id: 'trip',
      tipo: 'regreso',
      estado: 'notificado',
      choferesNotificados: [],
      servicio: {
        id: 'service',
        jefeId: 'boss',
        ubicacionClienteLat: null,
        ubicacionClienteLng: null,
      },
      passengers: [],
    });

    await service.dispatchViaje('trip');

    expect(realtime.emitToBoss).toHaveBeenCalledWith(
      'boss',
      expect.objectContaining({
        type: 'no_drivers_available',
        data: expect.objectContaining({
          motivo: expect.stringContaining('ubicación del cliente'),
        }),
      }),
    );
  });

  /*
   * Avance del viaje por la empleada.
   *
   * El viaje con chofer lo avanza el chofer, y el estado del servicio se
   * comprueba antes de escribir el viaje: un 409 no puede dejar el viaje
   * movido.
   */
  describe('la empleada marca su trayecto', () => {
    const viajeDe = (
      proveedor: 'interno' | 'uber',
      estadoDelServicio: string,
      estadoDelViaje = 'aceptado',
    ) => {
      viajesRepository.findOne.mockResolvedValue({
        id: 'trip',
        servicioId: 'service',
        tipo: 'regreso',
        estado: estadoDelViaje,
        proveedorTransporte: proveedor,
        servicio: {
          jefeId: 'boss',
          clienteId: 'client',
          empleadaId: 'employee',
          operationalState: estadoDelServicio,
          empleada: { usuarioId: 'employee-user', usuario: {} },
        },
      });
      serviciosRepository.findOne.mockResolvedValue({
        id: 'service',
        operationalState: estadoDelServicio,
      });
    };
    const comoEmpleada = () =>
      usuariosRepository.findOneBy.mockResolvedValue({
        id: 'employee-user',
        rol: 'empleada',
      });

    it('no puede avanzar un viaje con chofer: lo hace el chofer', async () => {
      viajeDe('interno', 'transporte_regreso_asignado');
      comoEmpleada();

      await expect(
        service.updateUberStatus('trip', 'employee-user', 'employee_en_route'),
      ).rejects.toThrow('Este viaje lo avanza el chofer');

      expect(viajesRepository.update).not.toHaveBeenCalled();
      expect(serviceOperations.transition).not.toHaveBeenCalled();
    });

    it('tampoco puede darlo por terminado', async () => {
      viajeDe('interno', 'empleada_de_regreso', 'en_curso');
      comoEmpleada();

      await expect(
        service.updateUberStatus('trip', 'employee-user', 'employee_arrived'),
      ).rejects.toBeInstanceOf(ConflictException);

      expect(viajesRepository.update).not.toHaveBeenCalled();
    });

    it('un 409 por el estado del servicio no deja el viaje escrito', async () => {
      // El Uber existe, pero el servicio aun espera el transporte.
      viajeDe('uber', 'esperando_transporte_ida');
      comoEmpleada();

      await expect(
        service.updateUberStatus('trip', 'employee-user', 'employee_en_route'),
      ).rejects.toThrow('El transporte debe estar asignado');

      expect(viajesRepository.update).not.toHaveBeenCalled();
      expect(serviceOperations.transition).not.toHaveBeenCalled();
    });

    it('no da por llegada a quien nunca salio', async () => {
      viajeDe('uber', 'transporte_regreso_asignado', 'aceptado');
      comoEmpleada();

      await expect(
        service.updateUberStatus('trip', 'employee-user', 'employee_arrived'),
      ).rejects.toThrow('debe estar en camino');

      expect(viajesRepository.update).not.toHaveBeenCalled();
    });

    it('con el transporte externo asignado si avanza el viaje y el servicio', async () => {
      viajeDe('uber', 'transporte_regreso_asignado');
      comoEmpleada();

      await service.updateUberStatus(
        'trip',
        'employee-user',
        'employee_en_route',
      );

      expect(viajesRepository.update).toHaveBeenCalledWith(
        'trip',
        expect.objectContaining({ estado: 'en_curso' }),
      );
      expect(serviceOperations.transition).toHaveBeenCalledWith(
        'service',
        'empleada_regresa',
        expect.anything(),
        expect.anything(),
      );
    });

    it('un segundo toque sobre el mismo boton no es un error', async () => {
      viajeDe('uber', 'empleada_de_regreso', 'en_curso');
      comoEmpleada();

      await expect(
        service.updateUberStatus('trip', 'employee-user', 'employee_en_route'),
      ).resolves.toBeUndefined();

      expect(serviceOperations.transition).not.toHaveBeenCalled();
    });

    it('el jefe si puede forzar un viaje con chofer que se atasco', async () => {
      viajeDe('interno', 'transporte_regreso_asignado');
      usuariosRepository.findOneBy.mockResolvedValue({
        id: 'boss',
        rol: 'jefe',
      });

      await service.updateUberStatus('trip', 'boss', 'employee_en_route', true);

      expect(viajesRepository.update).toHaveBeenCalledWith(
        'trip',
        expect.objectContaining({ estado: 'en_curso' }),
      );
    });
  });
});

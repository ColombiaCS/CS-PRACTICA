import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { ServicesService } from './services.service';

describe('ServicesService.create', () => {
  const serviciosRepository = {
    findOne: jest.fn(),
    manager: {} as any,
  };
  const disciplineService = {
    assertOperationallyAllowed: jest.fn().mockResolvedValue(undefined),
  };
  const realtime = { emitToBoss: jest.fn() };
  const empleadasRepository = { findOne: jest.fn() };

  /*
   * Se construye por nombre y no con `new`.
   *
   * Con la lista posicional, cada dependencia nueva del servicio --y son mas de
   * veinte-- desplazaba todos los dobles y estas pruebas fallaban por un motivo
   * ajeno a lo que probaban. El registro entra como doble porque `Object.create`
   * no ejecuta los campos inicializados de la clase.
   */
  const service = Object.create(ServicesService.prototype) as ServicesService;
  Object.assign(service, {
    logger: { error: jest.fn(), warn: jest.fn(), log: jest.fn() },
    // Los dos relojes en memoria del servicio: son campos
    // inicializados de la clase, y `Object.create` no los ejecuta.
    waitTimeouts: new Map(),
    dispatchTimeouts: new Map(),
    serviciosRepository,
    viajesRepository: {},
    choferesRepository: {},
    usuariosRepository: {},
    bankAccountsRepository: {},
    paymentReceiptValidationsRepository: {},
    realtimeEventsService: realtime,
    aiMessageService: {},
    loyaltyService: {},
    liquidationSync: {},
    configService: {},
    disciplineService,
    uploadService: {},
    empleadasRepository,
    extrasCatalogoRepository: {},
    extrasServicioRepository: {},
    serviceParticipantsRepository: {},
  });

  let manager: {
    findOne: jest.Mock;
    find: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
    getRepository: jest.Mock;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    empleadasRepository.findOne.mockResolvedValue({
      id: 'employee',
      catalogoActivo: true,
    });
    // El bloqueo pesimista de la fila de la empleada, al inicio de reserveNext.
    const employeeQueryBuilder = {
      createQueryBuilder: jest.fn().mockReturnThis(),
      setLock: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOneOrFail: jest.fn().mockResolvedValue({ id: 'employee' }),
    };
    manager = {
      findOne: jest.fn().mockResolvedValue(null), // sin servicio en_curso previo
      find: jest.fn().mockResolvedValue([]), // sin solicitudes en competencia
      create: jest.fn((_entity, data) => data),
      save: jest.fn((_entity, data) => Promise.resolve(data)),
      getRepository: jest.fn().mockReturnValue(employeeQueryBuilder),
    };
    serviciosRepository.manager = {
      transaction: jest.fn((callback: any) => callback(manager)),
    };
  });

  /*
   * Un servicio del panel no viene de una conversacion con la IA. Sin fijar
   * esto en false, el puente que reenvia mensajes del cliente al tema del
   * jefe (que exige iaActiva === false) nunca los reenviaba: se perdian en
   * silencio porque la columna nace activada por defecto.
   */
  it('desactiva la IA por defecto en un servicio creado desde el panel', async () => {
    const resultado = await service.create({
      empleadaId: 'employee',
      jefeId: 'boss',
      clienteId: 'client',
    });

    expect(manager.create).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ iaActiva: false }),
    );
    expect(resultado.iaActiva).toBe(false);
  });

  it('respeta iaActiva si el llamador ya lo especifica', async () => {
    await service.create({
      empleadaId: 'employee',
      jefeId: 'boss',
      clienteId: 'client',
      iaActiva: true,
    });

    expect(manager.create).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ iaActiva: true }),
    );
  });
  it('guarda el nombre y la direccion del motel del sistema que eligio el panel', async () => {
    const lugarElegible = jest.fn().mockResolvedValue({
      id: 'motel-1',
      name: 'Motel Majestic',
      address: 'Av. Central 10',
      transportCharge: 600,
    });
    Object.assign(service, { transportOperations: { lugarElegible } });

    await service.create({
      empleadaId: 'employee',
      jefeId: 'boss',
      clienteId: 'client',
      presetLocationId: 'motel-1',
    });

    expect(manager.create).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        locationNameSnapshot: 'Motel Majestic',
        locationAddressSnapshot: 'Av. Central 10',
        // Sin cargo mandado, el lugar pone el suyo.
        customerTransportCharge: 600,
      }),
    );
  });

  it('respeta el cargo que manda el panel aunque el lugar lleve otro', async () => {
    const lugarElegible = jest.fn().mockResolvedValue({
      id: 'motel-1',
      name: 'Motel Majestic',
      address: 'Av. Central 10',
      transportCharge: 600,
    });
    Object.assign(service, { transportOperations: { lugarElegible } });

    await service.create({
      empleadaId: 'employee',
      jefeId: 'boss',
      clienteId: 'client',
      presetLocationId: 'motel-1',
      customerTransportCharge: 0,
    });

    expect(manager.create).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ customerTransportCharge: 0 }),
    );
  });

  it('no crea el servicio si el lugar esta vetado', async () => {
    const lugarElegible = jest
      .fn()
      .mockRejectedValue(new BadRequestException('Motel Venus está vetado'));
    Object.assign(service, { transportOperations: { lugarElegible } });

    await expect(
      service.create({
        empleadaId: 'employee',
        jefeId: 'boss',
        clienteId: 'client',
        presetLocationId: 'motel-1',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(serviciosRepository.manager.transaction).not.toHaveBeenCalled();
  });

  describe('quien es el cliente (SRV-09)', () => {
    it('rechaza un servicio sin cliente, sin nombre y sin notas', async () => {
      await expect(
        service.create({ empleadaId: 'employee', jefeId: 'boss', notas: '  ' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(serviciosRepository.manager.transaction).not.toHaveBeenCalled();
    });

    it.each([
      ['un cliente registrado', { clienteId: 'client' }],
      ['un nombre libre', { clienteNombreLibre: 'Marco' }],
      ['el motivo en las notas', { notas: 'Cliente sin registrar' }],
    ])('acepta %s', async (_caso, datos) => {
      await expect(
        service.create({ empleadaId: 'employee', jefeId: 'boss', ...datos }),
      ).resolves.toBeDefined();
    });
  });

  /*
   * Un id que no existe llegaba hasta el bloqueo de la fila y salia como 500;
   * una empleada fuera del catalogo recibia el servicio y este se quedaba
   * abierto en un portal que nadie atiende.
   */
  describe('la cita programada', () => {
    it('rechaza una fecha en el pasado antes de abrir ninguna transaccion', async () => {
      // SRV-08: una cita de ayer se aceptaba con 201.
      await expect(
        service.create({
          empleadaId: 'employee',
          clienteId: 'client',
          fechaProgramada: new Date(Date.now() - 3_600_000).toISOString(),
        }),
      ).rejects.toThrow('fecha y hora futura');
      expect(serviciosRepository.manager.transaction).not.toHaveBeenCalled();
    });

    it('rechaza una fecha que no se puede leer', async () => {
      await expect(
        service.create({
          empleadaId: 'employee',
          clienteId: 'client',
          fechaProgramada: 'manana',
        }),
      ).rejects.toThrow('fecha y hora futura');
    });
  });

  describe('la empleada a la que se le pide el servicio', () => {
    it('si no existe responde 404 y no abre ninguna transaccion', async () => {
      empleadasRepository.findOne.mockResolvedValue(null);
      await expect(
        service.create({ empleadaId: 'fantasma', clienteId: 'client' }),
      ).rejects.toThrow(NotFoundException);
      expect(serviciosRepository.manager.transaction).not.toHaveBeenCalled();
    });

    it('si esta inactiva responde 409 y no crea el servicio', async () => {
      empleadasRepository.findOne.mockResolvedValue({
        id: 'employee',
        catalogoActivo: false,
      });
      await expect(
        service.create({ empleadaId: 'employee', clienteId: 'client' }),
      ).rejects.toThrow(ConflictException);
      expect(serviciosRepository.manager.transaction).not.toHaveBeenCalled();
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('una empleada activa sigue recibiendo servicios', async () => {
      const resultado = await service.create({
        empleadaId: 'employee',
        jefeId: 'boss',
        clienteId: 'client',
      });
      expect(resultado.empleadaId).toBe('employee');
    });
  });

  describe('cobro de transporte por cercania a un lugar registrado', () => {
    const datos = {
      empleadaId: 'employee',
      jefeId: 'boss',
      clienteId: 'client',
      ubicacionClienteLat: 20.59,
      ubicacionClienteLng: -100.39,
    };

    it('un pin junto a un lugar cobra su cargo y anota con cual se equiparo', async () => {
      const cargoDeTransporte = jest.fn().mockResolvedValue({
        precio: 90,
        zona: null,
        lugar: { id: 'loc-1', name: 'Motel Venus', distanciaM: 45 },
        cercaDeVetado: null,
      });
      Object.assign(service, { transportOperations: { cargoDeTransporte } });

      await service.create({ ...datos });

      expect(cargoDeTransporte).toHaveBeenCalledWith(20.59, -100.39);
      expect(manager.create).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          customerTransportCharge: 90,
          cobradoComoLugarId: 'loc-1',
          cobradoComoLugarNombre: 'Motel Venus',
          cobradoComoDistanciaM: 45,
          cercaDeVetadoId: null,
        }),
      );
    });

    it('un pin junto a un lugar vetado queda pendiente con la advertencia y la tarifa externa', async () => {
      const cargoDeTransporte = jest.fn().mockResolvedValue({
        precio: 150,
        zona: null,
        lugar: null,
        cercaDeVetado: { id: 'loc-v', name: 'Motel Vetado', distanciaM: 70 },
      });
      Object.assign(service, { transportOperations: { cargoDeTransporte } });

      await service.create({ ...datos });

      expect(manager.create).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          customerTransportCharge: 150,
          cobradoComoLugarId: null,
          cercaDeVetadoId: 'loc-v',
          cercaDeVetadoNombre: 'Motel Vetado',
          cercaDeVetadoDistanciaM: 70,
        }),
      );
      const creado = manager.create.mock.calls.at(-1)?.[1];
      expect(creado.cercaDeVetadoAprobadoAt).toBeUndefined();
    });

    it('un cargo mandado a mano se respeta, pero la advertencia se anota igual', async () => {
      const cargoDeTransporte = jest.fn().mockResolvedValue({
        precio: 90,
        zona: null,
        lugar: { id: 'loc-1', name: 'Motel Venus', distanciaM: 45 },
        cercaDeVetado: null,
      });
      Object.assign(service, { transportOperations: { cargoDeTransporte } });

      await service.create({ ...datos, customerTransportCharge: 33 });

      const creado = manager.create.mock.calls.at(-1)?.[1];
      expect(creado.customerTransportCharge).toBe(33);
      // No se dice "cobrado como" de un monto que no salio de la cercania.
      expect(creado.cobradoComoLugarId).toBeUndefined();
    });

    it('si la medicion falla el servicio se crea con cargo cero y sin anotaciones', async () => {
      const cargoDeTransporte = jest.fn().mockRejectedValue(new Error('fallo'));
      Object.assign(service, { transportOperations: { cargoDeTransporte } });

      await service.create({ ...datos });

      const creado = manager.create.mock.calls.at(-1)?.[1];
      expect(creado.customerTransportCharge).toBe(0);
      expect(creado.cobradoComoLugarId).toBeUndefined();
    });
  });
});

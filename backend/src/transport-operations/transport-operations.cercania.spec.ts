import { TransportOperationsService } from './transport-operations.service';

/**
 * El cargo de una ubicacion: gana el lugar registrado en cuyo radio cae el
 * pin, luego la zona y al final el cargo fijo. La medicion la hace PostgreSQL
 * (`lugares_cercanos`, probada contra la base real en el e2e); aqui se prueba
 * la decision con las filas que devuelve.
 */
describe('TransportOperationsService.cargoDeTransporte por cercania', () => {
  const ZONA_CENTRO = {
    id: 'z1',
    nombre: 'Centro',
    centroLat: 20.59,
    centroLng: -100.39,
    radioM: 5000,
    precio: 300,
    prioridad: 0,
    activa: true,
  };

  function armar(opciones: {
    filas?: Array<Record<string, unknown>>;
    fallaLaConsulta?: boolean;
    zonas?: Array<Record<string, unknown>>;
    cargoFijo?: number;
  }) {
    const locations = {
      query: jest.fn(() =>
        opciones.fallaLaConsulta
          ? Promise.reject(
              new Error('function lugares_cercanos does not exist'),
            )
          : Promise.resolve(opciones.filas ?? []),
      ),
      find: jest.fn().mockResolvedValue([]),
      findOneBy: jest.fn().mockResolvedValue({ id: 'loc-1', name: 'Uno' }),
      save: jest.fn((valor: unknown) => Promise.resolve(valor)),
    };
    const settings = {
      findOne: jest.fn().mockResolvedValue({
        id: 1,
        externalLocationFee: opciones.cargoFijo ?? 150,
      }),
    };
    const zonas = { find: jest.fn().mockResolvedValue(opciones.zonas ?? []) };
    const service = new TransportOperationsService(
      settings as never,
      locations as never,
      zonas as never,
    );
    return { service, locations };
  }

  const activo = (extra: Record<string, unknown> = {}) => ({
    id: 'loc-1',
    name: 'Motel Uno',
    distancia_m: 60,
    transport_charge: '90.00',
    vetado: false,
    ...extra,
  });
  const vetado = (extra: Record<string, unknown> = {}) =>
    activo({ id: 'loc-v', name: 'Motel Vetado', vetado: true, ...extra });

  it('mide con la funcion de PostgreSQL y cobra el cargo del lugar cercano', async () => {
    const { service, locations } = armar({ filas: [activo()] });

    const cargo = await service.cargoDeTransporte(20.59, -100.39);

    expect(locations.query).toHaveBeenCalledWith(
      'SELECT * FROM lugares_cercanos($1, $2)',
      [20.59, -100.39],
    );
    expect(cargo).toEqual({
      precio: 90,
      zona: null,
      lugar: { id: 'loc-1', name: 'Motel Uno', distanciaM: 60 },
      cercaDeVetado: null,
    });
  });

  it('el lugar cercano gana sobre la zona con precio', async () => {
    const { service } = armar({
      filas: [activo({ transport_charge: '0' })],
      zonas: [ZONA_CENTRO],
    });

    const cargo = await service.cargoDeTransporte(20.59, -100.39);

    expect(cargo.precio).toBe(0);
    expect(cargo.zona).toBeNull();
    expect(cargo.lugar?.id).toBe('loc-1');
  });

  it('sin lugar en radio cobra la zona y, si no hay, el cargo fijo', async () => {
    const conZona = armar({ zonas: [ZONA_CENTRO] });
    const sinZona = armar({ cargoFijo: 175 });

    expect(await conZona.service.cargoDeTransporte(20.59, -100.39)).toEqual({
      precio: 300,
      zona: 'Centro',
      lugar: null,
      cercaDeVetado: null,
    });
    expect(await sinZona.service.cargoDeTransporte(20.59, -100.39)).toEqual({
      precio: 175,
      zona: null,
      lugar: null,
      cercaDeVetado: null,
    });
  });

  it('junto a un lugar vetado cobra la tarifa externa y avisa, sin equiparar', async () => {
    const { service } = armar({ filas: [vetado({ distancia_m: 35 })] });

    const cargo = await service.cargoDeTransporte(20.59, -100.39);

    expect(cargo.precio).toBe(150);
    expect(cargo.lugar).toBeNull();
    expect(cargo.cercaDeVetado).toEqual({
      id: 'loc-v',
      name: 'Motel Vetado',
      distanciaM: 35,
    });
  });

  it('un activo mas cercano que el vetado cobra como el activo', async () => {
    const { service } = armar({
      filas: [activo({ distancia_m: 20 }), vetado({ distancia_m: 90 })],
    });

    const cargo = await service.cargoDeTransporte(20.59, -100.39);

    expect(cargo.lugar?.id).toBe('loc-1');
    expect(cargo.cercaDeVetado).toBeNull();
  });

  it('si la medicion falla cobra como siempre en vez de tumbar la reserva', async () => {
    const { service } = armar({ fallaLaConsulta: true, cargoFijo: 150 });

    const cargo = await service.cargoDeTransporte(20.59, -100.39);

    expect(cargo.precio).toBe(150);
    expect(cargo.lugar).toBeNull();
  });

  it('no consulta con coordenadas que no son numeros', async () => {
    const { service, locations } = armar({});

    await service.cargoDeTransporte(Number.NaN, -100.39);

    expect(locations.query).not.toHaveBeenCalled();
  });

  it('editar un lugar tira la copia de activos para que el radio nuevo cuente', async () => {
    const { service, locations } = armar({});
    await service.activeLocations();
    await service.activeLocations();
    expect(locations.find).toHaveBeenCalledTimes(1);

    await service.updateLocation('loc-1', { radiusM: 500 } as never);
    await service.activeLocations();

    expect(locations.find).toHaveBeenCalledTimes(2);
  });
});

import { ConflictException, INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { Usuarios } from '../src/users/entities/user.entity';
import { ServicesService } from '../src/services/services.service';
import { TransportOperationsService } from '../src/transport-operations/transport-operations.service';

const IDS = {
  boss: '11111111-1111-4111-8111-1111111111c1',
  userModelo: '22222222-2222-4222-8222-2222222222c1',
  empModelo: '33333333-3333-4333-8333-3333333333c1',
  venus: '99999999-9999-4999-8999-9999999999c1',
  local: '99999999-9999-4999-8999-9999999999c2',
  vetado: '99999999-9999-4999-8999-9999999999c3',
  apagado: '99999999-9999-4999-8999-9999999999c4',
  gemeloA: '99999999-9999-4999-8999-9999999999c5',
  gemeloB: '99999999-9999-4999-8999-9999999999c6',
} as const;

/*
 * 0.0009 grados de latitud son unos 100 m: se usan para colocar los pines a
 * distancias conocidas de cada lugar sin depender de la formula en el test.
 */
const CIEN_M = 0.0009;

/**
 * Cobro por cercania contra PostgreSQL real: la funcion `lugares_cercanos`
 * (radio por lugar, mas cercano, vetados, radio 0), el cargo que resulta y el
 * camino de un servicio junto a un lugar vetado hasta la aprobacion del jefe.
 */
describe('cobro de transporte por cercania a un lugar registrado', () => {
  let moduleFixture: TestingModule;
  let app: INestApplication;
  let dataSource: DataSource;
  let servicios: ServicesService;
  let transporte: TransportOperationsService;

  const cercanos = (lat: number, lng: number) =>
    dataSource.query(
      'SELECT id, name, distancia_m, transport_charge, vetado FROM lugares_cercanos($1, $2) ORDER BY vetado',
      [lat, lng],
    ) as Promise<
      Array<{
        id: string;
        name: string;
        distancia_m: number;
        transport_charge: string;
        vetado: boolean;
      }>
    >;

  const datosDeServicio = (lat: number, lng: number) => ({
    empleadaId: IDS.empModelo,
    jefeId: IDS.boss,
    clienteNombreLibre: 'Cliente de prueba',
    metodoPago: 'efectivo' as const,
    duracionPactadaHoras: 1,
    precioBaseHoraPactado: 2500,
    ubicacionClienteLat: lat,
    ubicacionClienteLng: lng,
  });

  beforeAll(async () => {
    moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    servicios = moduleFixture.get(ServicesService);
    transporte = moduleFixture.get(TransportOperationsService);

    await dataSource.query(
      'TRUNCATE TABLE "usuarios", "clientes", "preset_service_locations" CASCADE',
    );
    await dataSource.query(
      `INSERT INTO "usuarios" (id, email, password_hash, rol, nombre, activo)
       VALUES ($1, 'jefe-cc@example.com', 'hash', 'jefe', 'Jefe', true),
              ($2, 'modelo-cc@example.com', 'hash', 'empleada', 'Modelo', true)`,
      [IDS.boss, IDS.userModelo],
    );
    await dataSource.query(
      `INSERT INTO "empleadas"
        (id, usuario_id, nombre_real, nombre_artistico, slug_catalogo,
         precio_base_hora, disponible, catalogo_activo, jefe_id)
       VALUES ($1, $2, 'Modelo Real', 'Modelo Art', 'modelo-cc', 2500, true,
               true, $3)`,
      [IDS.empModelo, IDS.userModelo, IDS.boss],
    );
    await dataSource.query(
      // El TRUNCATE de usuarios arrastra la fila de ajustes (referencia a quien
      // la edito), asi que se vuelve a crear con el cargo fijo de la prueba.
      `INSERT INTO "transport_settings" (id, external_location_fee)
       VALUES (1, 150)
       ON CONFLICT (id) DO UPDATE SET external_location_fee = 150`,
    );
    await dataSource.query(
      `INSERT INTO "preset_service_locations"
        (id, name, address, latitude, longitude, transport_charge, radius_m,
         active, vetoed)
       VALUES ($1, 'Motel Venus', 'Av. 1', 20.5900, -100.3900, 90, 200, true, false),
              ($2, 'Motel Local', 'Av. 2', 20.6200, -100.4200, 0, 300, true, false),
              ($3, 'Motel Vetado', 'Av. 3', 20.6500, -100.4500, 700, 200, true, true),
              ($4, 'Motel Apagado', 'Av. 4', 20.5500, -100.3500, 55, 0, true, false),
              ($5, 'Gemelo A', 'Av. 5', 20.7000, -100.5000, 10, 200, true, false),
              ($6, 'Gemelo B', 'Av. 6', 20.7000, -100.5000, 20, 200, true, false)`,
      [IDS.venus, IDS.local, IDS.vetado, IDS.apagado, IDS.gemeloA, IDS.gemeloB],
    );
  });

  afterAll(async () => {
    await app.close();
  });

  describe('lugares_cercanos (SQL)', () => {
    it('un lugar recibe pines dentro de su radio y no mas alla', async () => {
      const dentro = await cercanos(20.59 + CIEN_M, -100.39);
      expect(dentro).toHaveLength(1);
      expect(dentro[0]).toMatchObject({
        id: IDS.venus,
        name: 'Motel Venus',
        vetado: false,
      });
      expect(Number(dentro[0].transport_charge)).toBe(90);
      // 100 m, con la tolerancia del redondeo de la formula.
      expect(dentro[0].distancia_m).toBeGreaterThanOrEqual(99);
      expect(dentro[0].distancia_m).toBeLessThanOrEqual(101);

      expect(await cercanos(20.59 + 3 * CIEN_M, -100.39)).toEqual([]);
    });

    it('el radio es por lugar: el mismo desvio entra en uno y no en otro', async () => {
      // 250 m: fuera de Venus (200 m), dentro de Local (300 m).
      expect(await cercanos(20.59 + 2.5 * CIEN_M, -100.39)).toEqual([]);
      const local = await cercanos(20.62 + 2.5 * CIEN_M, -100.42);
      expect(local.map((fila) => fila.id)).toEqual([IDS.local]);
    });

    it('un radio de 0 desactiva el cobro por cercania de ese lugar', async () => {
      expect(await cercanos(20.55, -100.35)).toEqual([]);
    });

    it('en empate de distancia gana el id menor, siempre el mismo', async () => {
      const filas = await cercanos(20.7, -100.5);
      expect(filas.map((fila) => fila.id)).toEqual([IDS.gemeloA]);
    });

    it('un vetado en rango se devuelve aparte, marcado como vetado', async () => {
      const filas = await cercanos(20.65 + CIEN_M, -100.45);
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({ id: IDS.vetado, vetado: true });
    });
  });

  describe('cargoDeTransporte', () => {
    it('un pin junto a un lugar cobra lo del lugar, no la tarifa externa', async () => {
      const cargo = await transporte.cargoDeTransporte(20.59 + CIEN_M, -100.39);

      expect(cargo.precio).toBe(90);
      expect(cargo.zona).toBeNull();
      expect(cargo.lugar).toMatchObject({ id: IDS.venus, name: 'Motel Venus' });
      expect(cargo.cercaDeVetado).toBeNull();
    });

    it('un pin junto a un lugar local se cobra en cero', async () => {
      const cargo = await transporte.cargoDeTransporte(20.62, -100.42);

      expect(cargo.precio).toBe(0);
      expect(cargo.lugar?.id).toBe(IDS.local);
    });

    it('un pin lejos de todo cobra el cargo fijo externo', async () => {
      const cargo = await transporte.cargoDeTransporte(20.8, -100.2);

      expect(cargo).toEqual({
        precio: 150,
        zona: null,
        lugar: null,
        cercaDeVetado: null,
      });
    });

    it('un pin junto a un lugar vetado cobra la tarifa externa y avisa', async () => {
      const cargo = await transporte.cargoDeTransporte(20.65 + CIEN_M, -100.45);

      expect(cargo.precio).toBe(150);
      expect(cargo.lugar).toBeNull();
      expect(cargo.cercaDeVetado).toMatchObject({
        id: IDS.vetado,
        name: 'Motel Vetado',
      });
    });

    it('vetar un lugar cambia el cobro en el acto y quitar el veto lo devuelve', async () => {
      await transporte.vetarLugar(
        IDS.venus,
        'Cliente agredido en el lugar',
        IDS.boss,
      );
      const vetado = await transporte.cargoDeTransporte(20.59, -100.39);
      expect(vetado.lugar).toBeNull();
      expect(vetado.cercaDeVetado?.id).toBe(IDS.venus);

      await transporte.quitarVetoDeLugar(
        IDS.venus,
        'Se resolvio con el gerente',
        IDS.boss,
      );
      const libre = await transporte.cargoDeTransporte(20.59, -100.39);
      expect(libre.lugar?.id).toBe(IDS.venus);
    });

    it('cambiar el radio de un lugar mueve el limite del cobro', async () => {
      const lejos = 20.59 + 5 * CIEN_M; // 500 m
      expect(
        (await transporte.cargoDeTransporte(lejos, -100.39)).lugar,
      ).toBeNull();

      await transporte.updateLocation(IDS.venus, {
        name: 'Motel Venus',
        address: 'Av. 1',
        latitude: 20.59,
        longitude: -100.39,
        radiusM: 800,
      });
      expect(
        (await transporte.cargoDeTransporte(lejos, -100.39)).lugar?.id,
      ).toBe(IDS.venus);

      await transporte.updateLocation(IDS.venus, {
        name: 'Motel Venus',
        address: 'Av. 1',
        latitude: 20.59,
        longitude: -100.39,
        radiusM: 200,
      });
    });

    it('la base rechaza un radio fuera de 0 a 2000', async () => {
      await expect(
        dataSource.query(
          `UPDATE preset_service_locations SET radius_m = 2001 WHERE id = $1`,
          [IDS.venus],
        ),
      ).rejects.toThrow(/chk_preset_service_locations_radius_m/);
    });
  });

  describe('servicio creado desde un pin', () => {
    it('junto a un lugar se cobra como ese lugar y queda anotado', async () => {
      const servicio = await servicios.create(
        datosDeServicio(20.59 + CIEN_M, -100.39),
      );

      expect(Number(servicio.customerTransportCharge)).toBe(90);
      const [fila] = await dataSource.query(
        `SELECT cobrado_como_lugar_id, cobrado_como_lugar_nombre,
                cobrado_como_distancia_m, cerca_de_vetado_id
           FROM servicios WHERE id = $1`,
        [servicio.id],
      );
      expect(fila.cobrado_como_lugar_id).toBe(IDS.venus);
      expect(fila.cobrado_como_lugar_nombre).toBe('Motel Venus');
      expect(fila.cobrado_como_distancia_m).toBeGreaterThanOrEqual(99);
      expect(fila.cerca_de_vetado_id).toBeNull();
    });

    it('junto a un lugar vetado queda pendiente: no se acepta sin confirmar y se cobra la tarifa externa', async () => {
      const servicio = await servicios.create(
        datosDeServicio(20.65 + CIEN_M, -100.45),
      );
      expect(servicio.estado).toBe('pendiente');
      expect(Number(servicio.customerTransportCharge)).toBe(150);

      await expect(
        servicios.ofrecerAEmpleada(servicio.id, IDS.boss, 'chofer'),
      ).rejects.toBeInstanceOf(ConflictException);
      const [sinAprobar] = await dataSource.query(
        `SELECT cerca_de_vetado_id, cerca_de_vetado_nombre,
                cerca_de_vetado_aprobado_at, cobrado_como_lugar_id
           FROM servicios WHERE id = $1`,
        [servicio.id],
      );
      expect(sinAprobar).toMatchObject({
        cerca_de_vetado_id: IDS.vetado,
        cerca_de_vetado_nombre: 'Motel Vetado',
        cerca_de_vetado_aprobado_at: null,
        cobrado_como_lugar_id: null,
      });

      await servicios.ofrecerAEmpleada(
        servicio.id,
        IDS.boss,
        'chofer',
        undefined,
        undefined,
        false,
        true,
      );
      const [aprobado] = await dataSource.query(
        `SELECT cerca_de_vetado_aprobado_at, cerca_de_vetado_aprobado_por,
                customer_transport_charge
           FROM servicios WHERE id = $1`,
        [servicio.id],
      );
      expect(aprobado.cerca_de_vetado_aprobado_at).not.toBeNull();
      expect(aprobado.cerca_de_vetado_aprobado_por).toBe(IDS.boss);
      // Aprobar no toca el cobro: sigue la tarifa externa, no los 700 del vetado.
      expect(Number(aprobado.customer_transport_charge)).toBe(150);
    });

    it('el jefe puede rechazar el servicio junto a un lugar vetado', async () => {
      const servicio = await servicios.create(
        datosDeServicio(20.65 + CIEN_M, -100.45),
      );

      const rechazado = await servicios.rechazar(servicio.id, IDS.boss);

      expect(rechazado.estado).toBe('cancelado');
    });

    it('cambiar la ubicacion a un lugar registrado limpia lo anotado', async () => {
      const servicio = await servicios.create(
        datosDeServicio(20.65 + CIEN_M, -100.45),
      );
      const actor = await dataSource
        .getRepository(Usuarios)
        .findOneByOrFail({ id: IDS.boss });

      await servicios.cambiarUbicacion(
        servicio.id,
        { presetLocationId: IDS.local },
        actor as never,
      );

      const [fila] = await dataSource.query(
        `SELECT cerca_de_vetado_id, cobrado_como_lugar_id, customer_transport_charge
           FROM servicios WHERE id = $1`,
        [servicio.id],
      );
      expect(fila.cerca_de_vetado_id).toBeNull();
      expect(fila.cobrado_como_lugar_id).toBeNull();
      expect(Number(fila.customer_transport_charge)).toBe(0);
    });
  });
});

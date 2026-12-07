import { BadRequestException, INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { ServicesService } from '../src/services/services.service';
import { TransportOperationsService } from '../src/transport-operations/transport-operations.service';

const IDS = {
  boss: '11111111-1111-4111-8111-1111111111e1',
  userModelo: '22222222-2222-4222-8222-2222222222e1',
  empModelo: '33333333-3333-4333-8333-3333333333e1',
  actor: '11111111-1111-4111-8111-1111111111e2',
  conCargo: '99999999-9999-4999-8999-9999999999e1',
  local: '99999999-9999-4999-8999-9999999999e2',
} as const;

/**
 * Cargo de transporte y veto de los lugares predefinidos contra la base real:
 * el cargo del lugar llega al servicio, y un lugar vetado ni se ofrece ni
 * recibe servicios aunque siga activo.
 */
describe('lugares: cargo de transporte y veto', () => {
  let moduleFixture: TestingModule;
  let app: INestApplication;
  let dataSource: DataSource;
  let servicios: ServicesService;
  let transporte: TransportOperationsService;

  const datosDeServicio = (presetLocationId: string) => ({
    empleadaId: IDS.empModelo,
    jefeId: IDS.boss,
    clienteNombreLibre: 'Cliente de prueba',
    metodoPago: 'efectivo' as const,
    duracionPactadaHoras: 1,
    precioBaseHoraPactado: 2500,
    ubicacionClienteLat: 20.59,
    ubicacionClienteLng: -100.39,
    presetLocationId,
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
       VALUES ($1, 'jefe-lv@example.com', 'hash', 'jefe', 'Jefe', true),
              ($2, 'modelo-lv@example.com', 'hash', 'empleada', 'Modelo', true),
              ($3, 'admin-lv@example.com', 'hash', 'admin', 'Admin', true)`,
      [IDS.boss, IDS.userModelo, IDS.actor],
    );
    await dataSource.query(
      `INSERT INTO "empleadas"
        (id, usuario_id, nombre_real, nombre_artistico, slug_catalogo,
         precio_base_hora, disponible, catalogo_activo, jefe_id)
       VALUES ($1, $2, 'Modelo Real', 'Modelo Art', 'modelo-lv', 2500, true,
               true, $3)`,
      [IDS.empModelo, IDS.userModelo, IDS.boss],
    );
    await dataSource.query(
      `INSERT INTO "preset_service_locations"
        (id, name, address, latitude, longitude, transport_charge)
       VALUES ($1, 'Motel Lejano', 'Carretera 57', 20.7, -100.3, 800),
              ($2, 'Motel Local', 'Centro', 20.6, -100.4, 0)`,
      [IDS.conCargo, IDS.local],
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it('el servicio a un lugar con cargo cobra el cargo del lugar; el local, cero', async () => {
    const conCargo = await servicios.create(datosDeServicio(IDS.conCargo));
    const local = await servicios.create(datosDeServicio(IDS.local));

    expect(Number(conCargo.customerTransportCharge)).toBe(800);
    expect(Number(local.customerTransportCharge)).toBe(0);
  });

  it('un lugar vetado sale de los elegibles y rechaza servicios aunque siga activo', async () => {
    await transporte.vetarLugar(
      IDS.conCargo,
      'Cliente agredido en el lugar',
      IDS.actor,
    );

    const activas = await transporte.activeLocations();
    expect(activas.map((lugar) => lugar.id)).toEqual([IDS.local]);

    const [fila] = await dataSource.query(
      `SELECT active, vetoed, vetoed_reason, vetoed_at
         FROM preset_service_locations WHERE id = $1`,
      [IDS.conCargo],
    );
    expect(fila).toMatchObject({
      active: true,
      vetoed: true,
      vetoed_reason: 'Cliente agredido en el lugar',
    });
    expect(fila.vetoed_at).not.toBeNull();

    await expect(
      servicios.create(datosDeServicio(IDS.conCargo)),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      servicios.reserveNext({
        ...datosDeServicio(IDS.conCargo),
        estado: 'pendiente',
      } as never),
    ).rejects.toThrow(/vetado/);
  });

  it('al quitar el veto el lugar vuelve a ser elegible', async () => {
    await transporte.quitarVetoDeLugar(
      IDS.conCargo,
      'Se resolvió con el gerente',
      IDS.actor,
    );

    const activas = await transporte.activeLocations();
    expect(activas.map((lugar) => lugar.id).sort()).toEqual(
      [IDS.conCargo, IDS.local].sort(),
    );
    await expect(
      servicios.create(datosDeServicio(IDS.conCargo)),
    ).resolves.toBeDefined();
  });
});

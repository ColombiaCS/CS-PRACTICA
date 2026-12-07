import { BadRequestException, INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { ManualServicesService } from '../src/manual-services/manual-services.service';

const IDS = {
  boss: '11111111-1111-4111-8111-1111111111e1',
  userModelo: '22222222-2222-4222-8222-2222222222e1',
  empModelo: '33333333-3333-4333-8333-3333333333e1',
  venus: '99999999-9999-4999-8999-9999999999e1',
  vetado: '99999999-9999-4999-8999-9999999999e2',
  apagado: '99999999-9999-4999-8999-9999999999e3',
} as const;

/**
 * Servicio manual con un motel de la lista, contra PostgreSQL real: la
 * referencia y el snapshot viajan de la solicitud al servicio, y un lugar
 * vetado o apagado se rechaza con 400.
 */
describe('servicio manual con motel de la lista', () => {
  let moduleFixture: TestingModule;
  let app: INestApplication;
  let dataSource: DataSource;
  let manuales: ManualServicesService;

  const datos = (extra: Record<string, unknown> = {}) => ({
    tipo: 'pasado' as const,
    fechaServicio: new Date(Date.now() - 3_600_000).toISOString(),
    duracionHoras: 2,
    metodoPago: 'efectivo' as const,
    montoCobrado: 2400,
    motivo: 'Lo cuadro el cliente por su cuenta',
    ...extra,
  });

  beforeAll(async () => {
    moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    manuales = moduleFixture.get(ManualServicesService);

    await dataSource.query(
      'TRUNCATE TABLE "usuarios", "clientes", "preset_service_locations" CASCADE',
    );
    await dataSource.query(
      `INSERT INTO "usuarios" (id, email, password_hash, rol, nombre, activo)
       VALUES ($1, 'jefe-ml@example.com', 'hash', 'jefe', 'Jefe', true),
              ($2, 'modelo-ml@example.com', 'hash', 'empleada', 'Modelo', true)`,
      [IDS.boss, IDS.userModelo],
    );
    await dataSource.query(
      `INSERT INTO "empleadas"
        (id, usuario_id, nombre_real, nombre_artistico, slug_catalogo,
         precio_base_hora, disponible, catalogo_activo, jefe_id)
       VALUES ($1, $2, 'Modelo Real', 'Modelo Art', 'modelo-ml', 1200, true,
               true, $3)`,
      [IDS.empModelo, IDS.userModelo, IDS.boss],
    );
    await dataSource.query(
      `INSERT INTO "preset_service_locations"
        (id, name, address, latitude, longitude, transport_charge, radius_m,
         active, vetoed)
       VALUES ($1, 'Motel Venus', 'Av. 1', 20.5900, -100.3900, 90, 200, true, false),
              ($2, 'Motel Vetado', 'Av. 3', 20.6500, -100.4500, 700, 200, true, true),
              ($3, 'Motel Apagado', 'Av. 4', 20.5500, -100.3500, 55, 200, false, false)`,
      [IDS.venus, IDS.vetado, IDS.apagado],
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it('el selector solo ofrece lugares activos y no vetados', async () => {
    const { lugares } = await manuales.opcionesParaEmpleada(IDS.userModelo);
    expect(lugares.map((lugar) => lugar.name)).toEqual(['Motel Venus']);
    expect(lugares[0].transportCharge).toBe(90);
  });

  it('guarda el lugar en la solicitud y lo lleva al servicio sin tocar el monto', async () => {
    const solicitud = await manuales.crear(
      IDS.userModelo,
      datos({ presetLocationId: IDS.venus }),
    );
    expect(solicitud.presetLocationId).toBe(IDS.venus);
    expect(solicitud.locationNameSnapshot).toBe('Motel Venus');
    expect(solicitud.ubicacion).toBe('Motel Venus (Av. 1)');

    const aprobada = await manuales.aprobar(solicitud.id, IDS.boss);
    const [fila] = await dataSource.query(
      `SELECT preset_location_id, location_name_snapshot,
              location_address_snapshot, ubicacion_cliente_lat::float AS lat,
              customer_transport_charge, total_final
         FROM servicios WHERE id = $1`,
      [aprobada.servicioId],
    );
    expect(fila.preset_location_id).toBe(IDS.venus);
    expect(fila.location_name_snapshot).toBe('Motel Venus');
    expect(fila.location_address_snapshot).toBe('Av. 1');
    expect(fila.lat).toBeCloseTo(20.59, 4);
    expect(Number(fila.customer_transport_charge)).toBe(0);
    expect(Number(fila.total_final)).toBe(2400);
  });

  it('un lugar vetado o apagado responde 400 y no crea la solicitud', async () => {
    for (const id of [IDS.vetado, IDS.apagado]) {
      await expect(
        manuales.crear(IDS.userModelo, datos({ presetLocationId: id })),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
    const [{ total }] = await dataSource.query(
      `SELECT count(*)::int AS total FROM solicitudes_servicio_manual
        WHERE preset_location_id IN ($1, $2)`,
      [IDS.vetado, IDS.apagado],
    );
    expect(total).toBe(0);
  });

  it('el texto libre sigue funcionando sin lugar registrado', async () => {
    const solicitud = await manuales.crear(
      IDS.userModelo,
      datos({ ubicacion: 'Hotel Centro' }),
    );
    expect(solicitud.ubicacion).toBe('Hotel Centro');
    expect(solicitud.presetLocationId).toBeNull();
  });
});

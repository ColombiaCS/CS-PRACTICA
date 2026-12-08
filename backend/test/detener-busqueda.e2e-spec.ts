import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { ServicesService } from '../src/services/services.service';
import { Usuarios } from '../src/users/entities/user.entity';

const IDS = {
  boss: '11111111-1111-4111-8111-1111111111d1',
  otroJefe: '11111111-1111-4111-8111-1111111111d2',
  userModelo: '22222222-2222-4222-8222-2222222222d1',
  empModelo: '33333333-3333-4333-8333-3333333333d1',
  userChofer: '44444444-4444-4444-8444-4444444444d1',
  chofer: '55555555-5555-4555-8555-5555555555d1',
  servicio: '77777777-7777-4777-8777-7777777777d1',
  viaje: '88888888-8888-4888-8888-8888888888d1',
} as const;

/**
 * El jefe o el admin detienen a mano la busqueda de chofer: la oferta viva se
 * suelta, el reparto y los barridos respetan la marca y "volver a buscar" la
 * levanta. Nunca cancela el viaje ni el servicio.
 */
describe('detener la busqueda de chofer', () => {
  let moduleFixture: TestingModule;
  let app: INestApplication;
  let dataSource: DataSource;
  let servicios: ServicesService;
  let jefe: Usuarios;
  let ajeno: Usuarios;

  async function viaje() {
    const [fila] = await dataSource.query(
      `SELECT estado, chofer_id AS chofer, oferta_expira_en AS expira,
              reparto_reintentos AS intentos,
              reparto_detenido_at AS detenido,
              reparto_detenido_por_nombre AS quien
         FROM viajes WHERE id = $1`,
      [IDS.viaje],
    );
    return fila as {
      estado: string;
      chofer: string | null;
      expira: Date | null;
      intentos: number;
      detenido: Date | null;
      quien: string | null;
    };
  }

  beforeAll(async () => {
    moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    servicios = moduleFixture.get(ServicesService);

    await dataSource.query(
      'TRUNCATE TABLE "usuarios", "clientes", "disciplinary_sanctions" CASCADE',
    );
    await dataSource.query(
      `INSERT INTO "usuarios" (id, email, password_hash, rol, nombre, activo)
       VALUES ($1, 'jefe-db@example.com', 'hash', 'jefe', 'Jefa Detiene', true),
              ($2, 'otro-db@example.com', 'hash', 'jefe', 'Otro Jefe', true),
              ($3, 'modelo-db@example.com', 'hash', 'empleada', 'Modelo', true),
              ($4, 'chofer-db@example.com', 'hash', 'chofer', 'Chofer', true)`,
      [IDS.boss, IDS.otroJefe, IDS.userModelo, IDS.userChofer],
    );
    await dataSource.query(
      `INSERT INTO "empleadas"
        (id, usuario_id, nombre_real, nombre_artistico, slug_catalogo,
         precio_base_hora, disponible, catalogo_activo, jefe_id,
         ubicacion_lat, ubicacion_lng, ultima_ubicacion_at)
       VALUES ($1, $2, 'Modelo Real', 'Modelo Art', 'modelo-db', 2500, true,
               true, $3, 20.59, -100.39, now())`,
      [IDS.empModelo, IDS.userModelo, IDS.boss],
    );
    await dataSource.query(
      `INSERT INTO "choferes"
        (id, usuario_id, nombre, telefono, disponible, ubicacion_lat,
         ubicacion_lng, ultima_ubicacion_at)
       VALUES ($1, $2, 'Chofer', '5550000000', true, 20.591, -100.39, now())`,
      [IDS.chofer, IDS.userChofer],
    );
    await dataSource.query(
      `INSERT INTO "servicios"
        (id, empleada_id, jefe_id, metodo_pago, duracion_pactada_horas,
         ubicacion_cliente_lat, ubicacion_cliente_lng,
         precio_base_hora_pactado, estado, estado_operativo, service_type)
       VALUES ($1, $2, $3, 'efectivo', 2, 20.6, -100.4, 2500, 'pendiente',
               'preparado', 'individual')`,
      [IDS.servicio, IDS.empModelo, IDS.boss],
    );
    await dataSource.query(
      `INSERT INTO viajes (id, servicio_id, tipo, zona, tarifa, estado)
       VALUES ($1, $2, 'ida', 'montecarlo', 100, 'notificado')`,
      [IDS.viaje, IDS.servicio],
    );
    jefe = await dataSource
      .getRepository(Usuarios)
      .findOneByOrFail({ id: IDS.boss });
    ajeno = await dataSource
      .getRepository(Usuarios)
      .findOneByOrFail({ id: IDS.otroJefe });
  });

  afterAll(async () => {
    await app.close();
  });

  it('ofrece el viaje al chofer', async () => {
    await servicios.dispatchViaje(IDS.viaje);
    const fila = await viaje();
    expect(fila.chofer).toBe(IDS.chofer);
    expect(fila.expira).not.toBeNull();
  });

  it('un jefe ajeno no puede detenerla', async () => {
    await expect(
      servicios.detenerBusquedaDeChofer(IDS.viaje, ajeno),
    ).rejects.toThrow('No puedes gestionar este servicio');
    expect((await viaje()).detenido).toBeNull();
  });

  it('detiene: suelta la oferta, limpia el temporizador y no cancela nada', async () => {
    await servicios.detenerBusquedaDeChofer(IDS.viaje, jefe, 'Cambio de plan');

    const fila = await viaje();
    expect(fila.estado).toBe('notificado');
    expect(fila.chofer).toBeNull();
    expect(fila.expira).toBeNull();
    expect(fila.detenido).not.toBeNull();
    expect(fila.quien).toBe('Jefa Detiene');

    const [{ estado }] = await dataSource.query(
      `SELECT estado FROM servicios WHERE id = $1`,
      [IDS.servicio],
    );
    expect(estado).toBe('pendiente');
    // La oferta no ocupaba al chofer: sigue libre para otros viajes.
    const [{ disponible }] = await dataSource.query(
      `SELECT disponible FROM choferes WHERE id = $1`,
      [IDS.chofer],
    );
    expect(disponible).toBe(true);
    const [{ eventos }] = await dataSource.query(
      `SELECT count(*)::int AS eventos FROM service_operation_events
        WHERE service_id = $1 AND type = 'TRIP_SEARCH_STOPPED'`,
      [IDS.servicio],
    );
    expect(eventos).toBe(1);
  });

  it('el reparto y los barridos respetan la marca', async () => {
    await dataSource.query(
      `UPDATE viajes SET reparto_ultimo_intento_at = now() - interval '10 minutes'
        WHERE id = $1`,
      [IDS.viaje],
    );
    await servicios.dispatchViaje(IDS.viaje);
    await servicios.sweepUnassignedDispatches();

    const fila = await viaje();
    expect(fila.chofer).toBeNull();
    expect(fila.intentos).toBe(0);
  });

  it('detenerla de nuevo responde 409', async () => {
    await expect(
      servicios.detenerBusquedaDeChofer(IDS.viaje, jefe),
    ).rejects.toThrow('ya está detenida');
  });

  it('volver a buscar la reanuda y vuelve a ofrecer el viaje', async () => {
    await servicios.retryDispatch(IDS.viaje, jefe);

    const fila = await viaje();
    expect(fila.detenido).toBeNull();
    expect(fila.quien).toBeNull();
    expect(fila.chofer).toBe(IDS.chofer);
  });

  it('con un chofer que ya acepto responde 409 y no toca el viaje', async () => {
    await dataSource.query(
      `UPDATE viajes SET estado = 'aceptado' WHERE id = $1`,
      [IDS.viaje],
    );

    await expect(
      servicios.detenerBusquedaDeChofer(IDS.viaje, jefe),
    ).rejects.toThrow('ya aceptó');
    const fila = await viaje();
    expect(fila.chofer).toBe(IDS.chofer);
    expect(fila.detenido).toBeNull();
  });
});

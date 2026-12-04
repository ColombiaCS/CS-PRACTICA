import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { ServicesService } from '../src/services/services.service';
import { Viajes } from '../src/trips/entities/trip.entity';
import { Usuarios } from '../src/users/entities/user.entity';

const IDS = {
  boss: '11111111-1111-4111-8111-1111111111e1',
  userA: '22222222-2222-4222-8222-2222222222e1',
  empA: '33333333-3333-4333-8333-3333333333e1',
  servicio: '77777777-7777-4777-8777-7777777777e1',
  viaje: '88888888-8888-4888-8888-8888888888e1',
} as const;

/**
 * Un viaje sin choferes con ubicacion reciente quedaba `notificado` sin chofer
 * y nada lo volvia a intentar. El barrido reintenta con un tope y, al agotarlo,
 * avisa al jefe una sola vez.
 */
describe('reparto de viajes: reintentos acotados', () => {
  let moduleFixture: TestingModule;
  let app: INestApplication;
  let dataSource: DataSource;
  let servicios: ServicesService;

  beforeAll(async () => {
    moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    servicios = moduleFixture.get(ServicesService);

    await dataSource.query('TRUNCATE TABLE "usuarios", "clientes" CASCADE');
    await dataSource.query(
      `INSERT INTO "usuarios" (id, email, password_hash, rol, nombre, activo)
       VALUES ($1, 'jefe-rr@example.com', 'hash', 'jefe', 'Jefe', true),
              ($2, 'a-rr@example.com', 'hash', 'empleada', 'A', true)`,
      [IDS.boss, IDS.userA],
    );
    await dataSource.query(
      `INSERT INTO "empleadas"
        (id, usuario_id, nombre_real, nombre_artistico, slug_catalogo,
         precio_base_hora, disponible, catalogo_activo, jefe_id,
         ubicacion_lat, ubicacion_lng)
       VALUES ($1, $2, 'A Real', 'A Art', 'a-rr', 2500, true, true, $3,
               20.59, -100.39)`,
      [IDS.empA, IDS.userA, IDS.boss],
    );
    await dataSource.query(
      `INSERT INTO "servicios"
        (id, empleada_id, jefe_id, metodo_pago, duracion_pactada_horas,
         ubicacion_cliente_lat, ubicacion_cliente_lng,
         precio_base_hora_pactado, estado, estado_operativo, service_type)
       VALUES ($1, $2, $3, 'efectivo', 2, 20.6, -100.4, 2500, 'pendiente',
               'preparado', 'individual')`,
      [IDS.servicio, IDS.empA, IDS.boss],
    );
    await dataSource.query(
      `INSERT INTO viajes (id, servicio_id, tipo, zona, tarifa, estado)
       VALUES ($1, $2, 'ida', 'montecarlo', 100, 'notificado')`,
      [IDS.viaje, IDS.servicio],
    );
  });

  afterAll(async () => {
    await app.close();
  });

  async function viaje() {
    const [fila] = await dataSource.query(
      `SELECT reparto_reintentos AS intentos,
              reparto_ultimo_intento_at AS ultimo, chofer_id AS chofer
         FROM viajes WHERE id = $1`,
      [IDS.viaje],
    );
    return fila as {
      intentos: number;
      ultimo: Date | null;
      chofer: string | null;
    };
  }

  async function envejecerUltimoIntento() {
    await dataSource.query(
      `UPDATE viajes SET reparto_ultimo_intento_at = now() - interval '10 minutes'
        WHERE id = $1`,
      [IDS.viaje],
    );
  }

  it('el barrido no toca un viaje que aun no ha fallado', async () => {
    await servicios.sweepUnassignedDispatches();
    expect((await viaje()).intentos).toBe(0);
  });

  it('el primer reparto sin choferes deja el contador en 1', async () => {
    await servicios.dispatchViaje(IDS.viaje);
    const fila = await viaje();
    expect(fila.intentos).toBe(1);
    expect(fila.ultimo).not.toBeNull();
    expect(fila.chofer).toBeNull();
  });

  it('antes del intervalo el barrido no reintenta', async () => {
    await servicios.sweepUnassignedDispatches();
    expect((await viaje()).intentos).toBe(1);
  });

  it('pasado el intervalo reintenta hasta el tope y se detiene', async () => {
    for (let ronda = 0; ronda < 8; ronda += 1) {
      await envejecerUltimoIntento();
      await servicios.sweepUnassignedDispatches();
    }
    expect((await viaje()).intentos).toBe(5);
  });

  it('al agotarse, el viaje cargado expone sinChoferDisponible para el panel del jefe', async () => {
    const cargado = await dataSource
      .getRepository(Viajes)
      .findOneByOrFail({ id: IDS.viaje });
    expect(cargado.sinChoferDisponible).toBe(true);
  });

  it('reintentar la busqueda reinicia el contador y vuelve a repartir', async () => {
    const jefe = await dataSource
      .getRepository(Usuarios)
      .findOneByOrFail({ id: IDS.boss });

    const resultado = await servicios.retryDispatch(IDS.viaje, jefe);

    // Sigue sin choferes: el reparto cuenta un intento nuevo en vez de 5.
    expect((await viaje()).intentos).toBe(1);
    expect(resultado.sinChoferDisponible).toBe(false);
  });
});

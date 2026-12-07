import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { ServicesService } from '../src/services/services.service';

const IDS = {
  boss: '11111111-1111-4111-8111-1111111111f1',
  userModelo: '22222222-2222-4222-8222-2222222222f1',
  empModelo: '33333333-3333-4333-8333-3333333333f1',
  servicio: '77777777-7777-4777-8777-7777777777f1',
  servicio2: '77777777-7777-4777-8777-7777777777f2',
  viaje: '88888888-8888-4888-8888-8888888888f1',
  viaje2: '88888888-8888-4888-8888-8888888888f2',
  // Choferes: usuario y perfil comparten el sufijo.
  cerca: 'c1',
  medio: 'c2',
  lejos: 'c3',
  sancionado: 'c4',
  viejo: 'c5',
} as const;

const uuidUsuario = (sufijo: string) =>
  `44444444-4444-4444-8444-4444444444${sufijo}`;
const uuidChofer = (sufijo: string) =>
  `55555555-5555-4555-8555-5555555555${sufijo}`;

// La modelo esta en (20.59, -100.39). Un grado de latitud son ~111.2 km, asi
// que 0.0045 grados son ~0.5 km, 0.027 ~3 km y 0.072 ~8 km.
const MODELO = { lat: 20.59, lng: -100.39 };
const km = (kilometros: number) => MODELO.lat + kilometros / 111.2;

/**
 * El reparto ofrece el viaje al chofer elegible MAS CERCANO: la calificacion
 * solo desempata dentro de ~300 m, y quien esta sancionado o tiene una
 * ubicacion de hace mas de 15 minutos no entra aunque este mas cerca.
 */
describe('reparto de viajes por cercania', () => {
  let moduleFixture: TestingModule;
  let app: INestApplication;
  let dataSource: DataSource;
  let servicios: ServicesService;

  async function crearChofer(
    sufijo: string,
    kilometros: number,
    minutosDeAntiguedad = 0,
  ) {
    await dataSource.query(
      `INSERT INTO "usuarios" (id, email, password_hash, rol, nombre, activo)
       VALUES ($1, $2, 'hash', 'chofer', $3, true)`,
      [uuidUsuario(sufijo), `chofer-${sufijo}@example.com`, `Chofer ${sufijo}`],
    );
    await dataSource.query(
      `INSERT INTO "choferes"
        (id, usuario_id, nombre, telefono, disponible, ubicacion_lat,
         ubicacion_lng, ultima_ubicacion_at)
       VALUES ($1, $2, $3, '5550000000', true, $4, $5,
               now() - ($6 || ' minutes')::interval)`,
      [
        uuidChofer(sufijo),
        uuidUsuario(sufijo),
        `Chofer ${sufijo}`,
        km(kilometros),
        MODELO.lng,
        String(minutosDeAntiguedad),
      ],
    );
  }

  async function crearViaje(servicioId: string, viajeId: string) {
    await dataSource.query(
      `INSERT INTO "servicios"
        (id, empleada_id, jefe_id, metodo_pago, duracion_pactada_horas,
         ubicacion_cliente_lat, ubicacion_cliente_lng,
         precio_base_hora_pactado, estado, estado_operativo, service_type)
       VALUES ($1, $2, $3, 'efectivo', 2, 20.6, -100.4, 2500, 'pendiente',
               'preparado', 'individual')`,
      [servicioId, IDS.empModelo, IDS.boss],
    );
    await dataSource.query(
      `INSERT INTO viajes (id, servicio_id, tipo, zona, tarifa, estado)
       VALUES ($1, $2, 'ida', 'montecarlo', 100, 'notificado')`,
      [viajeId, servicioId],
    );
  }

  async function ofertaDe(viajeId: string) {
    const [fila] = await dataSource.query(
      `SELECT chofer_id AS chofer, oferta_expira_en AS expira,
              choferes_notificados AS notificados
         FROM viajes WHERE id = $1`,
      [viajeId],
    );
    return fila as {
      chofer: string | null;
      expira: Date | null;
      notificados: string[];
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
       VALUES ($1, 'jefe-rc@example.com', 'hash', 'jefe', 'Jefe', true),
              ($2, 'modelo-rc@example.com', 'hash', 'empleada', 'Modelo', true)`,
      [IDS.boss, IDS.userModelo],
    );
    // La ubicacion de la modelo es reciente: sin ella el reparto espera.
    await dataSource.query(
      `INSERT INTO "empleadas"
        (id, usuario_id, nombre_real, nombre_artistico, slug_catalogo,
         precio_base_hora, disponible, catalogo_activo, jefe_id,
         ubicacion_lat, ubicacion_lng, ultima_ubicacion_at)
       VALUES ($1, $2, 'Modelo Real', 'Modelo Art', 'modelo-rc', 2500, true,
               true, $3, $4, $5, now())`,
      [IDS.empModelo, IDS.userModelo, IDS.boss, MODELO.lat, MODELO.lng],
    );

    await crearChofer(IDS.cerca, 0.5);
    await crearChofer(IDS.medio, 3);
    await crearChofer(IDS.lejos, 8);
    // Mas cerca que todos, pero sancionado.
    await crearChofer(IDS.sancionado, 0.2);
    await dataSource.query(
      `INSERT INTO "disciplinary_sanctions"
        (subject_type, subject_id, type, status, reason, created_by_user_id,
         starts_at, ends_at)
       VALUES ('driver', $1, 'suspension', 'active', 'prueba', $2,
               now() - interval '1 hour', now() + interval '1 day')`,
      [uuidChofer(IDS.sancionado), IDS.boss],
    );
    // Mas cerca que todos, pero su ultima ubicacion es de hace 20 minutos.
    await crearChofer(IDS.viejo, 0.1, 20);

    await crearViaje(IDS.servicio, IDS.viaje);
  });

  afterAll(async () => {
    await app.close();
  });

  it('ofrece el viaje al chofer elegible mas cercano e ignora sancionado y ubicacion vieja', async () => {
    await servicios.dispatchViaje(IDS.viaje);

    const oferta = await ofertaDe(IDS.viaje);
    expect(oferta.chofer).toBe(uuidChofer(IDS.cerca));
    expect(oferta.notificados).toEqual([uuidChofer(IDS.cerca)]);
    expect(oferta.expira).not.toBeNull();
  });

  it('al rechazar, pasa al siguiente mas cercano (3 km), no al de 8 km', async () => {
    const rechazado = await servicios.rechazarOfertaManual(
      IDS.viaje,
      uuidChofer(IDS.cerca),
    );
    expect(rechazado).toBe(true);

    const oferta = await ofertaDe(IDS.viaje);
    expect(oferta.chofer).toBe(uuidChofer(IDS.medio));
    expect(oferta.notificados).toEqual([
      uuidChofer(IDS.cerca),
      uuidChofer(IDS.medio),
    ]);
  });

  it('dos viajes repartidos a la vez quedan con choferes distintos', async () => {
    // Se deja el escenario limpio: los dos viajes nuevos compiten por los dos
    // choferes elegibles que quedan libres de oferta.
    await dataSource.query(
      `UPDATE viajes SET estado = 'cancelado', chofer_id = NULL,
              oferta_expira_en = NULL WHERE id = $1`,
      [IDS.viaje],
    );
    await crearViaje(IDS.servicio2, IDS.viaje2);
    const [viajeA] = await dataSource.query(
      `INSERT INTO viajes (servicio_id, tipo, zona, tarifa, estado, unit_number)
       VALUES ($1, 'ida', 'montecarlo', 100, 'notificado', 2)
       RETURNING id`,
      [IDS.servicio2],
    );

    await Promise.all([
      servicios.dispatchViaje(IDS.viaje2),
      servicios.dispatchViaje(viajeA.id),
    ]);

    const [a, b] = await Promise.all([
      ofertaDe(IDS.viaje2),
      ofertaDe(viajeA.id),
    ]);
    expect(a.chofer).not.toBeNull();
    expect(b.chofer).not.toBeNull();
    expect(a.chofer).not.toBe(b.chofer);
    // Los dos mas cercanos elegibles, en cualquier orden.
    expect([a.chofer, b.chofer].sort()).toEqual(
      [uuidChofer(IDS.cerca), uuidChofer(IDS.medio)].sort(),
    );
  });
});

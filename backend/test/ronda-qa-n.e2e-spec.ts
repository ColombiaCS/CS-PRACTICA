import {
  INestApplication,
  RequestMethod,
  ValidationPipe,
  VersioningType,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { ServiceHistoryService } from '../src/services/service-history.service';
import { SettlementsService } from '../src/transport-operations/settlements.service';
import { Usuarios } from '../src/users/entities/user.entity';
import { opcionesDeValidacion } from '../src/common/validation/mensajes-de-validacion';

const IDS = {
  admin: '00000000-0000-4000-8000-0000000000c1',
  boss: '11111111-1111-4111-8111-1111111111c1',
  userA: '22222222-2222-4222-8222-2222222222c1',
  empA: '33333333-3333-4333-8333-3333333333c1',
  userB: '22222222-2222-4222-8222-2222222222c2',
  empB: '33333333-3333-4333-8333-3333333333c2',
} as const;

/**
 * Defectos de la ultima ronda del QA (N1 a N7) que dependen de Postgres: la
 * caja del jefe (suma de numeric y estados), la observacion larga del
 * historial y los mensajes de validacion de la pila HTTP real.
 */
describe('ronda de QA N (PostgreSQL)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let settlements: SettlementsService;
  let history: ServiceHistoryService;
  let admin: Usuarios;
  let jefe: Usuarios;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.use(cookieParser(process.env.COOKIE_SECRET));
    app.useGlobalPipes(new ValidationPipe(opcionesDeValidacion()));
    app.setGlobalPrefix('api', {
      exclude: [{ path: 'health/live', method: RequestMethod.GET }],
    });
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    settlements = moduleFixture.get(SettlementsService);
    history = moduleFixture.get(ServiceHistoryService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await dataSource.query('TRUNCATE TABLE "usuarios", "clientes" CASCADE');
    await dataSource.query(
      `INSERT INTO "usuarios" (id, email, password_hash, rol, nombre, activo, en_jornada)
       VALUES ($1, 'admin-n@example.com', 'hash', 'admin', 'Admin', true, true),
              ($2, 'jefe-n@example.com', 'hash', 'jefe', 'Jefe', true, true),
              ($3, 'a-n@example.com', 'hash', 'empleada', 'A', true, true),
              ($4, 'b-n@example.com', 'hash', 'empleada', 'B', true, true)`,
      [IDS.admin, IDS.boss, IDS.userA, IDS.userB],
    );
    await dataSource.query(
      `INSERT INTO "empleadas"
        (id, usuario_id, nombre_real, nombre_artistico, slug_catalogo,
         precio_base_hora, disponible, catalogo_activo, jefe_id)
       VALUES ($1, $2, 'A Real', 'A Art', 'a-n', 200, true, true, $5),
              ($3, $4, 'B Real', 'B Art', 'b-n', 200, true, true, NULL)`,
      [IDS.empA, IDS.userA, IDS.empB, IDS.userB, IDS.boss],
    );
    const usuarios = dataSource.getRepository(Usuarios);
    admin = await usuarios.findOneByOrFail({ id: IDS.admin });
    jefe = await usuarios.findOneByOrFail({ id: IDS.boss });
  });

  describe('caja del jefe: pendiente por entregar', () => {
    it('titula con lo exigible y deja lo provisional aparte', async () => {
      await dataSource.query(
        `INSERT INTO employee_cash_obligations
           (employee_id, amount, paid_amount, status, calculation_status, service_date)
         VALUES ($1, 100, 0, 'pending', 'ready', now()),
                ($1, 1022419.12, 0, 'pending', 'provisional', now()),
                ($1, 500, 500, 'paid', 'paid', now())`,
        [IDS.empA],
      );

      // Admin y jefe (dueno de la empleada A) ven la misma cifra que el portal.
      for (const actor of [admin, jefe]) {
        const resumen = await settlements.cashSummary(actor);
        expect(resumen.total).toBe(100);
        expect(resumen.provisionalTotal).toBe(1022419.12);
      }
    });

    it('el abono solo toca lo exigible y deja intacto lo provisional', async () => {
      await dataSource.query(
        `INSERT INTO employee_cash_obligations
           (employee_id, amount, paid_amount, status, calculation_status, service_date)
         VALUES ($1, 100, 0, 'pending', 'ready', now()),
                ($1, 900, 0, 'pending', 'provisional', now())`,
        [IDS.empA],
      );
      await settlements.registerCashPayment(IDS.empA, 40, undefined, admin);
      const resumen = await settlements.cashSummary(admin);
      expect(resumen.total).toBe(60);
      expect(resumen.provisionalTotal).toBe(900);
    });
  });

  describe('historial: observaciones largas (JEF-08)', () => {
    it('el historial lleva un extracto y la nota completa se pide aparte', async () => {
      const larga = 'n'.repeat(100_000);
      const [{ id }] = await dataSource.query(
        `INSERT INTO "servicios"
          (empleada_id, jefe_id, metodo_pago, duracion_pactada_horas,
           ubicacion_cliente_lat, ubicacion_cliente_lng,
           precio_base_hora_pactado, estado, estado_operativo,
           hora_fin_servicio, total_base, notas)
         VALUES ($1, $2, 'efectivo', 2, 4.7, -74.0, 1000, 'finalizado',
                 'finalizado', now(), 2000, $3)
         RETURNING id`,
        [IDS.empA, IDS.boss, larga],
      );

      for (const actor of [admin, jefe]) {
        const semana = await history.weekly(actor, {});
        expect(semana.rows).toHaveLength(1);
        expect(semana.rows[0].observationsTruncated).toBe(true);
        expect(semana.rows[0].observations).toHaveLength(600);
        // Lo que viaja a la pagina ya no arrastra los 100 KB de la nota.
        expect(JSON.stringify(semana).length).toBeLessThan(20_000);
        expect((await history.observation(actor, id)).observations).toBe(larga);
      }
    });
  });

  describe('mensajes de validacion en español por HTTP', () => {
    it('un campo mal escrito y uno de mas salen en español', async () => {
      const respuesta = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: 5, intruso: 'x' })
        .expect(400);
      const mensajes: string[] = respuesta.body.message;
      expect(mensajes).toContain('El campo intruso no está permitido');
      expect(mensajes).toContain('El campo correo debe ser un correo válido');
      for (const mensaje of mensajes) {
        expect(mensaje).not.toMatch(/\b(must|should|property)\b/);
      }
    });
  });
});

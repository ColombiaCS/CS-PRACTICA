import {
  INestApplication,
  RequestMethod,
  ValidationPipe,
  VersioningType,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { createHmac } from 'crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { AuthService } from '../src/auth/auth.service';
import { EmployeeMoneyService } from '../src/liquidations/employee-money.service';
import { LiquidationsService } from '../src/liquidations/liquidations.service';
import { GodEyeService } from '../src/services/god-eye.service';
import { Usuarios } from '../src/users/entities/user.entity';
import { WorkShiftResetScheduler } from '../src/users/work-shift-reset.scheduler';
import { opcionesDeValidacion } from '../src/common/validation/mensajes-de-validacion';

const IDS = {
  admin: '00000000-0000-4000-8000-0000000000b1',
  auditor: '00000000-0000-4000-8000-0000000000b2',
  userA: '22222222-2222-4222-8222-2222222222e1',
  userB: '22222222-2222-4222-8222-2222222222e2',
  empA: '33333333-3333-4333-8333-3333333333e1',
  empB: '33333333-3333-4333-8333-3333333333e2',
} as const;

/**
 * Defectos de la verificacion final del QA, contra el esquema migrado.
 *
 * Los cuatro se veian bien con mocks: la tarjeta de deuda, el efectivo del
 * tablero, la jornada del auditor y `GET /users/me` dependen de como Postgres
 * suma, filtra y castea, no de la logica del servicio.
 */
describe('cierre del QA final (PostgreSQL)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let liquidations: LiquidationsService;
  let money: EmployeeMoneyService;
  let godEye: GodEyeService;
  let scheduler: WorkShiftResetScheduler;
  let auth: AuthService;
  let admin: Usuarios;
  let auditor: Usuarios;

  // Una ventana alrededor de hoy: el corte solo mira registros del periodo.
  const periodo = {
    startDate: new Date(Date.now() - 3 * 86_400_000),
    endDate: new Date(Date.now() + 3 * 86_400_000),
  };

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.use(cookieParser(process.env.COOKIE_SECRET));
    app.useGlobalPipes(
      new ValidationPipe(opcionesDeValidacion({ forbidNonWhitelisted: false })),
    );
    app.setGlobalPrefix('api', {
      exclude: [{ path: 'health/live', method: RequestMethod.GET }],
    });
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    liquidations = moduleFixture.get(LiquidationsService);
    money = moduleFixture.get(EmployeeMoneyService);
    godEye = moduleFixture.get(GodEyeService);
    scheduler = moduleFixture.get(WorkShiftResetScheduler);
    auth = moduleFixture.get(AuthService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await dataSource.query('TRUNCATE TABLE "usuarios", "clientes" CASCADE');
    await dataSource.query(
      `INSERT INTO "usuarios" (id, email, password_hash, rol, nombre, activo, en_jornada)
       VALUES ($1, 'admin-qa@example.com', 'hash', 'admin', 'Admin', true, true),
              ($2, 'auditor-qa@example.com', 'hash', 'auditor', 'Auditor', true, false),
              ($3, 'a-qa@example.com', 'hash', 'empleada', 'A', true, true),
              ($4, 'b-qa@example.com', 'hash', 'empleada', 'B', true, true)`,
      [IDS.admin, IDS.auditor, IDS.userA, IDS.userB],
    );
    await dataSource.query(
      `INSERT INTO "empleadas"
        (id, usuario_id, nombre_real, nombre_artistico, slug_catalogo,
         precio_base_hora, disponible, catalogo_activo)
       VALUES ($1, $2, 'A Real', 'A Art', 'a-qa', 200, true, true),
              ($3, $4, 'B Real', 'B Art', 'b-qa', 200, true, true)`,
      [IDS.empA, IDS.userA, IDS.empB, IDS.userB],
    );
    const usuarios = dataSource.getRepository(Usuarios);
    admin = await usuarios.findOneByOrFail({ id: IDS.admin });
    auditor = await usuarios.findOneByOrFail({ id: IDS.auditor });
  });

  describe('deuda pendiente de la tarjeta del corte', () => {
    it('coincide con /admin/dinero aunque la deudora no tenga fila en el corte', async () => {
      // A trabaja esta semana y debe 200; B no trabaja y debe 2,500 con 100 abonados.
      await liquidations.createDebt(
        IDS.empA,
        { amount: 200, description: 'Deuda A' },
        admin,
      );
      const deudaB = await liquidations.createDebt(
        IDS.empB,
        { amount: 2500, description: 'Deuda B' },
        admin,
      );
      await liquidations.addPayment(
        IDS.empB,
        deudaB.id,
        { amount: 100 },
        admin,
      );
      await liquidations.createRecord(
        {
          employeeId: IDS.empA,
          occurredAt: new Date(),
          serviceTotal: 1000,
          paymentMethod: 'transferencia',
        },
        admin,
      );

      const corte = await liquidations.getWeeklySummary(periodo, admin);
      // Lo que sumaba la tarjeta antes: sin efectivo por entregar, decia 0.
      expect(corte.reduce((s, fila) => s + fila.remainingCashDebt, 0)).toBe(0);
      expect(corte.map((fila) => fila.employeeId)).toEqual([IDS.empA]);

      const dinero = await money.overview(periodo, admin);
      const enDinero = dinero.reduce((s, fila) => s + fila.debtOutstanding, 0);
      expect(enDinero).toBe(2600);

      for (const actor of [admin, auditor]) {
        const resumen = await liquidations.resumenDeudaPendiente(actor);
        expect(resumen).toEqual({ total: enDinero, empleadas: 2 });
      }
    });

    it('no cuenta las deudas ya saldadas', async () => {
      const saldada = await liquidations.createDebt(
        IDS.empA,
        { amount: 300, description: 'Saldada' },
        admin,
      );
      await liquidations.addPayment(
        IDS.empA,
        saldada.id,
        { amount: 300 },
        admin,
      );
      expect(await liquidations.resumenDeudaPendiente(admin)).toEqual({
        total: 0,
        empleadas: 0,
      });
    });
  });

  describe('efectivo en calle del tablero', () => {
    it('solo cuenta lo exigible y informa lo provisional aparte', async () => {
      await dataSource.query(
        `INSERT INTO employee_cash_obligations
           (employee_id, amount, paid_amount, status, calculation_status, service_date)
         VALUES ($1, 100, 0, 'pending', 'ready', now()),
                ($1, 1022419.12, 0, 'pending', 'provisional', now()),
                ($1, 500, 500, 'paid', 'paid', now())`,
        [IDS.empA],
      );
      const { metrics } = await godEye.getOverview();
      expect(metrics.cashInStreet).toBe(100);
      expect(metrics.cashInStreetProvisional).toBe(1022419.12);

      const ficha = await money.overview(periodo, admin);
      expect(
        ficha.find((fila) => fila.employeeId === IDS.empA)?.cashOutstanding,
      ).toBe(metrics.cashInStreet);
    });
  });

  describe('jornada del auditor', () => {
    it('el barrido diario no lo devuelve a jornada, pero si a quien la cerro', async () => {
      await dataSource.query(
        `UPDATE usuarios SET en_jornada = false WHERE id = $1`,
        [IDS.userA],
      );
      await scheduler.runCycle();
      const filas: Array<{ id: string; en_jornada: boolean }> =
        await dataSource.query(
          `SELECT id, en_jornada FROM usuarios WHERE id IN ($1, $2)`,
          [IDS.auditor, IDS.userA],
        );
      const porId = new Map(filas.map((fila) => [fila.id, fila.en_jornada]));
      expect(porId.get(IDS.auditor)).toBe(false);
      expect(porId.get(IDS.userA)).toBe(true);
    });
  });

  describe('GET /users/me', () => {
    async function cookieDe(userId: string) {
      const user = await dataSource
        .getRepository(Usuarios)
        .findOneByOrFail({ id: userId });
      const { accessToken } = await auth.issueSessionFor(user, 'e2e-qa-final');
      const firma = createHmac('sha256', process.env.COOKIE_SECRET as string)
        .update(accessToken)
        .digest('base64')
        .replace(/=+$/, '');
      return `access_token=${encodeURIComponent(`s:${accessToken}.${firma}`)}`;
    }

    it('devuelve el perfil propio en vez de leer "me" como un id', async () => {
      const respuesta = await request(app.getHttpServer())
        .get('/api/v1/users/me')
        .set('Cookie', await cookieDe(IDS.admin))
        .expect(200);
      expect(respuesta.body).toMatchObject({
        id: IDS.admin,
        email: 'admin-qa@example.com',
        rol: 'admin',
      });
      expect(respuesta.body).not.toHaveProperty('passwordHash');
    });

    it('lo lee el auditor y se niega sin sesion', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/users/me')
        .set('Cookie', await cookieDe(IDS.auditor))
        .expect(200);
      await request(app.getHttpServer()).get('/api/v1/users/me').expect(401);
    });
  });
});

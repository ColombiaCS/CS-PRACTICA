import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { EmployeeMoneyService } from '../src/liquidations/employee-money.service';
import { ReabrirDeudasSaldadasSinAbonos1900000000014 } from '../src/migrations/1900000000014-ReabrirDeudasSaldadasSinAbonos';
import { LiquidationsService } from '../src/liquidations/liquidations.service';
import { Usuarios } from '../src/users/entities/user.entity';

const IDS = {
  admin: '00000000-0000-4000-8000-0000000000a1',
  auditor: '00000000-0000-4000-8000-0000000000a2',
  employeeUser: '22222222-2222-4222-8222-2222222222d1',
  employee: '33333333-3333-4333-8333-3333333333d1',
} as const;

/**
 * Deshacer el corte semanal con deuda, contra el esquema migrado de verdad.
 *
 * El mismo defecto se "corrigio" tres veces con mocks y siguio vivo en la base:
 * la deuda se saldaba al confirmar, deshacer la reabria en la ficha (que suma
 * abonos vivos) pero no en las pantallas del admin y del auditor (que filtran
 * por la columna `status`). Aqui las tres lecturas tienen que coincidir.
 */
describe('liquidaciones: deshacer el corte con deudas (PostgreSQL)', () => {
  let moduleFixture: TestingModule;
  let app: INestApplication;
  let dataSource: DataSource;
  let liquidations: LiquidationsService;
  let money: EmployeeMoneyService;
  let admin: Usuarios;
  let auditor: Usuarios;

  // Lunes 2026-11-23 a domingo 2026-11-29 (hora del negocio).
  const periodo = {
    startDate: new Date('2026-11-23T06:00:00.000Z'),
    endDate: new Date('2026-11-30T05:59:59.999Z'),
  };

  beforeAll(async () => {
    moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    liquidations = moduleFixture.get(LiquidationsService);
    money = moduleFixture.get(EmployeeMoneyService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await dataSource.query('TRUNCATE TABLE "usuarios", "clientes" CASCADE');
    await dataSource.query(
      `INSERT INTO "usuarios" (id, email, password_hash, rol, nombre, activo)
       VALUES ($1, 'admin-deuda@example.com', 'hash', 'admin', 'Admin', true),
              ($2, 'auditor-deuda@example.com', 'hash', 'auditor', 'Auditor', true),
              ($3, 'emp-deuda@example.com', 'hash', 'empleada', 'Emp', true)`,
      [IDS.admin, IDS.auditor, IDS.employeeUser],
    );
    await dataSource.query(
      `INSERT INTO "empleadas"
        (id, usuario_id, nombre_real, nombre_artistico, slug_catalogo,
         precio_base_hora, disponible, catalogo_activo)
       VALUES ($1, $2, 'Emp Real', 'Emp Art', 'emp-deuda', 200, true, true)`,
      [IDS.employee, IDS.employeeUser],
    );
    const usuarios = dataSource.getRepository(Usuarios);
    admin = await usuarios.findOneByOrFail({ id: IDS.admin });
    auditor = await usuarios.findOneByOrFail({ id: IDS.auditor });
  });

  async function deudaViva(actor: Usuarios) {
    const filas = await money.overview(periodo, actor);
    return filas.find((fila) => fila.employeeId === IDS.employee)
      ?.debtOutstanding;
  }

  async function saldoDeLaFicha(actor: Usuarios) {
    const deudas = await liquidations.listDebts(IDS.employee, actor);
    return deudas.reduce((suma, deuda) => suma + deuda.remainingAmount, 0);
  }

  async function saldoDeLaCartera(actor: Usuarios) {
    const deudas = await liquidations.listAllDebts(actor);
    return deudas
      .filter((deuda) => deuda.status === 'pending')
      .reduce((suma, deuda) => suma + deuda.remainingAmount, 0);
  }

  it('confirmar con 50 % a la deuda y deshacer devuelve la deuda a pendiente en todas las pantallas', async () => {
    const deuda = await liquidations.createDebt(
      IDS.employee,
      { amount: 200, description: 'Deuda e2e' },
      admin,
    );
    await liquidations.createRecord(
      {
        employeeId: IDS.employee,
        occurredAt: new Date('2026-11-25T18:00:00.000Z'),
        serviceTotal: 1000,
        paymentMethod: 'transferencia',
      },
      admin,
    );

    const confirmado = await liquidations.confirmWeeklySettlement(
      { ...periodo, employeeId: IDS.employee, porcentajeADeuda: 50 },
      admin,
    );
    expect(Number(confirmado.debtOffset)).toBeGreaterThan(0);

    const [tras] = await dataSource.query(
      `SELECT status, (SELECT count(*)::int FROM liquidation_payments p
                       WHERE p.debt_id = d.id AND p.deleted_at IS NULL) AS abonos
         FROM liquidation_debts d WHERE d.id = $1`,
      [deuda.id],
    );
    // Con un abono vivo por el descuento; la deuda de 200 sigue por encima del
    // descuento (50 % de lo que le toca), asi que no queda saldada.
    expect(tras.abonos).toBe(1);

    await liquidations.undoWeeklySettlement(
      { ...periodo, employeeId: IDS.employee },
      admin,
      'Se deshace por una prueba del flujo',
    );

    const [despues] = await dataSource.query(
      `SELECT status FROM liquidation_debts WHERE id = $1`,
      [deuda.id],
    );
    expect(despues.status).toBe('pending');
    expect(await saldoDeLaFicha(admin)).toBe(200);
    expect(await saldoDeLaCartera(admin)).toBe(200);
    expect(await deudaViva(admin)).toBe(200);
    expect(await deudaViva(auditor)).toBe(200);
  });

  it('un descuento que salda la deuda entera tambien la reabre al deshacer', async () => {
    const deuda = await liquidations.createDebt(
      IDS.employee,
      { amount: 200, description: 'Deuda chica e2e' },
      admin,
    );
    await liquidations.createRecord(
      {
        employeeId: IDS.employee,
        occurredAt: new Date('2026-11-25T18:00:00.000Z'),
        serviceTotal: 5000,
        paymentMethod: 'transferencia',
      },
      admin,
    );
    await liquidations.confirmWeeklySettlement(
      { ...periodo, employeeId: IDS.employee, porcentajeADeuda: 100 },
      admin,
    );
    const [saldada] = await dataSource.query(
      `SELECT status FROM liquidation_debts WHERE id = $1`,
      [deuda.id],
    );
    expect(saldada.status).toBe('paid');
    expect(await deudaViva(admin)).toBe(0);

    await liquidations.undoWeeklySettlement(
      { ...periodo, employeeId: IDS.employee },
      admin,
      'Se deshace por una prueba del flujo',
    );

    const [despues] = await dataSource.query(
      `SELECT status FROM liquidation_debts WHERE id = $1`,
      [deuda.id],
    );
    expect(despues.status).toBe('pending');
    expect(await saldoDeLaFicha(admin)).toBe(200);
    expect(await deudaViva(admin)).toBe(200);
    expect(await deudaViva(auditor)).toBe(200);
  });
  it('la migracion reabre la deuda danada y respeta la saldada de verdad', async () => {
    const [{ id: danada }] = await dataSource.query(
      `INSERT INTO liquidation_debts
         (employee_id, amount, description, status, created_by_user_id)
       VALUES ($1, 200, 'danada', 'paid', $2) RETURNING id`,
      [IDS.employee, IDS.admin],
    );
    const [{ id: saldada }] = await dataSource.query(
      `INSERT INTO liquidation_debts
         (employee_id, amount, description, status, created_by_user_id)
       VALUES ($1, 100, 'saldada', 'paid', $2) RETURNING id`,
      [IDS.employee, IDS.admin],
    );
    await dataSource.query(
      `INSERT INTO liquidation_payments (debt_id, amount, created_by_user_id)
       VALUES ($1, 100, $2)`,
      [saldada, IDS.admin],
    );

    const runner = dataSource.createQueryRunner();
    await runner.connect();
    try {
      await new ReabrirDeudasSaldadasSinAbonos1900000000014().up(runner);
    } finally {
      await runner.release();
    }

    const filas: Array<{ id: string; status: string }> = await dataSource.query(
      `SELECT id, status FROM liquidation_debts WHERE id = ANY($1)`,
      [[danada, saldada]],
    );
    const porId = Object.fromEntries(filas.map((f) => [f.id, f.status]));
    expect(porId[danada]).toBe('pending');
    expect(porId[saldada]).toBe('paid');
  });
});

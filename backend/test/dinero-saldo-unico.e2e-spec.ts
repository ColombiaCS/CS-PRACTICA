import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { EmployeeMoneyService } from '../src/liquidations/employee-money.service';
import { LiquidationsService } from '../src/liquidations/liquidations.service';
import { SettlementsService } from '../src/transport-operations/settlements.service';
import { Usuarios } from '../src/users/entities/user.entity';

const IDS = {
  admin: '00000000-0000-4000-8000-0000000000e1',
  auditor: '00000000-0000-4000-8000-0000000000e2',
  boss: '11111111-1111-4111-8111-1111111111e1',
  employeeUser: '22222222-2222-4222-8222-2222222222e1',
  employee: '33333333-3333-4333-8333-3333333333e1',
} as const;

/**
 * El saldo de una persona contra Postgres de verdad.
 *
 * El listado y la ficha daban saldos distintos y, para un corte confirmado, el
 * listado leia el `remaining_cash_debt` guardado, que no baja cuando la
 * empleada entrega efectivo en mano despues. Aqui las dos lecturas pasan por el
 * mismo esquema migrado.
 */
describe('dinero: saldo unico y efectivo vivo (PostgreSQL)', () => {
  let moduleFixture: TestingModule;
  let app: INestApplication;
  let dataSource: DataSource;
  let liquidations: LiquidationsService;
  let money: EmployeeMoneyService;
  let settlements: SettlementsService;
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
    settlements = moduleFixture.get(SettlementsService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await dataSource.query('TRUNCATE TABLE "usuarios", "clientes" CASCADE');
    await dataSource.query(
      `INSERT INTO "usuarios" (id, email, password_hash, rol, nombre, activo)
       VALUES ($1, 'admin-saldo@example.com', 'hash', 'admin', 'Admin', true),
              ($2, 'auditor-saldo@example.com', 'hash', 'auditor', 'Auditor', true),
              ($3, 'jefe-saldo@example.com', 'hash', 'jefe', 'Andres Jefe', true),
              ($4, 'emp-saldo@example.com', 'hash', 'empleada', 'Emp', true)`,
      [IDS.admin, IDS.auditor, IDS.boss, IDS.employeeUser],
    );
    await dataSource.query(
      `INSERT INTO "empleadas"
        (id, usuario_id, nombre_real, nombre_artistico, slug_catalogo,
         precio_base_hora, disponible, catalogo_activo, jefe_id)
       VALUES ($1, $2, 'Emp Real', 'Emp Art', 'emp-saldo', 200, true, true, $3)`,
      [IDS.employee, IDS.employeeUser, IDS.boss],
    );
    const usuarios = dataSource.getRepository(Usuarios);
    admin = await usuarios.findOneByOrFail({ id: IDS.admin });
    auditor = await usuarios.findOneByOrFail({ id: IDS.auditor });
  });

  async function filaDelListado(actor: Usuarios = admin) {
    const filas = await money.overview(periodo, actor);
    const fila = filas.find((item) => item.employeeId === IDS.employee);
    if (!fila) throw new Error('La empleada no salio en el listado');
    return fila;
  }

  function ficha(actor: Usuarios = admin) {
    return money.detail({ ...periodo, employeeId: IDS.employee }, actor);
  }

  async function servicioDeMil() {
    await liquidations.createRecord(
      {
        employeeId: IDS.employee,
        occurredAt: new Date('2026-11-25T18:00:00.000Z'),
        serviceTotal: 1000,
        paymentMethod: 'transferencia',
      },
      admin,
    );
  }

  function efectivoPorEntregar(monto: number) {
    return dataSource.query(
      `INSERT INTO employee_cash_obligations
         (employee_id, amount, paid_amount, status, calculation_status, service_date)
       VALUES ($1, $2, 0, 'pending', 'ready', $3)`,
      [IDS.employee, monto, new Date('2026-11-25T18:00:00.000Z')],
    );
  }

  it('tras confirmar el corte, el efectivo que entrega en mano baja el saldo del listado y de la ficha', async () => {
    await servicioDeMil();
    await efectivoPorEntregar(1000);

    // 600 de ganancia compensan 600 de los 1000: quedan 400 en su poder.
    await liquidations.confirmWeeklySettlement(
      { ...periodo, employeeId: IDS.employee },
      admin,
    );
    const antes = await filaDelListado();
    expect(antes.remainingCashDebt).toBe(400);
    expect(antes.balance).toBe(-400);

    // Entrega los 400 restantes en mano: el efectivo vivo queda en cero.
    await settlements.registerCashPayment(IDS.employee, 400, undefined, admin);

    const despues = await filaDelListado();
    expect(despues.remainingCashDebt).toBe(0);
    expect(despues.balance).toBe(0);

    const detalle = await ficha();
    expect(detalle.weeklySettlement.remainingCashDebt).toBe(0);
    expect(detalle.balance.total).toBe(0);
  });
  it('con efectivo sin compensar, la ficha y el listado dan el mismo saldo', async () => {
    await servicioDeMil();
    await efectivoPorEntregar(1500);

    const fila = await filaDelListado();
    const detalle = await ficha();

    // 600 de ganancia compensan 600; quedan 900 por entregar.
    expect(fila.balance).toBe(-900);
    expect(detalle.balance.total).toBe(fila.balance);
    expect(detalle.cuenta.saldo.total).toBe(fila.balance);
  });

  it('la cuenta cuadra con el corte tras liquidar con abono a deuda', async () => {
    await liquidations.createDebt(
      IDS.employee,
      { amount: 500, description: 'Deuda e2e' },
      admin,
    );
    await servicioDeMil();

    await liquidations.confirmWeeklySettlement(
      { ...periodo, employeeId: IDS.employee, porcentajeADeuda: 50 },
      admin,
    );

    const detalle = await ficha();
    const { cuenta } = detalle;
    // 600 de ganancia, 50 % a la deuda: 300 a la deuda y 300 para ella.
    expect(cuenta.corte.total).toBe(300);
    expect(cuenta.corte.porcentajeADeuda).toBe(50);
    expect(cuenta.pendiente.deudaViva).toBe(200);
    expect(cuenta.saldo.total).toBe(100);
    expect(detalle.balance.total).toBe(100);
    expect((await filaDelListado()).balance).toBe(100);
  });

  it('cada fila lleva a sus jefes y el auditor no recibe el nombre', async () => {
    await servicioDeMil();

    const delAdmin = await filaDelListado(admin);
    expect(delAdmin.jefes).toEqual([{ id: IDS.boss, nombre: 'Andres Jefe' }]);

    const delAuditor = await filaDelListado(auditor);
    expect(delAuditor.jefes).toEqual([{ id: IDS.boss, nombre: null }]);
    expect(JSON.stringify(delAuditor)).not.toContain('Andres Jefe');
  });

  it('el efectivo provisional se informa por persona y no entra en el saldo', async () => {
    await servicioDeMil();
    await dataSource.query(
      `INSERT INTO employee_cash_obligations
         (employee_id, amount, paid_amount, status, calculation_status, service_date)
       VALUES ($1, 300, 0, 'pending', 'provisional', $2)`,
      [IDS.employee, new Date('2026-11-25T18:00:00.000Z')],
    );

    const fila = await filaDelListado();
    expect(fila.cashProvisional).toBe(300);
    expect(fila.balance).toBe(600);
    expect((await ficha()).balance.cashProvisional).toBe(300);
  });

  it('una empleada con servicios por su cuenta: listado, resumen, ficha y liquidacion dan la misma cifra', async () => {
    const empleadaUsuario = await dataSource
      .getRepository(Usuarios)
      .findOneByOrFail({ id: IDS.employeeUser });
    await servicioDeMil();
    // Su version del mismo servicio, mas uno que la oficina no registro.
    await liquidations.createRecord(
      {
        employeeId: IDS.employee,
        occurredAt: new Date('2026-11-25T18:00:00.000Z'),
        serviceTotal: 1000,
        paymentMethod: 'transferencia',
      },
      empleadaUsuario,
    );
    await liquidations.createRecord(
      {
        employeeId: IDS.employee,
        occurredAt: new Date('2026-11-26T18:00:00.000Z'),
        serviceTotal: 2000,
        paymentMethod: 'transferencia',
      },
      empleadaUsuario,
    );

    const fila = await filaDelListado();
    const detalle = await ficha();
    const resumen = (await liquidations.getWeeklySummary(periodo, admin)).find(
      (item) => item.employeeId === IDS.employee,
    );

    // Solo cuenta lo que registro la oficina: un servicio de 1000 y 600 de ganancia.
    expect(fila.servicesCount).toBe(1);
    expect(fila.employeeGrossPay).toBe(600);
    expect(detalle.finalCut.count).toBe(1);
    expect(detalle.finalCut.employeeGrossPay).toBe(600);
    expect(detalle.performance.servicesCount).toBe(1);
    expect(resumen?.servicesCount).toBe(1);
    expect(resumen?.grossEmployeePay).toBe(600);
    expect(resumen?.salesTotal).toBe(fila.salesTotal);

    const liquidada = await liquidations.confirmWeeklySettlement(
      { ...periodo, employeeId: IDS.employee },
      admin,
    );
    expect(Number(liquidada.grossEmployeePay)).toBe(600);
    expect((await filaDelListado()).employeeGrossPay).toBe(600);
  });
});

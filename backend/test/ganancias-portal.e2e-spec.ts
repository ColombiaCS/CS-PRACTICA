import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { EmployeesService } from '../src/employees/employees.service';
import { LiquidationsService } from '../src/liquidations/liquidations.service';
import { Usuarios } from '../src/users/entities/user.entity';

const IDS = {
  admin: '00000000-0000-4000-8000-0000000000b1',
  boss: '11111111-1111-4111-8111-1111111111e1',
  employeeUser: '22222222-2222-4222-8222-2222222222e1',
  employee: '33333333-3333-4333-8333-3333333333e1',
} as const;

/**
 * Las ganancias del portal contra el corte semanal, sobre los mismos datos.
 *
 * El portal sumaba por servicio solo el 60 % mas los extras y se saltaba las
 * multas y los reembolsos de Uber que el corte si aplica: 866,491 frente a
 * 866,141 en el QA. Las dos pantallas leen ahora los mismos registros con la
 * misma funcion, y esta prueba las hace coincidir con un caso que lleva extra
 * de tarjeta con comision, multa, reembolso y un importe con centavos.
 */
describe('ganancias del portal frente al corte semanal (PostgreSQL)', () => {
  let moduleFixture: TestingModule;
  let app: INestApplication;
  let dataSource: DataSource;
  let liquidations: LiquidationsService;
  let employees: EmployeesService;
  let admin: Usuarios;

  beforeAll(async () => {
    moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    liquidations = moduleFixture.get(LiquidationsService);
    employees = moduleFixture.get(EmployeesService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await dataSource.query('TRUNCATE TABLE "usuarios", "clientes" CASCADE');
    await dataSource.query(
      `INSERT INTO "usuarios" (id, email, password_hash, rol, nombre, activo)
       VALUES ($1, 'admin-gan@example.com', 'hash', 'admin', 'Admin', true),
              ($2, 'emp-gan@example.com', 'hash', 'empleada', 'Emp', true),
              ($3, 'jefe-gan@example.com', 'hash', 'jefe', 'Jefe', true)`,
      [IDS.admin, IDS.employeeUser, IDS.boss],
    );
    await dataSource.query(
      `INSERT INTO "empleadas"
        (id, usuario_id, nombre_real, nombre_artistico, slug_catalogo,
         precio_base_hora, disponible, catalogo_activo)
       VALUES ($1, $2, 'Emp Real', 'Emp Gan', 'emp-gan', 2500, true, true)`,
      [IDS.employee, IDS.employeeUser],
    );
    admin = await dataSource
      .getRepository(Usuarios)
      .findOneByOrFail({ id: IDS.admin });
  });

  it('la ganancia del mes del portal es la del corte, con multa y reembolso', async () => {
    const ahora = new Date();
    const [{ id: servicioId }] = await dataSource.query(
      `INSERT INTO "servicios"
        (empleada_id, jefe_id, metodo_pago, duracion_pactada_horas,
         ubicacion_cliente_lat, ubicacion_cliente_lng,
         precio_base_hora_pactado, estado, estado_operativo,
         hora_fin_servicio, total_base)
       VALUES ($1, $3, 'tarjeta', 2, 4.7, -74.0, 1234.56, 'finalizado',
               'finalizado', $2, 2469.12)
       RETURNING id`,
      [IDS.employee, ahora, IDS.boss],
    );
    const registros = [
      // Servicio con extra de tarjeta de 4,000: comision de 600.
      {
        serviceTotal: 2469.12,
        extra: 4000,
        items: [
          {
            amount: 4000,
            employeeNet: 3400,
            companyCommission: 600,
            snapshotStatus: 'captured',
          },
        ],
        multa: false,
        reembolso: 150,
      },
      { serviceTotal: 0, extra: 0, items: [], multa: true, reembolso: 0 },
    ];
    for (const registro of registros) {
      await dataSource.query(
        `INSERT INTO liquidation_records
          (employee_id, service_id, occurred_at, service_total, payment_method,
           extra_amount, electronic_extra_amount, card_extra_amount,
           card_extra_items, company_percentage, is_fine, fine_amount,
           employee_uber_reimbursement, source_role, registered_by_user_id)
         VALUES ($1, $2, $3, $4, 'tarjeta', $5, $5, $5, $6::jsonb, $7, $8, $9,
                 $10, 'admin', $11)`,
        [
          IDS.employee,
          registro.multa ? null : servicioId,
          ahora,
          registro.serviceTotal,
          registro.extra,
          JSON.stringify(registro.items),
          registro.multa ? 0 : 40,
          registro.multa,
          registro.multa ? 500 : 0,
          registro.reembolso,
          IDS.admin,
        ],
      );
    }

    const portal = await employees.getEmployeePortalData(IDS.employeeUser);
    const resumen = await liquidations.getWeeklySummary(
      {
        startDate: new Date(ahora.getTime() - 24 * 3600 * 1000),
        endDate: new Date(ahora.getTime() + 24 * 3600 * 1000),
      },
      admin,
    );
    const corte = resumen.find((fila) => fila.employeeId === IDS.employee);

    expect(corte).toBeDefined();
    // 1,481.47 + 3,400 + 150 de Uber - 500 de multa.
    expect(corte!.grossEmployeePay).toBe(4531.47);
    expect(portal.earnings.monthNet).toBe(corte!.grossEmployeePay);
    expect(portal.earnings.totalHistoricalNet).toBe(corte!.grossEmployeePay);
  });
});

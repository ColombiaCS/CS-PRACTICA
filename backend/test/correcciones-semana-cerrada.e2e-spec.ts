import { ConflictException, INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { ConciliacionService } from '../src/liquidations/conciliacion.service';
import { LiquidationsService } from '../src/liquidations/liquidations.service';
import { OfficeLiquidationSyncService } from '../src/liquidations/office-liquidation-sync.service';
import { ServicesService } from '../src/services/services.service';
import { Usuarios } from '../src/users/entities/user.entity';

const IDS = {
  admin: '00000000-0000-4000-8000-0000000000b1',
  employeeUser: '22222222-2222-4222-8222-2222222222b1',
  employee: '33333333-3333-4333-8333-3333333333b1',
  clientUser: '44444444-4444-4444-8444-4444444444b1',
  client: '55555555-5555-4555-8555-5555555555b1',
  service: '66666666-6666-4666-8666-6666666666b1',
} as const;

const MOTIVO = 'Correccion de prueba de la semana cerrada';

/**
 * Corregir algo de una semana ya liquidada, contra el esquema migrado de verdad.
 *
 * La semana cerrada no se reescribe: el registro se queda como se pago y la
 * diferencia entra como un ajuste en la primera semana abierta. Despues de
 * cada paso la conciliacion tiene que dar cero diferencias de registros.
 */
describe('correcciones de una semana ya liquidada (PostgreSQL)', () => {
  let moduleFixture: TestingModule;
  let app: INestApplication;
  let dataSource: DataSource;
  let liquidations: LiquidationsService;
  let sync: OfficeLiquidationSyncService;
  let conciliacion: ConciliacionService;
  let services: ServicesService;
  let admin: Usuarios;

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
    sync = moduleFixture.get(OfficeLiquidationSyncService);
    conciliacion = moduleFixture.get(ConciliacionService);
    services = moduleFixture.get(ServicesService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await dataSource.query('TRUNCATE TABLE "usuarios", "clientes" CASCADE');
    await dataSource.query(
      `INSERT INTO "usuarios" (id, email, password_hash, rol, nombre, activo)
       VALUES ($1, 'admin-corr@example.com', 'hash', 'admin', 'Admin', true),
              ($2, 'emp-corr@example.com', 'hash', 'empleada', 'Emp', true),
              ($3, 'cli-corr@example.com', 'hash', 'cliente', 'Cli', true)`,
      [IDS.admin, IDS.employeeUser, IDS.clientUser],
    );
    await dataSource.query(
      `INSERT INTO "empleadas"
        (id, usuario_id, nombre_real, nombre_artistico, slug_catalogo,
         precio_base_hora, disponible, catalogo_activo, jefe_id)
       VALUES ($1, $2, 'Emp Real', 'Emp Art', 'emp-corr', 2500, true, true, $3)`,
      [IDS.employee, IDS.employeeUser, IDS.admin],
    );
    await dataSource.query(
      `INSERT INTO "clientes" (id, usuario_id, nombre, acceso_estado) VALUES ($1, $2, 'Cli', 'concedido')`,
      [IDS.client, IDS.clientUser],
    );
    await dataSource.query(
      `INSERT INTO "servicios"
        (id, empleada_id, cliente_id, jefe_id, metodo_pago,
         duracion_pactada_horas, ubicacion_cliente_lat,
         ubicacion_cliente_lng, precio_base_hora_pactado, estado,
         estado_operativo, hora_fin_servicio, location_name_snapshot,
         location_address_snapshot)
       VALUES ($1, $2, $3, $4, 'tarjeta', 1, 20.5900000, -100.3900000,
               2500, 'finalizado', 'finalizado', '2026-11-25T18:00:00Z',
               'Lugar E2E', 'Direccion E2E')`,
      [IDS.service, IDS.employee, IDS.client, IDS.admin],
    );
    admin = await dataSource
      .getRepository(Usuarios)
      .findOneByOrFail({ id: IDS.admin });
  });

  async function discrepanciasDeRegistros() {
    const resultado = await conciliacion.conciliar('2026-11-23', '2026-11-29');
    return resultado.verificaciones
      .filter((v) =>
        [
          'registro-base',
          'registro-extras',
          'registro-efectivo-debido',
          'registro-transporte-cliente',
          'registro-duplicado',
          'servicio-sin-registro',
          'reparto-servicio',
        ].includes(v.id),
      )
      .filter((v) => v.casos > 0)
      .map((v) => v.id);
  }

  it('corregir el servicio tras liquidar crea un ajuste y la conciliacion cuadra', async () => {
    await sync.syncOfficeRecord(IDS.service);
    expect(await discrepanciasDeRegistros()).toEqual([]);

    await liquidations.confirmWeeklySettlement(
      { ...periodo, employeeId: IDS.employee },
      admin,
    );

    // El cliente termina pagando 3000 la hora y no 2500.
    await dataSource.query(
      `UPDATE servicios SET precio_base_hora_pactado = 3000 WHERE id = $1`,
      [IDS.service],
    );
    await sync.syncOfficeRecord(IDS.service);

    const registros = await dataSource.query(
      `SELECT id, service_id, service_total, adjustment_amount, adjusts_record_id, occurred_at
         FROM liquidation_records WHERE employee_id = $1 ORDER BY created_at`,
      [IDS.employee],
    );
    expect(registros).toHaveLength(2);
    const [base, ajuste] = registros;
    // La semana liquidada no se reescribe.
    expect(Number(base.service_total)).toBe(2500);
    expect(ajuste.adjusts_record_id).toBe(base.id);
    expect(Number(ajuste.service_total)).toBe(500);
    expect(Number(ajuste.adjustment_amount)).toBe(300);
    expect(new Date(ajuste.occurred_at).getTime()).toBeGreaterThanOrEqual(
      new Date('2026-11-30T06:00:00.000Z').getTime(),
    );

    // Volver a sincronizar no apila otro ajuste.
    await sync.syncOfficeRecord(IDS.service);
    const [{ total }] = await dataSource.query(
      `SELECT count(*)::int AS total FROM liquidation_records WHERE employee_id = $1`,
      [IDS.employee],
    );
    expect(total).toBe(2);

    expect(await discrepanciasDeRegistros()).toEqual([]);
  });

  it('un ajuste manual y una correccion de registro entran en la semana abierta con su asiento', async () => {
    await sync.syncOfficeRecord(IDS.service);
    await liquidations.confirmWeeklySettlement(
      { ...periodo, employeeId: IDS.employee },
      admin,
    );

    const manual = await liquidations.createAdjustment(
      IDS.employee,
      { amount: -120.5, reason: MOTIVO },
      admin,
    );
    expect(Number(manual.adjustmentAmount)).toBe(-120.5);

    const [base] = await dataSource.query(
      `SELECT id FROM liquidation_records WHERE service_id = $1`,
      [IDS.service],
    );
    const corregido = await liquidations.updateRecord(
      base.id,
      { companyPercentage: 30, reason: MOTIVO },
      admin,
    );
    expect(Number(corregido.adjustmentAmount)).toBe(250);

    const asientos = await dataSource.query(
      `SELECT entity_type, motivo FROM liquidation_audit_log
        WHERE entity_type = 'adjustment'`,
    );
    expect(asientos).toHaveLength(2);
    expect(asientos.every((a: { motivo: string }) => a.motivo === MOTIVO)).toBe(
      true,
    );
  });

  it('deshacer la liquidacion guarda el motivo en el asiento', async () => {
    await sync.syncOfficeRecord(IDS.service);
    await liquidations.confirmWeeklySettlement(
      { ...periodo, employeeId: IDS.employee },
      admin,
    );

    await liquidations.undoWeeklySettlement(
      { ...periodo, employeeId: IDS.employee },
      admin,
      MOTIVO,
    );

    const [asiento] = await dataSource.query(
      `SELECT motivo FROM liquidation_audit_log
        WHERE entity_type = 'weekly_settlement' AND action = 'reverted'`,
    );
    expect(asiento.motivo).toBe(MOTIVO);
  });

  it('un abono que genero el corte no se borra a mano', async () => {
    const deuda = await liquidations.createDebt(
      IDS.employee,
      { amount: 200, description: 'Deuda e2e' },
      admin,
    );
    await sync.syncOfficeRecord(IDS.service);
    await liquidations.confirmWeeklySettlement(
      { ...periodo, employeeId: IDS.employee, porcentajeADeuda: 50 },
      admin,
    );
    const [abono] = await dataSource.query(
      `SELECT id FROM liquidation_payments WHERE debt_id = $1`,
      [deuda.id],
    );

    await expect(
      liquidations.deletePayment(
        IDS.employee,
        deuda.id,
        abono.id,
        MOTIVO,
        admin,
      ),
    ).rejects.toThrow(ConflictException);
    await expect(
      liquidations.deleteDebt(IDS.employee, deuda.id, MOTIVO, admin),
    ).rejects.toThrow(ConflictException);
  });

  it('deshacer la semana con un ajuste ligado y resincronizar no cuenta la diferencia dos veces', async () => {
    await sync.syncOfficeRecord(IDS.service);
    await liquidations.confirmWeeklySettlement(
      { ...periodo, employeeId: IDS.employee },
      admin,
    );
    await dataSource.query(
      `UPDATE servicios SET precio_base_hora_pactado = 3000 WHERE id = $1`,
      [IDS.service],
    );
    await sync.syncOfficeRecord(IDS.service);

    await liquidations.undoWeeklySettlement(
      { ...periodo, employeeId: IDS.employee },
      admin,
      MOTIVO,
    );
    // Con la semana otra vez abierta, la sincronizacion reescribe el base.
    await sync.syncOfficeRecord(IDS.service);

    const [base] = await dataSource.query(
      `SELECT service_total FROM liquidation_records WHERE service_id = $1`,
      [IDS.service],
    );
    expect(Number(base.service_total)).toBe(3000);
    // El ajuste de +300 y su inverso se anulan: el servicio cuenta una vez.
    const [{ neto, total }] = await dataSource.query(
      `SELECT COALESCE(SUM(adjustment_amount), 0)::float AS neto,
              COALESCE(SUM(service_total), 0)::float AS total
         FROM liquidation_records WHERE adjusts_record_id IS NOT NULL`,
    );
    expect(neto).toBe(0);
    expect(total).toBe(0);

    // Sincronizar otra vez no apila mas inversos.
    await sync.syncOfficeRecord(IDS.service);
    const [{ filas }] = await dataSource.query(
      `SELECT count(*)::int AS filas FROM liquidation_records WHERE employee_id = $1`,
      [IDS.employee],
    );
    expect(filas).toBe(3);
    expect(await discrepanciasDeRegistros()).toEqual([]);
  });

  it('corregir la tarifa del Uber con el efectivo ya saldado la reabre o devuelve por el camino del corte', async () => {
    await dataSource.query(
      `UPDATE servicios SET metodo_pago = 'efectivo' WHERE id = $1`,
      [IDS.service],
    );
    const viaje = '77777777-7777-4777-8777-7777777777b1';
    await dataSource.query(
      `INSERT INTO viajes (id, servicio_id, tipo, zona, tarifa, estado,
                           proveedor_transporte, fare_confirmed_at)
       VALUES ($1, $2, 'regreso', 'domicilio', 100, 'finalizado', 'uber', now())`,
      [viaje, IDS.service],
    );
    await sync.syncOfficeRecord(IDS.service);
    await dataSource.query(
      `UPDATE employee_cash_obligations
          SET paid_amount = amount, status = 'paid', calculation_status = 'paid'
        WHERE service_id = $1`,
      [IDS.service],
    );

    // Antes esto respondia 409 "requiere un ajuste administrativo independiente".
    await expect(
      services.confirmUberFare(viaje, IDS.admin, 150, 'corto'),
    ).rejects.toThrow(/motivo/);
    await services.confirmUberFare(
      viaje,
      IDS.admin,
      150,
      'El conductor cobro un peaje no registrado',
    );

    const [obligacion] = await dataSource.query(
      `SELECT uber_deduction, amount, paid_amount, status
         FROM employee_cash_obligations WHERE service_id = $1`,
      [IDS.service],
    );
    expect(Number(obligacion.uber_deduction)).toBe(150);
    // Lo entregado no se pierde: o sigue saldada o queda pendiente por la diferencia.
    expect(Number(obligacion.paid_amount)).toBeGreaterThan(0);
    expect(obligacion.status).toBe(
      Number(obligacion.paid_amount) >= Number(obligacion.amount)
        ? 'paid'
        : 'pending',
    );
    const [asiento] = await dataSource.query(
      `SELECT reason, result FROM service_admin_audit
        WHERE service_id = $1 AND action = 'uber_fare_corrected'`,
      [IDS.service],
    );
    expect(asiento.reason).toBe('El conductor cobro un peaje no registrado');
    expect(Number(asiento.result.tarifa)).toBe(150);
  });
});

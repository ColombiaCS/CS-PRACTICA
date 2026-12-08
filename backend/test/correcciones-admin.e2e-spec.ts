import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { GroupServicesService } from '../src/group-services/group-services.service';
import { AdminServiceLifecycleService } from '../src/services/admin-service-lifecycle.service';
import { Usuarios } from '../src/users/entities/user.entity';

const IDS = {
  admin: '00000000-0000-4000-8000-0000000000c1',
  employeeUser: '22222222-2222-4222-8222-2222222222c1',
  employee: '33333333-3333-4333-8333-3333333333c1',
  clientUser: '44444444-4444-4444-8444-4444444444c1',
  client: '55555555-5555-4555-8555-5555555555c1',
  service: '66666666-6666-4666-8666-6666666666c1',
  group: '66666666-6666-4666-8666-6666666666c2',
  extra: '77777777-7777-4777-8777-7777777777c1',
  extension: '88888888-8888-4888-8888-8888888888c1',
} as const;

const MOTIVO = 'Correccion de prueba contra la base real';

/**
 * Correcciones del admin contra el esquema migrado de verdad: los triggers
 * recalculan los totales, la anulacion de un pago grupal libera el comprobante
 * y el cambio entre estados finales deja los registros de dinero coherentes.
 */
describe('correcciones del admin (PostgreSQL)', () => {
  let moduleFixture: TestingModule;
  let app: INestApplication;
  let dataSource: DataSource;
  let lifecycle: AdminServiceLifecycleService;
  let grupal: GroupServicesService;
  let admin: Usuarios;

  beforeAll(async () => {
    moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    lifecycle = moduleFixture.get(AdminServiceLifecycleService, {
      strict: false,
    });
    grupal = moduleFixture.get(GroupServicesService, { strict: false });
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await dataSource.query('TRUNCATE TABLE "usuarios", "clientes" CASCADE');
    // La auditoria no tiene llaves foraneas (sobrevive al hard delete): se
    // limpia aparte o arrastra los asientos de la prueba anterior.
    await dataSource.query(
      'TRUNCATE TABLE "service_admin_audit", "service_group_audit"',
    );
    await dataSource.query(
      `INSERT INTO "usuarios" (id, email, password_hash, rol, nombre, activo)
       VALUES ($1, 'admin-adm@example.com', 'hash', 'admin', 'Admin', true),
              ($2, 'emp-adm@example.com', 'hash', 'empleada', 'Emp', true),
              ($3, 'cli-adm@example.com', 'hash', 'cliente', 'Cli', true)`,
      [IDS.admin, IDS.employeeUser, IDS.clientUser],
    );
    await dataSource.query(
      `INSERT INTO "empleadas"
        (id, usuario_id, nombre_real, nombre_artistico, slug_catalogo,
         precio_base_hora, disponible, catalogo_activo, jefe_id)
       VALUES ($1, $2, 'Emp Real', 'Emp Art', 'emp-adm', 2500, true, true, $3)`,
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
         estado_operativo, hora_inicio_servicio, hora_fin_servicio,
         duracion_final_horas, location_name_snapshot,
         location_address_snapshot)
       VALUES ($1, $2, $3, $4, 'efectivo', 2, 20.59, -100.39, 1000,
               'finalizado', 'finalizado', '2026-12-01T16:00:00Z',
               '2026-12-01T18:00:00Z', 2, 'Lugar E2E', 'Direccion E2E')`,
      [IDS.service, IDS.employee, IDS.client, IDS.admin],
    );
    await dataSource.query(
      `INSERT INTO "extras_catalogo" (id, empleada_id, nombre, precio, activo)
       VALUES ($1, $2, 'Extra E2E', 500, true)`,
      [IDS.extra, IDS.employee],
    );
    admin = await dataSource
      .getRepository(Usuarios)
      .findOneByOrFail({ id: IDS.admin });
  });

  async function totales(id: string) {
    const [fila] = await dataSource.query(
      `SELECT total_base::float AS base, total_extras::float AS extras,
              total_final::float AS final, duracion_pactada_horas::float AS horas,
              service_base_amount_snapshot::float AS "baseModelo"
         FROM servicios WHERE id = $1`,
      [id],
    );
    return fila as {
      base: number;
      extras: number;
      final: number;
      horas: number;
      baseModelo: number;
    };
  }

  it('corregir precio, duracion y transporte deja que el trigger recalcule y rehace el registro', async () => {
    const antes = await totales(IDS.service);
    expect(antes.final).toBe(2000);

    const resultado = await lifecycle.correct(IDS.service, admin, {
      reason: MOTIVO,
      precioBaseHoraPactado: 1200,
      duracionPactadaHoras: 2.5,
      customerTransportCharge: 150,
    });
    expect(resultado.changed).toBe(true);

    const despues = await totales(IDS.service);
    expect(despues.base).toBe(3000);
    expect(despues.final).toBe(3150);
    // Sin extensiones, la base de la modelo es todo el importe pactado.
    expect(despues.baseModelo).toBe(3000);

    const [asiento] = await dataSource.query(
      `SELECT action, reason, financial_snapshot, result
         FROM service_admin_audit WHERE service_id = $1`,
      [IDS.service],
    );
    expect(asiento.action).toBe('corrected');
    expect(asiento.reason).toBe(MOTIVO);
    expect(Number(asiento.financial_snapshot.totalFinal)).toBe(2000);
    expect(Number(asiento.result.despues.totalFinal)).toBe(3150);

    const registros = await dataSource.query(
      `SELECT service_total::float AS total FROM liquidation_records WHERE service_id = $1`,
      [IDS.service],
    );
    expect(registros).toHaveLength(1);
    expect(registros[0].total).toBe(3000);
  });

  it('editar y quitar un extra y una extension mueve los totales por trigger', async () => {
    await dataSource.query(
      `INSERT INTO extras_servicio
        (id, servicio_id, extra_catalogo_id, precio_cobrado, metodo_pago,
         employee_net_snapshot, registrado_por)
       VALUES ($1, $2, $3, 500, 'efectivo', 500, $4)`,
      [IDS.extra.replace('c1', 'd1'), IDS.service, IDS.extra, IDS.admin],
    );
    const extraId = IDS.extra.replace('c1', 'd1');
    expect((await totales(IDS.service)).extras).toBe(500);

    await lifecycle.updateExtra(IDS.service, extraId, admin, {
      reason: MOTIVO,
      precioCobrado: 1000,
      metodoPago: 'tarjeta',
    });
    expect((await totales(IDS.service)).extras).toBe(1000);
    const [extra] = await dataSource.query(
      `SELECT company_commission_snapshot::float AS comision,
              employee_net_snapshot::float AS neto
         FROM extras_servicio WHERE id = $1`,
      [extraId],
    );
    expect(extra).toEqual({ comision: 150, neto: 850 });

    await lifecycle.removeExtra(IDS.service, extraId, admin, MOTIVO);
    expect((await totales(IDS.service)).extras).toBe(0);

    // Una extension de 1 h ya sumada a las 2 h pactadas (3 h en total).
    await dataSource.query(
      `UPDATE servicios SET duracion_pactada_horas = 3 WHERE id = $1`,
      [IDS.service],
    );
    await dataSource.query(
      `INSERT INTO extensiones_servicio
        (id, servicio_id, horas_agregadas, monto_agregado,
         employee_percentage_snapshot, employee_expected_snapshot, aceptada_por)
       VALUES ($1, $2, 1, 1000, 60, 600, 'cliente')`,
      [IDS.extension, IDS.service],
    );
    await lifecycle.updateExtension(IDS.service, IDS.extension, admin, {
      reason: MOTIVO,
      horasAgregadas: 1.5,
      montoAgregado: 1500,
    });
    expect((await totales(IDS.service)).horas).toBe(3.5);

    await lifecycle.removeExtension(IDS.service, IDS.extension, admin, MOTIVO);
    const final = await totales(IDS.service);
    expect(final.horas).toBe(2);
    expect(final.final).toBe(2000);

    const acciones = await dataSource.query(
      `SELECT action FROM service_admin_audit WHERE service_id = $1 ORDER BY created_at`,
      [IDS.service],
    );
    expect(acciones.map((a: { action: string }) => a.action)).toEqual([
      'extra_updated',
      'extra_removed',
      'extension_updated',
      'extension_removed',
    ]);
  });

  it('cancelado y finalizado se alternan sin dejar exclusiones colgadas', async () => {
    await lifecycle.correct(IDS.service, admin, {
      reason: MOTIVO,
      metodoPago: 'tarjeta',
    });

    await lifecycle.changeFinalState(IDS.service, admin, {
      reason: MOTIVO,
      estado: 'cancelado',
    });
    const [cancelado] = await dataSource.query(
      `SELECT estado, estado_operativo, administrative_void_at FROM servicios WHERE id = $1`,
      [IDS.service],
    );
    expect(cancelado.estado).toBe('cancelado');
    expect(cancelado.estado_operativo).toBe('cancelado');
    expect(cancelado.administrative_void_at).not.toBeNull();
    const [excluido] = await dataSource.query(
      `SELECT excluded_from_cut FROM liquidation_records WHERE service_id = $1`,
      [IDS.service],
    );
    expect(excluido.excluded_from_cut).toBe(true);

    await lifecycle.changeFinalState(IDS.service, admin, {
      reason: MOTIVO,
      estado: 'finalizado',
      horaInicioServicio: '2026-12-01T16:00:00Z',
      horaFinServicio: '2026-12-01T19:00:00Z',
    });
    const [finalizado] = await dataSource.query(
      `SELECT estado, estado_operativo, administrative_void_at,
              duracion_final_horas::float AS horas
         FROM servicios WHERE id = $1`,
      [IDS.service],
    );
    expect(finalizado).toEqual({
      estado: 'finalizado',
      estado_operativo: 'finalizado',
      administrative_void_at: null,
      horas: 3,
    });
    const [vigente] = await dataSource.query(
      `SELECT excluded_from_cut, cancelled FROM liquidation_records WHERE service_id = $1`,
      [IDS.service],
    );
    expect(vigente).toEqual({ excluded_from_cut: false, cancelled: false });
  });

  it('anular un pago grupal rehace el saldo y devuelve el comprobante a aprobado', async () => {
    await dataSource.query(
      `INSERT INTO "servicios"
        (id, empleada_id, jefe_id, metodo_pago, duracion_pactada_horas,
         ubicacion_cliente_lat, ubicacion_cliente_lng,
         precio_base_hora_pactado, estado, estado_operativo, service_type)
       VALUES ($1, $2, $3, 'transferencia', 2, 20.59, -100.39, 3000,
               'pendiente', 'preparado', 'grupal')`,
      [IDS.group, IDS.employee, IDS.admin],
    );
    await dataSource.query(
      `INSERT INTO service_participants
        (service_id, employee_id, role, status, hourly_rate_snapshot,
         billable_hours, confirmed_subtotal)
       VALUES ($1, $2, 'responsable', 'reservada', 3000, 2, 6000)`,
      [IDS.group, IDS.employee],
    );
    const [comprobante] = await dataSource.query(
      `INSERT INTO payment_receipt_validations (servicio_id, estado, monto)
       VALUES ($1, 'PAGO_REGISTRADO', 6000) RETURNING id`,
      [IDS.group],
    );
    const [pago] = await dataSource.query(
      `INSERT INTO service_payments
        (service_id, receipt_validation_id, amount, status, fingerprint)
       VALUES ($1, $2, 6000, 'aprobado', 'bbva:abc') RETURNING id`,
      [IDS.group, comprobante.id],
    );
    const [pagado] = await dataSource.query(
      `SELECT total_paid::float AS pagado, pending_balance::float AS saldo
         FROM servicios WHERE id = $1`,
      [IDS.group],
    );
    expect(pagado).toEqual({ pagado: 6000, saldo: 0 });

    await grupal.voidPayment(IDS.group, pago.id, admin, MOTIVO);

    const [despues] = await dataSource.query(
      `SELECT s.total_paid::float AS pagado, s.pending_balance::float AS saldo,
              p.status, p.fingerprint, r.estado
         FROM servicios s
         JOIN service_payments p ON p.service_id = s.id
         JOIN payment_receipt_validations r ON r.id = p.receipt_validation_id
        WHERE s.id = $1`,
      [IDS.group],
    );
    expect(despues).toEqual({
      pagado: 0,
      saldo: 6000,
      status: 'rechazado',
      fingerprint: null,
      estado: 'APROBADO',
    });
    const [asiento] = await dataSource.query(
      `SELECT action, reason FROM service_group_audit WHERE service_id = $1`,
      [IDS.group],
    );
    expect(asiento).toEqual({ action: 'pago_anulado', reason: MOTIVO });
  });
});

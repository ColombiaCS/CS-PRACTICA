import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { GroupServicesService } from '../src/group-services/group-services.service';

const IDS = {
  admin: '00000000-0000-4000-8000-0000000000e1',
  boss: '11111111-1111-4111-8111-1111111111e1',
  userA: '22222222-2222-4222-8222-2222222222e1',
  userB: '22222222-2222-4222-8222-2222222222e2',
  userChofer: '44444444-4444-4444-8444-4444444444e1',
  empA: '33333333-3333-4333-8333-3333333333e1',
  empB: '33333333-3333-4333-8333-3333333333e2',
  chofer: '55555555-5555-4555-8555-5555555555e1',
  cancelable: '77777777-7777-4777-8777-7777777777e1',
  viajeCancelable: '88888888-8888-4888-8888-8888888888e1',
  enCurso: '77777777-7777-4777-8777-7777777777e2',
  viajeIda: '88888888-8888-4888-8888-8888888888e2',
  viajeRegreso: '88888888-8888-4888-8888-8888888888e3',
} as const;

const JEFE = { id: IDS.boss, rol: 'jefe' } as const;

/**
 * Cancelar y cerrar un grupo contra PostgreSQL real: los CHECK de la base
 * (motivo de cancelacion, estado operativo), los triggers de totales y la tabla
 * de reembolsos solo se ejercitan aqui, no con dobles.
 */
describe('grupal: cancelar con dinero y cerrar con saldo', () => {
  let moduleFixture: TestingModule;
  let app: INestApplication;
  let dataSource: DataSource;
  let grupal: GroupServicesService;

  const fila = async (sql: string, parametros: unknown[]) =>
    (await dataSource.query(sql, parametros))[0] as Record<string, any>;

  beforeAll(async () => {
    moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    grupal = moduleFixture.get(GroupServicesService);

    await dataSource.query(
      'TRUNCATE TABLE "usuarios", "clientes", "reembolsos_de_servicio" CASCADE',
    );
    await dataSource.query(
      `INSERT INTO "usuarios" (id, email, password_hash, rol, nombre, activo)
       VALUES ($1, 'admin-gc@example.com', 'hash', 'admin', 'Admin', true),
              ($2, 'jefe-gc@example.com', 'hash', 'jefe', 'Jefe', true),
              ($3, 'a-gc@example.com', 'hash', 'empleada', 'A', true),
              ($4, 'b-gc@example.com', 'hash', 'empleada', 'B', true),
              ($5, 'chofer-gc@example.com', 'hash', 'chofer', 'Chofer', true)`,
      [IDS.admin, IDS.boss, IDS.userA, IDS.userB, IDS.userChofer],
    );
    await dataSource.query(
      `INSERT INTO "empleadas"
        (id, usuario_id, nombre_real, nombre_artistico, slug_catalogo,
         precio_base_hora, disponible, catalogo_activo, jefe_id)
       VALUES ($1, $3, 'A Real', 'A Art', 'a-gc', 1000, false, true, $5),
              ($2, $4, 'B Real', 'B Art', 'b-gc', 2000, false, true, $5)`,
      [IDS.empA, IDS.empB, IDS.userA, IDS.userB, IDS.boss],
    );
    await dataSource.query(
      `INSERT INTO "choferes" (id, usuario_id, nombre, telefono, disponible)
       VALUES ($1, $2, 'Chofer', '5550000000', false)`,
      [IDS.chofer, IDS.userChofer],
    );
    await dataSource.query(
      `INSERT INTO "servicios"
        (id, empleada_id, jefe_id, metodo_pago, duracion_pactada_horas,
         ubicacion_cliente_lat, ubicacion_cliente_lng,
         precio_base_hora_pactado, estado, estado_operativo, service_type)
       VALUES ($1, $3, $4, 'transferencia', 2, 20.6, -100.4, 2000,
               'pendiente', 'preparado', 'grupal'),
              ($2, $3, $4, 'transferencia', 2, 20.6, -100.4, 2000,
               'en_curso', 'en_curso', 'grupal')`,
      [IDS.cancelable, IDS.enCurso, IDS.empB, IDS.boss],
    );
    await dataSource.query(
      `INSERT INTO service_participants
        (service_id, employee_id, role, status, hourly_rate_snapshot,
         billable_hours, confirmed_subtotal)
       VALUES ($1, $3, 'participante', 'pendiente_pago', 1000, 2, 2000),
              ($1, $4, 'responsable', 'pendiente_pago', 2000, 2, 4000),
              ($2, $3, 'participante', 'activa', 1000, 2, 2000),
              ($2, $4, 'responsable', 'activa', 2000, 2, 4000)`,
      [IDS.cancelable, IDS.enCurso, IDS.empA, IDS.empB],
    );
    // Un Uber ya aceptado y una unidad con chofer, bajo el servicio cancelable.
    await dataSource.query(
      `INSERT INTO viajes
        (id, servicio_id, chofer_id, tipo, zona, tarifa, estado,
         proveedor_transporte, unit_number)
       VALUES ($1, $2, $3, 'ida', 'domicilio', 60, 'aceptado', 'interno', 1)`,
      [IDS.viajeCancelable, IDS.cancelable, IDS.chofer],
    );
    // El grupo en curso trae sus dos tramos armados: ida (hecha) y regreso.
    await dataSource.query(
      `INSERT INTO viajes
        (id, servicio_id, tipo, zona, tarifa, estado, proveedor_transporte,
         unit_number)
       VALUES ($1, $3, 'ida', 'domicilio', 60, 'finalizado', 'interno', 1),
              ($2, $3, 'regreso', 'domicilio', 60, 'notificado', 'interno', 1)`,
      [IDS.viajeIda, IDS.viajeRegreso, IDS.enCurso],
    );
    // El cliente pago 3000 de los 6000 del grupo cancelable.
    await dataSource.query(
      `INSERT INTO service_payments (service_id, amount, status)
       VALUES ($1, 3000, 'aprobado')`,
      [IDS.cancelable],
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it('cancelar con dinero cobrado deja un reembolso pendiente y suelta todo', async () => {
    const resultado = await grupal.cancelService(
      IDS.cancelable,
      { reason: 'cliente_desistio', note: 'ya no quiere' },
      JEFE,
    );
    expect(resultado).toEqual({ cancelled: true, reembolsoPendiente: 3000 });

    const servicio = await fila(
      `SELECT estado, estado_operativo, motivo_cancelacion, nota_cancelacion,
              cancelado_por_user_id, cancelado_at
         FROM servicios WHERE id = $1`,
      [IDS.cancelable],
    );
    expect(servicio.estado).toBe('cancelado');
    expect(servicio.estado_operativo).toBe('cancelado');
    expect(servicio.motivo_cancelacion).toBe('cliente_desistio');
    expect(servicio.nota_cancelacion).toBe('ya no quiere');
    expect(servicio.cancelado_por_user_id).toBe(IDS.boss);
    expect(servicio.cancelado_at).not.toBeNull();

    const participantes = await dataSource.query(
      `SELECT status FROM service_participants WHERE service_id = $1`,
      [IDS.cancelable],
    );
    expect(participantes.map((p: { status: string }) => p.status)).toEqual([
      'cancelada',
      'cancelada',
    ]);

    // El viaje aceptado se cancela y el chofer ya no queda ocupado.
    expect(
      (
        await fila(`SELECT estado FROM viajes WHERE id = $1`, [
          IDS.viajeCancelable,
        ])
      ).estado,
    ).toBe('cancelado');
    expect(
      (
        await fila(`SELECT disponible FROM choferes WHERE id = $1`, [
          IDS.chofer,
        ])
      ).disponible,
    ).toBe(true);

    const reembolso = await fila(
      `SELECT monto::float AS monto, estado, creado_por
         FROM reembolsos_de_servicio WHERE service_id = $1`,
      [IDS.cancelable],
    );
    expect(reembolso).toEqual({
      monto: 3000,
      estado: 'pendiente',
      creado_por: IDS.boss,
    });

    const asiento = await fila(
      `SELECT action FROM service_group_audit
        WHERE service_id = $1 AND action = 'servicio_grupal_cancelado'`,
      [IDS.cancelable],
    );
    expect(asiento.action).toBe('servicio_grupal_cancelado');
  });

  it('un pago despues de cancelar ya no se abona al servicio muerto', async () => {
    await expect(
      grupal.registerPayment(IDS.cancelable, { amount: 100 }, JEFE),
    ).rejects.toThrow('cancelado');
  });

  it('un grupo en curso no se cancela', async () => {
    await expect(
      grupal.cancelService(IDS.enCurso, { reason: 'cliente_desistio' }, JEFE),
    ).rejects.toThrow('cierra');
  });

  it('la oficina cierra el grupo en curso con saldo y deja la deuda asentada', async () => {
    const antes = await fila(
      `SELECT pending_balance::float AS saldo FROM servicios WHERE id = $1`,
      [IDS.enCurso],
    );
    expect(antes.saldo).toBe(6000);

    await grupal.finishByOffice(
      IDS.enCurso,
      { motivo: 'El cliente no pago la hora extra' },
      JEFE,
    );

    const servicio = await fila(
      `SELECT estado, estado_liquidacion, cerrado_por_oficina_user_id,
              motivo_cierre_oficina, pending_balance::float AS saldo
         FROM servicios WHERE id = $1`,
      [IDS.enCurso],
    );
    expect(servicio).toEqual(
      expect.objectContaining({
        estado: 'finalizado',
        estado_liquidacion: 'transporte_pendiente',
        cerrado_por_oficina_user_id: IDS.boss,
        motivo_cierre_oficina: 'El cliente no pago la hora extra',
        saldo: 6000,
      }),
    );
    const deuda = await fila(
      `SELECT after FROM service_group_audit
        WHERE service_id = $1 AND action = 'cerrado_con_saldo'`,
      [IDS.enCurso],
    );
    expect(deuda.after).toEqual({ saldoPendiente: 6000 });
    // Las modelos quedan libres al cerrar.
    const modelos = await dataSource.query(
      `SELECT disponible FROM empleadas WHERE id IN ($1, $2)`,
      [IDS.empA, IDS.empB],
    );
    expect(modelos.map((m: { disponible: boolean }) => m.disponible)).toEqual([
      true,
      true,
    ]);
  });

  it('tras el cierre el saldo sigue calculandose con los pagos que lleguen', async () => {
    await dataSource.query(
      `INSERT INTO service_payments (service_id, amount, status)
       VALUES ($1, 1000, 'aprobado')`,
      [IDS.enCurso],
    );
    const servicio = await fila(
      `SELECT pending_balance::float AS saldo, saldo_a_favor::float AS favor
         FROM servicios WHERE id = $1`,
      [IDS.enCurso],
    );
    expect(servicio).toEqual({ saldo: 5000, favor: 0 });
  });
});

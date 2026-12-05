import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { EmployeeHistoryService } from '../src/employees/employee-history.service';

const IDS = {
  admin: '00000000-0000-4000-8000-0000000000e1',
  boss: '11111111-1111-4111-8111-1111111111e1',
  userA: '22222222-2222-4222-8222-2222222222e1',
  userB: '22222222-2222-4222-8222-2222222222e2',
  userChofer: '22222222-2222-4222-8222-2222222222e3',
  empA: '33333333-3333-4333-8333-3333333333e1',
  empB: '33333333-3333-4333-8333-3333333333e2',
  cliente: '44444444-4444-4444-8444-4444444444e1',
  chofer: '55555555-5555-4555-8555-5555555555e1',
  finalizado: '77777777-7777-4777-8777-7777777777e1',
  cancelado: '77777777-7777-4777-8777-7777777777e2',
  delCliente: '77777777-7777-4777-8777-7777777777e3',
  grupal: '77777777-7777-4777-8777-7777777777e4',
  viaje: '88888888-8888-4888-8888-8888888888e1',
} as const;

/**
 * El historial de una modelo junta servicios, viajes, cancelaciones y dinero.
 * Lo que se comprueba es lo que decide la lectura del admin: que una
 * cancelacion del cliente no cuente contra ella, que el viaje diga con que
 * chofer, y que en un grupal cuente su subtotal y no el del grupo.
 */
describe('historial completo de la modelo', () => {
  let moduleFixture: TestingModule;
  let app: INestApplication;
  let dataSource: DataSource;
  let historial: EmployeeHistoryService;

  beforeAll(async () => {
    moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    historial = moduleFixture.get(EmployeeHistoryService);

    await dataSource.query(
      'TRUNCATE TABLE "usuarios", "clientes", "choferes" CASCADE',
    );
    await dataSource.query(
      `INSERT INTO "usuarios" (id, email, password_hash, rol, nombre, activo)
       VALUES ($1, 'admin-hm@example.com', 'hash', 'admin', 'Ana', true),
              ($2, 'jefe-hm@example.com', 'hash', 'jefe', 'Beto', true),
              ($3, 'a-hm@example.com', 'hash', 'empleada', 'A', true),
              ($4, 'b-hm@example.com', 'hash', 'empleada', 'B', true),
              ($5, 'chofer-hm@example.com', 'hash', 'chofer', 'Gerardo', true)`,
      [IDS.admin, IDS.boss, IDS.userA, IDS.userB, IDS.userChofer],
    );
    await dataSource.query(
      `INSERT INTO "empleadas"
        (id, usuario_id, nombre_real, nombre_artistico, slug_catalogo,
         precio_base_hora, disponible, catalogo_activo, jefe_id)
       VALUES ($1, $3, 'A Real', 'Aurora', 'a-hm', 2500, true, true, $5),
              ($2, $4, 'B Real', 'Bianca', 'b-hm', 3000, true, true, $5)`,
      [IDS.empA, IDS.empB, IDS.userA, IDS.userB, IDS.boss],
    );
    await dataSource.query(
      `INSERT INTO "clientes" (id, nombre) VALUES ($1, 'Roberto')`,
      [IDS.cliente],
    );
    await dataSource.query(
      `INSERT INTO "choferes" (id, usuario_id, nombre, telefono, disponible)
       VALUES ($1, $2, 'Gerardo', '4420000000', true)`,
      [IDS.chofer, IDS.userChofer],
    );

    const servicio = `INSERT INTO "servicios"
        (id, empleada_id, cliente_id, jefe_id, metodo_pago, duracion_pactada_horas,
         ubicacion_cliente_lat, ubicacion_cliente_lng, precio_base_hora_pactado,
         estado, service_type)
       VALUES ($1, $2, $3, $4, 'efectivo', 2, 20.59, -100.39, 2500, $5, $6)`;
    await dataSource.query(servicio, [
      IDS.finalizado,
      IDS.empA,
      IDS.cliente,
      IDS.boss,
      'finalizado',
      'individual',
    ]);
    await dataSource.query(servicio, [
      IDS.cancelado,
      IDS.empA,
      IDS.cliente,
      IDS.boss,
      'cancelado',
      'individual',
    ]);
    await dataSource.query(servicio, [
      IDS.delCliente,
      IDS.empA,
      IDS.cliente,
      IDS.boss,
      'cancelado',
      'individual',
    ]);
    await dataSource.query(servicio, [
      IDS.grupal,
      IDS.empB,
      IDS.cliente,
      IDS.boss,
      'finalizado',
      'grupal',
    ]);

    await dataSource.query(
      `UPDATE servicios
          SET motivo_cancelacion = 'modelo_no_disponible',
              cancelado_por_user_id = $2, cancelado_at = now()
        WHERE id = $1`,
      [IDS.cancelado, IDS.boss],
    );
    await dataSource.query(
      `UPDATE servicios
          SET motivo_cancelacion = 'cliente_desistio',
              cancelado_por_user_id = $2, cancelado_at = now()
        WHERE id = $1`,
      [IDS.delCliente, IDS.admin],
    );
    await dataSource.query(
      `INSERT INTO service_participants
        (service_id, employee_id, role, status, hourly_rate_snapshot,
         billable_hours, confirmed_subtotal)
       VALUES ($1, $2, 'participante', 'reservada', 2500, 2, 5000),
              ($1, $3, 'responsable', 'reservada', 3000, 2, 6000)`,
      [IDS.grupal, IDS.empA, IDS.empB],
    );
    await dataSource.query(
      `INSERT INTO viajes (id, servicio_id, chofer_id, tipo, zona, tarifa, estado,
                           hora_notificacion, hora_fin_viaje)
       VALUES ($1, $2, $3, 'ida', 'domicilio', 300, 'finalizado', now(), now())`,
      [IDS.viaje, IDS.finalizado, IDS.chofer],
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it('cuenta cancelaciones atribuibles a ella sin las del cliente', async () => {
    const h = await historial.build(IDS.empA);

    expect(h.resumen.serviciosTotales).toBe(4);
    expect(h.resumen.cancelados).toBe(2);
    expect(h.resumen.canceladosPorElla).toBe(1);
    expect(h.cancelaciones).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          motivo: 'La modelo no pudo asistir',
          atribuidaA: 'empleada',
          quien: 'jefe',
        }),
        expect.objectContaining({
          motivo: 'El cliente desistió',
          atribuidaA: 'cliente',
        }),
      ]),
    );
  });

  it('dice con que chofer viajo', async () => {
    const h = await historial.build(IDS.empA);

    expect(h.choferes).toEqual([
      expect.objectContaining({ nombre: 'Gerardo', viajes: 1, completados: 1 }),
    ]);
    const servicio = h.servicios.find((s) => s.id === IDS.finalizado);
    expect(servicio?.viajes).toEqual([
      expect.objectContaining({ tipo: 'ida', chofer: 'Gerardo' }),
    ]);
    expect(
      h.eventos.some(
        (e) =>
          e.titulo === 'Viaje completado' && e.detalle?.includes('Gerardo'),
      ),
    ).toBe(true);
  });

  it('en el grupal cuenta su subtotal, no el del grupo', async () => {
    const h = await historial.build(IDS.empA);
    const grupal = h.servicios.find((s) => s.id === IDS.grupal);

    expect(grupal).toMatchObject({ comoParticipante: true, total: 5000 });
  });

  it('traduce el motivo y quien cancelo en el servicio', async () => {
    const h = await historial.build(IDS.empA);
    const cancelado = h.servicios.find((s) => s.id === IDS.cancelado);

    expect(cancelado).toMatchObject({
      motivoCancelacion: 'La modelo no pudo asistir',
      canceladoPor: 'Beto (jefe)',
    });
  });
});

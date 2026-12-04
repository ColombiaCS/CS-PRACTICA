import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { GroupServicesService } from '../src/group-services/group-services.service';

const IDS = {
  admin: '00000000-0000-4000-8000-0000000000d1',
  boss: '11111111-1111-4111-8111-1111111111d1',
  userA: '22222222-2222-4222-8222-2222222222d1',
  userB: '22222222-2222-4222-8222-2222222222d2',
  userC: '22222222-2222-4222-8222-2222222222d3',
  empA: '33333333-3333-4333-8333-3333333333d1',
  empB: '33333333-3333-4333-8333-3333333333d2',
  empC: '33333333-3333-4333-8333-3333333333d3',
  grupal: '77777777-7777-4777-8777-7777777777d1',
  individual: '77777777-7777-4777-8777-7777777777d2',
} as const;

/**
 * El total de un servicio grupal es la suma de sus participantes. El trigger
 * `calcular_total_servicio` lo recalculaba como horas por la tarifa de la
 * responsable y dejaba la base en 15,000 con participantes de 12,500 y 15,000,
 * ademas de no mover nunca `pending_balance`.
 */
describe('servicio grupal: el total es la suma de los participantes', () => {
  let moduleFixture: TestingModule;
  let app: INestApplication;
  let dataSource: DataSource;
  let grupal: GroupServicesService;

  beforeAll(async () => {
    moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    grupal = moduleFixture.get(GroupServicesService);

    await dataSource.query('TRUNCATE TABLE "usuarios", "clientes" CASCADE');
    await dataSource.query(
      `INSERT INTO "usuarios" (id, email, password_hash, rol, nombre, activo)
       VALUES ($1, 'admin-tg@example.com', 'hash', 'admin', 'Admin', true),
              ($2, 'jefe-tg@example.com', 'hash', 'jefe', 'Jefe', true),
              ($3, 'a-tg@example.com', 'hash', 'empleada', 'A', true),
              ($4, 'b-tg@example.com', 'hash', 'empleada', 'B', true),
              ($5, 'c-tg@example.com', 'hash', 'empleada', 'C', true)`,
      [IDS.admin, IDS.boss, IDS.userA, IDS.userB, IDS.userC],
    );
    await dataSource.query(
      `INSERT INTO "empleadas"
        (id, usuario_id, nombre_real, nombre_artistico, slug_catalogo,
         precio_base_hora, disponible, catalogo_activo, jefe_id)
       VALUES ($1, $4, 'A Real', 'A Art', 'a-tg', 2500, true, true, $7),
              ($2, $5, 'B Real', 'B Art', 'b-tg', 3000, true, true, $7),
              ($3, $6, 'C Real', 'C Art', 'c-tg', 1800, true, true, $7)`,
      [IDS.empA, IDS.empB, IDS.empC, IDS.userA, IDS.userB, IDS.userC, IDS.boss],
    );
    await dataSource.query(
      `INSERT INTO "servicios"
        (id, empleada_id, jefe_id, metodo_pago, duracion_pactada_horas,
         ubicacion_cliente_lat, ubicacion_cliente_lng,
         precio_base_hora_pactado, estado, estado_operativo, service_type)
       VALUES ($1, $2, $4, 'efectivo', 4, 4.7, -74.0, 3000, 'agendado',
               'preparado', 'grupal'),
              ($3, $5, $4, 'efectivo', 2, 4.7, -74.0, 1800, 'agendado',
               'preparado', 'individual')`,
      [IDS.grupal, IDS.empB, IDS.individual, IDS.boss, IDS.empC],
    );
    await dataSource.query(
      `INSERT INTO service_participants
        (service_id, employee_id, role, status, hourly_rate_snapshot,
         billable_hours, confirmed_subtotal)
       VALUES ($1, $2, 'participante', 'reservada', 2500, 4, 10000),
              ($1, $3, 'responsable', 'reservada', 3000, 4, 12000)`,
      [IDS.grupal, IDS.empA, IDS.empB],
    );
  });

  afterAll(async () => {
    await app.close();
  });

  async function totales(id: string) {
    const [fila] = await dataSource.query(
      `SELECT total_base::float AS base, total_final::float AS final,
              pending_balance::float AS saldo
         FROM servicios WHERE id = $1`,
      [id],
    );
    return fila as { base: number; final: number; saldo: number };
  }

  it('al insertar participantes la base es su suma y el saldo es el total', async () => {
    expect(await totales(IDS.grupal)).toEqual({
      base: 22000,
      final: 22000,
      saldo: 22000,
    });
  });

  it('cambiar la duracion conserva la suma de participantes y no la tarifa de la responsable', async () => {
    await grupal.changeDuration(
      IDS.grupal,
      { durationHours: 5 },
      { id: IDS.admin, rol: 'admin' },
    );

    // Participantes a 5 h: 12,500 + 15,000. Con el trigger anterior la base
    // quedaba en 5 x 3,000 = 15,000.
    expect(await totales(IDS.grupal)).toEqual({
      base: 27500,
      final: 27500,
      saldo: 27500,
    });
  });

  it('un pago aprobado baja el saldo del grupo', async () => {
    await dataSource.query(
      `INSERT INTO service_payments (service_id, amount, status)
       VALUES ($1, 10000, 'aprobado')`,
      [IDS.grupal],
    );

    expect(await totales(IDS.grupal)).toEqual({
      base: 27500,
      final: 27500,
      saldo: 17500,
    });
  });

  it('el servicio individual sigue calculando horas por tarifa y sin saldo', async () => {
    expect(await totales(IDS.individual)).toEqual({
      base: 3600,
      final: 3600,
      saldo: 0,
    });
  });
});

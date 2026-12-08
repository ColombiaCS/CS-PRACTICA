import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { GroupServicesService } from '../src/group-services/group-services.service';

const IDS = {
  admin: '00000000-0000-4000-8000-0000000000c1',
  boss: '11111111-1111-4111-8111-1111111111c1',
  userA: '22222222-2222-4222-8222-2222222222c1',
  userB: '22222222-2222-4222-8222-2222222222c2',
  empA: '33333333-3333-4333-8333-3333333333c1',
  empB: '33333333-3333-4333-8333-3333333333c2',
  service: '77777777-7777-4777-8777-7777777777c1',
} as const;

/**
 * GRP-03 contra la base: al cambiar las horas comunes del grupo, las filas de
 * cada participante (`billable_hours`, `confirmed_subtotal`) tienen que
 * moverse con el servicio. El QA dejo el total en 15,000 con los participantes
 * aun en 3 h porque el filtro de estados de participante no los alcanzaba.
 */
describe('servicio grupal: cambiar las horas recalcula a cada participante', () => {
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
  });

  afterAll(async () => {
    await app.close();
  });

  async function montar(estadoParticipante: string) {
    await dataSource.query('TRUNCATE TABLE "usuarios", "clientes" CASCADE');
    await dataSource.query(
      `INSERT INTO "usuarios" (id, email, password_hash, rol, nombre, activo)
       VALUES ($1, 'admin-grp@example.com', 'hash', 'admin', 'Admin', true),
              ($2, 'jefe-grp@example.com', 'hash', 'jefe', 'Jefe', true),
              ($3, 'a-grp@example.com', 'hash', 'empleada', 'A', true),
              ($4, 'b-grp@example.com', 'hash', 'empleada', 'B', true)`,
      [IDS.admin, IDS.boss, IDS.userA, IDS.userB],
    );
    await dataSource.query(
      `INSERT INTO "empleadas"
        (id, usuario_id, nombre_real, nombre_artistico, slug_catalogo,
         precio_base_hora, disponible, catalogo_activo, jefe_id)
       VALUES ($1, $3, 'A Real', 'A Art', 'a-grp', 2500, true, true, $5),
              ($2, $4, 'B Real', 'B Art', 'b-grp', 3000, true, true, $5)`,
      [IDS.empA, IDS.empB, IDS.userA, IDS.userB, IDS.boss],
    );
    await dataSource.query(
      `INSERT INTO "servicios"
        (id, empleada_id, jefe_id, metodo_pago, duracion_pactada_horas,
         ubicacion_cliente_lat, ubicacion_cliente_lng,
         precio_base_hora_pactado, estado, estado_operativo, service_type)
       VALUES ($1, $2, $3, 'efectivo', 4, 4.7, -74.0, 2500, 'pendiente',
               'preparado', 'grupal')`,
      [IDS.service, IDS.empA, IDS.boss],
    );
    await dataSource.query(
      `INSERT INTO service_participants
        (service_id, employee_id, role, status, hourly_rate_snapshot,
         billable_hours, confirmed_subtotal)
       VALUES ($1, $2, 'participante', $4, 2500, 3, 7500),
              ($1, $3, 'responsable', $4, 3000, 3, 9000)`,
      [IDS.service, IDS.empA, IDS.empB, estadoParticipante],
    );
  }

  async function filas() {
    return dataSource.query(
      `SELECT billable_hours::float AS horas, confirmed_subtotal::float AS subtotal
         FROM service_participants WHERE service_id = $1
        ORDER BY hourly_rate_snapshot`,
      [IDS.service],
    );
  }

  it.each(['reservada', 'pendiente_pago', 'activa'])(
    'participantes %s de un grupo pendiente quedan en las horas nuevas',
    async (estado) => {
      await montar(estado);

      await grupal.changeDuration(
        IDS.service,
        { durationHours: 5 },
        { id: IDS.admin, rol: 'admin' },
      );

      expect(await filas()).toEqual([
        { horas: 5, subtotal: 12500 },
        { horas: 5, subtotal: 15000 },
      ]);
    },
  );
});

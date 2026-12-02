import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { DisciplineService } from '../src/discipline/discipline.service';

const IDS = {
  boss: '11111111-1111-4111-8111-1111111111f1',
  userEmp: '22222222-2222-4222-8222-2222222222f1',
  userDriver: '22222222-2222-4222-8222-2222222222f2',
  emp: '33333333-3333-4333-8333-3333333333f1',
  driver: '44444444-4444-4444-8444-4444444444f1',
  reciente: '77777777-7777-4777-8777-7777777777f1',
  caducado: '77777777-7777-4777-8777-7777777777f2',
} as const;

/**
 * CHO-16 contra la base: la encuesta del chofer solo ofrece viajes que el
 * backend aceptaria calificar (24 h). El QA vio la tarjeta del viaje del 28-nov
 * con una lista que miraba una semana.
 */
describe('encuesta del chofer: ventana de 24 horas (PostgreSQL)', () => {
  let moduleFixture: TestingModule;
  let app: INestApplication;
  let dataSource: DataSource;
  let discipline: DisciplineService;

  beforeAll(async () => {
    moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    discipline = moduleFixture.get(DisciplineService);
  });

  afterAll(async () => {
    await app.close();
  });

  async function viaje(servicioId: string, horasAtras: number) {
    await dataSource.query(
      `INSERT INTO servicios
        (id, empleada_id, jefe_id, metodo_pago, duracion_pactada_horas,
         ubicacion_cliente_lat, ubicacion_cliente_lng,
         precio_base_hora_pactado, estado, estado_operativo)
       VALUES ($1, $2, $3, 'efectivo', 1, 4.7, -74.0, 2500, 'finalizado',
               'finalizado')`,
      [servicioId, IDS.emp, IDS.boss],
    );
    await dataSource.query(
      `INSERT INTO viajes
        (servicio_id, chofer_id, tipo, zona, tarifa, estado, hora_fin_viaje)
       VALUES ($1, $2, 'ida', 'montecarlo', 100, 'finalizado',
               now() - ($3::int * interval '1 hour'))`,
      [servicioId, IDS.driver, horasAtras],
    );
  }

  it('lista el viaje de hace 2 h y no el de hace 3 dias', async () => {
    await dataSource.query('TRUNCATE TABLE "usuarios", "clientes" CASCADE');
    await dataSource.query(
      `INSERT INTO "usuarios" (id, email, password_hash, rol, nombre, activo)
       VALUES ($1, 'jefe-enc@example.com', 'hash', 'jefe', 'Jefe', true),
              ($2, 'emp-enc@example.com', 'hash', 'empleada', 'Emp', true),
              ($3, 'chofer-enc@example.com', 'hash', 'chofer', 'Chofer', true)`,
      [IDS.boss, IDS.userEmp, IDS.userDriver],
    );
    await dataSource.query(
      `INSERT INTO empleadas
        (id, usuario_id, nombre_real, nombre_artistico, slug_catalogo,
         precio_base_hora, disponible, catalogo_activo, jefe_id)
       VALUES ($1, $2, 'E Real', 'E Art', 'e-enc', 2500, true, true, $3)`,
      [IDS.emp, IDS.userEmp, IDS.boss],
    );
    await dataSource.query(
      `INSERT INTO choferes (id, usuario_id, nombre, telefono)
       VALUES ($1, $2, 'Chofer', '3000000000')`,
      [IDS.driver, IDS.userDriver],
    );
    await viaje(IDS.reciente, 2);
    await viaje(IDS.caducado, 72);

    const lista: Array<{ empleadaNombre: string }> =
      await discipline.listarEmpleadasPorCalificar({
        id: IDS.userDriver,
        rol: 'chofer',
      });

    expect(lista).toHaveLength(1);
    expect(lista[0].empleadaNombre).toBe('E Art');
  });
});

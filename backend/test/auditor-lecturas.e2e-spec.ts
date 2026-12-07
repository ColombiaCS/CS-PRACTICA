import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { DisciplineService } from '../src/discipline/discipline.service';
import { EmployeeReportsService } from '../src/employee-reports/employee-reports.service';
import { Usuarios } from '../src/users/entities/user.entity';

const IDS = {
  admin: '00000000-0000-4000-8000-0000000000a1',
  boss: '11111111-1111-4111-8111-1111111111a1',
  auditor: '11111111-1111-4111-8111-1111111111a2',
  userEmp: '22222222-2222-4222-8222-2222222222a1',
  userChofer: '22222222-2222-4222-8222-2222222222a3',
  emp: '33333333-3333-4333-8333-3333333333a1',
  cliente: '44444444-4444-4444-8444-4444444444a1',
  chofer: '55555555-5555-4555-8555-5555555555a1',
  servicio: '77777777-7777-4777-8777-7777777777a1',
  servicio2: '77777777-7777-4777-8777-7777777777a2',
  viaje: '88888888-8888-4888-8888-8888888888a1',
} as const;

/**
 * Lo que lee el auditor de reportes, disciplina y calificaciones, contra
 * Postgres real: las consultas crudas de calificaciones (nombres por sentido,
 * promedios) y que una lectura suya no escribe (no caduca suspensiones).
 */
describe('lecturas del auditor: reportes, disciplina y calificaciones', () => {
  let moduleFixture: TestingModule;
  let app: INestApplication;
  let dataSource: DataSource;
  let disciplina: DisciplineService;
  let reportes: EmployeeReportsService;
  const auditor = { id: IDS.auditor, rol: 'auditor' } as Usuarios;

  beforeAll(async () => {
    moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    disciplina = moduleFixture.get(DisciplineService);
    reportes = moduleFixture.get(EmployeeReportsService);

    await dataSource.query(
      'TRUNCATE TABLE "usuarios", "clientes", "choferes" CASCADE',
    );
    await dataSource.query(
      `INSERT INTO "usuarios" (id, email, password_hash, rol, nombre, activo)
       VALUES ($1, 'admin-al@example.com', 'hash', 'admin', 'Ana', true),
              ($2, 'jefe-al@example.com', 'hash', 'jefe', 'Beto', true),
              ($3, 'auditor-al@example.com', 'hash', 'auditor', 'Audra', true),
              ($4, 'emp-al@example.com', 'hash', 'empleada', 'A', true),
              ($5, 'chofer-al@example.com', 'hash', 'chofer', 'Gerardo', true)`,
      [IDS.admin, IDS.boss, IDS.auditor, IDS.userEmp, IDS.userChofer],
    );
    await dataSource.query(
      `INSERT INTO "empleadas"
        (id, usuario_id, nombre_real, nombre_artistico, slug_catalogo,
         precio_base_hora, disponible, catalogo_activo, jefe_id)
       VALUES ($1, $2, 'Ana Real', 'Aurora', 'a-al', 2500, true, true, $3)`,
      [IDS.emp, IDS.userEmp, IDS.boss],
    );
    await dataSource.query(
      `INSERT INTO "clientes" (id, nombre, telefono) VALUES ($1, 'Roberto', '4420000000')`,
      [IDS.cliente],
    );
    await dataSource.query(
      `INSERT INTO "choferes" (id, usuario_id, nombre, telefono, disponible)
       VALUES ($1, $2, 'Gerardo', '4421111111', true)`,
      [IDS.chofer, IDS.userChofer],
    );
    await dataSource.query(
      `INSERT INTO "servicios"
        (id, empleada_id, cliente_id, jefe_id, metodo_pago, duracion_pactada_horas,
         ubicacion_cliente_lat, ubicacion_cliente_lng, precio_base_hora_pactado,
         estado, service_type)
       VALUES ($1, $2, $3, $4, 'efectivo', 2, 20.59, -100.39, 2500,
               'finalizado', 'individual')`,
      [IDS.servicio, IDS.emp, IDS.cliente, IDS.boss],
    );

    // Un segundo servicio para la calificacion con apelacion pendiente: el
    // indice unico impide repetir (sentido, servicio, empleada).
    await dataSource.query(
      `INSERT INTO "servicios"
        (id, empleada_id, cliente_id, jefe_id, metodo_pago, duracion_pactada_horas,
         ubicacion_cliente_lat, ubicacion_cliente_lng, precio_base_hora_pactado,
         estado, service_type)
       VALUES ($1, $2, $3, $4, 'efectivo', 2, 20.59, -100.39, 2500,
               'finalizado', 'individual')`,
      [IDS.servicio2, IDS.emp, IDS.cliente, IDS.boss],
    );
    await dataSource.query(
      `INSERT INTO viajes (id, servicio_id, chofer_id, tipo, zona, tarifa, estado,
                           hora_notificacion, hora_fin_viaje)
       VALUES ($1, $2, $3, 'ida', 'domicilio', 300, 'finalizado', now(), now())`,
      [IDS.viaje, IDS.servicio, IDS.chofer],
    );
    await dataSource.query(
      `INSERT INTO interaction_ratings
         (direction, service_id, trip_id, client_id, employee_id, driver_id,
          stars, comment, appeal_status, appeal_reason)
       VALUES
         ('client_to_employee', $1, NULL, $2, $3, NULL, 5, NULL, 'none', NULL),
         ('employee_to_client', $1, NULL, $2, $3, NULL, 4, NULL, 'none', NULL),
         ('driver_to_employee', $1, $6, $2, $3, $4, 3, NULL, 'none', NULL),
         ('employee_to_driver', $1, $6, $2, $3, $4, 2, 'Tarde', 'none', NULL),
         ('client_to_employee', $5, NULL, $2, $3, NULL, 1, 'Mala atencion', 'pending', 'No fue asi')`,
      [
        IDS.servicio,
        IDS.cliente,
        IDS.emp,
        IDS.chofer,
        IDS.servicio2,
        IDS.viaje,
      ],
    );

    await dataSource.query(
      `INSERT INTO conduct_reports
         (direction, reporter_type, reporter_id, subject_type, subject_id,
          service_id, category, description)
       VALUES ('client_to_employee', 'client', $1, 'employee', $2, $3,
               'trato_inadecuado', 'Trato grosero')`,
      [IDS.cliente, IDS.emp, IDS.servicio],
    );
    await dataSource.query(
      `INSERT INTO disciplinary_sanctions
         (subject_type, subject_id, type, status, reason, created_by_user_id,
          starts_at, ends_at)
       VALUES ('employee', $1, 'suspension', 'active', 'Prueba', $2,
               now() - interval '3 days', now() - interval '1 day')`,
      [IDS.emp, IDS.admin],
    );
    await dataSource.query(
      `INSERT INTO employee_reports
         (service_id, employee_id, boss_id, origin, client_id, reporter_key,
          category, description)
       VALUES ($1, $2, $3, 'cliente', $4, $5, 'cobro', 'Cobro de mas')`,
      [IDS.servicio, IDS.emp, IDS.boss, IDS.cliente, `cliente:${IDS.cliente}`],
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it('lista las calificaciones de los cuatro sentidos con quien califica y quien recibe', async () => {
    const { items, total } = await disciplina.listRatings({});
    expect(total).toBe(items.length);
    const porSentido = Object.fromEntries(
      items
        .filter((fila: Record<string, string>) => fila.appealStatus === 'none')
        .map((fila: Record<string, string>) => [fila.direction, fila]),
    );
    expect(porSentido.client_to_employee).toMatchObject({
      calificador: 'Roberto',
      calificado: 'Aurora',
      calificadoTipo: 'employee',
      serviceId: IDS.servicio,
    });
    expect(porSentido.employee_to_client).toMatchObject({
      calificador: 'Aurora',
      calificado: 'Roberto',
      calificadoTipo: 'client',
    });
    expect(porSentido.driver_to_employee).toMatchObject({
      calificador: 'Gerardo',
      calificado: 'Aurora',
    });
    expect(porSentido.employee_to_driver).toMatchObject({
      calificador: 'Aurora',
      calificado: 'Gerardo',
      calificadoTipo: 'driver',
    });
  });

  it('filtra por sentido, por persona y por estrellas', async () => {
    const delChofer = await disciplina.listRatings({
      direction: 'employee_to_driver',
    });
    expect(delChofer.items).toHaveLength(1);
    const bajas = await disciplina.listRatings({ maxStars: 2 });
    expect(
      bajas.items.every((fila: { stars: number }) => fila.stars <= 2),
    ).toBe(true);
    const deLaModelo = await disciplina.listRatings({ personId: IDS.emp });
    expect(deLaModelo.total).toBe(5);
    const apeladas = await disciplina.listRatings({ appealStatus: 'any' });
    expect(apeladas.items).toHaveLength(1);
    expect(apeladas.items[0]).toMatchObject({ appealStatus: 'pending' });
  });

  it('el promedio por persona cuenta como el expediente', async () => {
    const filas = await disciplina.ratingsOverview();
    const modelaDelCliente = filas.find(
      (fila: Record<string, string>) =>
        fila.direction === 'client_to_employee' && fila.subjectId === IDS.emp,
    );
    expect(modelaDelCliente).toMatchObject({
      nombre: 'Aurora',
      subjectType: 'employee',
    });
    const dosier = await disciplina.getDossier(auditor, 'employee', IDS.emp);
    const delExpediente = dosier.ratings.find(
      (fila: { direction: string }) => fila.direction === 'client_to_employee',
    );
    expect(Number(modelaDelCliente.average)).toBe(
      Number(delExpediente?.average),
    );
    expect(dosier.subjectName).toBe('Aurora');
    // La apelacion pendiente (1 estrella) no pesa en el promedio y se cuenta aparte.
    expect(Number(modelaDelCliente.average)).toBe(5);
    expect(modelaDelCliente.pendingAppeals).toBe(1);
  });

  it('los reportes de conducta llegan con los nombres resueltos', async () => {
    const lista = (await disciplina.listReports(auditor, {})) as Array<
      Record<string, unknown>
    >;
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({
      reporterName: 'Roberto',
      subjectName: 'Aurora',
    });
  });

  it('leer sanciones no caduca la suspension en la base', async () => {
    const lista = (await disciplina.listSanctions(
      auditor,
    )) as unknown as Array<{
      status: string;
      subjectName: string;
    }>;
    expect(lista[0]).toMatchObject({
      status: 'expired',
      subjectName: 'Aurora',
    });
    const [fila] = await dataSource.query(
      `SELECT status FROM disciplinary_sanctions WHERE subject_id = $1`,
      [IDS.emp],
    );
    expect(fila.status).toBe('active');
  });

  it('el caso del servicio no lleva el correo del jefe', async () => {
    const caso = await disciplina.getCaso(IDS.servicio, auditor);
    expect(caso.servicio.jefeEmail).toBeNull();
    expect(caso.servicio.empleadaNombre).toBe('Aurora');
    expect(caso.reports).toHaveLength(1);
    expect(caso.ratings).toHaveLength(4);
  });

  it('los reportes de modelos se leen completos pero sin datos de contacto', async () => {
    const pagina = await reportes.findAll(
      { page: 1, limit: 20 } as never,
      auditor,
    );
    expect(pagina.total).toBe(1);
    const detalle = await reportes.findOne(pagina.items[0].id, auditor);
    const texto = JSON.stringify([pagina, detalle]);
    expect(texto).toContain('Roberto');
    expect(texto).toContain('Aurora');
    for (const privado of [
      '4420000000',
      '@example.com',
      'Ana Real',
      'ubicacionClienteLat',
    ]) {
      expect(texto).not.toContain(privado);
    }
    const resumen = await reportes.dashboardSummary(auditor);
    expect(resumen.newCases).toBe(1);
  });
});

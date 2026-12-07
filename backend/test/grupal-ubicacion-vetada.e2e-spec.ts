import { ConflictException, INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { GroupServicesService } from '../src/group-services/group-services.service';

const IDS = {
  boss: '11111111-1111-4111-8111-1111111111d1',
  userA: '22222222-2222-4222-8222-2222222222d1',
  userB: '22222222-2222-4222-8222-2222222222d2',
  empA: '33333333-3333-4333-8333-3333333333d1',
  empB: '33333333-3333-4333-8333-3333333333d2',
  cliente: '44444444-4444-4444-8444-4444444444d1',
  vetado: '99999999-9999-4999-8999-9999999999d1',
  request: '55555555-5555-4555-8555-5555555555d1',
  userC: '22222222-2222-4222-8222-2222222222d3',
  userD: '22222222-2222-4222-8222-2222222222d4',
  empC: '33333333-3333-4333-8333-3333333333d3',
  empD: '33333333-3333-4333-8333-3333333333d4',
  requestTransferencia: '55555555-5555-4555-8555-5555555555d2',
  comprobante: '66666666-6666-4666-8666-6666666666d1',
} as const;

// 0.0009 grados de latitud son unos 100 m.
const CIEN_M = 0.0009;

/**
 * Un grupo con el pin junto a un lugar vetado ya no se rechaza: queda pendiente
 * y no arranca hasta que el jefe aprueba la ubicacion, como un individual.
 */
describe('servicio grupal junto a un lugar vetado', () => {
  let moduleFixture: TestingModule;
  let app: INestApplication;
  let dataSource: DataSource;
  let grupal: GroupServicesService;
  const jefe = { id: IDS.boss, rol: 'jefe' } as never;

  beforeAll(async () => {
    moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    grupal = moduleFixture.get(GroupServicesService);

    await dataSource.query(
      'TRUNCATE TABLE "usuarios", "clientes", "preset_service_locations" CASCADE',
    );
    await dataSource.query(
      `INSERT INTO "usuarios" (id, email, password_hash, rol, nombre, activo)
       VALUES ($1, 'jefe-gv@example.com', 'hash', 'jefe', 'Jefe', true),
              ($2, 'a-gv@example.com', 'hash', 'empleada', 'A', true),
              ($3, 'b-gv@example.com', 'hash', 'empleada', 'B', true),
              ($4, 'c-gv@example.com', 'hash', 'empleada', 'C', true),
              ($5, 'd-gv@example.com', 'hash', 'empleada', 'D', true)`,
      [IDS.boss, IDS.userA, IDS.userB, IDS.userC, IDS.userD],
    );
    await dataSource.query(
      `INSERT INTO "empleadas"
        (id, usuario_id, nombre_real, nombre_artistico, slug_catalogo,
         precio_base_hora, disponible, catalogo_activo, jefe_id)
       VALUES ($1, $3, 'A Real', 'A Art', 'a-gv', 2500, true, true, $5),
              ($2, $4, 'B Real', 'B Art', 'b-gv', 3000, true, true, $5),
              ($6, $8, 'C Real', 'C Art', 'c-gv', 2500, true, true, $5),
              ($7, $9, 'D Real', 'D Art', 'd-gv', 3000, true, true, $5)`,
      [
        IDS.empA,
        IDS.empB,
        IDS.userA,
        IDS.userB,
        IDS.boss,
        IDS.empC,
        IDS.empD,
        IDS.userC,
        IDS.userD,
      ],
    );
    await dataSource.query(
      `INSERT INTO "clientes" (id, nombre) VALUES ($1, 'Cliente GV')`,
      [IDS.cliente],
    );
    await dataSource.query(
      `INSERT INTO "transport_settings" (id, external_location_fee)
       VALUES (1, 150)
       ON CONFLICT (id) DO UPDATE SET external_location_fee = 150`,
    );
    await dataSource.query(
      `INSERT INTO "preset_service_locations"
        (id, name, address, latitude, longitude, transport_charge, radius_m,
         active, vetoed)
       VALUES ($1, 'Motel Vetado', 'Av. 3', 20.6500, -100.4500, 700, 200, true, true)`,
      [IDS.vetado],
    );
    await dataSource.query(
      `INSERT INTO "group_service_requests"
        (id, client_id, boss_id, status, duration_hours, payment_method,
         location_lat, location_lng)
       VALUES ($1, $2, $3, 'esperando_jefe', 2, 'efectivo', $4, -100.45)`,
      [IDS.request, IDS.cliente, IDS.boss, 20.65 + CIEN_M],
    );
    await dataSource.query(
      `INSERT INTO "group_service_request_selections"
        (request_id, employee_id, status, selected_by, hourly_rate_snapshot,
         expires_at)
       VALUES ($1, $2, 'reservada', 'jefe', 2500, now() + interval '1 hour'),
              ($1, $3, 'reservada', 'jefe', 3000, now() + interval '1 hour')`,
      [IDS.request, IDS.empA, IDS.empB],
    );
    await dataSource.query(
      `INSERT INTO "group_service_requests"
        (id, client_id, boss_id, status, duration_hours, payment_method,
         location_lat, location_lng)
       VALUES ($1, $2, $3, 'esperando_jefe', 2, 'transferencia', $4, -100.45)`,
      [IDS.requestTransferencia, IDS.cliente, IDS.boss, 20.65 + CIEN_M],
    );
    await dataSource.query(
      `INSERT INTO "group_service_request_selections"
        (request_id, employee_id, status, selected_by, hourly_rate_snapshot,
         expires_at)
       VALUES ($1, $2, 'reservada', 'jefe', 2500, now() + interval '1 hour'),
              ($1, $3, 'reservada', 'jefe', 3000, now() + interval '1 hour')`,
      [IDS.requestTransferencia, IDS.empC, IDS.empD],
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it('se arma pendiente con la advertencia, cobra la tarifa externa y solo arranca con la aprobacion', async () => {
    const cotizado = await grupal.confirmQuote(
      IDS.request,
      {
        responsibleEmployeeId: IDS.empA,
        transportUnits: [
          {
            unitNumber: 1,
            direction: 'ida',
            provider: 'uber',
            employeeIds: [IDS.empA, IDS.empB],
          },
        ],
      },
      jefe,
    );
    const serviceId = (cotizado as { id: string }).id;
    const leer = () =>
      dataSource.query(
        `SELECT estado, cerca_de_vetado_id, cerca_de_vetado_nombre,
                cerca_de_vetado_aprobado_at, cerca_de_vetado_aprobado_por,
                customer_transport_charge
           FROM servicios WHERE id = $1`,
        [serviceId],
      );

    const [pendiente] = await leer();
    expect(pendiente).toMatchObject({
      estado: 'pendiente',
      cerca_de_vetado_id: IDS.vetado,
      cerca_de_vetado_nombre: 'Motel Vetado',
      cerca_de_vetado_aprobado_at: null,
    });
    // Un vehiculo: la tarifa externa normal, no los 700 del vetado.
    expect(Number(pendiente.customer_transport_charge)).toBe(150);

    await expect(grupal.start(serviceId, jefe)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect((await leer())[0].estado).toBe('pendiente');

    await grupal.start(serviceId, jefe, true);
    const [aprobado] = await leer();
    expect(aprobado.estado).toBe('en_curso');
    expect(aprobado.cerca_de_vetado_aprobado_at).not.toBeNull();
    expect(aprobado.cerca_de_vetado_aprobado_por).toBe(IDS.boss);
    expect(Number(aprobado.customer_transport_charge)).toBe(150);
  });

  it('un grupo por transferencia no cobra hasta aprobar la ubicacion, que funciona con saldo pendiente', async () => {
    const cotizado = await grupal.confirmQuote(
      IDS.requestTransferencia,
      {
        responsibleEmployeeId: IDS.empC,
        transportUnits: [
          {
            unitNumber: 1,
            direction: 'ida',
            provider: 'uber',
            employeeIds: [IDS.empC, IDS.empD],
          },
        ],
      },
      jefe,
    );
    const serviceId = (cotizado as { id: string }).id;
    const [{ pending_balance: saldo }] = await dataSource.query(
      `SELECT pending_balance FROM servicios WHERE id = $1`,
      [serviceId],
    );
    expect(Number(saldo)).toBeGreaterThan(0);

    // Un comprobante con CEP ya confirmado: aun asi no se puede aplicar.
    await dataSource.query(
      `INSERT INTO "payment_receipt_validations"
        (id, servicio_id, monto, estado, es_comprobante, tipo_cobro,
         pago_confirmado_at, pago_confirmacion_fuente, id_spei)
       VALUES ($1, $2, $3, 'APROBADO', true, 'grupal', now(), 'cep', 'spei-gv-1')`,
      [IDS.comprobante, serviceId, Number(saldo)],
    );
    await expect(
      grupal.registerPayment(
        serviceId,
        { amount: Number(saldo), receiptValidationId: IDS.comprobante },
        jefe,
      ),
    ).rejects.toThrow(/pendiente de aprobación/);

    // Aprobar la ubicacion con saldo pendiente no arranca el servicio.
    await grupal.aprobarUbicacion(serviceId, jefe);
    const [aprobado] = await dataSource.query(
      `SELECT estado, cerca_de_vetado_aprobado_at, cerca_de_vetado_aprobado_por
         FROM servicios WHERE id = $1`,
      [serviceId],
    );
    expect(aprobado.estado).toBe('pendiente');
    expect(aprobado.cerca_de_vetado_aprobado_at).not.toBeNull();
    expect(aprobado.cerca_de_vetado_aprobado_por).toBe(IDS.boss);
    await expect(
      grupal.aprobarUbicacion(serviceId, jefe),
    ).rejects.toBeInstanceOf(ConflictException);

    // Sin pagar, iniciar sigue bloqueado por el saldo.
    await expect(grupal.start(serviceId, jefe)).rejects.toThrow(
      /saldo pendiente/,
    );

    await grupal.registerPayment(
      serviceId,
      { amount: Number(saldo), receiptValidationId: IDS.comprobante },
      jefe,
    );
    await grupal.start(serviceId, jefe);
    const [enCurso] = await dataSource.query(
      `SELECT estado, pending_balance FROM servicios WHERE id = $1`,
      [serviceId],
    );
    expect(enCurso.estado).toBe('en_curso');
    expect(Number(enCurso.pending_balance)).toBe(0);
  });
});

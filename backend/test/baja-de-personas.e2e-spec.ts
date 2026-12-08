import { INestApplication, ConflictException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import {
  condicionModeloVisible,
  joinUsuarioDeModelo,
} from '../src/employees/modelo-visible';
import { StaffDepartureService } from '../src/staff-departure/staff-departure.service';

const ID = (n: number) =>
  `${String(n).padStart(8, '0')}-0000-4000-8000-0000000000d1`;

const IDS = {
  admin: ID(1),
  clientUser: ID(2),
  client: ID(3),
  // Modelo sin historial.
  libreUser: ID(10),
  libre: ID(11),
  // Modelo con servicio finalizado y corte semanal.
  conHistorialUser: ID(20),
  conHistorial: ID(21),
  servicioFinal: ID(22),
  // Modelo con servicio abierto.
  vivaUser: ID(30),
  viva: ID(31),
  servicioVivo: ID(32),
  // Modelo cuya unica huella es una sancion (sin clave foranea).
  sancionadaUser: ID(40),
  sancionada: ID(41),
  // Choferes.
  choferLibreUser: ID(50),
  choferLibre: ID(51),
  choferConViajeUser: ID(60),
  choferConViaje: ID(61),
  viaje: ID(62),
  // Jefe con servicios.
  jefeUser: ID(70),
} as const;

const MOTIVO = 'Baja de prueba contra la base real';

/**
 * Borrar o dar de baja contra el esquema migrado de verdad: quien no dejó
 * rastro se borra; quien lo dejó queda desactivado con su historial y su
 * dinero intactos, y quien tiene trabajo abierto no se toca.
 */
describe('baja de personas (PostgreSQL)', () => {
  let moduleFixture: TestingModule;
  let app: INestApplication;
  let dataSource: DataSource;
  let salida: StaffDepartureService;

  beforeAll(async () => {
    moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    salida = moduleFixture.get(StaffDepartureService, { strict: false });
  });

  afterAll(async () => {
    await app.close();
  });

  async function insertarModelo(
    usuario: string,
    empleada: string,
    slug: string,
  ) {
    await dataSource.query(
      `INSERT INTO "usuarios" (id, email, password_hash, rol, nombre, activo)
       VALUES ($1, $2, 'hash', 'empleada', $3, true)`,
      [usuario, `${slug}@example.com`, slug],
    );
    await dataSource.query(
      `INSERT INTO "empleadas"
        (id, usuario_id, nombre_real, nombre_artistico, slug_catalogo,
         precio_base_hora, disponible, catalogo_activo, jefe_id)
       VALUES ($1, $2, $3, $3, $3, 2500, true, true, $4)`,
      [empleada, usuario, slug, IDS.admin],
    );
  }

  async function insertarServicio(
    id: string,
    empleada: string,
    estado: 'finalizado' | 'en_curso',
    jefe: string = IDS.admin,
  ) {
    await dataSource.query(
      `INSERT INTO "servicios"
        (id, empleada_id, cliente_id, jefe_id, metodo_pago,
         duracion_pactada_horas, ubicacion_cliente_lat,
         ubicacion_cliente_lng, precio_base_hora_pactado, estado,
         estado_operativo, hora_inicio_servicio, hora_fin_servicio,
         duracion_final_horas, location_name_snapshot,
         location_address_snapshot)
       VALUES ($1, $2, $3, $4, 'efectivo', 2, 20.59, -100.39, 1000,
               $5, $6, '2026-12-01T16:00:00Z', '2026-12-01T18:00:00Z', 2,
               'Lugar E2E', 'Direccion E2E')`,
      [id, empleada, IDS.client, jefe, estado, estado],
    );
  }

  beforeEach(async () => {
    await dataSource.query('TRUNCATE TABLE "usuarios", "clientes" CASCADE');
    await dataSource.query('TRUNCATE TABLE "bajas_de_personas"');
    await dataSource.query(
      `INSERT INTO "usuarios" (id, email, password_hash, rol, nombre, activo)
       VALUES ($1, 'admin-baja@example.com', 'hash', 'admin', 'Admin', true),
              ($2, 'cli-baja@example.com', 'hash', 'cliente', 'Cli', true)`,
      [IDS.admin, IDS.clientUser],
    );
    await dataSource.query(
      `INSERT INTO "clientes" (id, usuario_id, nombre, acceso_estado) VALUES ($1, $2, 'Cli', 'concedido')`,
      [IDS.client, IDS.clientUser],
    );
  });

  it('borra de verdad a una modelo sin historial, con sus fotos y sesiones', async () => {
    await insertarModelo(IDS.libreUser, IDS.libre, 'libre');
    await dataSource.query(
      `INSERT INTO empleada_fotos (empleada_id, url, orden)
       VALUES ($1, 'https://r2.example/foto.jpg', 0)`,
      [IDS.libre],
    );
    await dataSource.query(
      `INSERT INTO auth_sessions
         (user_id, family_id, device_id, refresh_token_hash, expires_at)
       VALUES ($1, $2, 'dev', $3, now() + interval '1 day')`,
      [IDS.libreUser, ID(99), 'a'.repeat(64)],
    );

    const resultado = await salida.eliminarOBaja(
      'empleada',
      IDS.libre,
      MOTIVO,
      IDS.admin,
    );

    expect(resultado.resultado).toBe('eliminado');
    const restantes = await dataSource.query(
      `SELECT (SELECT count(*) FROM usuarios WHERE id = $1)::int AS u,
              (SELECT count(*) FROM empleadas WHERE id = $2)::int AS e,
              (SELECT count(*) FROM empleada_fotos WHERE empleada_id = $2)::int AS f,
              (SELECT count(*) FROM auth_sessions WHERE user_id = $1)::int AS s`,
      [IDS.libreUser, IDS.libre],
    );
    expect(restantes[0]).toEqual({ u: 0, e: 0, f: 0, s: 0 });
    const bitacora = await dataSource.query(
      `SELECT accion, motivo, actor_user_id FROM bajas_de_personas
        WHERE persona_id = $1`,
      [IDS.libre],
    );
    expect(bitacora).toEqual([
      { accion: 'eliminado', motivo: MOTIVO, actor_user_id: IDS.admin },
    ]);
  });

  it('da de baja a una modelo con historial y conserva servicios y cortes', async () => {
    await insertarModelo(IDS.conHistorialUser, IDS.conHistorial, 'historial');
    await insertarServicio(IDS.servicioFinal, IDS.conHistorial, 'finalizado');
    await dataSource.query(
      `INSERT INTO employee_weekly_settlements
        (employee_id, week_start, week_end, gross_employee_pay, cash_offset,
         net_employee_pay, remaining_cash_debt, debt_offset, confirmed_by_user_id)
       VALUES ($1, '2026-11-23', '2026-11-29', 22190, 0, 22190, 0, 0, $2)`,
      [IDS.conHistorial, IDS.admin],
    );
    await dataSource.query(
      `INSERT INTO auth_sessions
         (user_id, family_id, device_id, refresh_token_hash, expires_at)
       VALUES ($1, $2, 'dev', $3, now() + interval '1 day')`,
      [IDS.conHistorialUser, ID(98), 'b'.repeat(64)],
    );

    const resultado = await salida.eliminarOBaja(
      'empleada',
      IDS.conHistorial,
      MOTIVO,
      IDS.admin,
    );

    expect(resultado.resultado).toBe('baja');
    expect(resultado.historial).toEqual(
      expect.arrayContaining(['servicios', 'cortes semanales']),
    );
    expect(resultado.mensaje).not.toMatch(/foreign|clave for/i);

    const [usuario] = await dataSource.query(
      `SELECT activo, disponible, en_jornada, dado_de_baja_at, dado_de_baja_motivo
         FROM usuarios WHERE id = $1`,
      [IDS.conHistorialUser],
    );
    expect(usuario).toMatchObject({
      activo: false,
      disponible: false,
      en_jornada: false,
      dado_de_baja_motivo: MOTIVO,
    });
    expect(usuario.dado_de_baja_at).toBeInstanceOf(Date);

    const [conservado] = await dataSource.query(
      `SELECT (SELECT count(*) FROM servicios WHERE id = $1)::int AS servicios,
              (SELECT net_employee_pay::float FROM employee_weekly_settlements
                WHERE employee_id = $2) AS neto,
              (SELECT count(*) FROM auth_sessions
                WHERE user_id = $3 AND revoked_at IS NULL)::int AS sesiones`,
      [IDS.servicioFinal, IDS.conHistorial, IDS.conHistorialUser],
    );
    expect(conservado).toEqual({ servicios: 1, neto: 22190, sesiones: 0 });

    // Fuera del catalogo publico por el mismo criterio que usa el chat y el feed.
    const [visibles] = await dataSource.query(
      `SELECT count(*)::int AS n FROM empleadas e ${joinUsuarioDeModelo()}
        WHERE e.id = $1 AND ${condicionModeloVisible()}`,
      [IDS.conHistorial],
    );
    expect(visibles.n).toBe(0);
  });

  it('reactivar devuelve la cuenta sin tocar el historial', async () => {
    await insertarModelo(IDS.conHistorialUser, IDS.conHistorial, 'historial');
    await insertarServicio(IDS.servicioFinal, IDS.conHistorial, 'finalizado');
    await salida.eliminarOBaja('empleada', IDS.conHistorial, MOTIVO, IDS.admin);

    const resultado = await salida.reactivar(
      'empleada',
      IDS.conHistorial,
      'Regresó a trabajar con la agencia',
      IDS.admin,
    );

    expect(resultado.resultado).toBe('reactivada');
    const [usuario] = await dataSource.query(
      `SELECT activo, dado_de_baja_at, dado_de_baja_motivo FROM usuarios WHERE id = $1`,
      [IDS.conHistorialUser],
    );
    expect(usuario).toEqual({
      activo: true,
      dado_de_baja_at: null,
      dado_de_baja_motivo: null,
    });
    const acciones = await dataSource.query(
      `SELECT accion FROM bajas_de_personas WHERE persona_id = $1
        ORDER BY registrado_at`,
      [IDS.conHistorial],
    );
    expect(acciones.map((a: { accion: string }) => a.accion)).toEqual([
      'baja',
      'reactivacion',
    ]);
    await expect(
      salida.reactivar('empleada', IDS.conHistorial, MOTIVO, IDS.admin),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('con un servicio abierto responde 409 y no cambia nada', async () => {
    await insertarModelo(IDS.vivaUser, IDS.viva, 'viva');
    await insertarServicio(IDS.servicioVivo, IDS.viva, 'en_curso');

    await expect(
      salida.eliminarOBaja('empleada', IDS.viva, MOTIVO, IDS.admin),
    ).rejects.toThrow(/1 servicio abierto/);

    const [usuario] = await dataSource.query(
      `SELECT activo, dado_de_baja_at FROM usuarios WHERE id = $1`,
      [IDS.vivaUser],
    );
    expect(usuario).toEqual({ activo: true, dado_de_baja_at: null });
  });

  it('una sancion sin clave foranea también cuenta como historial', async () => {
    await insertarModelo(IDS.sancionadaUser, IDS.sancionada, 'sancionada');
    await dataSource.query(
      `INSERT INTO disciplinary_sanctions
         (subject_type, subject_id, type, status, reason, created_by_user_id,
          starts_at, ends_at)
       VALUES ('employee', $1, 'suspension', 'active', 'Prueba', $2,
               now() - interval '3 days', now() - interval '1 day')`,
      [IDS.sancionada, IDS.admin],
    );

    const resultado = await salida.eliminarOBaja(
      'empleada',
      IDS.sancionada,
      MOTIVO,
      IDS.admin,
    );

    expect(resultado.resultado).toBe('baja');
    expect(resultado.historial).toContain('sanciones');
  });

  it('un chofer sin historial se borra y uno con viajes pasa a baja', async () => {
    await dataSource.query(
      `INSERT INTO "usuarios" (id, email, password_hash, rol, nombre, activo)
       VALUES ($1, 'chofer-libre@example.com', 'hash', 'chofer', 'Libre', true),
              ($2, 'chofer-viaje@example.com', 'hash', 'chofer', 'Viaje', true)`,
      [IDS.choferLibreUser, IDS.choferConViajeUser],
    );
    await dataSource.query(
      `INSERT INTO "choferes" (id, usuario_id, nombre, telefono, disponible)
       VALUES ($1, $2, 'Libre', '4421111111', true),
              ($3, $4, 'Viaje', '4422222222', true)`,
      [
        IDS.choferLibre,
        IDS.choferLibreUser,
        IDS.choferConViaje,
        IDS.choferConViajeUser,
      ],
    );
    await insertarModelo(IDS.vivaUser, IDS.viva, 'para-viaje');
    await insertarServicio(IDS.servicioFinal, IDS.viva, 'finalizado');
    await dataSource.query(
      `INSERT INTO viajes (id, servicio_id, chofer_id, tipo, zona, tarifa, estado)
       VALUES ($1, $2, $3, 'ida', 'montecarlo', 100, 'finalizado')`,
      [IDS.viaje, IDS.servicioFinal, IDS.choferConViaje],
    );

    const libre = await salida.eliminarOBaja(
      'chofer',
      IDS.choferLibre,
      MOTIVO,
      IDS.admin,
    );
    const conViaje = await salida.eliminarOBaja(
      'chofer',
      IDS.choferConViaje,
      MOTIVO,
      IDS.admin,
    );

    expect(libre.resultado).toBe('eliminado');
    expect(conViaje.resultado).toBe('baja');
    expect(conViaje.historial).toContain('viajes');
    const [viaje] = await dataSource.query(
      `SELECT count(*)::int AS n FROM viajes WHERE id = $1`,
      [IDS.viaje],
    );
    expect(viaje.n).toBe(1);
  });

  it('un chofer con un viaje en camino responde 409', async () => {
    await dataSource.query(
      `INSERT INTO "usuarios" (id, email, password_hash, rol, nombre, activo)
       VALUES ($1, 'chofer-camino@example.com', 'hash', 'chofer', 'Camino', true)`,
      [IDS.choferConViajeUser],
    );
    await dataSource.query(
      `INSERT INTO "choferes" (id, usuario_id, nombre, telefono, disponible)
       VALUES ($1, $2, 'Camino', '4422222222', true)`,
      [IDS.choferConViaje, IDS.choferConViajeUser],
    );
    await insertarModelo(IDS.vivaUser, IDS.viva, 'para-camino');
    await insertarServicio(IDS.servicioVivo, IDS.viva, 'en_curso');
    await dataSource.query(
      `INSERT INTO viajes (id, servicio_id, chofer_id, tipo, zona, tarifa, estado)
       VALUES ($1, $2, $3, 'ida', 'montecarlo', 100, 'en_camino')`,
      [IDS.viaje, IDS.servicioVivo, IDS.choferConViaje],
    );

    await expect(
      salida.eliminarOBaja('chofer', IDS.choferConViaje, MOTIVO, IDS.admin),
    ).rejects.toThrow(/1 viaje activo/);
  });

  it('un jefe con servicios pasa a baja por la ruta de usuarios', async () => {
    await dataSource.query(
      `INSERT INTO "usuarios" (id, email, password_hash, rol, nombre, activo)
       VALUES ($1, 'jefe-baja@example.com', 'hash', 'jefe', 'Jefe', true)`,
      [IDS.jefeUser],
    );
    await insertarModelo(IDS.libreUser, IDS.libre, 'de-jefe');
    await insertarServicio(
      IDS.servicioFinal,
      IDS.libre,
      'finalizado',
      IDS.jefeUser,
    );

    const resultado = await salida.eliminarOBaja(
      'usuario',
      IDS.jefeUser,
      MOTIVO,
      IDS.admin,
    );

    expect(resultado.resultado).toBe('baja');
    const [jefe] = await dataSource.query(
      `SELECT activo FROM usuarios WHERE id = $1`,
      [IDS.jefeUser],
    );
    expect(jefe.activo).toBe(false);
  });

  it('un jefe sin historial se borra y sus modelos quedan sin jefe', async () => {
    await dataSource.query(
      `INSERT INTO "usuarios" (id, email, password_hash, rol, nombre, activo)
       VALUES ($1, 'jefe-libre@example.com', 'hash', 'jefe', 'Jefe', true)`,
      [IDS.jefeUser],
    );
    await insertarModelo(IDS.libreUser, IDS.libre, 'huerfana');
    await dataSource.query(`UPDATE empleadas SET jefe_id = $1 WHERE id = $2`, [
      IDS.jefeUser,
      IDS.libre,
    ]);

    const resultado = await salida.eliminarOBaja(
      'usuario',
      IDS.jefeUser,
      MOTIVO,
      IDS.admin,
    );

    expect(resultado.resultado).toBe('eliminado');
    const [modelo] = await dataSource.query(
      `SELECT jefe_id FROM empleadas WHERE id = $1`,
      [IDS.libre],
    );
    expect(modelo.jefe_id).toBeNull();
  });
});

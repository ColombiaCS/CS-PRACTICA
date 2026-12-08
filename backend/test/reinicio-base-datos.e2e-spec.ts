import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { EmployeesService } from '../src/employees/employees.service';
import { ServicesService } from '../src/services/services.service';
import { limpiar, sembrar } from '../src/scripts/sembrar-datos-demo';

/**
 * Reinicio de la base contra PostgreSQL real. Siembra una operacion completa
 * (la demo, que escribe en decenas de tablas) mas cuentas de cliente, sesiones,
 * configuracion y tablas ficticias con ciclos de llaves, y corre el script
 * compilado como proceso aparte, igual que se correra en el contenedor.
 *
 * Lo que no se prueba aqui: un servidor remoto de verdad (el host de la prueba
 * es local) ni la restauracion de un pg_dump; eso es del procedimiento manual.
 */

const DEMO = (n: number): string =>
  `deadbeef-0000-4000-8000-${String(n).padStart(12, '0')}`;

const IDS = {
  adminDemo: DEMO(1),
  jefeDemo: DEMO(2),
  auditorDemo: DEMO(9),
  clienteUno: DEMO(40),
  clienteDos: DEMO(41),
  clienteSinCuenta: DEMO(42),
  admin2: 'a0a0a0a0-0000-4000-8000-0000000000a2',
  auditor2: 'a0a0a0a0-0000-4000-8000-0000000000b2',
  usuarioClienteUno: 'c0c0c0c0-0000-4000-8000-0000000000c1',
  usuarioClienteDos: 'c0c0c0c0-0000-4000-8000-0000000000c2',
  jefeNuevo: '11111111-1111-4111-8111-1111111111f1',
} as const;

const KEPT_USERS = [
  IDS.adminDemo,
  IDS.auditorDemo,
  IDS.admin2,
  IDS.auditor2,
  IDS.usuarioClienteUno,
  IDS.usuarioClienteDos,
].sort();

const CONFIG_CONSERVADA = [
  'preset_service_locations',
  'zonas_tarifa',
  'transport_settings',
  'authorized_bank_accounts',
  'employee_regulations',
  'regulation_questions',
  'regulation_options',
  'screening_questions',
  'liquidation_settings',
  'loyalty_tiers',
];

const FRASE = 'REINICIAR PRODUCCION';

interface Resultado {
  status: number | null;
  stdout: string;
  stderr: string;
}

describe('reinicio de la base de datos (PostgreSQL)', () => {
  let moduleFixture: TestingModule;
  let app: INestApplication;
  let ds: DataSource;
  let base: string;

  const correr = (
    args: string[],
    env: Record<string, string> = {},
  ): Resultado => {
    const r = spawnSync(
      process.execPath,
      [join(process.cwd(), 'dist/scripts/reiniciar-base-datos.js'), ...args],
      {
        cwd: process.cwd(),
        encoding: 'utf8',
        env: { ...process.env, ...env },
      },
    );
    return { status: r.status, stdout: r.stdout, stderr: r.stderr };
  };

  const completos = (): string[] => [
    '--confirmar',
    '--en-produccion',
    '--respaldo-hecho',
    `--base=${base}`,
    `--frase=${FRASE}`,
  ];

  const tablas = async (): Promise<string[]> =>
    (
      await ds.query(
        `SELECT relname::text AS t FROM pg_class
          WHERE relnamespace = 'public'::regnamespace AND relkind = 'r'
          ORDER BY 1`,
      )
    ).map((f: { t: string }) => f.t);

  /** Cuenta y huella de contenido de cada tabla de la base. */
  const instantanea = async (): Promise<
    Record<string, { n: number; huella: string }>
  > => {
    const salida: Record<string, { n: number; huella: string }> = {};
    for (const t of await tablas()) {
      const [f] = await ds.query(
        `SELECT count(*)::int AS n,
                md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS huella
           FROM "${t}" x`,
      );
      salida[t] = { n: f.n, huella: f.huella };
    }
    return salida;
  };

  const contar = async (tabla: string): Promise<number> =>
    (await ds.query(`SELECT count(*)::int AS n FROM "${tabla}"`))[0].n;

  beforeAll(async () => {
    // Conexion propia y sin la aplicacion: con Nest arrancado, sus ciclos en
    // segundo plano escriben en la base mientras se comparan instantaneas.
    ds = new DataSource({
      type: 'postgres',
      host: process.env.DATABASE_HOST,
      port: Number(process.env.DATABASE_PORT),
      username: process.env.DATABASE_USER,
      password: process.env.DATABASE_PASSWORD,
      database: process.env.DATABASE_NAME,
      synchronize: false,
    });
    await ds.initialize();
    base = String(ds.options.database);

    await ds.query(
      `TRUNCATE TABLE "usuarios", "clientes", "preset_service_locations",
         "authorized_bank_accounts", "loyalty_tiers", "zonas_tarifa",
         "screening_questions", "employee_regulations" CASCADE`,
    );

    // Operacion completa de la demo: decenas de tablas con datos.
    const qr = ds.createQueryRunner();
    await qr.connect();
    await qr.startTransaction();
    try {
      await limpiar(qr);
      await sembrar(qr);
      await qr.commitTransaction();
    } catch (error) {
      await qr.rollbackTransaction();
      throw error;
    } finally {
      await qr.release();
    }

    // Cuentas que se conservan: otro admin, otro auditor y dos clientes con
    // usuario de acceso. El tercer cliente de la demo se queda sin cuenta.
    await ds.query(
      `INSERT INTO "usuarios" (id, email, password_hash, rol, nombre, activo)
       VALUES ($1, 'admin2@example.com', 'hash', 'admin', 'Admin Dos', true),
              ($2, 'auditor2@example.com', 'hash', 'auditor', 'Auditor Dos', true),
              ($3, 'cliente1@example.com', 'hash', 'cliente', 'Cliente Uno', true),
              ($4, 'cliente2@example.com', 'hash', 'cliente', 'Cliente Dos', true)`,
      [IDS.admin2, IDS.auditor2, IDS.usuarioClienteUno, IDS.usuarioClienteDos],
    );
    await ds.query(`UPDATE "clientes" SET usuario_id = $1 WHERE id = $2`, [
      IDS.usuarioClienteUno,
      IDS.clienteUno,
    ]);
    await ds.query(`UPDATE "clientes" SET usuario_id = $1 WHERE id = $2`, [
      IDS.usuarioClienteDos,
      IDS.clienteDos,
    ]);

    // Sesiones, preferencias y verificaciones de conservados y de borrados.
    const sesion = (usuario: string, hash: string): Promise<unknown> =>
      ds.query(
        `INSERT INTO "auth_sessions"
           (user_id, family_id, device_id, refresh_token_hash, expires_at)
         VALUES ($1, gen_random_uuid(), 'e2e', $2, now() + interval '1 day')`,
        [usuario, hash.repeat(64).slice(0, 64)],
      );
    await sesion(IDS.adminDemo, 'a');
    await sesion(IDS.usuarioClienteUno, 'b');
    await sesion(IDS.jefeDemo, 'c');
    await ds.query(
      `INSERT INTO "user_preferences" (user_id, key, value)
       VALUES ($1, 'tablero', '{"a":1}'), ($2, 'tablero', '{"b":2}')`,
      [IDS.adminDemo, IDS.jefeDemo],
    );
    await ds.query(
      `INSERT INTO "verificaciones_correo" (usuario_id, token_hash, expira_at)
       VALUES ($1, $3, now() + interval '1 day'), ($2, $4, now() + interval '1 day')`,
      [IDS.usuarioClienteUno, IDS.jefeDemo, 'd'.repeat(64), 'e'.repeat(64)],
    );
    await ds.query(
      `INSERT INTO "verificaciones_telefono"
         (cliente_id, telefono, codigo_hash, expira_at)
       VALUES ($1, '4421110000', $3, now() + interval '1 day'),
              ($2, '4422220000', $4, now() + interval '1 day')`,
      [IDS.clienteUno, IDS.clienteSinCuenta, 'f'.repeat(64), '1'.repeat(64)],
    );

    // Configuracion que apunta a un usuario que se borra: debe quedar en NULL.
    await ds.query(
      `INSERT INTO "liquidation_settings" (id, updated_by_user_id)
       VALUES (1, $1)
       ON CONFLICT (id) DO UPDATE SET updated_by_user_id = EXCLUDED.updated_by_user_id`,
      [IDS.jefeDemo],
    );
    await ds.query(
      `INSERT INTO "transport_settings" (id, updated_by_user_id)
       VALUES (1, $1)
       ON CONFLICT (id) DO UPDATE SET updated_by_user_id = EXCLUDED.updated_by_user_id`,
      [IDS.jefeDemo],
    );
    await ds.query(
      `INSERT INTO "zonas_tarifa" (nombre, centro_lat, centro_lng, radio_m, precio)
       VALUES ('Centro', 20.59, -100.39, 3000, 90)`,
    );
    await ds.query(
      `INSERT INTO "screening_questions" (text) VALUES ('Pregunta de prueba')`,
    );

    // Cola de tiempo real: sube la secuencia para comprobar que se reinicia.
    await ds.query(
      `INSERT INTO "realtime_outbox" (payload) VALUES ('{}'), ('{}'), ('{}')`,
    );

    // Tablas ficticias con un ciclo de llaves y una autorreferencia RESTRICT:
    // el script no las conoce y debe tratarlas como borrables sin romperse.
    await ds.query(`
      CREATE TABLE zz_ciclo_a (id uuid PRIMARY KEY, b_id uuid);
      CREATE TABLE zz_ciclo_b (id uuid PRIMARY KEY, a_id uuid NOT NULL REFERENCES zz_ciclo_a(id));
      ALTER TABLE zz_ciclo_a ADD CONSTRAINT fk_zz_a_b FOREIGN KEY (b_id) REFERENCES zz_ciclo_b(id);
      CREATE TABLE zz_auto (id uuid PRIMARY KEY, padre_id uuid REFERENCES zz_auto(id) ON DELETE RESTRICT);
      INSERT INTO zz_ciclo_a (id) VALUES ('00000000-0000-4000-8000-00000000aaa1');
      INSERT INTO zz_ciclo_b (id, a_id) VALUES ('00000000-0000-4000-8000-00000000bbb1', '00000000-0000-4000-8000-00000000aaa1');
      UPDATE zz_ciclo_a SET b_id = '00000000-0000-4000-8000-00000000bbb1';
      INSERT INTO zz_auto (id) VALUES ('00000000-0000-4000-8000-00000000ccc1');
      INSERT INTO zz_auto (id, padre_id) VALUES ('00000000-0000-4000-8000-00000000ccc2', '00000000-0000-4000-8000-00000000ccc1');
    `);
  });

  afterAll(async () => {
    await ds.query(
      `DROP TABLE IF EXISTS zz_ciclo_a, zz_ciclo_b, zz_auto CASCADE`,
    );
    await ds.query(
      `TRUNCATE TABLE "usuarios", "clientes", "preset_service_locations",
         "authorized_bank_accounts", "loyalty_tiers", "zonas_tarifa",
         "screening_questions" CASCADE`,
    );
    await app?.close();
    await ds.destroy();
  });

  it('hay datos en muchas tablas antes de empezar', async () => {
    const snap = await instantanea();
    const conDatos = Object.entries(snap).filter(
      ([t, v]) => v.n > 0 && t !== 'migrations',
    );
    expect(conDatos.length).toBeGreaterThanOrEqual(40);
  });

  it('el ensayo no cambia nada y lo cuenta todo', async () => {
    const antes = await instantanea();
    const r = correr([]);
    expect(r.status).toBe(0);
    expect(await instantanea()).toEqual(antes);

    expect(r.stdout).toContain('ENSAYO TERMINADO');
    expect(r.stdout).toContain(`base "${base}"`);
    expect(r.stdout).not.toMatch(/contrase|password/i);
    for (const email of [
      'demo.admin@ejemplo.local',
      'admin2@example.com',
      'demo.auditor@ejemplo.local',
      'auditor2@example.com',
    ]) {
      expect(r.stdout).toContain(email);
    }
    expect(r.stdout).toContain('cliente: 2 cuentas');
    expect(r.stdout).toContain('Clientes sin cuenta de acceso');
    expect(r.stdout).toContain('liquidation_settings.updated_by_user_id');
    expect(r.stdout).toContain('ciclos de llaves');
    expect(r.stdout).toContain('zz_ciclo_a.b_id');
    expect(r.stdout).toContain('zz_auto.padre_id');
    expect(r.stdout).toMatch(/Cloudflare R2/);
    expect(r.stdout).toMatch(/modelos\/, posts\/, evidencias\/, chat\//);
    expect(r.stdout).toContain('liquidation_settings y loyalty_tiers');
    expect(r.stdout).toContain(
      `--confirmar --en-produccion --respaldo-hecho --base=${base} --frase="${FRASE}"`,
    );
    expect(r.stdout).toContain('migrations');
    expect(r.stdout).not.toMatch(/TRUNCATE/);
  });

  it('las salvaguardas abortan sin tocar la base si falta cualquier condicion', async () => {
    const antes = await instantanea();
    const intentos: Array<{
      args: string[];
      env?: Record<string, string>;
      patron: RegExp;
    }> = [
      { args: ['--confirmar'], patron: /--respaldo-hecho/ },
      {
        args: completos().filter((a) => a !== '--confirmar'),
        // Sin --confirmar es un ensayo: no escribe y termina bien.
        patron: /ENSAYO TERMINADO/,
      },
      {
        args: completos().filter((a) => a !== '--respaldo-hecho'),
        patron: /--respaldo-hecho/,
      },
      {
        args: completos().filter((a) => !a.startsWith('--frase')),
        patron: /frase exacta/,
      },
      {
        args: [...completos().slice(0, 4), '--frase=reiniciar produccion'],
        patron: /frase exacta/,
      },
      {
        args: completos().filter((a) => !a.startsWith('--base')),
        patron: /--base/,
      },
      {
        args: [
          ...completos().filter((a) => !a.startsWith('--base')),
          '--base=otra',
        ],
        patron: /no coincide/,
      },
      {
        args: completos().filter((a) => a !== '--en-produccion'),
        env: { NODE_ENV: 'production' },
        patron: /--en-produccion/,
      },
    ];
    for (const intento of intentos) {
      const r = correr(intento.args, intento.env);
      const texto = `${r.stdout}\n${r.stderr}`;
      expect(texto).toMatch(intento.patron);
      if (!/ENSAYO TERMINADO/.test(intento.patron.source)) {
        expect(r.status).toBe(1);
      }
    }
    expect(await instantanea()).toEqual(antes);
  });

  it('aborta si no queda un auditor o un admin activo', async () => {
    await ds.query(
      `UPDATE "usuarios" SET activo = false WHERE rol = 'auditor'`,
    );
    try {
      const antesConAuditorInactivo = await instantanea();
      const ensayo = correr([]);
      expect(ensayo.status).toBe(1);
      expect(ensayo.stderr).toMatch(/auditor activo/);
      const real = correr(completos());
      expect(real.status).toBe(1);
      expect(real.stderr).toMatch(/auditor activo/);
      expect(await instantanea()).toEqual(antesConAuditorInactivo);
    } finally {
      await ds.query(
        `UPDATE "usuarios" SET activo = true WHERE rol = 'auditor'`,
      );
    }
  });

  it('aborta, sin tocar nada, si una tabla conservada apunta a filas que se borran y no admite NULL', async () => {
    const [emp] = await ds.query(`SELECT id FROM "empleadas" LIMIT 1`);
    await ds.query(
      `ALTER TABLE "zonas_tarifa" ADD COLUMN zz_empleada uuid REFERENCES "empleadas"(id)`,
    );
    await ds.query(`UPDATE "zonas_tarifa" SET zz_empleada = $1`, [emp.id]);
    await ds.query(
      `ALTER TABLE "zonas_tarifa" ALTER COLUMN zz_empleada SET NOT NULL`,
    );
    try {
      const antes = await instantanea();
      const r = correr(completos());
      expect(r.status).toBe(1);
      expect(r.stderr).toContain('zonas_tarifa.zz_empleada');
      expect(r.stderr).toMatch(/NO admite NULL/);
      expect(await instantanea()).toEqual(antes);
    } finally {
      await ds.query(`ALTER TABLE "zonas_tarifa" DROP COLUMN zz_empleada`);
    }
  });

  it('un fallo en mitad de la transaccion lo revierte todo', async () => {
    // Un trigger hace fallar el borrado de los jefes, que llega tras vaciar
    // decenas de tablas: la transaccion entera debe volver atras.
    await ds.query(`
      CREATE FUNCTION zz_falla() RETURNS trigger AS $$
      BEGIN RAISE EXCEPTION 'fallo provocado por la prueba'; END $$ LANGUAGE plpgsql;
      CREATE TRIGGER zz_falla_trg BEFORE DELETE ON "usuarios"
        FOR EACH ROW WHEN (OLD.rol::text = 'jefe') EXECUTE FUNCTION zz_falla();
    `);
    try {
      const antes = await instantanea();
      const r = correr(completos());
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/fallo provocado por la prueba/);
      expect(r.stderr).toMatch(/se revirtio la transaccion/);
      // Se borraron cientos de filas antes del fallo: nada de eso persiste.
      expect(await instantanea()).toEqual(antes);
    } finally {
      await ds.query(`DROP TRIGGER zz_falla_trg ON "usuarios"`);
      await ds.query(`DROP FUNCTION zz_falla()`);
    }
  });

  describe('ejecucion real', () => {
    let configAntes: Record<string, { n: number; huella: string }>;
    let clientesAntes: unknown[];
    let r: Resultado;

    beforeAll(async () => {
      const snap = await instantanea();
      configAntes = Object.fromEntries(
        CONFIG_CONSERVADA.map((t) => [t, snap[t]]),
      );
      clientesAntes = await ds.query(
        `SELECT * FROM "clientes" WHERE id = ANY($1) ORDER BY id`,
        [[IDS.clienteUno, IDS.clienteDos]],
      );
      r = correr(completos());
    });

    it('termina bien y verifica antes de confirmar', () => {
      expect(r.stderr).toBe('');
      expect(r.status).toBe(0);
      expect(r.stdout).toContain('TRANSACCION CONFIRMADA');
      expect(r.stdout).toContain('RESUMEN FINAL');
      expect(r.stdout).toContain('(ciclo) zz_ciclo_a.b_id -> NULL');
      expect(r.stdout).toContain('(ciclo) zz_auto.padre_id -> NULL');
      expect(r.stdout).toContain(
        'liquidation_settings.updated_by_user_id -> NULL: 1 filas',
      );
      expect(r.stdout).not.toMatch(/TRUNCATE/);
    });

    it('conserva exactamente admins, auditores y clientes', async () => {
      const usuarios = await ds.query(
        `SELECT id::text, rol::text FROM "usuarios" ORDER BY id`,
      );
      expect(usuarios.map((u: { id: string }) => u.id).sort()).toEqual(
        KEPT_USERS,
      );
      expect(new Set(usuarios.map((u: { rol: string }) => u.rol))).toEqual(
        new Set(['admin', 'auditor', 'cliente']),
      );
      expect(
        usuarios.filter((u: { rol: string }) => u.rol === 'admin'),
      ).toHaveLength(2);
      expect(
        usuarios.filter((u: { rol: string }) => u.rol === 'auditor'),
      ).toHaveLength(2);
    });

    it('conserva los clientes con cuenta, intactos, y borra el que no la tenia', async () => {
      const despues = await ds.query(`SELECT * FROM "clientes" ORDER BY id`);
      expect(despues).toEqual(clientesAntes);
      expect(
        despues.map((c: { usuario_id: string }) => c.usuario_id).sort(),
      ).toEqual([IDS.usuarioClienteUno, IDS.usuarioClienteDos].sort());
    });

    it('conserva las sesiones y datos de acceso de las cuentas conservadas y borra el resto', async () => {
      const sesiones = await ds.query(
        `SELECT user_id::text AS u FROM "auth_sessions" ORDER BY 1`,
      );
      expect(sesiones.map((s: { u: string }) => s.u).sort()).toEqual(
        [IDS.adminDemo, IDS.usuarioClienteUno].sort(),
      );
      expect(
        (
          await ds.query(`SELECT user_id::text AS u FROM "user_preferences"`)
        ).map((f: { u: string }) => f.u),
      ).toEqual([IDS.adminDemo]);
      expect(
        (
          await ds.query(
            `SELECT usuario_id::text AS u FROM "verificaciones_correo"`,
          )
        ).map((f: { u: string }) => f.u),
      ).toEqual([IDS.usuarioClienteUno]);
      expect(
        (
          await ds.query(
            `SELECT cliente_id::text AS c FROM "verificaciones_telefono"`,
          )
        ).map((f: { c: string }) => f.c),
      ).toEqual([IDS.clienteUno]);
    });

    it('conserva la configuracion con sus conteos, y anula lo que apuntaba a un usuario borrado', async () => {
      const snap = await instantanea();
      for (const t of CONFIG_CONSERVADA) {
        expect({ t, n: snap[t].n }).toEqual({ t, n: configAntes[t].n });
        if (t !== 'liquidation_settings' && t !== 'transport_settings') {
          expect({ t, huella: snap[t].huella }).toEqual({
            t,
            huella: configAntes[t].huella,
          });
        }
      }
      expect(snap.preset_service_locations.n).toBeGreaterThan(0);
      expect(snap.authorized_bank_accounts.n).toBeGreaterThan(0);
      expect(snap.employee_regulations.n).toBeGreaterThan(0);
      expect(snap.regulation_questions.n).toBeGreaterThan(0);
      expect(snap.loyalty_tiers.n).toBeGreaterThan(0);
      expect(snap.zonas_tarifa.n).toBe(1);
      expect(snap.screening_questions.n).toBeGreaterThanOrEqual(1);
      for (const t of ['liquidation_settings', 'transport_settings']) {
        const [fila] = await ds.query(
          `SELECT updated_by_user_id FROM "${t}" WHERE id = 1`,
        );
        expect(fila.updated_by_user_id).toBeNull();
      }
    });

    it('deja en cero todo lo demas, incluidas las tablas ficticias', async () => {
      const permitidas = new Set([
        ...CONFIG_CONSERVADA,
        'usuarios',
        'clientes',
        'auth_sessions',
        'user_preferences',
        'verificaciones_correo',
        'verificaciones_telefono',
        'migrations',
      ]);
      const sobrantes: Record<string, number> = {};
      for (const t of await tablas()) {
        if (permitidas.has(t)) continue;
        const n = await contar(t);
        if (n !== 0) sobrantes[t] = n;
      }
      expect(sobrantes).toEqual({});
      for (const t of [
        'empleadas',
        'choferes',
        'servicios',
        'viajes',
        'conversations',
        'messages',
        'liquidation_records',
        'push_subscriptions',
        'realtime_outbox',
        'vinculos_telegram',
      ]) {
        expect({ t, n: await contar(t) }).toEqual({ t, n: 0 });
      }
    });

    it('no toca la tabla de migraciones', async () => {
      const [{ n }] = await ds.query(
        `SELECT count(*)::int AS n FROM "migrations"`,
      );
      expect(n).toBeGreaterThan(100);
    });

    it('es idempotente: repetirlo no cambia nada ni falla', async () => {
      const antes = await instantanea();
      const otra = correr(completos());
      expect(otra.status).toBe(0);
      expect(otra.stderr).toBe('');
      expect(await instantanea()).toEqual(antes);
    });

    it('despues del reinicio la aplicacion crea modelos y servicios sin errores de FK ni de secuencias', async () => {
      moduleFixture = await Test.createTestingModule({
        imports: [AppModule],
      }).compile();
      app = moduleFixture.createNestApplication();
      await app.init();

      const [{ id }] = await ds.query(
        `INSERT INTO "realtime_outbox" (payload) VALUES ('{}') RETURNING id`,
      );
      expect(Number(id)).toBe(1);
      await ds.query(`DELETE FROM "realtime_outbox"`);

      await ds.query(
        `INSERT INTO "usuarios" (id, email, password_hash, rol, nombre, activo)
         VALUES ($1, 'jefe-nuevo@example.com', 'hash', 'jefe', 'Jefe Nuevo', true)`,
        [IDS.jefeNuevo],
      );
      const modelo = await moduleFixture.get(EmployeesService).create({
        email: 'modelo-nueva@example.com',
        password: 'Clave-segura-123',
        nombreReal: 'Modelo Nueva',
        nombreArtistico: 'Nueva',
        slugCatalogo: 'nueva-tras-reinicio',
        precioBaseHora: 1500,
        jefeId: IDS.jefeNuevo,
      } as never);
      expect(modelo.id).toBeTruthy();

      const servicio = await moduleFixture.get(ServicesService).create({
        empleadaId: modelo.id,
        jefeId: IDS.jefeNuevo,
        clienteId: IDS.clienteUno,
        metodoPago: 'efectivo',
        duracionPactadaHoras: 1,
        precioBaseHoraPactado: 1500,
        ubicacionClienteLat: 20.59,
        ubicacionClienteLng: -100.39,
      });
      expect(servicio.id).toBeTruthy();
      expect(Number(servicio.totalFinal ?? 1500)).toBeGreaterThan(0);
    });
  });
});

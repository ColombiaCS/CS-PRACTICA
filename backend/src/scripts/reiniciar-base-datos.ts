/**
 * REINICIO DE LA BASE DE DATOS: vuelve a cero la operacion y deja solo las
 * cuentas de acceso y la configuracion.
 *
 * Hace lo CONTRARIO de `limpiar-base-datos.ts` (que conserva modelos, jefes y
 * choferes y borra clientes). Aqui se conserva:
 *   - usuarios con rol admin y auditor (todos) y sus datos propios
 *     (user_preferences, sesiones);
 *   - clientes con su cuenta y su acceso: la fila de `clientes`, su usuario con
 *     rol cliente, sus sesiones y sus verificaciones de correo y telefono;
 *   - configuracion: lugares, zonas de tarifa, ajustes de transporte, cuentas
 *     bancarias, reglamento y sus preguntas, preguntas de seleccion y, aunque
 *     nadie las nombro, `liquidation_settings` y `loyalty_tiers`: sin ellas no
 *     funcionan el corte semanal ni la lealtad y ninguna migracion las vuelve a
 *     sembrar;
 *   - las tablas de sistema (`migrations`, `typeorm_*`), que nunca se tocan.
 * Todo lo demas se borra. La lista blanca y su criterio estan en
 * `reiniciar-base-datos.plan.ts`.
 *
 * COMO SE BORRA
 * Las tablas y las llaves foraneas se leen del catalogo de PostgreSQL, no de una
 * lista a mano. Se borra con DELETE en orden topologico (hojas primero), dentro
 * de UNA transaccion; nunca TRUNCATE ... CASCADE, que vaciaria tambien tablas
 * conservadas que apuntan a una borrada. Si una tabla que sobrevive apunta a
 * filas que se borran: con columna anulable se pone en NULL (y se lista); sin
 * ella, el script aborta sin tocar nada. Los ciclos de llaves se rompen
 * anulando una columna anulable de las filas que igualmente se borran.
 *
 * USO desde `backend/` (el ensayo no escribe nada):
 *   corepack pnpm db:reset:ensayo
 *   node dist/scripts/reiniciar-base-datos.js
 *
 * EJECUCION REAL: hacen falta TODAS estas condiciones, y el ensayo imprime el
 * comando exacto con el nombre de la base ya puesto.
 *   --confirmar
 *   --en-produccion      (si NODE_ENV=production o el host no es local)
 *   --respaldo-hecho     (hiciste pg_dump y comprobaste que se restaura)
 *   --base=<nombre>      (debe coincidir con la base a la que se conecta)
 *   --frase="REINICIAR PRODUCCION"   (o la variable REINICIO_FRASE)
 *
 * QUE NO CUBRE
 *   - Los archivos de almacenamiento (Cloudflare R2) no se borran.
 *   - Redis u otros cachés: el proyecto no los usa para datos.
 */

import { DataSource, type QueryRunner } from 'typeorm';
import { AppDataSource } from '../data-source';
import { ADVISORY_LOCKS } from '../common/scheduling/advisory-lock';
import {
  FRASE_DE_REINICIO,
  ROLES_CONSERVADOS,
  TABLAS_CONSERVADAS,
  VARIABLE_FRASE,
  comillas,
  construirPlan,
  esHostLocal,
  evaluarSalvaguardas,
  sqlAnularApuntadas,
  sqlAnularCondenadas,
  sqlContarApuntadas,
  sqlEliminar,
  type DestinoBase,
  type Esquema,
  type FkEsquema,
  type PlanReinicio,
  type ReglaTabla,
} from './reiniciar-base-datos.plan';

type Fila = Record<string, unknown>;
type Consulta = (sql: string, parametros?: unknown[]) => Promise<Fila[]>;

/** Prefijos de claves que escribe `upload.service.ts` en el almacenamiento. */
const PREFIJOS_DE_ARCHIVOS = ['modelos/', 'posts/', 'evidencias/', 'chat/'];

interface FilaAnalisis {
  regla: ReglaTabla;
  total: number;
  conservadas: number;
  aBorrar: number;
  /** Huella de contenido de las tablas conservadas enteras. */
  huella?: string;
}

interface Cuenta {
  id: string;
  email: string;
  rol: string;
  activo: boolean;
  dadoDeBaja: boolean;
}

interface Apuntadas {
  fk: FkEsquema;
  filas: number;
}

interface Analisis {
  filas: FilaAnalisis[];
  apuntadas: Apuntadas[];
  cuentas: Cuenta[];
  errores: string[];
}

const salida = (texto = ''): void => console.log(texto);
const linea = (): void => salida('-'.repeat(72));

function describirDestino(ds: DataSource): DestinoBase {
  const o = ds.options as {
    host?: string;
    port?: number;
    database?: string;
    username?: string;
  };
  return {
    host: String(o.host ?? ''),
    puerto: o.port ?? 5432,
    base: String(o.database ?? ''),
    usuario: String(o.username ?? ''),
  };
}

// ---------------------------------------------------------------------------
// Lectura del catalogo
// ---------------------------------------------------------------------------

export async function leerEsquema(q: Consulta): Promise<Esquema> {
  const tablas = await q(
    `SELECT c.relname::text AS nombre
       FROM pg_class c
      WHERE c.relnamespace = 'public'::regnamespace
        AND c.relkind IN ('r', 'p')
        AND NOT c.relispartition
      ORDER BY 1`,
  );
  const fks = await q(
    `SELECT c.conname::text AS nombre,
            t.relname::text AS tabla,
            r.relname::text AS tabla_ref,
            (SELECT array_agg(a.attname::text ORDER BY k.ord)
               FROM unnest(c.conkey) WITH ORDINALITY k(attnum, ord)
               JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum
            ) AS columnas,
            (SELECT array_agg(a.attname::text ORDER BY k.ord)
               FROM unnest(c.confkey) WITH ORDINALITY k(attnum, ord)
               JOIN pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.attnum
            ) AS columnas_ref,
            c.confdeltype::text AS regla,
            (SELECT bool_and(NOT a.attnotnull)
               FROM unnest(c.conkey) k(attnum)
               JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum
            ) AS anulable
       FROM pg_constraint c
       JOIN pg_class t ON t.oid = c.conrelid
       JOIN pg_class r ON r.oid = c.confrelid
      WHERE c.contype = 'f'
        AND t.relnamespace = 'public'::regnamespace
        AND r.relnamespace = 'public'::regnamespace
      ORDER BY 2, 1`,
  );
  const secuencias = await q(
    `SELECT s.relname::text AS secuencia, t.relname::text AS tabla
       FROM pg_class s
       JOIN pg_depend d ON d.objid = s.oid
                       AND d.classid = 'pg_class'::regclass
                       AND d.refclassid = 'pg_class'::regclass
                       AND d.deptype IN ('a', 'i')
       JOIN pg_class t ON t.oid = d.refobjid
      WHERE s.relkind = 'S'
        AND s.relnamespace = 'public'::regnamespace
      ORDER BY 2, 1`,
  );
  return {
    tablas: tablas.map((t) => String(t.nombre)),
    fks: fks.map((f) => ({
      nombre: String(f.nombre),
      tabla: String(f.tabla),
      columnas: f.columnas as string[],
      tablaRef: String(f.tabla_ref),
      columnasRef: f.columnas_ref as string[],
      regla: String(f.regla),
      anulable: f.anulable === true,
    })),
    secuencias: secuencias.map((s) => ({
      secuencia: String(s.secuencia),
      tabla: String(s.tabla),
    })),
  };
}

// ---------------------------------------------------------------------------
// Analisis (solo lectura)
// ---------------------------------------------------------------------------

async function analizar(
  q: Consulta,
  plan: PlanReinicio,
  opciones: { conHuella: boolean },
): Promise<Analisis> {
  const errores = [...plan.errores];
  const porNombre = new Map(plan.reglas.map((r) => [r.nombre, r]));

  const filas: FilaAnalisis[] = [];
  for (const regla of plan.reglas) {
    if (regla.politica === 'sistema') continue;
    const tabla = comillas(regla.nombre);
    if (regla.politica === 'filtrar') {
      const [r] = await q(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE (${regla.conservarDonde}) IS TRUE)::int AS conservadas
           FROM ${tabla}`,
      );
      const total = Number(r.total);
      const conservadas = Number(r.conservadas);
      filas.push({ regla, total, conservadas, aBorrar: total - conservadas });
    } else {
      const [r] = await q(`SELECT count(*)::int AS total FROM ${tabla}`);
      const total = Number(r.total);
      const conserva = regla.politica === 'conservar';
      const fila: FilaAnalisis = {
        regla,
        total,
        conservadas: conserva ? total : 0,
        aBorrar: conserva ? 0 : total,
      };
      if (conserva && opciones.conHuella) {
        const [h] = await q(
          `SELECT md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), '')) AS huella FROM ${tabla} t`,
        );
        fila.huella = String(h.huella);
      }
      filas.push(fila);
    }
  }

  const apuntadas: Apuntadas[] = [];
  for (const fk of plan.fksSobrevivientes) {
    const hija = porNombre.get(fk.tabla)!;
    const padre = porNombre.get(fk.tablaRef)!;
    const [r] = await q(sqlContarApuntadas(fk, hija, padre));
    const n = Number(r.n);
    apuntadas.push({ fk, filas: n });
    if (n > 0 && !fk.anulable) {
      errores.push(
        `${fk.tabla}.${fk.columnas.join(',')} (${n} filas que se conservan) apunta a ${fk.tablaRef}, de la que se borran filas, y la columna NO admite NULL. Hay que decidir a mano que hacer con esas filas; no se toco nada.`,
      );
    }
  }

  const cuentas = await leerCuentas(q);
  const activas = (rol: string): number =>
    cuentas.filter((c) => c.rol === rol && c.activo && !c.dadoDeBaja).length;
  if (activas('admin') < 1) {
    errores.push(
      'No hay ningun admin activo que conservar: despues del reinicio nadie podria entrar al panel.',
    );
  }
  if (activas('auditor') < 1) {
    errores.push(
      'No hay ningun auditor activo que conservar: se exige al menos uno.',
    );
  }

  return { filas, apuntadas, cuentas, errores };
}

async function leerCuentas(q: Consulta): Promise<Cuenta[]> {
  const roles = ROLES_CONSERVADOS.map((r) => `'${r}'`).join(', ');
  const filas = await q(
    `SELECT "id"::text AS id, "email", "rol"::text AS rol, "activo",
            ("dado_de_baja_at" IS NOT NULL) AS dado_de_baja
       FROM "usuarios"
      WHERE "rol"::text IN (${roles})
      ORDER BY "rol"::text, "email"`,
  );
  return filas.map((f) => ({
    id: String(f.id),
    email: String(f.email),
    rol: String(f.rol),
    activo: f.activo === true,
    dadoDeBaja: f.dado_de_baja === true,
  }));
}

// ---------------------------------------------------------------------------
// Informe
// ---------------------------------------------------------------------------

function imprimirInforme(
  plan: PlanReinicio,
  analisis: Analisis,
  destino: DestinoBase,
): void {
  const fila = (nombre: string): FilaAnalisis | undefined =>
    analisis.filas.find((f) => f.regla.nombre === nombre);

  linea();
  salida('1. TABLAS DE SISTEMA (nunca se tocan)');
  linea();
  for (const r of plan.reglas.filter((x) => x.politica === 'sistema')) {
    salida(`  [SISTEMA]    ${r.nombre}`);
  }

  linea();
  salida('2. TABLAS CONSERVADAS ENTERAS');
  linea();
  for (const f of analisis.filas.filter(
    (x) => x.regla.politica === 'conservar',
  )) {
    salida(
      `  [CONSERVAR]  ${f.regla.nombre.padEnd(32)} ${String(f.total).padStart(7)} filas  (${f.regla.motivo})`,
    );
  }
  for (const t of plan.conservadasAusentes) {
    salida(`  [AUSENTE]    ${t} (de la lista blanca, no existe en esta base)`);
  }

  linea();
  salida('3. TABLAS FILTRADAS POR FILA (se queda lo que cumple)');
  linea();
  for (const f of analisis.filas.filter(
    (x) => x.regla.politica === 'filtrar',
  )) {
    salida(
      `  [FILTRAR]    ${f.regla.nombre.padEnd(32)} ${String(f.total).padStart(7)} filas, se conservan ${f.conservadas}, se borran ${f.aBorrar}`,
    );
    salida(`               criterio: ${f.regla.motivo}`);
  }

  linea();
  salida('4. TABLAS QUE SE VACIAN (en este orden, hojas primero)');
  linea();
  let totalABorrar = 0;
  for (const nombre of plan.orden) {
    const f = fila(nombre);
    if (!f) continue;
    totalABorrar += f.aBorrar;
    const marca = f.regla.politica === 'filtrar' ? 'PARCIAL' : 'VACIAR ';
    salida(
      `  [${marca}]   ${nombre.padEnd(32)} ${String(f.total).padStart(7)} filas, se borran ${f.aBorrar}`,
    );
  }
  salida(`  Total de filas a borrar: ${totalABorrar}`);

  linea();
  salida('5. COLUMNAS QUE SE PONEN EN NULL');
  linea();
  salida(
    '  a) Filas que se conservan y apuntan a filas que se borran (columna anulable):',
  );
  // Entre tablas filtradas (sesiones -> usuarios) la consulta ya excluye por
  // construccion las filas que apuntan a una cuenta que se va: no se listan
  // salvo que haya filas, para no tapar con ruido las llaves que importan.
  const visibles = analisis.apuntadas.filter(
    (a) => a.filas > 0 || a.fk.tabla in TABLAS_CONSERVADAS,
  );
  if (visibles.length === 0) {
    salida('     ninguna llave de este tipo con filas afectadas.');
  }
  for (const a of visibles) {
    salida(
      `     ${a.fk.tabla}.${a.fk.columnas.join(',')} -> ${a.fk.tablaRef}: ${a.filas} filas${a.fk.anulable ? '' : '  (NO anulable: aborta si hay filas)'}`,
    );
  }
  salida('  b) Para romper ciclos de llaves foraneas (filas que se borran):');
  if (plan.rompeCiclos.length === 0) salida('     ningun ciclo en el esquema.');
  for (const fk of plan.rompeCiclos) {
    salida(`     ${fk.tabla}.${fk.columnas.join(',')} -> ${fk.tablaRef}`);
  }
  salida('  c) Autorreferencias RESTRICT (filas que se borran):');
  if (plan.autorreferencias.length === 0) salida('     ninguna.');
  for (const fk of plan.autorreferencias) {
    salida(`     ${fk.tabla}.${fk.columnas.join(',')} -> ${fk.tablaRef}`);
  }

  linea();
  salida('6. CUENTAS QUE SE CONSERVAN');
  linea();
  for (const rol of ['admin', 'auditor'] as const) {
    const delRol = analisis.cuentas.filter((c) => c.rol === rol);
    salida(`  ${rol}: ${delRol.length}`);
    for (const c of delRol) {
      const estado = !c.activo
        ? 'INACTIVA'
        : c.dadoDeBaja
          ? 'DADA DE BAJA'
          : 'activa';
      salida(`     - ${c.email} (${estado})`);
    }
  }
  const clientes = analisis.cuentas.filter((c) => c.rol === 'cliente');
  salida(`  cliente: ${clientes.length} cuentas`);
  for (const c of clientes.slice(0, 10)) salida(`     - ${c.email}`);
  if (clientes.length > 10) salida(`     ... y ${clientes.length - 10} mas`);
  const sinCuenta = fila('clientes')?.aBorrar ?? 0;
  salida(
    `  Clientes sin cuenta de acceso (se borran con su historial): ${sinCuenta}`,
  );

  linea();
  salida('7. AVISOS');
  linea();
  salida(
    `  - ARCHIVOS: las fotos y los comprobantes que viven en Cloudflare R2 NO se borran con este script y quedaran huerfanos. Prefijos que escribe la aplicacion: ${PREFIJOS_DE_ARCHIVOS.join(', ')}. Se limpian aparte, a mano, despues de comprobar el reinicio.`,
  );
  salida(
    '  - SESIONES: las cookies y sesiones activas de los usuarios borrados (jefes, choferes, empleadas) dejan de funcionar; las de admins, auditores y clientes siguen.',
  );
  if (plan.secuencias.length > 0) {
    salida(
      `  - SECUENCIAS: se reinician a 1 (${plan.secuencias.map((s) => s.secuencia).join(', ')}). Es la cola de tiempo real; no hay folios globales.`,
    );
  }
  salida(
    '  - NUMERACION: no hay contadores globales de servicios. El folio de un servicio sale de su id y la numeracion de prorrogas va por servicio, asi que arrancan solas desde cero al quedar vacias las tablas.',
  );
  salida(
    '  - CONFIGURACION DE SISTEMA CONSERVADA SIN QUE SE PIDIERA: liquidation_settings y loyalty_tiers. El corte semanal y la lealtad las necesitan y no se vuelven a sembrar solas.',
  );
  salida(
    '  - ACTIVIDAD EN CURSO: para el trafico antes de ejecutar (modo mantenimiento). Una peticion que escriba durante el reinicio espera al bloqueo de tablas o falla.',
  );
  salida(
    `  - Destino: ${destino.usuario}@${destino.host}:${destino.puerto}/${destino.base} (NODE_ENV=${process.env.NODE_ENV ?? 'sin definir'}).`,
  );
}

// ---------------------------------------------------------------------------
// Verificacion
// ---------------------------------------------------------------------------

async function verificar(
  q: Consulta,
  plan: PlanReinicio,
  antes: Analisis,
): Promise<string[]> {
  const problemas: string[] = [];
  const despues = await analizar(q, plan, { conHuella: true });
  const nulificadas = new Set(
    antes.apuntadas.filter((a) => a.filas > 0).map((a) => a.fk.tabla),
  );

  for (const previo of antes.filas) {
    const actual = despues.filas.find(
      (f) => f.regla.nombre === previo.regla.nombre,
    );
    const nombre = previo.regla.nombre;
    if (!actual) {
      problemas.push(`${nombre}: la tabla ya no existe.`);
      continue;
    }
    switch (previo.regla.politica) {
      case 'borrar':
        if (actual.total !== 0) {
          problemas.push(
            `${nombre}: debia quedar vacia y tiene ${actual.total}.`,
          );
        }
        break;
      case 'filtrar':
        if (actual.total !== previo.conservadas) {
          problemas.push(
            `${nombre}: debian quedar ${previo.conservadas} filas y hay ${actual.total}.`,
          );
        }
        if (actual.aBorrar !== 0) {
          problemas.push(
            `${nombre}: quedan ${actual.aBorrar} filas que no cumplen el criterio de conservacion.`,
          );
        }
        break;
      case 'conservar':
        if (actual.total !== previo.total) {
          problemas.push(
            `${nombre}: tenia ${previo.total} filas y ahora ${actual.total}.`,
          );
        } else if (
          previo.huella !== undefined &&
          actual.huella !== previo.huella &&
          !nulificadas.has(nombre)
        ) {
          problemas.push(`${nombre}: el contenido cambio.`);
        }
        break;
      default:
        break;
    }
  }

  const idsAntes = antes.cuentas.map((c) => c.id).sort();
  const idsDespues = despues.cuentas.map((c) => c.id).sort();
  if (
    idsAntes.length !== idsDespues.length ||
    idsAntes.some((id, i) => id !== idsDespues[i])
  ) {
    problemas.push(
      `Las cuentas conservadas no coinciden: antes ${idsAntes.length}, despues ${idsDespues.length}.`,
    );
  }
  for (const rol of ROLES_CONSERVADOS) {
    const a = antes.cuentas.filter((c) => c.rol === rol).length;
    const d = despues.cuentas.filter((c) => c.rol === rol).length;
    if (a !== d) problemas.push(`Cuentas ${rol}: antes ${a}, despues ${d}.`);
  }
  // Los errores de `analizar` incluyen la falta de admin o auditor activo.
  for (const e of despues.errores) problemas.push(`Estado final: ${e}`);

  for (const s of plan.secuencias) {
    const [r] = await q(
      `SELECT last_value FROM pg_sequences WHERE schemaname = 'public' AND sequencename = $1`,
      [s.secuencia],
    );
    if (r && r.last_value !== null) {
      problemas.push(`Secuencia ${s.secuencia}: no se reinicio.`);
    }
  }
  return problemas;
}

// ---------------------------------------------------------------------------
// Ejecucion
// ---------------------------------------------------------------------------

async function aplicar(
  qr: QueryRunner,
  plan: PlanReinicio,
  analisis: Analisis,
): Promise<void> {
  const porNombre = new Map(plan.reglas.map((r) => [r.nombre, r]));
  const dml = async (sql: string): Promise<number> => {
    const r = (await qr.query(sql, undefined, true)) as { affected?: number };
    return r.affected ?? 0;
  };

  salida(
    'Anulando referencias de filas conservadas hacia filas que se borran...',
  );
  for (const a of analisis.apuntadas) {
    if (a.filas === 0 || !a.fk.anulable) continue;
    const n = await dml(
      sqlAnularApuntadas(
        a.fk,
        porNombre.get(a.fk.tabla)!,
        porNombre.get(a.fk.tablaRef)!,
      ),
    );
    salida(`  ${a.fk.tabla}.${a.fk.columnas.join(',')} -> NULL: ${n} filas`);
  }

  for (const fk of [...plan.rompeCiclos, ...plan.autorreferencias]) {
    const n = await dml(sqlAnularCondenadas(fk, porNombre.get(fk.tabla)!));
    salida(
      `  (ciclo) ${fk.tabla}.${fk.columnas.join(',')} -> NULL: ${n} filas`,
    );
  }

  salida('Borrando, hojas primero...');
  for (const nombre of plan.orden) {
    const n = await dml(sqlEliminar(porNombre.get(nombre)!));
    if (n > 0) salida(`  ${nombre.padEnd(32)} ${n} filas borradas`);
  }

  for (const s of plan.secuencias) {
    await qr.query(`ALTER SEQUENCE ${comillas(s.secuencia)} RESTART WITH 1`);
    salida(`  secuencia ${s.secuencia} reiniciada a 1`);
  }
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const ejecutar = argv.includes('--confirmar');

  const ds = new DataSource({
    ...AppDataSource.options,
    logging: false,
    entities: [],
    migrations: [],
  });
  const destino = describirDestino(ds);

  salida('='.repeat(72));
  salida('REINICIO DE LA BASE DE DATOS - COLOMBIA SEXYS');
  salida('='.repeat(72));
  salida(
    `Modo:    ${ejecutar ? '>>> EJECUCION REAL <<<' : 'ENSAYO (no escribe nada)'}`,
  );
  salida(
    `Destino: base "${destino.base}" en ${destino.host}:${destino.puerto} (usuario ${destino.usuario}, ${esHostLocal(destino.host) ? 'host local' : 'host NO local'})`,
  );
  salida('');

  if (ejecutar) {
    const errores = evaluarSalvaguardas({
      argv,
      env: process.env,
      destino,
    });
    if (errores.length > 0) {
      console.error('ABORTADO: faltan condiciones para la ejecucion real.');
      for (const e of errores) console.error(`  - ${e}`);
      console.error('');
      console.error(
        'No se conecto a la base ni se cambio nada. Corre primero el ensayo (sin --confirmar) y usa el comando que imprime.',
      );
      process.exitCode = 1;
      return;
    }
  }

  await ds.initialize();
  const qr = ds.createQueryRunner();
  await qr.connect();
  const q: Consulta = async (sql, parametros) =>
    (await qr.query(sql, parametros)) as Fila[];

  try {
    await qr.startTransaction();
    if (!ejecutar) {
      // Cinturon y tirantes: aunque un error de programacion intentara
      // escribir, la transaccion es de solo lectura y Postgres lo rechaza.
      await qr.query('SET TRANSACTION READ ONLY');
    } else {
      await qr.query(`SET LOCAL lock_timeout = '15s'`);
      const [lock] = await q(`SELECT pg_try_advisory_xact_lock($1) AS ok`, [
        ADVISORY_LOCKS.reinicioDeBase,
      ]);
      if (lock.ok !== true) {
        throw new Error('Hay otro reinicio en curso (advisory lock ocupado).');
      }
    }

    const esquema = await leerEsquema(q);
    const plan = construirPlan(esquema);

    if (ejecutar) {
      // Con todo bloqueado, lo que se cuenta y se verifica es lo que se borra.
      const tablas = plan.reglas
        .filter((r) => r.politica !== 'sistema')
        .map((r) => comillas(r.nombre));
      if (tablas.length > 0) {
        await qr.query(
          `LOCK TABLE ${tablas.join(', ')} IN ACCESS EXCLUSIVE MODE`,
        );
      }
    }

    const analisis = await analizar(q, plan, { conHuella: ejecutar });
    imprimirInforme(plan, analisis, destino);

    if (analisis.errores.length > 0) {
      salida('');
      console.error('ABORTADO: el reinicio no es seguro con el estado actual.');
      for (const e of analisis.errores) console.error(`  - ${e}`);
      await qr.rollbackTransaction();
      process.exitCode = 1;
      return;
    }

    if (!ejecutar) {
      await qr.rollbackTransaction();
      salida('');
      salida('ENSAYO TERMINADO. No se cambio nada.');
      salida('');
      salida(
        'Para reiniciar de verdad, SOLO despues de hacer pg_dump y comprobar que se restaura, ejecuta:',
      );
      salida('');
      salida(
        `  node dist/scripts/reiniciar-base-datos.js --confirmar --en-produccion --respaldo-hecho --base=${destino.base} --frase="${FRASE_DE_REINICIO}"`,
      );
      salida('');
      salida(
        `(la frase tambien se acepta en la variable ${VARIABLE_FRASE}; --en-produccion solo es obligatorio si NODE_ENV=production o el host no es local.)`,
      );
      return;
    }

    salida('');
    salida('>>> EJECUTANDO EL REINICIO (una sola transaccion)...');
    await aplicar(qr, plan, analisis);
    await qr.query('SET CONSTRAINTS ALL IMMEDIATE');

    const problemas = await verificar(q, plan, analisis);
    if (problemas.length > 0) {
      console.error('');
      console.error(
        'LA VERIFICACION FALLO. Se revierte la transaccion; no queda ningun cambio.',
      );
      for (const p of problemas) console.error(`  - ${p}`);
      await qr.rollbackTransaction();
      process.exitCode = 1;
      return;
    }

    await qr.commitTransaction();
    salida('');
    salida('TRANSACCION CONFIRMADA. Verificacion previa al commit: correcta.');

    // Segunda lectura ya fuera de la transaccion, como la veria la aplicacion.
    const final = await analizar(q, plan, { conHuella: false });
    linea();
    salida('RESUMEN FINAL');
    linea();
    for (const f of final.filas) {
      if (f.regla.politica === 'borrar' && f.total === 0) continue;
      salida(
        `  ${f.regla.politica.padEnd(9)} ${f.regla.nombre.padEnd(32)} ${f.total} filas`,
      );
    }
    const vacias = final.filas.filter(
      (f) => f.regla.politica === 'borrar' && f.total === 0,
    ).length;
    salida(`  ${vacias} tablas operativas en cero.`);
    for (const rol of ROLES_CONSERVADOS) {
      salida(
        `  cuentas ${rol}: ${final.cuentas.filter((c) => c.rol === rol).length}`,
      );
    }
    salida('');
    salida(
      'Pendiente: limpiar a mano los archivos huerfanos de R2 y reiniciar el backend para vaciar cualquier cache en memoria.',
    );
  } catch (error) {
    if (qr.isTransactionActive) await qr.rollbackTransaction();
    console.error('');
    console.error(
      'FALLO: se revirtio la transaccion, no se aplico ningun cambio.',
    );
    console.error(error);
    process.exitCode = 1;
  } finally {
    await qr.release();
    await ds.destroy();
  }
}

/*
 * Solo arranca como script. Sin la guarda, importarlo desde una prueba abriria
 * una conexion.
 */
if (require.main === module) void main();

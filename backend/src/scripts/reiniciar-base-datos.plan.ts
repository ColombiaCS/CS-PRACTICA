/**
 * Logica pura del reinicio de la base de datos: que se conserva, que se borra
 * y en que orden. No toca la base; recibe una descripcion del esquema leida del
 * catalogo de PostgreSQL y devuelve un plan. Esa separacion es lo que permite
 * probarla sin Postgres y razonar sobre ella sin leer el script que ejecuta.
 *
 * CRITERIO: LISTA BLANCA
 * Solo se conserva lo que este nombrado aqui. Toda tabla que aparezca despues
 * en la base (una migracion nueva) se trata como borrable, excepto las de
 * sistema. Es el sentido contrario al de `limpiar-base-datos.ts`, que enumera lo
 * que vacia y deja intacto lo desconocido: aqui lo desconocido se borra porque
 * el objetivo es arrancar de cero, y una tabla operativa olvidada en una lista
 * negra dejaria datos viejos vivos sin que nadie lo note.
 *
 * Cada tabla cae en una de cuatro politicas:
 *  - sistema:   nunca se toca (migraciones de TypeORM y metadatos).
 *  - conservar: se queda entera.
 *  - filtrar:   se queda solo la fila que cumple un predicado (usuarios,
 *               clientes y lo que cuelga de las cuentas conservadas).
 *  - borrar:    se vacia entera.
 */

export type Politica = 'sistema' | 'conservar' | 'filtrar' | 'borrar';

export interface ReglaTabla {
  nombre: string;
  politica: Politica;
  /** Solo en `filtrar`: SQL que es verdadero para la fila que se CONSERVA. */
  conservarDonde?: string;
  /**
   * Solo en `filtrar`: tablas que el predicado consulta. Se borran DESPUES de
   * esta, para que el predicado siga viendo sus filas cuando se evalua. Las
   * llaves foraneas ya lo imponen casi siempre; declararlo lo hace explicito.
   */
  dependeDe: string[];
  motivo: string;
}

export interface FkEsquema {
  nombre: string;
  tabla: string;
  columnas: string[];
  tablaRef: string;
  columnasRef: string[];
  /** confdeltype de pg_constraint: a (no action), r, c, n (set null), d. */
  regla: string;
  /** Todas las columnas de la llave admiten NULL. */
  anulable: boolean;
}

export interface SecuenciaEsquema {
  secuencia: string;
  tabla: string;
}

export interface Esquema {
  tablas: string[];
  fks: FkEsquema[];
  secuencias: SecuenciaEsquema[];
}

export interface PlanReinicio {
  reglas: ReglaTabla[];
  /** Tablas con filas a borrar, hojas primero. */
  orden: string[];
  /** Tablas de la lista blanca que no existen en esta base (aviso). */
  conservadasAusentes: string[];
  /**
   * FKs de una tabla que sobrevive (entera o filtrada) hacia una tabla de la
   * que se borran filas. Si admiten NULL se anulan; si no, el reinicio aborta
   * en cuanto haya una fila afectada.
   */
  fksSobrevivientes: FkEsquema[];
  /** FKs anulables que se anulan antes de borrar para romper un ciclo. */
  rompeCiclos: FkEsquema[];
  /** FKs de una tabla hacia si misma con RESTRICT, anuladas antes de borrar. */
  autorreferencias: FkEsquema[];
  /** Secuencias de tablas que quedan vacias: se reinician. */
  secuencias: SecuenciaEsquema[];
  /** Errores estaticos del plan (ciclo sin salida). Impiden ejecutar. */
  errores: string[];
}

// ---------------------------------------------------------------------------
// Lista blanca
// ---------------------------------------------------------------------------

/** Roles cuyas cuentas sobreviven. Todo otro rol se borra. */
export const ROLES_CONSERVADOS = ['admin', 'auditor', 'cliente'] as const;
/** Roles con datos propios que se conservan (preferencias, tablero). */
const ROLES_STAFF_CONSERVADOS = ['admin', 'auditor'] as const;

const lista = (valores: readonly string[]): string =>
  valores.map((v) => `'${v}'`).join(', ');

const USUARIO_CONSERVADO = `"rol"::text IN (${lista(ROLES_CONSERVADOS)})`;
const ids_usuarios = (roles: readonly string[]): string =>
  `(SELECT "id" FROM "usuarios" WHERE "rol"::text IN (${lista(roles)}))`;
const ids_clientes_conservados = `(SELECT "id" FROM "clientes" WHERE "usuario_id" IN ${ids_usuarios(['cliente'])})`;

/** Tablas que se conservan enteras, con la razon. */
export const TABLAS_CONSERVADAS: Readonly<Record<string, string>> = {
  preset_service_locations: 'lugares y moteles predefinidos',
  zonas_tarifa: 'zonas de tarifa de transporte',
  transport_settings: 'configuracion de transporte',
  authorized_bank_accounts: 'cuentas bancarias autorizadas',
  employee_regulations: 'reglamento de empleadas',
  regulation_questions: 'preguntas del reglamento',
  regulation_options: 'opciones de las preguntas del reglamento',
  screening_questions: 'preguntas de seleccion de candidatas',
  // No las marco el usuario; se conservan porque el corte semanal y la
  // lealtad no funcionan sin ellas y ninguna migracion las vuelve a sembrar.
  liquidation_settings:
    'configuracion del corte semanal (necesaria; no se resiembra sola)',
  loyalty_tiers: 'niveles de lealtad (necesarios; no se resiembran solos)',
  // Es el interruptor del acceso exclusivo: borrarlo lo devolveria a abierto
  // sin que nadie lo decida, y la migracion no vuelve a correr.
  ajustes_de_acceso_cliente: 'interruptor del acceso exclusivo de clientes',
};

/** Tablas mixtas: se queda la fila que cumple el predicado. */
export const TABLAS_FILTRADAS: Readonly<
  Record<string, Omit<ReglaTabla, 'nombre' | 'politica'>>
> = {
  usuarios: {
    conservarDonde: USUARIO_CONSERVADO,
    dependeDe: [],
    motivo: 'solo cuentas admin, auditor y cliente',
  },
  clientes: {
    conservarDonde: `"usuario_id" IN ${ids_usuarios(['cliente'])}`,
    dependeDe: ['usuarios'],
    motivo:
      'solo clientes con cuenta de acceso (usuario con rol cliente); los datos de actividad cuelgan de otras tablas y se borran',
  },
  auth_sessions: {
    conservarDonde: `"user_id" IN ${ids_usuarios(ROLES_CONSERVADOS)}`,
    dependeDe: ['usuarios'],
    motivo: 'sesiones de las cuentas conservadas',
  },
  user_preferences: {
    conservarDonde: `"user_id" IN ${ids_usuarios(ROLES_STAFF_CONSERVADOS)}`,
    dependeDe: ['usuarios'],
    motivo: 'preferencias y tablero de admins y auditores',
  },
  accesos_de_cliente: {
    conservarDonde: `"cliente_id" IN ${ids_clientes_conservados}`,
    dependeDe: ['clientes', 'usuarios'],
    motivo: 'bitacora de acceso de los clientes conservados',
  },
  verificaciones_correo: {
    conservarDonde: `"usuario_id" IN ${ids_usuarios(ROLES_CONSERVADOS)}`,
    dependeDe: ['usuarios'],
    motivo: 'verificacion de correo de las cuentas conservadas',
  },
  verificaciones_telefono: {
    conservarDonde: `"cliente_id" IN ${ids_clientes_conservados}`,
    dependeDe: ['clientes', 'usuarios'],
    motivo: 'verificacion de telefono de los clientes conservados',
  },
};

/** Tablas de sistema: jamas se leen para borrar ni se modifican. */
export function esTablaDeSistema(nombre: string): boolean {
  return (
    nombre === 'migrations' ||
    nombre.startsWith('typeorm_') ||
    nombre.startsWith('pg_')
  );
}

export function clasificarTabla(nombre: string): ReglaTabla {
  if (esTablaDeSistema(nombre)) {
    return {
      nombre,
      politica: 'sistema',
      dependeDe: [],
      motivo: 'tabla de sistema',
    };
  }
  const conservada = TABLAS_CONSERVADAS[nombre];
  if (conservada !== undefined) {
    return { nombre, politica: 'conservar', dependeDe: [], motivo: conservada };
  }
  const filtrada = TABLAS_FILTRADAS[nombre];
  if (filtrada) {
    return { nombre, politica: 'filtrar', ...filtrada };
  }
  return {
    nombre,
    politica: 'borrar',
    dependeDe: [],
    motivo: 'datos operativos',
  };
}

// ---------------------------------------------------------------------------
// SQL
// ---------------------------------------------------------------------------

export const comillas = (identificador: string): string =>
  `"${identificador.replace(/"/g, '""')}"`;

const listaColumnas = (columnas: string[]): string =>
  columnas.map(comillas).join(', ');

/**
 * SQL verdadero para las filas que sobreviven. `IS TRUE` y no el predicado a
 * secas: con NULL (un cliente sin usuario) el predicado no es falso sino
 * desconocido, y tratarlo como "no cumple" o "cumple" por accidente es el error
 * que borraria o conservaria filas por omision.
 */
export function sqlSobrevive(regla: ReglaTabla): string {
  if (regla.politica === 'conservar') return 'TRUE';
  if (regla.politica === 'filtrar') return `(${regla.conservarDonde}) IS TRUE`;
  return 'FALSE';
}

/** SQL verdadero para las filas que se borran: el complemento exacto. */
export function sqlCondenada(regla: ReglaTabla): string {
  if (regla.politica === 'conservar') return 'FALSE';
  if (regla.politica === 'filtrar') {
    return `(${regla.conservarDonde}) IS NOT TRUE`;
  }
  return 'TRUE';
}

export function sqlEliminar(regla: ReglaTabla): string {
  return `DELETE FROM ${comillas(regla.nombre)} WHERE ${sqlCondenada(regla)}`;
}

function sqlFilasApuntanACondenada(
  fk: FkEsquema,
  hija: ReglaTabla,
  padre: ReglaTabla,
): string {
  return (
    `${sqlSobrevive(hija)} AND (${listaColumnas(fk.columnas)}) IN ` +
    `(SELECT ${listaColumnas(fk.columnasRef)} FROM ${comillas(fk.tablaRef)} ` +
    `WHERE ${sqlCondenada(padre)})`
  );
}

/** Cuenta las filas que sobreviven y apuntan a una fila que se va a borrar. */
export function sqlContarApuntadas(
  fk: FkEsquema,
  hija: ReglaTabla,
  padre: ReglaTabla,
): string {
  return `SELECT count(*)::int AS n FROM ${comillas(fk.tabla)} WHERE ${sqlFilasApuntanACondenada(fk, hija, padre)}`;
}

export function sqlAnularApuntadas(
  fk: FkEsquema,
  hija: ReglaTabla,
  padre: ReglaTabla,
): string {
  const sets = fk.columnas.map((c) => `${comillas(c)} = NULL`).join(', ');
  return `UPDATE ${comillas(fk.tabla)} SET ${sets} WHERE ${sqlFilasApuntanACondenada(fk, hija, padre)}`;
}

/**
 * Anula, en las filas que se van a borrar de todos modos, la llave que forma un
 * ciclo (o una autorreferencia con RESTRICT) para poder borrarlas por orden.
 */
export function sqlAnularCondenadas(fk: FkEsquema, hija: ReglaTabla): string {
  const sets = fk.columnas.map((c) => `${comillas(c)} = NULL`).join(', ');
  return `UPDATE ${comillas(fk.tabla)} SET ${sets} WHERE ${sqlCondenada(hija)}`;
}

// ---------------------------------------------------------------------------
// Grafo
// ---------------------------------------------------------------------------

interface Arista {
  /** Tabla que debe borrarse antes. */
  desde: string;
  /** Tabla de la que depende. */
  hasta: string;
  /** Presente si la arista viene de una FK (y por tanto puede anularse). */
  fk?: FkEsquema;
}

/** Componentes fuertemente conexos (Tarjan), deterministas por orden alfabetico. */
export function componentesConexos(
  nodos: string[],
  aristas: Array<{ desde: string; hasta: string }>,
): string[][] {
  const vecinos = new Map<string, string[]>();
  for (const n of nodos) vecinos.set(n, []);
  for (const a of aristas) vecinos.get(a.desde)?.push(a.hasta);
  for (const lista of vecinos.values()) lista.sort();

  let contador = 0;
  const indice = new Map<string, number>();
  const bajo = new Map<string, number>();
  const enPila = new Set<string>();
  const pila: string[] = [];
  const resultado: string[][] = [];

  const visitar = (v: string): void => {
    indice.set(v, contador);
    bajo.set(v, contador);
    contador += 1;
    pila.push(v);
    enPila.add(v);
    for (const w of vecinos.get(v) ?? []) {
      if (!indice.has(w)) {
        visitar(w);
        bajo.set(v, Math.min(bajo.get(v)!, bajo.get(w)!));
      } else if (enPila.has(w)) {
        bajo.set(v, Math.min(bajo.get(v)!, indice.get(w)!));
      }
    }
    if (bajo.get(v) === indice.get(v)) {
      const componente: string[] = [];
      let w: string;
      do {
        w = pila.pop()!;
        enPila.delete(w);
        componente.push(w);
      } while (w !== v);
      resultado.push(componente.sort());
    }
  };

  for (const n of [...nodos].sort()) {
    if (!indice.has(n)) visitar(n);
  }
  return resultado;
}

/** Orden topologico: una tabla sale cuando ya salieron todas las que la referencian. */
export function ordenTopologico(
  nodos: string[],
  aristas: Array<{ desde: string; hasta: string }>,
): string[] | null {
  const pendientes = new Map<string, Set<string>>();
  for (const n of nodos) pendientes.set(n, new Set());
  for (const a of aristas) pendientes.get(a.hasta)?.add(a.desde);

  const salida: string[] = [];
  const restantes = new Set(nodos);
  while (restantes.size > 0) {
    const listos = [...restantes]
      .filter((n) => pendientes.get(n)!.size === 0)
      .sort();
    if (listos.length === 0) return null;
    const siguiente = listos[0];
    salida.push(siguiente);
    restantes.delete(siguiente);
    for (const p of pendientes.values()) p.delete(siguiente);
  }
  return salida;
}

// ---------------------------------------------------------------------------
// Plan
// ---------------------------------------------------------------------------

export function construirPlan(esquema: Esquema): PlanReinicio {
  const existentes = new Set(esquema.tablas);
  const reglas = [...esquema.tablas].sort().map(clasificarTabla);
  const porNombre = new Map(reglas.map((r) => [r.nombre, r]));
  const errores: string[] = [];

  const conservadasAusentes = [
    ...Object.keys(TABLAS_CONSERVADAS),
    ...Object.keys(TABLAS_FILTRADAS),
  ]
    .filter((t) => !existentes.has(t))
    .sort();

  if (!existentes.has('usuarios')) {
    errores.push(
      'No existe la tabla "usuarios": la base no parece la de la aplicacion.',
    );
  }

  const nodos = reglas
    .filter((r) => r.politica === 'borrar' || r.politica === 'filtrar')
    .map((r) => r.nombre);
  const esNodo = new Set(nodos);

  const aristas: Arista[] = [];
  const autorreferencias: FkEsquema[] = [];
  for (const fk of esquema.fks) {
    if (!esNodo.has(fk.tabla) || !esNodo.has(fk.tablaRef)) continue;
    if (fk.tabla === fk.tablaRef) {
      // Un solo DELETE resuelve la autorreferencia, salvo con RESTRICT: ahi la
      // comprobacion es inmediata por fila y el orden interno importa.
      if (fk.regla === 'r') {
        if (fk.anulable) autorreferencias.push(fk);
        else {
          errores.push(
            `Autorreferencia RESTRICT no anulable en ${fk.tabla}.${fk.columnas.join(',')} (${fk.nombre}): no se puede borrar de forma segura.`,
          );
        }
      }
      continue;
    }
    aristas.push({ desde: fk.tabla, hasta: fk.tablaRef, fk });
  }
  for (const regla of reglas) {
    if (regla.politica !== 'filtrar') continue;
    for (const dep of regla.dependeDe) {
      if (esNodo.has(dep) && dep !== regla.nombre) {
        aristas.push({ desde: regla.nombre, hasta: dep });
      }
    }
  }

  // Ciclos: se rompen anulando, de una en una, una FK anulable dentro del
  // componente, hasta que el grafo es un DAG. Se elige siempre la primera por
  // nombre para que el plan sea el mismo en cada ejecucion.
  const rompeCiclos: FkEsquema[] = [];
  let vivas = [...aristas];
  for (;;) {
    const ciclicos = componentesConexos(nodos, vivas)
      .filter((c) => c.length > 1)
      .sort((a, b) => a[0].localeCompare(b[0]));
    if (ciclicos.length === 0) break;
    const componente = new Set(ciclicos[0]);
    const candidatas = vivas
      .filter(
        (a) =>
          a.fk &&
          a.fk.anulable &&
          componente.has(a.desde) &&
          componente.has(a.hasta),
      )
      .sort((a, b) =>
        `${a.fk!.tabla}.${a.fk!.nombre}`.localeCompare(
          `${b.fk!.tabla}.${b.fk!.nombre}`,
        ),
      );
    if (candidatas.length === 0) {
      errores.push(
        `Ciclo de llaves foraneas sin ninguna columna anulable para romperlo: ${[...componente].join(', ')}.`,
      );
      break;
    }
    const elegida = candidatas[0].fk!;
    rompeCiclos.push(elegida);
    vivas = vivas.filter((a) => a.fk !== elegida);
  }

  const orden = ordenTopologico(nodos, vivas) ?? [];
  if (orden.length !== nodos.length && errores.length === 0) {
    errores.push('No se pudo calcular un orden de borrado.');
  }

  const fksSobrevivientes = esquema.fks
    .filter((fk) => {
      const hija = porNombre.get(fk.tabla);
      const padre = porNombre.get(fk.tablaRef);
      if (!hija || !padre) return false;
      if (fk.tabla === fk.tablaRef) return false;
      const sobrevive =
        hija.politica === 'conservar' || hija.politica === 'filtrar';
      const seBorra =
        padre.politica === 'borrar' || padre.politica === 'filtrar';
      return sobrevive && seBorra;
    })
    .sort((a, b) =>
      `${a.tabla}.${a.nombre}`.localeCompare(`${b.tabla}.${b.nombre}`),
    );

  const secuencias = esquema.secuencias.filter(
    (s) => porNombre.get(s.tabla)?.politica === 'borrar',
  );

  return {
    reglas,
    orden,
    conservadasAusentes,
    fksSobrevivientes,
    rompeCiclos,
    autorreferencias,
    secuencias,
    errores,
  };
}

// ---------------------------------------------------------------------------
// Salvaguardas de ejecucion
// ---------------------------------------------------------------------------

export const FRASE_DE_REINICIO = 'REINICIAR PRODUCCION';
export const VARIABLE_FRASE = 'REINICIO_FRASE';

export interface DestinoBase {
  host: string;
  puerto: number | string;
  base: string;
  usuario: string;
}

const HOSTS_LOCALES = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export function esHostLocal(host: string): boolean {
  return HOSTS_LOCALES.has(host.trim().toLowerCase());
}

export function valorDeBandera(argv: string[], nombre: string): string | null {
  const prefijo = `${nombre}=`;
  const encontrado = argv.find((a) => a.startsWith(prefijo));
  return encontrado === undefined ? null : encontrado.slice(prefijo.length);
}

/**
 * Condiciones de la ejecucion real. Devuelve los errores; vacio significa que
 * se puede continuar. Se evalua ANTES de abrir ninguna conexion.
 */
export function evaluarSalvaguardas(input: {
  argv: string[];
  env: Record<string, string | undefined>;
  destino: DestinoBase;
}): string[] {
  const { argv, env, destino } = input;
  const errores: string[] = [];
  const bandera = (n: string): boolean => argv.includes(n);

  if (!bandera('--confirmar')) {
    errores.push('Falta --confirmar.');
  }

  const remoto = !esHostLocal(destino.host);
  if (
    (env.NODE_ENV === 'production' || remoto) &&
    !bandera('--en-produccion')
  ) {
    errores.push(
      `Falta --en-produccion: el destino ${remoto ? `no es local (${destino.host})` : 'corre con NODE_ENV=production'}.`,
    );
  }

  if (!bandera('--respaldo-hecho')) {
    errores.push(
      'Falta --respaldo-hecho: declara que hiciste un pg_dump reciente y verificaste que se puede restaurar.',
    );
  }

  const frase = valorDeBandera(argv, '--frase') ?? env[VARIABLE_FRASE] ?? '';
  if (frase !== FRASE_DE_REINICIO) {
    errores.push(
      `Falta la frase exacta: --frase="${FRASE_DE_REINICIO}" (o la variable ${VARIABLE_FRASE}).`,
    );
  }

  const base = valorDeBandera(argv, '--base');
  if (base === null || base === '') {
    errores.push(
      `Falta --base=<nombre>: debe ser el nombre de la base destino (${destino.base}).`,
    );
  } else if (base !== destino.base) {
    errores.push(
      `--base="${base}" no coincide con la base destino real "${destino.base}". No se borra nada.`,
    );
  }

  return errores;
}

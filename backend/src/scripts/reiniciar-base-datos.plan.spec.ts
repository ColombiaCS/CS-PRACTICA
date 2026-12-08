import {
  FRASE_DE_REINICIO,
  clasificarTabla,
  componentesConexos,
  construirPlan,
  esHostLocal,
  evaluarSalvaguardas,
  ordenTopologico,
  sqlAnularApuntadas,
  sqlAnularCondenadas,
  sqlCondenada,
  sqlContarApuntadas,
  sqlEliminar,
  sqlSobrevive,
  type Esquema,
  type FkEsquema,
} from './reiniciar-base-datos.plan';

const fk = (
  tabla: string,
  columna: string,
  tablaRef: string,
  extra: Partial<FkEsquema> = {},
): FkEsquema => ({
  nombre: `fk_${tabla}_${columna}`,
  tabla,
  columnas: [columna],
  tablaRef,
  columnasRef: ['id'],
  regla: 'a',
  anulable: false,
  ...extra,
});

const esquema = (
  tablas: string[],
  fks: FkEsquema[],
  secuencias: Esquema['secuencias'] = [],
): Esquema => ({ tablas, fks, secuencias });

describe('clasificarTabla (lista blanca)', () => {
  it('conserva solo lo nombrado', () => {
    for (const t of [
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
      'ajustes_de_acceso_cliente',
    ]) {
      expect(clasificarTabla(t).politica).toBe('conservar');
    }
  });

  it('filtra por fila las tablas mixtas y las cuentas de acceso', () => {
    for (const t of [
      'usuarios',
      'clientes',
      'auth_sessions',
      'user_preferences',
      'verificaciones_correo',
      'verificaciones_telefono',
      'accesos_de_cliente',
    ]) {
      const regla = clasificarTabla(t);
      expect(regla.politica).toBe('filtrar');
      expect(regla.conservarDonde).toBeTruthy();
    }
  });

  it('nunca toca las tablas de sistema', () => {
    for (const t of ['migrations', 'typeorm_metadata', 'pg_algo']) {
      expect(clasificarTabla(t).politica).toBe('sistema');
    }
  });

  it('trata como borrable cualquier tabla desconocida, incluidas las futuras', () => {
    for (const t of [
      'servicios',
      'empleadas',
      'tabla_nueva_de_una_migracion',
    ]) {
      expect(clasificarTabla(t).politica).toBe('borrar');
    }
  });

  it('conserva solo admin, auditor y cliente en usuarios', () => {
    const sql = clasificarTabla('usuarios').conservarDonde!;
    expect(sql).toContain("'admin'");
    expect(sql).toContain("'auditor'");
    expect(sql).toContain("'cliente'");
    expect(sql).not.toContain("'jefe'");
    expect(sql).not.toContain("'chofer'");
    expect(sql).not.toContain("'empleada'");
  });

  it('las preferencias son solo de admin y auditor, no de clientes', () => {
    const sql = clasificarTabla('user_preferences').conservarDonde!;
    expect(sql).toContain("'admin', 'auditor'");
    expect(sql).not.toContain("'cliente'");
  });
});

describe('SQL de filas', () => {
  const usuarios = clasificarTabla('usuarios');

  it('borra con IS NOT TRUE: un predicado NULL no puede salvar una fila por omision', () => {
    const clientes = clasificarTabla('clientes');
    expect(sqlCondenada(clientes)).toMatch(/\) IS NOT TRUE$/);
    expect(sqlSobrevive(clientes)).toMatch(/\) IS TRUE$/);
    expect(sqlEliminar(clientes)).toBe(
      `DELETE FROM "clientes" WHERE ${sqlCondenada(clientes)}`,
    );
  });

  it('nunca emite TRUNCATE ni CASCADE', () => {
    const todo = [
      sqlEliminar(usuarios),
      sqlEliminar(clasificarTabla('servicios')),
      sqlCondenada(usuarios),
    ].join(' ');
    expect(todo).not.toMatch(/TRUNCATE|CASCADE/i);
  });

  it('una tabla conservada no se borra jamas', () => {
    const conservada = clasificarTabla('zonas_tarifa');
    expect(sqlCondenada(conservada)).toBe('FALSE');
    expect(sqlSobrevive(conservada)).toBe('TRUE');
  });

  it('anula solo filas que sobreviven y apuntan a una fila condenada', () => {
    const f = fk('transport_settings', 'updated_by_user_id', 'usuarios', {
      anulable: true,
      regla: 'n',
    });
    const sql = sqlAnularApuntadas(
      f,
      clasificarTabla('transport_settings'),
      usuarios,
    );
    expect(sql).toMatch(
      /^UPDATE "transport_settings" SET "updated_by_user_id" = NULL/,
    );
    expect(sql).toContain('IS NOT TRUE');
    expect(
      sqlContarApuntadas(f, clasificarTabla('transport_settings'), usuarios),
    ).toContain('count(*)');
  });

  it('anula la llave de un ciclo solo en filas condenadas', () => {
    const f = fk('a', 'b_id', 'b', { anulable: true });
    expect(sqlAnularCondenadas(f, clasificarTabla('a'))).toBe(
      'UPDATE "a" SET "b_id" = NULL WHERE TRUE',
    );
    expect(sqlAnularCondenadas(f, clasificarTabla('zonas_tarifa'))).toContain(
      'WHERE FALSE',
    );
  });
});

describe('grafo', () => {
  it('ordena hojas primero', () => {
    const orden = ordenTopologico(
      ['padre', 'hijo', 'nieto'],
      [
        { desde: 'hijo', hasta: 'padre' },
        { desde: 'nieto', hasta: 'hijo' },
      ],
    );
    expect(orden).toEqual(['nieto', 'hijo', 'padre']);
  });

  it('devuelve null si hay ciclo', () => {
    expect(
      ordenTopologico(
        ['a', 'b'],
        [
          { desde: 'a', hasta: 'b' },
          { desde: 'b', hasta: 'a' },
        ],
      ),
    ).toBeNull();
  });

  it('encuentra componentes conexos', () => {
    const c = componentesConexos(
      ['a', 'b', 'c'],
      [
        { desde: 'a', hasta: 'b' },
        { desde: 'b', hasta: 'a' },
        { desde: 'c', hasta: 'a' },
      ],
    );
    expect(c.filter((x) => x.length > 1)).toEqual([['a', 'b']]);
  });
});

describe('construirPlan', () => {
  const base = [
    'usuarios',
    'clientes',
    'empleadas',
    'servicios',
    'viajes',
    'loyalty_tiers',
    'migrations',
  ];
  const fks = [
    fk('clientes', 'usuario_id', 'usuarios', { anulable: true, regla: 'n' }),
    fk('empleadas', 'usuario_id', 'usuarios', { regla: 'c' }),
    fk('servicios', 'cliente_id', 'clientes', { anulable: true, regla: 'r' }),
    fk('servicios', 'empleada_id', 'empleadas', { regla: 'r' }),
    fk('viajes', 'servicio_id', 'servicios', { regla: 'c' }),
  ];

  it('borra hijas antes que padres y usuarios al final', () => {
    const plan = construirPlan(esquema(base, fks));
    expect(plan.errores).toEqual([]);
    const pos = (t: string) => plan.orden.indexOf(t);
    expect(pos('viajes')).toBeLessThan(pos('servicios'));
    expect(pos('servicios')).toBeLessThan(pos('empleadas'));
    expect(pos('servicios')).toBeLessThan(pos('clientes'));
    expect(pos('clientes')).toBeLessThan(pos('usuarios'));
    expect(pos('empleadas')).toBeLessThan(pos('usuarios'));
  });

  it('no incluye en el orden las tablas conservadas ni las de sistema', () => {
    const plan = construirPlan(esquema(base, fks));
    expect(plan.orden).not.toContain('loyalty_tiers');
    expect(plan.orden).not.toContain('migrations');
  });

  it('detecta FKs de tablas conservadas hacia filas que se borran', () => {
    const plan = construirPlan(
      esquema(
        [...base, 'transport_settings', 'zonas_tarifa'],
        [
          ...fks,
          fk('transport_settings', 'updated_by_user_id', 'usuarios', {
            anulable: true,
            regla: 'n',
          }),
          fk('zonas_tarifa', 'creada_por', 'empleadas'),
          // Filtrada hacia filtrada tambien cuenta: se cuentan filas en ejecucion.
          fk('clientes', 'usuario_id', 'usuarios', { nombre: 'otra' }),
        ],
      ),
    );
    const nombres = plan.fksSobrevivientes.map(
      (f) => `${f.tabla}.${f.columnas[0]}`,
    );
    expect(nombres).toContain('transport_settings.updated_by_user_id');
    expect(nombres).toContain('zonas_tarifa.creada_por');
    const noAnulable = plan.fksSobrevivientes.find(
      (f) => f.tabla === 'zonas_tarifa',
    )!;
    expect(noAnulable.anulable).toBe(false);
  });

  it('no marca como sobrevivientes las FKs de tablas que se borran', () => {
    const plan = construirPlan(esquema(base, fks));
    expect(plan.fksSobrevivientes.map((f) => f.tabla)).not.toContain('viajes');
  });

  it('rompe un ciclo anulando una columna anulable, determinista', () => {
    const tablas = ['usuarios', 'a', 'b'];
    const ciclo = [
      fk('a', 'b_id', 'b', { anulable: true }),
      fk('b', 'a_id', 'a'),
    ];
    const uno = construirPlan(esquema(tablas, ciclo));
    const dos = construirPlan(
      esquema([...tablas].reverse(), [...ciclo].reverse()),
    );
    expect(uno.errores).toEqual([]);
    expect(uno.rompeCiclos.map((f) => f.nombre)).toEqual(['fk_a_b_id']);
    expect(uno.orden).toEqual(dos.orden);
    // Con a.b_id anulada, b (que apunta a a) se borra primero y a despues.
    expect(uno.orden.indexOf('b')).toBeLessThan(uno.orden.indexOf('a'));
  });

  it('un ciclo sin columna anulable es un error y no un orden inventado', () => {
    const plan = construirPlan(
      esquema(
        ['usuarios', 'a', 'b'],
        [fk('a', 'b_id', 'b'), fk('b', 'a_id', 'a')],
      ),
    );
    expect(plan.errores.join(' ')).toMatch(/Ciclo/);
  });

  it('autorreferencia: RESTRICT anulable se anula, NO ACTION se deja a un solo DELETE', () => {
    const plan = construirPlan(
      esquema(
        ['usuarios', 'servicios', 'registros'],
        [
          fk('servicios', 'previo_id', 'servicios', {
            anulable: true,
            regla: 'n',
          }),
          fk('registros', 'ajusta_id', 'registros', {
            anulable: true,
            regla: 'r',
          }),
        ],
      ),
    );
    expect(plan.errores).toEqual([]);
    expect(plan.autorreferencias.map((f) => f.tabla)).toEqual(['registros']);
    expect(plan.orden).toEqual(
      expect.arrayContaining(['servicios', 'registros']),
    );
  });

  it('autorreferencia RESTRICT no anulable aborta', () => {
    const plan = construirPlan(
      esquema(['usuarios', 'x'], [fk('x', 'padre_id', 'x', { regla: 'r' })]),
    );
    expect(plan.errores.join(' ')).toMatch(/Autorreferencia/);
  });

  it('las filtradas se borran antes que las tablas que sus predicados consultan', () => {
    const plan = construirPlan(
      esquema(
        ['usuarios', 'clientes', 'verificaciones_telefono', 'auth_sessions'],
        [],
      ),
    );
    const pos = (t: string) => plan.orden.indexOf(t);
    expect(pos('verificaciones_telefono')).toBeLessThan(pos('clientes'));
    expect(pos('clientes')).toBeLessThan(pos('usuarios'));
    expect(pos('auth_sessions')).toBeLessThan(pos('usuarios'));
  });

  it('reinicia solo secuencias de tablas que se vacian', () => {
    const plan = construirPlan(
      esquema(
        [...base, 'realtime_outbox'],
        [],
        [
          { secuencia: 'realtime_outbox_id_seq', tabla: 'realtime_outbox' },
          { secuencia: 'migrations_id_seq', tabla: 'migrations' },
          { secuencia: 'loyalty_seq', tabla: 'loyalty_tiers' },
        ],
      ),
    );
    expect(plan.secuencias.map((s) => s.secuencia)).toEqual([
      'realtime_outbox_id_seq',
    ]);
  });

  it('avisa de las tablas de la lista blanca que faltan', () => {
    const plan = construirPlan(esquema(['usuarios'], []));
    expect(plan.conservadasAusentes).toContain('zonas_tarifa');
  });

  it('sin tabla usuarios no hay plan', () => {
    expect(construirPlan(esquema(['servicios'], [])).errores.length).toBe(1);
  });
});

describe('evaluarSalvaguardas', () => {
  const destino = {
    host: 'db',
    puerto: 5432,
    base: 'colombia_sexys',
    usuario: 'app',
  };
  const completo = [
    '--confirmar',
    '--en-produccion',
    '--respaldo-hecho',
    '--base=colombia_sexys',
    `--frase=${FRASE_DE_REINICIO}`,
  ];

  it('acepta cuando estan todas', () => {
    expect(evaluarSalvaguardas({ argv: completo, env: {}, destino })).toEqual(
      [],
    );
  });

  it.each([
    ['--confirmar', /--confirmar/],
    ['--en-produccion', /--en-produccion/],
    ['--respaldo-hecho', /--respaldo-hecho/],
    ['--base=colombia_sexys', /--base/],
    [`--frase=${FRASE_DE_REINICIO}`, /frase/],
  ])('aborta sin %s', (quitar, patron) => {
    const errores = evaluarSalvaguardas({
      argv: completo.filter((a) => a !== quitar),
      env: {},
      destino,
    });
    expect(errores.length).toBeGreaterThan(0);
    expect(errores.join(' ')).toMatch(patron);
  });

  it('rechaza una frase distinta, aunque sea en minusculas', () => {
    const errores = evaluarSalvaguardas({
      argv: [...completo.slice(0, 4), '--frase=reiniciar produccion'],
      env: {},
      destino,
    });
    expect(errores.join(' ')).toMatch(/frase/);
  });

  it('acepta la frase por variable de entorno', () => {
    const errores = evaluarSalvaguardas({
      argv: completo.slice(0, 4),
      env: { REINICIO_FRASE: FRASE_DE_REINICIO },
      destino,
    });
    expect(errores).toEqual([]);
  });

  it('rechaza una --base que no es la del destino', () => {
    const errores = evaluarSalvaguardas({
      argv: [...completo.slice(0, 3), '--base=otra', completo[4]],
      env: {},
      destino,
    });
    expect(errores.join(' ')).toMatch(/no coincide/);
  });

  it('en local y fuera de produccion no exige --en-produccion', () => {
    const errores = evaluarSalvaguardas({
      argv: completo.filter((a) => a !== '--en-produccion'),
      env: { NODE_ENV: 'test' },
      destino: { ...destino, host: '127.0.0.1' },
    });
    expect(errores).toEqual([]);
  });

  it('con NODE_ENV=production exige --en-produccion aunque el host sea local', () => {
    const errores = evaluarSalvaguardas({
      argv: completo.filter((a) => a !== '--en-produccion'),
      env: { NODE_ENV: 'production' },
      destino: { ...destino, host: 'localhost' },
    });
    expect(errores.join(' ')).toMatch(/--en-produccion/);
  });

  it('reconoce los hosts locales', () => {
    expect(esHostLocal('localhost')).toBe(true);
    expect(esHostLocal('127.0.0.1')).toBe(true);
    expect(esHostLocal('db')).toBe(false);
    expect(esHostLocal('10.0.0.5')).toBe(false);
  });
});

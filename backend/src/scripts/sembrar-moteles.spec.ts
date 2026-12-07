import * as fs from 'fs';
import * as path from 'path';
import {
  sembrarMoteles,
  validarFilas,
  type FilaDeMotel,
} from './sembrar-moteles';

/**
 * Base de mentira en memoria: entiende solo las tres consultas del script
 * (buscar por nombre, insertar, actualizar). Basta para comprobar el upsert, el
 * dry-run y la idempotencia sin PostgreSQL.
 */
function baseFalsa(inicial: Array<Record<string, unknown>> = []) {
  const filas = [...inicial];
  const escrituras: string[] = [];
  return {
    filas,
    escrituras,
    query: jest.fn((sql: string, params: unknown[] = []) => {
      if (sql.trim().startsWith('SELECT')) {
        const nombre = String(params[0]).toLowerCase();
        return Promise.resolve(
          filas.filter((f) => String(f.name).toLowerCase() === nombre),
        );
      }
      if (sql.trim().startsWith('INSERT')) {
        escrituras.push('insert');
        const [name, address, latitude, longitude, cargo, vetoed, motivo] =
          params;
        filas.push({
          id: `id-${filas.length + 1}`,
          name,
          address,
          latitude,
          longitude,
          transport_charge: cargo,
          vetoed,
          vetoed_reason: motivo,
        });
        return Promise.resolve([]);
      }
      escrituras.push('update');
      const [id, address, latitude, longitude, cargo, vetoed, motivo] = params;
      Object.assign(
        filas.find((f) => f.id === id)!,
        {
          address,
          latitude,
          longitude,
          transport_charge: cargo,
          vetoed,
          vetoed_reason: motivo,
        },
      );
      return Promise.resolve([]);
    }),
  };
}

const FILAS: FilaDeMotel[] = [
  {
    nombre: 'Motel Uno',
    direccion: 'Calle 1',
    lat: 20.5,
    lng: -100.4,
    cargo: 600,
  },
  {
    nombre: 'Motel Local',
    direccion: 'Calle 2',
    lat: 20.6,
    lng: -100.3,
    cargo: 0,
  },
  {
    nombre: 'Motel Malo',
    direccion: 'Calle 3',
    lat: 20.7,
    lng: -100.2,
    cargo: 900,
    vetado: true,
    motivoVeto: 'Vetado por la operación',
  },
];

describe('sembrarMoteles', () => {
  it('crea las filas nuevas con cargo y veto', async () => {
    const db = baseFalsa();

    const resumen = await sembrarMoteles(db, FILAS, { dryRun: false });

    expect(resumen.creados).toHaveLength(3);
    expect(db.filas.find((f) => f.name === 'Motel Malo')).toMatchObject({
      vetoed: true,
      vetoed_reason: 'Vetado por la operación',
    });
    expect(db.filas.find((f) => f.name === 'Motel Local')).toMatchObject({
      transport_charge: 0,
      vetoed: false,
    });
  });

  it('con dry-run informa lo que haria y no escribe', async () => {
    const db = baseFalsa();

    const resumen = await sembrarMoteles(db, FILAS, { dryRun: true });

    expect(resumen.creados).toHaveLength(3);
    expect(db.escrituras).toEqual([]);
    expect(db.filas).toHaveLength(0);
  });

  it('es idempotente: la segunda corrida no cambia nada', async () => {
    const db = baseFalsa();
    await sembrarMoteles(db, FILAS, { dryRun: false });
    db.escrituras.length = 0;

    const segunda = await sembrarMoteles(db, FILAS, { dryRun: false });

    expect(segunda.creados).toEqual([]);
    expect(segunda.actualizados).toEqual([]);
    expect(segunda.sinCambios).toHaveLength(3);
    expect(db.escrituras).toEqual([]);
    expect(db.filas).toHaveLength(3);
  });

  it('empareja por nombre sin distinguir mayusculas y actualiza el cargo', async () => {
    const db = baseFalsa([
      {
        id: 'x',
        name: 'MOTEL UNO',
        address: 'Calle 1',
        latitude: '20.5000000',
        longitude: '-100.4000000',
        transport_charge: '500.00',
        vetoed: false,
        vetoed_reason: null,
      },
    ]);

    const resumen = await sembrarMoteles(db, [FILAS[0]], { dryRun: false });

    expect(resumen.actualizados).toEqual(['Motel Uno']);
    expect(db.filas).toHaveLength(1);
    expect(db.filas[0].transport_charge).toBe(600);
  });

  it('no toca lugares que no estan en el archivo', async () => {
    const ajeno = {
      id: 'ajeno',
      name: 'Otro Lugar',
      address: 'X',
      latitude: 1,
      longitude: 1,
      transport_charge: 0,
      vetoed: false,
      vetoed_reason: null,
    };
    const db = baseFalsa([{ ...ajeno }]);

    await sembrarMoteles(db, FILAS, { dryRun: false });

    expect(db.filas.find((f) => f.id === 'ajeno')).toEqual(ajeno);
  });

  it('un archivo sin veto no levanta uno puesto desde el panel', async () => {
    const db = baseFalsa([
      {
        id: 'x',
        name: 'Motel Uno',
        address: 'Calle 1',
        latitude: 20.5,
        longitude: -100.4,
        transport_charge: 600,
        vetoed: true,
        vetoed_reason: 'Veto puesto a mano',
      },
    ]);

    const resumen = await sembrarMoteles(db, [FILAS[0]], { dryRun: false });

    expect(resumen.vetosConservados).toEqual(['Motel Uno']);
    expect(db.filas[0]).toMatchObject({
      vetoed: true,
      vetoed_reason: 'Veto puesto a mano',
    });
  });

  it('un archivo invalido aborta sin escribir nada', async () => {
    const db = baseFalsa();
    const malas = [
      ...FILAS,
      { ...FILAS[0], nombre: 'MOTEL UNO' },
      { ...FILAS[1], nombre: 'Sin motivo', vetado: true, motivoVeto: 'corto' },
      { ...FILAS[1], nombre: 'Cargo raro', cargo: 10.005 },
    ];

    await expect(sembrarMoteles(db, malas, { dryRun: false })).rejects.toThrow(
      /nombre repetido/,
    );
    expect(db.query).not.toHaveBeenCalled();
  });
});

describe('validarFilas', () => {
  it('el ejemplo que se entrega es valido', () => {
    const ruta = path.join(__dirname, 'datos', 'moteles.ejemplo.json');
    const filas = JSON.parse(fs.readFileSync(ruta, 'utf8')) as unknown;
    expect(validarFilas(filas)).toEqual([]);
    expect(filas).toHaveLength(3);
  });

  it('rechaza coordenadas fuera de rango y lo que no es un arreglo', () => {
    expect(validarFilas({})).toHaveLength(1);
    const errores = validarFilas([{ ...FILAS[0], lat: 120, lng: NaN }]);
    expect(errores.join(' ')).toMatch(/latitud/);
    expect(errores.join(' ')).toMatch(/longitud/);
  });
});

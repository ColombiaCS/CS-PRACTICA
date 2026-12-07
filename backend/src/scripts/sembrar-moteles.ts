/**
 * Carga la lista de moteles y hoteles (con su cargo de transporte y sus
 * vetos) en `preset_service_locations` a partir de un JSON.
 *
 * FORMATO DEL JSON: un arreglo de `FilaDeMotel`.
 *   nombre       texto, 1 a 80 caracteres. Es la clave del upsert, sin
 *                distinguir mayusculas.
 *   direccion    texto, 1 a 240 caracteres.
 *   lat, lng     coordenadas reales del lugar (este script no las inventa ni
 *                las busca). Latitud -90..90, longitud -180..180.
 *   cargo        cargo de transporte al cliente por ir a ese lugar; 0 es sin
 *                cargo (moteles locales). Maximo 2 decimales.
 *   vetado       opcional. `true` veta el lugar. `false` u omitido NO levanta
 *                un veto que ya exista: quitarlo se hace desde el panel, con
 *                motivo, para que una recarga del archivo no deshaga una
 *                decision tomada a mano.
 *   motivoVeto   obligatorio (10 a 240 caracteres) si `vetado` es `true`.
 * Ejemplo en `datos/moteles.ejemplo.json`.
 *
 * REGLAS
 * - Upsert por nombre: crea los que no existen y actualiza direccion,
 *   coordenadas, cargo y veto de los que si. No toca `active` ni `sort_order`
 *   de los existentes, ni ningun lugar que no este en el archivo.
 * - Idempotente: correrlo dos veces deja la base igual y la segunda vez dice
 *   "sin cambios".
 * - Se valida TODO el archivo antes de escribir; un error aborta sin tocar nada.
 * - Todo va en una transaccion.
 *
 * USO desde `backend/`:
 *   corepack pnpm build
 *   node dist/scripts/sembrar-moteles.js --archivo=ruta/moteles.json --dry-run
 *   node dist/scripts/sembrar-moteles.js --archivo=ruta/moteles.json
 * `--dry-run` calcula lo que haria sin escribir.
 */

import * as fs from 'fs';
import { AppDataSource } from '../data-source';
import { fromCents, toCents } from '../common/money';

export interface FilaDeMotel {
  nombre: string;
  direccion: string;
  lat: number;
  lng: number;
  cargo: number;
  vetado?: boolean;
  motivoVeto?: string;
}

/** Lo minimo que se usa de un `QueryRunner`; permite probar sin base. */
export interface EjecutorDeConsultas {
  query(sql: string, params?: unknown[]): Promise<unknown>;
}

export interface ResumenDeCarga {
  creados: string[];
  actualizados: string[];
  sinCambios: string[];
  /** En la base siguen vetados aunque el archivo no los veta. */
  vetosConservados: string[];
}

interface FilaExistente {
  id: string;
  name: string;
  address: string;
  latitude: string | number;
  longitude: string | number;
  transport_charge: string | number;
  vetoed: boolean;
  vetoed_reason: string | null;
}

/** Valida el archivo entero; devuelve los errores en espanol, uno por fila. */
export function validarFilas(filas: unknown): string[] {
  if (!Array.isArray(filas)) {
    return ['El archivo debe ser un arreglo de filas.'];
  }
  const errores: string[] = [];
  const vistos = new Map<string, number>();
  filas.forEach((cruda, i) => {
    const n = i + 1;
    const f = (cruda ?? {}) as Partial<FilaDeMotel>;
    const donde = `Fila ${n}${typeof f.nombre === 'string' ? ` (${f.nombre})` : ''}`;
    const nombre = typeof f.nombre === 'string' ? f.nombre.trim() : '';
    if (!nombre || nombre.length > 80) {
      errores.push(`${donde}: el nombre debe tener de 1 a 80 caracteres.`);
    } else {
      const clave = nombre.toLowerCase();
      if (vistos.has(clave)) {
        errores.push(
          `${donde}: nombre repetido con la fila ${vistos.get(clave)}.`,
        );
      }
      vistos.set(clave, n);
    }
    const direccion = typeof f.direccion === 'string' ? f.direccion.trim() : '';
    if (!direccion || direccion.length > 240) {
      errores.push(`${donde}: la dirección debe tener de 1 a 240 caracteres.`);
    }
    if (!Number.isFinite(f.lat) || f.lat! < -90 || f.lat! > 90) {
      errores.push(`${donde}: latitud inválida.`);
    }
    if (!Number.isFinite(f.lng) || f.lng! < -180 || f.lng! > 180) {
      errores.push(`${donde}: longitud inválida.`);
    }
    if (
      !Number.isFinite(f.cargo) ||
      f.cargo! < 0 ||
      f.cargo! > 100000 ||
      Math.abs(f.cargo! * 100 - Math.round(f.cargo! * 100)) > 1e-6
    ) {
      errores.push(
        `${donde}: el cargo debe ser de 0 a 100000 con máximo 2 decimales.`,
      );
    }
    if (f.vetado === true) {
      const motivo =
        typeof f.motivoVeto === 'string' ? f.motivoVeto.trim() : '';
      if (motivo.length < 10 || motivo.length > 240) {
        errores.push(
          `${donde}: un lugar vetado necesita motivoVeto de 10 a 240 caracteres.`,
        );
      }
    }
  });
  return errores;
}

const mismo = (a: string | number, b: number): boolean =>
  Math.abs(Number(a) - b) < 1e-7;

export async function sembrarMoteles(
  db: EjecutorDeConsultas,
  filas: FilaDeMotel[],
  opciones: { dryRun: boolean },
): Promise<ResumenDeCarga> {
  const errores = validarFilas(filas);
  if (errores.length) {
    throw new Error(`El archivo no es válido:\n- ${errores.join('\n- ')}`);
  }

  const resumen: ResumenDeCarga = {
    creados: [],
    actualizados: [],
    sinCambios: [],
    vetosConservados: [],
  };

  for (const fila of filas) {
    const nombre = fila.nombre.trim();
    const direccion = fila.direccion.trim();
    const cargo = fromCents(toCents(fila.cargo));
    const motivo = fila.vetado ? fila.motivoVeto!.trim() : null;

    const existentes = (await db.query(
      `SELECT id, name, address, latitude, longitude, transport_charge,
              vetoed, vetoed_reason
         FROM preset_service_locations
        WHERE lower(name) = lower($1)`,
      [nombre],
    )) as FilaExistente[];
    const actual = existentes[0];

    if (!actual) {
      resumen.creados.push(nombre);
      if (!opciones.dryRun) {
        await db.query(
          `INSERT INTO preset_service_locations
             (name, address, latitude, longitude, transport_charge,
              vetoed, vetoed_reason, vetoed_at, active)
           VALUES ($1, $2, $3, $4, $5, $6::boolean, $7,
                   CASE WHEN $6::boolean THEN now() END, true)`,
          [nombre, direccion, fila.lat, fila.lng, cargo, !!fila.vetado, motivo],
        );
      }
      continue;
    }

    // Un archivo sin veto no levanta uno puesto desde el panel.
    const vetoFinal = fila.vetado ? true : actual.vetoed;
    const motivoFinal = fila.vetado ? motivo : actual.vetoed_reason;
    if (actual.vetoed && !fila.vetado) resumen.vetosConservados.push(nombre);

    const igual =
      actual.address === direccion &&
      mismo(actual.latitude, fila.lat) &&
      mismo(actual.longitude, fila.lng) &&
      toCents(actual.transport_charge) === toCents(cargo) &&
      actual.vetoed === vetoFinal &&
      (actual.vetoed_reason ?? null) === (motivoFinal ?? null);
    if (igual) {
      resumen.sinCambios.push(nombre);
      continue;
    }

    resumen.actualizados.push(nombre);
    if (!opciones.dryRun) {
      // `vetoed_at` solo se estampa al pasar de no vetado a vetado.
      await db.query(
        `UPDATE preset_service_locations
            SET address = $2, latitude = $3, longitude = $4,
                transport_charge = $5, vetoed = $6::boolean,
                vetoed_reason = $7,
                vetoed_at = CASE
                  WHEN $6::boolean AND NOT vetoed THEN now()
                  WHEN $6::boolean THEN vetoed_at
                END,
                updated_at = now()
          WHERE id = $1`,
        [
          actual.id,
          direccion,
          fila.lat,
          fila.lng,
          cargo,
          vetoFinal,
          motivoFinal,
        ],
      );
    }
  }
  return resumen;
}

export function lineasDeResumen(
  resumen: ResumenDeCarga,
  dryRun: boolean,
): string[] {
  const t = dryRun ? 'Haría' : 'Hecho';
  return [
    `${t}: ${resumen.creados.length} creados, ${resumen.actualizados.length} actualizados, ${resumen.sinCambios.length} sin cambios.`,
    ...resumen.creados.map((n) => `  + ${n}`),
    ...resumen.actualizados.map((n) => `  ~ ${n}`),
    ...resumen.vetosConservados.map(
      (n) => `  ! ${n} sigue vetado en la base (el archivo no lo veta).`,
    ),
  ];
}

async function main(): Promise<void> {
  const dryRun = process.argv.includes('--dry-run');
  const arg = process.argv.find((a) => a.startsWith('--archivo='));
  if (!arg) {
    console.error('Falta --archivo=ruta/al/moteles.json');
    process.exitCode = 1;
    return;
  }
  const ruta = arg.slice('--archivo='.length);
  const filas = JSON.parse(fs.readFileSync(ruta, 'utf8')) as FilaDeMotel[];

  await AppDataSource.initialize();
  const qr = AppDataSource.createQueryRunner();
  await qr.connect();
  await qr.startTransaction();
  try {
    const resumen = await sembrarMoteles(qr, filas, { dryRun });
    await qr.commitTransaction();
    for (const linea of lineasDeResumen(resumen, dryRun)) console.log(linea);
  } catch (error) {
    await qr.rollbackTransaction();
    console.error('FALLO: no se aplicó ningún cambio.');
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  } finally {
    await qr.release();
    await AppDataSource.destroy();
  }
}

/* Solo arranca como script: importarlo desde una prueba no abre conexion. */
if (require.main === module) void main();

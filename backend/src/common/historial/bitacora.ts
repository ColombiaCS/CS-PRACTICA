import type { DataSource } from 'typeorm';
import { APP_TIME_ZONE } from '../locale';
import type { ObjetivoDeCambio } from '../bitacora/atribuir-cambios';
import {
  describirEvento,
  traducirDetalle,
  type CategoriaDelEvento,
  type TonoDelEvento,
} from './eventos';

/**
 * Lo comun a las cuatro fichas (modelo, chofer, jefe y cliente): la forma de
 * un evento de la linea de tiempo y la bitacora que llenan los triggers de la
 * migracion `BitacoraDePersonas` (jornada, ubicacion y cambios de perfil).
 */

export interface EventoDelHistorial {
  at: Date;
  categoria: CategoriaDelEvento;
  titulo: string;
  detalle: string | null;
  servicioId: string | null;
  monto: number | null;
  tono: TonoDelEvento;
}

/** Lo que devuelve cada rama de un UNION de linea de tiempo. */
export interface FilaEvento {
  at: Date;
  clave: string;
  detalle: string | null;
  servicio_id: string | null;
  monto: number | null;
}

export function aEventos(filas: FilaEvento[]): EventoDelHistorial[] {
  return filas.map((fila) => {
    const descripcion = describirEvento(fila.clave);
    return {
      at: fila.at,
      categoria: descripcion.categoria,
      titulo: descripcion.titulo,
      detalle: traducirDetalle(fila.detalle),
      servicioId: fila.servicio_id,
      monto: fila.monto,
      tono: descripcion.tono,
    };
  });
}

/** Junta varias listas de eventos, del mas reciente al mas antiguo, con tope. */
export function mezclarEventos(
  tope: number,
  ...listas: EventoDelHistorial[][]
): { eventos: EventoDelHistorial[]; recortados: boolean } {
  const todos = listas
    .flat()
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  return { eventos: todos.slice(0, tope), recortados: todos.length > tope };
}

export interface DiaDeJornada {
  dia: string;
  abrio: Date | null;
  cerro: Date | null;
  horas: number;
  motivo: string | null;
}

export interface Bitacora {
  /** `null` cuando la persona no tiene usuario (no hay jornada que leer). */
  jornada: {
    diasConJornada: number;
    horasEnJornada: number;
    cierres: number;
    /** Desde cuando hay registro: antes de la migracion no se guardaba. */
    registrosDesde: Date | null;
    dias: DiaDeJornada[];
  } | null;
  ubicaciones: Array<{ at: Date; lat: number; lng: number }>;
  cambios: Array<{
    at: Date;
    titulo: string;
    antes: string | null;
    despues: string | null;
    autor: string | null;
  }>;
}

const ROL_LEGIBLE: Record<string, string> = {
  admin: 'administración',
  jefe: 'jefe',
  empleada: 'modelo',
  chofer: 'chofer',
  cliente: 'cliente',
  auditor: 'auditor',
};

/** Dias de jornada que se pintan en la ficha. */
const DIAS_DE_JORNADA = 30;

/** Puntos de ubicacion que se pintan en la ficha. */
const TOPE_UBICACIONES = 30;

export async function consultarBitacora(
  dataSource: DataSource,
  opciones: {
    usuarioId: string | null;
    ubicacion?: { tipo: 'empleada' | 'chofer'; id: string };
    objetivos: ObjetivoDeCambio[];
  },
): Promise<{ bitacora: Bitacora; eventos: EventoDelHistorial[] }> {
  const { usuarioId, ubicacion } = opciones;
  const objetivos = opciones.objetivos.filter(
    (o): o is { entidad: ObjetivoDeCambio['entidad']; id: string } =>
      Boolean(o.id),
  );

  const [dias, desde, registros, ubicaciones, cambios, accesos] =
    await Promise.all([
      usuarioId
        ? (dataSource.query(
            `WITH ev AS (
               SELECT registrado_at, en_jornada, motivo,
                      LEAD(registrado_at) OVER (ORDER BY registrado_at) AS sig
                 FROM registro_de_jornada
                WHERE usuario_id = $1
                  AND registrado_at > now() - make_interval(days => $3)
             )
             SELECT to_char(registrado_at AT TIME ZONE $2, 'YYYY-MM-DD') AS dia,
                    MIN(registrado_at) FILTER (WHERE en_jornada) AS abrio,
                    MAX(registrado_at) FILTER (WHERE NOT en_jornada) AS cerro,
                    (COALESCE(SUM(EXTRACT(EPOCH FROM COALESCE(sig, now()) - registrado_at))
                       FILTER (WHERE en_jornada), 0) / 3600)::float AS horas,
                    string_agg(DISTINCT motivo, ' · ')
                      FILTER (WHERE NOT en_jornada AND motivo IS NOT NULL) AS motivo
               FROM ev
              GROUP BY 1
              ORDER BY 1 DESC`,
            [usuarioId, APP_TIME_ZONE, DIAS_DE_JORNADA],
          ) as Promise<DiaDeJornada[]>)
        : Promise.resolve([] as DiaDeJornada[]),
      usuarioId
        ? (dataSource.query(
            `SELECT MIN(registrado_at) AS desde FROM registro_de_jornada WHERE usuario_id = $1`,
            [usuarioId],
          ) as Promise<Array<{ desde: Date | null }>>)
        : Promise.resolve([] as Array<{ desde: Date | null }>),
      usuarioId
        ? (dataSource.query(
            `SELECT registrado_at AS at,
                    CASE WHEN en_jornada THEN 'jornada_abierta' ELSE 'jornada_cerrada' END
                      || CASE WHEN origen = 'sistema' THEN '_sistema' ELSE '' END AS clave,
                    motivo AS detalle, NULL::uuid AS servicio_id, NULL::float AS monto
               FROM registro_de_jornada
              WHERE usuario_id = $1
              ORDER BY registrado_at DESC
              LIMIT 400`,
            [usuarioId],
          ) as Promise<FilaEvento[]>)
        : Promise.resolve([] as FilaEvento[]),
      ubicacion
        ? (dataSource.query(
            `SELECT registrado_at AS at, lat, lng
               FROM historial_de_ubicacion
              WHERE sujeto_tipo = $1 AND sujeto_id = $2
              ORDER BY registrado_at DESC
              LIMIT $3`,
            [ubicacion.tipo, ubicacion.id, TOPE_UBICACIONES],
          ) as Promise<Bitacora['ubicaciones']>)
        : Promise.resolve([] as Bitacora['ubicaciones']),
      objetivos.length
        ? (dataSource.query(
            `SELECT c.registrado_at AS at, c.entidad, c.campo,
                    COALESCE(ja.nombre, aa.nombre, c.antes) AS antes,
                    COALESCE(jd.nombre, ad.nombre, c.despues) AS despues,
                    u.nombre AS autor, u.rol::text AS autor_rol
               FROM cambios_de_perfil c
               LEFT JOIN usuarios ja
                 ON c.campo IN ('jefe_id', 'jefe_secundario_id') AND ja.id::text = c.antes
               LEFT JOIN usuarios jd
                 ON c.campo IN ('jefe_id', 'jefe_secundario_id') AND jd.id::text = c.despues
               LEFT JOIN apartments aa ON c.campo = 'apartment_id' AND aa.id::text = c.antes
               LEFT JOIN apartments ad ON c.campo = 'apartment_id' AND ad.id::text = c.despues
               LEFT JOIN usuarios u ON u.id = c.actor_user_id
              WHERE (c.entidad, c.entidad_id) IN (
                SELECT * FROM unnest($1::text[], $2::uuid[])
              )
              ORDER BY c.registrado_at DESC
              LIMIT 300`,
            [objetivos.map((o) => o.entidad), objetivos.map((o) => o.id)],
          ) as Promise<
            Array<{
              at: Date;
              entidad: string;
              campo: string;
              antes: string | null;
              despues: string | null;
              autor: string | null;
              autor_rol: string | null;
            }>
          >)
        : Promise.resolve([]),
      usuarioId
        ? (dataSource.query(
            `SELECT MIN(created_at) AS at, 'acceso' AS clave, NULL AS detalle,
                    NULL::uuid AS servicio_id, NULL::float AS monto
               FROM auth_sessions
              WHERE user_id = $1
              GROUP BY family_id
              ORDER BY at DESC
              LIMIT 300`,
            [usuarioId],
          ) as Promise<FilaEvento[]>)
        : Promise.resolve([] as FilaEvento[]),
    ]);

  const autorDe = (fila: { autor: string | null; autor_rol: string | null }) =>
    fila.autor_rol
      ? `${fila.autor ?? 'Sin nombre'} (${ROL_LEGIBLE[fila.autor_rol] ?? fila.autor_rol})`
      : null;

  const cambiosLegibles = cambios.map((fila) => ({
    at: fila.at,
    titulo: describirEvento(`perfil:${fila.entidad}.${fila.campo}`).titulo,
    antes: fila.antes,
    despues: fila.despues,
    autor: autorDe(fila),
    clave: `perfil:${fila.entidad}.${fila.campo}`,
  }));

  const eventosDeCambios = aEventos(
    cambiosLegibles.map((cambio) => ({
      at: cambio.at,
      clave: cambio.clave,
      detalle: [
        cambio.antes !== null || cambio.despues !== null
          ? `de ${cambio.antes ?? 'vacío'} a ${cambio.despues ?? 'vacío'}`
          : null,
        cambio.autor ? `por ${cambio.autor}` : 'sin autor registrado',
      ]
        .filter(Boolean)
        .join(' · '),
      servicio_id: null,
      monto: null,
    })),
  );

  const horas = (valor: number) => Number(valor.toFixed(1));

  return {
    bitacora: {
      jornada: usuarioId
        ? {
            diasConJornada: dias.filter((dia) => dia.horas > 0).length,
            horasEnJornada: horas(
              dias.reduce((suma, dia) => suma + dia.horas, 0),
            ),
            cierres: registros.filter(
              (r) =>
                r.clave === 'jornada_cerrada' &&
                Date.now() - new Date(r.at).getTime() <
                  DIAS_DE_JORNADA * 86_400_000,
            ).length,
            registrosDesde: desde[0]?.desde ?? null,
            dias: dias.map((dia) => ({ ...dia, horas: horas(dia.horas) })),
          }
        : null,
      ubicaciones,
      cambios: cambiosLegibles.map(({ clave: _clave, ...resto }) => resto),
    },
    eventos: [
      ...aEventos(registros),
      ...eventosDeCambios,
      ...aEventos(accesos),
    ],
  };
}

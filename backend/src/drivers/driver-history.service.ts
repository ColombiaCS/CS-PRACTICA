import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { APP_TIME_ZONE, enHoraDelNegocio } from '../common/locale';
import {
  aEventos,
  consultarBitacora,
  mezclarEventos,
  type Bitacora,
  type EventoDelHistorial,
  type FilaEvento,
} from '../common/historial/bitacora';

const MESES_DE_SERIE = 12;
const TOPE_EVENTOS = 1500;
const TOPE_VIAJES = 400;

/** Cuando paso el viaje: al terminar, al empezar, al aceptarlo o al ofrecerlo. */
const FECHA_DEL_VIAJE = `COALESCE(v.hora_fin_viaje, v.hora_inicio_viaje, v.hora_aceptacion, v.hora_notificacion)`;

/** El viaje se le ofrecio: su id esta en la lista de notificados. */
const SE_LE_OFRECIO = `v.choferes_notificados @> jsonb_build_array($1::text)`;

/**
 * Las modelos de un viaje: las pasajeras anotadas, o la del servicio si el
 * viaje no tiene pasajeras (los individuales nunca las tienen).
 */
const MODELOS_DEL_VIAJE = `COALESCE(
  (SELECT string_agg(e2.nombre_artistico, ', ' ORDER BY e2.nombre_artistico)
     FROM trip_passengers tp JOIN empleadas e2 ON e2.id = tp.employee_id
    WHERE tp.trip_id = v.id),
  e.nombre_artistico
)`;

export interface DriverHistory {
  chofer: {
    id: string;
    altaEl: Date;
    diasEnLaEmpresa: number;
    cuentaActiva: boolean | null;
    ultimoAccesoAt: Date | null;
    vehiculo: string | null;
    placa: string | null;
    rechazosSeguidos: number;
  };
  resumen: {
    viajesTotales: number;
    completados: number;
    cancelados: number;
    enCurso: number;
    ofertasRecibidas: number;
    ofertasNoTomadas: number;
    tasaDeAceptacion: number | null;
    minutosParaAceptar: number | null;
    minutosDeViaje: number | null;
    viajesQuitados: number;
    viajesRecibidos: number;
    ganancia: number;
    tarifaPromedio: number;
    semanasPagadas: number;
    pendienteDePago: number;
    modelosDistintas: number;
    primerViajeAt: Date | null;
    ultimoViajeAt: Date | null;
    diasDesdeUltimoViaje: number | null;
    reportesRecibidos: number;
    reportesAbiertos: number;
    reportesHechos: number;
    sancionesTotales: number;
    sancionesVigentes: number;
    multas: number;
    calificacionDeModelos: number | null;
    opinionesDeModelos: number;
    encuestasHechas: number;
    turnosAsignados: number;
  };
  porMes: Array<{
    mes: string;
    completados: number;
    cancelados: number;
    ganancia: number;
  }>;
  modelos: Array<{
    empleadaId: string;
    nombre: string;
    viajes: number;
    ultimoAt: Date | null;
    calificacionQueLeDio: number | null;
    calificacionQueEl: number | null;
  }>;
  turnos: Array<{
    titulo: string;
    inicio: string;
    fin: string;
    dias: number[];
    activo: boolean;
  }>;
  viajes: Array<{
    id: string;
    servicioId: string;
    fecha: Date | null;
    tipo: string;
    estado: string;
    zona: string;
    modelos: string | null;
    empleadaId: string | null;
    tarifa: number | null;
    pago: number | null;
    minutosParaAceptar: number | null;
    minutosDeViaje: number | null;
    externo: string | null;
    seLoQuitaron: boolean;
    motivoCorreccion: string | null;
  }>;
  bitacora: Bitacora;
  eventos: EventoDelHistorial[];
  eventosRecortados: boolean;
}

/**
 * Todo lo que ha pasado con un chofer: sus viajes y con que modelos, como
 * responde a las ofertas, lo que gano, como lo califican y su conducta.
 *
 * Es el gemelo de `EmployeeHistoryService` del lado del transporte, con la
 * misma forma (resumen, serie mensual, listas y linea de tiempo) para que la
 * ficha se lea igual.
 */
@Injectable()
export class DriverHistoryService {
  constructor(private readonly dataSource: DataSource) {}

  async build(choferId: string): Promise<DriverHistory> {
    const filas: Array<{
      created_at: Date;
      usuario_id: string | null;
      activo: boolean | null;
      last_login_at: Date | null;
      vehiculo: string | null;
      placa: string | null;
      rechazos: number | null;
    }> = await this.dataSource.query(
      `SELECT c.created_at, c.usuario_id, u.activo, u.last_login_at,
              NULLIF(concat_ws(' ', c.vehiculo_marca, c.vehiculo_modelo, c.vehiculo_color), '') AS vehiculo,
              c.vehiculo_placa AS placa, c.rechazos_consecutivos AS rechazos
         FROM choferes c
         LEFT JOIN usuarios u ON u.id = c.usuario_id
        WHERE c.id = $1`,
      [choferId],
    );
    const chofer = filas[0];
    if (!chofer) throw new NotFoundException('Chofer no encontrado');

    const [resumen, porMes, modelos, turnos, viajes, eventos, bitacora] =
      await Promise.all([
        this.resumen(choferId),
        this.porMes(choferId),
        this.modelos(choferId),
        this.turnos(choferId),
        this.viajes(choferId),
        this.eventos(choferId),
        consultarBitacora(this.dataSource, {
          usuarioId: chofer.usuario_id,
          ubicacion: { tipo: 'chofer', id: choferId },
          objetivos: [
            { entidad: 'chofer', id: choferId },
            { entidad: 'usuario', id: chofer.usuario_id },
          ],
        }),
      ]);
    const linea = mezclarEventos(TOPE_EVENTOS, eventos, bitacora.eventos);

    const diasDesde = (fecha: Date | null): number | null =>
      fecha === null
        ? null
        : Math.max(
            0,
            Math.floor((Date.now() - new Date(fecha).getTime()) / 86_400_000),
          );

    return {
      chofer: {
        id: choferId,
        altaEl: chofer.created_at,
        diasEnLaEmpresa: diasDesde(chofer.created_at) ?? 0,
        cuentaActiva: chofer.activo,
        ultimoAccesoAt: chofer.last_login_at,
        vehiculo: chofer.vehiculo,
        placa: chofer.placa,
        rechazosSeguidos: chofer.rechazos ?? 0,
      },
      resumen: {
        ...resumen,
        tasaDeAceptacion:
          resumen.ofertasRecibidas > 0
            ? Number(
                (
                  ((resumen.ofertasRecibidas - resumen.ofertasNoTomadas) /
                    resumen.ofertasRecibidas) *
                  100
                ).toFixed(1),
              )
            : null,
        diasDesdeUltimoViaje: diasDesde(resumen.ultimoViajeAt),
        modelosDistintas: modelos.length,
      },
      porMes,
      modelos,
      turnos,
      viajes,
      bitacora: bitacora.bitacora,
      eventos: linea.eventos,
      eventosRecortados: linea.recortados,
    };
  }

  private async resumen(choferId: string) {
    const [fila]: Array<
      Omit<
        DriverHistory['resumen'],
        'tasaDeAceptacion' | 'diasDesdeUltimoViaje' | 'modelosDistintas'
      >
    > = await this.dataSource.query(
      `SELECT
         (SELECT COUNT(*)::int FROM viajes v WHERE v.chofer_id = $1) AS "viajesTotales",
         (SELECT COUNT(*)::int FROM viajes v WHERE v.chofer_id = $1 AND v.estado = 'finalizado') AS "completados",
         (SELECT COUNT(*)::int FROM viajes v WHERE v.chofer_id = $1 AND v.estado = 'cancelado') AS "cancelados",
         (SELECT COUNT(*)::int FROM viajes v WHERE v.chofer_id = $1
             AND v.estado IN ('aceptado','en_camino','llegado','en_curso')) AS "enCurso",
         (SELECT COUNT(*)::int FROM viajes v WHERE ${SE_LE_OFRECIO}) AS "ofertasRecibidas",
         (SELECT COUNT(*)::int FROM viajes v WHERE ${SE_LE_OFRECIO}
             AND v.chofer_id IS DISTINCT FROM $1 AND v.chofer_anterior_id IS DISTINCT FROM $1) AS "ofertasNoTomadas",
         (SELECT ROUND(AVG(EXTRACT(EPOCH FROM v.hora_aceptacion - v.hora_notificacion)) / 60, 1)::float
            FROM viajes v WHERE v.chofer_id = $1
             AND v.hora_aceptacion IS NOT NULL AND v.hora_notificacion IS NOT NULL) AS "minutosParaAceptar",
         (SELECT ROUND(AVG(EXTRACT(EPOCH FROM v.hora_fin_viaje - v.hora_inicio_viaje)) / 60, 1)::float
            FROM viajes v WHERE v.chofer_id = $1 AND v.estado = 'finalizado'
             AND v.hora_fin_viaje IS NOT NULL AND v.hora_inicio_viaje IS NOT NULL) AS "minutosDeViaje",
         (SELECT COUNT(*)::int FROM viajes v WHERE v.chofer_anterior_id = $1) AS "viajesQuitados",
         (SELECT COUNT(*)::int FROM viajes v WHERE v.chofer_id = $1 AND v.chofer_anterior_id IS NOT NULL) AS "viajesRecibidos",
         (SELECT COALESCE(SUM(COALESCE(v.driver_payout, v.tarifa)), 0)::float
            FROM viajes v WHERE v.chofer_id = $1 AND v.estado = 'finalizado') AS "ganancia",
         (SELECT COALESCE(AVG(v.tarifa), 0)::float
            FROM viajes v WHERE v.chofer_id = $1 AND v.estado = 'finalizado') AS "tarifaPromedio",
         (SELECT COUNT(*)::int FROM driver_settlements WHERE driver_id = $1 AND paid_at IS NOT NULL) AS "semanasPagadas",
         (SELECT COALESCE(SUM(total), 0)::float FROM driver_settlements
           WHERE driver_id = $1 AND paid_at IS NULL) AS "pendienteDePago",
         (SELECT MIN(${FECHA_DEL_VIAJE}) FROM viajes v WHERE v.chofer_id = $1) AS "primerViajeAt",
         (SELECT MAX(${FECHA_DEL_VIAJE}) FROM viajes v WHERE v.chofer_id = $1 AND v.estado = 'finalizado') AS "ultimoViajeAt",
         (SELECT COUNT(*)::int FROM conduct_reports WHERE subject_type = 'driver' AND subject_id = $1) AS "reportesRecibidos",
         (SELECT COUNT(*)::int FROM conduct_reports WHERE subject_type = 'driver' AND subject_id = $1
             AND status NOT IN ('resuelto','descartado','resolved','dismissed','closed','cerrado')) AS "reportesAbiertos",
         ((SELECT COUNT(*)::int FROM conduct_reports WHERE reporter_type = 'driver' AND reporter_id = $1)
           + (SELECT COUNT(*)::int FROM employee_reports WHERE driver_id = $1)) AS "reportesHechos",
         (SELECT COUNT(*)::int FROM disciplinary_sanctions WHERE subject_type = 'driver' AND subject_id = $1) AS "sancionesTotales",
         (SELECT COUNT(*)::int FROM disciplinary_sanctions
           WHERE subject_type = 'driver' AND subject_id = $1 AND status = 'active') AS "sancionesVigentes",
         (SELECT COALESCE(SUM(fine_amount), 0)::float FROM disciplinary_sanctions
           WHERE subject_type = 'driver' AND subject_id = $1 AND type = 'fine' AND status <> 'revoked') AS "multas",
         (SELECT ROUND(AVG(stars)::numeric, 2)::float FROM interaction_ratings
           WHERE driver_id = $1 AND direction = 'employee_to_driver') AS "calificacionDeModelos",
         (SELECT COUNT(*)::int FROM interaction_ratings
           WHERE driver_id = $1 AND direction = 'employee_to_driver') AS "opinionesDeModelos",
         (SELECT COUNT(*)::int FROM driver_trip_surveys WHERE chofer_id = $1) AS "encuestasHechas",
         (SELECT COUNT(*)::int FROM driver_shift_assignments WHERE driver_id = $1) AS "turnosAsignados"`,
      [choferId],
    );
    return {
      ...fila,
      ganancia: Number(fila.ganancia.toFixed(2)),
      tarifaPromedio: Number(fila.tarifaPromedio.toFixed(2)),
    };
  }

  private async porMes(choferId: string): Promise<DriverHistory['porMes']> {
    const filas: DriverHistory['porMes'] = await this.dataSource.query(
      `SELECT to_char(date_trunc('month', ${FECHA_DEL_VIAJE} AT TIME ZONE $2), 'YYYY-MM') AS mes,
              COUNT(*) FILTER (WHERE v.estado = 'finalizado')::int AS completados,
              COUNT(*) FILTER (WHERE v.estado = 'cancelado')::int AS cancelados,
              COALESCE(SUM(COALESCE(v.driver_payout, v.tarifa)) FILTER (WHERE v.estado = 'finalizado'), 0)::float AS ganancia
         FROM viajes v
        WHERE v.chofer_id = $1
          AND ${FECHA_DEL_VIAJE} >= (
            date_trunc('month', now() AT TIME ZONE $2) - make_interval(months => $3)
          ) AT TIME ZONE $2
        GROUP BY 1
        ORDER BY 1`,
      [choferId, APP_TIME_ZONE, MESES_DE_SERIE - 1],
    );
    const porMes = new Map(filas.map((fila) => [fila.mes, fila]));
    const serie: DriverHistory['porMes'] = [];
    const cursor = enHoraDelNegocio(new Date());
    cursor.setUTCDate(1);
    cursor.setUTCMonth(cursor.getUTCMonth() - (MESES_DE_SERIE - 1));
    for (let i = 0; i < MESES_DE_SERIE; i++) {
      const clave = `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, '0')}`;
      const fila = porMes.get(clave);
      serie.push({
        mes: clave,
        completados: fila?.completados ?? 0,
        cancelados: fila?.cancelados ?? 0,
        ganancia: Number((fila?.ganancia ?? 0).toFixed(2)),
      });
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
    return serie;
  }

  private async modelos(choferId: string): Promise<DriverHistory['modelos']> {
    return await this.dataSource.query(
      `WITH llevadas AS (
         SELECT v.id AS viaje_id,
                COALESCE(tp.employee_id, s.empleada_id) AS empleada_id,
                ${FECHA_DEL_VIAJE} AS at
           FROM viajes v
           JOIN servicios s ON s.id = v.servicio_id
           LEFT JOIN trip_passengers tp ON tp.trip_id = v.id
          WHERE v.chofer_id = $1
       )
       SELECT e.id AS "empleadaId", e.nombre_artistico AS nombre,
              COUNT(DISTINCT l.viaje_id)::int AS viajes,
              MAX(l.at) AS "ultimoAt",
              (SELECT ROUND(AVG(r.stars)::numeric, 2)::float FROM interaction_ratings r
                WHERE r.driver_id = $1 AND r.employee_id = e.id
                  AND r.direction = 'employee_to_driver') AS "calificacionQueLeDio",
              (SELECT ROUND(AVG(r.stars)::numeric, 2)::float FROM interaction_ratings r
                WHERE r.driver_id = $1 AND r.employee_id = e.id
                  AND r.direction = 'driver_to_employee') AS "calificacionQueEl"
         FROM llevadas l
         JOIN empleadas e ON e.id = l.empleada_id
        GROUP BY e.id, e.nombre_artistico
        ORDER BY viajes DESC, "ultimoAt" DESC`,
      [choferId],
    );
  }

  private async turnos(choferId: string): Promise<DriverHistory['turnos']> {
    return await this.dataSource.query(
      `SELECT t.title AS titulo, t.starts_at AS inicio, t.ends_at AS fin,
              t.days_of_week AS dias, t.active AS activo
         FROM driver_shift_assignments a
         JOIN driver_shifts t ON t.id = a.shift_id
        WHERE a.driver_id = $1
        ORDER BY t.active DESC, t.starts_at`,
      [choferId],
    );
  }

  private async viajes(choferId: string): Promise<DriverHistory['viajes']> {
    return await this.dataSource.query(
      `SELECT v.id, v.servicio_id AS "servicioId",
              ${FECHA_DEL_VIAJE} AS fecha,
              v.tipo, v.estado, v.zona,
              ${MODELOS_DEL_VIAJE} AS modelos,
              s.empleada_id AS "empleadaId",
              v.tarifa::float AS tarifa,
              v.driver_payout::float AS pago,
              CASE WHEN v.hora_aceptacion IS NOT NULL AND v.hora_notificacion IS NOT NULL
                THEN ROUND(EXTRACT(EPOCH FROM v.hora_aceptacion - v.hora_notificacion) / 60, 1)::float
              END AS "minutosParaAceptar",
              CASE WHEN v.hora_fin_viaje IS NOT NULL AND v.hora_inicio_viaje IS NOT NULL
                THEN ROUND(EXTRACT(EPOCH FROM v.hora_fin_viaje - v.hora_inicio_viaje) / 60, 1)::float
              END AS "minutosDeViaje",
              CASE WHEN v.proveedor_transporte IS DISTINCT FROM 'interno'
                THEN COALESCE(v.external_platform, initcap(v.proveedor_transporte)) END AS externo,
              COALESCE(v.chofer_anterior_id = $1, false) AS "seLoQuitaron",
              v.motivo_correccion AS "motivoCorreccion"
         FROM viajes v
         JOIN servicios s ON s.id = v.servicio_id
         LEFT JOIN empleadas e ON e.id = s.empleada_id
        WHERE v.chofer_id = $1 OR v.chofer_anterior_id = $1
        ORDER BY fecha DESC NULLS LAST
        LIMIT $2`,
      [choferId, TOPE_VIAJES],
    );
  }

  private async eventos(choferId: string): Promise<EventoDelHistorial[]> {
    const filas: FilaEvento[] = await this.dataSource.query(
      `SELECT at, clave, NULLIF(detalle, '') AS detalle, servicio_id, monto FROM (
         SELECT c.created_at AS at, 'alta_personal'::text AS clave, NULL::text AS detalle,
                NULL::uuid AS servicio_id, NULL::float AS monto
           FROM choferes c WHERE c.id = $1

         UNION ALL
         SELECT ${FECHA_DEL_VIAJE}, 'chv:' || v.estado::text,
                concat_ws(' · ', CASE v.tipo WHEN 'ida' THEN 'Ida' ELSE 'Regreso' END,
                          ${MODELOS_DEL_VIAJE}, initcap(v.zona::text),
                          CASE WHEN v.hora_aceptacion IS NOT NULL AND v.hora_notificacion IS NOT NULL
                            THEN 'aceptó en ' || ROUND(EXTRACT(EPOCH FROM v.hora_aceptacion - v.hora_notificacion) / 60)::text || ' min'
                          END),
                v.servicio_id, COALESCE(v.driver_payout, v.tarifa)::float
           FROM viajes v
           JOIN servicios s ON s.id = v.servicio_id
           LEFT JOIN empleadas e ON e.id = s.empleada_id
          WHERE v.chofer_id = $1

         UNION ALL
         SELECT v.hora_notificacion, 'oferta_no_tomada',
                concat_ws(' · ', CASE v.tipo WHEN 'ida' THEN 'Ida' ELSE 'Regreso' END,
                          ${MODELOS_DEL_VIAJE}, 'lo tomó ' || otro.nombre),
                v.servicio_id, NULL
           FROM viajes v
           JOIN servicios s ON s.id = v.servicio_id
           LEFT JOIN empleadas e ON e.id = s.empleada_id
           LEFT JOIN choferes otro ON otro.id = v.chofer_id
          WHERE ${SE_LE_OFRECIO}
            AND v.chofer_id IS DISTINCT FROM $1 AND v.chofer_anterior_id IS DISTINCT FROM $1

         UNION ALL
         SELECT v.corregido_at, 'viaje_quitado',
                concat_ws(' · ', v.motivo_correccion, 'ahora lo lleva ' || otro.nombre),
                v.servicio_id, NULL
           FROM viajes v LEFT JOIN choferes otro ON otro.id = v.chofer_id
          WHERE v.chofer_anterior_id = $1 AND v.corregido_at IS NOT NULL

         UNION ALL
         SELECT v.corregido_at, 'viaje_recibido',
                concat_ws(' · ', v.motivo_correccion, 'era de ' || antes.nombre),
                v.servicio_id, NULL
           FROM viajes v LEFT JOIN choferes antes ON antes.id = v.chofer_anterior_id
          WHERE v.chofer_id = $1 AND v.chofer_anterior_id IS NOT NULL AND v.corregido_at IS NOT NULL

         UNION ALL
         SELECT r.created_at, 'calif_chofer:' || r.direction::text,
                concat_ws(' · ', r.stars::text || ' de 5', e.nombre_artistico, left(r.comment, 240)),
                r.service_id, NULL
           FROM interaction_ratings r LEFT JOIN empleadas e ON e.id = r.employee_id
          WHERE r.driver_id = $1

         UNION ALL
         SELECT sv.created_at, 'encuesta_hecha',
                concat_ws(' · ', e.nombre_artistico, 'vestimenta ' || sv.vestimenta,
                          'trato ' || sv.trato, left(sv.comentario, 240)),
                v.servicio_id, NULL
           FROM driver_trip_surveys sv
           LEFT JOIN empleadas e ON e.id = sv.empleada_id
           LEFT JOIN viajes v ON v.id = sv.viaje_id
          WHERE sv.chofer_id = $1

         UNION ALL
         SELECT r.created_at, 'reporte_recibido',
                concat_ws(' · ', r.category::text, 'de ' || r.reporter_type, r.status, r.outcome,
                          left(r.description, 240)),
                r.service_id, NULL
           FROM conduct_reports r WHERE r.subject_type = 'driver' AND r.subject_id = $1

         UNION ALL
         SELECT r.created_at, 'reporte_hecho',
                concat_ws(' · ', r.category::text, 'a ' || r.subject_type, r.status, left(r.description, 240)),
                r.service_id, NULL
           FROM conduct_reports r WHERE r.reporter_type = 'driver' AND r.reporter_id = $1

         UNION ALL
         SELECT r.created_at, 'reporte_hecho',
                concat_ws(' · ', r.category::text, 'sobre ' || e.nombre_artistico, r.status::text,
                          left(r.description, 240)),
                r.service_id, NULL
           FROM employee_reports r LEFT JOIN empleadas e ON e.id = r.employee_id
          WHERE r.driver_id = $1

         UNION ALL
         SELECT d.created_at, 'sancion:' || d.type,
                concat_ws(' · ', d.reason, 'hasta ' || to_char(d.ends_at AT TIME ZONE $2, 'DD/MM/YYYY')),
                NULL, NULLIF(d.fine_amount, 0)::float
           FROM disciplinary_sanctions d WHERE d.subject_type = 'driver' AND d.subject_id = $1

         UNION ALL
         SELECT d.revoked_at, 'sancion_revocada', d.revocation_reason, NULL, NULL
           FROM disciplinary_sanctions d
          WHERE d.subject_type = 'driver' AND d.subject_id = $1 AND d.revoked_at IS NOT NULL

         UNION ALL
         SELECT ds.paid_at, 'semana_pagada_chofer',
                to_char(ds.week_start, 'DD/MM') || ' al ' || to_char(ds.week_end, 'DD/MM/YYYY'),
                NULL, ds.total::float
           FROM driver_settlements ds WHERE ds.driver_id = $1 AND ds.paid_at IS NOT NULL

         UNION ALL
         SELECT a.created_at, 'turno_asignado',
                concat_ws(' · ', t.title, t.starts_at || ' a ' || t.ends_at),
                NULL, NULL
           FROM driver_shift_assignments a JOIN driver_shifts t ON t.id = a.shift_id
          WHERE a.driver_id = $1
       ) eventos
       WHERE at IS NOT NULL
       ORDER BY at DESC
       LIMIT $3`,
      [choferId, APP_TIME_ZONE, TOPE_EVENTOS + 1],
    );
    return aEventos(filas);
  }
}

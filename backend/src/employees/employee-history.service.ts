import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { APP_TIME_ZONE, enHoraDelNegocio } from '../common/locale';
import {
  describirEvento,
  motivoDeCancelacion,
  traducirDetalle,
  type CategoriaDelEvento,
  type TonoDelEvento,
} from './historial-de-la-modelo';
import {
  cancellationParty,
  type CancellationParty,
  type CancellationReason,
} from '../services/cancellation-reasons';

/** Meses de la serie mensual. */
const MESES_DE_SERIE = 12;

/** Tope de la linea de tiempo: una modelo veterana pasa de miles de eventos. */
const TOPE_EVENTOS = 1500;

const ROL_LEGIBLE: Record<string, string> = {
  admin: 'administración',
  jefe: 'jefe',
  empleada: 'ella misma',
  chofer: 'chofer',
  cliente: 'cliente',
};

/** Tope del listado de servicios. */
const TOPE_SERVICIOS = 400;

/**
 * Servicios de la modelo: los que lleva como titular y los grupales en los que
 * participa. Los que le reasignaron a otra no cuentan como suyos; salen en la
 * linea de tiempo como "le quitaron el servicio".
 */
const SUYOS = `suyos AS (
  SELECT s.id FROM servicios s WHERE s.empleada_id = $1
  UNION
  SELECT sp.service_id FROM service_participants sp WHERE sp.employee_id = $1
)`;

/**
 * Un viaje de un grupal lleva a varias modelos. Si tiene pasajeros anotados,
 * solo cuenta para ella cuando va en el; si no tiene, es el de su servicio.
 */
const VIAJE_SUYO = `(
  NOT EXISTS (SELECT 1 FROM trip_passengers tp WHERE tp.trip_id = v.id)
  OR EXISTS (SELECT 1 FROM trip_passengers tp WHERE tp.trip_id = v.id AND tp.employee_id = $1)
)`;

/** Fecha que representa al servicio: cuando empezo, o cuando estaba citado. */
const FECHA_DEL_SERVICIO = `COALESCE(s.hora_inicio_servicio, s.fecha_programada, s.created_at)`;

/**
 * En un grupal el total es de todo el grupo; lo de ella es su subtotal como
 * participante.
 */
const IMPORTE_SUYO = `CASE WHEN s.service_type = 'grupal' AND sp.confirmed_subtotal IS NOT NULL
  THEN sp.confirmed_subtotal ELSE s.total_final END`;

export interface EventoDelHistorial {
  at: Date;
  categoria: CategoriaDelEvento;
  titulo: string;
  detalle: string | null;
  servicioId: string | null;
  monto: number | null;
  tono: TonoDelEvento;
}

export interface EmployeeHistory {
  empleada: {
    id: string;
    vinculadaEl: Date;
    diasEnLaEmpresa: number;
    cuentaActiva: boolean | null;
    ultimoAccesoAt: Date | null;
    jefe: string | null;
    jefeSecundario: string | null;
  };
  resumen: {
    serviciosTotales: number;
    finalizados: number;
    cancelados: number;
    enCurso: number;
    manuales: number;
    grupales: number;
    tasaDeCancelacion: number;
    /** Cancelaciones cuyo motivo se le atribuye a ella (no llego, se retraso). */
    canceladosPorElla: number;
    ingresoGenerado: number;
    ticketPromedio: number;
    horasTrabajadas: number;
    clientesDistintos: number;
    clientesQueRepitieron: number;
    primerServicioAt: Date | null;
    ultimoServicioAt: Date | null;
    diasDesdeUltimoServicio: number | null;
    aceptados: number;
    rechazados: number;
    sinResponder: number;
    reasignadosAOtra: number;
    botonDePanico: number;
    extensiones: number;
    horasExtendidas: number;
    extrasVendidos: number;
    montoDeExtras: number;
    viajes: number;
    viajesExternos: number;
    reportesRecibidos: number;
    reportesAbiertos: number;
    quejas: number;
    sancionesTotales: number;
    sancionesVigentes: number;
    multas: number;
    mensajesConCoordinacion: number;
    calificacionDeClientes: number | null;
    opinionesDeClientes: number;
    calificacionDeChoferes: number | null;
    opinionesDeChoferes: number;
  };
  porMes: Array<{
    mes: string;
    finalizados: number;
    cancelados: number;
    ingreso: number;
  }>;
  cancelaciones: Array<{
    motivo: string;
    atribuidaA: CancellationParty;
    quien: string;
    cantidad: number;
  }>;
  choferes: Array<{
    choferId: string;
    nombre: string;
    viajes: number;
    completados: number;
    ultimoAt: Date | null;
    calificacionQueLeDio: number | null;
    calificacionQueElla: number | null;
  }>;
  clientes: Array<{
    clienteId: string;
    nombre: string;
    servicios: number;
    cancelados: number;
    ingreso: number;
    ultimoAt: Date | null;
  }>;
  servicios: Array<{
    id: string;
    fecha: Date;
    estado: string;
    estadoOperativo: string | null;
    tipo: string;
    registroManual: boolean;
    comoParticipante: boolean;
    cliente: string | null;
    clienteId: string | null;
    total: number | null;
    metodoPago: string;
    horas: number | null;
    lugar: string | null;
    motivoCancelacion: string | null;
    notaCancelacion: string | null;
    canceladoPor: string | null;
    calificacion: number | null;
    viajes: Array<{
      tipo: string;
      estado: string;
      chofer: string | null;
      externo: string | null;
    }>;
  }>;
  eventos: EventoDelHistorial[];
  eventosRecortados: boolean;
}

interface FilaEvento {
  at: Date;
  clave: string;
  detalle: string | null;
  servicio_id: string | null;
  monto: number | null;
}

/**
 * Todo lo que ha pasado con una modelo, en una sola respuesta.
 *
 * El expediente ya juntaba su perfil, su dinero de la semana y su disciplina,
 * pero no su historia: que servicios hizo, cuales se cayeron y por que, con que
 * choferes viajo, que clientes repiten con ella, cuantas veces rechazo o dejo
 * pasar una solicitud. Eso es lo que se mira para decidir si sigue.
 *
 * Igual que la ficha del cliente, cada bloque es una consulta agregada en
 * Postgres y la linea de tiempo es un solo UNION ALL ordenado y con tope: la
 * ficha se abre para leerla, no para esperarla.
 */
@Injectable()
export class EmployeeHistoryService {
  constructor(private readonly dataSource: DataSource) {}

  async build(empleadaId: string): Promise<EmployeeHistory> {
    const filas: Array<{
      created_at: Date;
      usuario_id: string | null;
      activo: boolean | null;
      last_login_at: Date | null;
      jefe: string | null;
      jefe_secundario: string | null;
    }> = await this.dataSource.query(
      `SELECT e.created_at, e.usuario_id, u.activo, u.last_login_at,
              j.nombre AS jefe, j2.nombre AS jefe_secundario
         FROM empleadas e
         LEFT JOIN usuarios u ON u.id = e.usuario_id
         LEFT JOIN usuarios j ON j.id = e.jefe_id
         LEFT JOIN usuarios j2 ON j2.id = e.jefe_secundario_id
        WHERE e.id = $1`,
      [empleadaId],
    );
    const empleada = filas[0];
    if (!empleada) throw new NotFoundException('Empleada no encontrada');
    const usuarioId = empleada.usuario_id;

    const [
      resumen,
      operacion,
      complementos,
      porMes,
      cancelaciones,
      choferes,
      clientes,
      servicios,
      eventos,
    ] = await Promise.all([
      this.resumen(empleadaId),
      this.operacion(empleadaId, usuarioId),
      this.complementos(empleadaId),
      this.porMes(empleadaId),
      this.cancelaciones(empleadaId),
      this.choferes(empleadaId),
      this.clientes(empleadaId),
      this.servicios(empleadaId),
      this.eventos(empleadaId, usuarioId),
    ]);

    const diasDesde = (fecha: Date | null): number | null =>
      fecha === null
        ? null
        : Math.max(
            0,
            Math.floor((Date.now() - new Date(fecha).getTime()) / 86_400_000),
          );

    const cerrados = resumen.finalizados + resumen.cancelados;

    return {
      empleada: {
        id: empleadaId,
        vinculadaEl: empleada.created_at,
        diasEnLaEmpresa: diasDesde(empleada.created_at) ?? 0,
        cuentaActiva: empleada.activo,
        ultimoAccesoAt: empleada.last_login_at,
        jefe: empleada.jefe,
        jefeSecundario: empleada.jefe_secundario,
      },
      resumen: {
        ...resumen,
        ...operacion,
        ...complementos,
        canceladosPorElla: cancelaciones
          .filter((fila) => fila.atribuidaA === 'empleada')
          .reduce((suma, fila) => suma + fila.cantidad, 0),
        tasaDeCancelacion:
          cerrados > 0
            ? Number(((resumen.cancelados / cerrados) * 100).toFixed(1))
            : 0,
        diasDesdeUltimoServicio: diasDesde(resumen.ultimoServicioAt),
      },
      porMes,
      cancelaciones,
      choferes,
      clientes,
      servicios,
      eventos: eventos.slice(0, TOPE_EVENTOS),
      eventosRecortados: eventos.length > TOPE_EVENTOS,
    };
  }

  private async resumen(empleadaId: string) {
    const [fila]: Array<{
      serviciosTotales: number;
      finalizados: number;
      cancelados: number;
      enCurso: number;
      manuales: number;
      grupales: number;
      ingresoGenerado: number;
      ticketPromedio: number;
      horasTrabajadas: number;
      clientesDistintos: number;
      clientesQueRepitieron: number;
      primerServicioAt: Date | null;
      ultimoServicioAt: Date | null;
    }> = await this.dataSource.query(
      `WITH ${SUYOS}
       SELECT
         COUNT(*)::int AS "serviciosTotales",
         COUNT(*) FILTER (WHERE s.estado = 'finalizado')::int AS "finalizados",
         COUNT(*) FILTER (WHERE s.estado = 'cancelado')::int AS "cancelados",
         COUNT(*) FILTER (WHERE s.estado IN ('pendiente','agendado','en_curso'))::int AS "enCurso",
         COUNT(*) FILTER (WHERE s.registro_manual)::int AS "manuales",
         COUNT(*) FILTER (WHERE s.service_type = 'grupal')::int AS "grupales",
         COALESCE(SUM(${IMPORTE_SUYO}) FILTER (WHERE s.estado = 'finalizado'), 0)::float AS "ingresoGenerado",
         COALESCE(AVG(${IMPORTE_SUYO}) FILTER (WHERE s.estado = 'finalizado'), 0)::float AS "ticketPromedio",
         COALESCE(SUM(COALESCE(s.duracion_final_horas, s.duracion_pactada_horas)) FILTER (WHERE s.estado = 'finalizado'), 0)::float AS "horasTrabajadas",
         COUNT(DISTINCT s.cliente_id)::int AS "clientesDistintos",
         (SELECT COUNT(*)::int FROM (
            SELECT s2.cliente_id
              FROM servicios s2 JOIN suyos ON suyos.id = s2.id
             WHERE s2.estado = 'finalizado' AND s2.cliente_id IS NOT NULL AND s2.deleted_at IS NULL
             GROUP BY s2.cliente_id
            HAVING COUNT(*) > 1
          ) repiten) AS "clientesQueRepitieron",
         MIN(${FECHA_DEL_SERVICIO}) AS "primerServicioAt",
         MAX(${FECHA_DEL_SERVICIO}) FILTER (WHERE s.estado = 'finalizado') AS "ultimoServicioAt"
       FROM servicios s
       JOIN suyos ON suyos.id = s.id
       LEFT JOIN service_participants sp ON sp.service_id = s.id AND sp.employee_id = $1
       WHERE s.deleted_at IS NULL`,
      [empleadaId],
    );
    return {
      ...fila,
      ingresoGenerado: Number(fila.ingresoGenerado.toFixed(2)),
      ticketPromedio: Number(fila.ticketPromedio.toFixed(2)),
      horasTrabajadas: Number(fila.horasTrabajadas.toFixed(2)),
    };
  }

  /**
   * Como responde a las solicitudes. Los eventos de la empleada se filtran por
   * su usuario: en un servicio que se reasigno, el rechazo de la siguiente no
   * es suyo.
   */
  private async operacion(empleadaId: string, usuarioId: string | null) {
    const [fila]: Array<{
      aceptados: number;
      rechazados: number;
      sinResponder: number;
      botonDePanico: number;
      reasignadosAOtra: number;
    }> = await this.dataSource.query(
      `WITH ${SUYOS},
       tocados AS (
         SELECT id FROM suyos
         UNION SELECT id FROM servicios WHERE empleada_anterior_id = $1
       )
       SELECT
         COUNT(*) FILTER (WHERE e.type = 'EMPLOYEE_ACCEPTED_SERVICE')::int AS "aceptados",
         COUNT(*) FILTER (WHERE e.type = 'EMPLOYEE_REJECTED_SERVICE')::int AS "rechazados",
         COUNT(*) FILTER (WHERE e.type = 'EMPLOYEE_ACCEPTANCE_ESCALATED')::int AS "sinResponder",
         COUNT(*) FILTER (WHERE e.type = 'SERVICE_PANIC_ACTIVATED')::int AS "botonDePanico",
         (SELECT COUNT(*)::int FROM servicios WHERE empleada_anterior_id = $1) AS "reasignadosAOtra"
       FROM service_operation_events e
       JOIN tocados t ON t.id = e.service_id
       WHERE e.actor_type <> 'empleada' OR e.actor_user_id IS NOT DISTINCT FROM $2::uuid`,
      [empleadaId, usuarioId],
    );
    return fila;
  }

  /** Extras, viajes, disciplina, calificaciones y mensajes: un numero cada uno. */
  private async complementos(empleadaId: string) {
    const [fila]: Array<{
      extensiones: number;
      horasExtendidas: number;
      extrasVendidos: number;
      montoDeExtras: number;
      viajes: number;
      viajesExternos: number;
      reportesRecibidos: number;
      reportesAbiertos: number;
      quejas: number;
      sancionesTotales: number;
      sancionesVigentes: number;
      multas: number;
      mensajesConCoordinacion: number;
      calificacionDeClientes: number | null;
      opinionesDeClientes: number;
      calificacionDeChoferes: number | null;
      opinionesDeChoferes: number;
    }> = await this.dataSource.query(
      `WITH ${SUYOS}
       SELECT
         (SELECT COUNT(*)::int FROM extensiones_servicio x JOIN suyos ON suyos.id = x.servicio_id) AS "extensiones",
         (SELECT COALESCE(SUM(x.horas_agregadas), 0)::float FROM extensiones_servicio x JOIN suyos ON suyos.id = x.servicio_id) AS "horasExtendidas",
         (SELECT COUNT(*)::int FROM extras_servicio x JOIN suyos ON suyos.id = x.servicio_id
            LEFT JOIN service_participants p ON p.id = x.participant_id
           WHERE x.participant_id IS NULL OR p.employee_id = $1) AS "extrasVendidos",
         (SELECT COALESCE(SUM(x.precio_cobrado), 0)::float FROM extras_servicio x JOIN suyos ON suyos.id = x.servicio_id
            LEFT JOIN service_participants p ON p.id = x.participant_id
           WHERE x.participant_id IS NULL OR p.employee_id = $1) AS "montoDeExtras",
         (SELECT COUNT(*)::int FROM viajes v JOIN suyos ON suyos.id = v.servicio_id WHERE ${VIAJE_SUYO}) AS "viajes",
         (SELECT COUNT(*)::int FROM viajes v JOIN suyos ON suyos.id = v.servicio_id
           WHERE ${VIAJE_SUYO} AND v.proveedor_transporte IS DISTINCT FROM 'interno') AS "viajesExternos",
         (SELECT COUNT(*)::int FROM conduct_reports WHERE subject_type = 'employee' AND subject_id = $1) AS "reportesRecibidos",
         (SELECT COUNT(*)::int FROM conduct_reports WHERE subject_type = 'employee' AND subject_id = $1
             AND status NOT IN ('resuelto','descartado','resolved','dismissed','closed')) AS "reportesAbiertos",
         (SELECT COUNT(*)::int FROM employee_reports WHERE employee_id = $1) AS "quejas",
         (SELECT COUNT(*)::int FROM disciplinary_sanctions WHERE subject_type = 'employee' AND subject_id = $1) AS "sancionesTotales",
         (SELECT COUNT(*)::int FROM disciplinary_sanctions WHERE subject_type = 'employee' AND subject_id = $1 AND status = 'active') AS "sancionesVigentes",
         (SELECT COALESCE(SUM(fine_amount), 0)::float FROM disciplinary_sanctions
           WHERE subject_type = 'employee' AND subject_id = $1 AND type = 'fine' AND status <> 'revoked') AS "multas",
         (SELECT COUNT(*)::int FROM mensajes_equipo WHERE empleada_id = $1) AS "mensajesConCoordinacion",
         (SELECT AVG(stars)::float FROM interaction_ratings WHERE employee_id = $1 AND direction = 'client_to_employee') AS "calificacionDeClientes",
         (SELECT COUNT(*)::int FROM interaction_ratings WHERE employee_id = $1 AND direction = 'client_to_employee') AS "opinionesDeClientes",
         (SELECT AVG(stars)::float FROM interaction_ratings WHERE employee_id = $1 AND direction = 'driver_to_employee') AS "calificacionDeChoferes",
         (SELECT COUNT(*)::int FROM interaction_ratings WHERE employee_id = $1 AND direction = 'driver_to_employee') AS "opinionesDeChoferes"`,
      [empleadaId],
    );
    const redondear = (valor: number | null) =>
      valor === null ? null : Number(valor.toFixed(2));
    return {
      ...fila,
      calificacionDeClientes: redondear(fila.calificacionDeClientes),
      calificacionDeChoferes: redondear(fila.calificacionDeChoferes),
    };
  }

  /** Serie mensual con los meses vacios, igual que la ficha del cliente. */
  private async porMes(empleadaId: string): Promise<EmployeeHistory['porMes']> {
    const filas: EmployeeHistory['porMes'] = await this.dataSource.query(
      `WITH ${SUYOS}
       SELECT
         to_char(date_trunc('month', ${FECHA_DEL_SERVICIO} AT TIME ZONE $2), 'YYYY-MM') AS mes,
         COUNT(*) FILTER (WHERE s.estado = 'finalizado')::int AS finalizados,
         COUNT(*) FILTER (WHERE s.estado = 'cancelado')::int AS cancelados,
         COALESCE(SUM(${IMPORTE_SUYO}) FILTER (WHERE s.estado = 'finalizado'), 0)::float AS ingreso
       FROM servicios s
       JOIN suyos ON suyos.id = s.id
       LEFT JOIN service_participants sp ON sp.service_id = s.id AND sp.employee_id = $1
       WHERE s.deleted_at IS NULL
         AND ${FECHA_DEL_SERVICIO} >= (
           date_trunc('month', now() AT TIME ZONE $2) - make_interval(months => $3)
         ) AT TIME ZONE $2
       GROUP BY 1
       ORDER BY 1`,
      [empleadaId, APP_TIME_ZONE, MESES_DE_SERIE - 1],
    );

    const porMes = new Map(filas.map((fila) => [fila.mes, fila]));
    const serie: EmployeeHistory['porMes'] = [];
    const cursor = enHoraDelNegocio(new Date());
    cursor.setUTCDate(1);
    cursor.setUTCMonth(cursor.getUTCMonth() - (MESES_DE_SERIE - 1));
    for (let i = 0; i < MESES_DE_SERIE; i++) {
      const clave = `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, '0')}`;
      const fila = porMes.get(clave);
      serie.push({
        mes: clave,
        finalizados: fila?.finalizados ?? 0,
        cancelados: fila?.cancelados ?? 0,
        ingreso: Number((fila?.ingreso ?? 0).toFixed(2)),
      });
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
    return serie;
  }

  /**
   * Agrupadas por motivo y por quien la registro. La atribucion sale de
   * `cancellationParty`, la misma regla que usa el resto del sistema: un
   * "el cliente desistio" no cuenta contra ella.
   */
  private async cancelaciones(
    empleadaId: string,
  ): Promise<EmployeeHistory['cancelaciones']> {
    const filas: Array<{
      codigo: string | null;
      quien: string;
      cantidad: number;
    }> = await this.dataSource.query(
      `WITH ${SUYOS}
       SELECT NULLIF(s.motivo_cancelacion, '') AS codigo,
              COALESCE(u.rol::text, 'sistema') AS quien,
              COUNT(*)::int AS cantidad
         FROM servicios s
         JOIN suyos ON suyos.id = s.id
         LEFT JOIN usuarios u ON u.id = s.cancelado_por_user_id
        WHERE s.estado = 'cancelado' AND s.deleted_at IS NULL
        GROUP BY 1, 2
        ORDER BY cantidad DESC`,
      [empleadaId],
    );
    return filas.map((fila) => ({
      motivo: fila.codigo
        ? motivoDeCancelacion(fila.codigo)
        : 'Sin motivo anotado',
      atribuidaA: cancellationParty(fila.codigo as CancellationReason | null),
      quien: fila.quien,
      cantidad: fila.cantidad,
    }));
  }

  private async choferes(
    empleadaId: string,
  ): Promise<EmployeeHistory['choferes']> {
    return await this.dataSource.query(
      `WITH ${SUYOS}
       SELECT c.id AS "choferId", c.nombre,
              COUNT(*)::int AS viajes,
              COUNT(*) FILTER (WHERE v.estado = 'finalizado')::int AS completados,
              MAX(COALESCE(v.hora_fin_viaje, v.hora_inicio_viaje, v.hora_aceptacion, v.hora_notificacion)) AS "ultimoAt",
              (SELECT AVG(r.stars)::float FROM interaction_ratings r
                WHERE r.employee_id = $1 AND r.driver_id = c.id AND r.direction = 'driver_to_employee') AS "calificacionQueLeDio",
              (SELECT AVG(r.stars)::float FROM interaction_ratings r
                WHERE r.employee_id = $1 AND r.driver_id = c.id AND r.direction = 'employee_to_driver') AS "calificacionQueElla"
         FROM viajes v
         JOIN suyos ON suyos.id = v.servicio_id
         JOIN choferes c ON c.id = v.chofer_id
        WHERE ${VIAJE_SUYO}
        GROUP BY c.id, c.nombre
        ORDER BY viajes DESC`,
      [empleadaId],
    );
  }

  private async clientes(
    empleadaId: string,
  ): Promise<EmployeeHistory['clientes']> {
    return await this.dataSource.query(
      `WITH ${SUYOS}
       SELECT cl.id AS "clienteId",
              COALESCE(cl.nombre, 'Cliente sin nombre') AS nombre,
              COUNT(*)::int AS servicios,
              COUNT(*) FILTER (WHERE s.estado = 'cancelado')::int AS cancelados,
              COALESCE(SUM(${IMPORTE_SUYO}) FILTER (WHERE s.estado = 'finalizado'), 0)::float AS ingreso,
              MAX(${FECHA_DEL_SERVICIO}) AS "ultimoAt"
         FROM servicios s
         JOIN suyos ON suyos.id = s.id
         JOIN clientes cl ON cl.id = s.cliente_id
         LEFT JOIN service_participants sp ON sp.service_id = s.id AND sp.employee_id = $1
        WHERE s.deleted_at IS NULL
        GROUP BY cl.id, cl.nombre
        ORDER BY servicios DESC, "ultimoAt" DESC
        LIMIT 20`,
      [empleadaId],
    );
  }

  private async servicios(
    empleadaId: string,
  ): Promise<EmployeeHistory['servicios']> {
    const filas: Array<
      Omit<EmployeeHistory['servicios'][number], 'canceladoPor'> & {
        canceladoPorNombre: string | null;
        canceladoPorRol: string | null;
      }
    > = await this.dataSource.query(
      `WITH ${SUYOS}
       SELECT s.id,
              ${FECHA_DEL_SERVICIO} AS fecha,
              s.estado,
              s.estado_operativo AS "estadoOperativo",
              s.service_type AS tipo,
              s.registro_manual AS "registroManual",
              (s.empleada_id <> $1) AS "comoParticipante",
              COALESCE(cl.nombre, s.cliente_nombre_libre) AS cliente,
              s.cliente_id AS "clienteId",
              (${IMPORTE_SUYO})::float AS total,
              s.metodo_pago AS "metodoPago",
              COALESCE(s.duracion_final_horas, s.duracion_pactada_horas)::float AS horas,
              s.location_name_snapshot AS lugar,
              s.motivo_cancelacion AS "motivoCancelacion",
              s.nota_cancelacion AS "notaCancelacion",
              cu.nombre AS "canceladoPorNombre",
              cu.rol::text AS "canceladoPorRol",
              (SELECT AVG(r.stars)::float FROM interaction_ratings r
                WHERE r.service_id = s.id AND r.employee_id = $1 AND r.direction = 'client_to_employee') AS calificacion,
              COALESCE((
                SELECT json_agg(json_build_object(
                         'tipo', v.tipo,
                         'estado', v.estado,
                         'chofer', ch.nombre,
                         'externo', CASE WHEN v.proveedor_transporte IS DISTINCT FROM 'interno'
                                      THEN COALESCE(v.external_platform, initcap(v.proveedor_transporte)) END
                       ) ORDER BY v.hora_notificacion)
                  FROM viajes v
                  LEFT JOIN choferes ch ON ch.id = v.chofer_id
                 WHERE v.servicio_id = s.id AND ${VIAJE_SUYO}
              ), '[]'::json) AS viajes
         FROM servicios s
         JOIN suyos ON suyos.id = s.id
         LEFT JOIN service_participants sp ON sp.service_id = s.id AND sp.employee_id = $1
         LEFT JOIN clientes cl ON cl.id = s.cliente_id
         LEFT JOIN usuarios cu ON cu.id = s.cancelado_por_user_id
        WHERE s.deleted_at IS NULL
        ORDER BY fecha DESC
        LIMIT $2`,
      [empleadaId, TOPE_SERVICIOS],
    );
    return filas.map(({ canceladoPorNombre, canceladoPorRol, ...fila }) => ({
      ...fila,
      motivoCancelacion: fila.motivoCancelacion
        ? motivoDeCancelacion(fila.motivoCancelacion)
        : null,
      canceladoPor: canceladoPorRol
        ? `${canceladoPorNombre ?? 'Sin nombre'} (${ROL_LEGIBLE[canceladoPorRol] ?? canceladoPorRol})`
        : null,
    }));
  }

  /**
   * La linea de tiempo. Cada rama devuelve las mismas cinco columnas y una
   * clave; el titulo, la categoria y el tono se ponen en TypeScript
   * (`describirEvento`) para que el texto no viva repartido por el SQL.
   *
   * Se piden `TOPE_EVENTOS + 1` filas para saber si hubo recorte sin contar.
   */
  private async eventos(
    empleadaId: string,
    usuarioId: string | null,
  ): Promise<EventoDelHistorial[]> {
    const filas: FilaEvento[] = await this.dataSource.query(
      `WITH ${SUYOS},
       tocados AS (
         SELECT id FROM suyos
         UNION SELECT id FROM servicios WHERE empleada_anterior_id = $1
       )
       SELECT at, clave, NULLIF(detalle, '') AS detalle, servicio_id, monto FROM (
         SELECT e.created_at AS at, 'alta'::text AS clave, NULL::text AS detalle,
                NULL::uuid AS servicio_id, NULL::float AS monto
           FROM empleadas e WHERE e.id = $1

         UNION ALL
         SELECT s.created_at,
                CASE WHEN s.registro_manual THEN 'servicio_manual'
                     WHEN s.service_type = 'grupal' THEN 'servicio_grupal'
                     ELSE 'servicio_creado' END,
                concat_ws(' · ', COALESCE(cl.nombre, s.cliente_nombre_libre, 'Cliente sin nombre'),
                          s.location_name_snapshot,
                          trim(to_char(s.duracion_pactada_horas, 'FM990.##')) || ' h'),
                s.id, s.total_final::float
           FROM servicios s JOIN suyos ON suyos.id = s.id
           LEFT JOIN clientes cl ON cl.id = s.cliente_id

         UNION ALL
         SELECT e.occurred_at, 'op:' || e.type,
                concat_ws(' · ', e.payload->>'reason', e.payload->>'motivo'),
                e.service_id, NULL
           FROM service_operation_events e JOIN tocados t ON t.id = e.service_id
          WHERE e.type NOT IN ('PREPARAR', 'ESPERAR_TRANSPORTE_IDA', 'SERVICE_FLOW_COMPLETED',
                               'SERVICE_EXTENDED', 'SERVICE_EXTRA_ADDED')
            AND (e.actor_type <> 'empleada' OR e.actor_user_id IS NOT DISTINCT FROM $2::uuid)

         UNION ALL
         SELECT COALESCE(s.hora_fin_servicio, s.updated_at), 'servicio_finalizado',
                concat_ws(' · ', trim(to_char(COALESCE(s.duracion_final_horas, s.duracion_pactada_horas), 'FM990.##')) || ' h',
                          s.metodo_pago::text),
                s.id, s.total_final::float
           FROM servicios s JOIN suyos ON suyos.id = s.id
          WHERE s.estado = 'finalizado'

         UNION ALL
         SELECT s.cancelado_at, 'servicio_cancelado',
                concat_ws(' · ', s.motivo_cancelacion, s.nota_cancelacion,
                          'por ' || COALESCE(u.nombre, u.rol::text)),
                s.id, s.total_final::float
           FROM servicios s JOIN suyos ON suyos.id = s.id
           LEFT JOIN usuarios u ON u.id = s.cancelado_por_user_id
          WHERE s.cancelado_at IS NOT NULL

         UNION ALL
         SELECT s.reasignado_at, 'reasignado_fuera',
                concat_ws(' · ', s.motivo_reasignacion, 'pasó a ' || otra.nombre_artistico),
                s.id, NULL
           FROM servicios s LEFT JOIN empleadas otra ON otra.id = s.empleada_id
          WHERE s.empleada_anterior_id = $1 AND s.reasignado_at IS NOT NULL

         UNION ALL
         SELECT s.reasignado_at, 'reasignado_dentro',
                concat_ws(' · ', s.motivo_reasignacion, 'venía de ' || otra.nombre_artistico),
                s.id, NULL
           FROM servicios s LEFT JOIN empleadas otra ON otra.id = s.empleada_anterior_id
          WHERE s.empleada_id = $1 AND s.reasignado_at IS NOT NULL

         UNION ALL
         SELECT s.cerrado_por_oficina_at, 'cierre_oficina', s.motivo_cierre_oficina, s.id, NULL
           FROM servicios s JOIN suyos ON suyos.id = s.id
          WHERE s.cerrado_por_oficina_at IS NOT NULL

         UNION ALL
         SELECT s.administrative_void_at, 'anulado', s.administrative_void_reason, s.id, NULL
           FROM servicios s JOIN suyos ON suyos.id = s.id
          WHERE s.administrative_void_at IS NOT NULL

         UNION ALL
         SELECT a.created_at, 'auditoria:' || a.action,
                concat_ws(' · ', a.reason, 'por ' || a.actor_role), a.service_id, NULL
           FROM service_admin_audit a JOIN servicios s ON s.id = a.service_id
          WHERE s.empleada_id = $1

         UNION ALL
         SELECT COALESCE(v.hora_fin_viaje, v.hora_inicio_viaje, v.hora_aceptacion, v.hora_notificacion),
                'viaje:' || v.estado::text,
                concat_ws(' · ',
                          CASE v.tipo WHEN 'ida' THEN 'Ida' ELSE 'Regreso' END,
                          COALESCE(ch.nombre,
                                   CASE WHEN v.proveedor_transporte IS DISTINCT FROM 'interno'
                                        THEN COALESCE(v.external_platform, initcap(v.proveedor_transporte)) END,
                                   'Sin chofer'),
                          'placa ' || ch.vehiculo_placa),
                v.servicio_id, v.tarifa::float
           FROM viajes v JOIN suyos ON suyos.id = v.servicio_id
           LEFT JOIN choferes ch ON ch.id = v.chofer_id
          WHERE ${VIAJE_SUYO}

         UNION ALL
         SELECT v.corregido_at, 'viaje_corregido',
                concat_ws(' · ', v.motivo_correccion, 'antes ' || antes.nombre, 'ahora ' || ch.nombre),
                v.servicio_id, NULL
           FROM viajes v JOIN suyos ON suyos.id = v.servicio_id
           LEFT JOIN choferes ch ON ch.id = v.chofer_id
           LEFT JOIN choferes antes ON antes.id = v.chofer_anterior_id
          WHERE v.corregido_at IS NOT NULL

         UNION ALL
         SELECT x.registrada_at, 'extension',
                concat_ws(' · ', trim(to_char(x.horas_agregadas, 'FM990.##')) || ' h más',
                          'la aceptó ' || x.aceptada_por::text),
                x.servicio_id, x.monto_agregado::float
           FROM extensiones_servicio x JOIN suyos ON suyos.id = x.servicio_id

         UNION ALL
         SELECT x.registrado_at, 'extra', concat_ws(' · ', c.nombre, x.metodo_pago::text),
                x.servicio_id, x.precio_cobrado::float
           FROM extras_servicio x JOIN suyos ON suyos.id = x.servicio_id
           LEFT JOIN extras_catalogo c ON c.id = x.extra_catalogo_id
           LEFT JOIN service_participants p ON p.id = x.participant_id
          WHERE x.participant_id IS NULL OR p.employee_id = $1

         UNION ALL
         SELECT p.solicitada_at,
                CASE WHEN p.aprobada THEN 'prorroga_aprobada'
                     WHEN p.aprobada = false THEN 'prorroga_rechazada'
                     ELSE 'prorroga' END,
                p.minutos_solicitados::text || ' min', p.servicio_id, NULL
           FROM prorrogas p JOIN suyos ON suyos.id = p.servicio_id

         UNION ALL
         SELECT r.created_at, 'reporte_recibido',
                concat_ws(' · ', r.category::text, 'de ' || r.reporter_type, r.status, r.outcome,
                          left(r.description, 240)),
                r.service_id, NULL
           FROM conduct_reports r WHERE r.subject_type = 'employee' AND r.subject_id = $1

         UNION ALL
         SELECT r.subject_statement_at, 'descargo', left(r.subject_statement, 240), r.service_id, NULL
           FROM conduct_reports r
          WHERE r.subject_type = 'employee' AND r.subject_id = $1 AND r.subject_statement_at IS NOT NULL

         UNION ALL
         SELECT r.created_at, 'reporte_hecho',
                concat_ws(' · ', r.category::text, 'a ' || r.subject_type, r.status, left(r.description, 240)),
                r.service_id, NULL
           FROM conduct_reports r WHERE r.reporter_type = 'employee' AND r.reporter_id = $1

         UNION ALL
         SELECT r.created_at, 'queja',
                concat_ws(' · ', r.category::text, 'de ' || r.origin::text, r.priority::text, r.status::text,
                          left(r.description, 240)),
                r.service_id, NULL
           FROM employee_reports r WHERE r.employee_id = $1

         UNION ALL
         SELECT r.resolved_at, 'queja_resuelta', concat_ws(' · ', r.status::text, left(r.resolution, 240)),
                r.service_id, NULL
           FROM employee_reports r WHERE r.employee_id = $1 AND r.resolved_at IS NOT NULL

         UNION ALL
         SELECT d.created_at, 'sancion:' || d.type,
                concat_ws(' · ', d.reason,
                          'hasta ' || to_char(d.ends_at AT TIME ZONE $3, 'DD/MM/YYYY')),
                NULL, NULLIF(d.fine_amount, 0)::float
           FROM disciplinary_sanctions d WHERE d.subject_type = 'employee' AND d.subject_id = $1

         UNION ALL
         SELECT d.revoked_at, 'sancion_revocada', d.revocation_reason, NULL, NULL
           FROM disciplinary_sanctions d
          WHERE d.subject_type = 'employee' AND d.subject_id = $1 AND d.revoked_at IS NOT NULL

         UNION ALL
         SELECT r.created_at, 'calif:' || r.direction::text,
                concat_ws(' · ', r.stars::text || ' de 5',
                          CASE WHEN r.direction::text LIKE '%driver%' THEN ch.nombre ELSE cl.nombre END,
                          left(r.comment, 240),
                          'apelación ' || r.appeal_status),
                r.service_id, NULL
           FROM interaction_ratings r
           LEFT JOIN choferes ch ON ch.id = r.driver_id
           LEFT JOIN clientes cl ON cl.id = r.client_id
          WHERE r.employee_id = $1

         UNION ALL
         SELECT sv.created_at, 'encuesta_chofer',
                concat_ws(' · ', ch.nombre, 'vestimenta ' || sv.vestimenta, 'trato ' || sv.trato,
                          left(sv.comentario, 240)),
                v.servicio_id, NULL
           FROM driver_trip_surveys sv
           LEFT JOIN choferes ch ON ch.id = sv.chofer_id
           LEFT JOIN viajes v ON v.id = sv.viaje_id
          WHERE sv.empleada_id = $1

         UNION ALL
         SELECT d.created_at, 'deuda', d.description, NULL, d.amount::float
           FROM liquidation_debts d WHERE d.employee_id = $1 AND d.deleted_at IS NULL

         UNION ALL
         SELECT p.created_at, 'abono_deuda', concat_ws(' · ', d.description, p.note), NULL, p.amount::float
           FROM liquidation_payments p JOIN liquidation_debts d ON d.id = p.debt_id
          WHERE d.employee_id = $1 AND p.deleted_at IS NULL

         UNION ALL
         SELECT p.created_at,
                CASE WHEN p.origin = 'weekly_offset' THEN 'efectivo_corte' ELSE 'efectivo_entregado' END,
                p.note, NULL, p.amount::float
           FROM employee_cash_payments p WHERE p.employee_id = $1

         UNION ALL
         SELECT p.reverted_at, 'efectivo_deshecho', p.reverted_reason, NULL, p.amount::float
           FROM employee_cash_payments p WHERE p.employee_id = $1 AND p.reverted_at IS NOT NULL

         UNION ALL
         SELECT w.confirmed_at, 'semana_pagada',
                to_char(w.week_start, 'DD/MM') || ' al ' || to_char(w.week_end, 'DD/MM/YYYY'),
                NULL, w.net_employee_pay::float
           FROM employee_weekly_settlements w WHERE w.employee_id = $1 AND w.confirmed_at IS NOT NULL

         UNION ALL
         SELECT f.created_at, 'foto_subida', 'semana del ' || to_char(f.semana_inicio, 'DD/MM/YYYY'), NULL, NULL
           FROM weekly_photo_submissions f WHERE f.empleada_id = $1

         UNION ALL
         SELECT f.revisado_at, 'foto:' || f.estado, f.motivo_rechazo, NULL, NULL
           FROM weekly_photo_submissions f WHERE f.empleada_id = $1 AND f.revisado_at IS NOT NULL

         UNION ALL
         SELECT o.assigned_at,
                CASE WHEN o.is_renewal THEN 'reglamento_renovado' ELSE 'reglamento_asignado' END,
                NULL, NULL, NULL
           FROM employee_onboardings o WHERE o.employee_id = $1

         UNION ALL
         SELECT o.completed_at, 'reglamento_completado', 'mejor puntaje ' || o.best_score::text, NULL, NULL
           FROM employee_onboardings o WHERE o.employee_id = $1 AND o.completed_at IS NOT NULL

         UNION ALL
         SELECT a.completed_at, 'cuestionario',
                a.correct_answers::text || ' de ' || a.total_questions::text
                  || ' correctas · intento ' || a.attempt_number::text,
                NULL, NULL
           FROM questionnaire_attempts a JOIN employee_onboardings o ON o.id = a.onboarding_id
          WHERE o.employee_id = $1 AND a.completed_at IS NOT NULL

         UNION ALL
         SELECT cp.created_at, 'reto_inscrita', c.title, NULL, NULL
           FROM challenge_participants cp JOIN challenges c ON c.id = cp.challenge_id
          WHERE cp.participant_id = $1

         UNION ALL
         SELECT c.finished_at, 'reto_ganado', c.title, NULL, NULL
           FROM challenges c WHERE c.winner_participant_id = $1 AND c.finished_at IS NOT NULL

         UNION ALL
         SELECT m.created_at, 'solicitud_manual',
                concat_ws(' · ', m.cliente_nombre_libre, m.motivo), m.servicio_id, m.monto_cobrado::float
           FROM solicitudes_servicio_manual m WHERE m.empleada_id = $1

         UNION ALL
         SELECT m.resuelto_at, 'solicitud_manual:' || m.estado, m.nota_resolucion, m.servicio_id, NULL
           FROM solicitudes_servicio_manual m WHERE m.empleada_id = $1 AND m.resuelto_at IS NOT NULL

         UNION ALL
         SELECT MIN(a.created_at), 'acceso', NULL, NULL, NULL
           FROM auth_sessions a WHERE a.user_id = $2::uuid
          GROUP BY a.family_id
       ) eventos
       WHERE at IS NOT NULL
       ORDER BY at DESC
       LIMIT $4`,
      [empleadaId, usuarioId, APP_TIME_ZONE, TOPE_EVENTOS + 1],
    );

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
}

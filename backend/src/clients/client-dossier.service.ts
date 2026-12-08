import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { EstadoDeAcceso } from '../client-access/acceso-del-cliente.constants';
import { Clientes } from './entities/client.entity';
import { DisciplineService } from '../discipline/discipline.service';
import { APP_TIME_ZONE, enHoraDelNegocio } from '../common/locale';
import {
  aEventos,
  consultarBitacora,
  mezclarEventos,
  type Bitacora,
  type EventoDelHistorial,
  type FilaEvento,
} from '../common/historial/bitacora';
import { motivoDeCancelacion } from '../common/historial/eventos';
import {
  cancellationParty,
  type CancellationParty,
  type CancellationReason,
} from '../services/cancellation-reasons';

/** Tope de la linea de tiempo del cliente. */
const TOPE_EVENTOS = 1500;

/** Lo que devuelve cada consulta agregada, para no perder el tipo. */
interface FilaResumen {
  serviciosTotales: number;
  finalizados: number;
  cancelados: number;
  enCurso: number;
  gastoTotal: number;
  ticketPromedio: number;
  horasTotales: number;
  primerServicioAt: Date | null;
  ultimoServicioAt: Date | null;
}

interface FilaCalificaciones {
  queDio: number | null;
  queRecibio: number | null;
}

interface FilaMes {
  mes: string;
  servicios: number;
  gasto: number;
}

interface FilaLealtad {
  puntos: number | null;
  nivel: string | null;
}

/** Cuantos meses de historia se pintan en las graficas. */
const MESES_DE_SERIE = 12;

/** Tope de filas en los listados de detalle de la ficha. */
const TOPE_DETALLE = 20;

export interface ClientDossier {
  cliente: {
    id: string;
    nombre: string | null;
    primerContactoAt: Date;
    createdAt: Date;
    diasDesdePrimerContacto: number;
  };
  bloqueo: {
    bloqueado: boolean;
    tipo: string | null;
    motivo: string | null;
    desde: Date | null;
    hasta: Date | null;
  };
  resumen: {
    serviciosTotales: number;
    finalizados: number;
    cancelados: number;
    enCurso: number;
    gastoTotal: number;
    ticketPromedio: number;
    horasTotales: number;
    primerServicioAt: Date | null;
    ultimoServicioAt: Date | null;
    diasDesdeUltimoServicio: number | null;
    calificacionPromedioQueDio: number | null;
    calificacionPromedioQueRecibio: number | null;
  };
  /** Cuantos amigos ha referido y cuantos ya consumieron: mide el valor del cliente. */
  referidos: {
    total: number;
    cuadrados: number;
    enCiclo: number;
    premiosGanados: number;
    referidoPor: string | null;
  };
  /** Acceso exclusivo: estado vigente y ultimos cambios con quien y por que. */
  acceso: {
    tieneCuenta: boolean;
    estado: EstadoDeAcceso;
    origen: string;
    actualizadoAt: Date | null;
    actualizadoPor: string | null;
    eventos: Array<{
      estadoAnterior: EstadoDeAcceso | null;
      estadoNuevo: EstadoDeAcceso;
      origen: string;
      motivo: string;
      actor: string | null;
      createdAt: Date;
    }>;
  };
  porMes: Array<{ mes: string; servicios: number; gasto: number }>;
  porMetodoPago: Array<{ metodo: string; servicios: number; gasto: number }>;
  porEmpleada: Array<{
    empleadaId: string;
    nombre: string;
    servicios: number;
    gasto: number;
  }>;
  lealtad: {
    puntos: number;
    nivel: string | null;
  } | null;
  servicios: Array<{
    id: string;
    fecha: Date | null;
    estado: string;
    empleada: string | null;
    total: number;
    metodoPago: string;
    calificacion: number | null;
    registroManual: boolean;
  }>;
  reportesRecibidos: Array<{
    id: string;
    categoria: string;
    descripcion: string;
    estado: string;
    outcome: string | null;
    createdAt: Date;
  }>;
  sanciones: Array<{
    id: string;
    tipo: string;
    motivo: string;
    estado: string;
    startsAt: Date;
    endsAt: Date | null;
  }>;
  /** Historial de comprobantes con clave de rastreo repetida; el cliente no lo ve. */
  comprobantesDuplicados: Array<{
    id: string;
    estado: string;
    claveRastreo: string;
    servicioId: string | null;
    monto: number | null;
    nota: string | null;
    resueltoPor: string | null;
    createdAt: Date;
    resueltoAt: Date | null;
  }>;
  alertas: Array<{
    id: string;
    emocion: string;
    score: number | null;
    mensaje: string;
    atendida: boolean;
    createdAt: Date;
  }>;
  verificacion: {
    tieneCuenta: boolean;
    correoAt: Date | null;
    telefonoAt: Date | null;
    mayorDeEdadAt: Date | null;
    terminosAt: Date | null;
  };
  ia: { llamadasHoy: number; ultimaLlamadaAt: Date | null };
  chat: {
    conversaciones: number;
    mensajesDelCliente: number;
    mensajesDelEquipo: number;
    ultimoMensajeAt: Date | null;
  };
  cancelaciones: Array<{
    motivo: string;
    atribuidaA: CancellationParty;
    cantidad: number;
  }>;
  opinionesDeModelos: Array<{
    empleada: string | null;
    estrellas: number;
    comentario: string | null;
    createdAt: Date;
  }>;
  lugares: Array<{ lugar: string; servicios: number; ultimoAt: Date | null }>;
  bitacora: Bitacora;
  eventos: EventoDelHistorial[];
  eventosRecortados: boolean;
}

/**
 * Todo lo que sabemos de un cliente, en una sola respuesta.
 *
 * Vive aparte de `ClientsService` porque no es un CRUD: son ocho consultas de
 * agregacion contra tablas distintas, y mezclarlas con el alta y la baja de
 * clientes habria dejado un servicio que hace dos cosas sin relacion.
 *
 * Cada bloque es una consulta agregada en Postgres, no un `find` que se
 * recorre en memoria: un cliente veterano tiene cientos de servicios y miles de
 * mensajes, y la ficha se abre para mirarla, no para esperarla.
 */
@Injectable()
export class ClientDossierService {
  constructor(
    @InjectRepository(Clientes)
    private readonly clientes: Repository<Clientes>,
    private readonly dataSource: DataSource,
    private readonly discipline: DisciplineService,
  ) {}

  async build(clienteId: string): Promise<ClientDossier> {
    const cliente = await this.clientes.findOne({ where: { id: clienteId } });
    if (!cliente) throw new NotFoundException('Cliente no encontrado');

    const [
      bloqueo,
      resumen,
      porMes,
      porMetodoPago,
      porEmpleada,
      lealtad,
      servicios,
      reportesRecibidos,
      sanciones,
      alertas,
      comprobantesDuplicados,
      referidos,
      acceso,
      extra,
    ] = await Promise.all([
      this.bloqueo(clienteId),
      this.resumen(clienteId),
      this.porMes(clienteId),
      this.porMetodoPago(clienteId),
      this.porEmpleada(clienteId),
      this.lealtad(clienteId),
      this.ultimosServicios(clienteId),
      this.reportesRecibidos(clienteId),
      this.sanciones(clienteId),
      this.alertas(clienteId),
      this.comprobantesDuplicados(clienteId),
      this.referidos(clienteId),
      this.acceso(cliente),
      this.extra(clienteId, cliente.usuarioId ?? null),
    ]);

    const diasDesde = (fecha: Date | null): number | null =>
      fecha === null
        ? null
        : Math.floor((Date.now() - new Date(fecha).getTime()) / 86_400_000);

    return {
      cliente: {
        id: cliente.id,
        nombre: cliente.nombre,
        primerContactoAt: cliente.primerContactoAt,
        createdAt: cliente.createdAt,
        diasDesdePrimerContacto: diasDesde(cliente.primerContactoAt) ?? 0,
      },
      bloqueo,
      resumen: {
        ...resumen,
        diasDesdeUltimoServicio: diasDesde(resumen.ultimoServicioAt),
      },
      porMes,
      porMetodoPago,
      porEmpleada,
      lealtad,
      servicios,
      reportesRecibidos,
      sanciones,
      alertas,
      comprobantesDuplicados,
      referidos,
      acceso,
      ...extra,
    };
  }

  /**
   * Lo que se sumo a la ficha despues: verificacion, chat, IA, cancelaciones,
   * lo que opinan las modelos, donde pide y la linea de tiempo. Va en un solo
   * metodo porque comparte el usuario del cliente y se pinta en pestanas
   * propias.
   */
  private async extra(
    clienteId: string,
    usuarioId: string | null,
  ): Promise<
    Pick<
      ClientDossier,
      | 'verificacion'
      | 'ia'
      | 'chat'
      | 'cancelaciones'
      | 'opinionesDeModelos'
      | 'lugares'
      | 'bitacora'
      | 'eventos'
      | 'eventosRecortados'
    >
  > {
    const [datos, chat, cancelaciones, opiniones, lugares, filas, bitacora] =
      await Promise.all([
        this.dataSource.query(
          `SELECT correo_verificado_at AS "correoAt", telefono_verificado_at AS "telefonoAt",
                  mayor_de_edad_declarado_at AS "mayorDeEdadAt", terminos_aceptados_at AS "terminosAt",
                  COALESCE(ai_calls_today, 0)::int AS "llamadasHoy", last_ai_call_at AS "ultimaLlamadaAt"
             FROM clientes WHERE id = $1`,
          [clienteId],
        ) as Promise<
          Array<{
            correoAt: Date | null;
            telefonoAt: Date | null;
            mayorDeEdadAt: Date | null;
            terminosAt: Date | null;
            llamadasHoy: number;
            ultimaLlamadaAt: Date | null;
          }>
        >,
        this.dataSource.query(
          `SELECT COUNT(DISTINCT c.id)::int AS conversaciones,
                  COUNT(m.id) FILTER (WHERE m.sender = 'cliente')::int AS "mensajesDelCliente",
                  COUNT(m.id) FILTER (WHERE m.sender IN ('jefe', 'ia'))::int AS "mensajesDelEquipo",
                  MAX(m.created_at) AS "ultimoMensajeAt"
             FROM conversations c
             LEFT JOIN messages m ON m.conversation_id = c.id
            WHERE c.client_id = $1`,
          [clienteId],
        ) as Promise<ClientDossier['chat'][]>,
        this.dataSource.query(
          `SELECT NULLIF(motivo_cancelacion, '') AS codigo, COUNT(*)::int AS cantidad
             FROM servicios
            WHERE cliente_id = $1 AND estado = 'cancelado' AND deleted_at IS NULL
            GROUP BY 1
            ORDER BY cantidad DESC`,
          [clienteId],
        ) as Promise<Array<{ codigo: string | null; cantidad: number }>>,
        this.dataSource.query(
          `SELECT e.nombre_artistico AS empleada, r.stars AS estrellas,
                  r.comment AS comentario, r.created_at AS "createdAt"
             FROM interaction_ratings r
             LEFT JOIN empleadas e ON e.id = r.employee_id
            WHERE r.client_id = $1 AND r.direction = 'employee_to_client'
            ORDER BY r.created_at DESC
            LIMIT $2`,
          [clienteId, TOPE_DETALLE],
        ) as Promise<ClientDossier['opinionesDeModelos']>,
        this.dataSource.query(
          `SELECT COALESCE(s.location_name_snapshot, s.location_address_snapshot, 'Domicilio') AS lugar,
                  COUNT(*)::int AS servicios,
                  MAX(COALESCE(s.hora_inicio_servicio, s.fecha_programada, s.created_at)) AS "ultimoAt"
             FROM servicios s
            WHERE s.cliente_id = $1 AND s.deleted_at IS NULL
            GROUP BY 1
            ORDER BY servicios DESC
            LIMIT 10`,
          [clienteId],
        ) as Promise<ClientDossier['lugares']>,
        this.dataSource.query(
          `SELECT at, clave, NULLIF(detalle, '') AS detalle, servicio_id, monto FROM (
             SELECT c.created_at AS at, 'cl_registro'::text AS clave, NULL::text AS detalle,
                    NULL::uuid AS servicio_id, NULL::float AS monto
               FROM clientes c WHERE c.id = $1 AND c.usuario_id IS NOT NULL
             UNION ALL
             SELECT c.primer_contacto_at, 'cl_primer_contacto', NULL, NULL, NULL
               FROM clientes c WHERE c.id = $1
             UNION ALL
             SELECT c.correo_verificado_at, 'cl_correo', NULL, NULL, NULL FROM clientes c WHERE c.id = $1
             UNION ALL
             SELECT c.telefono_verificado_at, 'cl_telefono', NULL, NULL, NULL FROM clientes c WHERE c.id = $1
             UNION ALL
             SELECT cv.created_at, 'cl_conversacion', NULL, cv.service_id, NULL
               FROM conversations cv WHERE cv.client_id = $1
             UNION ALL
             SELECT s.created_at, 'cl_servicio',
                    concat_ws(' · ', e.nombre_artistico, s.location_name_snapshot, s.metodo_pago::text),
                    s.id, s.total_final::float
               FROM servicios s LEFT JOIN empleadas e ON e.id = s.empleada_id
              WHERE s.cliente_id = $1 AND s.deleted_at IS NULL
             UNION ALL
             SELECT COALESCE(s.hora_fin_servicio, s.updated_at), 'cl_servicio_finalizado',
                    e.nombre_artistico, s.id, s.total_final::float
               FROM servicios s LEFT JOIN empleadas e ON e.id = s.empleada_id
              WHERE s.cliente_id = $1 AND s.deleted_at IS NULL AND s.estado = 'finalizado'
             UNION ALL
             SELECT s.cancelado_at, 'cl_servicio_cancelado',
                    concat_ws(' · ', s.motivo_cancelacion, s.nota_cancelacion, e.nombre_artistico),
                    s.id, s.total_final::float
               FROM servicios s LEFT JOIN empleadas e ON e.id = s.empleada_id
              WHERE s.cliente_id = $1 AND s.deleted_at IS NULL AND s.cancelado_at IS NOT NULL
             UNION ALL
             SELECT r.created_at, 'calif_cliente:' || r.direction::text,
                    concat_ws(' · ', r.stars::text || ' de 5', e.nombre_artistico, left(r.comment, 240)),
                    r.service_id, NULL
               FROM interaction_ratings r LEFT JOIN empleadas e ON e.id = r.employee_id
              WHERE r.client_id = $1 AND r.direction IN ('employee_to_client', 'client_to_employee')
             UNION ALL
             SELECT r.created_at, 'reporte_recibido',
                    concat_ws(' · ', r.category::text, r.status, r.outcome, left(r.description, 240)),
                    r.service_id, NULL
               FROM conduct_reports r WHERE r.subject_type = 'client' AND r.subject_id = $1
             UNION ALL
             SELECT d.created_at, 'sancion:' || d.type, d.reason, NULL, NULLIF(d.fine_amount, 0)::float
               FROM disciplinary_sanctions d WHERE d.subject_type = 'client' AND d.subject_id = $1
             UNION ALL
             SELECT d.revoked_at, 'sancion_revocada', d.revocation_reason, NULL, NULL
               FROM disciplinary_sanctions d
              WHERE d.subject_type = 'client' AND d.subject_id = $1 AND d.revoked_at IS NOT NULL
             UNION ALL
             SELECT a.created_at, 'cl_alerta',
                    concat_ws(' · ', a.emocion_detectada, left(a.mensaje_original, 240)),
                    a.servicio_id, NULL
               FROM alertas_clientes a WHERE a.cliente_id = $1
             UNION ALL
             SELECT r.created_at, 'cl_referido', COALESCE(c2.nombre, 'Un amigo'), r.servicio_id, NULL
               FROM referidos r LEFT JOIN clientes c2 ON c2.id = r.referido_id
              WHERE r.referidor_id = $1
             UNION ALL
             SELECT l.created_at, 'cl_acceso_' || l.estado_nuevo::text, left(l.motivo, 240), NULL, NULL
               FROM accesos_de_cliente l WHERE l.cliente_id = $1
             UNION ALL
             SELECT t.created_at, 'cl_puntos',
                    concat_ws(' · ', t.points::text || ' puntos', t.description), t.servicio_id, NULL
               FROM loyalty_transactions t WHERE t.cliente_id = $1
           ) eventos
           WHERE at IS NOT NULL
           ORDER BY at DESC
           LIMIT $2`,
          [clienteId, TOPE_EVENTOS + 1],
        ) as Promise<FilaEvento[]>,
        consultarBitacora(this.dataSource, {
          usuarioId,
          objetivos: [
            { entidad: 'cliente', id: clienteId },
            { entidad: 'usuario', id: usuarioId },
          ],
        }),
      ]);

    const fila = datos[0];
    const linea = mezclarEventos(
      TOPE_EVENTOS,
      aEventos(filas),
      bitacora.eventos,
    );

    return {
      verificacion: {
        tieneCuenta: usuarioId !== null,
        correoAt: fila?.correoAt ?? null,
        telefonoAt: fila?.telefonoAt ?? null,
        mayorDeEdadAt: fila?.mayorDeEdadAt ?? null,
        terminosAt: fila?.terminosAt ?? null,
      },
      ia: {
        llamadasHoy: fila?.llamadasHoy ?? 0,
        ultimaLlamadaAt: fila?.ultimaLlamadaAt ?? null,
      },
      chat: chat[0] ?? {
        conversaciones: 0,
        mensajesDelCliente: 0,
        mensajesDelEquipo: 0,
        ultimoMensajeAt: null,
      },
      cancelaciones: cancelaciones.map((c) => ({
        motivo: c.codigo ? motivoDeCancelacion(c.codigo) : 'Sin motivo anotado',
        atribuidaA: cancellationParty(c.codigo as CancellationReason | null),
        cantidad: c.cantidad,
      })),
      opinionesDeModelos: opiniones,
      lugares,
      bitacora: bitacora.bitacora,
      eventos: linea.eventos,
      eventosRecortados: linea.recortados,
    };
  }

  /**
   * Estado del acceso y sus ultimos cambios. El estado sale de la ficha ya
   * cargada; solo la bitacora pide una consulta. El jefe ve esto, pero los
   * cambios solo los hace el admin.
   */
  private async acceso(cliente: Clientes): Promise<ClientDossier['acceso']> {
    const [eventos, quien] = await Promise.all([
      this.dataSource.query<ClientDossier['acceso']['eventos']>(
        `SELECT l.estado_anterior AS "estadoAnterior", l.estado_nuevo AS "estadoNuevo",
                l.origen, l.motivo, a.nombre AS actor, l.created_at AS "createdAt"
           FROM accesos_de_cliente l
           LEFT JOIN usuarios a ON a.id = l.actor_user_id
          WHERE l.cliente_id = $1
          ORDER BY l.created_at DESC
          LIMIT 5`,
        [cliente.id],
      ),
      cliente.accesoActualizadoPor
        ? this.dataSource.query<Array<{ nombre: string | null }>>(
            `SELECT nombre FROM usuarios WHERE id = $1`,
            [cliente.accesoActualizadoPor],
          )
        : Promise.resolve([] as Array<{ nombre: string | null }>),
    ]);
    return {
      tieneCuenta: cliente.usuarioId !== null,
      estado: cliente.accesoEstado,
      origen: cliente.accesoOrigen,
      actualizadoAt: cliente.accesoActualizadoAt ?? null,
      actualizadoPor: quien[0]?.nombre ?? null,
      eventos,
    };
  }

  private async referidos(
    clienteId: string,
  ): Promise<ClientDossier['referidos']> {
    const [conteo, quien]: [
      Array<{
        total: number;
        cuadrados: number;
        en_ciclo: number;
        premiados: number;
      }>,
      Array<{ nombre: string | null }>,
    ] = await Promise.all([
      this.dataSource.query(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE estado = 'servicio_cuadrado')::int AS cuadrados,
                COUNT(*) FILTER (WHERE recompensa_otorgada_at IS NULL)::int AS en_ciclo,
                COUNT(*) FILTER (WHERE recompensa_otorgada_at IS NOT NULL)::int AS premiados
           FROM referidos WHERE referidor_id = $1`,
        [clienteId],
      ),
      this.dataSource.query(
        `SELECT c.nombre FROM referidos r
           JOIN clientes c ON c.id = r.referidor_id
          WHERE r.referido_id = $1`,
        [clienteId],
      ),
    ]);
    const fila = conteo[0] ?? {
      total: 0,
      cuadrados: 0,
      en_ciclo: 0,
      premiados: 0,
    };
    return {
      total: fila.total,
      cuadrados: fila.cuadrados,
      enCiclo: fila.en_ciclo,
      premiosGanados: Math.floor(fila.premiados / 3),
      referidoPor: quien[0] ? (quien[0].nombre ?? 'Un cliente') : null,
    };
  }

  private async bloqueo(clienteId: string): Promise<ClientDossier['bloqueo']> {
    const sancion = await this.discipline.getActiveSanction(
      'client',
      clienteId,
    );
    return {
      bloqueado: Boolean(sancion),
      tipo: sancion?.type ?? null,
      motivo: sancion?.reason ?? null,
      desde: sancion?.startsAt ?? null,
      hasta: sancion?.endsAt ?? null,
    };
  }

  /**
   * El bloque de cabecera. `total_final` solo cuenta en los finalizados: un
   * servicio cancelado no es dinero que este cliente haya dejado.
   */
  private async resumen(
    clienteId: string,
  ): Promise<Omit<ClientDossier['resumen'], 'diasDesdeUltimoServicio'>> {
    const filas: FilaResumen[] = await this.dataSource.query(
      `SELECT
         COUNT(*)::int AS "serviciosTotales",
         COUNT(*) FILTER (WHERE estado = 'finalizado')::int AS "finalizados",
         COUNT(*) FILTER (WHERE estado = 'cancelado')::int AS "cancelados",
         COUNT(*) FILTER (WHERE estado IN ('pendiente','agendado','en_curso'))::int AS "enCurso",
         COALESCE(SUM(total_final) FILTER (WHERE estado = 'finalizado'), 0)::float AS "gastoTotal",
         COALESCE(AVG(total_final) FILTER (WHERE estado = 'finalizado'), 0)::float AS "ticketPromedio",
         COALESCE(SUM(COALESCE(duracion_final_horas, duracion_pactada_horas)) FILTER (WHERE estado = 'finalizado'), 0)::float AS "horasTotales",
         MIN(created_at) AS "primerServicioAt",
         MAX(created_at) AS "ultimoServicioAt"
       FROM servicios
       WHERE cliente_id = $1 AND deleted_at IS NULL`,
      [clienteId],
    );
    const fila = filas[0];

    const calificaciones: FilaCalificaciones[] = await this.dataSource.query(
      `SELECT
         AVG(stars) FILTER (WHERE direction = 'client_to_employee')::float AS "queDio",
         AVG(stars) FILTER (WHERE direction = 'employee_to_client')::float AS "queRecibio"
       FROM interaction_ratings rating
       JOIN servicios service ON service.id = rating.service_id
       WHERE rating.client_id = $1 AND service.deleted_at IS NULL`,
      [clienteId],
    );

    return {
      serviciosTotales: fila.serviciosTotales,
      finalizados: fila.finalizados,
      cancelados: fila.cancelados,
      enCurso: fila.enCurso,
      gastoTotal: Number(fila.gastoTotal.toFixed(2)),
      ticketPromedio: Number(fila.ticketPromedio.toFixed(2)),
      horasTotales: Number(fila.horasTotales.toFixed(2)),
      primerServicioAt: fila.primerServicioAt,
      ultimoServicioAt: fila.ultimoServicioAt,
      calificacionPromedioQueDio: calificaciones[0]?.queDio ?? null,
      calificacionPromedioQueRecibio: calificaciones[0]?.queRecibio ?? null,
    };
  }

  /**
   * Serie mensual para la grafica. Se generan los meses vacios tambien: una
   * linea que salta de enero a junio miente sobre lo que paso en medio.
   */
  private async porMes(clienteId: string): Promise<ClientDossier['porMes']> {
    const filas: FilaMes[] = await this.dataSource.query(
      `SELECT
         to_char(date_trunc('month', created_at AT TIME ZONE $2), 'YYYY-MM') AS mes,
         COUNT(*)::int AS servicios,
         COALESCE(SUM(total_final) FILTER (WHERE estado = 'finalizado'), 0)::float AS gasto
       FROM servicios
       WHERE cliente_id = $1
         AND deleted_at IS NULL
         AND created_at >= (
           date_trunc('month', now() AT TIME ZONE $2) - make_interval(months => $3)
         ) AT TIME ZONE $2
       GROUP BY 1
       ORDER BY 1`,
      [clienteId, APP_TIME_ZONE, MESES_DE_SERIE - 1],
    );

    const porMes = new Map(filas.map((fila) => [fila.mes, fila]));
    const serie: ClientDossier['porMes'] = [];
    // El SQL agrupa los meses en hora de Mexico: el cursor tiene que contarlos
    // igual, o en un servidor UTC la serie se corre un mes los primeros dias.
    const cursor = enHoraDelNegocio(new Date());
    cursor.setUTCDate(1);
    cursor.setUTCMonth(cursor.getUTCMonth() - (MESES_DE_SERIE - 1));
    for (let i = 0; i < MESES_DE_SERIE; i++) {
      const clave = `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, '0')}`;
      const fila = porMes.get(clave);
      serie.push({
        mes: clave,
        servicios: fila?.servicios ?? 0,
        gasto: Number((fila?.gasto ?? 0).toFixed(2)),
      });
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
    return serie;
  }

  private async porMetodoPago(
    clienteId: string,
  ): Promise<ClientDossier['porMetodoPago']> {
    return await this.dataSource.query(
      `SELECT
         metodo_pago AS metodo,
         COUNT(*)::int AS servicios,
         COALESCE(SUM(total_final) FILTER (WHERE estado = 'finalizado'), 0)::float AS gasto
       FROM servicios
       WHERE cliente_id = $1 AND deleted_at IS NULL
       GROUP BY 1
       ORDER BY servicios DESC`,
      [clienteId],
    );
  }

  private async porEmpleada(
    clienteId: string,
  ): Promise<ClientDossier['porEmpleada']> {
    return await this.dataSource.query(
      `SELECT
         e.id AS "empleadaId",
         e.nombre_artistico AS nombre,
         COUNT(*)::int AS servicios,
         COALESCE(SUM(s.total_final) FILTER (WHERE s.estado = 'finalizado'), 0)::float AS gasto
       FROM servicios s
       JOIN empleadas e ON e.id = s.empleada_id
       WHERE s.cliente_id = $1 AND s.deleted_at IS NULL
       GROUP BY e.id, e.nombre_artistico
       ORDER BY servicios DESC
       LIMIT 10`,
      [clienteId],
    );
  }

  private async lealtad(clienteId: string): Promise<ClientDossier['lealtad']> {
    const filas: FilaLealtad[] = await this.dataSource.query(
      `SELECT m.points_balance::float AS puntos, t.name AS nivel
         FROM client_memberships m
         LEFT JOIN loyalty_tiers t ON t.id = m.tier_id
        WHERE m.cliente_id = $1
        LIMIT 1`,
      [clienteId],
    );
    const fila = filas[0];
    return fila ? { puntos: fila.puntos ?? 0, nivel: fila.nivel } : null;
  }

  private async ultimosServicios(
    clienteId: string,
  ): Promise<ClientDossier['servicios']> {
    return await this.dataSource.query(
      `SELECT
         s.id,
         COALESCE(s.hora_inicio_servicio, s.fecha_programada, s.created_at) AS fecha,
         s.estado,
         e.nombre_artistico AS empleada,
         s.total_final::float AS total,
         s.metodo_pago AS "metodoPago",
         s.calificacion,
         s.registro_manual AS "registroManual"
       FROM servicios s
       LEFT JOIN empleadas e ON e.id = s.empleada_id
       WHERE s.cliente_id = $1 AND s.deleted_at IS NULL
       ORDER BY fecha DESC
       LIMIT $2`,
      [clienteId, TOPE_DETALLE],
    );
  }

  /** Lo que las empleadas han reportado de el, que es lo que sostiene un veto. */
  private async reportesRecibidos(
    clienteId: string,
  ): Promise<ClientDossier['reportesRecibidos']> {
    return await this.dataSource.query(
      `SELECT id, category AS categoria, description AS descripcion,
              status AS estado, outcome, created_at AS "createdAt"
         FROM conduct_reports
        WHERE subject_type = 'client' AND subject_id = $1
        ORDER BY created_at DESC
        LIMIT $2`,
      [clienteId, TOPE_DETALLE],
    );
  }

  private async sanciones(
    clienteId: string,
  ): Promise<ClientDossier['sanciones']> {
    return await this.dataSource.query(
      `SELECT id, type AS tipo, reason AS motivo, status AS estado,
              starts_at AS "startsAt", ends_at AS "endsAt"
         FROM disciplinary_sanctions
        WHERE subject_type = 'client' AND subject_id = $1
        ORDER BY created_at DESC
        LIMIT $2`,
      [clienteId, TOPE_DETALLE],
    );
  }

  private async comprobantesDuplicados(
    clienteId: string,
  ): Promise<ClientDossier['comprobantesDuplicados']> {
    return await this.dataSource.query(
      `SELECT i.id, i.estado, i.clave_rastreo AS "claveRastreo",
              i.servicio_id AS "servicioId", v.monto::float AS monto,
              i.nota_resolucion AS nota,
              COALESCE(u.nombre, u.email) AS "resueltoPor",
              i.created_at AS "createdAt", i.resuelto_at AS "resueltoAt"
         FROM receipt_duplicate_incidents i
         LEFT JOIN payment_receipt_validations v ON v.id = i.receipt_id
         LEFT JOIN usuarios u ON u.id = i.resuelto_por_user_id
        WHERE i.cliente_id = $1
        ORDER BY i.created_at DESC
        LIMIT $2`,
      [clienteId, TOPE_DETALLE],
    );
  }

  private async alertas(clienteId: string): Promise<ClientDossier['alertas']> {
    return await this.dataSource.query(
      `SELECT id, emocion_detectada AS emocion, score_sentimiento::float AS score,
              mensaje_original AS mensaje, atendida, created_at AS "createdAt"
         FROM alertas_clientes
        WHERE cliente_id = $1
        ORDER BY created_at DESC
        LIMIT $2`,
      [clienteId, TOPE_DETALLE],
    );
  }
}

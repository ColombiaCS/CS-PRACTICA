import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { motivoDeCancelacion } from '../common/historial/eventos';
import {
  aEventos,
  mezclarEventos,
  type EventoDelHistorial,
  type FilaEvento,
} from '../common/historial/bitacora';
import {
  cancellationParty,
  type CancellationParty,
  type CancellationReason,
} from './cancellation-reasons';

/** Un servicio normal no pasa de un centenar de eventos; esto es por si acaso. */
const TOPE_EVENTOS = 600;

const ROL_LEGIBLE: Record<string, string> = {
  admin: 'administración',
  jefe: 'jefe',
  auditor: 'auditoría',
  empleada: 'modelo',
  chofer: 'chofer',
  cliente: 'cliente',
  system: 'sistema',
};

/** "Beto (jefe)", o el rol solo si la persona ya no existe. */
const quien = (nombre: string | null, rol: string | null): string | null =>
  rol
    ? `${nombre ?? 'Sin nombre'} (${ROL_LEGIBLE[rol] ?? rol})`
    : (nombre ?? null);

export interface PersonaDelServicio {
  id: string;
  nombre: string;
}

export interface ServiceRecord {
  personas: {
    modelo: PersonaDelServicio | null;
    modeloAnterior: PersonaDelServicio | null;
    cliente: (PersonaDelServicio & { serviciosAntes: number }) | null;
    clienteLibre: string | null;
    jefe: (PersonaDelServicio & { rol: string }) | null;
    /** Quien acepto la solicitud: el primer jefe o admin que la asigno. */
    atendidoPor: string | null;
    canceladoPor: string | null;
    reasignadoPor: string | null;
    cerradoPor: string | null;
    anuladoPor: string | null;
  };
  /** Lo que tardo cada paso; `null` si el paso no ocurrio. */
  tiempos: {
    minutosParaAtender: number | null;
    minutosParaQueAceptaraLaModelo: number | null;
    /** Positivo: empezo tarde respecto a la hora estimada. */
    minutosDeRetrasoAlEmpezar: number | null;
  };
  cancelacion: {
    motivo: string;
    atribuidaA: CancellationParty;
  } | null;
  participantes: Array<{
    empleadaId: string;
    nombre: string;
    rol: string;
    estado: string;
    horas: number | null;
    subtotal: number | null;
  }>;
  viajes: Array<{
    id: string;
    tipo: string;
    estado: string;
    chofer: (PersonaDelServicio & { placa: string | null }) | null;
    choferAnterior: string | null;
    motivoCorreccion: string | null;
    externo: string | null;
    choferesNotificados: number;
    notificadoAt: Date | null;
    aceptadoAt: Date | null;
    inicioAt: Date | null;
    finAt: Date | null;
    minutosParaAceptar: number | null;
    pasajeras: string[];
  }>;
  extras: Array<{
    /** Para que el admin pueda corregir o quitar el extra desde el expediente. */
    id: string;
    at: Date;
    nombre: string;
    precio: number;
    metodoPago: string | null;
    modelo: string | null;
  }>;
  extensiones: Array<{
    id: string;
    at: Date;
    horas: number;
    monto: number;
    aceptadaPor: string | null;
  }>;
  conducta: {
    reportes: Array<{
      at: Date;
      categoria: string;
      deQuien: string;
      sobreQuien: string;
      estado: string;
      descripcion: string | null;
    }>;
    calificaciones: Array<{
      at: Date;
      de: string;
      para: string;
      estrellas: number;
      comentario: string | null;
      apelacion: string | null;
    }>;
    encuestas: Array<{
      at: Date;
      chofer: string | null;
      vestimenta: string | null;
      trato: string | null;
      comentario: string | null;
    }>;
    alertas: Array<{
      at: Date;
      mensaje: string;
      emocion: string | null;
      atendida: boolean;
    }>;
  };
  chat: {
    conversacionId: string;
    mensajes: number;
    tomadoPor: string | null;
    tomadoAt: Date | null;
  } | null;
  eventos: EventoDelHistorial[];
  eventosRecortados: boolean;
}

/** Quien manda o recibe en una calificacion, en palabras. */
const LADO: Record<string, [string, string]> = {
  client_to_employee: ['cliente', 'modelo'],
  employee_to_client: ['modelo', 'cliente'],
  driver_to_employee: ['chofer', 'modelo'],
  employee_to_driver: ['modelo', 'chofer'],
};

const TIPO_PERSONA: Record<string, string> = {
  client: 'cliente',
  employee: 'modelo',
  driver: 'chofer',
  cliente: 'cliente',
  empleada: 'modelo',
  chofer: 'chofer',
};

/**
 * El expediente de un servicio: quien lo atendio, quien lo hizo, quien lo
 * llevo y quien lo cancelo, con nombre; cuanto tardo cada paso, y todo lo que
 * paso alrededor (extras, reportes, calificaciones, chat) en una sola linea de
 * tiempo.
 *
 * El detalle del servicio ya traia el cobro y los pagos; esto es lo que faltaba
 * para leerlo sin tener que ir a la ficha de cada persona.
 */
@Injectable()
export class ServiceRecordService {
  constructor(private readonly dataSource: DataSource) {}

  async build(servicioId: string): Promise<ServiceRecord> {
    const [base] = await this.base(servicioId);
    if (!base) throw new NotFoundException('Servicio no encontrado');

    const [
      participantes,
      viajes,
      extras,
      extensiones,
      conducta,
      chat,
      eventos,
    ] = await Promise.all([
      this.participantes(servicioId),
      this.viajes(servicioId),
      this.extras(servicioId),
      this.extensiones(servicioId),
      this.conducta(servicioId),
      this.chat(servicioId),
      this.eventos(servicioId),
    ]);
    const linea = mezclarEventos(TOPE_EVENTOS, eventos);

    const minutos = (desde: Date | null, hasta: Date | null) =>
      desde && hasta
        ? Math.round(
            (new Date(hasta).getTime() - new Date(desde).getTime()) / 60_000,
          )
        : null;

    return {
      personas: {
        modelo: base.modelo_id
          ? { id: base.modelo_id, nombre: base.modelo ?? 'Sin nombre' }
          : null,
        modeloAnterior: base.modelo_anterior_id
          ? {
              id: base.modelo_anterior_id,
              nombre: base.modelo_anterior ?? 'Sin nombre',
            }
          : null,
        cliente: base.cliente_id
          ? {
              id: base.cliente_id,
              nombre: base.cliente ?? 'Cliente sin nombre',
              serviciosAntes: base.servicios_antes,
            }
          : null,
        clienteLibre: base.cliente_libre,
        jefe: base.jefe_id
          ? {
              id: base.jefe_id,
              nombre: base.jefe ?? 'Sin nombre',
              rol: base.jefe_rol ?? 'jefe',
            }
          : null,
        atendidoPor: quien(base.atendio, base.atendio_rol),
        canceladoPor: base.cancelado_at
          ? (quien(base.cancelo, base.cancelo_rol) ?? 'El sistema')
          : null,
        reasignadoPor: quien(base.reasigno, base.reasigno_rol),
        cerradoPor: quien(base.cerro, base.cerro_rol),
        anuladoPor: quien(base.anulo, base.anulo_rol),
      },
      tiempos: {
        minutosParaAtender: minutos(base.created_at, base.atendido_at),
        minutosParaQueAceptaraLaModelo: minutos(
          base.aceptacion_pedida_at,
          base.aceptacion_empleada_at,
        ),
        minutosDeRetrasoAlEmpezar: minutos(
          base.hora_inicio_estimada,
          base.hora_inicio_servicio,
        ),
      },
      cancelacion:
        base.estado === 'cancelado'
          ? {
              motivo: base.motivo_cancelacion
                ? motivoDeCancelacion(base.motivo_cancelacion)
                : 'Sin motivo anotado',
              atribuidaA: cancellationParty(
                (base.motivo_cancelacion || null) as CancellationReason | null,
              ),
            }
          : null,
      participantes,
      viajes,
      extras,
      extensiones,
      conducta,
      chat,
      eventos: linea.eventos,
      eventosRecortados: linea.recortados,
    };
  }

  private base(servicioId: string) {
    return this.dataSource.query(
      `WITH atencion AS (
         SELECT e.occurred_at, u.nombre, u.rol::text AS rol
           FROM service_operation_events e
           LEFT JOIN usuarios u ON u.id = e.actor_user_id
          WHERE e.service_id = $1 AND e.type = 'ASIGNAR'
          ORDER BY e.occurred_at
          LIMIT 1
       )
       SELECT s.estado, s.created_at, s.hora_inicio_estimada, s.hora_inicio_servicio,
              s.aceptacion_empleada_at, s.motivo_cancelacion, s.cancelado_at,
              s.cliente_nombre_libre AS cliente_libre,
              e.id AS modelo_id, e.nombre_artistico AS modelo,
              ea.id AS modelo_anterior_id, ea.nombre_artistico AS modelo_anterior,
              cl.id AS cliente_id, cl.nombre AS cliente,
              (SELECT COUNT(*)::int FROM servicios s2
                WHERE s2.cliente_id = s.cliente_id AND s2.id <> s.id
                  AND s2.deleted_at IS NULL AND s2.created_at < s.created_at) AS servicios_antes,
              j.id AS jefe_id, j.nombre AS jefe, j.rol::text AS jefe_rol,
              (SELECT occurred_at FROM atencion) AS atendido_at,
              (SELECT nombre FROM atencion) AS atendio,
              (SELECT rol FROM atencion) AS atendio_rol,
              (SELECT MIN(occurred_at) FROM service_operation_events
                WHERE service_id = $1 AND type = 'EMPLOYEE_ACCEPTANCE_REQUESTED') AS aceptacion_pedida_at,
              uc.nombre AS cancelo, uc.rol::text AS cancelo_rol,
              ur.nombre AS reasigno, ur.rol::text AS reasigno_rol,
              uo.nombre AS cerro, uo.rol::text AS cerro_rol,
              ua.nombre AS anulo, ua.rol::text AS anulo_rol
         FROM servicios s
         LEFT JOIN empleadas e ON e.id = s.empleada_id
         LEFT JOIN empleadas ea ON ea.id = s.empleada_anterior_id
         LEFT JOIN clientes cl ON cl.id = s.cliente_id
         LEFT JOIN usuarios j ON j.id = s.jefe_id
         LEFT JOIN usuarios uc ON uc.id = s.cancelado_por_user_id
         LEFT JOIN usuarios ur ON ur.id = s.reasignado_por_user_id
         LEFT JOIN usuarios uo ON uo.id = s.cerrado_por_oficina_user_id
         LEFT JOIN usuarios ua ON ua.id = s.administrative_void_by_user_id
        WHERE s.id = $1`,
      [servicioId],
    ) as Promise<
      Array<{
        estado: string;
        created_at: Date;
        hora_inicio_estimada: Date | null;
        hora_inicio_servicio: Date | null;
        aceptacion_empleada_at: Date | null;
        motivo_cancelacion: string | null;
        cancelado_at: Date | null;
        cliente_libre: string | null;
        modelo_id: string | null;
        modelo: string | null;
        modelo_anterior_id: string | null;
        modelo_anterior: string | null;
        cliente_id: string | null;
        cliente: string | null;
        servicios_antes: number;
        jefe_id: string | null;
        jefe: string | null;
        jefe_rol: string | null;
        atendido_at: Date | null;
        atendio: string | null;
        atendio_rol: string | null;
        aceptacion_pedida_at: Date | null;
        cancelo: string | null;
        cancelo_rol: string | null;
        reasigno: string | null;
        reasigno_rol: string | null;
        cerro: string | null;
        cerro_rol: string | null;
        anulo: string | null;
        anulo_rol: string | null;
      }>
    >;
  }

  private participantes(
    servicioId: string,
  ): Promise<ServiceRecord['participantes']> {
    return this.dataSource.query(
      `SELECT p.employee_id AS "empleadaId",
              COALESCE(e.nombre_artistico, 'Sin nombre') AS nombre,
              p.role AS rol, p.status AS estado,
              p.billable_hours::float AS horas,
              p.confirmed_subtotal::float AS subtotal
         FROM service_participants p
         LEFT JOIN empleadas e ON e.id = p.employee_id
        WHERE p.service_id = $1
        ORDER BY p.role = 'titular' DESC, p.created_at`,
      [servicioId],
    );
  }

  private async viajes(servicioId: string): Promise<ServiceRecord['viajes']> {
    const filas: Array<
      Omit<ServiceRecord['viajes'][number], 'chofer'> & {
        choferId: string | null;
        choferNombre: string | null;
        placa: string | null;
      }
    > = await this.dataSource.query(
      `SELECT v.id, v.tipo, v.estado,
              ch.id AS "choferId", ch.nombre AS "choferNombre", ch.vehiculo_placa AS placa,
              antes.nombre AS "choferAnterior", v.motivo_correccion AS "motivoCorreccion",
              CASE WHEN v.proveedor_transporte IS DISTINCT FROM 'interno'
                   THEN COALESCE(v.external_platform, initcap(v.proveedor_transporte)) END AS externo,
              COALESCE(jsonb_array_length(v.choferes_notificados), 0)::int AS "choferesNotificados",
              v.hora_notificacion AS "notificadoAt", v.hora_aceptacion AS "aceptadoAt",
              v.hora_inicio_viaje AS "inicioAt", v.hora_fin_viaje AS "finAt",
              ROUND(EXTRACT(EPOCH FROM (v.hora_aceptacion - v.hora_notificacion)) / 60)::int
                AS "minutosParaAceptar",
              COALESCE((SELECT array_agg(e.nombre_artistico ORDER BY e.nombre_artistico)
                          FROM trip_passengers tp JOIN empleadas e ON e.id = tp.employee_id
                         WHERE tp.trip_id = v.id), '{}') AS pasajeras
         FROM viajes v
         LEFT JOIN choferes ch ON ch.id = v.chofer_id
         LEFT JOIN choferes antes ON antes.id = v.chofer_anterior_id
        WHERE v.servicio_id = $1
        ORDER BY v.tipo = 'regreso', v.hora_notificacion`,
      [servicioId],
    );
    return filas.map(({ choferId, choferNombre, placa, ...viaje }) => ({
      ...viaje,
      chofer: choferId
        ? { id: choferId, nombre: choferNombre ?? 'Sin nombre', placa }
        : null,
    }));
  }

  private extras(servicioId: string): Promise<ServiceRecord['extras']> {
    return this.dataSource.query(
      `SELECT x.id, x.registrado_at AS at,
              COALESCE(c.nombre, 'Extra') AS nombre,
              x.precio_cobrado::float AS precio,
              x.metodo_pago::text AS "metodoPago",
              e.nombre_artistico AS modelo
         FROM extras_servicio x
         LEFT JOIN extras_catalogo c ON c.id = x.extra_catalogo_id
         LEFT JOIN service_participants p ON p.id = x.participant_id
         LEFT JOIN empleadas e ON e.id = p.employee_id
        WHERE x.servicio_id = $1
        ORDER BY x.registrado_at`,
      [servicioId],
    );
  }

  private extensiones(
    servicioId: string,
  ): Promise<ServiceRecord['extensiones']> {
    return this.dataSource.query(
      `SELECT x.id, x.registrada_at AS at, x.horas_agregadas::float AS horas,
              x.monto_agregado::float AS monto,
              CASE x.aceptada_por::text WHEN 'cliente' THEN 'el cliente'
                   WHEN 'empleada' THEN 'la modelo' ELSE x.aceptada_por::text END AS "aceptadaPor"
         FROM extensiones_servicio x
        WHERE x.servicio_id = $1
        ORDER BY x.registrada_at`,
      [servicioId],
    );
  }

  private async conducta(
    servicioId: string,
  ): Promise<ServiceRecord['conducta']> {
    const [reportes, calificaciones, encuestas, alertas] = await Promise.all([
      this.dataSource.query(
        `SELECT r.created_at AS at, r.category::text AS categoria,
                r.reporter_type AS "deQuien", r.subject_type AS "sobreQuien",
                r.status AS estado, left(r.description, 400) AS descripcion
           FROM conduct_reports r
          WHERE r.service_id = $1 OR r.historical_service_id = $1
         UNION ALL
         SELECT q.created_at, q.category::text, q.origin::text, 'employee',
                q.status::text, left(q.description, 400)
           FROM employee_reports q
          WHERE q.service_id = $1 OR q.historical_service_id = $1
          ORDER BY at`,
        [servicioId],
      ) as Promise<ServiceRecord['conducta']['reportes']>,
      this.dataSource.query(
        `SELECT r.created_at AS at, r.direction::text AS direccion, r.stars::int AS estrellas,
                r.comment AS comentario, NULLIF(r.appeal_status, 'none') AS apelacion,
                e.nombre_artistico AS modelo, ch.nombre AS chofer, cl.nombre AS cliente
           FROM interaction_ratings r
           LEFT JOIN empleadas e ON e.id = r.employee_id
           LEFT JOIN choferes ch ON ch.id = r.driver_id
           LEFT JOIN clientes cl ON cl.id = r.client_id
          WHERE r.service_id = $1 OR r.historical_service_id = $1
          ORDER BY r.created_at`,
        [servicioId],
      ) as Promise<
        Array<{
          at: Date;
          direccion: string;
          estrellas: number;
          comentario: string | null;
          apelacion: string | null;
          modelo: string | null;
          chofer: string | null;
          cliente: string | null;
        }>
      >,
      this.dataSource.query(
        `SELECT sv.created_at AS at, ch.nombre AS chofer, sv.vestimenta::text AS vestimenta,
                sv.trato::text AS trato, sv.comentario
           FROM driver_trip_surveys sv
           JOIN viajes v ON v.id = sv.viaje_id
           LEFT JOIN choferes ch ON ch.id = sv.chofer_id
          WHERE v.servicio_id = $1
          ORDER BY sv.created_at`,
        [servicioId],
      ) as Promise<ServiceRecord['conducta']['encuestas']>,
      this.dataSource.query(
        `SELECT a.created_at AS at, left(a.mensaje_original, 400) AS mensaje,
                a.emocion_detectada AS emocion, COALESCE(a.atendida, false) AS atendida
           FROM alertas_clientes a
          WHERE a.servicio_id = $1
          ORDER BY a.created_at`,
        [servicioId],
      ) as Promise<ServiceRecord['conducta']['alertas']>,
    ]);

    const nombreDe = (
      lado: string,
      fila: {
        modelo: string | null;
        chofer: string | null;
        cliente: string | null;
      },
    ) => {
      const nombre =
        lado === 'modelo'
          ? fila.modelo
          : lado === 'chofer'
            ? fila.chofer
            : fila.cliente;
      return nombre ? `${nombre} (${lado})` : `El ${lado}`;
    };

    return {
      reportes: reportes.map((r) => ({
        ...r,
        deQuien: TIPO_PERSONA[r.deQuien] ?? r.deQuien,
        sobreQuien: TIPO_PERSONA[r.sobreQuien] ?? r.sobreQuien,
        categoria: motivoDeCancelacion(r.categoria),
        estado: motivoDeCancelacion(r.estado),
      })),
      calificaciones: calificaciones.map((fila) => {
        const [de, para] = LADO[fila.direccion] ?? ['alguien', 'alguien'];
        return {
          at: fila.at,
          de: nombreDe(de, fila),
          para: nombreDe(para, fila),
          estrellas: fila.estrellas,
          comentario: fila.comentario,
          apelacion: fila.apelacion,
        };
      }),
      encuestas,
      alertas,
    };
  }

  private async chat(servicioId: string): Promise<ServiceRecord['chat']> {
    const [fila]: Array<{
      conversacionId: string;
      mensajes: number;
      tomadoPor: string | null;
      tomadoRol: string | null;
      tomadoAt: Date | null;
    }> = await this.dataSource.query(
      `SELECT c.id AS "conversacionId",
              (SELECT COUNT(*)::int FROM messages m WHERE m.conversation_id = c.id) AS mensajes,
              u.nombre AS "tomadoPor", u.rol::text AS "tomadoRol", c.human_taken_at AS "tomadoAt"
         FROM conversations c
         LEFT JOIN usuarios u ON u.id = c.human_owner_id
        WHERE c.service_id = $1
        ORDER BY c.created_at DESC
        LIMIT 1`,
      [servicioId],
    );
    if (!fila) return null;
    return {
      conversacionId: fila.conversacionId,
      mensajes: fila.mensajes,
      tomadoPor: quien(fila.tomadoPor, fila.tomadoRol),
      tomadoAt: fila.tomadoAt,
    };
  }

  /**
   * La linea de tiempo del servicio. Las claves llevan el prefijo `sv:` para
   * que el texto se lea desde el servicio ("La modelo acepto") y no desde la
   * persona ("Acepto el servicio"); lo que no tiene texto propio cae en el de
   * las fichas.
   */
  private async eventos(servicioId: string): Promise<EventoDelHistorial[]> {
    const filas: FilaEvento[] = await this.dataSource.query(
      `SELECT at, clave, NULLIF(detalle, '') AS detalle, servicio_id, monto FROM (
         SELECT s.created_at AS at,
                CASE WHEN s.registro_manual THEN 'sv:manual'
                     WHEN s.service_type = 'grupal' THEN 'sv:grupal'
                     ELSE 'sv:creado' END AS clave,
                concat_ws(' · ', COALESCE(cl.nombre, s.cliente_nombre_libre),
                          s.location_name_snapshot,
                          trim(to_char(s.duracion_pactada_horas, 'FM990.##')) || ' h') AS detalle,
                NULL::uuid AS servicio_id, s.total_final::float AS monto
           FROM servicios s LEFT JOIN clientes cl ON cl.id = s.cliente_id
          WHERE s.id = $1

         UNION ALL
         SELECT e.occurred_at, 'sv:op:' || e.type,
                concat_ws(' · ', e.payload->>'reason', e.payload->>'motivo',
                          CASE WHEN e.actor_type = 'system' THEN 'automático'
                               ELSE 'por ' || COALESCE(em.nombre_artistico, ch.nombre, u.nombre, e.actor_type) END),
                NULL, NULL
           FROM service_operation_events e
           LEFT JOIN usuarios u ON u.id = e.actor_user_id
           LEFT JOIN empleadas em ON em.usuario_id = e.actor_user_id
           LEFT JOIN choferes ch ON ch.usuario_id = e.actor_user_id
          WHERE e.service_id = $1
            AND e.type NOT IN ('PREPARAR', 'ESPERAR_TRANSPORTE_IDA', 'SERVICE_FLOW_COMPLETED',
                               'SERVICE_EXTENDED', 'SERVICE_EXTRA_ADDED')

         UNION ALL
         SELECT s.hora_fin_servicio, 'sv:finalizado',
                concat_ws(' · ', trim(to_char(COALESCE(NULLIF(s.duracion_final_horas, 0), s.duracion_pactada_horas), 'FM990.##')) || ' h',
                          s.metodo_pago::text),
                NULL, s.total_final::float
           FROM servicios s WHERE s.id = $1 AND s.estado = 'finalizado'

         UNION ALL
         SELECT s.hora_llegada_casa, 'sv:llegada_casa', NULL, NULL, NULL
           FROM servicios s WHERE s.id = $1

         UNION ALL
         SELECT s.cancelado_at, 'sv:cancelado',
                concat_ws(' · ', s.motivo_cancelacion, s.nota_cancelacion,
                          'por ' || COALESCE(u.nombre, u.rol::text)),
                NULL, NULL
           FROM servicios s LEFT JOIN usuarios u ON u.id = s.cancelado_por_user_id
          WHERE s.id = $1

         UNION ALL
         SELECT s.reasignado_at, 'sv:reasignado',
                concat_ws(' · ', 'de ' || antes.nombre_artistico, 'a ' || ahora.nombre_artistico,
                          s.motivo_reasignacion, 'por ' || u.nombre),
                NULL, NULL
           FROM servicios s
           LEFT JOIN empleadas antes ON antes.id = s.empleada_anterior_id
           LEFT JOIN empleadas ahora ON ahora.id = s.empleada_id
           LEFT JOIN usuarios u ON u.id = s.reasignado_por_user_id
          WHERE s.id = $1

         UNION ALL
         SELECT s.cerrado_por_oficina_at, 'cierre_oficina',
                concat_ws(' · ', s.motivo_cierre_oficina, 'por ' || u.nombre), NULL, NULL
           FROM servicios s LEFT JOIN usuarios u ON u.id = s.cerrado_por_oficina_user_id
          WHERE s.id = $1

         UNION ALL
         SELECT s.administrative_void_at, 'anulado',
                concat_ws(' · ', s.administrative_void_reason, 'por ' || u.nombre), NULL, NULL
           FROM servicios s LEFT JOIN usuarios u ON u.id = s.administrative_void_by_user_id
          WHERE s.id = $1

         UNION ALL
         SELECT a.created_at, 'auditoria:' || a.action,
                concat_ws(' · ', a.reason, 'por ' || COALESCE(u.nombre, a.actor_role)), NULL, NULL
           FROM service_admin_audit a LEFT JOIN usuarios u ON u.id = a.actor_id
          WHERE a.service_id = $1

         UNION ALL
         SELECT v.hora_notificacion, 'sv:viaje_ofrecido',
                concat_ws(' · ', CASE v.tipo WHEN 'ida' THEN 'Ida' ELSE 'Regreso' END,
                          CASE COALESCE(jsonb_array_length(v.choferes_notificados), 0)
                               WHEN 0 THEN NULL WHEN 1 THEN '1 chofer avisado'
                               ELSE jsonb_array_length(v.choferes_notificados)::text || ' choferes avisados' END),
                NULL, v.tarifa::float
           FROM viajes v
          WHERE v.servicio_id = $1 AND v.hora_notificacion IS NOT NULL
            AND v.proveedor_transporte IS NOT DISTINCT FROM 'interno'

         UNION ALL
         SELECT v.hora_aceptacion, 'sv:viaje_aceptado',
                concat_ws(' · ', CASE v.tipo WHEN 'ida' THEN 'Ida' ELSE 'Regreso' END,
                          ch.nombre, 'placa ' || ch.vehiculo_placa),
                NULL, NULL
           FROM viajes v LEFT JOIN choferes ch ON ch.id = v.chofer_id
          WHERE v.servicio_id = $1 AND v.proveedor_transporte IS NOT DISTINCT FROM 'interno'

         UNION ALL
         SELECT v.hora_inicio_viaje, 'sv:viaje_iniciado',
                concat_ws(' · ', CASE v.tipo WHEN 'ida' THEN 'Ida' ELSE 'Regreso' END, ch.nombre),
                NULL, NULL
           FROM viajes v LEFT JOIN choferes ch ON ch.id = v.chofer_id
          WHERE v.servicio_id = $1

         UNION ALL
         SELECT COALESCE(v.hora_fin_viaje, v.hora_inicio_viaje, v.hora_aceptacion, v.hora_notificacion),
                'viaje:' || v.estado::text,
                concat_ws(' · ', CASE v.tipo WHEN 'ida' THEN 'Ida' ELSE 'Regreso' END,
                          COALESCE(ch.nombre, v.external_platform, initcap(v.proveedor_transporte))),
                NULL, NULL
           FROM viajes v LEFT JOIN choferes ch ON ch.id = v.chofer_id
          WHERE v.servicio_id = $1 AND v.estado IN ('finalizado', 'cancelado', 'rechazado')

         UNION ALL
         SELECT v.corregido_at, 'viaje_corregido',
                concat_ws(' · ', v.motivo_correccion, 'antes ' || antes.nombre, 'ahora ' || ch.nombre,
                          'por ' || u.nombre),
                NULL, NULL
           FROM viajes v
           LEFT JOIN choferes ch ON ch.id = v.chofer_id
           LEFT JOIN choferes antes ON antes.id = v.chofer_anterior_id
           LEFT JOIN usuarios u ON u.id = v.corregido_por_user_id
          WHERE v.servicio_id = $1

         UNION ALL
         SELECT v.fare_confirmed_at, 'sv:tarifa_confirmada', 'por ' || u.nombre, NULL, v.tarifa::float
           FROM viajes v LEFT JOIN usuarios u ON u.id = v.fare_confirmed_by_user_id
          WHERE v.servicio_id = $1

         UNION ALL
         SELECT x.registrada_at, 'sv:extension',
                concat_ws(' · ', trim(to_char(x.horas_agregadas, 'FM990.##')) || ' h más',
                          'la aceptó ' || x.aceptada_por::text),
                NULL, x.monto_agregado::float
           FROM extensiones_servicio x WHERE x.servicio_id = $1

         UNION ALL
         SELECT x.registrado_at, 'sv:extra', concat_ws(' · ', c.nombre, x.metodo_pago::text),
                NULL, x.precio_cobrado::float
           FROM extras_servicio x LEFT JOIN extras_catalogo c ON c.id = x.extra_catalogo_id
          WHERE x.servicio_id = $1

         UNION ALL
         SELECT p.solicitada_at,
                CASE WHEN p.aprobada THEN 'prorroga_aprobada'
                     WHEN p.aprobada = false THEN 'prorroga_rechazada'
                     ELSE 'sv:prorroga' END,
                p.minutos_solicitados::text || ' min', NULL, NULL
           FROM prorrogas p WHERE p.servicio_id = $1

         UNION ALL
         SELECT r.created_at, 'sv:comprobante',
                concat_ws(' · ', r.banco_origen, r.estado), NULL, r.monto::float
           FROM payment_receipt_validations r WHERE r.servicio_id = $1

         UNION ALL
         SELECT ev.created_at, 'sv:comprobante_revisado',
                concat_ws(' · ', 'de ' || ev.estado_anterior || ' a ' || ev.estado_nuevo, ev.nota,
                          'por ' || u.nombre),
                NULL, NULL
           FROM payment_receipt_events ev LEFT JOIN usuarios u ON u.id = ev.usuario_id
          WHERE ev.servicio_id = $1

         UNION ALL
         SELECT p.created_at, 'sv:pago', concat_ws(' · ', p.status, p.notes, 'aprobó ' || u.nombre),
                NULL, p.amount::float
           FROM service_payments p LEFT JOIN usuarios u ON u.id = p.approved_by_user_id
          WHERE p.service_id = $1

         UNION ALL
         SELECT c.human_taken_at, 'sv:chat_tomado', u.nombre, NULL, NULL
           FROM conversations c LEFT JOIN usuarios u ON u.id = c.human_owner_id
          WHERE c.service_id = $1

         UNION ALL
         SELECT r.created_at, 'sv:reporte',
                concat_ws(' · ', r.category::text, 'de ' || r.reporter_type, 'a ' || r.subject_type,
                          r.status, left(r.description, 240)),
                NULL, NULL
           FROM conduct_reports r WHERE r.service_id = $1 OR r.historical_service_id = $1

         UNION ALL
         SELECT q.created_at, 'sv:queja',
                concat_ws(' · ', q.category::text, 'de ' || q.origin::text, q.status::text,
                          left(q.description, 240)),
                NULL, NULL
           FROM employee_reports q WHERE q.service_id = $1 OR q.historical_service_id = $1

         UNION ALL
         SELECT r.created_at, 'sv:calif:' || r.direction::text,
                concat_ws(' · ', r.stars::text || ' de 5', left(r.comment, 240)), NULL, NULL
           FROM interaction_ratings r WHERE r.service_id = $1 OR r.historical_service_id = $1

         UNION ALL
         SELECT sv.created_at, 'sv:encuesta',
                concat_ws(' · ', ch.nombre, 'vestimenta ' || sv.vestimenta, 'trato ' || sv.trato,
                          left(sv.comentario, 240)),
                NULL, NULL
           FROM driver_trip_surveys sv JOIN viajes v ON v.id = sv.viaje_id
           LEFT JOIN choferes ch ON ch.id = sv.chofer_id
          WHERE v.servicio_id = $1

         UNION ALL
         SELECT a.created_at, 'cl_alerta',
                concat_ws(' · ', a.emocion_detectada, left(a.mensaje_original, 240)), NULL, NULL
           FROM alertas_clientes a WHERE a.servicio_id = $1

         UNION ALL
         SELECT m.created_at, 'sv:solicitud_manual',
                concat_ws(' · ', m.motivo, 'pidió ' || e.nombre_artistico), NULL, m.monto_cobrado::float
           FROM solicitudes_servicio_manual m LEFT JOIN empleadas e ON e.id = m.empleada_id
          WHERE m.servicio_id = $1

         UNION ALL
         SELECT m.resuelto_at, 'solicitud_manual:' || m.estado,
                concat_ws(' · ', m.nota_resolucion, 'por ' || u.nombre), NULL, NULL
           FROM solicitudes_servicio_manual m LEFT JOIN usuarios u ON u.id = m.resuelto_por_user_id
          WHERE m.servicio_id = $1
       ) eventos
       WHERE at IS NOT NULL
       ORDER BY at DESC
       LIMIT $2`,
      [servicioId, TOPE_EVENTOS + 1],
    );
    return aEventos(filas);
  }
}

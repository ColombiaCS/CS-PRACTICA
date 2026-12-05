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
import { motivoDeCancelacion } from '../common/historial/eventos';
import {
  cancellationParty,
  type CancellationParty,
  type CancellationReason,
} from '../services/cancellation-reasons';

const MESES_DE_SERIE = 12;
const TOPE_EVENTOS = 1500;

/** Que se hizo en el perfil de otra persona: a quien, por su nombre. */
const NOMBRE_DEL_EDITADO = `COALESCE(
  (SELECT e.nombre_artistico FROM empleadas e WHERE c.entidad = 'empleada' AND e.id = c.entidad_id),
  (SELECT ch.nombre FROM choferes ch WHERE c.entidad = 'chofer' AND ch.id = c.entidad_id),
  (SELECT u2.nombre FROM usuarios u2 WHERE c.entidad = 'usuario' AND u2.id = c.entidad_id),
  (SELECT cl.nombre FROM clientes cl WHERE c.entidad = 'cliente' AND cl.id = c.entidad_id)
)`;

export interface StaffHistory {
  persona: {
    id: string;
    nombre: string | null;
    rol: string;
    activo: boolean;
    enJornada: boolean;
    altaEl: Date;
    diasEnLaEmpresa: number;
    ultimoAccesoAt: Date | null;
  };
  resumen: {
    equipo: number;
    equipoSecundario: number;
    solicitudes: number;
    completados: number;
    cancelados: number;
    enCurso: number;
    ingresoGestionado: number;
    canceladosPorEl: number;
    rechazados: number;
    minutosParaAtender: number | null;
    chatsTomados: number;
    comprobantesRevisados: number;
    pagosConfirmados: number;
    efectivoRegistrado: number;
    entregasDeshechas: number;
    manualesResueltos: number;
    deudasRegistradas: number;
    sancionesAplicadas: number;
    perfilesEditados: number;
  };
  porMes: Array<{
    mes: string;
    solicitudes: number;
    completados: number;
    cancelados: number;
    ingreso: number;
  }>;
  equipo: Array<{
    empleadaId: string;
    nombre: string;
    principal: boolean;
    enJornada: boolean | null;
    completados30: number;
    cancelados30: number;
    ingreso30: number;
    sancionesVigentes: number;
  }>;
  cancelaciones: Array<{
    motivo: string;
    atribuidaA: CancellationParty;
    cantidad: number;
  }>;
  bitacora: Bitacora;
  eventos: EventoDelHistorial[];
  eventosRecortados: boolean;
}

/**
 * Lo que ha hecho una persona de la oficina (jefe o admin): las solicitudes
 * que le llegaron y como las atendio, su equipo, los chats que tomo, el dinero
 * que registro y lo que cambio en perfiles ajenos.
 *
 * A diferencia de la modelo y el chofer, aqui casi todo son acciones sobre
 * otros; por eso la linea de tiempo se arma con el autor de cada registro
 * (`cancelado_por_user_id`, `registered_by_user_id`, `actor_user_id`...).
 */
@Injectable()
export class StaffHistoryService {
  constructor(private readonly dataSource: DataSource) {}

  async build(usuarioId: string): Promise<StaffHistory> {
    const filas: Array<{
      nombre: string | null;
      apellido: string | null;
      rol: string;
      activo: boolean;
      en_jornada: boolean;
      created_at: Date;
      last_login_at: Date | null;
    }> = await this.dataSource.query(
      `SELECT nombre, apellido, rol::text AS rol, activo, en_jornada, created_at, last_login_at
         FROM usuarios WHERE id = $1 AND rol IN ('jefe', 'admin', 'auditor')`,
      [usuarioId],
    );
    const persona = filas[0];
    if (!persona)
      throw new NotFoundException('Persona del personal no encontrada');

    const [resumen, porMes, equipo, cancelaciones, eventos, bitacora] =
      await Promise.all([
        this.resumen(usuarioId),
        this.porMes(usuarioId),
        this.equipo(usuarioId),
        this.cancelaciones(usuarioId),
        this.eventos(usuarioId),
        consultarBitacora(this.dataSource, {
          usuarioId,
          objetivos: [{ entidad: 'usuario', id: usuarioId }],
        }),
      ]);
    const linea = mezclarEventos(TOPE_EVENTOS, eventos, bitacora.eventos);

    return {
      persona: {
        id: usuarioId,
        nombre:
          [persona.nombre, persona.apellido].filter(Boolean).join(' ') || null,
        rol: persona.rol,
        activo: persona.activo,
        enJornada: persona.en_jornada,
        altaEl: persona.created_at,
        diasEnLaEmpresa: Math.max(
          0,
          Math.floor(
            (Date.now() - new Date(persona.created_at).getTime()) / 86_400_000,
          ),
        ),
        ultimoAccesoAt: persona.last_login_at,
      },
      resumen,
      porMes,
      equipo,
      cancelaciones,
      bitacora: bitacora.bitacora,
      eventos: linea.eventos,
      eventosRecortados: linea.recortados,
    };
  }

  private async resumen(usuarioId: string): Promise<StaffHistory['resumen']> {
    const [fila]: Array<StaffHistory['resumen']> = await this.dataSource.query(
      `SELECT
         (SELECT COUNT(*)::int FROM empleadas WHERE jefe_id = $1) AS "equipo",
         (SELECT COUNT(*)::int FROM empleadas WHERE jefe_secundario_id = $1) AS "equipoSecundario",
         (SELECT COUNT(*)::int FROM servicios WHERE jefe_id = $1 AND deleted_at IS NULL) AS "solicitudes",
         (SELECT COUNT(*)::int FROM servicios WHERE jefe_id = $1 AND deleted_at IS NULL AND estado = 'finalizado') AS "completados",
         (SELECT COUNT(*)::int FROM servicios WHERE jefe_id = $1 AND deleted_at IS NULL AND estado = 'cancelado') AS "cancelados",
         (SELECT COUNT(*)::int FROM servicios WHERE jefe_id = $1 AND deleted_at IS NULL
             AND estado IN ('pendiente','agendado','en_curso')) AS "enCurso",
         (SELECT COALESCE(SUM(total_final), 0)::float FROM servicios
           WHERE jefe_id = $1 AND deleted_at IS NULL AND estado = 'finalizado') AS "ingresoGestionado",
         (SELECT COUNT(*)::int FROM servicios WHERE cancelado_por_user_id = $1
             AND motivo_cancelacion IS DISTINCT FROM 'rechazado_por_jefe') AS "canceladosPorEl",
         (SELECT COUNT(*)::int FROM servicios WHERE cancelado_por_user_id = $1
             AND motivo_cancelacion = 'rechazado_por_jefe') AS "rechazados",
         (SELECT ROUND(AVG(EXTRACT(EPOCH FROM primero.at - s.created_at)) / 60, 1)::float
            FROM servicios s
            JOIN LATERAL (
              SELECT MIN(e.occurred_at) AS at FROM service_operation_events e
               WHERE e.service_id = s.id AND e.actor_user_id = $1
            ) primero ON primero.at IS NOT NULL
           WHERE s.jefe_id = $1 AND s.registro_manual = false) AS "minutosParaAtender",
         (SELECT COUNT(*)::int FROM conversations WHERE human_owner_id = $1) AS "chatsTomados",
         (SELECT COUNT(*)::int FROM payment_receipt_validations WHERE revisado_por_user_id = $1) AS "comprobantesRevisados",
         (SELECT COUNT(*)::int FROM payment_receipt_validations WHERE pago_confirmado_por_user_id = $1) AS "pagosConfirmados",
         (SELECT COALESCE(SUM(amount), 0)::float FROM employee_cash_payments
           WHERE registered_by_user_id = $1 AND reverted_at IS NULL) AS "efectivoRegistrado",
         (SELECT COUNT(*)::int FROM employee_cash_payments WHERE reverted_by_user_id = $1) AS "entregasDeshechas",
         (SELECT COUNT(*)::int FROM solicitudes_servicio_manual WHERE resuelto_por_user_id = $1) AS "manualesResueltos",
         (SELECT COUNT(*)::int FROM liquidation_debts WHERE created_by_user_id = $1 AND deleted_at IS NULL) AS "deudasRegistradas",
         (SELECT COUNT(*)::int FROM disciplinary_sanctions WHERE created_by_user_id = $1) AS "sancionesAplicadas",
         (SELECT COUNT(*)::int FROM cambios_de_perfil
           WHERE actor_user_id = $1 AND NOT (entidad = 'usuario' AND entidad_id = $1)) AS "perfilesEditados"`,
      [usuarioId],
    );
    return {
      ...fila,
      ingresoGestionado: Number(fila.ingresoGestionado.toFixed(2)),
      efectivoRegistrado: Number(fila.efectivoRegistrado.toFixed(2)),
    };
  }

  private async porMes(usuarioId: string): Promise<StaffHistory['porMes']> {
    const filas: StaffHistory['porMes'] = await this.dataSource.query(
      `SELECT to_char(date_trunc('month', s.created_at AT TIME ZONE $2), 'YYYY-MM') AS mes,
              COUNT(*)::int AS solicitudes,
              COUNT(*) FILTER (WHERE s.estado = 'finalizado')::int AS completados,
              COUNT(*) FILTER (WHERE s.estado = 'cancelado')::int AS cancelados,
              COALESCE(SUM(s.total_final) FILTER (WHERE s.estado = 'finalizado'), 0)::float AS ingreso
         FROM servicios s
        WHERE s.jefe_id = $1 AND s.deleted_at IS NULL
          AND s.created_at >= (
            date_trunc('month', now() AT TIME ZONE $2) - make_interval(months => $3)
          ) AT TIME ZONE $2
        GROUP BY 1
        ORDER BY 1`,
      [usuarioId, APP_TIME_ZONE, MESES_DE_SERIE - 1],
    );
    const porMes = new Map(filas.map((fila) => [fila.mes, fila]));
    const serie: StaffHistory['porMes'] = [];
    const cursor = enHoraDelNegocio(new Date());
    cursor.setUTCDate(1);
    cursor.setUTCMonth(cursor.getUTCMonth() - (MESES_DE_SERIE - 1));
    for (let i = 0; i < MESES_DE_SERIE; i++) {
      const clave = `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, '0')}`;
      const fila = porMes.get(clave);
      serie.push({
        mes: clave,
        solicitudes: fila?.solicitudes ?? 0,
        completados: fila?.completados ?? 0,
        cancelados: fila?.cancelados ?? 0,
        ingreso: Number((fila?.ingreso ?? 0).toFixed(2)),
      });
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
    return serie;
  }

  /** Su equipo, con el ultimo mes de cada una: lo que se mira al juzgar al jefe. */
  private async equipo(usuarioId: string): Promise<StaffHistory['equipo']> {
    return await this.dataSource.query(
      `SELECT e.id AS "empleadaId", e.nombre_artistico AS nombre,
              (e.jefe_id = $1) AS principal,
              u.en_jornada AS "enJornada",
              COUNT(s.id) FILTER (WHERE s.estado = 'finalizado')::int AS "completados30",
              COUNT(s.id) FILTER (WHERE s.estado = 'cancelado')::int AS "cancelados30",
              COALESCE(SUM(s.total_final) FILTER (WHERE s.estado = 'finalizado'), 0)::float AS "ingreso30",
              (SELECT COUNT(*)::int FROM disciplinary_sanctions d
                WHERE d.subject_type = 'employee' AND d.subject_id = e.id AND d.status = 'active') AS "sancionesVigentes"
         FROM empleadas e
         LEFT JOIN usuarios u ON u.id = e.usuario_id
         LEFT JOIN servicios s ON s.empleada_id = e.id AND s.deleted_at IS NULL
              AND s.created_at > now() - interval '30 days'
        WHERE e.jefe_id = $1 OR e.jefe_secundario_id = $1
        GROUP BY e.id, e.nombre_artistico, e.jefe_id, u.en_jornada
        ORDER BY principal DESC, "completados30" DESC, nombre`,
      [usuarioId],
    );
  }

  private async cancelaciones(
    usuarioId: string,
  ): Promise<StaffHistory['cancelaciones']> {
    const filas: Array<{ codigo: string | null; cantidad: number }> =
      await this.dataSource.query(
        `SELECT NULLIF(motivo_cancelacion, '') AS codigo, COUNT(*)::int AS cantidad
           FROM servicios
          WHERE cancelado_por_user_id = $1 AND deleted_at IS NULL
          GROUP BY 1
          ORDER BY cantidad DESC`,
        [usuarioId],
      );
    return filas.map((fila) => ({
      motivo: fila.codigo
        ? motivoDeCancelacion(fila.codigo)
        : 'Sin motivo anotado',
      atribuidaA: cancellationParty(fila.codigo as CancellationReason | null),
      cantidad: fila.cantidad,
    }));
  }

  private async eventos(usuarioId: string): Promise<EventoDelHistorial[]> {
    const filas: FilaEvento[] = await this.dataSource.query(
      `SELECT at, clave, NULLIF(detalle, '') AS detalle, servicio_id, monto FROM (
         SELECT u.created_at AS at, 'alta_personal'::text AS clave, NULL::text AS detalle,
                NULL::uuid AS servicio_id, NULL::float AS monto
           FROM usuarios u WHERE u.id = $1

         UNION ALL
         SELECT s.created_at, 'jf_solicitud',
                concat_ws(' · ', e.nombre_artistico, COALESCE(cl.nombre, s.cliente_nombre_libre)),
                s.id, s.total_final::float
           FROM servicios s
           LEFT JOIN empleadas e ON e.id = s.empleada_id
           LEFT JOIN clientes cl ON cl.id = s.cliente_id
          WHERE s.jefe_id = $1 AND s.deleted_at IS NULL

         UNION ALL
         SELECT primero.at, 'jf_atendio',
                concat_ws(' · ', e.nombre_artistico,
                          'a los ' || ROUND(EXTRACT(EPOCH FROM primero.at - s.created_at) / 60)::text || ' min'),
                s.id, NULL
           FROM servicios s
           JOIN LATERAL (
             SELECT MIN(ev.occurred_at) AS at FROM service_operation_events ev
              WHERE ev.service_id = s.id AND ev.actor_user_id = $1
           ) primero ON primero.at IS NOT NULL
           LEFT JOIN empleadas e ON e.id = s.empleada_id
          WHERE s.jefe_id = $1 AND s.registro_manual = false

         UNION ALL
         SELECT s.cancelado_at,
                CASE WHEN s.motivo_cancelacion = 'rechazado_por_jefe' THEN 'jf_rechazo' ELSE 'jf_cancelo' END,
                concat_ws(' · ', s.motivo_cancelacion, s.nota_cancelacion, e.nombre_artistico),
                s.id, s.total_final::float
           FROM servicios s LEFT JOIN empleadas e ON e.id = s.empleada_id
          WHERE s.cancelado_por_user_id = $1 AND s.cancelado_at IS NOT NULL

         UNION ALL
         SELECT c.human_taken_at, 'jf_chat', COALESCE(cl.nombre, 'Cliente sin nombre'),
                c.service_id, NULL
           FROM conversations c LEFT JOIN clientes cl ON cl.id = c.client_id
          WHERE c.human_owner_id = $1 AND c.human_taken_at IS NOT NULL

         UNION ALL
         SELECT p.revisado_at, 'jf_comprobante',
                concat_ws(' · ', p.estado, p.cliente_nombre, p.banco_origen),
                p.servicio_id, p.monto::float
           FROM payment_receipt_validations p
          WHERE p.revisado_por_user_id = $1 AND p.revisado_at IS NOT NULL

         UNION ALL
         SELECT p.pago_confirmado_at, 'jf_pago', p.cliente_nombre, p.servicio_id, p.monto::float
           FROM payment_receipt_validations p
          WHERE p.pago_confirmado_por_user_id = $1 AND p.pago_confirmado_at IS NOT NULL

         UNION ALL
         SELECT cp.created_at, 'jf_efectivo', concat_ws(' · ', e.nombre_artistico, cp.note),
                NULL, cp.amount::float
           FROM employee_cash_payments cp LEFT JOIN empleadas e ON e.id = cp.employee_id
          WHERE cp.registered_by_user_id = $1

         UNION ALL
         SELECT cp.reverted_at, 'jf_efectivo_deshecho',
                concat_ws(' · ', e.nombre_artistico, cp.reverted_reason), NULL, cp.amount::float
           FROM employee_cash_payments cp LEFT JOIN empleadas e ON e.id = cp.employee_id
          WHERE cp.reverted_by_user_id = $1 AND cp.reverted_at IS NOT NULL

         UNION ALL
         SELECT m.resuelto_at, 'jf_manual',
                concat_ws(' · ', m.estado, e.nombre_artistico, m.nota_resolucion),
                m.servicio_id, m.monto_cobrado::float
           FROM solicitudes_servicio_manual m LEFT JOIN empleadas e ON e.id = m.empleada_id
          WHERE m.resuelto_por_user_id = $1 AND m.resuelto_at IS NOT NULL

         UNION ALL
         SELECT d.created_at, 'jf_deuda', concat_ws(' · ', e.nombre_artistico, d.description),
                NULL, d.amount::float
           FROM liquidation_debts d LEFT JOIN empleadas e ON e.id = d.employee_id
          WHERE d.created_by_user_id = $1 AND d.deleted_at IS NULL

         UNION ALL
         SELECT ds.created_at, 'jf_sancion',
                concat_ws(' · ',
                  CASE ds.type WHEN 'fine' THEN 'Multa' WHEN 'suspension' THEN 'Suspensión'
                               WHEN 'permanent_ban' THEN 'Desvinculación' ELSE ds.type END,
                  COALESCE(e.nombre_artistico, ch.nombre, cl.nombre),
                  ds.reason),
                NULL, NULLIF(ds.fine_amount, 0)::float
           FROM disciplinary_sanctions ds
           LEFT JOIN empleadas e ON ds.subject_type = 'employee' AND e.id = ds.subject_id
           LEFT JOIN choferes ch ON ds.subject_type = 'driver' AND ch.id = ds.subject_id
           LEFT JOIN clientes cl ON ds.subject_type = 'client' AND cl.id = ds.subject_id
          WHERE ds.created_by_user_id = $1

         UNION ALL
         SELECT c.registrado_at, 'editado:' || c.entidad || '.' || c.campo,
                concat_ws(' · ', 'a ' || ${NOMBRE_DEL_EDITADO},
                          CASE WHEN c.antes IS NOT NULL OR c.despues IS NOT NULL
                               THEN 'de ' || COALESCE(c.antes, 'vacío') || ' a ' || COALESCE(c.despues, 'vacío') END),
                NULL, NULL
           FROM cambios_de_perfil c
          WHERE c.actor_user_id = $1 AND NOT (c.entidad = 'usuario' AND c.entidad_id = $1)
       ) eventos
       WHERE at IS NOT NULL
       ORDER BY at DESC
       LIMIT $2`,
      [usuarioId, TOPE_EVENTOS + 1],
    );
    return aEventos(filas);
  }
}

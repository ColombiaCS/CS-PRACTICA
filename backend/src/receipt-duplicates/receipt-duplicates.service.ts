import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { describeError } from '../common/errors/error-message';
import { RealtimeEventsService } from '../realtime/realtime.service';
import { PaymentReceiptEvent } from '../services/entities/payment-receipt-event.entity';
import { PaymentReceiptValidations } from '../services/entities/payment-receipt-validation.entity';
import {
  EstadoDeDuplicado,
  ReceiptDuplicateIncident,
} from './entities/receipt-duplicate-incident.entity';

/**
 * Estado del comprobante retenido. Ningun flujo de pago lo reconoce (la
 * confirmacion con CEP exige `APROBADO` o `PENDIENTE_REVISION`, el pago grupal
 * exige un CEP confirmado), asi que mientras dure no mueve saldo ni pago.
 */
export const ESTADO_DUPLICADO_POR_REVISAR = 'DUPLICADO_POR_REVISAR';

/** Eventos de tiempo real; los lee el panel de admin y el de jefe. */
export const DUPLICADO_DETECTADO = 'receipt.duplicate.detected';
export const DUPLICADO_RESUELTO = 'receipt.duplicate.resolved';

type Actor = { id: string; rol: string };

export interface NuevoDuplicado {
  validationId: string;
  originalReceiptId: string;
  claveRastreo: string;
  /** Lo que el analisis habria dejado: `APROBADO` o `PENDIENTE_REVISION`. */
  estadoPrevio: string;
  clienteId: string | null;
  servicioId?: string | null;
  jefeId?: string | null;
  jefeSecundarioId?: string | null;
}

export interface FilaDeDuplicado {
  id: string;
  receiptId: string;
  originalReceiptId: string | null;
  clienteId: string | null;
  cliente: string | null;
  servicioId: string | null;
  claveRastreo: string;
  estado: EstadoDeDuplicado;
  monto: number | null;
  creadoAt: string;
  resueltoAt: string | null;
}

interface FilaComprobante {
  id: string;
  url: string | null;
  estado: string | null;
  monto: number | null;
  montoEsperado: number | null;
  bancoOrigen: string | null;
  fechaTransferencia: string | null;
  claveRastreo: string | null;
  confirmado: boolean;
  creadoAt: string;
}

export interface DetalleDeDuplicado extends FilaDeDuplicado {
  estadoPrevio: string;
  notaResolucion: string | null;
  resueltoPor: string | null;
  comprobante: FilaComprobante | null;
  original: FilaComprobante | null;
  bloqueoDelCliente: {
    bloqueado: boolean;
    tipo: string | null;
    motivo: string | null;
    hasta: string | null;
  };
  /** Cuantos duplicados mas tiene este cliente, contando el actual. */
  duplicadosDelCliente: number;
}

/**
 * Comprobantes duplicados: deteccion silenciosa y revision del equipo.
 *
 * Nada de lo que hay aqui debe tocar lo que ve el cliente: ni el texto de la
 * conversacion ni el evento `receipt_status` cambian por un duplicado. La
 * decision del equipo (aprobar o descartar) tampoco le escribe.
 */
@Injectable()
export class ReceiptDuplicatesService {
  private readonly logger = new Logger(ReceiptDuplicatesService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly realtime: RealtimeEventsService,
  ) {}

  /**
   * El comprobante anterior que ya uso esta clave de rastreo, si existe.
   *
   * Cuenta el que ya confirmo un pago (mismo criterio que el indice
   * `uq_receipt_confirmed_spei_key`) y el aprobado o ya aplicado a un grupo:
   * reenviar la misma captura contra otro servicio tambien es un duplicado
   * aunque nadie haya confirmado el CEP todavia.
   */
  async buscarOriginal(
    claveRastreo: string | undefined,
    validationId: string,
  ): Promise<string | null> {
    const clave = claveRastreo?.trim();
    if (!clave) return null;
    const filas: Array<{ id: string }> = await this.dataSource.query(
      `SELECT id FROM payment_receipt_validations
        WHERE UPPER(id_spei) = UPPER($1)
          AND id <> $2
          AND (pago_confirmado_at IS NOT NULL
               OR estado IN ('APROBADO', 'PAGO_REGISTRADO'))
        ORDER BY (pago_confirmado_at IS NULL), created_at ASC
        LIMIT 1`,
      [clave, validationId],
    );
    return filas[0]?.id ?? null;
  }

  /**
   * Retiene el comprobante y abre el incidente. Nunca lanza: el analisis que lo
   * llama no puede fallar, ni cambiar su respuesta, por culpa de este aviso.
   */
  async registrar(
    entrada: NuevoDuplicado,
  ): Promise<ReceiptDuplicateIncident | null> {
    try {
      const incidente = await this.dataSource.transaction(async (manager) => {
        const retenido = await manager
          .createQueryBuilder()
          .update(PaymentReceiptValidations)
          .set({ estado: ESTADO_DUPLICADO_POR_REVISAR })
          .where('id = :id', { id: entrada.validationId })
          .execute();
        if (!retenido.affected) return null;

        const creado = await manager.save(
          ReceiptDuplicateIncident,
          manager.create(ReceiptDuplicateIncident, {
            receiptId: entrada.validationId,
            originalReceiptId: entrada.originalReceiptId,
            clienteId: entrada.clienteId,
            servicioId: entrada.servicioId ?? null,
            jefeId: entrada.jefeId ?? null,
            jefeSecundarioId: entrada.jefeSecundarioId ?? null,
            claveRastreo: entrada.claveRastreo.trim().slice(0, 100),
            estadoPrevio: entrada.estadoPrevio,
          }),
        );
        await manager.save(PaymentReceiptEvent, {
          receiptId: entrada.validationId,
          servicioId: entrada.servicioId ?? null,
          estadoAnterior: entrada.estadoPrevio,
          estadoNuevo: ESTADO_DUPLICADO_POR_REVISAR,
          nota: `La clave ${entrada.claveRastreo.trim()} ya se uso en otro comprobante`,
          usuarioId: null,
        });
        return creado;
      });
      if (incidente) {
        this.avisar(DUPLICADO_DETECTADO, incidente, {
          incidentId: incidente.id,
          clienteId: incidente.clienteId,
          servicioId: incidente.servicioId,
        });
      }
      return incidente;
    } catch (error) {
      this.logger.error(
        `No se pudo registrar el duplicado del comprobante ${entrada.validationId}: ${describeError(error)}`,
      );
      return null;
    }
  }

  async listar(
    actor: Actor,
    filtros: { estado?: EstadoDeDuplicado; clienteId?: string } = {},
  ): Promise<{ items: FilaDeDuplicado[]; pendientes: number }> {
    // Un jefe solo ve lo de sus modelos; admin y auditor, todo (NULL).
    const jefe = actor.rol === 'jefe' ? actor.id : null;
    const alcance = `AND ($1::uuid IS NULL OR i.jefe_id = $1 OR i.jefe_secundario_id = $1)`;
    const [items, conteo]: [FilaDeDuplicado[], Array<{ n: number }>] =
      await Promise.all([
        this.dataSource.query(
          `SELECT i.id, i.receipt_id AS "receiptId",
                  i.original_receipt_id AS "originalReceiptId",
                  i.cliente_id AS "clienteId", c.nombre AS cliente,
                  i.servicio_id AS "servicioId", i.clave_rastreo AS "claveRastreo",
                  i.estado, v.monto::float AS monto,
                  i.created_at AS "creadoAt", i.resuelto_at AS "resueltoAt"
             FROM receipt_duplicate_incidents i
             LEFT JOIN clientes c ON c.id = i.cliente_id
             LEFT JOIN payment_receipt_validations v ON v.id = i.receipt_id
            WHERE ($2::text IS NULL OR i.estado = $2)
              AND ($3::uuid IS NULL OR i.cliente_id = $3)
              ${alcance}
            ORDER BY i.created_at DESC
            LIMIT 200`,
          [jefe, filtros.estado ?? null, filtros.clienteId ?? null],
        ),
        this.dataSource.query(
          `SELECT COUNT(*)::int AS n FROM receipt_duplicate_incidents i
            WHERE i.estado = 'pendiente' ${alcance}`,
          [jefe],
        ),
      ]);
    return { items, pendientes: conteo[0]?.n ?? 0 };
  }

  async detalle(id: string, actor: Actor): Promise<DetalleDeDuplicado> {
    const incidente = await this.incidenteVisible(id, actor);
    const [filas, comprobante, original, cliente, bloqueo, cuenta] =
      await Promise.all([
        this.dataSource.query(
          `SELECT COALESCE(u.nombre, u.email) AS "resueltoPor"
             FROM usuarios u WHERE u.id = $1`,
          [incidente.resueltoPorUserId],
        ) as Promise<Array<{ resueltoPor: string | null }>>,
        this.comprobante(incidente.receiptId),
        incidente.originalReceiptId
          ? this.comprobante(incidente.originalReceiptId)
          : Promise.resolve(null),
        incidente.clienteId
          ? (this.dataSource.query(
              `SELECT nombre FROM clientes WHERE id = $1`,
              [incidente.clienteId],
            ) as Promise<Array<{ nombre: string | null }>>)
          : Promise.resolve([]),
        incidente.clienteId
          ? (this.dataSource.query(
              `SELECT type AS tipo, reason AS motivo, ends_at AS hasta
                 FROM disciplinary_sanctions
                WHERE subject_type = 'client' AND subject_id = $1
                  AND status = 'active'
                  AND (ends_at IS NULL OR ends_at > now())
                ORDER BY created_at DESC LIMIT 1`,
              [incidente.clienteId],
            ) as Promise<
              Array<{ tipo: string; motivo: string; hasta: Date | null }>
            >)
          : Promise.resolve([]),
        incidente.clienteId
          ? (this.dataSource.query(
              `SELECT COUNT(*)::int AS n FROM receipt_duplicate_incidents
                WHERE cliente_id = $1`,
              [incidente.clienteId],
            ) as Promise<Array<{ n: number }>>)
          : Promise.resolve([{ n: 1 }]),
      ]);
    const sancion = bloqueo[0];
    return {
      id: incidente.id,
      receiptId: incidente.receiptId,
      originalReceiptId: incidente.originalReceiptId,
      clienteId: incidente.clienteId,
      cliente: cliente[0]?.nombre ?? null,
      servicioId: incidente.servicioId,
      claveRastreo: incidente.claveRastreo,
      estado: incidente.estado,
      monto: comprobante?.monto ?? null,
      creadoAt: incidente.createdAt.toISOString(),
      resueltoAt: incidente.resueltoAt?.toISOString() ?? null,
      estadoPrevio: incidente.estadoPrevio,
      notaResolucion: incidente.notaResolucion,
      resueltoPor: filas[0]?.resueltoPor ?? null,
      comprobante,
      original,
      bloqueoDelCliente: {
        bloqueado: Boolean(sancion),
        tipo: sancion?.tipo ?? null,
        motivo: sancion?.motivo ?? null,
        hasta: sancion?.hasta ? new Date(sancion.hasta).toISOString() : null,
      },
      duplicadosDelCliente: cuenta[0]?.n ?? 1,
    };
  }

  /**
   * Aprobar libera el comprobante al flujo normal: recupera el estado que tenia
   * el analisis. No confirma el dinero; eso sigue siendo el CEP de una persona,
   * y si el original sigue confirmado con la misma clave el indice unico seguira
   * impidiendo confirmar este (hay que marcar antes el original como rebotado).
   */
  async resolver(
    id: string,
    actor: Actor,
    decision: 'aprobado' | 'descartado',
    nota?: string,
  ): Promise<ReceiptDuplicateIncident> {
    const resuelto = await this.dataSource.transaction(async (manager) => {
      const incidente = await manager.findOne(ReceiptDuplicateIncident, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!incidente) throw new NotFoundException(NO_ENCONTRADO);
      this.exigirAlcance(incidente, actor);
      if (incidente.estado !== 'pendiente') {
        throw new ConflictException('Este duplicado ya fue resuelto');
      }

      const comprobante = await manager.findOne(PaymentReceiptValidations, {
        where: { id: incidente.receiptId },
        lock: { mode: 'pessimistic_write' },
      });
      const estadoNuevo =
        decision === 'aprobado' ? incidente.estadoPrevio : 'DUPLICADO';
      // Solo se toca un comprobante que sigue retenido: si alguien lo cambio
      // por otra via, esa decision manda.
      if (comprobante?.estado === ESTADO_DUPLICADO_POR_REVISAR) {
        comprobante.estado = estadoNuevo;
        comprobante.revisadoPorUserId = actor.id;
        comprobante.revisadoAt = new Date();
        await manager.save(PaymentReceiptValidations, comprobante);
      }
      if (decision === 'aprobado') {
        // Un duplicado retenido nunca se enlaza al servicio, tenga o no el
        // incidente uno anotado: sin enlace nadie podria confirmar el CEP. Si
        // el incidente ya trae el servicio se usa; si no, el de la conversacion.
        if (incidente.servicioId) {
          await manager.query(
            `UPDATE payment_receipt_validations
                SET servicio_id = $2
              WHERE id = $1 AND servicio_id IS NULL`,
            [incidente.receiptId, incidente.servicioId],
          );
        }
        await manager.query(
          `UPDATE payment_receipt_validations v
              SET servicio_id = c.service_id
             FROM messages m
             JOIN conversations c ON c.id = m.conversation_id
            WHERE v.id = $1 AND m.receipt_validation_id = v.id
              AND v.servicio_id IS NULL AND c.service_id IS NOT NULL`,
          [incidente.receiptId],
        );
      }

      incidente.estado = decision;
      incidente.resueltoPorUserId = actor.id;
      incidente.resueltoAt = new Date();
      incidente.notaResolucion = nota?.trim() || null;
      await manager.save(ReceiptDuplicateIncident, incidente);
      await manager.save(PaymentReceiptEvent, {
        receiptId: incidente.receiptId,
        servicioId: incidente.servicioId,
        estadoAnterior: ESTADO_DUPLICADO_POR_REVISAR,
        estadoNuevo,
        nota: (nota?.trim() || `Duplicado ${decision}`).slice(0, 300),
        usuarioId: actor.id,
      });
      return incidente;
    });
    this.avisar(DUPLICADO_RESUELTO, resuelto, {
      incidentId: resuelto.id,
      estado: resuelto.estado,
    });
    return resuelto;
  }

  private async comprobante(id: string): Promise<FilaComprobante | null> {
    const filas: FilaComprobante[] = await this.dataSource.query(
      `SELECT id, image_url AS url, estado, monto::float AS monto,
              monto_esperado::float AS "montoEsperado",
              banco_origen AS "bancoOrigen",
              fecha_transferencia AS "fechaTransferencia",
              id_spei AS "claveRastreo",
              (pago_confirmado_at IS NOT NULL) AS confirmado,
              created_at AS "creadoAt"
         FROM payment_receipt_validations WHERE id = $1`,
      [id],
    );
    return filas[0] ?? null;
  }

  private async incidenteVisible(
    id: string,
    actor: Actor,
  ): Promise<ReceiptDuplicateIncident> {
    const incidente = await this.dataSource.manager.findOne(
      ReceiptDuplicateIncident,
      { where: { id } },
    );
    if (!incidente) throw new NotFoundException(NO_ENCONTRADO);
    this.exigirAlcance(incidente, actor);
    return incidente;
  }

  /** Admin y auditor ven todo; un jefe solo lo de sus modelos. */
  private exigirAlcance(
    incidente: ReceiptDuplicateIncident,
    actor: Actor,
  ): void {
    if (actor.rol !== 'jefe') return;
    if (incidente.jefeId === actor.id) return;
    if (incidente.jefeSecundarioId === actor.id) return;
    throw new ForbiddenException('Este duplicado no es de tu equipo');
  }

  /** Al admin por el canal comun y a los jefes de la modelo; no al cliente. */
  private avisar(
    tipo: string,
    incidente: ReceiptDuplicateIncident,
    data: object,
  ): void {
    try {
      const evento = { type: tipo, data };
      this.realtime.emitToJefes(evento);
      for (const jefe of new Set(
        [incidente.jefeId, incidente.jefeSecundarioId].filter(
          (jefeId): jefeId is string => Boolean(jefeId),
        ),
      )) {
        this.realtime.emitToBoss(jefe, evento);
      }
    } catch (error) {
      this.logger.warn(
        `No se pudo anunciar ${tipo} del incidente ${incidente.id}: ${describeError(error)}`,
      );
    }
  }
}

const NO_ENCONTRADO = 'Duplicado no encontrado';

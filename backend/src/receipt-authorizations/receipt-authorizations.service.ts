import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Repository } from 'typeorm';
import { modelosAlAlcance } from '../conversations/alcance-del-jefe';
import { describeError } from '../common/errors/error-message';
import { Empleadas } from '../employees/entities/employee.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeEventsService } from '../realtime/realtime.service';
import { PaymentReceiptValidations } from '../services/entities/payment-receipt-validation.entity';
import { puedeAtender } from '../services/puede-atender';
import { Usuarios } from '../users/entities/user.entity';

/** Evento de tiempo real: llego un comprobante que espera autorizacion manual. */
export const COMPROBANTE_POR_AUTORIZAR = 'receipt.authorization.requested';

/**
 * Estados con los que el analisis deja un comprobante delante del equipo.
 * Ninguno confirma dinero: la ultima palabra es siempre de una persona (el CEP
 * de `ServicesService.confirmReceiptWithCep`). El rechazado de la IA tambien
 * entra porque una persona puede darlo por bueno con el CEP en la mano.
 */
export const ESTADOS_POR_AUTORIZAR = [
  'APROBADO',
  'PENDIENTE_REVISION',
  'RECHAZADO',
] as const;

type Actor = { id: string; rol: string };

export const ESTADOS_DE_LA_BANDEJA = [
  'pendiente',
  'autorizado',
  'rechazado',
] as const;
export type EstadoDeLaBandeja = (typeof ESTADOS_DE_LA_BANDEJA)[number];

/**
 * Que cuenta en cada pestana. Autorizado es solo lo que una persona confirmo
 * con el CEP; rechazado, lo que una persona marco (rechazada, rebotada o
 * duplicada). Todo lo demas sigue pendiente, tambien lo que la IA rechazo.
 */
const CONDICION_DE_LA_BANDEJA: Record<EstadoDeLaBandeja, string> = {
  pendiente: `v.pago_confirmado_at IS NULL
    AND (v.estado IN ('APROBADO', 'PENDIENTE_REVISION')
         OR (v.estado = 'RECHAZADO' AND v.revisado_por_user_id IS NULL))`,
  autorizado: `v.pago_confirmado_at IS NOT NULL`,
  rechazado: `v.pago_confirmado_at IS NULL
    AND v.estado IN ('RECHAZADO', 'REBOTADO', 'DUPLICADO')
    AND v.revisado_por_user_id IS NOT NULL`,
};

export interface NuevoComprobanteParaAutorizar {
  validationId: string;
  empleadaId: string;
  /** Quien organizo el cobro (grupal o cobro final), si no es el jefe de la modelo. */
  jefeId?: string | null;
  servicioId?: string | null;
  /** Quien tomo el chat: verifica el pago con el CEP, asi que tambien se entera. */
  atiendeId?: string | null;
  tipoCobro: 'reserva' | 'final' | 'grupal';
}

export interface FilaPorAutorizar {
  id: string;
  conversationId: string | null;
  servicioId: string | null;
  serviceType: 'individual' | 'grupal' | null;
  cliente: string | null;
  estado: string;
  tipoCobro: string | null;
  url: string | null;
  monto: number | null;
  montoEsperado: number | null;
  bancoOrigen: string | null;
  bancoDestino: string | null;
  cuentaDestino: string | null;
  claveRastreo: string | null;
  referencia: string | null;
  folio: string | null;
  fechaTransferencia: string | null;
  observaciones: string | null;
  ubicacionPorAprobar: boolean;
  confirmadoAt: string | null;
  esPrueba: boolean;
  creadoAt: string;
}

/**
 * Comprobantes de transferencia por autorizar.
 *
 * Una transferencia no se puede comprobar sola: cuando llega un comprobante, el
 * jefe responsable y los administradores reciben un aviso (tiempo real y push)
 * para autorizarlo a mano desde la pantalla de transferencias. Este servicio
 * solo avisa y lista; nunca confirma ni rechaza dinero.
 *
 * El texto de los avisos no lleva nombre, importe ni cuenta: salen en la
 * pantalla de bloqueo y atraviesan servidores de terceros. El detalle esta
 * detras del toque, donde ya hay sesion.
 */
@Injectable()
export class ReceiptAuthorizationsService {
  private readonly logger = new Logger(ReceiptAuthorizationsService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(PaymentReceiptValidations)
    private readonly validaciones: Repository<PaymentReceiptValidations>,
    @InjectRepository(Empleadas)
    private readonly empleadas: Repository<Empleadas>,
    @InjectRepository(Usuarios)
    private readonly usuarios: Repository<Usuarios>,
    private readonly realtime: RealtimeEventsService,
    private readonly notificaciones: NotificationsService,
  ) {}

  /**
   * Avisa de un comprobante recien analizado. Nunca lanza: el analisis que lo
   * llama no puede fallar ni cambiar su respuesta por culpa de este aviso.
   *
   * Sale una sola vez por comprobante: la marca `autorizacion_avisada_at` se
   * reclama con un UPDATE condicionado, asi que un reanalisis, un reintento o
   * dos replicas no lo repiten. Un duplicado retenido (`DUPLICADO_POR_REVISAR`)
   * ni un analisis fallido (`ERROR_VALIDACION`) lo reclaman: el primero tiene su
   * propia alerta y el segundo no se puede autorizar, el cliente lo reenvia.
   */
  async avisarComprobante(
    entrada: NuevoComprobanteParaAutorizar,
  ): Promise<void> {
    try {
      const reclamado = await this.validaciones.update(
        {
          id: entrada.validationId,
          autorizacionAvisadaAt: IsNull(),
          estado: In([...ESTADOS_POR_AUTORIZAR]),
        },
        { autorizacionAvisadaAt: new Date() },
      );
      if (!reclamado.affected) return;

      const empleada = await this.empleadas.findOne({
        where: { id: entrada.empleadaId },
        relations: { jefe: true, jefeSecundario: true },
      });
      const [jefes, admins] = await Promise.all([
        this.jefesResponsables(empleada, entrada.jefeId, entrada.atiendeId),
        this.usuarios.find({
          where: { rol: 'admin', activo: true },
          select: { id: true },
        }),
      ]);
      const esPrueba = Boolean(empleada?.esPrueba);

      // `emitToBosses` tambien llega al canal comun del admin; sin jefes que
      // atiendan, reparte a todos para que el aviso no se pierda.
      this.realtime.emitToBosses(jefes, {
        type: COMPROBANTE_POR_AUTORIZAR,
        data: {
          receiptId: entrada.validationId,
          servicioId: entrada.servicioId ?? null,
          tipoCobro: entrada.tipoCobro,
          esPrueba,
        },
      });

      await Promise.allSettled([
        ...jefes.map((id) =>
          this.empujar(id, '/jefe/transferencias', entrada, esPrueba),
        ),
        ...admins.map((admin) =>
          this.empujar(admin.id, '/admin/transferencias', entrada, esPrueba),
        ),
      ]);
    } catch (error) {
      this.logger.error(
        `No se pudo avisar del comprobante ${entrada.validationId}: ${describeError(error)}`,
      );
    }
  }

  /**
   * Quien debe enterarse: el jefe principal de la modelo, o el secundario si el
   * principal no puede atender (misma regla que `ServicesService.create`); si
   * ninguno puede, cualquier jefe activo que pueda. Quien organizo el cobro
   * (grupal o final) se suma siempre. Los admin se avisan aparte.
   */
  private async jefesResponsables(
    empleada: Empleadas | null,
    organizadorId: string | null | undefined,
    atiendeId?: string | null,
  ): Promise<string[]> {
    const jefes = new Set<string>();
    const atiende = (jefe: Usuarios | null | undefined): jefe is Usuarios =>
      Boolean(jefe && jefe.activo && puedeAtender(jefe));

    if (atiende(empleada?.jefe)) jefes.add(empleada.jefe.id);
    else if (atiende(empleada?.jefeSecundario))
      jefes.add(empleada.jefeSecundario.id);
    else {
      const activos = await this.usuarios.find({
        where: { rol: 'jefe', activo: true },
        select: { id: true, disponible: true, enJornada: true },
      });
      const libres = activos.filter((jefe) => puedeAtender(jefe));
      for (const jefe of libres.length ? libres : activos) jefes.add(jefe.id);
    }

    if (organizadorId) {
      const organizador = await this.usuarios.findOne({
        where: { id: organizadorId, rol: 'jefe', activo: true },
        select: { id: true },
      });
      if (organizador) jefes.add(organizador.id);
    }
    // Un admin que tomo el chat ya recibe el aviso como admin.
    if (atiendeId) {
      const atiende = await this.usuarios.findOne({
        where: { id: atiendeId, rol: 'jefe', activo: true },
        select: { id: true },
      });
      if (atiende) jefes.add(atiende.id);
    }
    return [...jefes];
  }

  private async empujar(
    usuarioId: string,
    url: string,
    entrada: NuevoComprobanteParaAutorizar,
    esPrueba: boolean,
  ): Promise<void> {
    await this.notificaciones.notificar(usuarioId, {
      titulo: esPrueba
        ? 'Comprobante de prueba por autorizar'
        : 'Comprobante por autorizar',
      cuerpo: esPrueba
        ? 'Es de una modelo de prueba. Toca para revisarlo.'
        : 'Toca para revisarlo y autorizar el pago.',
      url,
      tag: `comprobante-${entrada.validationId}`,
      requireInteraction: !esPrueba,
      relatedEntityId: entrada.validationId,
      dedupeKey: `receipt_authorization:${entrada.validationId}`,
    });
  }

  /**
   * Los comprobantes avisados que siguen sin autorizar, del mas reciente al mas
   * antiguo. Un jefe ve los de las modelos a su alcance (las mismas reglas del
   * chat) y los de los servicios que organiza; el admin ve todos.
   */
  async listar(
    actor: Actor,
    estado: EstadoDeLaBandeja = 'pendiente',
  ): Promise<{ items: FilaPorAutorizar[]; pendientes: number }> {
    const jefe = actor.rol === 'jefe';
    const modelos = jefe
      ? await modelosAlAlcance(this.empleadas, {
          id: actor.id,
          rol: 'jefe',
        })
      : null;
    const parametros = [modelos, jefe ? actor.id : null];
    const desde = (condicion: string) => `
      FROM payment_receipt_validations v
      JOIN conversations c ON c.id = (
        SELECT m.conversation_id FROM messages m
         WHERE m.receipt_validation_id = v.id LIMIT 1)
      JOIN empleadas e ON e.id = c.employee_id
      LEFT JOIN servicios s ON s.id = v.servicio_id
      LEFT JOIN clientes cl ON cl.id = c.client_id
     WHERE v.autorizacion_avisada_at IS NOT NULL
       AND (${condicion})
       AND (s.id IS NULL OR s.estado <> 'cancelado')
       AND ($1::uuid[] IS NULL
            OR c.employee_id = ANY($1::uuid[])
            OR s.jefe_id = $2::uuid
            OR v.jefe_id = $2::uuid)`;

    const [items, conteo]: [FilaPorAutorizar[], Array<{ n: number }>] =
      await Promise.all([
        this.dataSource.query(
          `SELECT v.id, c.id AS "conversationId", v.servicio_id AS "servicioId",
                  s.service_type AS "serviceType", cl.nombre AS cliente,
                  v.estado, v.tipo_cobro AS "tipoCobro", v.image_url AS url,
                  v.monto::float AS monto, v.monto_esperado::float AS "montoEsperado",
                  v.banco_origen AS "bancoOrigen", v.banco_destino AS "bancoDestino",
                  COALESCE(v.clabe, v.cuenta_destino) AS "cuentaDestino",
                  v.id_spei AS "claveRastreo", v.referencia, v.folio,
                  v.fecha_transferencia AS "fechaTransferencia",
                  v.observaciones,
                  (s.service_type = 'grupal'
                   AND s.cerca_de_vetado_id IS NOT NULL
                   AND s.cerca_de_vetado_aprobado_at IS NULL) AS "ubicacionPorAprobar",
                  v.pago_confirmado_at AS "confirmadoAt",
                  e.es_prueba AS "esPrueba", v.created_at AS "creadoAt"
             ${desde(CONDICION_DE_LA_BANDEJA[estado])}
            ORDER BY v.created_at DESC
            LIMIT 200`,
          parametros,
        ),
        // El contador es siempre el de pendientes, sea cual sea la pestana.
        this.dataSource.query(
          `SELECT COUNT(*)::int AS n ${desde(CONDICION_DE_LA_BANDEJA.pendiente)}`,
          parametros,
        ),
      ]);
    return {
      items: items.map((fila) => ({
        ...fila,
        ubicacionPorAprobar: Boolean(fila.ubicacionPorAprobar),
        esPrueba: Boolean(fila.esPrueba),
      })),
      pendientes: conteo[0]?.n ?? 0,
    };
  }
}

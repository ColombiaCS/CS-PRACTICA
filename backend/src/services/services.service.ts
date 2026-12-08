import { servicioEsperaComprobante } from '../conversations/comprobante-pendiente';
import {
  Injectable,
  NotFoundException,
  ConflictException,
  ForbiddenException,
  OnModuleInit,
  OnModuleDestroy,
  BadRequestException,
  Logger,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import {
  EntityManager,
  In,
  IsNull,
  LessThan,
  LessThanOrEqual,
  Not,
  Repository,
  SelectQueryBuilder,
} from 'typeorm';
import { Servicios } from './entities/service.entity';
import { Viajes } from '../trips/entities/trip.entity';
import {
  REPARTO_MAX_INTENTOS,
  repartoAgotado,
} from '../trips/reparto.constants';
import { RealtimeEventsService } from '../realtime/realtime.service';
import { ExtensionsService } from '../extensions/extensions.service';
import { NotificationsService } from '../notifications/notifications.service';
import { Empleadas } from '../employees/entities/employee.entity';
import { Usuarios } from '../users/entities/user.entity';
import { Choferes } from '../drivers/entities/driver.entity';
import { AiMessageService } from '../ai/ai-message.service';
import { ClientBenefitsService } from '../client-benefits/client-benefits.service';
import { ReferralsService } from '../referrals/referrals.service';
import { LoyaltyService } from '../loyalty/loyalty.service';
import { OfficeLiquidationSyncService } from '../liquidations/office-liquidation-sync.service';
import { fromCents, toCents } from '../common/money';
import { finDelDia, inicioDelDia } from '../common/dias-del-negocio';
import { montoPorTransferencia } from './monto-por-transferencia';
import { mismoBanco } from '../booking/booking-receipts';
import { SettlementsService } from '../transport-operations/settlements.service';
import { ServiceAdminAudit } from './entities/service-admin-audit.entity';
import { estadoOperativoParaViaje } from './operations/estado-operativo-de-viaje';
import { ConfigService } from '@nestjs/config';
import {
  estimateServiceEnd,
  estimateTravelMinutes,
} from './service-scheduling';
import { DisciplineService } from '../discipline/discipline.service';
import { explicarFaltaDeChoferes } from '../drivers/diagnostico-de-reparto';
import { momentoDeTurno, sqlTurnoVigente } from '../drivers/turno-vigente';
import {
  MINUTOS_DE_UBICACION_FRESCA,
  sqlUbicacionFresca,
  ubicacionEsFresca,
} from '../drivers/ubicacion-fresca';
import { estadoDeUbicacionTelegram } from '../telegram-ubicacion/estado-ubicacion-telegram';
import { SILENCIO_MAXIMO_MIN } from '../telegram-ubicacion/telegram.config';
import { AuthorizedBankAccounts } from './entities/authorized-bank-account.entity';
import { SaveBankAccountDto } from './dto/bank-account.dto';
import { ConfirmReceiptCepDto } from './dto/confirm-receipt-cep.dto';
import { CancelServiceDto } from './dto/cancel-service.dto';
import { UpdateServiceDto } from './dto/update-service.dto';
import { ChangeServiceLocationDto } from './dto/change-service-location.dto';
import { UploadService } from '../upload/upload.service';
import { PaymentReceiptValidations } from './entities/payment-receipt-validation.entity';
import { describeError } from '../common/errors/error-message';
import { PaymentReceiptEvent } from './entities/payment-receipt-event.entity';
import { MarkReceiptDto } from './dto/mark-receipt.dto';
import {
  ADVISORY_LOCKS,
  withAdvisoryLock,
} from '../common/scheduling/advisory-lock';
import { ExtrasCatalogo } from '../catalog-extras/entities/catalog-extra.entity';
import { ExtrasServicio } from '../service-extras/entities/service-extra.entity';
import { ServiceParticipant } from '../group-services/entities/service-participant.entity';
import { formatServiceDuration, roundOpenEndedHours } from './service-duration';
import { APP_TIME_ZONE, APP_LOCALE } from '../common/locale';
import { kilometrosEntre } from '../common/geo';
import {
  camposDeCercania,
  UBICACION_POR_APROBAR_BLOQUEA_PAGOS,
  ubicacionVetadaPorAprobar,
} from '../transport-operations/cobro-por-cercania';
import { TransportOperationsService } from '../transport-operations/transport-operations.service';
import { ServiceOperationsService } from './operations/service-operations.service';
import { resolverAvanceDeEmpleada } from './operations/avance-de-empleada';
import type { ServiceOperationAction } from './operations/service-operation-state';
import { ExtensionesServicio } from '../service-extensions/entities/service-extension.entity';
import {
  calculateCardExtraSnapshot,
  EMPLOYEE_SERVICE_PERCENTAGE,
} from './service-financial-calculator';
import { ConversationNotifier } from '../conversations/conversation-notifier';
import { AVISO_SANCION } from '../notifications/avisos-catalogo';
import {
  avisarAlChatWeb,
  type OpcionesAvisoWeb,
  textoAvisoCancelacionPorDemora,
  unaVez,
} from './aviso-al-cliente-web';

import { puedeAtender } from './puede-atender';

// Se reexporta para quien ya la importaba desde aqui.
export { puedeAtender };

/**
 * Estados en los que un viaje ya salio a la calle. Si se cancela estando aqui,
 * lo mas probable es que haya costado dinero.
 */
/** Una ubicacion nueva no hereda la aprobacion de la anterior. */
const SIN_APROBACION_DE_VETADO = {
  cercaDeVetadoAprobadoAt: null,
  cercaDeVetadoAprobadoPor: null,
} as const;

const MOTIVO_DE_LA_MARCA: Record<MarkReceiptDto['estado'], string> = {
  REBOTADO: 'Tu transferencia rebotó: el dinero no llegó a la cuenta.',
  DUPLICADO:
    'El comprobante que enviaste está duplicado: esa transferencia ya se había registrado.',
  RECHAZADO: 'No pudimos acreditar tu transferencia.',
};

/** Lo que lee el cliente en su chat cuando el equipo marca su comprobante. */
export function avisoDeTransferenciaMarcada(
  estado: MarkReceiptDto['estado'],
  puedeEnviarOtro: boolean,
): string {
  const siguiente = puedeEnviarOtro
    ? 'Envía por aquí el comprobante de una nueva transferencia.'
    : 'Escríbenos por aquí para revisarlo.';
  return `${MOTIVO_DE_LA_MARCA[estado]} ${siguiente}`;
}

const DISPATCHED_TRIP_STATES = ['aceptado', 'en_camino', 'llegado', 'en_curso'];

/**
 * Tope por defecto del listado de servicios. Generoso para que los paneles
 * existentes sigan funcionando sin cambios, pero acotado: sin limite, la
 * consulta crecia sin freno con el historico.
 */
/**
 * Cuanto vive una oferta de viaje enviada a un chofer si el entorno no fija
 * `DRIVER_OFFER_TTL_SECONDS`.
 */
const DISPATCH_OFFER_TTL_DEFAULT_SECONDS = 90;
/**
 * Dos choferes a menos de esto de diferencia en distancia cuentan como a la
 * misma distancia: solo entonces la calificacion decide entre ellos. Fuera de
 * ese margen gana siempre el mas cercano.
 */
const DISPATCH_TIE_KM = 0.3;
/**
 * Intervalo entre los reintentos del reparto sin chofer al alcance; el tope de
 * intentos (`REPARTO_MAX_INTENTOS`) vive junto a la entidad del viaje.
 */
const REPARTO_INTERVALO_REINTENTO_MS = 2 * 60_000;

/**
 * Ofertas rechazadas seguidas antes de multar, y el monto.
 *
 * Tres es el limite que pidio la operacion: una o dos son circunstanciales
 * (esta comiendo, le queda lejos), tres seguidas ya es un patron.
 */
const DRIVER_REJECTION_LIMIT = 3;
const DRIVER_REJECTION_FINE = 100;

const SERVICES_DEFAULT_PAGE_SIZE = 200;
const SERVICES_MAX_PAGE_SIZE = 500;

export type EvidenceItem = {
  id: string;
  kind: 'uber' | 'transferencia';
  url: string;
  status: string;
  createdAt: string;
  serviceId: string | null;
  tripId?: string;
  tripType?: 'ida' | 'regreso';
  clientName?: string | null;
  amount?: number | null;
  observations?: string | null;
  expectedAmount?: number | null;
  originBank?: string | null;
  destinationBank?: string | null;
  destinationAccount?: string | null;
  trackingKey?: string | null;
  transferDate?: string | null;
  paymentConfirmedAt?: string | null;
  serviceType?: 'individual' | 'grupal' | null;
  /** Grupal con la ubicacion sin aprobar: no admite revisar ni cobrar. */
  ubicacionPorAprobar?: boolean;
};

/**
 * Lo que devuelve el cierre de un servicio por la empleada.
 *
 * Lleva ya resuelto lo que cada canal necesita para redactar su resumen --la
 * duracion en texto y las horas cobradas de un servicio abierto-- para que ni
 * el chat ni el portal tengan que volver a calcularlo por su cuenta y acaben
 * discrepando.
 */
export interface FinishByEmployeeResult {
  servicio: Servicios;
  clienteNombre: string | null;
  duracionFormatted: string;
  /** Horas cobradas si la duracion era abierta; null si estaba pactada. */
  horasFacturadas: number | null;
  /** Enlaza con otro servicio ya agendado: no hay regreso que cuadrar. */
  hasSuccessor: boolean;
}

/** Lo que devuelve agregar un extra: el servicio ya recalculado y su desglose. */
export interface AddServiceExtraResult {
  servicio: Servicios;
  extraAgregado: ExtrasCatalogo;
  precioCobrado: number;
  extras: Array<{
    id: string;
    nombre: string;
    precioCobrado: number;
    metodoPago: string;
  }>;
  totalExtras: number;
}

/** Mismo tope que `CreateServiceDto.duracionPactadaHoras`. */
const DURACION_MAXIMA_HORAS = 24;

/**
 * Un servicio que aun no empezo no "ya no esta activo": falta aceptarlo o
 * iniciarlo. Con el mismo texto para todo, el equipo no sabia que paso.
 */
function servicioNoEnCurso(estado: string): ConflictException {
  return new ConflictException(
    estado === 'pendiente' || estado === 'agendado'
      ? 'Este servicio todavia no ha empezado'
      : 'Este servicio ya no está activo',
  );
}

/** Cuanto en el pasado se tolera una cita al crearla desde el panel. */
const MARGEN_CITA_PASADA_MS = 5 * 60_000;

@Injectable()
export class ServicesService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ServicesService.name);
  private waitTimeouts = new Map<string, NodeJS.Timeout>();
  private dispatchTimeouts = new Map<string, NodeJS.Timeout>();
  private maintenanceInterval?: NodeJS.Timeout;

  clearDispatchTimeout(viajeId: string) {
    const existing = this.dispatchTimeouts.get(viajeId);
    if (existing) {
      clearTimeout(existing);
      this.dispatchTimeouts.delete(viajeId);
    }
  }

  constructor(
    @InjectRepository(Servicios)
    private readonly serviciosRepository: Repository<Servicios>,
    @InjectRepository(Viajes)
    private readonly viajesRepository: Repository<Viajes>,
    @InjectRepository(Choferes)
    private readonly choferesRepository: Repository<Choferes>,
    @InjectRepository(Usuarios)
    private readonly usuariosRepository: Repository<Usuarios>,
    @InjectRepository(AuthorizedBankAccounts)
    private readonly bankAccountsRepository: Repository<AuthorizedBankAccounts>,
    @InjectRepository(PaymentReceiptValidations)
    private readonly paymentReceiptValidationsRepository: Repository<PaymentReceiptValidations>,
    private readonly realtimeEventsService: RealtimeEventsService,
    private readonly extensionsService: ExtensionsService,
    private readonly aiMessageService: AiMessageService,
    private readonly loyaltyService: LoyaltyService,
    private readonly liquidationSync: OfficeLiquidationSyncService,
    private readonly configService: ConfigService,
    private readonly disciplineService: DisciplineService,
    private readonly uploadService: UploadService,
    /*
     * Los ultimos entran para el cierre de un servicio por la empleada:
     * liberarla del catalogo y dejar el registro de la cuenta final. Van al final del constructor a proposito,
     * para no correr las posiciones de los que ya estaban.
     */
    @InjectRepository(Empleadas)
    private readonly empleadasRepository: Repository<Empleadas>,
    // Los extras de un servicio en curso: el catalogo de la modelo, lo ya
    // cobrado y, en un grupal, a que participante se le imputa.
    @InjectRepository(ExtrasCatalogo)
    private readonly extrasCatalogoRepository: Repository<ExtrasCatalogo>,
    @InjectRepository(ExtrasServicio)
    private readonly extrasServicioRepository: Repository<ExtrasServicio>,
    @InjectRepository(ServiceParticipant)
    private readonly serviceParticipantsRepository: Repository<ServiceParticipant>,
    // Los avisos push, para quien no tiene la pantalla abierta.
    private readonly notificationsService: NotificationsService,
    /*
     * Los moteles de la casa, la tarifa de transporte externo y el area que se
     * atiende. Entra para poder mover un servicio de sitio desde el panel con
     * las mismas reglas con las que se eligio el sitio al reservar.
     */
    private readonly transportOperations: TransportOperationsService,
    private readonly serviceOperations: ServiceOperationsService,
    /*
     * Los avisos al cliente que reservo por la web. Opcional y al final por la
     * misma razon que los anteriores: las pruebas arman este servicio a mano y
     * sin el notificador el canal web simplemente no existe para ellas.
     */
    @Optional()
    private readonly conversationNotifier?: ConversationNotifier,
    /*
     * El descuento por instalar la app. Opcional y al final por la misma razon:
     * sin el, una reserva se crea sin descuento.
     */
    @Optional()
    private readonly clientBenefits?: ClientBenefitsService,
    /*
     * Los referidos entre clientes: al terminar el primer servicio de un
     * referido, cuenta para el premio de quien lo refirio. Opcional y al final
     * por la misma razon.
     */
    @Optional()
    private readonly referrals?: ReferralsService,
    /*
     * El pago de los choferes: una correccion de viaje recalcula el corte
     * pendiente o anota un ajuste si el corte ya se pago. Opcional y al final
     * por la misma razon que los anteriores.
     */
    @Optional()
    private readonly settlements?: SettlementsService,
  ) {}

  private estimatedEnd(service: Servicios): Date | null {
    return estimateServiceEnd(
      service.horaInicioServicio,
      service.duracionPactadaHoras,
    );
  }

  /**
   * Manda un aviso push sin que su fallo arrastre a nada.
   *
   * Todos los avisos son accesorios respecto a la operacion que los origina: el
   * servicio ya esta creado, el viaje ya esta asignado, la cancelacion ya
   * ocurrio. Se registra y se sigue.
   */
  private async avisar(
    usuarioId: string | null | undefined,
    aviso: {
      titulo: string;
      cuerpo: string;
      url: string;
      tag?: string;
      requireInteraction?: boolean;
      relatedEntityId?: string;
      dedupeKey?: string;
      /** Solo los de nivel 2, que la persona puede apagar en sus ajustes. */
      tipo?: string;
    },
  ): Promise<void> {
    if (!usuarioId) return;
    try {
      await this.notificationsService.notificar(usuarioId, aviso);
    } catch (err) {
      this.logger.error(`Error enviando el aviso push "${aviso.titulo}":`, err);
    }
  }

  /**
   * Aviso al cliente en su chat web.
   */
  private avisarClienteWeb(
    servicio: Servicios,
    texto: string | (() => Promise<string>),
    opciones?: OpcionesAvisoWeb,
  ): Promise<boolean> {
    return avisarAlChatWeb(
      this.conversationNotifier,
      this.logger,
      servicio,
      texto,
      opciones,
    );
  }

  /**
   * Devuelve el chat del cliente al asistente tras cancelarse un servicio.
   *
   * Con el servicio aceptado el chat queda en `con_servicio` y la IA no
   * contesta; si se cancelaba y el cliente volvia a escribir, nadie le
   * respondia. Va despues del aviso de cancelacion para que ese mensaje aun
   * llegue por el servicio, y nunca lanza: el servicio ya esta cancelado.
   */
  private async reabrirChatTrasCancelar(
    servicio: Servicios,
    motivo: string,
  ): Promise<void> {
    if (!this.conversationNotifier || !servicio.clienteId) return;
    const reabierta = await this.conversationNotifier.reabrirTrasCancelacion({
      clienteId: servicio.clienteId,
      serviceId: servicio.id,
      motivo,
    });
    if (reabierta) {
      this.realtimeEventsService.emitToBoss(servicio.jefeId, {
        type: 'conversation_reopened',
        data: { serviceId: servicio.id },
      });
    }
  }

  /**
   * Aviso push a la modelo de que ya tiene un servicio autorizado.
   *
   * Va en su propio try/catch, aparte del aviso al chat web: son dos canales
   * independientes y el fallo de uno no dice nada del otro.
   *
   * El texto no lleva nombre de cliente ni lugar: se lee en la pantalla de
   * bloqueo, a la vista de quien este al lado. El detalle vive detras del
   * toque, donde ya hay sesion.
   */
  private async avisarEmpleadaDeServicio(
    servicio: Servicios,
    esProgramado: boolean,
  ): Promise<void> {
    const usuarioId = servicio.empleada?.usuarioId;
    if (!usuarioId) return;

    try {
      await this.notificationsService.notificar(usuarioId, {
        titulo: esProgramado
          ? 'Tienes una cita agendada'
          : 'Tienes un servicio',
        cuerpo: 'Toca para ver los detalles en tu portal.',
        url: '/empleada/portal',
        tag: `servicio-${servicio.id}`,
        requireInteraction: true,
        relatedEntityId: servicio.id,
        dedupeKey: `employee:new_service:${servicio.id}`,
      });
    } catch (err) {
      this.logger.error('Error enviando el aviso push a la empleada:', err);
    }
  }

  private travelMinutes(from: Servicios, to: Servicios): number {
    if (
      from.ubicacionClienteLat == null ||
      from.ubicacionClienteLng == null ||
      to.ubicacionClienteLat == null ||
      to.ubicacionClienteLng == null
    ) {
      // A manually confirmed textual address has no routeable point yet. Do
      // not turn NULL into 0,0 or invent a distance; scheduling can continue
      // and transport can be completed once a pin is available.
      return 0;
    }
    const speed = Math.max(
      1,
      this.configService.get<number>('SCHEDULE_TRAVEL_SPEED_KMH') ?? 25,
    );
    const preparation = Math.max(
      0,
      this.configService.get<number>('SCHEDULE_PREPARATION_MINUTES') ?? 10,
    );
    return estimateTravelMinutes(
      {
        latitude: Number(from.ubicacionClienteLat),
        longitude: Number(from.ubicacionClienteLng),
      },
      {
        latitude: Number(to.ubicacionClienteLat),
        longitude: Number(to.ubicacionClienteLng),
      },
      speed,
      preparation,
    );
  }

  /**
   * Margen que se deja entre dos compromisos de la misma modelo: el traslado,
   * el arreglo y el respiro de por medio.
   */
  private static readonly MARGEN_ENTRE_CITAS_MS = 45 * 60_000;

  /**
   * Falla si la modelo ya tiene un compromiso que se cruce con ese horario.
   *
   * Lo usan la creacion de una cita programada y la reprogramacion. El
   * `excluirServicioId` es para la segunda: un servicio no choca consigo
   * mismo, y sin excluirlo mover una cita media hora seria siempre imposible.
   */
  private async assertSinChoqueDeHorario(
    manager: EntityManager,
    empleadaId: string,
    inicio: Date,
    duracionHoras: number,
    excluirServicioId?: string,
  ): Promise<void> {
    const margen = ServicesService.MARGEN_ENTRE_CITAS_MS;
    const fin = new Date(
      inicio.getTime() + duracionHoras * 60 * 60_000 + margen,
    );

    const comprometidos = await manager.find(Servicios, {
      where: {
        empleadaId,
        estado: In(['pendiente', 'agendado', 'en_curso']),
      },
    });

    for (const otro of comprometidos) {
      if (excluirServicioId && otro.id === excluirServicioId) continue;

      const arranque =
        otro.fechaProgramada ||
        otro.horaInicioEstimada ||
        otro.horaInicioServicio ||
        otro.createdAt;
      if (!arranque) continue;

      const arranqueFecha = new Date(arranque);
      const cierre = new Date(
        arranqueFecha.getTime() +
          Number(otro.duracionPactadaHoras) * 60 * 60_000 +
          margen,
      );
      const arranqueConMargen = new Date(arranqueFecha.getTime() - margen);

      if (
        inicio.getTime() < cierre.getTime() &&
        fin.getTime() > arranqueConMargen.getTime()
      ) {
        throw new ConflictException(
          'La empleada ya tiene un compromiso agendado en ese horario',
        );
      }
    }
  }

  async reserveNext(createData: Partial<Servicios>): Promise<Servicios> {
    if (!createData.empleadaId) {
      throw new BadRequestException('Falta la empleada');
    }
    /*
     * Sin esta lectura, un id que no existe llegaba hasta el bloqueo de la fila
     * y salia como 500 (EntityNotFoundError). Una empleada fuera del catalogo
     * tampoco puede recibir servicios: nadie la ve ni la atiende, y el servicio
     * se quedaba abierto en su portal.
     */
    const empleada = await this.empleadasRepository.findOne({
      where: { id: createData.empleadaId },
      select: { id: true, catalogoActivo: true },
    });
    if (!empleada) {
      throw new NotFoundException('La empleada no existe');
    }
    if (!empleada.catalogoActivo) {
      throw new ConflictException(
        'La empleada esta inactiva y no puede recibir servicios',
      );
    }
    // Ultima barrera: el chat de reserva llega aqui sin pasar por `create`.
    if (createData.presetLocationId) {
      await this.transportOperations.lugarElegible(createData.presetLocationId);
    }
    await this.disciplineService.assertOperationallyAllowed(
      'employee',
      createData.empleadaId,
    );
    if (createData.clienteId) {
      await this.disciplineService.assertOperationallyAllowed(
        'client',
        createData.clienteId,
      );
    }
    // Se rellena dentro de la transaccion y se usa despues: avisar al jefe no
    // puede ocurrir con la fila de la empleada bloqueada.
    let competing: Array<{ id: string }> = [];

    const reserved = await this.serviciosRepository.manager.transaction(
      async (manager) => {
        // Todo servicio nuevo pasa por aqui al guardarse: si el cliente tiene el
        // descuento por instalar la app disponible, se le aplica en la misma
        // transaccion que crea el servicio.
        const guardar = async (borrador: Servicios): Promise<Servicios> => {
          const guardado = await manager.save(Servicios, borrador);
          return this.clientBenefits
            ? this.clientBenefits.aplicarAlServicio(manager, guardado)
            : guardado;
        };
        await manager
          .getRepository(Empleadas)
          .createQueryBuilder('employee')
          .setLock('pessimistic_write')
          .where('employee.id = :id', { id: createData.empleadaId })
          .getOneOrFail();

        if (
          createData.tipoAgenda === 'programado' ||
          createData.fechaProgramada
        ) {
          const scheduledDate = new Date(createData.fechaProgramada!);
          const durationHours = Number(createData.duracionPactadaHoras) || 1;

          await this.assertSinChoqueDeHorario(
            manager,
            createData.empleadaId!,
            scheduledDate,
            durationHours,
          );

          const draft = manager.create(Servicios, {
            ...createData,
            tipoAgenda: 'programado',
            fechaProgramada: scheduledDate,
            horaInicioEstimada: scheduledDate,
          });
          return guardar(draft);
        }

        const active = await manager.findOne(Servicios, {
          where: { empleadaId: createData.empleadaId, estado: 'en_curso' },
          order: { createdAt: 'DESC' },
        });
        if (!active) {
          // Dos clientes pueden pedir a la vez a la misma empleada libre y los
          // dos servicios se crean: es el jefe quien decide cual acepta. Lo que
          // no puede pasar es que se entere por casualidad, asi que se cuentan
          // aqui, dentro del bloqueo, y se avisa al salir.
          competing = await manager.find(Servicios, {
            where: {
              empleadaId: createData.empleadaId,
              estado: 'pendiente',
            },
            select: { id: true },
          });
          return guardar(manager.create(Servicios, createData));
        }
        const existing = await manager.findOne(Servicios, {
          where: [
            {
              empleadaId: createData.empleadaId,
              servicioPrevioId: active.id,
              estado: 'pendiente',
            },
            {
              empleadaId: createData.empleadaId,
              servicioPrevioId: active.id,
              estado: 'agendado',
            },
          ],
        });
        if (existing) {
          throw new ConflictException(
            'La empleada ya tiene reservado su siguiente servicio',
          );
        }
        const availableAt = this.estimatedEnd(active) ?? new Date();
        const draft = manager.create(Servicios, {
          ...createData,
          servicioPrevioId: active.id,
          horaDisponibilidadEstimada: availableAt,
        });
        draft.horaInicioEstimada = new Date(
          availableAt.getTime() + this.travelMinutes(active, draft) * 60_000,
        );
        return guardar(draft);
      },
    );

    if (competing.length > 0) {
      this.warnAboutCompetingRequests(reserved, competing.length + 1);
    }

    /*
     * El aviso push al jefe vive aqui y no en `create`, que es por donde entra
     * solo el panel. La reserva que hace un cliente desde la web llama directa
     * a este metodo, asi que el camino principal --el normal, el que mas
     * ocurre-- se quedaria sin aviso.
     *
     * En su propio try/catch: un aviso que falla no puede deshacer una reserva
     * que ya esta hecha.
     */
    try {
      await this.notificationsService.notificarJefeServicioPendiente(
        reserved.id,
      );
    } catch (pushErr) {
      this.logger.error('Error enviando el aviso push del servicio:', pushErr);
    }

    return reserved;
  }

  /**
   * Avisa al jefe de que varios clientes estan esperando a la misma empleada.
   *
   * No bloquea ninguna de las solicitudes —se decidio que sea el jefe quien
   * elija— pero sin este aviso las dos aparecen como peticiones normales y
   * nada indica que compiten por la misma persona.
   */
  private warnAboutCompetingRequests(servicio: Servicios, total: number): void {
    try {
      this.realtimeEventsService.emitToBoss(servicio.jefeId, {
        type: 'service_requests_competing',
        data: {
          empleadaId: servicio.empleadaId,
          servicioId: servicio.id,
          pendientes: total,
        },
      });
    } catch (error) {
      this.logger.warn(
        `No se pudo avisar de solicitudes en competencia para la empleada ${servicio.empleadaId}: ${describeError(error)}`,
      );
    }
  }

  /**
   * Mueve un servicio de un estado a otro, y solo si sigue en el de partida.
   *
   * Es la unica forma segura de resolver un boton que se pulsa dos veces. La
   * comprobacion `if (servicio.estado !== 'pendiente')` que hay antes de cada
   * accion se hace sobre una fila leida hace un instante: dos pulsaciones
   * --del mismo jefe impaciente o de dos jefes a la vez-- la superan las dos y
   * el servicio se acepta por duplicado, con dos viajes y dos avisos.
   *
   * Aqui la condicion viaja dentro del propio UPDATE, asi que Postgres decide:
   * la primera actualiza una fila, la segunda ninguna. Devuelve si esta llamada
   * fue la que gano.
   */
  private async transicionarEstado(
    servicioId: string,
    desde: Servicios['estado'],
    hasta: Servicios['estado'],
    camposExtra: Partial<Servicios> = {},
    manager: EntityManager = this.serviciosRepository.manager,
  ): Promise<boolean> {
    const resultado = await manager
      .createQueryBuilder()
      .update(Servicios)
      .set({
        estado: hasta,
        ...camposExtra,
      } as QueryDeepPartialEntity<Servicios>)
      .where('id = :servicioId AND estado = :desde', { servicioId, desde })
      .execute();
    return (resultado.affected ?? 0) > 0;
  }

  async create(createServiceDto: any): Promise<Servicios> {
    /*
     * Un servicio sin ninguna pista de para quien es no se puede atender ni
     * cobrar con criterio: el panel lo aceptaba con 201 y quedaba huerfano. Se
     * exige al menos un cliente, un nombre libre o un motivo en las notas; el
     * flujo "sin cliente" del panel del jefe sigue valiendo con su motivo.
     */
    if (
      !createServiceDto.clienteId &&
      !String(createServiceDto.clienteNombreLibre ?? '').trim() &&
      !String(createServiceDto.notas ?? '').trim()
    ) {
      throw new BadRequestException(
        'Indica el cliente, un nombre para el cliente o el motivo del servicio en las notas',
      );
    }
    /*
     * Una cita programada en el pasado no es una cita: el panel la aceptaba y
     * el servicio nacia vencido. Se deja un margen de cinco minutos para el
     * desfase del reloj y para quien la escribe justo antes de enviar.
     */
    if (createServiceDto.fechaProgramada) {
      const programada = new Date(createServiceDto.fechaProgramada).getTime();
      if (
        Number.isNaN(programada) ||
        programada < Date.now() - MARGEN_CITA_PASADA_MS
      ) {
        throw new BadRequestException(
          'La fecha programada debe ser una fecha y hora futura',
        );
      }
    }
    /*
     * Un servicio creado desde el panel no viene de una conversacion con la
     * IA. Sin esto quedaba con el valor por defecto de la columna (activa), y
     * el puente que reenvia mensajes del cliente al tema del jefe exige que
     * este apagada: cualquier mensaje que el cliente mandara despues caia en
     * un pozo sin que nadie se enterara.
     */
    if (createServiceDto.iaActiva === undefined) {
      createServiceDto.iaActiva = false;
    }
    // Si no tiene jefeId especificado, asignamos el jefe correspondiente a la empleada
    if (createServiceDto.empleadaId && !createServiceDto.jefeId) {
      try {
        const empleadasRepository =
          this.serviciosRepository.manager.getRepository(Empleadas);
        const emp = await empleadasRepository.findOne({
          where: { id: createServiceDto.empleadaId },
        });
        if (emp) {
          let assignedJefeId = emp.jefeId;
          if (emp.jefeId) {
            const mainJefe = await this.usuariosRepository.findOne({
              where: { id: emp.jefeId, activo: true },
            });
            /*
             * El relevo al jefe secundario ya existia para `disponible`; la
             * jornada cerrada cuenta igual, y con mas motivo: quien termino su
             * dia no va a atender el servicio en un rato.
             */
            if (!mainJefe || !puedeAtender(mainJefe)) {
              if (emp.jefeSecundarioId) {
                const secJefe = await this.usuariosRepository.findOne({
                  where: { id: emp.jefeSecundarioId, activo: true },
                });
                if (secJefe && puedeAtender(secJefe)) {
                  assignedJefeId = emp.jefeSecundarioId;
                }
              }
            }
          }
          if (assignedJefeId) {
            createServiceDto.jefeId = assignedJefeId;
          }
        }
      } catch (err) {
        this.logger.error('Error auto-assigning jefeId for employee:', err);
      }
    }

    /*
     * El cargo de transporte lo fija quien crea el servicio: el chat de reserva y
     * el cambio de destino ya lo hacian, pero el formulario del jefe lo dejaba en
     * cero, asi que al cliente de un domicilio no se le cobraba el traslado y el
     * chofer cobraba 0. Un lugar predefinido lleva su propio cargo (0 si es de
     * los locales); una direccion externa lleva la tarifa configurada.
     */
    if (createServiceDto.presetLocationId) {
      /*
       * Lanza 400 si el lugar esta vetado o inactivo. El formulario manda solo
       * el id del motel; sin su nombre y direccion en la fila, los paneles lo
       * mostraban como "ubicacion compartida por el cliente".
       */
      const lugar = await this.transportOperations.lugarElegible(
        createServiceDto.presetLocationId,
      );
      createServiceDto.customerTransportCharge ??= Number(
        lugar.transportCharge ?? 0,
      );
      if (!createServiceDto.locationNameSnapshot) {
        createServiceDto.locationNameSnapshot = lugar.name;
        createServiceDto.locationAddressSnapshot ??= lugar.address;
      }
    } else if (
      createServiceDto.ubicacionClienteLat != null &&
      createServiceDto.ubicacionClienteLng != null
    ) {
      /*
       * Un pin del cliente se mide contra los lugares registrados: si cae en el
       * radio de uno se cobra como si fuera a el, y si cae en el de uno vetado
       * el servicio queda pendiente con la advertencia para el jefe. La
       * advertencia se registra aunque el cargo venga fijado a mano: lo que
       * decide el cobro no cambia que el punto este junto a un lugar vetado.
       */
      const cargo = await this.transportOperations
        .cargoDeTransporte(
          createServiceDto.ubicacionClienteLat,
          createServiceDto.ubicacionClienteLng,
        )
        .catch(() => null);
      if (cargo) {
        if (createServiceDto.customerTransportCharge === undefined) {
          createServiceDto.customerTransportCharge = cargo.precio;
          Object.assign(createServiceDto, camposDeCercania(cargo));
        } else {
          Object.assign(createServiceDto, {
            cercaDeVetadoId: cargo.cercaDeVetado?.id ?? null,
            cercaDeVetadoNombre: cargo.cercaDeVetado?.name ?? null,
            cercaDeVetadoDistanciaM: cargo.cercaDeVetado?.distanciaM ?? null,
          });
        }
      } else {
        createServiceDto.customerTransportCharge ??= 0;
      }
    }

    const servicioGuardado = await this.reserveNext(createServiceDto);

    // Emit event to Jefes in real-time via SSE
    try {
      const serviceWithRelations = await this.serviciosRepository.findOne({
        where: { id: servicioGuardado.id },
        relations: { cliente: true, empleada: true },
      });
      if (serviceWithRelations) {
        this.realtimeEventsService.emitToBoss(serviceWithRelations.jefeId, {
          type: 'service_requested',
          data: serviceWithRelations,
        });
      }
    } catch (sseErr) {
      this.logger.error('Error emitting SSE event for new service:', sseErr);
    }

    // El aviso push al jefe sale de `reserveNext`, que es por donde pasan tanto
    // esta via como la reserva que hace el cliente. El jefe autoriza desde el
    // panel.
    return servicioGuardado;
  }

  /**
   * Lo que el jefe o el admin tienen que aceptar o rechazar, en una sola
   * consulta y sin las colecciones pesadas de `getPending` (pagos, viajes,
   * participantes): la tarjeta solo necesita lo esencial para decidir.
   *
   * Entra todo servicio `pendiente`, individual o grupal; el grupal no se
   * acepta desde aqui (lo inicia su organizador) y la pantalla lo manda al
   * expediente. El que mas lleva esperando va primero.
   */
  async getPorAceptar(actor: Usuarios): Promise<Servicios[]> {
    const query = this.serviciosRepository
      .createQueryBuilder('servicio')
      .leftJoin('servicio.cliente', 'cliente')
      .leftJoin('servicio.empleada', 'empleada')
      .select([
        'servicio.id',
        'servicio.serviceType',
        'servicio.createdAt',
        'servicio.clienteNombreLibre',
        'servicio.duracionPactadaHoras',
        'servicio.duracionIndefinida',
        'servicio.tipoAgenda',
        'servicio.fechaProgramada',
        'servicio.totalFinal',
        'servicio.metodoPago',
        'servicio.locationNameSnapshot',
        'servicio.locationAddressSnapshot',
        'servicio.habitacion',
        'servicio.cobradoComoLugarNombre',
        'servicio.cobradoComoDistanciaM',
        'servicio.cercaDeVetadoNombre',
        'servicio.cercaDeVetadoDistanciaM',
        'servicio.cercaDeVetadoAprobadoAt',
        'cliente.id',
        'cliente.nombre',
        'empleada.id',
        'empleada.nombreArtistico',
      ])
      .where('servicio.estado = :estado', { estado: 'pendiente' })
      .andWhere('servicio.deletedAt IS NULL')
      .orderBy('servicio.createdAt', 'ASC')
      .take(50);
    if (actor.rol === 'jefe') {
      query.andWhere(
        '(servicio.jefeId = :actorId OR empleada.jefeId = :actorId OR empleada.jefeSecundarioId = :actorId)',
        { actorId: actor.id },
      );
    }
    return query.getMany();
  }

  async getPending(actor?: Usuarios): Promise<Servicios[]> {
    return await this.serviciosRepository.find({
      where:
        actor?.rol === 'jefe'
          ? [
              { estado: 'pendiente', jefeId: actor.id, deletedAt: IsNull() },
              {
                estado: 'pendiente',
                empleada: { jefeId: actor.id },
                deletedAt: IsNull(),
              },
              {
                estado: 'pendiente',
                empleada: { jefeSecundarioId: actor.id },
                deletedAt: IsNull(),
              },
            ]
          : { estado: 'pendiente', deletedAt: IsNull() },
      relations: {
        cliente: true,
        empleada: true,
        participantes: { employee: true },
        viajes: { chofer: true, passengers: { employee: true } },
        pagos: { receiptValidation: true },
        receiptValidations: true,
      },
      order: { createdAt: 'DESC' },
    });
  }

  /**
   * Listado acotado y con las colecciones cargadas en consultas aparte.
   *
   * Antes traia la tabla entera con seis niveles de relaciones resueltos por
   * LEFT JOIN: el numero de filas intermedias era el producto de las
   * colecciones y la hidratacion se hacia en memoria del proceso. Con
   * `relationLoadStrategy: 'query'` cada coleccion se pide por separado, que es
   * mas barato y da exactamente el mismo resultado.
   */
  async findAll(
    actor?: Usuarios,
    options: { limit?: number; offset?: number } = {},
  ): Promise<Servicios[]> {
    const take = Math.min(
      SERVICES_MAX_PAGE_SIZE,
      Math.max(1, Math.trunc(options.limit ?? SERVICES_DEFAULT_PAGE_SIZE)),
    );
    const skip = Math.max(0, Math.trunc(options.offset ?? 0));

    return await this.serviciosRepository.find({
      where:
        actor?.rol === 'jefe'
          ? [
              { jefeId: actor.id, deletedAt: IsNull() },
              { empleada: { jefeId: actor.id }, deletedAt: IsNull() },
              { empleada: { jefeSecundarioId: actor.id }, deletedAt: IsNull() },
            ]
          : { deletedAt: IsNull() },
      relationLoadStrategy: 'query',
      relations: {
        cliente: true,
        empleada: true,
        participantes: { employee: true },
        viajes: { chofer: true, passengers: { employee: true } },
        pagos: { receiptValidation: true },
        receiptValidations: true,
      },
      // El desempate evita saltos entre páginas con la misma fecha de creación.
      order: { createdAt: 'DESC', id: 'DESC' },
      take,
      skip,
    });
  }

  async findOne(id: string): Promise<Servicios> {
    const servicio = await this.serviciosRepository.findOne({
      where: { id, deletedAt: IsNull() },
      relations: {
        cliente: true,
        empleada: true,
        participantes: { employee: true },
        viajes: { chofer: true, passengers: { employee: true } },
        pagos: { receiptValidation: true },
        receiptValidations: true,
      },
    });
    if (!servicio) {
      throw new NotFoundException(`Servicio con ID ${id} no encontrado`);
    }
    return servicio;
  }

  async findOneForActor(id: string, actor: Usuarios): Promise<Servicios> {
    const service = await this.findOne(id);
    this.assertActorCanManageService(service, actor);
    return service;
  }

  /**
   * Notas completas de un servicio, con el mismo alcance que `findOneForActor`.
   *
   * El listado del jefe lleva solo un extracto (las notas heredadas llegan a
   * 100 KB y la pagina pesaba 400 KB); el texto entero se pide aqui al abrir
   * "Ver completa" o el dialogo de edicion. Se lee solo la fila y la empleada
   * que fija el alcance, no las seis relaciones de `findOne`.
   */
  async findNotesForActor(
    id: string,
    actor: Usuarios,
  ): Promise<{ notas: string | null; notasJefe: string | null }> {
    const servicio = await this.serviciosRepository.findOne({
      where: { id, deletedAt: IsNull() },
      relations: { empleada: true },
    });
    if (!servicio) {
      throw new NotFoundException(`Servicio con ID ${id} no encontrado`);
    }
    this.assertActorCanManageService(servicio, actor);
    return {
      notas: servicio.notas ?? null,
      notasJefe: servicio.notasJefe ?? null,
    };
  }

  async findEvidence(
    actor: Usuarios,
    query: {
      kind?: string;
      status?: string;
      cursor?: string;
      limit?: string | number;
      employeeId?: string;
      from?: string;
      to?: string;
    },
  ): Promise<{ items: EvidenceItem[]; nextCursor: string | null }> {
    const kind =
      query.kind === 'uber' || query.kind === 'transferencia'
        ? query.kind
        : undefined;
    const status = query.status?.trim().toUpperCase() || undefined;
    const requestedLimit = Number(query.limit ?? 50);
    const limit = Number.isInteger(requestedLimit)
      ? Math.min(100, Math.max(1, requestedLimit))
      : 50;
    const cursor = this.decodeEvidenceCursor(query.cursor);
    const employeeId = query.employeeId?.trim() || undefined;
    const desde = this.parseEvidenceDate(query.from);
    // El limite superior se toma inclusivo: quien pide un corte hasta el
    // domingo espera que entre lo de ese domingo, no lo anterior a su medianoche.
    const hasta = this.parseEvidenceDate(query.to, true);
    const results: EvidenceItem[] = [];

    /**
     * Acota una consulta de evidencias a una empleada y a un periodo.
     *
     * La empleada puede figurar como titular del servicio o como participante
     * de uno grupal: filtrar solo por el titular dejaba fuera sus servicios en
     * grupo, que son justo los que mas comprobantes acumulan.
     */
    const acotar = (
      builder: SelectQueryBuilder<any>,
      campoFecha: string,
    ): void => {
      if (employeeId) {
        builder.andWhere(
          `(service.empleadaId = :employeeId OR EXISTS (
              SELECT 1 FROM service_participants sp
               WHERE sp.service_id = service.id AND sp.employee_id = :employeeId
            ))`,
          { employeeId },
        );
      }
      if (desde) builder.andWhere(`${campoFecha} >= :desde`, { desde });
      if (hasta) builder.andWhere(`${campoFecha} <= :hasta`, { hasta });
    };

    if (!kind || kind === 'transferencia') {
      const receipts = this.paymentReceiptValidationsRepository
        .createQueryBuilder('receipt')
        .leftJoinAndSelect('receipt.servicio', 'service')
        .leftJoinAndSelect('service.cliente', 'client')
        .leftJoin('service.empleada', 'employee')
        .where('receipt.imageUrl IS NOT NULL');
      if (actor.rol === 'jefe') {
        receipts.andWhere(
          '(service.jefeId = :actorId OR employee.jefeId = :actorId OR employee.jefeSecundarioId = :actorId)',
          { actorId: actor.id },
        );
      }
      if (status)
        receipts.andWhere('UPPER(receipt.estado) = :status', { status });
      acotar(receipts, 'receipt.createdAt');
      if (cursor) {
        receipts.andWhere(
          '(receipt.createdAt < :cursorAt OR (receipt.createdAt = :cursorAt AND receipt.id < :cursorId))',
          cursor,
        );
      }
      const rows = await receipts
        .orderBy('receipt.createdAt', 'DESC')
        .addOrderBy('receipt.id', 'DESC')
        .take(limit + 1)
        .getMany();
      results.push(
        ...rows.map((receipt) => ({
          id: receipt.id,
          kind: 'transferencia' as const,
          url: receipt.imageUrl!,
          status: receipt.estado ?? 'SIN_ESTADO',
          createdAt: receipt.createdAt.toISOString(),
          serviceId: receipt.servicioId ?? null,
          clientName:
            receipt.servicio?.cliente?.nombre ?? receipt.clienteNombre ?? null,
          amount: receipt.monto == null ? null : Number(receipt.monto),
          expectedAmount:
            receipt.montoEsperado == null
              ? null
              : Number(receipt.montoEsperado),
          originBank: receipt.bancoOrigen ?? null,
          destinationBank: receipt.bancoDestino ?? null,
          destinationAccount: receipt.clabe ?? receipt.cuentaDestino ?? null,
          trackingKey: receipt.idSpei ?? null,
          reference: receipt.referencia ?? null,
          folio: receipt.folio ?? null,
          transferDate: receipt.fechaTransferencia ?? null,
          paymentConfirmedAt: receipt.pagoConfirmadoAt?.toISOString() ?? null,
          serviceType: receipt.servicio?.serviceType ?? null,
          ubicacionPorAprobar:
            receipt.servicio?.serviceType === 'grupal' &&
            ubicacionVetadaPorAprobar(receipt.servicio),
          observations: receipt.observaciones ?? null,
        })),
      );
    }

    if ((!kind || kind === 'uber') && (!status || status === 'ALMACENADA')) {
      const trips = this.viajesRepository
        .createQueryBuilder('trip')
        .innerJoinAndSelect('trip.servicio', 'service')
        .leftJoinAndSelect('service.cliente', 'client')
        .leftJoin('service.empleada', 'employee')
        .where('trip.uberScreenshotUrl IS NOT NULL')
        .andWhere('trip.uberScreenshotUploadedAt IS NOT NULL');
      acotar(trips, 'trip.uberScreenshotUploadedAt');
      if (actor.rol === 'jefe') {
        trips.andWhere(
          '(service.jefeId = :actorId OR employee.jefeId = :actorId OR employee.jefeSecundarioId = :actorId)',
          { actorId: actor.id },
        );
      }
      if (cursor) {
        trips.andWhere(
          '(trip.uberScreenshotUploadedAt < :cursorAt OR (trip.uberScreenshotUploadedAt = :cursorAt AND trip.id < :cursorId))',
          cursor,
        );
      }
      const rows = await trips
        .orderBy('trip.uberScreenshotUploadedAt', 'DESC')
        .addOrderBy('trip.id', 'DESC')
        .take(limit + 1)
        .getMany();
      results.push(
        ...rows.map((trip) => ({
          id: trip.id,
          kind: 'uber' as const,
          url: trip.uberScreenshotUrl!,
          status: 'ALMACENADA',
          createdAt: trip.uberScreenshotUploadedAt!.toISOString(),
          serviceId: trip.servicioId,
          tripId: trip.id,
          tripType: trip.tipo,
          clientName: trip.servicio?.cliente?.nombre ?? null,
        })),
      );
    }

    results.sort((left, right) => {
      const byDate = right.createdAt.localeCompare(left.createdAt);
      return byDate || right.id.localeCompare(left.id);
    });
    const page = results.slice(0, limit);
    const last = page.at(-1);
    return {
      items: page,
      nextCursor:
        results.length > limit && last
          ? Buffer.from(`${last.createdAt}|${last.id}`).toString('base64url')
          : null,
    };
  }

  /**
   * Fecha de un filtro de evidencias.
   *
   * Acepta `YYYY-MM-DD` --lo que manda el corte semanal-- y cualquier fecha
   * completa. Los dias sueltos se anclan en UTC, igual que hace el propio corte
   * con su periodo (`getOperationalWeek`): sin la `Z` los interpretaria la zona
   * del proceso y las evidencias se saldrian del rango del corte al que
   * acompañan segun donde estuviera desplegado.
   *
   * Una cadena que no se entienda se ignora en vez de reventar la consulta: un
   * filtro mal escrito debe devolver de mas, nunca un error.
   */
  private parseEvidenceDate(value?: string, alFinal = false): Date | undefined {
    const texto = value?.trim();
    if (!texto) return undefined;

    // El dia es el de Mexico: en UTC, lo de despues de las 18:00 cambiaba de dia.
    const fecha = alFinal ? finDelDia(texto) : inicioDelDia(texto);
    return Number.isNaN(fecha.getTime()) ? undefined : fecha;
  }

  private decodeEvidenceCursor(
    value?: string,
  ): { cursorAt: string; cursorId: string } | null {
    if (!value) return null;
    try {
      const decoded = Buffer.from(value, 'base64url').toString('utf8');
      const separator = decoded.lastIndexOf('|');
      const cursorAt = decoded.slice(0, separator);
      const cursorId = decoded.slice(separator + 1);
      if (
        separator < 1 ||
        Number.isNaN(Date.parse(cursorAt)) ||
        !/^[0-9a-f-]{36}$/i.test(cursorId)
      ) {
        throw new Error('invalid cursor');
      }
      return { cursorAt, cursorId };
    } catch {
      throw new BadRequestException('Cursor de evidencias inválido');
    }
  }

  async findBankAccounts(): Promise<AuthorizedBankAccounts[]> {
    return this.bankAccountsRepository.find({
      order: { activa: 'DESC', banco: 'ASC', titular: 'ASC' },
    });
  }

  /** Las cuentas de prueba solo las elige el admin al confirmar. */
  async findActiveReceiptBankAccounts(
    actor?: Pick<Usuarios, 'rol'>,
  ): Promise<AuthorizedBankAccounts[]> {
    return this.bankAccountsRepository.find({
      where:
        actor?.rol === 'admin'
          ? { activa: true }
          : { activa: true, soloPruebas: false },
      order: { banco: 'ASC', titular: 'ASC' },
    });
  }

  /**
   * Deja anotado que se intento confirmar una clave SPEI que ya sirvio para otro
   * pago. No cambia el estado del comprobante: avisa de un posible duplicado
   * para que alguien lo revise y, si lo es, lo marque. Nunca lanza.
   */
  private async registrarDuplicadoDetectado(
    validationId: string,
    identificador: string,
    actor: Usuarios,
  ): Promise<void> {
    try {
      const receipt = await this.paymentReceiptValidationsRepository.findOne({
        where: { id: validationId },
        select: { id: true, servicioId: true, estado: true },
      });
      if (!receipt) return;
      await this.paymentReceiptValidationsRepository.manager
        .getRepository(PaymentReceiptEvent)
        .save({
          receiptId: receipt.id,
          servicioId: receipt.servicioId ?? null,
          estadoAnterior: receipt.estado ?? null,
          estadoNuevo: 'DUPLICADO_DETECTADO',
          nota: `${identificador} ya confirmó otro pago`,
          usuarioId: actor.id,
        });
    } catch (error) {
      this.logger.error(
        `No se pudo anotar el duplicado detectado del comprobante ${validationId}: ${describeError(error)}`,
      );
    }
  }

  /**
   * Marca un comprobante como duplicado, rebotado o rechazado y deja el rastro.
   *
   * Un comprobante ya confirmado puede rebotar despues: en ese caso se retira la
   * confirmacion (y se libera la clave SPEI) y el servicio vuelve a figurar con
   * el cobro pendiente, para que el dinero que falta aparezca en vez de
   * esconderse. Un pago grupal ya aplicado lo anula el admin desde el detalle del
   * servicio grupal: el comprobante vuelve a aprobado y entonces se puede marcar.
   */
  async markReceipt(
    validationId: string,
    dto: MarkReceiptDto,
    actor: Usuarios,
  ): Promise<PaymentReceiptValidations> {
    let cambio = false;
    let servicioMarcado: Servicios | null = null;
    const marcado =
      await this.paymentReceiptValidationsRepository.manager.transaction(
        async (manager) => {
          const receipt = await manager
            .getRepository(PaymentReceiptValidations)
            .findOne({
              where: { id: validationId },
              lock: { mode: 'pessimistic_write' },
            });
          if (!receipt)
            throw new NotFoundException('Comprobante no encontrado');
          if (receipt.estado === 'PAGO_REGISTRADO') {
            throw new ConflictException(
              'Este pago ya se aplicó al servicio grupal; un administrador debe anular el pago desde el detalle del servicio grupal y luego marcar el comprobante',
            );
          }
          if (receipt.estado === 'DUPLICADO_POR_REVISAR') {
            throw new ConflictException(
              'Este comprobante es un posible duplicado; resuélvelo desde la alerta de duplicados',
            );
          }
          if (receipt.estado === dto.estado) return receipt;

          const service = receipt.servicioId
            ? await manager.getRepository(Servicios).findOne({
                where: { id: receipt.servicioId },
                relations: { empleada: true },
              })
            : null;
          if (service) this.assertActorCanManageService(service, actor);
          else await this.exigirAlcanceSinServicio(manager, receipt, actor);

          cambio = true;
          servicioMarcado = service;
          const estadoAnterior = receipt.estado ?? null;
          const estabaConfirmado = Boolean(receipt.pagoConfirmadoAt);
          receipt.estado = dto.estado;
          receipt.revisadoPorUserId = actor.id;
          receipt.revisadoAt = new Date();
          await manager.getRepository(PaymentReceiptValidations).save(receipt);
          if (estabaConfirmado) {
            // Se retira la confirmacion y se libera la clave SPEI: el pago no
            // entro, y el indice unico de claves confirmadas no debe seguir
            // bloqueando un pago bueno con esa clave. save ignora los
            // undefined, por eso va como UPDATE explicito a NULL.
            await manager
              .createQueryBuilder()
              .update(PaymentReceiptValidations)
              .set({
                pagoConfirmadoAt: () => 'NULL',
                pagoConfirmadoPorUserId: () => 'NULL',
                pagoConfirmacionFuente: () => 'NULL',
                idSpei: () => 'NULL',
              })
              .where('id = :id', { id: receipt.id })
              .execute();
          }

          if (estabaConfirmado && service && service.serviceType !== 'grupal') {
            if (receipt.tipoCobro === 'reserva') {
              service.comprobantePendiente = true;
            } else if (receipt.tipoCobro === 'final') {
              service.cobroFinalPendiente = true;
            }
            await manager.getRepository(Servicios).save(service);
          }

          await manager.getRepository(PaymentReceiptEvent).save({
            receiptId: receipt.id,
            servicioId: receipt.servicioId ?? null,
            estadoAnterior,
            estadoNuevo: dto.estado,
            nota: dto.nota?.trim() || null,
            usuarioId: actor.id,
          });
          return receipt;
        },
      );
    if (cambio) {
      await this.avisarTransferenciaMarcada(
        marcado.id,
        dto.estado,
        servicioMarcado,
        actor,
      );
    }
    return marcado;
  }

  /**
   * Un comprobante sin servicio sigue siendo de alguien: del jefe que lo tiene
   * asignado o de los jefes de la modelo del chat donde llego.
   */
  private async exigirAlcanceSinServicio(
    manager: EntityManager,
    receipt: PaymentReceiptValidations,
    actor: Usuarios,
  ): Promise<void> {
    if (actor.rol === 'admin') return;
    if (actor.rol === 'jefe') {
      if (receipt.jefeId === actor.id) return;
      const filas: unknown[] = await manager.query(
        `SELECT 1
           FROM messages m
           JOIN conversations c ON c.id = m.conversation_id
           JOIN empleadas e ON e.id = c.employee_id
          WHERE m.receipt_validation_id = $1
            AND (e.jefe_id = $2 OR e.jefe_secundario_id = $2)
          LIMIT 1`,
        [receipt.id, actor.id],
      );
      if (filas.length) return;
    }
    throw new ConflictException('No puedes gestionar este comprobante');
  }

  /**
   * Le dice al cliente que paso con su transferencia y, si lo marco otra
   * persona, tambien al jefe del servicio. La nota interna no viaja al cliente.
   * Nunca lanza: la marca ya esta guardada.
   */
  private async avisarTransferenciaMarcada(
    validationId: string,
    estado: MarkReceiptDto['estado'],
    servicio: Servicios | null,
    actor: Usuarios,
  ): Promise<void> {
    if (servicio?.jefeId && servicio.jefeId !== actor.id) {
      await this.avisar(servicio.jefeId, {
        titulo: `Transferencia ${estado.toLowerCase()}`,
        cuerpo: 'Un comprobante de tu servicio quedó marcado; revisa el cobro.',
        url: '/jefe',
        relatedEntityId: servicio.id,
        dedupeKey: `comprobante-${validationId}-${estado}`,
      });
    }
    if (!this.conversationNotifier) return;
    try {
      const filas: Array<{ conversation_id: string }> =
        await this.paymentReceiptValidationsRepository.manager.query(
          `SELECT conversation_id FROM messages
            WHERE receipt_validation_id = $1 LIMIT 1`,
          [validationId],
        );
      if (!filas[0]) return;
      await this.conversationNotifier.escribir({
        conversationId: filas[0].conversation_id,
        sender: 'sistema',
        texto: avisoDeTransferenciaMarcada(
          estado,
          !servicio || servicioEsperaComprobante(servicio),
        ),
      });
    } catch (error) {
      this.logger.error(
        `No se pudo avisar al cliente del comprobante ${validationId}: ${describeError(error)}`,
      );
    }
  }

  /**
   * Resumen para el control de transferencias del admin: cuantos comprobantes
   * hay por estado, cuales estan marcados o por revisar, y los ultimos cambios.
   * Las fechas acotan por la de creacion del comprobante.
   */
  async receiptsControl(rango: { from?: string; to?: string }): Promise<{
    porEstado: Array<{ estado: string; cantidad: number; monto: number }>;
    marcados: Array<{
      id: string;
      servicioId: string | null;
      estado: string;
      monto: number | null;
      montoEsperado: number | null;
      cliente: string | null;
      idSpei: string | null;
      creadoAt: string;
      actualizadoAt: string;
    }>;
    eventos: Array<{
      id: string;
      receiptId: string;
      servicioId: string | null;
      estadoAnterior: string | null;
      estadoNuevo: string;
      nota: string | null;
      usuario: string | null;
      creadoAt: string;
    }>;
  }> {
    const desde = rango.from ? inicioDelDia(rango.from) : null;
    const hasta = rango.to ? finDelDia(rango.to) : null;
    if (
      (desde && Number.isNaN(desde.getTime())) ||
      (hasta && Number.isNaN(hasta.getTime()))
    ) {
      throw new BadRequestException('Rango de fechas inválido');
    }
    const manager = this.paymentReceiptValidationsRepository.manager;
    const filtro = `($1::timestamptz IS NULL OR v.created_at >= $1)
      AND ($2::timestamptz IS NULL OR v.created_at <= $2)`;
    const parametros = [desde, hasta];

    const [porEstado, marcados, eventos] = await Promise.all([
      manager.query(
        `SELECT CASE
                  WHEN v.estado = 'PAGO_REGISTRADO'
                    OR (v.estado = 'APROBADO' AND v.pago_confirmado_at IS NOT NULL)
                  THEN 'CONFIRMADO'
                  ELSE COALESCE(v.estado, 'SIN_ESTADO')
                END AS estado,
                COUNT(*)::int AS cantidad,
                COALESCE(SUM(v.monto), 0)::float AS monto
           FROM payment_receipt_validations v
          WHERE ${filtro}
          GROUP BY 1
          ORDER BY 2 DESC`,
        parametros,
      ),
      manager.query(
        `SELECT v.id, v.servicio_id AS "servicioId", v.estado,
                v.monto::float AS monto, v.monto_esperado::float AS "montoEsperado",
                v.cliente_nombre AS cliente, v.id_spei AS "idSpei",
                v.created_at AS "creadoAt", v.updated_at AS "actualizadoAt"
           FROM payment_receipt_validations v
          WHERE ${filtro}
            AND v.estado IN ('DUPLICADO','DUPLICADO_POR_REVISAR','REBOTADO',
                             'RECHAZADO','PENDIENTE_REVISION',
                             'CUENTA_NO_AUTORIZADA')
          ORDER BY v.updated_at DESC
          LIMIT 100`,
        parametros,
      ),
      manager.query(
        `SELECT e.id, e.receipt_id AS "receiptId", e.servicio_id AS "servicioId",
                e.estado_anterior AS "estadoAnterior", e.estado_nuevo AS "estadoNuevo",
                e.nota, COALESCE(u.nombre, u.email) AS usuario,
                e.created_at AS "creadoAt"
           FROM payment_receipt_events e
           LEFT JOIN usuarios u ON u.id = e.usuario_id
          WHERE ($1::timestamptz IS NULL OR e.created_at >= $1)
            AND ($2::timestamptz IS NULL OR e.created_at <= $2)
          ORDER BY e.created_at DESC
          LIMIT 100`,
        parametros,
      ),
    ]);
    return { porEstado, marcados, eventos };
  }

  /**
   * El operador consultó un CEP en Banxico y contrastó sus datos. La IA solo
   * lee la foto: nunca debe quitar por sí misma las marcas de cobro pendiente.
   */
  async confirmReceiptWithCep(
    validationId: string,
    dto: ConfirmReceiptCepDto,
    actor: Usuarios,
  ): Promise<PaymentReceiptValidations> {
    const key = dto.claveRastreo?.trim().toUpperCase() || null;
    const reference = dto.numeroReferencia?.trim() || null;
    const folio = dto.folio?.trim() || null;
    // Sin clave ni referencia solo queda el abono visto en el mismo banco.
    const porBanco = !key && !reference && Boolean(folio);
    const originBank = dto.bancoOrigen.trim();
    const date = new Date(`${dto.fechaTransferencia}T12:00:00Z`);
    if (
      (!key && !reference && !folio) ||
      !originBank ||
      Number.isNaN(date.getTime()) ||
      date.toISOString().slice(0, 10) !== dto.fechaTransferencia
    ) {
      throw new BadRequestException('Datos del CEP incompletos o inválidos');
    }

    try {
      const confirmed =
        await this.paymentReceiptValidationsRepository.manager.transaction(
          async (manager) => {
            const receipt = await manager
              .getRepository(PaymentReceiptValidations)
              .findOne({
                where: { id: validationId },
                lock: { mode: 'pessimistic_write' },
              });
            if (!receipt)
              throw new NotFoundException('Comprobante no encontrado');
            if (!receipt.servicioId)
              throw new ConflictException(
                'El comprobante aún no está vinculado a un servicio',
              );
            if (receipt.pagoConfirmadoAt)
              throw new ConflictException('Este pago ya fue confirmado');
            // La IA solo lee la foto: lo que ella rechazo lo puede dar por
            // bueno una persona con el CEP. Lo que rechazo una persona, no.
            const rechazadoPorLaIa =
              ['RECHAZADO', 'DUPLICADO'].includes(receipt.estado ?? '') &&
              !receipt.revisadoPorUserId;
            if (
              !rechazadoPorLaIa &&
              !['APROBADO', 'PENDIENTE_REVISION'].includes(receipt.estado ?? '')
            )
              throw new ConflictException(
                'La foto debe terminar su revisión antes de confirmar el CEP',
              );

            const service = await manager.getRepository(Servicios).findOne({
              where: { id: receipt.servicioId },
              relations: { empleada: true },
            });
            if (!service || service.estado === 'cancelado')
              throw new ConflictException(
                'El servicio no admite confirmación de pago',
              );
            this.assertActorCanManageService(service, actor);
            // Confirmar el CEP de un grupo es el paso previo a cobrarlo.
            if (
              service.serviceType === 'grupal' &&
              ubicacionVetadaPorAprobar(service)
            )
              throw new ConflictException(UBICACION_POR_APROBAR_BLOQUEA_PAGOS);
            if (
              service.metodoPago !== 'transferencia' &&
              service.metodoPago !== 'mixto'
            )
              throw new ConflictException('El servicio no usa transferencia');

            const account = await manager
              .getRepository(AuthorizedBankAccounts)
              .findOneBy({
                id: dto.cuentaDestinoId,
                activa: true,
              });
            if (
              !account ||
              (!account.clabe && !account.cuenta) ||
              // Una cuenta de prueba no cobra servicios reales, ni al reves.
              Boolean(account.soloPruebas) !==
                Boolean(service.empleada?.esPrueba)
            )
              throw new BadRequestException(
                'Cuenta beneficiaria no autorizada',
              );
            let expected =
              Number(receipt.montoEsperado ?? 0) ||
              montoPorTransferencia(service, receipt.tipoCobro ?? 'reserva');
            // Mixto que nacio sin parte pactada: la fija quien comprobo el CEP.
            let fijaLaParte = false;
            if (!expected && service.metodoPago === 'mixto') {
              if (toCents(dto.monto) > toCents(service.totalFinal))
                throw new BadRequestException(
                  'La parte por transferencia no puede superar el total del servicio',
                );
              expected = dto.monto;
              fijaLaParte = true;
            }
            if (!expected || expected <= 0)
              throw new ConflictException(
                'El comprobante no tiene un monto esperado; requiere revisión administrativa',
              );
            // Pagar de mas no bloquea: el excedente queda anotado.
            if (toCents(dto.monto) < toCents(expected))
              throw new BadRequestException(
                `El monto del CEP debe cubrir al menos $${expected.toFixed(2)}`,
              );
            const excedente = fromCents(toCents(dto.monto) - toCents(expected));

            if (porBanco) {
              if (!mismoBanco(originBank, account.banco))
                throw new BadRequestException(
                  'El folio solo vale entre cuentas del mismo banco; pide la clave de rastreo o la referencia',
                );
              const repetidos: unknown[] = await manager.query(
                `SELECT 1 FROM payment_receipt_validations
                  WHERE id <> $1
                    AND pago_confirmado_at IS NOT NULL
                    AND pago_confirmacion_fuente = 'banco'
                    AND folio = $2
                  LIMIT 1`,
                [receipt.id, folio],
              );
              if (repetidos.length > 0)
                throw new ConflictException('Ese folio ya confirmó otro pago');
              receipt.folio = folio!;
              // La referencia leida por la IA no se comprobo.
              receipt.referencia = null;
            }
            if (reference) {
              // Con clave solo se compara contra lo confirmado sin ella: dos
              // transferencias distintas pueden repetir referencia, y para
              // distinguirlas esta la clave.
              const repetidas: unknown[] = await manager.query(
                `SELECT 1 FROM payment_receipt_validations
                  WHERE id <> $1
                    AND pago_confirmado_at IS NOT NULL
                    AND referencia = $2
                    AND fecha_transferencia = $3
                    AND UPPER(banco_origen) = UPPER($4)
                    AND monto = $5
                    AND COALESCE(clabe, cuenta_destino, '') = $6
                    AND ($7::boolean IS FALSE OR id_spei IS NULL)
                  LIMIT 1`,
                [
                  receipt.id,
                  reference,
                  dto.fechaTransferencia,
                  originBank,
                  dto.monto,
                  account.clabe ?? account.cuenta ?? '',
                  Boolean(key),
                ],
              );
              if (repetidas.length > 0)
                throw new ConflictException(
                  'Ya hay un pago confirmado con esa referencia, fecha, banco y monto; si es otra transferencia, usa la clave de rastreo',
                );
              receipt.referencia = reference;
            }

            // La misma acción humana resuelve la revisión de imagen pendiente;
            // no puede quedar un botón de rechazo activo tras confirmar el pago.
            const estadoAnterior = receipt.estado ?? null;
            receipt.estado = 'APROBADO';
            receipt.montoEsperado = expected;
            // Sin clave comprobada no se conserva la que leyo la IA.
            receipt.idSpei = key;
            receipt.fechaTransferencia = dto.fechaTransferencia;
            receipt.bancoOrigen = originBank;
            receipt.bancoDestino = account.banco;
            receipt.cuentaDestino = account.cuenta;
            receipt.clabe = account.clabe;
            receipt.monto = dto.monto;
            receipt.pagoConfirmadoAt = new Date();
            receipt.pagoConfirmadoPorUserId = actor.id;
            receipt.pagoConfirmacionFuente = porBanco ? 'banco' : 'cep';
            await manager
              .getRepository(PaymentReceiptValidations)
              .save(receipt);
            await manager.getRepository(PaymentReceiptEvent).save({
              receiptId: receipt.id,
              servicioId: receipt.servicioId ?? null,
              estadoAnterior,
              estadoNuevo: 'APROBADO',
              nota:
                (porBanco
                  ? `Abono visto en el banco, folio ${folio}`
                  : `Pago confirmado con CEP, ${key ? `clave ${key}` : `referencia ${reference}`}`) +
                (excedente > 0
                  ? `. Excedente de $${excedente.toFixed(2)}`
                  : '') +
                (fijaLaParte ? '. Parte por transferencia fijada aquí' : ''),
              usuarioId: actor.id,
            });

            if (fijaLaParte) {
              service.montoTransferenciaPactado = expected;
              await manager.getRepository(Servicios).save(service);
            }
            if (service.serviceType !== 'grupal') {
              if (
                receipt.tipoCobro === 'reserva' &&
                service.comprobantePendiente
              ) {
                service.comprobantePendiente = false;
                await manager.getRepository(Servicios).save(service);
              } else if (
                receipt.tipoCobro === 'final' &&
                service.cobroFinalPendiente
              ) {
                service.cobroFinalPendiente = false;
                await manager.getRepository(Servicios).save(service);
              }
            }
            return receipt;
          },
        );
      // Con el cobro final saldado, la liquidacion ya puede cerrarse.
      if (confirmed.tipoCobro === 'final' && confirmed.servicioId) {
        await this.cerrarLiquidacionSiProcede(confirmed.servicioId).catch(
          (error: unknown) =>
            this.logger.error(
              `No se pudo cerrar la liquidacion del servicio ${confirmed.servicioId}: ${describeError(error)}`,
            ),
        );
      }
      return confirmed;
    } catch (error: unknown) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === '23505'
      ) {
        await this.registrarDuplicadoDetectado(
          validationId,
          key
            ? `La clave ${key}`
            : reference
              ? `La referencia ${reference}`
              : `El folio ${folio}`,
          actor,
        );
        throw new ConflictException(
          key
            ? 'Esta clave SPEI ya confirmó otro pago'
            : reference
              ? 'Esa referencia ya confirmó otro pago'
              : 'Ese folio ya confirmó otro pago',
        );
      }
      throw error;
    }
  }

  async createBankAccount(
    dto: SaveBankAccountDto,
  ): Promise<AuthorizedBankAccounts> {
    return this.bankAccountsRepository.save(
      this.bankAccountsRepository.create({
        ...dto,
        cuenta: dto.cuenta?.trim() || undefined,
        clabe: dto.clabe?.trim() || undefined,
        ultimos4: dto.ultimos4?.trim() || undefined,
        alias: dto.alias?.trim() || undefined,
        activa: dto.activa ?? true,
      }),
    );
  }

  async updateBankAccount(
    id: string,
    dto: SaveBankAccountDto,
  ): Promise<AuthorizedBankAccounts> {
    const account = await this.bankAccountsRepository.findOneBy({ id });
    if (!account) throw new NotFoundException('Cuenta bancaria no encontrada');
    Object.assign(account, {
      ...dto,
      cuenta: dto.cuenta?.trim() || null,
      clabe: dto.clabe?.trim() || null,
      ultimos4: dto.ultimos4?.trim() || null,
      alias: dto.alias?.trim() || null,
    });
    return this.bankAccountsRepository.save(account);
  }

  async removeBankAccount(id: string): Promise<{ deleted: boolean }> {
    const result = await this.bankAccountsRepository.delete(id);
    if (!result.affected)
      throw new NotFoundException('Cuenta bancaria no encontrada');
    return { deleted: true };
  }

  async bankTransferDetails(soloPruebas = false): Promise<string> {
    const accounts = (
      await this.bankAccountsRepository.find({
        where: { activa: true, soloPruebas },
        order: { banco: 'ASC', titular: 'ASC' },
      })
    ).filter((account) => account.cuenta || account.clabe);
    if (!accounts.length) {
      if (soloPruebas) return 'No hay ninguna cuenta de prueba activa.';
      return (
        this.configService.get<string>('BANK_ACCOUNT_DETAILS') ||
        'Consulta con el equipo los datos bancarios autorizados.'
      );
    }
    return accounts
      .map((account, index) => {
        const details = [
          `${index + 1}. ${account.banco}`,
          `Titular: ${account.titular}`,
          account.cuenta ? `Cuenta/tarjeta: ${account.cuenta}` : null,
          account.clabe ? `CLABE: ${account.clabe}` : null,
        ].filter(Boolean);
        return details.join('\n');
      })
      .join('\n\n');
  }

  private assertActorCanManageService(
    service: Servicios,
    actor: Usuarios,
  ): void {
    if (actor.rol === 'admin') return;
    if (
      actor.rol !== 'jefe' ||
      (service.jefeId !== actor.id &&
        service.empleada?.jefeId !== actor.id &&
        service.empleada?.jefeSecundarioId !== actor.id)
    ) {
      throw new ConflictException('No puedes gestionar este servicio');
    }
  }

  private async assertUserCanManageService(
    service: Servicios,
    actorUserId: string,
  ): Promise<void> {
    const actor = await this.usuariosRepository.findOneBy({ id: actorUserId });
    if (!actor) throw new ConflictException('Usuario no autorizado');
    this.assertActorCanManageService(service, actor);
  }

  async updateForActor(
    id: string,
    updateData: UpdateServiceDto,
    actor: Usuarios,
  ): Promise<Servicios> {
    const service = await this.findOne(id);
    this.assertActorCanManageService(service, actor);

    if (actor.rol === 'jefe' && service.estado !== 'pendiente') {
      throw new ConflictException(
        'Solo puedes modificar los datos de un servicio mientras esté en estado pendiente (antes de aceptarlo o rechazarlo).',
      );
    }

    return this.update(id, updateData);
  }

  async update(id: string, updateData: UpdateServiceDto): Promise<Servicios> {
    await this.serviciosRepository.update(id, updateData);
    const service = await this.findOne(id);
    if (updateData.duracionPactadaHoras !== undefined) {
      await this.recalculateScheduledSuccessor(id);
    }
    if (service.estado === 'finalizado') {
      await this.liquidationSync.syncOfficeRecord(id);
    }
    return service;
  }

  /**
   * Estados en los que una cita todavia se puede mover o cambiar de sitio.
   *
   * En curso ya no: la modelo va camino del lugar o esta alli, y cambiarle el
   * destino desde una pantalla no la mueve a ella. Eso se resuelve hablando.
   */
  private static readonly ESTADOS_EDITABLES = ['pendiente', 'agendado'];

  private assertServicioEditable(service: Servicios, accion: string): void {
    if (!ServicesService.ESTADOS_EDITABLES.includes(service.estado)) {
      throw new ConflictException(
        `Solo se puede ${accion} un servicio que no ha empezado. Este está en estado "${service.estado}".`,
      );
    }
  }

  /**
   * Mueve una cita a otra fecha y hora.
   *
   * Hasta ahora la unica forma de corregir una hora mal tomada era cancelar el
   * servicio y rehacerlo, que pierde el hilo con el cliente y el historial.
   *
   * Tres cosas que no son obvias y que hay que hacer aqui:
   *
   * - `horaInicioEstimada` se mantiene en paralelo a `fechaProgramada`, que es
   *   de donde cuelgan el calculo de solapes y la estimacion de fin.
   * - `notificacionPreviaEnviada` vuelve a `false`: el recordatorio de 45
   *   minutos se manda una sola vez y, si ya habia salido con la hora vieja,
   *   sin reiniciarlo nadie volveria a avisar de la nueva.
   * - Un servicio inmediato pasa a programado. Es el caso del alta rapida del
   *   jefe, que nace con una hora de marcador y se corrige despues.
   */
  async reprogramar(
    id: string,
    nuevaFecha: Date,
    actor: Usuarios,
    avisarCliente: boolean,
  ): Promise<Servicios> {
    const service = await this.findOne(id);
    this.assertActorCanManageService(service, actor);
    this.assertServicioEditable(service, 'reprogramar');

    if (nuevaFecha.getTime() <= Date.now()) {
      throw new BadRequestException(
        'La nueva fecha de la cita tiene que estar en el futuro.',
      );
    }

    const duracionHoras = Number(service.duracionPactadaHoras) || 1;
    await this.assertSinChoqueDeHorario(
      this.serviciosRepository.manager,
      service.empleadaId,
      nuevaFecha,
      duracionHoras,
      service.id,
    );

    const fechaAnterior = service.fechaProgramada
      ? new Date(service.fechaProgramada)
      : null;

    await this.serviciosRepository.update(id, {
      fechaProgramada: nuevaFecha,
      horaInicioEstimada: nuevaFecha,
      tipoAgenda: 'programado',
      notificacionPreviaEnviada: false,
    });

    const actualizado = await this.findOne(id);

    this.realtimeEventsService.emitToBoss(actualizado.jefeId, {
      type: 'service_rescheduled',
      data: {
        serviceId: actualizado.id,
        fechaAnterior: fechaAnterior?.toISOString() ?? null,
        fechaProgramada: nuevaFecha.toISOString(),
      },
    });

    await this.avisarDeLaReprogramacion(
      actualizado,
      fechaAnterior,
      avisarCliente,
    );

    return actualizado;
  }

  /**
   * Cuenta el cambio de hora a quien tiene que presentarse a ella.
   *
   * Ningun aviso puede tumbar la reprogramacion: el cambio ya esta guardado, y
   * que un aviso falle no lo deshace. Por eso cada uno va en su propio `try`.
   */
  private async avisarDeLaReprogramacion(
    service: Servicios,
    fechaAnterior: Date | null,
    avisarCliente: boolean,
  ): Promise<void> {
    const formato: Intl.DateTimeFormatOptions = {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: APP_TIME_ZONE,
    };
    const nueva = new Date(service.fechaProgramada!).toLocaleString(
      APP_LOCALE,
      formato,
    );
    const anterior = fechaAnterior
      ? fechaAnterior.toLocaleString(APP_LOCALE, formato)
      : null;

    if (service.empleada?.usuarioId) {
      try {
        await this.notificationsService.notificar(service.empleada.usuarioId, {
          titulo: 'Te cambiaron la hora de una cita',
          cuerpo: anterior
            ? `Antes ${anterior}. Ahora ${nueva}.`
            : `Queda para ${nueva}.`,
          url: '/empleada/portal',
          tag: `reprogramada-${service.id}`,
          requireInteraction: true,
        });
      } catch (error) {
        this.logger.error(
          'No se pudo avisar a la modelo de la reprogramación:',
          error,
        );
      }
    }

    if (!avisarCliente) return;

    /*
     * El texto es fijo a proposito. Es un dato que el cliente tiene que leer
     * bien para presentarse a la hora correcta, y no puede quedar sujeto a que
     * el modelo de IA conteste, ni a como decida redactarlo.
     */
    const nombre = service.empleada?.nombreArtistico ?? 'tu cita';
    const texto = `Amor, te confirmo el cambio de horario: nuestra cita con ${nombre} queda para el ${nueva}. Cualquier cosa me dices por aquí.`;

    await this.avisarClienteWeb(service, texto);
  }

  /**
   * Cambia el lugar de un servicio, sea a un motel registrado o a una direccion.
   *
   * Las coordenadas son lo que de verdad importa: de ellas cuelgan el chofer
   * mas cercano, el enlace de Uber y el cobro del transporte. Por eso no basta
   * con editar el texto de las notas, que es lo unico que se podia hacer antes:
   * el servicio seguia apuntando al punto viejo y el chofer salia hacia alli.
   *
   * El cargo por transporte se recalcula con la misma regla que al reservar:
   * un lugar de la lista lleva su propio cargo (0 si es de los locales); una
   * direccion del cliente lleva la tarifa configurada.
   */
  async cambiarUbicacion(
    id: string,
    destino: ChangeServiceLocationDto,
    actor: Usuarios,
  ): Promise<Servicios> {
    const service = await this.findOne(id);
    this.assertActorCanManageService(service, actor);
    this.assertServicioEditable(service, 'cambiar la ubicación de');

    const porDireccion =
      destino.latitud !== undefined && destino.longitud !== undefined;

    if (destino.presetLocationId && porDireccion) {
      throw new BadRequestException(
        'Elige un lugar registrado o una dirección, no las dos cosas.',
      );
    }
    if (!destino.presetLocationId && !porDireccion) {
      throw new BadRequestException(
        'Falta el destino: un lugar registrado o unas coordenadas.',
      );
    }

    let cambios: Partial<Servicios>;

    if (destino.presetLocationId) {
      // 400 claro si el lugar no existe, esta inactivo o esta vetado.
      const lugar = await this.transportOperations.lugarElegible(
        destino.presetLocationId,
      );

      cambios = {
        ubicacionClienteLat: Number(lugar.latitude),
        ubicacionClienteLng: Number(lugar.longitude),
        presetLocationId: lugar.id,
        locationNameSnapshot: lugar.name,
        locationAddressSnapshot: lugar.address,
        customerTransportCharge: Number(lugar.transportCharge ?? 0),
        ...camposDeCercania(null),
        ...SIN_APROBACION_DE_VETADO,
      };
    } else {
      const latitud = destino.latitud!;
      const longitud = destino.longitud!;
      await this.assertDentroDeCobertura(latitud, longitud);

      const cargo = await this.transportOperations
        .cargoDeTransporte(latitud, longitud)
        .catch(() => null);

      cambios = {
        ubicacionClienteLat: latitud,
        ubicacionClienteLng: longitud,
        presetLocationId: null,
        locationNameSnapshot: null,
        locationAddressSnapshot:
          destino.direccion?.trim() ||
          `${latitud.toFixed(5)}, ${longitud.toFixed(5)}`,
        customerTransportCharge:
          cargo?.precio ?? Number(service.customerTransportCharge ?? 0),
        ...camposDeCercania(cargo),
        // Un destino nuevo es otra ubicacion: la aprobacion de la anterior no
        // le vale. Si el servicio ya paso la aceptacion, quien lo cambia es un
        // jefe o admin que ve el aviso y decide: no queda nada por aprobar.
        ...(cargo?.cercaDeVetado && service.estado !== 'pendiente'
          ? {
              cercaDeVetadoAprobadoAt: new Date(),
              cercaDeVetadoAprobadoPor: actor.id,
            }
          : SIN_APROBACION_DE_VETADO),
      };
    }

    await this.serviciosRepository.update(
      id,
      cambios as QueryDeepPartialEntity<Servicios>,
    );
    const actualizado = await this.findOne(id);

    this.realtimeEventsService.emitToBoss(actualizado.jefeId, {
      type: 'service_location_changed',
      data: {
        serviceId: actualizado.id,
        latitud: Number(actualizado.ubicacionClienteLat),
        longitud: Number(actualizado.ubicacionClienteLng),
        nombre:
          actualizado.locationNameSnapshot ??
          actualizado.locationAddressSnapshot,
      },
    });

    if (actualizado.empleada?.usuarioId) {
      try {
        await this.notificationsService.notificar(
          actualizado.empleada.usuarioId,
          {
            titulo: 'Cambio de lugar en una cita',
            cuerpo:
              actualizado.locationNameSnapshot ??
              actualizado.locationAddressSnapshot ??
              'Revisa tu portal para ver el nuevo punto.',
            url: '/empleada/portal',
            tag: `ubicacion-${actualizado.id}`,
            requireInteraction: true,
          },
        );
      } catch (error) {
        this.logger.error(
          'No se pudo avisar a la modelo del cambio de ubicación:',
          error,
        );
      }
    }

    return actualizado;
  }

  /**
   * Rechaza una direccion que cae fuera del area que se atiende.
   *
   * Es la misma comprobacion que se le hace al pin del cliente en el chat, y
   * por el mismo motivo: fuera de esa zona no hay a quien mandar. Si el area no
   * se puede leer se deja pasar, igual que alli: un corte de base no puede
   * bloquear la operacion.
   */
  private async assertDentroDeCobertura(
    latitud: number,
    longitud: number,
  ): Promise<void> {
    let area: Awaited<ReturnType<TransportOperationsService['coverageArea']>> =
      null;
    try {
      area = await this.transportOperations.coverageArea();
    } catch (error) {
      this.logger.error(
        'No se pudo leer el área de cobertura; se acepta la dirección sin comprobarla:',
        error,
      );
      return;
    }
    if (!area) return;

    const distanciaKm = kilometrosEntre(
      area.centroLat,
      area.centroLng,
      latitud,
      longitud,
    );
    if (distanciaKm <= area.radioKm) return;

    throw new BadRequestException(
      `Esa dirección queda a ${distanciaKm.toFixed(0)} km del centro de ${area.ciudad}, fuera del área que se atiende (${area.radioKm} km). Si de verdad quieres cubrirla, amplía el área de cobertura en Transporte.`,
    );
  }

  /**
   * Borra un servicio que nunca llego a existir de verdad.
   *
   * Es la unica operacion del sistema que destruye historial en vez de
   * marcarlo, y hasta ahora no miraba nada: un `remove()` directo sobre
   * cualquier servicio, en cualquier estado. Borrar uno finalizado se lleva por
   * delante la liquidacion de la que forma parte, y sin dejar rastro de que
   * falta algo.
   *
   * Por eso solo se admite sobre lo que todavia no ha ocurrido. Lo que ya paso
   * se cancela, que deja el motivo, el autor y el momento; el estado
   * `cancelado` existe justamente para eso.
   */
  async remove(id: string): Promise<{ deleted: boolean }> {
    const servicio = await this.findOne(id);

    if (!['pendiente', 'agendado'].includes(servicio.estado)) {
      throw new ConflictException(
        'Solo se puede borrar un servicio que no ha empezado. Cancélalo en su lugar: así queda el motivo y quién lo hizo.',
      );
    }

    const tieneViajes = await this.viajesRepository.exists({
      where: { servicioId: id },
    });
    if (tieneViajes) {
      throw new ConflictException(
        'Este servicio ya tiene transporte asignado. Cancélalo en su lugar.',
      );
    }

    await this.serviciosRepository.remove(servicio);
    return { deleted: true };
  }

  /**
   * Devuelve la disponibilidad a los choferes de unos viajes que se cancelan.
   *
   * Al aceptar una oferta el chofer queda marcado como ocupado, y solo se le
   * devuelve al terminar el viaje o al rechazarlo. Cancelar el servicio no
   * pasaba por ninguno de los dos: el chofer recibia un aviso que decia "quedas
   * libre" mientras la base seguia diciendo lo contrario, y desde ese momento el
   * reparto dejaba de contarlo. El sintoma era siempre "no hay choferes
   * disponibles" con la ficha del chofer mostrandolo activo y en jornada.
   *
   * Solo se libera a quien no tenga ya otro viaje abierto: un chofer puede
   * arrastrar dos servicios y cancelar uno no lo saca del otro. Se llama
   * despues de dejar los viajes en `cancelado`, para que esta consulta los vea
   * cerrados.
   */
  async liberarChoferesDe(viajes: Viajes[]): Promise<void> {
    const ids = [
      ...new Set(
        viajes
          .map((viaje) => viaje.choferId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    if (ids.length === 0) return;

    const abiertos = await this.viajesRepository.find({
      where: {
        choferId: In(ids),
        estado: Not(In(['finalizado', 'cancelado', 'rechazado'])),
      },
      select: { id: true, choferId: true },
    });
    const siguenOcupados = new Set(abiertos.map((viaje) => viaje.choferId));

    /* Se les quita el viaje de la pantalla, queden libres despues o no. */
    for (const id of ids) {
      this.realtimeEventsService.emitToDriver(id, {
        type: 'trip_cancelled',
        data: { tripIds: viajes.map((viaje) => viaje.id) },
      });
    }

    const libres = ids.filter((id) => !siguenOcupados.has(id));
    if (libres.length === 0) return;

    await this.choferesRepository.update(
      { id: In(libres) },
      { disponible: true },
    );
  }

  async cancel(
    id: string,
    actor: Usuarios,
    dto: CancelServiceDto,
  ): Promise<{ cancelled: boolean }> {
    const service = await this.findOne(id);
    this.assertActorCanManageService(service, actor);
    if (service.serviceType === 'grupal') {
      throw new ConflictException(
        'Cancela los servicios grupales desde su organizador',
      );
    }
    if (service.estado === 'cancelado') return { cancelled: true };
    if (service.estado === 'finalizado') {
      throw new ConflictException(
        'No se puede cancelar un servicio finalizado',
      );
    }

    // Se guarda el estado previo: un servicio ya aceptado o en curso implica
    // avisarle al cliente, a la empleada y al chofer que ya estaban en camino.
    const estadoPrevio = service.estado;

    service.estado = 'cancelado';
    // Sin esto el servicio cancelado conservaba el estado operativo anterior
    // (por ejemplo `esperando_transporte_ida`) y las pantallas lo mostraban vivo.
    service.operationalState = 'cancelado';
    service.motivoCancelacion = dto.reason;
    service.notaCancelacion = dto.note?.trim() || null;
    service.canceladoPorUserId = actor.id;
    service.canceladoAt = new Date();

    const viajesActivos = (service.viajes ?? []).filter(
      (trip) => !['finalizado', 'cancelado', 'rechazado'].includes(trip.estado),
    );
    // Un Uber que ya estaba despachado se pago aunque el servicio no ocurriera.
    // No se puede saber desde aqui si el viaje llego a pedirse, asi que se deja
    // marcado para que la oficina cierre el costo en vez de perderlo.
    const uberPorCerrar = viajesActivos.filter(
      (trip) =>
        trip.proveedorTransporte === 'uber' &&
        !trip.fareConfirmedAt &&
        DISPATCHED_TRIP_STATES.includes(trip.estado),
    );
    // El servicio y sus viajes se cancelan juntos: con escrituras sueltas, un
    // fallo a medias dejaba el servicio cancelado con un viaje aun vivo que un
    // chofer podia aceptar.
    await this.serviciosRepository.manager.transaction(async (manager) => {
      await manager.save(Servicios, service);
      await manager.update(
        Viajes,
        {
          servicioId: id,
          estado: Not(In(['finalizado', 'cancelado', 'rechazado'])),
        },
        { estado: 'cancelado' },
      );
      if (uberPorCerrar.length > 0) {
        await manager.update(
          Viajes,
          { id: In(uberPorCerrar.map((trip) => trip.id)) },
          { canceladoConCosto: true },
        );
      }
    });
    await this.liberarChoferesDe(viajesActivos);

    const anotherActiveService = await this.serviciosRepository.exists({
      where: {
        id: Not(id),
        empleadaId: service.empleadaId,
        estado: In(['pendiente', 'agendado', 'en_curso']),
      },
    });
    if (service.empleadaId && !anotherActiveService) {
      await this.serviciosRepository.manager
        .getRepository(Empleadas)
        .update(service.empleadaId, { disponible: true });
    }
    // El gasto de transporte de un servicio cancelado tambien tiene que llegar
    // al corte, aunque no haya venta ni comision que repartir.
    await this.liquidationSync.syncCancelledRecord(service.id);

    await this.notifyServiceCancelled(service, estadoPrevio, viajesActivos);
    await this.reabrirChatTrasCancelar(
      service,
      dto.note?.trim() || String(dto.reason),
    );

    this.realtimeEventsService.emitToBoss(service.jefeId, {
      type: 'service_cancelled',
      data: { id: service.id },
    });
    return { cancelled: true };
  }

  /**
   * Avisos de una cancelacion manual.
   *
   * Antes la cancelacion solo cambiaba estados en la base: el cliente se
   * quedaba esperando a alguien que ya no iba a llegar y el chofer seguia
   * creyendo que tenia el viaje asignado. Ningun fallo de mensajeria debe
   * revertir la cancelacion, por eso cada envio va aislado.
   */
  private async notifyServiceCancelled(
    service: Servicios,
    estadoPrevio: string,
    viajesActivos: Viajes[],
  ): Promise<void> {
    /*
     * Nivel 1 para los dos: ella puede estar vestida o en camino, y el chofer
     * puede ir conduciendo hacia el punto de recogida. Enterarse tarde de una
     * cancelacion es de las cosas que mas molestan de este sistema.
     */
    await this.avisar(service.empleada?.usuarioId, {
      titulo: 'Servicio cancelado',
      cuerpo: 'Uno de tus servicios se canceló. Toca para verlo.',
      url: '/empleada/portal',
      tag: `cancelado-${service.id}`,
      requireInteraction: true,
    });
    /*
     * El chofer se busca por su id y no por la relacion: `findOne` carga los
     * viajes pero no su chofer, asi que leerlo de ahi habria dejado el aviso
     * mudo sin que nadie se enterara.
     */
    for (const viaje of viajesActivos) {
      if (!viaje.choferId) continue;
      const chofer = await this.choferesRepository.findOne({
        where: { id: viaje.choferId },
        select: { id: true, usuarioId: true },
      });
      await this.avisar(chofer?.usuarioId, {
        titulo: 'Viaje cancelado',
        cuerpo: 'Se canceló el servicio de uno de tus viajes.',
        url: '/chofer/portal',
        tag: `viaje-cancelado-${viaje.id}`,
        requireInteraction: true,
      });
    }

    const yaConfirmado =
      estadoPrevio === 'agendado' || estadoPrevio === 'en_curso';
    const respaldoCancelacion = yaConfirmado
      ? 'Qué pena contigo, al final no voy a poder ir, discúlpame de verdad'
      : 'Qué pena contigo, esta vez no voy a poder ir';
    const redactarCancelacion = unaVez(() =>
      this.aiMessageService.generate(
        'service_cancelled',
        { employeeName: service.empleada?.nombreArtistico },
        respaldoCancelacion,
      ),
    );

    await this.avisarClienteWeb(service, redactarCancelacion, {
      respaldo: respaldoCancelacion,
    });

    if (yaConfirmado && service.empleadaId) {
      try {
        /*
         * Nivel 1, y de los que mas urgen: si no se entera a tiempo sale de
         * casa hacia un servicio que ya no existe.
         */
        await this.avisar(service.empleada?.usuarioId, {
          titulo: 'Cancelaron el servicio',
          cuerpo: 'Ya no tienes que asistir. Toca para verlo.',
          url: '/empleada/portal',
          tag: `cancelado-${service.id}`,
          requireInteraction: true,
          relatedEntityId: service.id,
          dedupeKey: `employee:service_cancelled_confirmed:${service.id}`,
        });
      } catch (err) {
        this.logger.error(
          'Error al notificar a la empleada de la cancelación:',
          err,
        );
      }
    }

    const choferIds = [
      ...new Set(
        viajesActivos
          .map((trip) => trip.choferId)
          .filter((choferId): choferId is string => Boolean(choferId)),
      ),
    ];
    for (const choferId of choferIds) {
      try {
        const chofer = await this.choferesRepository.findOne({
          where: { id: choferId },
          select: { id: true, usuarioId: true },
        });
        // Mismo caso que la modelo: puede estar ya en camino a recogerla.
        await this.avisar(chofer?.usuarioId, {
          titulo: 'Cancelaron el viaje',
          cuerpo: 'El servicio se canceló. Toca para verlo.',
          url: '/chofer/portal',
          tag: `cancelado-${service.id}`,
          requireInteraction: true,
          relatedEntityId: service.id,
          dedupeKey: `driver:service_cancelled:${service.id}:${choferId}`,
        });
      } catch (err) {
        this.logger.error(
          'Error al notificar al chofer de la cancelación:',
          err,
        );
      }
    }
  }

  /**
   * El jefe asigna el servicio y abre la ventana de respuesta de la empleada.
   * No crea viajes ni marca el servicio en curso: esas dos cosas ocurren solo
   * después de que ella acepte desde su portal.
   */
  /**
   * La ubicacion junto a un lugar vetado no avanza sola: el jefe o admin tiene
   * que haber confirmado la advertencia. Devuelve los campos que dejan
   * constancia de quien la aprobo y cuando (vacios si no habia nada que
   * aprobar). Aprobar no toca el cargo: el servicio ya lleva la tarifa externa.
   */
  private aprobarUbicacionVetada(
    servicio: Servicios,
    actor: Pick<Usuarios, 'id'>,
    confirmada: boolean,
  ): Partial<Servicios> {
    if (!ubicacionVetadaPorAprobar(servicio)) return {};
    if (!confirmada) {
      throw new ConflictException(
        `La ubicación está cerca de un lugar vetado (${servicio.cercaDeVetadoNombre}, a ${servicio.cercaDeVetadoDistanciaM} m). ` +
          'Confirma la advertencia para aceptar el servicio o recházalo.',
      );
    }
    this.logger.warn(
      `Ubicación del servicio ${servicio.id} junto a ${servicio.cercaDeVetadoNombre} (vetado) aprobada por ${actor.id}.`,
    );
    return {
      cercaDeVetadoAprobadoAt: new Date(),
      cercaDeVetadoAprobadoPor: actor.id,
    };
  }

  async ofrecerAEmpleada(
    id: string,
    jefeId: string,
    tipoTransporte: 'chofer' | 'uber' = 'chofer',
    bossNotes?: string,
    habitacion?: string,
    rejectAlreadyOffered = false,
    confirmarUbicacionVetada = false,
  ): Promise<
    Servicios & {
      uberLink?: string;
      viajeId?: string;
      esperandoAlistado?: boolean;
    }
  > {
    const servicio = await this.serviciosRepository.findOne({
      where: { id },
      relations: { cliente: true, empleada: { usuario: true } },
    });
    if (!servicio) throw new NotFoundException('Servicio no encontrado');
    if (servicio.estado !== 'pendiente') {
      throw new ConflictException(
        'El servicio ya no está pendiente de asignación',
      );
    }
    if (servicio.serviceType === 'grupal') {
      throw new ConflictException(
        'Los servicios grupales se inician desde su organizador',
      );
    }

    const user = await this.usuariosRepository.findOne({
      where: { id: jefeId },
    });
    if (!user || (user.rol !== 'jefe' && user.rol !== 'admin')) {
      throw new ConflictException(
        'No tienes permisos para asignar este servicio',
      );
    }
    this.assertActorCanManageService(servicio, user);
    await this.disciplineService.assertOperationallyAllowed(
      'employee',
      servicio.empleadaId,
    );
    // Reservada en un grupo vivo: autorizarle un individual dejaba el grupo sin
    // poder iniciar (`start` respondia 409 "ya esta reservada").
    if (await this.reservadaEnGrupo(servicio.empleadaId)) {
      throw new ConflictException(
        'La modelo está reservada en un servicio grupal',
      );
    }
    if (servicio.clienteId) {
      await this.disciplineService.assertOperationallyAllowed(
        'client',
        servicio.clienteId,
      );
    }

    const aprobacionDeUbicacion = this.aprobarUbicacionVetada(
      servicio,
      user,
      confirmarUbicacionVetada,
    );

    const current = this.serviceOperations.currentState(servicio);
    if (current === 'esperando_aceptacion_empleada') {
      if (rejectAlreadyOffered) {
        throw new ConflictException(
          'El servicio ya fue enviado a la empleada y espera su respuesta',
        );
      }
      return servicio;
    }

    const actionsByState: Partial<
      Record<typeof current, ServiceOperationAction[]>
    > = {
      preparacion: ['preparar', 'asignar', 'solicitar_aceptacion_empleada'],
      preparado: ['asignar', 'solicitar_aceptacion_empleada'],
      asignado: ['solicitar_aceptacion_empleada'],
    };
    const actions = actionsByState[current];
    if (!actions) {
      throw new ConflictException(
        `El servicio no puede asignarse desde el estado operativo "${current}"`,
      );
    }

    const expiresAt = new Date(
      Date.now() +
        ServiceOperationsService.EMPLOYEE_ACCEPTANCE_MINUTES * 60_000,
    );
    const offered = await this.serviceOperations.transitionMany(
      servicio.id,
      actions,
      { userId: jefeId, type: user.rol },
      {
        eventTypes: actions.map((action) =>
          action === 'solicitar_aceptacion_empleada'
            ? 'EMPLOYEE_ACCEPTANCE_REQUESTED'
            : action.toUpperCase(),
        ),
        payload: { transportType: tipoTransporte },
        patch: {
          jefeId,
          notasJefe: bossNotes?.trim() || null,
          habitacion: habitacion?.trim() || null,
          transporteAgendado: null,
          employeeAcceptanceExpiresAt: expiresAt,
          employeeAcceptanceRemindedAt: null,
          employeeAcceptedAt: null,
          employeeAcceptanceEscalatedAt: null,
          ...aprobacionDeUbicacion,
        },
      },
    );

    this.realtimeEventsService.emitToBoss(jefeId, {
      type: 'service_waiting_employee_acceptance',
      data: { serviceId: servicio.id, expiresAt },
    });
    this.realtimeEventsService.emitToEmployee(servicio.empleadaId, {
      type: 'service_waiting_employee_acceptance',
      data: { serviceId: servicio.id, expiresAt },
    });
    await this.avisar(servicio.empleada?.usuarioId, {
      titulo: 'Tienes un servicio por aceptar',
      cuerpo: 'Revisa los datos y responde desde tu portal.',
      url: '/empleada/servicio',
      tag: `aceptacion-${servicio.id}`,
      requireInteraction: true,
      relatedEntityId: servicio.id,
      dedupeKey: `employee:service_waiting_employee_acceptance:${servicio.id}:event`,
    });

    return offered;
  }

  /** Aceptación de la empleada; recién entonces se activa transporte. */
  async acceptByEmployee(
    id: string,
    actorUserId: string,
  ): Promise<Servicios & { uberLink?: string; viajeId?: string }> {
    const servicio = await this.serviciosRepository.findOne({
      where: { id },
      relations: { empleada: { usuario: true } },
    });
    if (!servicio) throw new NotFoundException('Servicio no encontrado');
    if (servicio.empleada?.usuarioId !== actorUserId) {
      throw new ForbiddenException('Este servicio no es tuyo');
    }
    if (
      this.serviceOperations.currentState(servicio) !==
      'esperando_aceptacion_empleada'
    ) {
      throw new ConflictException('Este servicio ya no espera tu aceptación');
    }
    if (
      servicio.employeeAcceptanceRemindedAt &&
      servicio.employeeAcceptanceExpiresAt &&
      new Date(servicio.employeeAcceptanceExpiresAt).getTime() <= Date.now()
    ) {
      throw new ConflictException(
        'La ventana de aceptación venció; coordinación ya fue avisada',
      );
    }

    const activated = await this.aceptar(
      servicio.id,
      servicio.jefeId,
      servicio.transporteAgendado ?? 'chofer',
      servicio.notasJefe ?? undefined,
      servicio.habitacion ?? undefined,
      true,
    );
    const now = new Date();
    const actions: ServiceOperationAction[] = [
      'aceptar_empleada',
      'esperar_transporte_ida',
    ];
    const deferStartUntilEmployeeAction = activated.estado === 'en_curso';
    const accepted = await this.serviceOperations.transitionMany(
      servicio.id,
      actions,
      { userId: actorUserId, type: 'empleada' },
      {
        eventTypes: actions.map((action) =>
          action === 'aceptar_empleada'
            ? 'EMPLOYEE_ACCEPTED_SERVICE'
            : action.toUpperCase(),
        ),
        patch: {
          employeeAcceptedAt: now,
          employeeAcceptanceExpiresAt: null,
          // `aceptar` conserva efectos heredados necesarios (reserva de la
          // empleada y creación del viaje), pero el servicio no empieza hasta
          // que ella pulse INICIAR después de llegar. Mantener aquí
          // `en_curso` permitía finalizar o agregar extras antes de ese paso.
          ...(deferStartUntilEmployeeAction
            ? {
                estado: 'pendiente' as const,
                horaInicioServicio: null,
                horaInicioEstimada: null,
              }
            : {}),
        },
      },
    );

    this.realtimeEventsService.emitToBoss(servicio.jefeId, {
      type: 'employee_accepted_service',
      data: { serviceId: servicio.id, acceptedAt: now },
    });
    // `activated` fue leído antes de las transiciones operativas. Devolverlo
    // hacía que el portal recibiera todavía "esperando_aceptacion_empleada"
    // aunque la base ya estuviera esperando transporte.
    return Object.assign(accepted, {
      uberLink: activated.uberLink,
      viajeId: activated.viajeId,
    });
  }

  async rejectByEmployee(id: string, actorUserId: string): Promise<void> {
    const servicio = await this.serviciosRepository.findOne({
      where: { id },
      relations: { empleada: true },
    });
    if (!servicio) throw new NotFoundException('Servicio no encontrado');
    if (servicio.empleada?.usuarioId !== actorUserId) {
      throw new ForbiddenException('Este servicio no es tuyo');
    }
    await this.serviceOperations.transition(
      servicio.id,
      'rechazar_empleada',
      { userId: actorUserId, type: 'empleada' },
      {
        eventType: 'EMPLOYEE_REJECTED_SERVICE',
        patch: {
          estado: 'cancelado',
          motivoCancelacion: 'modelo_no_disponible',
          canceladoPorUserId: actorUserId,
          canceladoAt: new Date(),
          employeeAcceptanceExpiresAt: null,
        },
      },
    );
    this.realtimeEventsService.emitToBoss(servicio.jefeId, {
      type: 'employee_rejected_service',
      data: { serviceId: servicio.id },
    });
    await this.reabrirChatTrasCancelar(servicio, 'modelo_no_disponible');
  }

  async markTransportAssigned(
    serviceId: string,
    actorUserId?: string,
    actorType: 'system' | 'jefe' | 'empleada' | 'chofer' | 'admin' = 'system',
  ): Promise<void> {
    const service = await this.serviciosRepository.findOne({
      where: { id: serviceId },
    });
    if (!service) throw new NotFoundException('Servicio no encontrado');
    const state = this.serviceOperations.currentState(service);
    if (
      state === 'transporte_ida_asignado' ||
      state === 'transporte_regreso_asignado'
    ) {
      return;
    }
    const action =
      state === 'esperando_transporte_ida' || state === 'aceptado'
        ? 'asignar_transporte_ida'
        : state === 'preparando_regreso'
          ? 'asignar_transporte_regreso'
          : null;
    if (!action) return;
    await this.serviceOperations.transition(
      serviceId,
      action,
      { userId: actorUserId, type: actorType },
      { eventType: 'TRANSPORT_ASSIGNED' },
    );
  }

  async markEmployeeTripProgress(
    serviceId: string,
    tripType: 'ida' | 'regreso',
    progress: 'en_route' | 'arrived',
    actor: {
      userId?: string;
      type: 'system' | 'jefe' | 'empleada' | 'chofer' | 'admin';
    },
  ): Promise<void> {
    const service = await this.serviciosRepository.findOne({
      where: { id: serviceId },
    });
    if (!service) throw new NotFoundException('Servicio no encontrado');
    const state = this.serviceOperations.currentState(service);
    const resultado = resolverAvanceDeEmpleada({
      estado: state,
      tieneEstadoOperativo: Boolean(service.operationalState),
      tramo: tripType,
      avance: progress,
    });
    if (resultado === 'ya-registrado') return;

    if (progress === 'en_route') {
      await this.serviceOperations.transition(
        serviceId,
        tripType === 'regreso' ? 'empleada_regresa' : 'empleada_sale',
        actor,
        {
          eventType:
            tripType === 'regreso' ? 'EMPLOYEE_RETURNING' : 'EMPLOYEE_EN_ROUTE',
        },
      );
      return;
    }

    await this.serviceOperations.transition(
      serviceId,
      tripType === 'regreso' ? 'finalizar' : 'empleada_llega',
      actor,
      {
        eventType:
          tripType === 'regreso'
            ? 'SERVICE_FLOW_COMPLETED'
            : 'EMPLOYEE_ARRIVED',
      },
    );
  }

  async startByEmployee(
    serviceId: string,
    actorUserId: string,
  ): Promise<Servicios> {
    const service = await this.serviciosRepository.findOne({
      where: { id: serviceId },
      relations: { empleada: true },
    });
    if (!service) throw new NotFoundException('Servicio no encontrado');
    if (service.empleada?.usuarioId !== actorUserId) {
      throw new ForbiddenException('Este servicio no es tuyo');
    }
    const startedAt = new Date();
    /*
     * Una empleada no atiende dos servicios a la vez. `aceptar` ya lo comprueba
     * bajo el bloqueo de su fila, pero el inicio desde el portal no pasaba por
     * ahi: con dos servicios listos, los dos se podian iniciar --a la vez o uno
     * despues del otro-- y quedaba con dos en curso, cada uno con su chofer.
     * Se usa el mismo bloqueo, para que dos inicios simultaneos no se crucen.
     */
    const started = await this.serviciosRepository.manager.transaction(
      async (manager) => {
        await manager
          .getRepository(Empleadas)
          .createQueryBuilder('employee')
          .setLock('pessimistic_write')
          .where('employee.id = :id', { id: service.empleadaId })
          .getOneOrFail();
        const yaEnCurso = await manager.findOne(Servicios, {
          where: {
            empleadaId: service.empleadaId,
            estado: 'en_curso',
            id: Not(service.id),
          },
          select: { id: true },
        });
        if (yaEnCurso) {
          throw new ConflictException(
            'Ya estás atendiendo otro servicio. Termínalo antes de iniciar este.',
          );
        }
        return this.serviceOperations.transition(
          service.id,
          'iniciar_servicio',
          { userId: actorUserId, type: 'empleada' },
          {
            eventType: 'SERVICE_STARTED',
            patch: {
              estado: 'en_curso',
              horaInicioServicio: startedAt,
              horaInicioEstimada: startedAt,
              servicioPrevioId: null,
            },
            manager,
          },
        );
      },
    );
    this.realtimeEventsService.emitToBoss(service.jefeId, {
      type: 'service_started',
      data: { serviceId: service.id, startedAt },
    });
    this.realtimeEventsService.emitToEmployee(service.empleadaId, {
      type: 'service_started',
      data: { serviceId: service.id, startedAt },
    });
    return started;
  }

  async aceptar(
    id: string,
    jefeId: string,
    tipoTransporte: 'chofer' | 'uber' = 'chofer',
    bossNotes?: string,
    habitacion?: string,
    deferTransport = false,
    confirmarUbicacionVetada = false,
  ): Promise<
    Servicios & {
      uberLink?: string;
      viajeId?: string;
      /** El Uber queda retenido hasta que la modelo avise que esta lista. */
      esperandoAlistado?: boolean;
    }
  > {
    const servicio = await this.serviciosRepository.findOne({
      where: { id },
      relations: { cliente: true, empleada: { usuario: true } },
    });

    if (!servicio) {
      throw new NotFoundException('Servicio no encontrado');
    }

    if (servicio.estado !== 'pendiente') {
      throw new ConflictException(
        'El servicio ya no está pendiente de aprobación',
      );
    }
    if (servicio.serviceType === 'grupal') {
      throw new ConflictException(
        'Los servicios grupales se inician desde su organizador',
      );
    }

    // Validar que el usuario sea jefe o admin
    const user = await this.serviciosRepository.manager
      .getRepository(Usuarios)
      .findOne({
        where: { id: jefeId },
      });

    if (!user || (user.rol !== 'jefe' && user.rol !== 'admin')) {
      throw new ConflictException(
        'No tienes permisos para autorizar este servicio',
      );
    }
    this.assertActorCanManageService(servicio, user);
    await this.disciplineService.assertOperationallyAllowed(
      'employee',
      servicio.empleadaId,
    );
    // Reservada en un grupo vivo: autorizarle un individual dejaba el grupo sin
    // poder iniciar (`start` respondia 409 "ya esta reservada").
    if (await this.reservadaEnGrupo(servicio.empleadaId)) {
      throw new ConflictException(
        'La modelo está reservada en un servicio grupal',
      );
    }
    if (servicio.clienteId) {
      await this.disciplineService.assertOperationallyAllowed(
        'client',
        servicio.clienteId,
      );
    }

    const aprobacionDeUbicacion = this.aprobarUbicacionVetada(
      servicio,
      user,
      confirmarUbicacionVetada,
    );
    Object.assign(servicio, aprobacionDeUbicacion);

    servicio.jefeId = jefeId;
    servicio.notasJefe = bossNotes?.trim() || null;
    servicio.habitacion = habitacion?.trim() || null;

    const isFutureScheduled =
      servicio.tipoAgenda === 'programado' &&
      servicio.fechaProgramada &&
      new Date(servicio.fechaProgramada).getTime() > Date.now() + 45 * 60_000;

    if (servicio.servicioPrevioId || isFutureScheduled) {
      const gano = await this.transicionarEstado(
        servicio.id,
        'pendiente',
        'agendado',
        {
          jefeId,
          notasJefe: servicio.notasJefe,
          // La habitacion viaja dentro del propio UPDATE. Se asignaba solo al
          // objeto en memoria, y desde que el cambio de estado es una
          // actualizacion con campos explicitos --y no un `save` del objeto
          // entero-- eso significaba que no se guardaba: la empleada la veia en
          // su mensaje, pero la ficha del panel la mostraba vacia.
          habitacion: servicio.habitacion,
          transporteAgendado: deferTransport ? null : tipoTransporte,
          ...aprobacionDeUbicacion,
        },
      );
      if (!gano) {
        throw new ConflictException(
          'El servicio ya no está pendiente de aprobación',
        );
      }
      servicio.estado = 'agendado';
      servicio.transporteAgendado = deferTransport ? null : tipoTransporte;
      this.realtimeEventsService.emitToBoss(servicio.jefeId, {
        type: 'service_scheduled',
        data: servicio,
      });
      // Fecha, habitacion y notas del jefe se leen en el portal; el aviso solo
      // la lleva hasta ahi. isFutureScheduled encadena una fecha, asi que no es
      // un booleano puro.
      await this.avisarEmpleadaDeServicio(servicio, Boolean(isFutureScheduled));
      return servicio;
    }

    if (!servicio.horaInicioServicio) {
      servicio.horaInicioServicio = new Date();
    }

    /*
     * Arrancar el servicio, ocupar a la empleada y descartar que ya estuviera
     * ocupada, todo bajo el mismo bloqueo de su fila.
     *
     * Dos cosas se cruzaban aqui. La primera, el mismo boton pulsado dos
     * veces: la comprobacion de `pendiente` se hacia sobre una fila leida
     * antes, asi que los dos toques la superaban y se creaban dos viajes de
     * ida para el mismo servicio. La segunda, y peor: `reserveNext` permite a
     * proposito que dos clientes pidan a la vez a una empleada libre --decide
     * el jefe cual acepta-- pero nada impedia aceptar los dos, y la empleada
     * acababa con dos servicios en curso a la vez, cada uno con su chofer.
     *
     * El bloqueo es el mismo que usa `reserveNext`, asi que una reserva nueva
     * y una autorizacion no pueden colarse entre la comprobacion y el cambio.
     */
    const resultado = await this.serviciosRepository.manager.transaction(
      async (manager) => {
        await manager
          .getRepository(Empleadas)
          .createQueryBuilder('employee')
          .setLock('pessimistic_write')
          .where('employee.id = :id', { id: servicio.empleadaId })
          .getOneOrFail();

        const yaEnCurso = await manager.findOne(Servicios, {
          where: { empleadaId: servicio.empleadaId, estado: 'en_curso' },
          select: { id: true },
        });
        if (yaEnCurso) return 'ocupada' as const;

        const cambiado = await this.transicionarEstado(
          servicio.id,
          'pendiente',
          'en_curso',
          {
            jefeId,
            notasJefe: servicio.notasJefe,
            habitacion: servicio.habitacion,
            horaInicioServicio: servicio.horaInicioServicio,
            /*
             * El transporte elegido se guardaba solo en la rama de las citas
             * programadas: en la autorizacion normal --que es la mayoria-- la
             * columna se quedaba nula y el dato vivia unicamente dentro del
             * viaje. Con eso, nada fuera del viaje podia saber que el servicio
             * iba en Uber, incluida la espera a que la modelo se aliste.
             */
            transporteAgendado: deferTransport ? null : tipoTransporte,
          },
          manager,
        );
        if (!cambiado) return 'perdido' as const;

        await manager
          .getRepository(Empleadas)
          .update(servicio.empleadaId, { disponible: false });
        return 'aceptado' as const;
      },
    );

    if (resultado === 'ocupada') {
      throw new ConflictException(
        `${servicio.empleada?.nombreArtistico ?? 'La empleada'} ya está atendiendo otro servicio. Recházalo o espera a que termine.`,
      );
    }
    if (resultado === 'perdido') {
      throw new ConflictException(
        'El servicio ya no está pendiente de aprobación',
      );
    }
    servicio.estado = 'en_curso';
    servicio.transporteAgendado = deferTransport ? null : tipoTransporte;

    /*
     * Con Uber se espera a que la modelo avise que ya puede salir.
     *
     * Antes el enlace salia en el mismo instante de la autorizacion, asi que el
     * coche llegaba mientras ella se estaba arreglando: o esperaba con el
     * taximetro corriendo, o se cancelaba y se pedia otro. El chofer propio no
     * pasa por aqui porque ahi nada cobra por esperar.
     */
    const esperandoAlistado =
      !deferTransport && tipoTransporte === 'uber' && !servicio.empleadaListaAt;

    // 2. Crear viaje (viaje de ida para la empleada) sin chofer asignado inicialmente
    const viajeGuardado = deferTransport
      ? null
      : await this.viajesRepository.save(
          this.viajesRepository.create({
            servicioId: servicio.id,
            choferId: null,
            tipo: 'ida',
            zona: 'domicilio',
            tarifa:
              tipoTransporte === 'uber' ? 0 : this.driverPayoutFor(servicio),
            driverPayout:
              tipoTransporte === 'uber' ? 0 : this.driverPayoutFor(servicio),
            estado: tipoTransporte === 'uber' ? 'aceptado' : 'notificado',
            proveedorTransporte: tipoTransporte,
          }),
        );

    // 3. Notificar a Jefes via SSE
    this.realtimeEventsService.emitToBoss(servicio.jefeId, {
      type: 'service_accepted',
      data: { id: servicio.id, viajeId: viajeGuardado?.id },
    });

    // 4. Notificar a Empleada via SSE
    this.realtimeEventsService.emitToEmployee(servicio.empleadaId, {
      type: 'new_service',
      data: servicio,
    });

    // La modelo se entera por el push de `new_service` (puente) y por el de
    // `avisarEmpleadaDeServicio` al final; el detalle lo lee en su portal.

    const respaldoAceptacion =
      'Oyeee, sí puedo ir contigo, nos vemos en un ratico';
    const redactarAceptacion = unaVez(() =>
      this.aiMessageService.generate(
        'service_accepted',
        { employeeName: servicio.empleada.nombreArtistico },
        respaldoAceptacion,
      ),
    );
    // En la web el aviso ya queda en el historial del chat, que es lo que ve
    // el jefe.
    await this.avisarClienteWeb(servicio, redactarAceptacion, {
      respaldo: respaldoAceptacion,
    });

    // 5. Iniciar despacho de choferes por proximidad
    let uberLink: string | undefined;
    if (!deferTransport && viajeGuardado && tipoTransporte === 'uber') {
      // Retenido a proposito: lo entrega `marcarEmpleadaLista`, que es quien
      // sabe que ella ya puede salir.
      if (!esperandoAlistado) {
        uberLink = this.buildUberLinkForTrip(servicio, 'ida');
      }
    } else if (!deferTransport && viajeGuardado) {
      /*
       * Antes, si todos los choferes tenian `modo_bot` en falso, el viaje pasaba
       * solo a Uber sin ofrecerse a nadie. Ya no: todos usan la plataforma, y
       * si no hay chofer elegible el reparto avisa al jefe, que decide si lo
       * cambia a Uber.
       */
      try {
        await this.dispatchViaje(viajeGuardado.id);
      } catch (dispatchErr) {
        this.logger.error(
          'Error al iniciar despacho de choferes por proximidad:',
          dispatchErr,
        );
      }
    }

    /*
     * El aviso push a la modelo estaba solo en la rama de arriba --citas
     * programadas y servicios encadenados-- asi que la aceptacion normal, que
     * es la que mas ocurre, no le avisaba nunca. Va tambien aqui.
     */
    await this.avisarEmpleadaDeServicio(servicio, false);

    return {
      ...servicio,
      uberLink,
      viajeId: viajeGuardado?.id,
      esperandoAlistado,
    };
  }

  /**
   * La modelo avisa que ya esta lista para salir, y hasta entonces no hay Uber.
   *
   * Es el paso que faltaba entre autorizar y pedir el coche. El jefe autorizaba
   * y el enlace del Uber aparecia en el acto, asi que el coche llegaba mientras
   * ella se arreglaba: o esperaba cobrando, o habia que cancelarlo y pedir
   * otro. Ahora el enlace nace aqui.
   *
   * Solo puede marcarlo ella. Si tarda, el jefe no la puede saltar --esa fue la
   * decision-- pero le quedan las dos salidas de siempre: cambiar el viaje a
   * chofer propio o cancelar el servicio.
   *
   * Es idempotente: dos toques devuelven el mismo enlace y avisan una sola vez.
   */
  async marcarEmpleadaLista(
    servicioId: string,
    actorUserId: string,
    forceByBoss: boolean = false,
  ): Promise<{ uberLink?: string; viajeId?: string; yaEstaba: boolean }> {
    const servicio = await this.serviciosRepository.findOne({
      where: { id: servicioId },
      relations: { empleada: { usuario: true }, cliente: true },
    });
    if (!servicio) throw new NotFoundException('Servicio no encontrado');

    if (forceByBoss) {
      await this.assertUserCanManageService(servicio, actorUserId);
    } else if (servicio.empleada?.usuarioId !== actorUserId) {
      throw new ForbiddenException('Este servicio no es tuyo');
    }
    if (servicio.estado !== 'en_curso') {
      throw servicioNoEnCurso(servicio.estado);
    }
    if (servicio.transporteAgendado !== 'uber') {
      throw new ConflictException(
        'Este servicio no va en Uber, no hay nada que esperar',
      );
    }

    const viaje = await this.viajesRepository.findOne({
      where: { servicioId: servicio.id, tipo: 'ida' },
      order: { horaNotificacion: 'DESC' },
    });

    if (servicio.empleadaListaAt) {
      return {
        uberLink: this.buildUberLinkForTrip(servicio, 'ida'),
        viajeId: viaje?.id,
        yaEstaba: true,
      };
    }

    /*
     * La condicion sobre `empleada_lista_at` hace el trabajo del cerrojo: dos
     * toques seguidos --o el boton del chat y el del portal a la vez-- solo
     * pueden cuajar una vez, y el segundo se va por la rama de arriba.
     */
    const marcado = await this.serviciosRepository
      .createQueryBuilder()
      .update(Servicios)
      .set({ empleadaListaAt: () => 'now()' })
      .where('id = :id AND empleada_lista_at IS NULL', { id: servicio.id })
      .execute();
    if (!marcado.affected) {
      return {
        uberLink: this.buildUberLinkForTrip(servicio, 'ida'),
        viajeId: viaje?.id,
        yaEstaba: true,
      };
    }
    servicio.empleadaListaAt = new Date();

    const uberLink = this.buildUberLinkForTrip(servicio, 'ida');
    await this.avisarAlJefeDeQueEstaLista(servicio, viaje?.id);

    return { uberLink, viajeId: viaje?.id, yaEstaba: false };
  }

  /**
   * Le dice al jefe que ya puede pedir el Uber.
   *
   * Va por panel y aviso push porque es el momento en el que alguien tiene que
   * hacer algo y no se sabe donde esta mirando; el enlace del Uber lo arma el
   * panel. El aviso no lleva `tipo` a proposito: no es de los que se pueden
   * silenciar.
   */
  private async avisarAlJefeDeQueEstaLista(
    servicio: Servicios,
    viajeId: string | undefined,
  ): Promise<void> {
    const nombre = servicio.empleada?.nombreArtistico ?? 'La modelo';

    this.realtimeEventsService.emitToBoss(servicio.jefeId, {
      type: 'employee_ready_for_service',
      data: {
        serviceId: servicio.id,
        employeeId: servicio.empleadaId,
        employeeName: nombre,
        tripId: viajeId,
      },
    });

    try {
      await this.notificationsService.notificar(servicio.jefeId, {
        titulo: `${nombre} ya está lista`,
        cuerpo: 'Ya puedes pedirle el Uber. Toca para hacerlo.',
        url: '/jefe',
        tag: `lista-${servicio.id}`,
        requireInteraction: true,
        relatedEntityId: servicio.id,
        dedupeKey: `boss:employee_ready_for_service:${servicio.id}`,
      });
    } catch (error) {
      this.logger.error('No se pudo avisar al jefe de que está lista:', error);
    }
  }

  /**
   * Cierra la liquidacion del transporte cuando ya no falta nada por confirmar.
   *
   * Antes esto vivia partido en dos sitios y los dos miraban solo el viaje de
   * regreso: uno cerraba al marcar la llegada a casa --si la tarifa ya estaba
   * confirmada-- y el otro al confirmar esa tarifa --si la llegada ya estaba
   * marcada--. Con eso, un servicio cuyo Uber de IDA quedaba sin tarifa se
   * cerraba igual, y al reves: hacer los pasos en otro orden dejaba servicios
   * terminados hace dias colgados para siempre en la pestaña de activos del
   * jefe, sin que nada dijera que faltaba.
   *
   * La condicion es la misma que usa la liquidacion de oficina para decidir si
   * sus numeros son definitivos: existe el viaje de regreso y ningun Uber vivo
   * esta sin terminar o sin tarifa.
   */
  private async cerrarLiquidacionSiProcede(servicioId: string): Promise<void> {
    const servicio = await this.serviciosRepository.findOne({
      where: { id: servicioId },
      relations: { viajes: true },
    });
    if (!servicio) return;
    if (servicio.estado !== 'finalizado') return;
    if (servicio.estadoLiquidacion === 'cerrada') return;
    // Mismo criterio que el cierre del chofer: falta cobrar.
    if (servicio.cobroFinalPendiente) return;

    const viajes = servicio.viajes ?? [];
    const regreso = viajes.find((viaje) => viaje.tipo === 'regreso');
    if (!regreso || regreso.estado !== 'finalizado') return;
    // Un grupal tiene un regreso por unidad: la liquidacion espera a todos, no
    // solo al primero que termine.
    if (
      servicio.serviceType === 'grupal' &&
      viajes.some(
        (viaje) =>
          viaje.tipo === 'regreso' &&
          !['finalizado', 'cancelado', 'rechazado'].includes(viaje.estado),
      )
    )
      return;

    const uberPendiente = viajes.some(
      (viaje) =>
        viaje.proveedorTransporte === 'uber' &&
        !['cancelado', 'rechazado'].includes(viaje.estado) &&
        (viaje.estado !== 'finalizado' || !viaje.fareConfirmedAt),
    );
    if (uberPendiente) return;

    await this.serviciosRepository.update(servicioId, {
      estadoLiquidacion: 'cerrada',
    });

    this.realtimeEventsService.emitToBoss(servicio.jefeId, {
      type: 'service_settlement_closed',
      data: { serviceId: servicioId },
    });
  }

  /**
   * Alarga un servicio en curso a peticion de la empleada asignada.
   *
   * Vivia entero en el manejador del boton, sin comprobar quien pulsaba y
   * sumando las horas sobre el valor leido antes: tres toques seguidos eran
   * tres horas mas en la cuenta del cliente. La suma va ahora dentro del propio
   * UPDATE y condicionada a la duracion que se leyo, asi que dos pulsaciones
   * solo pueden cuajar una vez; la segunda encuentra otra duracion y no toca
   * nada.
   */
  /**
   * La modelo pide diez minutos mas de margen mientras el cliente espera.
   *
   * Reune los tres efectos que importan --anotar la prorroga, reiniciar el
   * reloj de espera y avisar al chofer que esta esperando abajo--.
   *
   * La validacion del estado y del tope de tres la hace
   * `requestServiceExtension`, que ademas bloquea la fila: dos toques seguidos
   * no pueden gastar dos prorrogas ni saltarse el tope.
   */
  async solicitarProrroga(
    servicioId: string,
    actorUserId: string,
    forceByBoss: boolean = false,
  ): Promise<{ prorrogasUsadas: number; restantes: number; minutos: number }> {
    const MINUTOS = 10;

    const servicio = await this.serviciosRepository.findOne({
      where: { id: servicioId },
      relations: {
        empleada: { usuario: true },
        viajes: { chofer: { usuario: true } },
      },
    });
    if (!servicio) throw new NotFoundException('Servicio no encontrado');
    if (forceByBoss) {
      await this.assertUserCanManageService(servicio, actorUserId);
    } else if (!(await this.puedePedirProrroga(servicio, actorUserId))) {
      throw new ForbiddenException(
        'No puedes solicitar prórrogas para este servicio',
      );
    }

    const { extensionNumber } =
      await this.extensionsService.requestServiceExtension(servicioId, MINUTOS);

    // El reloj de espera vuelve a empezar: es lo que hace que la prorroga
    // signifique algo. Sin esto se anota el intento y el servicio se cae igual.
    this.startWaitTimeout(servicioId, MINUTOS * 60 * 1000);

    await this.avisarProrrogaAlChofer(servicio, extensionNumber, MINUTOS);

    return {
      prorrogasUsadas: extensionNumber,
      restantes: 3 - extensionNumber,
      minutos: MINUTOS,
    };
  }

  /**
   * Quien puede pedir una prorroga de este servicio.
   *
   * En uno normal, la modelo asignada. En uno grupal no hay una sola: cualquiera
   * de las que siguen dentro puede ir con retraso, y el chat ya lo permitia, asi
   * que restringirlo a la titular al mover la logica aqui habria quitado en
   * silencio algo que funcionaba.
   */
  private async puedePedirProrroga(
    servicio: Servicios,
    actorUserId: string,
  ): Promise<boolean> {
    if (!actorUserId) return false;
    if (servicio.empleada?.usuarioId === actorUserId) return true;
    if (servicio.serviceType !== 'grupal') return false;

    const participante = await this.serviceParticipantsRepository.findOne({
      where: {
        serviceId: servicio.id,
        status: In(['activa', 'reservada', 'pendiente_pago']),
        employee: { usuarioId: actorUserId },
      },
      relations: { employee: true },
    });
    return Boolean(participante);
  }

  /**
   * Le dice al chofer que la espera se alargo.
   *
   * Es quien esta abajo con el motor encendido, asi que es el unico al que la
   * prorroga le cambia el plan. Va en su propio try/catch: la prorroga ya esta
   * concedida y el reloj ya se reinicio, asi que un aviso que falla se registra
   * y no deshace nada.
   */
  private async avisarProrrogaAlChofer(
    servicio: Servicios,
    numero: number,
    minutos: number,
  ): Promise<void> {
    const chofer = servicio.viajes?.find((v) => v.tipo === 'ida')?.chofer;
    if (!chofer) return;

    if (chofer.usuarioId) {
      try {
        await this.notificationsService.notificar(chofer.usuarioId, {
          titulo: 'La espera se alargó',
          cuerpo: `Pidieron ${minutos} minutos más (${numero} de 3). Toca para ver el viaje.`,
          url: '/chofer/portal',
          tag: `prorroga-${servicio.id}`,
          relatedEntityId: servicio.id,
          dedupeKey: `driver:service_extension:${servicio.id}:${numero}`,
        });
      } catch (err) {
        this.logger.error(
          'Error enviando el aviso push de la prórroga al chofer:',
          err,
        );
      }
    }
  }

  /**
   * Mueve un servicio a otra modelo sin cancelarlo.
   *
   * No existia por ninguna via: la unica salida era cancelar y volver a crear,
   * que pierde la conversacion con el cliente, el historico y cualquier
   * anticipo ya registrado. Un cambio de ultimo momento --se enferma media hora
   * antes, con el cliente ya habiendo pagado por transferencia-- obligaba a
   * devolver y volver a cobrar, o a dejar el dinero descuadrado entre dos
   * servicios.
   *
   * El precio pactado NO se recalcula. Se copio al crear justamente para que un
   * cambio de tarifa posterior no altere lo ya acordado, y aqui vale lo mismo:
   * el cliente acepto un importe, puede haberlo pagado, y una reasignacion es
   * un problema de la casa, no suyo. Si la nueva modelo cobra distinto, eso se
   * arregla en su liquidacion, no cambiandole el trato al cliente.
   *
   * El jefe del servicio tampoco cambia aunque la nueva modelo tenga otro: quien
   * esta gestionando esto ahora mismo es el que lo tiene abierto en su panel, y
   * moverselo de las manos a mitad de una urgencia es justo lo contrario de lo
   * que hace falta.
   */
  async reasignarEmpleada(
    servicioId: string,
    nuevaEmpleadaId: string,
    actor: Usuarios,
    motivo: string,
  ): Promise<Servicios> {
    const servicio = await this.serviciosRepository.findOne({
      where: { id: servicioId },
      relations: { empleada: { usuario: true } },
    });
    if (!servicio) throw new NotFoundException('Servicio no encontrado');
    this.assertActorCanManageService(servicio, actor);

    if (servicio.serviceType === 'grupal') {
      throw new ConflictException(
        'Un servicio grupal se reorganiza cambiando sus participantes',
      );
    }
    if (!['pendiente', 'agendado', 'en_curso'].includes(servicio.estado)) {
      throw new ConflictException(
        'Solo se puede reasignar un servicio que sigue vivo',
      );
    }
    if (servicio.empleadaId === nuevaEmpleadaId) {
      throw new ConflictException('El servicio ya es de esa modelo');
    }

    const nueva = await this.empleadasRepository.findOne({
      where: { id: nuevaEmpleadaId },
      relations: { usuario: true },
    });
    if (!nueva) throw new NotFoundException('Modelo no encontrada');

    /*
     * Se exige que este libre. Reasignar a una que ya esta ocupada recrea el
     * problema que se venia a resolver, y ademas dejaria dos servicios en curso
     * sobre la misma persona sin que nadie lo decidiera.
     */
    if (!puedeAtender(nueva.usuario) || nueva.disponible === false) {
      throw new ConflictException('Esa modelo no está disponible ahora mismo');
    }

    const anteriorId = servicio.empleadaId;
    const anteriorUsuarioId = servicio.empleada?.usuarioId ?? null;

    await this.serviciosRepository.manager.transaction(
      async (manager: EntityManager) => {
        await manager.update(Servicios, servicioId, {
          empleadaId: nuevaEmpleadaId,
          empleadaAnteriorId: anteriorId,
          reasignadoPorUserId: actor.id,
          reasignadoAt: new Date(),
          motivoReasignacion: motivo.trim().slice(0, 2000),
        });

        // La anterior queda libre y la nueva ocupada, pero solo si el servicio
        // ya estaba corriendo: uno pendiente todavia no bloquea a nadie.
        if (servicio.estado === 'en_curso') {
          await manager.update(Empleadas, anteriorId, { disponible: true });
          await manager.update(Empleadas, nuevaEmpleadaId, {
            disponible: false,
          });
        }
      },
    );

    await this.avisarDeLaReasignacion(
      servicio,
      anteriorUsuarioId,
      nueva.usuarioId,
    );

    this.realtimeEventsService.emitToBoss(servicio.jefeId, {
      type: 'service_reassigned',
      servicioId,
      empleadaAnteriorId: anteriorId,
      empleadaId: nuevaEmpleadaId,
    });

    return this.findOne(servicioId);
  }

  /**
   * Les dice a las dos modelos que el servicio cambio de manos.
   *
   * Nivel 1 para las dos: una deja de tener que ir y la otra tiene que salir
   * ya. En su propio try/catch, que la reasignacion ya esta hecha.
   *
   * Al cliente no se le avisa desde aqui a proposito: esta hablando por chat con
   * la modelo anterior y lo que hay que decirle depende de que se le prometio.
   * Eso lo lleva quien reasigno, que es quien conoce el caso.
   */
  private async avisarDeLaReasignacion(
    servicio: Servicios,
    anteriorUsuarioId: string | null,
    nuevaUsuarioId: string | null,
  ): Promise<void> {
    await this.avisar(anteriorUsuarioId, {
      titulo: 'Ya no tienes este servicio',
      cuerpo: 'Se reasignó a otra compañera. No tienes que ir.',
      url: '/empleada/portal',
      tag: `reasignado-${servicio.id}`,
      requireInteraction: true,
    });

    await this.avisar(nuevaUsuarioId, {
      titulo: 'Te asignaron un servicio',
      cuerpo: 'Toca para ver los detalles.',
      url: '/empleada/portal',
      tag: `reasignado-${servicio.id}`,
      requireInteraction: true,
    });
  }

  /**
   * Mueve un viaje a otro chofer.
   *
   * Mismo caso que la modelo: el chofer asignado no aparece, se le averia el
   * coche o simplemente no responde, y hasta ahora la unica salida era cancelar
   * el viaje --con lo que arrastra en el costo y en la liquidacion-- para
   * volver a despacharlo.
   *
   * Solo sobre viajes que no han terminado. Uno finalizado ya se pago o esta a
   * punto de entrar en un corte, y cambiarle el chofer moveria dinero de una
   * semana a otra sin que nadie lo decidiera.
   */
  async reasignarChofer(
    viajeId: string,
    nuevoChoferId: string,
    actor: Usuarios,
    motivo: string,
  ): Promise<Viajes> {
    const viaje = await this.viajesRepository.findOne({
      where: { id: viajeId },
      relations: { chofer: { usuario: true }, servicio: true },
    });
    if (!viaje) throw new NotFoundException('Viaje no encontrado');
    if (viaje.servicio) {
      this.assertActorCanManageService(viaje.servicio, actor);
    }

    if (['finalizado', 'cancelado'].includes(viaje.estado)) {
      throw new ConflictException('Ese viaje ya está cerrado');
    }
    if (viaje.choferId === nuevoChoferId) {
      throw new ConflictException('El viaje ya es de ese chofer');
    }

    const nuevo = await this.choferesRepository.findOne({
      where: { id: nuevoChoferId },
      relations: { usuario: true },
    });
    if (!nuevo) throw new NotFoundException('Chofer no encontrado');
    /*
     * El viaje queda `aceptado` sin pasar por oferta, asi que el destino tiene
     * que poder tomarlo de verdad: uno no disponible (en otro viaje, sin
     * jornada) o con la cuenta apagada se quedaba con un viaje que nadie iba a
     * atender y sin que nadie se enterara.
     */
    if (!nuevo.disponible || nuevo.usuario?.activo === false) {
      throw new ConflictException(
        'Ese chofer no está disponible. Elige otro o espera a que termine su viaje.',
      );
    }

    const anteriorId = viaje.choferId;
    const anteriorUsuarioId = viaje.chofer?.usuarioId ?? null;
    const veniaOfertado = viaje.estado === 'notificado';

    await this.viajesRepository.update(viajeId, {
      choferId: nuevoChoferId,
      choferAnteriorId: anteriorId,
      // Ya no hay oferta que venza: el viaje queda aceptado. Sin limpiarlo, el
      // barrido de ofertas vencidas lo seguia viendo como pendiente.
      ofertaExpiraEn: null,
      ...this.marcaDeBusquedaLibre(),
      corregidoPorUserId: actor.id,
      corregidoAt: new Date(),
      motivoCorreccion: motivo.trim().slice(0, 2000),
      // Vuelve a 'aceptado': el nuevo no ha salido todavia, y dejar el estado
      // anterior le atribuiria un avance que no hizo.
      estado: 'aceptado',
    });

    /*
     * Coherencia de `disponible`: el nuevo queda ocupado (acepta por el jefe, no
     * por la oferta que lo bajaria) y el anterior se libera si no le queda otro
     * viaje abierto. Sin esto el reparto le seguia ofreciendo viajes al nuevo
     * mientras atendia este, y el anterior se quedaba ocupado para siempre.
     */
    await this.choferesRepository.update(nuevoChoferId, { disponible: false });
    if (anteriorId) {
      await this.liberarChoferesDe([viaje]);
    }
    if (veniaOfertado) {
      // La oferta en curso ya no existe: se apaga su temporizador y se quita la
      // tarjeta del portal de quien la tenia.
      this.clearDispatchTimeout(viajeId);
      if (anteriorId) {
        this.realtimeEventsService.emitToDriver(anteriorId, {
          type: 'trip_offer_released',
          data: { tripId: viajeId },
        });
      }
    }

    await this.avisar(anteriorUsuarioId, {
      titulo: 'Ya no tienes este viaje',
      cuerpo: 'Se reasignó a otro chofer.',
      url: '/chofer/portal',
      tag: `reasignado-${viajeId}`,
      requireInteraction: true,
    });
    await this.avisar(nuevo.usuarioId, {
      titulo: 'Te asignaron un viaje',
      cuerpo: 'Toca para ver los detalles.',
      url: '/chofer/portal',
      tag: `reasignado-${viajeId}`,
      requireInteraction: true,
    });

    return (
      (await this.viajesRepository.findOne({ where: { id: viajeId } })) ?? viaje
    );
  }

  /**
   * Corrige a mano un viaje: su estado, lo que se le paga al chofer o la hora
   * en que termino.
   *
   * Los estados de un viaje solo avanzan, y solo los mueve el chofer. Un toque
   * equivocado --marcar "ya recogi" antes de tiempo-- no se podia deshacer
   * desde ningun sitio, y el resto del flujo sigue adelante con el dato malo.
   *
   * Un viaje abierto puede ir a cualquier otro estado abierto, o cerrarse
   * (finalizado o cancelado). Uno ya cerrado solo se mueve entre los dos
   * estados finales, igual que el servicio: reabrirlo dejaria al chofer y al
   * dinero en un limbo. Finalizar y cancelar un viaje de transporte externo
   * tienen su propio camino (tarifa, captura de Uber) y aqui se rechazan.
   *
   * Lo que se le paga al chofer no se reescribe si el viaje ya esta en un corte
   * pagado: la diferencia se anota como ajuste en el primer corte abierto, igual
   * que con el dinero de la modelo.
   */
  async corregirEstadoDeViaje(
    viajeId: string,
    cambios: {
      estado?:
        | 'aceptado'
        | 'en_camino'
        | 'llegado'
        | 'en_curso'
        | 'finalizado'
        | 'cancelado';
      driverPayout?: number;
      horaFinViaje?: string;
      motivo: string;
    },
    actor: Usuarios,
  ): Promise<Viajes> {
    const motivo = cambios.motivo.trim();
    if (
      cambios.estado === undefined &&
      cambios.driverPayout === undefined &&
      cambios.horaFinViaje === undefined
    ) {
      throw new BadRequestException('Indica que se corrige del viaje');
    }
    const viaje = await this.viajesRepository.findOne({
      where: { id: viajeId },
      relations: { servicio: true },
    });
    if (!viaje) throw new NotFoundException('Viaje no encontrado');
    if (viaje.servicio) {
      this.assertActorCanManageService(viaje.servicio, actor);
    }

    const FINALES = ['finalizado', 'cancelado'];
    const estaCerrado = FINALES.includes(viaje.estado);
    const destino = cambios.estado ?? viaje.estado;
    if (cambios.estado !== undefined && cambios.estado === viaje.estado) {
      throw new ConflictException('El viaje ya está en ese estado');
    }
    if (viaje.estado === 'rechazado') {
      throw new ConflictException(
        'Un viaje rechazado no se corrige: se reasigna a otro chofer',
      );
    }
    if (estaCerrado && !FINALES.includes(destino)) {
      throw new ConflictException(
        'Un viaje cerrado solo pasa entre finalizado y cancelado',
      );
    }
    const tocaDinero =
      cambios.driverPayout !== undefined || cambios.horaFinViaje !== undefined;
    if (tocaDinero && destino !== 'finalizado') {
      throw new ConflictException(
        'Lo que se le paga al chofer y la hora de fin solo se corrigen en un viaje finalizado',
      );
    }
    if (
      (estaCerrado || FINALES.includes(destino) || tocaDinero) &&
      viaje.proveedorTransporte !== 'interno'
    ) {
      throw new ConflictException(
        'Un viaje de transporte externo se cierra y se corrige por su propio camino',
      );
    }
    if (destino !== 'cancelado' && !viaje.choferId) {
      throw new ConflictException(
        'El viaje no tiene chofer: asignale uno antes de corregir su estado',
      );
    }
    const enCortePagado = Boolean(viaje.driverSettlementId);
    if (
      enCortePagado &&
      cambios.estado !== undefined &&
      !(viaje.estado === 'finalizado' && destino === 'cancelado') &&
      !(viaje.estado === 'cancelado' && destino === 'finalizado')
    ) {
      throw new ConflictException(
        'El viaje ya esta en un corte pagado: solo puede pasar entre finalizado y cancelado',
      );
    }

    const ahora = new Date();
    let horaFin: Date | null =
      cambios.horaFinViaje !== undefined
        ? new Date(cambios.horaFinViaje)
        : viaje.horaFinViaje;
    if (destino === 'finalizado' && !horaFin) horaFin = ahora;
    if (horaFin && horaFin.getTime() > ahora.getTime() + 5 * 60_000) {
      throw new BadRequestException('La hora de fin no puede ser futura');
    }
    if (
      horaFin &&
      viaje.horaInicioViaje &&
      horaFin.getTime() < new Date(viaje.horaInicioViaje).getTime()
    ) {
      throw new BadRequestException(
        'La hora de fin no puede ser anterior al inicio del viaje',
      );
    }

    const cambiosDelViaje: QueryDeepPartialEntity<Viajes> = {
      corregidoPorUserId: actor.id,
      corregidoAt: ahora,
      motivoCorreccion: motivo.slice(0, 2000),
    };
    if (cambios.estado !== undefined) {
      cambiosDelViaje.estado = cambios.estado;
      if (['aceptado', 'en_camino', 'llegado'].includes(cambios.estado)) {
        // Un viaje que vuelve atras no recogio todavia: su reloj no puede seguir
        // contando desde una hora que no fue.
        cambiosDelViaje.horaInicioViaje = null;
        cambiosDelViaje.horaFinViaje = null;
      } else if (cambios.estado === 'en_curso') {
        cambiosDelViaje.horaInicioViaje = viaje.horaInicioViaje ?? ahora;
        cambiosDelViaje.horaFinViaje = null;
      } else if (cambios.estado === 'cancelado') {
        cambiosDelViaje.ofertaExpiraEn = null;
      }
    }
    if (destino === 'finalizado') {
      cambiosDelViaje.horaFinViaje = horaFin;
      cambiosDelViaje.ofertaExpiraEn = null;
    }

    /*
     * Un viaje en un corte pagado conserva lo que se pago: el corte se concilia
     * contra la suma de sus viajes. La diferencia, contra lo que ya se le
     * reconocio (lo pagado mas los ajustes previos de este viaje), va como ajuste.
     */
    let diferenciaDePago = 0;
    if (enCortePagado) {
      const [previo] = (await this.viajesRepository.query(
        `SELECT COALESCE(SUM(amount), 0)::float AS total
           FROM driver_adjustments
          WHERE driver_id = $1 AND reason LIKE $2`,
        [viaje.choferId, `Correccion del viaje (${viaje.id})%`],
      )) as Array<{ total: number }>;
      const reconocido = toCents(viaje.driverPayout) + toCents(previo?.total);
      const nuevoPago =
        destino === 'finalizado'
          ? toCents(cambios.driverPayout ?? viaje.driverPayout)
          : 0;
      diferenciaDePago = nuevoPago - reconocido;
      if (diferenciaDePago !== 0 && !this.settlements) {
        throw new ConflictException(
          'No se puede ajustar el pago del chofer en este momento',
        );
      }
    } else if (cambios.driverPayout !== undefined) {
      cambiosDelViaje.driverPayout = cambios.driverPayout;
    }

    const antes = {
      estado: viaje.estado,
      driverPayout: Number(viaje.driverPayout),
      horaInicioViaje: viaje.horaInicioViaje?.toISOString?.() ?? null,
      horaFinViaje: viaje.horaFinViaje?.toISOString?.() ?? null,
    };
    let estadoOperativo: { antes: string | null; despues: string | null } = {
      antes: null,
      despues: null,
    };

    await this.viajesRepository.manager.transaction(async (manager) => {
      const servicio = await manager
        .getRepository(Servicios)
        .createQueryBuilder('servicio')
        .setLock('pessimistic_write')
        .where('servicio.id = :id', { id: viaje.servicioId })
        .getOne();
      await manager.getRepository(Viajes).update(viajeId, cambiosDelViaje);

      /*
       * CHO-13: sin esto el viaje corregido y el servicio quedaban en pasos
       * distintos y el siguiente toque del chofer chocaba con el estado
       * operativo. Se mueve solo dentro de la franja del tramo.
       */
      if (servicio && !servicio.deletedAt && servicio.estado !== 'cancelado') {
        const actual = this.serviceOperations.currentState(servicio);
        const nuevo = estadoOperativoParaViaje({
          tramo: viaje.tipo,
          estadoViaje: destino,
          estadoOperativo: actual,
        });
        estadoOperativo = { antes: actual, despues: nuevo ?? actual };
        if (nuevo) {
          await manager
            .getRepository(Servicios)
            .update(servicio.id, { operationalState: nuevo });
          await this.serviceOperations.recordEvent(
            servicio.id,
            'TRIP_STATE_CORRECTED',
            { userId: actor.id, type: 'admin' },
            { tripId: viajeId, tripState: destino, from: actual, to: nuevo },
            manager,
          );
        }
      }

      await manager.getRepository(ServiceAdminAudit).save(
        manager.getRepository(ServiceAdminAudit).create({
          serviceId: viaje.servicioId,
          action: 'trip_corrected',
          actorId: actor.id,
          actorRole: actor.rol,
          reason: motivo,
          previousState: servicio?.estado ?? null,
          previousOperationalState: servicio?.operationalState ?? null,
          financialSnapshot: antes,
          affectedDependencies: { tripId: viajeId, tipo: viaje.tipo },
          result: {
            estado: destino,
            driverPayout: cambios.driverPayout ?? Number(viaje.driverPayout),
            horaFinViaje: horaFin?.toISOString() ?? null,
            ajusteDeChofer: fromCents(diferenciaDePago),
            estadoOperativo,
          },
        }),
      );
    });

    this.logger.log(
      `Viaje ${viajeId} corregido por ${actor.id} (${antes.estado} a ${destino}): ${motivo}`,
    );

    // El pago del chofer: un corte pagado recibe el ajuste; uno pendiente se
    // recalcula con el viaje ya corregido.
    if (diferenciaDePago !== 0 && viaje.choferId) {
      await this.settlements!.createDriverAdjustment(
        viaje.choferId,
        {
          amount: fromCents(diferenciaDePago),
          reason: `Correccion del viaje (${viaje.id}): ${motivo}`,
        },
        actor,
      );
    } else if (destino === 'finalizado') {
      await this.settlements?.syncDriverSettlement(viajeId);
    }

    /*
     * Un viaje finalizado que aun no estaba en un corte y pasa a cancelado ya
     * no cuenta, pero `syncDriverSettlement` ignora viajes no finalizados: sin
     * esto el corte pendiente seguiria sumando su pago. Va fuera de la
     * transaccion y sin tumbar la correccion: el siguiente movimiento del
     * chofer lo recalcula igual.
     */
    if (
      viaje.estado === 'finalizado' &&
      destino === 'cancelado' &&
      !enCortePagado &&
      viaje.choferId
    ) {
      try {
        await this.settlements?.recalcularCorteAbiertoDe(
          viaje.choferId,
          viaje.horaFinViaje ?? ahora,
        );
      } catch (err) {
        this.logger.error(
          `No se pudo recalcular el corte pendiente del chofer ${viaje.choferId}:`,
          err,
        );
      }
    }

    /*
     * El chofer queda libre si el viaje se cerro y no le queda otro abierto. Va
     * despues de escribir: la comprobacion mira los viajes ya guardados.
     */
    if (cambios.estado && FINALES.includes(cambios.estado)) {
      await this.liberarChoferesDe([viaje]);
    }

    /*
     * El chofer tiene que enterarse: su portal le va a ensenar otro paso del
     * que el dejo, y sin aviso parece que la aplicacion se equivoco sola.
     */
    const chofer = viaje.choferId
      ? await this.choferesRepository.findOne({
          where: { id: viaje.choferId },
          select: { id: true, usuarioId: true },
        })
      : null;
    await this.avisar(chofer?.usuarioId, {
      titulo: 'Corregimos tu viaje',
      cuerpo: 'La oficina ajustó los datos del viaje. Toca para verlo.',
      url: '/chofer/portal',
      tag: `corregido-${viajeId}`,
    });

    return (
      (await this.viajesRepository.findOne({ where: { id: viajeId } })) ?? viaje
    );
  }

  async extendByEmployee(
    servicioId: string,
    actorUserId: string,
    horas: number,
    forceByBoss: boolean = false,
    montoAcordado?: number,
  ): Promise<Servicios> {
    if (!Number.isInteger(horas) || horas < 1 || horas > 12) {
      throw new BadRequestException('La extensión debe ser de 1 a 12 horas');
    }

    const servicio = await this.serviciosRepository.findOne({
      where: { id: servicioId },
      relations: { cliente: true, empleada: { usuario: true } },
    });
    if (!servicio) throw new NotFoundException('Servicio no encontrado');
    if (forceByBoss) {
      await this.assertUserCanManageService(servicio, actorUserId);
    } else if (servicio.empleada?.usuarioId !== actorUserId) {
      throw new ForbiddenException('No puedes extender este servicio');
    }
    if (servicio.estado !== 'en_curso') {
      throw servicioNoEnCurso(servicio.estado);
    }
    // Crear un servicio topa en 24 horas, pero extenderlo no: de +12 en +12 una
    // empleada llegaba a 53 horas y 79.500 de total sin que nadie lo aprobara.
    if (
      Number(servicio.duracionPactadaHoras ?? 0) + horas >
      DURACION_MAXIMA_HORAS
    ) {
      throw new ConflictException(
        `La duración total no puede superar ${DURACION_MAXIMA_HORAS} horas`,
      );
    }

    const montoSugerido = Number(servicio.precioBaseHoraPactado ?? 0) * horas;
    const montoRegistrado = montoAcordado ?? montoSugerido;
    if (!Number.isFinite(montoRegistrado) || montoRegistrado <= 0) {
      throw new BadRequestException(
        'El monto de la extensión debe ser mayor que cero',
      );
    }

    const duracionPrevia = Number(servicio.duracionPactadaHoras);
    await this.serviciosRepository.manager.transaction(async (manager) => {
      const serviceRepository = manager.getRepository(Servicios);
      const extensionRepository = manager.getRepository(ExtensionesServicio);
      const resultado = await serviceRepository
        .createQueryBuilder()
        .update(Servicios)
        .set({
          duracionPactadaHoras: duracionPrevia + horas,
          // Se reabre el aviso para que vuelva a preguntar 15 minutos antes del
          // nuevo final.
          notificacionExtensionEnviada: false,
          endingSoonNotifiedAt: null,
        })
        .where(
          'id = :servicioId AND estado = :estado AND duracion_pactada_horas = :duracionPrevia',
          { servicioId, estado: 'en_curso', duracionPrevia },
        )
        .execute();
      if ((resultado.affected ?? 0) === 0) {
        throw new ConflictException(
          'La duración del servicio cambió mientras tanto; vuelve a intentarlo',
        );
      }

      await extensionRepository.save(
        extensionRepository.create({
          servicioId,
          horasAgregadas: horas,
          montoAgregado: montoRegistrado,
          employeePercentageSnapshot: EMPLOYEE_SERVICE_PERCENTAGE,
          employeeExpectedSnapshot:
            Math.round(montoRegistrado * EMPLOYEE_SERVICE_PERCENTAGE) / 100,
          financialSnapshotStatus: 'captured',
          aceptadaPor: 'empleada',
        }),
      );
      await this.serviceOperations.recordEvent(
        servicioId,
        'SERVICE_EXTENDED',
        { userId: actorUserId, type: forceByBoss ? 'jefe' : 'empleada' },
        {
          hoursAdded: horas,
          previousDurationHours: duracionPrevia,
          newDurationHours: duracionPrevia + horas,
          suggestedAmount: montoSugerido,
          agreedAmount: montoRegistrado,
        },
        manager,
      );
    });

    await this.recalculateScheduledSuccessor(servicioId);
    this.realtimeEventsService.emitToJefes({
      type: 'employee_availability_updated',
      empleadaId: servicio.empleadaId,
      activeServiceId: servicio.id,
    });
    this.realtimeEventsService.emitToBoss(servicio.jefeId, {
      type: 'service_extended',
      data: {
        serviceId: servicio.id,
        hoursAdded: horas,
        agreedAmount: montoRegistrado,
      },
    });
    await this.avisar(servicio.jefeId, {
      titulo: 'Servicio extendido',
      cuerpo: `Se agregaron ${horas} hora${horas === 1 ? '' : 's'} al servicio.`,
      url: '/jefe',
      tag: `extension-${servicio.id}`,
      relatedEntityId: servicio.id,
      dedupeKey: `boss:service_extended:${servicio.id}:event`,
    });
    const textoExtension = `La extensión de ${horas} hora${horas === 1 ? '' : 's'} quedó registrada.`;
    await this.avisarClienteWeb(servicio, textoExtension);

    // Se relee porque los totales los recalcula un trigger de la base.
    return (
      (await this.serviciosRepository.findOne({ where: { id: servicioId } })) ??
      servicio
    );
  }

  /** Registra primero la emergencia en el núcleo; los canales solo notifican. */
  async activatePanic(
    servicioId: string,
    actorUserId: string,
  ): Promise<{ eventId: string; registeredAt: Date }> {
    const servicio = await this.serviciosRepository.findOne({
      where: { id: servicioId },
      relations: { empleada: { usuario: true }, jefe: true },
    });
    if (!servicio) throw new NotFoundException('Servicio no encontrado');
    if (servicio.empleada?.usuarioId !== actorUserId) {
      throw new ForbiddenException('Este servicio no es tuyo');
    }
    const state = this.serviceOperations.currentState(servicio);
    if (state !== 'en_curso') {
      throw new ConflictException(
        'El botón de pánico solo está disponible durante un servicio activo',
      );
    }

    const registeredAt = new Date();
    const event = await this.serviceOperations.recordEvent(
      servicio.id,
      'SERVICE_PANIC_ACTIVATED',
      { userId: actorUserId, type: 'empleada' },
      {
        priority: 'critical',
        registeredAt: registeredAt.toISOString(),
        operationalState: state,
        location: {
          lat: servicio.empleada?.ubicacionLat ?? null,
          lng: servicio.empleada?.ubicacionLng ?? null,
          updatedAt: servicio.empleada?.ultimaUbicacionAt ?? null,
        },
        serviceLocation: {
          name: servicio.locationNameSnapshot ?? null,
          address: servicio.locationAddressSnapshot ?? null,
          room: servicio.habitacion ?? null,
        },
      },
    );
    const notification = {
      type: 'SERVICE_PANIC_ACTIVATED',
      priority: 'critical',
      data: {
        serviceId: servicio.id,
        eventId: event.id,
        employeeId: servicio.empleadaId,
        registeredAt,
      },
    };
    this.realtimeEventsService.emitToBoss(servicio.jefeId, notification);
    this.realtimeEventsService.emitToEmployee(
      servicio.empleadaId,
      notification,
    );
    await this.avisar(servicio.jefeId, {
      titulo: 'EMERGENCIA EN SERVICIO',
      cuerpo: 'La empleada activó el botón de pánico. Abre el servicio ahora.',
      url: '/jefe',
      tag: `panico-${servicio.id}`,
      requireInteraction: true,
      relatedEntityId: servicio.id,
      dedupeKey: `boss:SERVICE_PANIC_ACTIVATED:${servicio.id}:event`,
    });
    return { eventId: event.id, registeredAt };
  }

  async rechazar(id: string, jefeId: string): Promise<Servicios> {
    const servicio = await this.serviciosRepository.findOne({
      where: { id },
      relations: { empleada: true, jefe: true, cliente: true },
    });

    if (!servicio) {
      throw new NotFoundException('Servicio no encontrado');
    }

    if (servicio.estado !== 'pendiente') {
      throw new ConflictException(
        'El servicio ya no está pendiente de aprobación',
      );
    }

    // Validar que el usuario sea jefe o admin
    const user = await this.serviciosRepository.manager
      .getRepository(Usuarios)
      .findOne({
        where: { id: jefeId },
      });

    if (!user || (user.rol !== 'jefe' && user.rol !== 'admin')) {
      throw new ConflictException(
        'No tienes permisos para autorizar este servicio',
      );
    }
    this.assertActorCanManageService(servicio, user);

    // 1. Actualizar estado del servicio a 'cancelado', tambien de forma
    // condicionada: dos toques seguidos en "Rechazar" mandaban dos veces el
    // aviso al cliente y borraban dos veces el tema del grupo.
    servicio.jefeId = jefeId;
    servicio.motivoCancelacion = 'rechazado_por_jefe';
    servicio.canceladoPorUserId = jefeId;
    servicio.canceladoAt = new Date();
    const gano = await this.transicionarEstado(
      servicio.id,
      'pendiente',
      'cancelado',
      {
        jefeId,
        motivoCancelacion: servicio.motivoCancelacion,
        canceladoPorUserId: jefeId,
        canceladoAt: servicio.canceladoAt,
      },
    );
    if (!gano) {
      throw new ConflictException(
        'El servicio ya no está pendiente de aprobación',
      );
    }
    servicio.estado = 'cancelado';

    // Una reserva rechazada no vuelve disponible a quien aún sigue en servicio.
    const activeService = await this.serviciosRepository.findOne({
      where: { empleadaId: servicio.empleadaId, estado: 'en_curso' },
    });
    if (servicio.empleadaId && !activeService) {
      await this.serviciosRepository.manager
        .getRepository(Empleadas)
        .update(servicio.empleadaId, { disponible: true });
    }

    // 2. Notificar a Jefes via SSE
    this.realtimeEventsService.emitToBoss(servicio.jefeId, {
      type: 'service_rejected',
      data: { id: servicio.id },
    });

    // 3. Notificar al cliente en su chat web
    const respaldoRechazo = 'Qué pena contigo, esta vez no voy a poder ir';
    const redactarRechazo = unaVez(() =>
      this.aiMessageService.generate(
        'service_rejected',
        { employeeName: servicio.empleada?.nombreArtistico },
        respaldoRechazo,
      ),
    );
    await this.avisarClienteWeb(servicio, redactarRechazo, {
      respaldo: respaldoRechazo,
    });

    return servicio;
  }

  async recalculateScheduledSuccessor(activeServiceId: string): Promise<void> {
    const active = await this.serviciosRepository.findOneBy({
      id: activeServiceId,
    });
    if (!active) return;
    const next = await this.serviciosRepository.findOne({
      where: [
        { servicioPrevioId: active.id, estado: 'pendiente' },
        { servicioPrevioId: active.id, estado: 'agendado' },
      ],
      relations: { cliente: true, empleada: true },
    });
    if (!next) return;
    const availableAt = this.estimatedEnd(active) ?? new Date();
    next.horaDisponibilidadEstimada = availableAt;
    next.horaInicioEstimada = new Date(
      availableAt.getTime() + this.travelMinutes(active, next) * 60_000,
    );
    await this.serviciosRepository.save(next);
    this.realtimeEventsService.emitToBoss(next.jefeId, {
      type: 'scheduled_service_eta_updated',
      data: next,
    });
    const eta = next.horaInicioEstimada.toLocaleTimeString(APP_LOCALE, {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: APP_TIME_ZONE,
    });
    const respaldoEta = `Soy el asistente de la agencia. La cita anterior se extendió; la nueva hora aproximada de llegada de ${next.empleada?.nombreArtistico || 'la empleada'} es ${eta}.`;
    const redactarEta = unaVez(() =>
      this.aiMessageService.generateAgencyMessage(
        'scheduled_eta_updated',
        { employeeName: next.empleada?.nombreArtistico, eta },
        respaldoEta,
      ),
    );
    // Lo redacta la IA como agencia: el respaldo fijo, adaptado, es lo que
    // queda si su texto dice algo que en la web no se dice.
    await this.avisarClienteWeb(next, redactarEta, { respaldo: respaldoEta });
  }

  async activateScheduledSuccessor(
    completedServiceId: string,
  ): Promise<{ hasSuccessor: boolean; sameLocation: boolean }> {
    const completed = await this.serviciosRepository.findOneBy({
      id: completedServiceId,
    });
    if (!completed) return { hasSuccessor: false, sameLocation: false };
    const next = await this.serviciosRepository.findOne({
      where: { servicioPrevioId: completed.id, estado: 'agendado' },
      relations: { cliente: true, empleada: { usuario: true }, jefe: true },
    });
    if (!next) return { hasSuccessor: false, sameLocation: false };

    const sameLocation = Boolean(
      completed.presetLocationId &&
      next.presetLocationId === completed.presetLocationId,
    );
    if (sameLocation) {
      next.estado = 'en_curso';
      next.horaInicioServicio = new Date();
      next.servicioPrevioId = null;
      next.horaDisponibilidadEstimada = next.horaInicioServicio;
      next.horaInicioEstimada = next.horaInicioServicio;
      await this.serviciosRepository.save(next);
      await this.notifyScheduledServiceStarted(next.id);
      const respaldoDisponible = `Soy el asistente de la agencia. ${next.empleada?.nombreArtistico || 'La empleada'} ya está disponible y se encuentra en la misma ubicación.`;
      const redactarDisponible = unaVez(() =>
        this.aiMessageService.generateAgencyMessage(
          'employee_available',
          { employeeName: next.empleada?.nombreArtistico },
          respaldoDisponible,
        ),
      );
      await this.avisarClienteWeb(next, redactarDisponible, {
        respaldo: respaldoDisponible,
      });
    } else {
      const provider = next.transporteAgendado ?? 'chofer';
      const trip = await this.viajesRepository.save(
        this.viajesRepository.create({
          servicioId: next.id,
          choferId: null,
          tipo: 'ida',
          zona: 'domicilio',
          tarifa: provider === 'uber' ? 0 : this.driverPayoutFor(next),
          driverPayout: provider === 'uber' ? 0 : this.driverPayoutFor(next),
          estado: provider === 'uber' ? 'aceptado' : 'notificado',
          proveedorTransporte: provider,
        }),
      );
      if (provider === 'chofer') {
        await this.dispatchViaje(trip.id);
        // El reparto ya avisa al chofer; a ella solo hay que decirle que su
        // siguiente servicio arranco y que el chofer se le notificara.
        await this.avisar(next.empleada?.usuarioId, {
          titulo: 'Tu siguiente servicio está listo',
          cuerpo: 'Te avisaremos cuando tu chofer vaya en camino.',
          url: '/empleada/portal',
          tag: `servicio-${next.id}`,
          requireInteraction: true,
          relatedEntityId: next.id,
          dedupeKey: `employee:scheduled_successor_transport:${trip.id}`,
        });
      } else {
        /*
         * Con Uber alguien tiene que pedirlo ya: antes salia al tema del grupo
         * del jefe con el enlace, que no se porta. El enlace lo arma el panel.
         */
        await this.avisar(next.jefeId, {
          titulo: 'Pide el Uber del siguiente servicio',
          cuerpo: 'La modelo terminó el servicio anterior. Toca para pedirlo.',
          url: '/jefe',
          tag: `siguiente-${next.id}`,
          requireInteraction: true,
          relatedEntityId: next.id,
          dedupeKey: `boss:scheduled_successor_uber:${trip.id}`,
        });
        await this.avisar(next.empleada?.usuarioId, {
          titulo: 'Tu siguiente servicio está listo',
          cuerpo: 'Tu transporte será en Uber. Toca para ver los detalles.',
          url: '/empleada/portal',
          tag: `servicio-${next.id}`,
          requireInteraction: true,
          relatedEntityId: next.id,
          dedupeKey: `employee:scheduled_successor_transport:${trip.id}`,
        });
      }
      const respaldoEnCamino = `Soy el asistente de la agencia. ${next.empleada?.nombreArtistico || 'La empleada'} terminó su servicio anterior y ahora va en camino.`;
      const redactarEnCamino = unaVez(() =>
        this.aiMessageService.generateAgencyMessage(
          'employee_en_route',
          { employeeName: next.empleada?.nombreArtistico },
          respaldoEnCamino,
        ),
      );
      await this.avisarClienteWeb(next, redactarEnCamino, {
        respaldo: respaldoEnCamino,
      });
    }
    this.realtimeEventsService.emitToBoss(next.jefeId, {
      type: sameLocation
        ? 'scheduled_service_started'
        : 'scheduled_service_transport_started',
      data: next,
    });
    return { hasSuccessor: true, sameLocation };
  }

  /**
   * Avisa a la modelo de que el servicio encadenado ya empezo en el mismo
   * sitio. Cerrar y agregar extras los hace desde `/empleada/servicio`; el
   * texto no lleva cliente ni notas porque se lee en la pantalla de bloqueo.
   */
  async notifyScheduledServiceStarted(serviceId: string): Promise<void> {
    const service = await this.serviciosRepository.findOne({
      where: { id: serviceId },
      relations: { empleada: true },
    });
    if (!service) return;
    await this.avisar(service.empleada?.usuarioId, {
      titulo: 'Tu siguiente servicio ya empezó',
      cuerpo: 'Es en el mismo lugar. Toca para verlo.',
      url: '/empleada/servicio',
      tag: `servicio-${service.id}`,
      requireInteraction: true,
      relatedEntityId: service.id,
      dedupeKey: `employee:scheduled_service_started:${service.id}`,
    });
  }

  onModuleInit() {
    // Check every 60 seconds
    this.maintenanceInterval = setInterval(() => {
      void this.ejecutarConLock(
        ADVISORY_LOCKS.serviceExtensionCheck,
        'revisando servicios activos para prorroga',
        () => this.checkActiveServicesForExtension(),
      );
      void this.ejecutarConLock(
        ADVISORY_LOCKS.returnTransportReminders,
        'revisando recordatorios de transporte de regreso',
        () => this.processReturnTransportReminders(),
      );
      this.sweepExpiredDispatchOffers().catch((err: unknown) =>
        this.logger.error(
          `Error barriendo ofertas de viaje vencidas: ${describeError(err)}`,
        ),
      );
      // Cada reintento puede mandar una oferta: sin el lock, dos replicas
      // ofrecerian el mismo viaje a dos choferes a la vez.
      void this.ejecutarConLock(
        ADVISORY_LOCKS.tripDispatchRetry,
        'reintentando el reparto de viajes sin chofer',
        () => this.sweepUnassignedDispatches(),
      );
    }, 60000);
    this.maintenanceInterval.unref?.();
  }

  /**
   * Corre un ciclo del intervalo bajo advisory lock: ambos avisan al personal y
   * no son idempotentes, asi que con dos replicas cada aviso salia duplicado.
   * Nunca rechaza: un fallo se registra y el siguiente tick reintenta.
   */
  async ejecutarConLock(
    clave: number,
    descripcion: string,
    tarea: () => Promise<void>,
  ): Promise<void> {
    try {
      await withAdvisoryLock(
        this.serviciosRepository.manager.connection,
        clave,
        tarea,
      );
    } catch (err: unknown) {
      this.logger.error(`Error ${descripcion}: ${describeError(err)}`);
    }
  }

  onModuleDestroy() {
    if (this.maintenanceInterval) clearInterval(this.maintenanceInterval);
    for (const timeout of this.waitTimeouts.values()) clearTimeout(timeout);
    for (const timeout of this.dispatchTimeouts.values()) clearTimeout(timeout);
    this.waitTimeouts.clear();
    this.dispatchTimeouts.clear();
  }

  async checkActiveServicesForExtension() {
    const activeServices = await this.serviciosRepository.find({
      where: {
        estado: 'en_curso',
        notificacionExtensionEnviada: false,
      },
      relations: { empleada: { usuario: true } },
    });

    const now = Date.now();
    for (const service of activeServices) {
      // Solo notificar si el metodo de pago es tarjeta o transferencia
      if (
        service.metodoPago !== 'tarjeta' &&
        service.metodoPago !== 'transferencia'
      ) {
        continue;
      }
      /*
       * Solo hace falta saber cuando empezo.
       */
      if (!service.horaInicioServicio) {
        continue;
      }

      const durationMs = Number(service.duracionPactadaHoras) * 60 * 60 * 1000;
      const endTime = service.horaInicioServicio.getTime() + durationMs;
      const notificationTime = endTime - 15 * 60 * 1000; // 15 minutes before scheduled end

      if (now >= notificationTime) {
        // Se marca con una sentencia condicionada: guardar la entidad leida un
        // minuto antes podia pisar cambios hechos entretanto, y con dos
        // replicas las dos pasaban el control y avisaban a la vez.
        const marcado = await this.serviciosRepository.update(
          { id: service.id, notificacionExtensionEnviada: false },
          { notificacionExtensionEnviada: true },
        );
        if (marcado.affected === 0) continue;

        try {
          // Nivel 1: la ventana para decidir es corta y ella esta trabajando.
          // La extension se pide desde el portal.
          await this.avisar(service.empleada?.usuarioId, {
            titulo: '¿Extiendes el servicio?',
            cuerpo: 'Termina en unos 15 minutos. Toca para decidir.',
            url: '/empleada/portal',
            tag: `extender-${service.id}`,
            requireInteraction: true,
            relatedEntityId: service.id,
            dedupeKey: `employee:extension_prompt:${service.id}`,
          });
        } catch (err) {
          this.logger.error(
            `Error avisando de la extensión a la empleada del servicio ${service.id}:`,
            err,
          );
        }
      }
    }
  }

  async dispatchViaje(viajeId: string): Promise<void> {
    this.clearDispatchTimeout(viajeId);

    const viaje = await this.viajesRepository.findOne({
      where: { id: viajeId },
      relations: {
        servicio: {
          empleada: { usuario: true },
          cliente: true,
          jefe: true,
        },
        passengers: { employee: true },
      },
    });

    if (!viaje) {
      this.logger.error(`[dispatchViaje] Viaje ${viajeId} no encontrado.`);
      return;
    }

    // Si el viaje ya no está en estado "notificado", detenemos el despacho
    if (viaje.estado !== 'notificado') {
      return;
    }

    // El jefe o el admin pararon la busqueda: ni el temporizador, ni el barrido
    // ni un rechazo tardio pueden volver a ofrecer el viaje.
    if (viaje.repartoDetenidoAt) return;

    let searchLat: number;
    let searchLng: number;

    if (viaje.tipo === 'ida') {
      /*
       * Quien se recoge: la pasajera del viaje si es grupal, y si no tiene
       * posicion, la empleada del servicio. Se elige UNA persona (la primera
       * con coordenadas) para que la marca de tiempo que se evalua sea la de
       * las mismas coordenadas con las que se busca.
       */
      const candidatas = [
        viaje.passengers?.[0]?.employee,
        viaje.servicio?.empleada,
      ];
      const modelo =
        candidatas.find(
          (persona) =>
            persona?.ubicacionLat != null && persona?.ubicacionLng != null,
        ) ?? null;
      if (!modelo) {
        this.logger.error(
          `[dispatchViaje] Ubicación de empleada faltante para viaje ${viajeId}.`,
        );
        await this.esperarUbicacionDeLaModelo(
          viaje,
          candidatas.find(Boolean) ?? null,
          'No tenemos registrada la ubicación de la modelo. Esperamos a que la comparta para buscarle chofer.',
        );
        return;
      }
      /*
       * Una posicion vieja manda el viaje a quien esta cerca de donde estuvo la
       * modelo, no de donde esta. Se espera a que la comparta en lugar de
       * repartir a ciegas; el barrido reintenta cada pocos minutos.
       */
      if (!ubicacionEsFresca(modelo.ultimaUbicacionAt)) {
        this.logger.warn(
          `[dispatchViaje] Ubicación de la modelo vieja para viaje ${viajeId}.`,
        );
        await this.esperarUbicacionDeLaModelo(
          viaje,
          modelo,
          `La ubicación de la modelo es de hace más de ${MINUTOS_DE_UBICACION_FRESCA} minutos. Esperamos a que la comparta para buscarle chofer.`,
        );
        return;
      }
      searchLat = modelo.ubicacionLat as number;
      searchLng = modelo.ubicacionLng as number;
    } else {
      /*
       * La ubicacion del cliente es un dato del servicio, sin marca de tiempo:
       * solo se puede exigir que exista. La espera por posicion vieja es de la
       * modelo.
       */
      if (
        viaje.servicio?.ubicacionClienteLat == null ||
        viaje.servicio?.ubicacionClienteLng == null
      ) {
        this.logger.error(
          `[dispatchViaje] Ubicación de cliente faltante para viaje de regreso ${viajeId}.`,
        );
        await this.registrarEsperaDeReparto(
          viaje,
          'No tenemos registrada la ubicación del cliente, así que no podemos buscarle chofer para el regreso.',
        );
        return;
      }
      searchLat = viaje.servicio.ubicacionClienteLat;
      searchLng = viaje.servicio.ubicacionClienteLng;
    }

    // Obtener lista de IDs de choferes ya notificados en este viaje
    const notificadosIds: string[] = Array.isArray(viaje.choferesNotificados)
      ? viaje.choferesNotificados
      : [];

    const reclamo = await this.reclamarOferta(
      viajeId,
      searchLat,
      searchLng,
      notificadosIds,
    );

    // Otro reparto, el jefe o el chofer movieron el viaje mientras tanto: no
    // hay nada que ofrecer ni nada que contar como intento fallido.
    if (reclamo.resultado === 'viaje_no_disponible') return;

    if (reclamo.resultado === 'sin_chofer') {
      /*
       * El desglose se pide aqui, que es el camino por el que de verdad se
       * reparte.
       *
       * Existia desde antes, pero colgaba de una consulta que ya no se usa:
       * cuando el reparto real no encontraba a nadie, en el registro solo
       * quedaba "No hay choferes disponibles" y habia que ir a la base a mirar
       * cual de las condiciones fallaba.
       */
      await explicarFaltaDeChoferes(this.choferesRepository, this.logger, {
        choferesYaNotificados: notificadosIds,
        viajeId,
      });
      await this.avisarChoferesSinUbicacion(viajeId);
      await this.registrarEsperaDeReparto(viaje);
      return;
    }

    /*
     * Desde aqui el viaje ya es del chofer en la base. Todo lo que sigue
     * (evento, push, temporizador) se hace despues del commit: emitir antes
     * podia avisar de una oferta que la transaccion luego deshacia.
     */
    const nearestDriver = reclamo.chofer;

    /*
     * Que la oferta aparezca en el portal sin tener que recargar.
     *
     * Salia por el chat y por el aviso push, pero al canal del chofer no se
     * emitia nada: quien tenia el portal abierto no veia la tarjeta hasta que
     * recargaba a mano, y en la aplicacion instalada no hay ni ese gesto. La
     * oferta caduca sola, y enterarse tarde es lo mismo que no enterarse.
     */
    this.realtimeEventsService.emitToDriver(nearestDriver.id, {
      type: 'trip_offered',
      data: { tripId: viaje.id, servicioId: viaje.servicioId },
    });

    /*
     * Aviso push de la oferta.
     *
     * Es el aviso que mas cuesta perderse de todo el sistema: la oferta caduca
     * sola, y un chofer que no la ve a tiempo deja el viaje sin cubrir. Es el
     * unico aviso de la oferta.
     *
     * En su propio try/catch: el viaje ya esta ofrecido; que falle el push no
     * puede deshacer eso.
     */
    try {
      await this.notificationsService.notificar(nearestDriver.usuarioId, {
        titulo: 'Viaje disponible',
        cuerpo: 'Tienes una oferta que caduca pronto. Toca para responder.',
        url: '/chofer/portal',
        tag: `oferta-${viajeId}`,
        requireInteraction: true,
        relatedEntityId: viajeId,
        dedupeKey: `driver:trip_offered:${viajeId}:${nearestDriver.id}`,
      });
    } catch (pushErr) {
      this.logger.error(
        'Error enviando el aviso push de la oferta al chofer:',
        pushErr,
      );
    }

    // El vencimiento ya esta en la base (lo escribio el reclamo): el
    // setTimeout es la via rapida, pero si el proceso se reinicia antes de
    // dispararlo, `sweepExpiredDispatchOffers` recoge la oferta.
    const timeout = setTimeout(() => {
      void (async () => {
        try {
          const checkViaje = await this.viajesRepository.findOne({
            where: { id: viajeId },
          });
          if (
            checkViaje &&
            checkViaje.estado === 'notificado' &&
            checkViaje.choferId === nearestDriver.id
          ) {
            this.logger.log(
              `[dispatchViaje] Oferta expirada por timeout para viaje ${viajeId}, chofer ${nearestDriver.id}`,
            );
            await this.expirarOfertaYContinuar(viajeId, nearestDriver.id);
          }
        } catch (timeoutErr) {
          this.logger.error(
            `[dispatchViaje] Error en timeout de viaje ${viajeId}:`,
            timeoutErr,
          );
        }
      })();
    }, this.ofertaTtlMs());
    this.dispatchTimeouts.set(viajeId, timeout);
    this.logger.log(
      `[dispatchViaje] Timeout establecido para viaje ${viajeId}`,
    );
  }

  /** Cuanto vive una oferta ante un chofer, configurable por entorno. */
  private ofertaTtlMs(): number {
    const segundos = Number(
      this.configService.get<number>('DRIVER_OFFER_TTL_SECONDS'),
    );
    return (
      (Number.isFinite(segundos) && segundos > 0
        ? segundos
        : DISPATCH_OFFER_TTL_DEFAULT_SECONDS) * 1000
    );
  }

  /**
   * Elige al chofer y le deja el viaje, todo en una transaccion.
   *
   * Dos repartos a la vez (los viajes de un servicio grupal salen con
   * `Promise.all`) leian la misma lista, elegian al mismo chofer mas cercano y
   * le ofrecian los dos viajes. El lock transaccional serializa el tramo
   * "elegir y escribir": el segundo reparto empieza cuando el primero ya hizo
   * commit, ve su oferta viva y pasa al siguiente chofer.
   *
   * El orden vive en SQL y no en memoria: siempre gana el elegible mas cercano.
   * La calificacion solo desempata dentro de un mismo tramo de
   * `DISPATCH_TIE_KM` (una diferencia que en ciudad no justifica saltarse al
   * mas cercano), y luego el id, para que el orden sea estable entre llamadas.
   */
  private async reclamarOferta(
    viajeId: string,
    lat: number,
    lng: number,
    notificadosIds: string[],
  ): Promise<
    | { resultado: 'ofrecida'; chofer: Choferes }
    | { resultado: 'sin_chofer' }
    | { resultado: 'viaje_no_disponible' }
  > {
    const ttlMs = this.ofertaTtlMs();
    return this.viajesRepository.manager.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock($1)', [
        ADVISORY_LOCKS.tripOfferClaim,
      ]);

      // Con el lock tomado: el viaje pudo moverse mientras esperabamos turno.
      const vigentes: unknown[] = await manager.query(
        `SELECT 1 FROM viajes
          WHERE id = $1 AND estado = 'notificado' AND chofer_id IS NULL
            AND reparto_detenido_at IS NULL`,
        [viajeId],
      );
      if (vigentes.length === 0) return { resultado: 'viaje_no_disponible' };

      const query = manager
        .getRepository(Choferes)
        .createQueryBuilder('chofer')
        .innerJoinAndSelect('chofer.usuario', 'usuario')
        .where('chofer.disponible = :disponible', { disponible: true })
        .andWhere('usuario.activo = :usuarioActivo', { usuarioActivo: true })
        // Quien cerro su jornada no vuelve a estar libre en un rato: no se le
        // ofrecen viajes hasta que la reabra.
        .andWhere('usuario.enJornada = :enJornada', { enJornada: true })
        .andWhere('chofer.ubicacionLat IS NOT NULL')
        .andWhere('chofer.ubicacionLng IS NOT NULL')
        // Una posicion vieja ordena mal por cercania: se le ofreceria el viaje
        // a quien ya no esta ahi. `modo_bot` ya no cuenta: todos los choferes
        // reciben la oferta en la plataforma.
        .andWhere(sqlUbicacionFresca('chofer'));
      query.andWhere(
        `NOT EXISTS (
        SELECT 1 FROM disciplinary_sanctions ds
        WHERE ds.subject_type = 'driver'
          AND ds.subject_id = chofer.id
          AND ds.status = 'active'
          AND ds.starts_at <= now()
          AND (ds.type = 'permanent_ban' OR ds.ends_at > now())
      )`,
      );
      // `disponible` solo baja al ACEPTAR, asi que un chofer con una oferta
      // viva de otro viaje sigue figurando libre. Sin esta exclusion, dos
      // viajes simultaneos se ofrecian al mismo chofer.
      query.andWhere(
        `NOT EXISTS (
        SELECT 1 FROM viajes vo
        WHERE vo.estado = 'notificado' AND vo.chofer_id = chofer.id
      )`,
      );

      /*
       * Turnos: un chofer sin ningún turno asignado sigue elegible siempre
       * (compatibilidad con quien no usa el sistema de turnos). Uno que sí tiene
       * turnos asignados solo es elegible si ahora mismo está dentro de uno de
       * ellos.
       *
       * La condición sale de `turno-vigente.ts` en vez de estar escrita aquí: el
       * diagnóstico de "no hay choferes disponibles" tiene que aplicar
       * exactamente la misma, y con dos copias la del diagnóstico acabaría
       * mintiendo sobre lo que hace esta.
       */
      const { currentTime, currentDow, yesterdayDow } = momentoDeTurno();
      query
        .andWhere(sqlTurnoVigente('chofer'))
        .setParameter('currentTime', currentTime)
        .setParameter('currentDow', currentDow)
        .setParameter('yesterdayDow', yesterdayDow);

      if (notificadosIds.length > 0) {
        query.andWhere('chofer.id NOT IN (:...notificadosIds)', {
          notificadosIds,
        });
      }

      const distanciaSql =
        'calcular_distancia_haversine(:lat, :lng, CAST(chofer.ubicacion_lat AS double precision), CAST(chofer.ubicacion_lng AS double precision))';
      const result = await query
        .select([
          'chofer.id',
          // Sin `usuarioId` el aviso push de la oferta se mandaba a `undefined`
          // y nunca llegaba al chofer: `.select` sustituye al join con el usuario.
          'chofer.usuarioId',
          'chofer.nombre',
          'chofer.telefono',
          'chofer.ubicacionLat',
          'chofer.ubicacionLng',
        ])
        .addSelect(distanciaSql, 'distancia')
        .addSelect(`FLOOR(${distanciaSql} / :tieKm)`, 'tramo')
        .addSelect(
          `COALESCE((
             SELECT AVG(stars) FROM interaction_ratings
             WHERE direction = 'employee_to_driver' AND driver_id = chofer.id
           ), 2.5) / 5 * 100
           - COALESCE((
             SELECT COUNT(*) FROM conduct_reports
             WHERE subject_type = 'driver' AND subject_id = chofer.id AND outcome = 'confirmado'
               AND created_at >= now() - interval '90 days'
           ), 0) * 8`,
          'score',
        )
        .setParameter('lat', lat)
        .setParameter('lng', lng)
        .setParameter('tieKm', DISPATCH_TIE_KM)
        .orderBy('tramo', 'ASC')
        .addOrderBy('score', 'DESC')
        .addOrderBy('distancia', 'ASC')
        .addOrderBy('chofer.id', 'ASC')
        .limit(1)
        .getRawAndEntities();

      const elegido = result.entities[0];
      if (!elegido) return { resultado: 'sin_chofer' };

      // Una sola sentencia: chofer, vencimiento, lista de notificados, hora y
      // contador de reintentos cambian juntos o no cambian. La condicion del
      // WHERE es la que decide la carrera, no la lectura de arriba.
      const escrito = await manager
        .createQueryBuilder()
        .update(Viajes)
        .set({
          choferId: elegido.id,
          ofertaExpiraEn: new Date(Date.now() + ttlMs),
          choferesNotificados: [...notificadosIds, elegido.id],
          horaNotificacion: new Date(),
          // Con chofer ofrecido, la cuenta de reintentos empieza de nuevo.
          repartoReintentos: 0,
          repartoUltimoIntentoAt: null,
        })
        .where('id = :viajeId AND estado = :estado AND chofer_id IS NULL', {
          viajeId,
          estado: 'notificado',
        })
        .execute();
      if (escrito.affected !== 1) return { resultado: 'viaje_no_disponible' };

      return { resultado: 'ofrecida', chofer: elegido };
    });
  }

  /**
   * El reparto no puede buscar porque falta (o es vieja) la ubicacion de la
   * modelo: se le pide por push que la comparta, por Telegram o desde su portal.
   *
   * El push va en el primer intento y con llave por viaje: el barrido reintenta
   * cada pocos minutos y no hay por que insistirle en cada vuelta. El tag es el
   * mismo del aviso periodico de ubicacion (`ubicacion-modelo`) para que los dos
   * se reemplacen en su pantalla en vez de apilarse.
   *
   * Si la modelo tiene Telegram y dejo de compartir, el motivo que ve el jefe lo
   * dice: es lo que explica por que el viaje espera.
   */
  private async esperarUbicacionDeLaModelo(
    viaje: Viajes,
    modelo: Empleadas | null,
    motivo: string,
  ): Promise<void> {
    const intentos = await this.registrarEsperaDeReparto(
      viaje,
      motivo + (await this.motivoPorTelegram(modelo?.id)),
    );
    if (intentos <= 1) {
      await this.avisar(modelo?.usuarioId, {
        titulo: 'Comparte tu ubicación',
        cuerpo:
          'Necesitamos tu ubicación para asignarte chofer. Compártela en tiempo real en Telegram o abre tu portal y compártela.',
        url: '/empleada/portal',
        tag: 'ubicacion-modelo',
        requireInteraction: true,
        relatedEntityId: viaje.id,
        dedupeKey: `employee:compartir_ubicacion:${viaje.id}`,
      });
    }
  }

  /**
   * Lo que se añade al motivo de la espera cuando la modelo comparte (o debia
   * compartir) por Telegram. Cadena vacia si no aplica o si la consulta falla:
   * es un matiz del motivo, no puede estorbar al reparto.
   *
   * Usa el silencio maximo permitido y no el configurado: si el reparto ya
   * descarto la posicion es porque tiene mas de 15 minutos, y a esas alturas
   * cualquier umbral configurado ya se cumplio.
   */
  private async motivoPorTelegram(
    empleadaId: string | undefined,
  ): Promise<string> {
    if (!empleadaId) return '';
    try {
      const [fila]: Array<{
        chat_id: string | null;
        bloqueado_at: Date | null;
        live_mensaje_id: string | null;
        live_inicio_at: Date | null;
        live_periodo_s: number | null;
        detenida_at: Date | null;
        ultimo_update_at: Date | null;
      }> = await this.serviciosRepository.manager.query(
        `SELECT chat_id, bloqueado_at, live_mensaje_id, live_inicio_at,
                live_periodo_s, detenida_at, ultimo_update_at
           FROM vinculos_telegram WHERE empleada_id = $1`,
        [empleadaId],
      );
      if (!fila) return '';
      const fecha = (valor: Date | null) => (valor ? new Date(valor) : null);
      const { estado, motivo } = estadoDeUbicacionTelegram(
        {
          chatId: fila.chat_id,
          bloqueadoAt: fecha(fila.bloqueado_at),
          liveMensajeId: fila.live_mensaje_id,
          liveInicioAt: fecha(fila.live_inicio_at),
          livePeriodoS: fila.live_periodo_s,
          detenidaAt: fecha(fila.detenida_at),
          ultimoUpdateAt: fecha(fila.ultimo_update_at),
        },
        SILENCIO_MAXIMO_MIN,
      );
      if (estado === 'bloqueado') {
        return ' La modelo bloqueó el bot de Telegram.';
      }
      if (estado === 'sin_compartir' && motivo !== 'nunca') {
        return ' La modelo dejó de compartir su ubicación en Telegram.';
      }
      return '';
    } catch {
      return '';
    }
  }

  /**
   * Cuenta un intento del reparto que no pudo ofrecer el viaje y avisa al jefe:
   * del motivo en el primero, y de que se agotaron al llegar al tope. Los
   * reintentos intermedios son silenciosos para no llenar su pantalla.
   *
   * Registrar el intento es lo que mantiene vivo al viaje: el barrido solo
   * recoge los que tienen `reparto_ultimo_intento_at`, y sin el, un viaje que
   * espera una ubicacion se quedaba parado para siempre.
   */
  private async registrarEsperaDeReparto(
    viaje: Viajes,
    motivo?: string,
  ): Promise<number> {
    const intentos = await this.registrarIntentoSinChofer(viaje.id);
    if (intentos >= REPARTO_MAX_INTENTOS) {
      await this.notifyDispatchRetriesExhausted(viaje, intentos);
    } else if (intentos <= 1) {
      await this.notifyNoDriversAvailable(viaje, motivo);
    }
    return intentos;
  }

  /**
   * Avisa al jefe que el despacho de un viaje se detuvo, con el motivo exacto.
   *
   * Antes solo se usaba cuando de verdad no habia choferes disponibles; ahora
   * tambien cubre la falta de ubicacion (de la empleada o del cliente), que
   * antes dejaba el viaje mudo sin avisar a nadie. El texto por defecto
   * mantiene el mensaje original para no cambiar el caso que ya funcionaba.
   */
  /**
   * Avisa a los choferes que estan libres y en jornada pero que el reparto no
   * puede ver porque su ubicacion es vieja (portal cerrado o sin permiso).
   *
   * Es la causa mas comun de "no le llegan los viajes": el chofer cree que esta
   * conectado y el reparto lo da por ilocalizable. Con un aviso por chofer y
   * hora (la llave de dedupe) no se le insiste mientras el viaje sigue sin
   * cubrirse. Nunca lanza: es accesorio del reparto.
   */
  private async avisarChoferesSinUbicacion(viajeId: string): Promise<void> {
    try {
      const filas: Array<{ usuario_id: string; id: string }> =
        await this.choferesRepository.query(
          `SELECT c.id, c.usuario_id
             FROM choferes c
             JOIN usuarios u ON u.id = c.usuario_id
            WHERE c.disponible = true
              AND u.activo = true
              AND u.en_jornada = true
              AND NOT ${sqlUbicacionFresca('c')}`,
        );
      const hora = new Date().toISOString().slice(0, 13);
      for (const fila of filas) {
        await this.avisar(fila.usuario_id, {
          titulo: 'Abre tu portal para recibir viajes',
          cuerpo:
            'Hay un viaje sin cubrir y no podemos ver tu ubicación. Abre el portal y comparte tu ubicación.',
          url: '/chofer/portal',
          tag: 'ubicacion-chofer',
          relatedEntityId: viajeId,
          dedupeKey: `driver:abrir_portal:${fila.id}:${hora}`,
        });
      }
    } catch (error) {
      this.logger.error(
        `No se pudo avisar a los choferes sin ubicacion reciente: ${describeError(error)}`,
      );
    }
  }

  private async notifyNoDriversAvailable(
    viaje: Viajes,
    motivo: string = `No se encontraron choferes disponibles para el viaje de ${viaje.tipo}.`,
  ): Promise<void> {
    /*
     * El motivo viaja en el evento para que el panel lo muestre: antes solo
     * salia en el tema del grupo del jefe, que no se porta.
     */
    const event = {
      type: 'no_drivers_available',
      data: {
        serviceId: viaje.servicioId,
        tripId: viaje.id,
        tripType: viaje.tipo,
        motivo,
      },
    };
    this.realtimeEventsService.emitToBoss(viaje.servicio.jefeId, event);

    // Nivel 1: ese viaje no lo cubre nadie si el jefe no lo resuelve a mano.
    await this.avisar(viaje.servicio.jefeId, {
      titulo: 'Sin choferes disponibles',
      cuerpo: 'Un viaje necesita transporte. Toca para resolverlo.',
      url: '/jefe',
      tag: `sin-chofer-${viaje.id}`,
      requireInteraction: true,
      relatedEntityId: viaje.id,
      dedupeKey: `boss:no_drivers_available:${viaje.servicioId}:event`,
    });
  }

  /**
   * Suma un intento fallido del reparto y devuelve cuantos lleva el viaje. En
   * una sola sentencia: el contador vive en la base porque el barrido corre en
   * mas de una replica.
   */
  private async registrarIntentoSinChofer(viajeId: string): Promise<number> {
    const resultado = await this.viajesRepository
      .createQueryBuilder()
      .update(Viajes)
      .set({
        repartoReintentos: () => 'reparto_reintentos + 1',
        repartoUltimoIntentoAt: () => 'now()',
      })
      .where('id = :viajeId', { viajeId })
      .returning('reparto_reintentos')
      .execute();
    const filas = resultado.raw as Array<{ reparto_reintentos: number }>;
    return Number(filas?.[0]?.reparto_reintentos ?? 1);
  }

  /**
   * Vuelve a repartir los viajes que se quedaron sin chofer porque en su
   * momento no habia ninguno al alcance. Solo toca los que ya fallaron una vez
   * (`reparto_ultimo_intento_at` no nulo) y esperan el intervalo entre
   * intentos; un viaje recien creado esta en su primer reparto y no entra.
   */
  async sweepUnassignedDispatches(): Promise<void> {
    const pendientes = await this.viajesRepository.find({
      where: {
        estado: 'notificado',
        choferId: IsNull(),
        repartoDetenidoAt: IsNull(),
        repartoReintentos: LessThan(REPARTO_MAX_INTENTOS),
        repartoUltimoIntentoAt: LessThanOrEqual(
          new Date(Date.now() - REPARTO_INTERVALO_REINTENTO_MS),
        ),
      },
      select: { id: true },
      order: { repartoUltimoIntentoAt: 'ASC' },
      take: 25,
    });

    for (const viaje of pendientes) {
      try {
        await this.dispatchViaje(viaje.id);
      } catch (error) {
        this.logger.warn(
          `No se pudo reintentar el reparto del viaje ${viaje.id}: ${describeError(
            error,
          )}`,
        );
      }
    }
  }

  /**
   * El jefe pide volver a buscar chofer tras agotarse los intentos. Reinicia el
   * contador (el barrido vuelve a recoger el viaje) y reparte de inmediato.
   * Solo vale para un viaje agotado: con chofer ofrecido o con intentos de
   * sobra no hay nada que reintentar y se rechaza en vez de duplicar ofertas.
   */
  async retryDispatch(tripId: string, actor: Usuarios): Promise<Viajes> {
    const viaje = await this.viajesRepository.findOne({
      where: { id: tripId },
      relations: { servicio: { empleada: true } },
    });
    if (!viaje) throw new NotFoundException('Viaje no encontrado');
    this.assertActorCanManageService(viaje.servicio, actor);
    // Reanudar una busqueda detenida a mano y reintentar una agotada son la
    // misma accion para el jefe: "volver a buscar".
    const detenido = Boolean(viaje.repartoDetenidoAt);
    if (!detenido && !repartoAgotado(viaje)) {
      throw new ConflictException(
        'El viaje no está detenido: ya tiene chofer o se sigue buscando uno',
      );
    }
    if (
      detenido &&
      (viaje.estado !== 'notificado' ||
        viaje.choferId ||
        viaje.proveedorTransporte !== 'interno')
    ) {
      throw new ConflictException('Este viaje ya no está buscando chofer');
    }
    /*
     * Tambien se vacia la lista de notificados: con ella llena, "volver a
     * buscar" solo podia ofrecerle el viaje a quien aun no lo habia visto, y un
     * viaje agotado es justo el que ya paso por todos. Vaciarla puede ofrecerlo
     * de nuevo a quien dejo vencer o rechazo la oferta; es lo que el jefe pide
     * al volver a buscar, y a esas alturas es mejor que dejarlo parado.
     */
    await this.viajesRepository.update(tripId, {
      repartoReintentos: 0,
      repartoUltimoIntentoAt: null,
      choferesNotificados: [],
      ...(detenido ? this.marcaDeBusquedaLibre() : {}),
    });
    if (detenido) {
      await this.serviceOperations.recordEvent(
        viaje.servicioId,
        'TRIP_SEARCH_RESUMED',
        { userId: actor.id, type: actor.rol === 'admin' ? 'admin' : 'jefe' },
        { tripId },
      );
    }
    await this.dispatchViaje(tripId);
    if (detenido) this.avisarCambioDeBusqueda(viaje, 'trip_search_resumed');
    const actualizado = await this.viajesRepository.findOne({
      where: { id: tripId },
      relations: { chofer: true },
    });
    if (!actualizado) throw new NotFoundException('Viaje no encontrado');
    return actualizado;
  }

  /** Columnas de la marca de busqueda detenida, en blanco. */
  private marcaDeBusquedaLibre() {
    return {
      repartoDetenidoAt: null,
      repartoDetenidoPor: null,
      repartoDetenidoPorNombre: null,
      repartoDetenidoMotivo: null,
    };
  }

  /** Refresca los paneles del jefe y del admin tras detener o reanudar. */
  private avisarCambioDeBusqueda(
    viaje: Viajes,
    type: 'trip_search_stopped' | 'trip_search_resumed',
  ): void {
    this.realtimeEventsService.emitToBoss(viaje.servicio?.jefeId, {
      type,
      data: { serviceId: viaje.servicioId, tripId: viaje.id },
    });
  }

  /**
   * Detiene a mano la busqueda de chofer de un viaje: suelta la oferta viva (el
   * chofer ve desaparecer su tarjeta), apaga el temporizador y deja la marca que
   * el reparto y los barridos respetan. NO cancela el servicio ni el viaje: sigue
   * `notificado` y sin chofer, y el jefe lo reanuda, lo pasa a Uber o lo asigna.
   *
   * Solo vale mientras nadie haya aceptado. Con el viaje aceptado o posterior
   * ya hay un chofer en camino y lo que corresponde es reasignar o cancelar, no
   * "dejar de buscar".
   *
   * Toma el mismo lock que `reclamarOferta`: sin el, un reparto que ya eligio
   * chofer podia escribir su oferta justo despues de la marca. El chofer no
   * queda ocupado por una oferta (`disponible` solo baja al aceptar), asi que
   * soltarla ya lo deja libre para el siguiente viaje.
   */
  async detenerBusquedaDeChofer(
    tripId: string,
    actor: Usuarios,
    motivo?: string,
  ): Promise<Viajes> {
    const viaje = await this.viajesRepository.findOne({
      where: { id: tripId },
      relations: { servicio: { empleada: true } },
    });
    if (!viaje) throw new NotFoundException('Viaje no encontrado');
    this.assertActorCanManageService(viaje.servicio, actor);

    const motivoLimpio = motivo?.trim().slice(0, 200) || null;
    const nombre = (actor.nombre ?? '').trim().slice(0, 120) || actor.rol;

    const choferConOferta = await this.viajesRepository.manager.transaction(
      async (manager) => {
        await manager.query('SELECT pg_advisory_xact_lock($1)', [
          ADVISORY_LOCKS.tripOfferClaim,
        ]);
        const actual = await manager.findOne(Viajes, {
          where: { id: tripId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!actual) throw new NotFoundException('Viaje no encontrado');
        if (actual.proveedorTransporte !== 'interno') {
          throw new ConflictException('Este viaje no usa chofer interno');
        }
        if (actual.estado !== 'notificado') {
          throw new ConflictException(
            'Un chofer ya aceptó este viaje: no se puede detener la búsqueda. Reasigna o cancela el viaje.',
          );
        }
        if (actual.repartoDetenidoAt) {
          throw new ConflictException('La búsqueda ya está detenida');
        }
        await manager.update(Viajes, tripId, {
          choferId: null,
          ofertaExpiraEn: null,
          repartoDetenidoAt: new Date(),
          repartoDetenidoPor: actor.id,
          repartoDetenidoPorNombre: nombre,
          repartoDetenidoMotivo: motivoLimpio,
        });
        await this.serviceOperations.recordEvent(
          actual.servicioId,
          'TRIP_SEARCH_STOPPED',
          { userId: actor.id, type: actor.rol === 'admin' ? 'admin' : 'jefe' },
          { tripId, motivo: motivoLimpio, choferConOferta: actual.choferId },
          manager,
        );
        return actual.choferId;
      },
    );

    this.clearDispatchTimeout(tripId);
    if (choferConOferta) {
      // Para que la tarjeta se vaya de su portal sin recargar.
      this.realtimeEventsService.emitToDriver(choferConOferta, {
        type: 'trip_offer_released',
        data: { tripId },
      });
    }
    this.avisarCambioDeBusqueda(viaje, 'trip_search_stopped');

    return (
      (await this.viajesRepository.findOne({
        where: { id: tripId },
        relations: { chofer: true },
      })) ?? viaje
    );
  }

  /**
   * Los intentos se agotaron: nadie tomara el viaje por su cuenta y el jefe
   * tiene que asignarlo a mano. Aviso propio (con su llave) para que no se
   * confunda con el primero ni lo oculte la deduplicacion.
   */
  private async notifyDispatchRetriesExhausted(
    viaje: Viajes,
    intentos: number,
  ): Promise<void> {
    const motivo = `Se agotaron los ${intentos} intentos de buscar chofer para el viaje de ${viaje.tipo}. Asigna uno a mano o usa un Uber.`;
    this.realtimeEventsService.emitToBoss(viaje.servicio.jefeId, {
      type: 'no_drivers_available',
      data: {
        serviceId: viaje.servicioId,
        tripId: viaje.id,
        tripType: viaje.tipo,
        motivo,
      },
    });
    await this.avisar(viaje.servicio.jefeId, {
      titulo: 'Viaje sin chofer',
      cuerpo:
        'Se agotaron los intentos de buscar chofer. Asigna uno a mano. Toca para resolverlo.',
      url: '/jefe',
      tag: `sin-chofer-agotado-${viaje.id}`,
      requireInteraction: true,
      relatedEntityId: viaje.id,
      dedupeKey: `boss:no_drivers_exhausted:${viaje.id}`,
    });
  }

  async expirarOfertaYContinuar(
    viajeId: string,
    choferId: string,
  ): Promise<void> {
    this.clearDispatchTimeout(viajeId);

    const viaje = await this.viajesRepository.findOne({
      where: { id: viajeId },
    });

    if (viaje && viaje.estado === 'notificado' && viaje.choferId === choferId) {
      /* Mismo motivo que en el rechazo: soltar el chofer con `update` y no con
       * `save`. Aqui el sintoma era mas callado --la oferta caducada seguia
       * figurando como suya-- pero es el mismo fallo. */
      if (!(await this.soltarOferta(viajeId, choferId))) return;
      /* Para que la tarjeta se vaya de su portal sin recargar. */
      this.realtimeEventsService.emitToDriver(choferId, {
        type: 'trip_offer_released',
        data: { tripId: viajeId },
      });

      await this.dispatchViaje(viajeId);
    }
  }

  /**
   * Suelta la oferta solo si sigue siendo de ese chofer, en una sola sentencia.
   *
   * La lectura previa no basta: el temporizador, el barrido y un doble toque del
   * chofer pueden llegar a la vez, pasar todos el mismo control y repartir el
   * viaje dos veces o contarle dos rechazos. Quien no consigue soltarla no
   * sigue adelante.
   */
  private async soltarOferta(
    viajeId: string,
    choferId: string,
  ): Promise<boolean> {
    const resultado = await this.viajesRepository.update(
      { id: viajeId, estado: 'notificado', choferId },
      { choferId: null, ofertaExpiraEn: null },
    );
    return resultado?.affected !== 0;
  }

  /**
   * Recoge las ofertas cuyo temporizador en memoria se perdio (despliegue,
   * reinicio, o el proceso que la creo no es el que sigue vivo). Sin esto el
   * viaje se quedaba en 'notificado' indefinidamente y nadie lo reasignaba.
   */
  private async sweepExpiredDispatchOffers(): Promise<void> {
    const expired = await this.viajesRepository.find({
      where: {
        estado: 'notificado',
        ofertaExpiraEn: LessThanOrEqual(new Date()),
      },
      select: { id: true, choferId: true },
      take: 50,
    });

    for (const viaje of expired) {
      if (!viaje.choferId) continue;
      try {
        await this.expirarOfertaYContinuar(viaje.id, viaje.choferId);
      } catch (error) {
        this.logger.warn(
          `No se pudo expirar la oferta del viaje ${viaje.id}: ${describeError(
            error,
          )}`,
        );
      }
    }
  }

  /**
   * Devuelve si la oferta era suya y se pudo rechazar.
   *
   * Con `void` el portal respondia "rechazado" incluso cuando el viaje ya no
   * era de ese chofer, y no habia forma de distinguir un rechazo de un toque
   * repetido sobre una tarjeta vieja.
   */
  async rechazarOfertaManual(
    viajeId: string,
    choferId: string,
  ): Promise<boolean> {
    const viaje = await this.viajesRepository.findOne({
      where: { id: viajeId },
    });

    if (viaje && viaje.estado === 'notificado' && viaje.choferId === choferId) {
      // Solo si la oferta es suya: el temporizador de la oferta de OTRO chofer
      // no se le puede apagar a quien toca un boton sobre una tarjeta vieja.
      this.clearDispatchTimeout(viajeId);
      /*
       * Se sueltan las columnas con un `update` y no guardando la entidad.
       *
       * Cuando el viaje se cargaba con la relacion `chofer`, TypeORM daba
       * precedencia al objeto de la relacion sobre la columna: poner
       * `viaje.choferId = null` y llamar a `save` volvia a escribir el chofer
       * que traia cargado, asi que el nulo se perdia sin ningun error.
       *
       * El efecto era que la oferta se quedaba pegada al mismo chofer: no
       * desaparecia de su portal, y cada vez que la rechazaba pasaba otra vez el
       * control de "esta oferta es tuya" y le contaba un rechazo mas. Tres
       * toques al mismo boton bastaban para llevarse la multa.
       */
      if (!(await this.soltarOferta(viajeId, choferId))) return false;
      /* Para que la tarjeta se vaya de su portal sin recargar. */
      this.realtimeEventsService.emitToDriver(choferId, {
        type: 'trip_offer_released',
        data: { tripId: viajeId },
      });

      // El conteo va aparte y aislado: avisar al chofer o multarlo no puede
      // retrasar ni impedir que la oferta salga al siguiente.
      await this.registrarRechazoDeChofer(choferId, viajeId).catch((err) => {
        this.logger.error(
          `Error registrando el rechazo del chofer ${choferId}:`,
          err,
        );
      });

      await this.dispatchViaje(viajeId);
      return true;
    }

    return false;
  }

  /**
   * Lleva la cuenta de ofertas rechazadas seguidas por un chofer.
   *
   * Rechazar una oferta suelta es normal: puede estar comiendo o quedarle
   * lejos. Tres seguidas ya no es circunstancial, y hasta ahora no dejaba
   * rastro: el viaje pasaba al siguiente chofer y nadie se enteraba de que uno
   * estaba rechazando todo.
   *
   * Al chofer se le avisa desde el primer rechazo con la cuenta que lleva, para
   * que la multa no le caiga por sorpresa. Al llegar al tope se aplica y el
   * contador vuelve a cero, de modo que la siguiente exige otra racha completa
   * en vez de multar en cada rechazo posterior.
   */
  private async registrarRechazoDeChofer(
    choferId: string,
    viajeId: string,
  ): Promise<void> {
    const choferes = this.serviciosRepository.manager.getRepository(Choferes);
    const chofer = await choferes.findOne({ where: { id: choferId } });
    if (!chofer) return;

    const seguidos = (chofer.rechazosConsecutivos ?? 0) + 1;
    const alcanzaElTope = seguidos >= DRIVER_REJECTION_LIMIT;

    await choferes.update(choferId, {
      rechazosConsecutivos: alcanzaElTope ? 0 : seguidos,
      ultimoRechazoAt: new Date(),
    });

    const multa = alcanzaElTope
      ? await this.disciplineService.applyDriverRejectionFine(
          choferId,
          seguidos,
          DRIVER_REJECTION_FINE,
        )
      : null;

    /*
     * El panel se entera de CADA rechazo, no solo del tercero: ver la racha
     * subir es lo que permite hablar con el chofer antes de que llegue la
     * multa.
     */
    this.realtimeEventsService.emitToJefes({
      type: 'driver.offer.rejected',
      choferId,
      choferNombre: chofer.nombre,
      rechazosSeguidos: seguidos,
      limite: DRIVER_REJECTION_LIMIT,
      multaAplicada: alcanzaElTope,
      montoMulta: alcanzaElTope ? DRIVER_REJECTION_FINE : null,
    });

    /*
     * Al chofer, por push. Va con `tipo` de sancion: es la advertencia de una
     * multa o la multa misma, y quien ya las silencio no espera esta. El
     * importe sale formateado en pesos mexicanos, como el resto del sistema.
     */
    const importe = DRIVER_REJECTION_FINE.toLocaleString(APP_LOCALE);
    await this.avisar(chofer.usuarioId, {
      titulo: alcanzaElTope
        ? 'Se aplicó una multa'
        : `Rechazaste ${seguidos} de ${DRIVER_REJECTION_LIMIT} ofertas`,
      cuerpo: alcanzaElTope
        ? `Rechazaste ${seguidos} ofertas seguidas: multa de $${importe}. El contador vuelve a cero.`
        : `Al llegar a ${DRIVER_REJECTION_LIMIT} seguidas se aplica una multa de $${importe}. Aceptar un viaje pone el contador en cero.`,
      url: '/chofer/portal',
      tag: `rechazos-${choferId}`,
      tipo: AVISO_SANCION,
      relatedEntityId: viajeId,
      dedupeKey: multa
        ? `driver:rejection_fine:${multa.id}`
        : `driver:offer_rejected:${viajeId}:${choferId}`,
    });
  }

  /**
   * Arranca el plazo de espera de la empleada, en memoria y respaldado en
   * base.
   *
   * El setTimeout resuelve el caso comun sin depender de un ciclo periodico;
   * la fecha guardada en `esperaExpiraAt` es la red de seguridad para cuando
   * el proceso que lo inicio se reinicia o cae, ya que `sweepExpiredWaits` la
   * usa para encontrar los que quedaron sin cancelar.
   */
  startWaitTimeout(servicioId: string, durationMs: number = 600000) {
    this.clearWaitTimeout(servicioId);

    const expiraAt = new Date(Date.now() + durationMs);
    this.serviciosRepository
      .update(servicioId, { esperaExpiraAt: expiraAt })
      .catch((err) =>
        this.logger.error(
          `No se pudo guardar el plazo de espera del servicio ${servicioId}:`,
          err,
        ),
      );

    const timeout = setTimeout(() => {
      void this.handleWaitTimeoutExpired(servicioId).catch((err) => {
        this.logger.error(
          `Error handling wait timeout for service ${servicioId}:`,
          err,
        );
      });
    }, durationMs);

    this.waitTimeouts.set(servicioId, timeout);
  }

  clearWaitTimeout(servicioId: string) {
    const existing = this.waitTimeouts.get(servicioId);
    if (existing) {
      clearTimeout(existing);
      this.waitTimeouts.delete(servicioId);
    }
    this.serviciosRepository
      .update(servicioId, { esperaExpiraAt: null })
      .catch((err) =>
        this.logger.error(
          `No se pudo limpiar el plazo de espera del servicio ${servicioId}:`,
          err,
        ),
      );
  }

  /**
   * Respaldo de `startWaitTimeout` para cuando su setTimeout en memoria no
   * llega a dispararse: un despliegue a mitad de la espera, o una replica
   * distinta a la que la inicio. Se puede llamar de mas sin riesgo:
   * `handleWaitTimeoutExpired` revisa el estado actual antes de cancelar
   * nada.
   */
  async sweepExpiredWaits(): Promise<void> {
    const vencidos = await this.serviciosRepository.find({
      where: {
        estado: 'en_curso',
        esperaExpiraAt: LessThanOrEqual(new Date()),
      },
      select: { id: true },
    });
    for (const servicio of vencidos) {
      await this.handleWaitTimeoutExpired(servicio.id).catch((err) =>
        this.logger.error(
          `Error en el barrido de esperas vencidas para el servicio ${servicio.id}:`,
          err,
        ),
      );
    }
  }

  /** Ventana 15 + 6 para responder una asignación, sin sanción automática. */
  async sweepEmployeeAcceptanceDeadlines(now = new Date()): Promise<void> {
    const due = await this.serviciosRepository.find({
      where: {
        operationalState: 'esperando_aceptacion_empleada',
        employeeAcceptanceExpiresAt: LessThanOrEqual(now),
      },
      relations: { empleada: { usuario: true } },
    });

    for (const service of due) {
      if (!service.employeeAcceptanceRemindedAt) {
        const nextDeadline = new Date(
          now.getTime() +
            ServiceOperationsService.EMPLOYEE_ACCEPTANCE_GRACE_MINUTES * 60_000,
        );
        const updated = await this.serviciosRepository
          .createQueryBuilder()
          .update(Servicios)
          .set({
            employeeAcceptanceRemindedAt: now,
            employeeAcceptanceExpiresAt: nextDeadline,
          })
          .where(
            'id = :id AND estado_operativo = :state AND aceptacion_empleada_recordada_at IS NULL',
            { id: service.id, state: 'esperando_aceptacion_empleada' },
          )
          .execute();
        if (!updated.affected) continue;

        await this.serviceOperations.recordEvent(
          service.id,
          'EMPLOYEE_ACCEPTANCE_REMINDER',
          { type: 'system' },
          { nextDeadline: nextDeadline.toISOString() },
        );
        await this.avisar(service.empleada?.usuarioId, {
          titulo: 'Responde tu servicio ahora',
          cuerpo: 'Quedan 6 minutos antes de avisar a coordinación.',
          url: '/empleada/servicio',
          tag: `aceptacion-${service.id}`,
          requireInteraction: true,
          relatedEntityId: service.id,
          dedupeKey: `employee:employee_acceptance_reminder:${service.id}:event`,
        });
        this.realtimeEventsService.emitToEmployee(service.empleadaId, {
          type: 'employee_acceptance_reminder',
          data: { serviceId: service.id, expiresAt: nextDeadline },
        });
        continue;
      }

      await this.serviceOperations.transition(
        service.id,
        'expirar',
        { type: 'system' },
        {
          eventType: 'EMPLOYEE_ACCEPTANCE_ESCALATED',
          patch: {
            employeeAcceptanceEscalatedAt: now,
            employeeAcceptanceExpiresAt: null,
          },
        },
      );
      await this.avisar(service.jefeId, {
        titulo: 'Servicio sin respuesta',
        cuerpo: 'La empleada no respondió; revisa el caso en el panel.',
        url: '/jefe',
        tag: `aceptacion-${service.id}`,
        requireInteraction: true,
        relatedEntityId: service.id,
        dedupeKey: `boss:employee_acceptance_escalated:${service.id}:event`,
      });
      this.realtimeEventsService.emitToEmployee(service.empleadaId, {
        type: 'employee_acceptance_escalated',
        data: { serviceId: service.id, escalatedAt: now },
      });
      this.realtimeEventsService.emitToBoss(service.jefeId, {
        type: 'employee_acceptance_escalated',
        data: { serviceId: service.id, escalatedAt: now },
      });
    }
  }

  /** Emite una sola vez el aviso cuando quedan 15 minutos o menos. */
  async sweepServicesEndingSoon(now = new Date()): Promise<void> {
    const active = await this.serviciosRepository.find({
      where: {
        operationalState: 'en_curso',
        endingSoonNotifiedAt: IsNull(),
      },
      relations: { cliente: true, empleada: { usuario: true } },
    });
    const threshold = now.getTime() + 15 * 60_000;

    for (const service of active) {
      const end = this.estimatedEnd(service);
      if (!end || end.getTime() <= now.getTime() || end.getTime() > threshold) {
        continue;
      }
      const updated = await this.serviciosRepository
        .createQueryBuilder()
        .update(Servicios)
        .set({ endingSoonNotifiedAt: now })
        .where('id = :id AND aviso_fin_proximo_at IS NULL', { id: service.id })
        .execute();
      if (!updated.affected) continue;

      await this.serviceOperations.recordEvent(
        service.id,
        'SERVICE_ENDING_SOON',
        { type: 'system' },
        { expectedEndAt: end.toISOString() },
      );
      const event = {
        type: 'SERVICE_ENDING_SOON',
        data: { serviceId: service.id, expectedEndAt: end },
      };
      this.realtimeEventsService.emitToEmployee(service.empleadaId, event);
      this.realtimeEventsService.emitToBoss(service.jefeId, event);
      if (service.clienteId) {
        this.realtimeEventsService.emitToClient(service.clienteId, event);
      }
      await Promise.all([
        this.avisar(service.empleada?.usuarioId, {
          titulo: 'Tu servicio termina pronto',
          cuerpo:
            'Faltan aproximadamente 15 minutos. Confirma si habrá extensión.',
          url: '/empleada/servicio',
          tag: `fin-proximo-${service.id}`,
          requireInteraction: true,
          relatedEntityId: service.id,
          dedupeKey: `employee:SERVICE_ENDING_SOON:${service.id}:event`,
        }),
        this.avisar(service.jefeId, {
          titulo: 'Prepara el transporte de regreso',
          cuerpo: 'Un servicio termina en aproximadamente 15 minutos.',
          url: '/jefe',
          tag: `fin-proximo-${service.id}`,
          requireInteraction: true,
          relatedEntityId: service.id,
          dedupeKey: `boss:SERVICE_ENDING_SOON:${service.id}:event`,
        }),
      ]);
      const textoFinProximo =
        'El servicio termina en aproximadamente 15 minutos. Si deseas extenderlo, indícaselo a la empleada.';
      await this.avisarClienteWeb(service, textoFinProximo);
    }
  }

  async handleWaitTimeoutExpired(servicioId: string): Promise<void> {
    this.clearWaitTimeout(servicioId);

    const servicio = await this.serviciosRepository.findOne({
      where: { id: servicioId },
      relations: {
        empleada: { usuario: true },
        cliente: true,
        viajes: true,
      },
    });

    if (!servicio || servicio.estado !== 'en_curso') {
      return;
    }

    /*
     * La espera de la version individual no se traduce a un grupo: cualquier
     * unidad que llega la arranca y cualquier recogida la limpia para todo el
     * servicio, y cancelarlo dejaba a las demas participantes ocupadas, las otras
     * unidades vivas y el dinero sin tocar. Aqui solo se avisa al jefe, que
     * decide a quien retirar.
     */
    if (servicio.serviceType === 'grupal') {
      await this.avisarUnidadEsperandoEnGrupo(servicio);
      return;
    }

    const viajeIda = servicio.viajes.find((v) => v.tipo === 'ida');
    if (
      !viajeIda ||
      viajeIda.estado === 'en_curso' ||
      viajeIda.estado === 'finalizado'
    ) {
      return;
    }

    this.logger.log(
      `[handleWaitTimeoutExpired] Expiró tiempo de espera para servicio ${servicioId}. Prórrogas usadas: ${servicio.prorrogasUsadas}`,
    );

    await this.cancelarServicioPorDemora(servicioId);
  }

  /**
   * Una unidad espera hace rato a una participante del grupo. El aviso lleva
   * clave por minuto para que una repeticion del barrido no lo duplique, y va en
   * su propio try/catch: no hay nada que deshacer si falla.
   */
  private async avisarUnidadEsperandoEnGrupo(servicio: Servicios) {
    this.realtimeEventsService.emitToBoss(servicio.jefeId, {
      type: 'group_unit_waiting',
      data: { serviceId: servicio.id },
    });
    await this.avisar(servicio.jefeId, {
      titulo: 'Una unidad espera a una participante',
      cuerpo:
        'Vence la espera de un grupo en curso. Decide si retiras a la participante.',
      url: '/jefe?tab=grupos',
      tag: `grupo-espera-${servicio.id}`,
      requireInteraction: true,
      relatedEntityId: servicio.id,
      dedupeKey: `group_unit_waiting:${servicio.id}:${Math.floor(Date.now() / 60_000)}`,
    });
  }

  async cancelarServicioPorDemora(servicioId: string): Promise<void> {
    const servicio = await this.serviciosRepository.findOne({
      where: { id: servicioId },
      relations: {
        empleada: { usuario: true },
        cliente: true,
        viajes: true,
      },
    });

    if (
      !servicio ||
      !['pendiente', 'agendado', 'en_curso'].includes(servicio.estado)
    )
      return;
    // Un grupo no se cancela por demora (ver `handleWaitTimeoutExpired`).
    if (servicio.serviceType === 'grupal') return;

    servicio.estado = 'cancelado';
    // La cancelacion por demora no tiene autor humano: queda como del sistema.
    servicio.motivoCancelacion = 'modelo_tardanza';
    servicio.canceladoPorUserId = null;
    servicio.canceladoAt = new Date();
    await this.serviciosRepository.save(servicio);

    const viajeIda = servicio.viajes.find((v) => v.tipo === 'ida');
    if (viajeIda) {
      viajeIda.estado = 'cancelado';
      await this.viajesRepository.save(viajeIda);
      await this.liberarChoferesDe([viajeIda]);

      if (viajeIda.choferId) {
        const chofer = await this.choferesRepository.findOne({
          where: { id: viajeIda.choferId },
          select: { id: true, usuarioId: true },
        });
        // Este se cae solo, sin que nadie lo decida: el chofer puede estar
        // esperando abajo sin saber que ya no hay a quien recoger.
        await this.avisar(chofer?.usuarioId, {
          titulo: 'Cancelaron el viaje',
          cuerpo: 'El servicio se canceló por la demora. Quedas libre.',
          url: '/chofer/portal',
          tag: `cancelado-${servicio.id}`,
          requireInteraction: true,
          relatedEntityId: servicio.id,
          dedupeKey: `driver:service_cancelled_delay:${servicio.id}:${viajeIda.choferId}`,
        });
      }
    }

    await this.serviciosRepository.manager
      .getRepository(Empleadas)
      .update(servicio.empleadaId, { disponible: true });

    // Nivel 1: puede seguir creyendo que tiene que salir hacia el cliente.
    await this.avisar(servicio.empleada?.usuarioId, {
      titulo: 'Servicio cancelado por demora',
      cuerpo: 'Se agotó el tiempo de espera y el servicio se canceló.',
      url: '/empleada/portal',
      tag: `cancelado-${servicio.id}`,
      requireInteraction: true,
      relatedEntityId: servicio.id,
      dedupeKey: `employee:service_cancelled_delay:${servicio.id}`,
    });

    await this.avisarClienteWeb(
      servicio,
      textoAvisoCancelacionPorDemora(servicio.empleada?.nombreArtistico),
    );
    await this.reabrirChatTrasCancelar(servicio, 'modelo_tardanza');
  }

  /**
   * Quien puede tocar los extras de un servicio, y con que catalogo.
   *
   * En un servicio individual es la empleada asignada y su propio catalogo. En
   * uno grupal cada participante agrega los suyos, asi que hay que resolver
   * primero cual de ellas esta pidiendo, y el extra tiene que salir del
   * catalogo de esa misma persona: si no, una participante podria cobrarle al
   * cliente un extra de otra.
   *
   * Se resuelve por id de usuario --como hace
   * `GroupServicesService.participantAccess`-- porque el portal no tiene chat.
   */
  private async resolveExtrasActor(
    servicio: Servicios,
    actorUserId: string,
    forceByBoss: boolean = false,
  ): Promise<{ employeeId: string; participantId: string | null }> {
    if (forceByBoss) {
      await this.assertUserCanManageService(servicio, actorUserId);
    }
    if (servicio.serviceType === 'grupal') {
      const participant = await this.serviceParticipantsRepository.findOne({
        where: {
          serviceId: servicio.id,
          status: In(['activa', 'reservada', 'pendiente_pago']),
          employee: { usuario: { id: actorUserId } },
        },
        relations: { employee: { usuario: true } },
      });
      if (!participant) {
        throw new ForbiddenException('No participas en este servicio');
      }
      return {
        employeeId: participant.employeeId,
        participantId: participant.id,
      };
    }

    if (!forceByBoss && servicio.empleada?.usuarioId !== actorUserId) {
      throw new ForbiddenException('No puedes modificar este servicio');
    }
    return { employeeId: servicio.empleadaId, participantId: null };
  }

  /**
   * Catalogo de extras que la empleada puede agregar a un servicio en curso.
   *
   * Lo necesita cualquier canal que ofrezca la lista: el chat la pintaba con
   * una consulta propia y el portal habria acabado con otra, con el riesgo de
   * que una de las dos olvidara filtrar por `activo` o por participante.
   */
  async listAvailableExtras(
    servicioId: string,
    actorUserId: string,
    forceByBoss: boolean = false,
  ): Promise<ExtrasCatalogo[]> {
    const servicio = await this.serviciosRepository.findOne({
      where: { id: servicioId },
      relations: { empleada: { usuario: true } },
    });
    if (!servicio) throw new NotFoundException('Servicio no encontrado');
    if (servicio.estado !== 'en_curso') {
      throw servicioNoEnCurso(servicio.estado);
    }

    const { employeeId } = await this.resolveExtrasActor(
      servicio,
      actorUserId,
      forceByBoss,
    );

    // El comodin de los montos libres queda fuera: no es algo que se ofrezca,
    // y su precio es el del primer monto libre que se cobro con el.
    return this.extrasCatalogoRepository.find({
      where: { empleadaId: employeeId, activo: true, esGenerico: false },
      order: { nombre: 'ASC' },
    });
  }

  /**
   * Agrega un extra a un servicio en curso.
   *
   * Es una sola operacion: el paso a paso es cosa de la interfaz, no del
   * negocio, y el portal no tiene sesion donde guardar nada.
   *
   * El total del servicio no se toca desde aqui: lo recalcula un trigger de la
   * base al insertar el extra, y por eso el servicio se relee al final.
   */
  async addServiceExtra(input: {
    servicioId: string;
    /**
     * Extra del catalogo. Se puede omitir cuando se cobra un monto libre: en
     * ese caso el cobro se cuelga del comodin de la modelo.
     */
    extraCatalogoId?: string;
    metodoPago: 'tarjeta' | 'transferencia' | 'efectivo';
    actorUserId: string;
    precioCobrado?: number;
    forceByBoss?: boolean;
  }): Promise<AddServiceExtraResult> {
    if (input.metodoPago !== 'tarjeta') {
      throw new BadRequestException(
        'Registra unicamente extras cobrados con tarjeta. Los extras en efectivo son integros para ti y no se capturan.',
      );
    }
    if (!input.extraCatalogoId && input.precioCobrado === undefined) {
      throw new BadRequestException(
        'Elige un extra del catálogo o escribe un precio',
      );
    }
    if (input.precioCobrado !== undefined) {
      this.assertPrecioDeExtra(input.precioCobrado, input.forceByBoss);
    }

    const servicio = await this.serviciosRepository.findOne({
      where: { id: input.servicioId },
      relations: { empleada: { usuario: true } },
    });
    if (!servicio) throw new NotFoundException('Servicio no encontrado');

    // Primero quien eres y despues el estado: al reves, otra empleada que
    // conociera el id veia 409 o 403 y sabia si el servicio seguia en curso.
    const { employeeId, participantId } = await this.resolveExtrasActor(
      servicio,
      input.actorUserId,
      input.forceByBoss,
    );
    if (servicio.estado !== 'en_curso') {
      throw servicioNoEnCurso(servicio.estado);
    }

    const extra = input.extraCatalogoId
      ? await this.extrasCatalogoRepository.findOne({
          where: { id: input.extraCatalogoId },
        })
      : await this.resolverExtraComodin(employeeId, input.precioCobrado!);
    if (!extra) throw new NotFoundException('Extra no encontrado');
    if (extra.empleadaId !== employeeId) {
      throw new ForbiddenException('Ese extra no pertenece a tu catálogo');
    }
    if (!extra.activo) {
      throw new ConflictException('Ese extra ya no está disponible');
    }

    const actor = await this.usuariosRepository.findOneBy({
      id: input.actorUserId,
    });
    if (!actor) throw new ForbiddenException('Usuario no autorizado');

    const chargedAmount = Number(input.precioCobrado ?? extra.precio);
    const financialSnapshot = calculateCardExtraSnapshot(chargedAmount);
    await this.extrasServicioRepository.save(
      this.extrasServicioRepository.create({
        servicioId: servicio.id,
        extraCatalogoId: extra.id,
        participantId,
        precioCobrado: chargedAmount,
        metodoPago: input.metodoPago,
        companyPercentageSnapshot: financialSnapshot.companyPercentage,
        commissionThresholdSnapshot: financialSnapshot.commissionThreshold,
        companyCommissionSnapshot: financialSnapshot.companyCommission,
        employeeNetSnapshot: financialSnapshot.employeeNet,
        financialSnapshotStatus: financialSnapshot.snapshotStatus,
        registradoPor: actor,
      }),
    );
    await this.serviceOperations.recordEvent(
      servicio.id,
      'SERVICE_EXTRA_ADDED',
      {
        userId: input.actorUserId,
        type: input.forceByBoss ? 'jefe' : 'empleada',
      },
      {
        catalogExtraId: extra.id,
        participantId,
        chargedAmount: input.precioCobrado ?? extra.precio,
        paymentMethod: input.metodoPago,
      },
    );
    this.realtimeEventsService.emitToBoss(servicio.jefeId, {
      type: 'service_extra_added',
      data: {
        serviceId: servicio.id,
        amount: input.precioCobrado ?? extra.precio,
        paymentMethod: input.metodoPago,
      },
    });

    // Se relee porque el total del servicio lo recalcula un trigger al insertar.
    const actualizado =
      (await this.serviciosRepository.findOne({
        where: { id: servicio.id },
        relations: {
          cliente: true,
          empleada: true,
          extrasServicios: { extraCatalogo: true },
        },
      })) ?? servicio;

    const extras = actualizado.extrasServicios ?? [];

    return {
      servicio: actualizado,
      extraAgregado: extra,
      // Lo que se cobro de verdad, que con un monto libre no es el precio del
      // catalogo: quien avisa a la modelo o al cliente tiene que decir este.
      precioCobrado: input.precioCobrado ?? extra.precio,
      extras: extras.map((item) => ({
        id: item.id,
        nombre: item.extraCatalogo?.nombre ?? 'Extra',
        precioCobrado: Number(item.precioCobrado),
        metodoPago: item.metodoPago,
      })),
      totalExtras: extras.reduce(
        (suma, item) => suma + Number(item.precioCobrado),
        0,
      ),
    };
  }

  /**
   * Un precio escrito a mano tiene que ser dinero de verdad.
   *
   * Mismo criterio que el resto de importes de la casa: positivo y con dos
   * decimales como mucho, porque debajo se opera en centavos enteros.
   */
  private assertPrecioDeExtra(precio: number, porJefe = false): void {
    if (
      !Number.isFinite(precio) ||
      precio <= 0 ||
      Math.abs(Math.round(precio * 100) - precio * 100) > 1e-8
    ) {
      throw new BadRequestException(
        'El precio debe ser mayor que cero y admite máximo dos decimales',
      );
    }
    /*
     * Tope de un monto libre. Sin el, un extra de 500.000 con tarjeta entraba
     * sin confirmacion y multiplicaba el total del servicio de un clic, tanto
     * por un error de dedo como por un abuso. El tope solo frena a la empleada:
     * el jefe que registra el extra desde el servicio es la confirmacion.
     */
    const tope = this.configService?.get<number>('EXTRA_MAX_AMOUNT') ?? 5000;
    if (!porJefe && precio > tope) {
      throw new BadRequestException(
        `Un extra no puede superar ${tope.toLocaleString(APP_LOCALE)}. Si el monto es correcto, pide a tu jefe que lo registre.`,
      );
    }
  }

  /**
   * El extra comodin de una modelo, al que se cuelgan los montos libres.
   *
   * No es una oferta de su catalogo --por eso nace con `esGenerico` y queda
   * fuera de la lista que se le enseña-- sino el ancla que necesita el cobro
   * para apuntar a algo. Se busca por esa marca y no por el nombre: una modelo
   * con un extra suyo llamado "Extra" acabaria viendo sus montos libres
   * mezclados con el.
   *
   * Vive aqui para que todas las vias de cobro de un monto libre creen el
   * mismo comodin para la misma modelo.
   */
  private async resolverExtraComodin(
    empleadaId: string,
    precio: number,
  ): Promise<ExtrasCatalogo> {
    const existente = await this.extrasCatalogoRepository.findOne({
      where: [
        { empleadaId, esGenerico: true },
        // Los comodines creados antes de que existiera la marca: se reconocen
        // por el nombre con el que se creaban.
        { empleadaId, nombre: 'Extra' },
      ],
      order: { esGenerico: 'DESC' },
    });
    if (existente) return existente;

    return this.extrasCatalogoRepository.save(
      this.extrasCatalogoRepository.create({
        empleadaId,
        nombre: 'Extra',
        // El precio del comodin no significa nada: lo que se cobra viaja en
        // cada extra del servicio. Se guarda el primero por no dejarlo en cero.
        precio,
        activo: true,
        esGenerico: true,
      }),
    );
  }

  /**
   * Cierra un servicio individual a peticion de la empleada asignada.
   *
   * Reune todo el cierre --duracion, redondeo de las horas abiertas,
   * liquidacion, servicio encadenado, disponibilidad-- para que cada via que
   * finaliza use el mismo.
   *
   * Aqui queda todo lo que cambia el estado del negocio y todo lo que hay que
   * avisar, pase por donde pase el cierre. Fuera queda solo la presentacion: el
   * resumen que ve la modelo y sus botones los arma cada canal a su manera, con
   * lo que devuelve este metodo.
   *
   * Los servicios grupales no entran: los cierra la responsable a traves de
   * `GroupServicesService.finishByResponsible`, que reparte entre participantes.
   */
  async finishByEmployee(
    servicioId: string,
    actorUserId: string,
    forceByBoss: boolean = false,
  ): Promise<FinishByEmployeeResult> {
    const servicio = await this.serviciosRepository.findOne({
      where: { id: servicioId },
      relations: {
        cliente: true,
        empleada: { usuario: true, jefe: true },
        jefe: true,
      },
    });

    if (!servicio) {
      throw new NotFoundException('Servicio no encontrado');
    }
    if (servicio.serviceType === 'grupal') {
      throw new ConflictException(
        'Un servicio grupal lo cierra la responsable desde su flujo de grupo',
      );
    }
    if (forceByBoss) {
      await this.assertUserCanManageService(servicio, actorUserId);
    } else if (servicio.empleada?.usuarioId !== actorUserId) {
      throw new ForbiddenException('No puedes finalizar este servicio');
    }

    return this.cerrarServicio(servicio);
  }

  /**
   * Cierra un servicio en nombre de la modelo, desde la oficina.
   *
   * Cerrar es cosa suya, y mientras fue lo unico posible un telefono muerto
   * dejaba el servicio en curso indefinidamente: ella bloqueada como no
   * disponible, sin transporte de regreso, sin entrar en la liquidacion y sin
   * calificaciones. La salida era editar la fila a mano, que lo marcaba cerrado
   * sin hacer nada de eso --el peor arreglo posible, porque parece que
   * funciono--.
   *
   * Pasa por el mismo `cerrarServicio` que el suyo a proposito: si tuviera un
   * camino propio, tarde o temprano uno de los dos se quedaria atras. Lo unico
   * que cambia es que queda anotado quien lo cerro y por que.
   */
  async finishByOffice(
    servicioId: string,
    actor: Usuarios,
    motivo: string,
  ): Promise<FinishByEmployeeResult> {
    const servicio = await this.serviciosRepository.findOne({
      where: { id: servicioId },
      relations: {
        cliente: true,
        empleada: { usuario: true, jefe: true },
        jefe: true,
      },
    });

    if (!servicio) {
      throw new NotFoundException('Servicio no encontrado');
    }
    if (servicio.serviceType === 'grupal') {
      throw new ConflictException(
        'Un servicio grupal lo cierra la responsable desde su flujo de grupo',
      );
    }
    this.assertActorCanManageService(servicio, actor);

    // Se marca antes de cerrar: `cerrarServicio` guarda el servicio, asi que
    // las tres columnas viajan en la misma escritura que el estado.
    servicio.cerradoPorOficinaUserId = actor.id;
    servicio.cerradoPorOficinaAt = new Date();
    servicio.motivoCierreOficina = motivo.trim().slice(0, 2000);

    const cierre = await this.cerrarServicio(servicio);

    /*
     * Nivel 1: ella no lo cerro, asi que hasta que se lo digan sigue creyendo
     * que tiene un servicio en curso --y acaban de calcularle las horas
     * facturadas y lo que le toca--. Va despues del cierre y en su propio
     * try/catch: el servicio ya esta cerrado y un aviso que falla no lo deshace.
     */
    await this.avisar(servicio.empleada?.usuarioId, {
      titulo: 'Cerramos tu servicio',
      cuerpo: 'Lo cerró la oficina por ti. Toca para ver el resumen.',
      url: '/empleada/portal',
      tag: `cerrado-${servicio.id}`,
      requireInteraction: true,
    });

    return cierre;
  }

  /**
   * El cierre en si, ya con el permiso comprobado.
   *
   * Aqui viven los efectos que hacen que cerrar signifique algo: liberar a la
   * modelo, avisar a quien la esperaba, pedir el transporte de regreso, cuadrar
   * el cobro de un servicio de duracion abierta y pedir la calificacion del
   * cliente. Por eso las dos puertas --la suya y la de la oficina-- pasan por
   * la misma.
   */
  private async cerrarServicio(
    servicio: Servicios,
  ): Promise<FinishByEmployeeResult> {
    if (servicio.estado !== 'en_curso') {
      throw servicioNoEnCurso(servicio.estado);
    }

    const fin = new Date();
    servicio.estado = 'finalizado';
    servicio.horaFinServicio = fin;

    const transcurridoMs = servicio.horaInicioServicio
      ? fin.getTime() - new Date(servicio.horaInicioServicio).getTime()
      : 0;

    // Sin hora de inicio no hay nada que medir: se respeta lo pactado.
    const duracionFormatted = servicio.horaInicioServicio
      ? formatServiceDuration(transcurridoMs)
      : `${servicio.duracionPactadaHoras} horas`;
    servicio.duracionFinalHoras = servicio.horaInicioServicio
      ? Number((transcurridoMs / 3_600_000).toFixed(2))
      : Number(servicio.duracionPactadaHoras);

    /*
     * Duracion abierta: las horas facturables se fijan ahora, redondeando hacia
     * arriba a partir de los 15 minutos. Al escribir `duracionPactadaHoras` el
     * trigger de la base recalcula los totales, asi que el importe no se toca
     * desde aqui.
     */
    let horasFacturadas: number | null = null;
    if (servicio.duracionIndefinida) {
      horasFacturadas = roundOpenEndedHours(transcurridoMs);
      servicio.duracionPactadaHoras = horasFacturadas;
      servicio.duracionFinalHoras = horasFacturadas;
    }

    servicio.estadoLiquidacion = 'transporte_pendiente';
    servicio.recordatoriosRegreso = 0;
    servicio.proximoRecordatorioRegresoAt = new Date(Date.now() + 5 * 60_000);
    await this.serviciosRepository.save(servicio);
    // El primer servicio cumplido de un cliente referido cuenta para su referidor.
    // No espera ni falla el cierre: contar un referido es accesorio.
    void this.referrals?.alFinalizarServicio(servicio.clienteId, servicio.id);

    // El cierre del trabajo no cierra todavía el flujo operativo: primero hay
    // que resolver y completar el regreso. Las filas históricas sin estado
    // explícito ya se interpretan como `preparando_regreso` por compatibilidad.
    if (this.serviceOperations.currentState(servicio) === 'en_curso') {
      await this.serviceOperations.transition(
        servicio.id,
        'preparar_regreso',
        { userId: servicio.empleada?.usuarioId, type: 'empleada' },
        { eventType: 'RETURN_PREPARATION_STARTED' },
      );
    }

    const successor = await this.activateScheduledSuccessor(servicio.id);
    if (successor.hasSuccessor) {
      // Encadena con otro servicio: no hay regreso que cuadrar ni corte abierto.
      servicio.estadoLiquidacion = 'cerrada';
      servicio.proximoRecordatorioRegresoAt = null;
      await this.serviciosRepository.save(servicio);
      const current = await this.serviciosRepository.findOne({
        where: { id: servicio.id },
      });
      if (
        current &&
        this.serviceOperations.currentState(current) === 'preparando_regreso'
      ) {
        await this.serviceOperations.transition(
          servicio.id,
          'finalizar',
          { type: 'system' },
          { eventType: 'SERVICE_FLOW_COMPLETED_WITH_SUCCESSOR' },
        );
      }
    }

    this.realtimeEventsService.emitToJefes({
      type: 'employee_availability_updated',
      empleadaId: servicio.empleadaId,
      completedServiceId: servicio.id,
      hasScheduledSuccessor: successor.hasSuccessor,
    });

    this.realtimeEventsService.emitToJefes({
      type: 'active_services_updated',
      empleadaId: servicio.empleadaId,
    });

    // Se relee porque los totales los recalcula un trigger, no este proceso.
    const servicioConTotal =
      (await this.serviciosRepository.findOne({
        where: { id: servicio.id },
      })) ?? servicio;

    if (servicio.empleadaId && !successor.hasSuccessor) {
      try {
        await this.empleadasRepository.update(servicio.empleadaId, {
          disponible: true,
        });
      } catch (error) {
        this.logger.error(
          `No se pudo liberar a la empleada ${servicio.empleadaId}:`,
          error,
        );
      }
    }

    if (horasFacturadas) {
      await this.requestOpenEndedFinalPayment(
        // El total viene de la relectura, pero el cliente y la modelo (para el
        // chat web) solo estan en el servicio original.
        Object.assign(servicioConTotal, {
          cliente: servicio.cliente,
          empleada: servicio.empleada,
        }),
        horasFacturadas,
        duracionFormatted,
      );
    }

    if (!successor.hasSuccessor) {
      try {
        await this.requestReturnTransport(servicio.id);
      } catch (error) {
        this.logger.error(
          `No se pudo solicitar el transporte de regreso del servicio ${servicio.id}:`,
          error,
        );
      }
    }

    /*
     * La valoracion del cliente por parte de la modelo.
     *
     * Se pide aqui y no en un manejador de canal: asi cerrar desde cualquier
     * via la recoge igual. Califica en su portal (`ratings/pending-clients`);
     * Va sin `tipo`
     * --no se puede apagar-- porque es el unico momento en el que se acuerda de
     * como fue, y sin nota el expediente del cliente llega vacio a quien decide
     * si se le vuelve a atender.
     */
    if (servicio.clienteId) {
      await this.avisar(servicio.empleada?.usuarioId, {
        titulo: 'Califica a tu cliente',
        cuerpo: 'Terminaste un servicio. Toca para dejar tu valoración.',
        url: '/empleada/portal',
        tag: `calificar-cliente-${servicio.id}`,
        relatedEntityId: servicio.id,
        dedupeKey: `employee:rate_client:${servicio.id}`,
      });
    }

    return {
      servicio: servicioConTotal,
      clienteNombre: servicio.cliente?.nombre ?? null,
      duracionFormatted,
      horasFacturadas,
      hasSuccessor: successor.hasSuccessor,
    };
  }

  /**
   * Cierra el cobro de un servicio de duracion abierta.
   *
   * Le pasa al cliente el total ya con las horas contadas y, si pago por
   * transferencia, le pide el comprobante en ese momento: en un servicio
   * abierto no se puede cobrar por adelantado porque el importe no se conoce
   * hasta que termina.
   */
  private async requestOpenEndedFinalPayment(
    servicio: Servicios,
    horasFacturadas: number,
    duracionFormatted: string,
  ): Promise<void> {
    // Sin cuenta web no hay a quien pasarle la cuenta.
    if (!servicio.cliente?.usuarioId) return;

    const formatoMoneda = new Intl.NumberFormat(APP_LOCALE, {
      style: 'currency',
      currency: 'MXN',
    });
    const horasTexto =
      horasFacturadas === 1 ? '1 hora' : `${horasFacturadas} horas`;

    const cuenta =
      `*Cuenta final del servicio*\n\n` +
      `*Tiempo real:* ${duracionFormatted}\n` +
      `*Horas cobradas:* ${horasTexto} (se redondea hacia arriba a partir de los 15 minutos)\n` +
      `*Total a pagar:* ${formatoMoneda.format(Number(servicio.totalFinal))}`;
    let mensaje = cuenta;
    // Sin cuentas bancarias en el texto: si alguna trae una palabra vetada en
    // la web, el filtro tiraria la frase entera y el cliente se quedaria sin
    // la cuenta. Con esto al menos sabe el total y que le pasan los datos.
    let respaldoWeb = `${cuenta}\n\nEn un momentico te paso los datos para la transferencia.`;

    if (
      servicio.metodoPago === 'transferencia' ||
      servicio.metodoPago === 'mixto'
    ) {
      const parte = servicio.montoTransferenciaPactado;
      const porCuanto =
        servicio.metodoPago !== 'mixto'
          ? 'por ese total'
          : parte
            ? `por la parte de ${formatoMoneda.format(Number(parte))} (el resto en efectivo)`
            : 'por la parte que acordamos por transferencia';
      try {
        const bankDetails = await this.bankTransferDetails(
          Boolean(servicio.empleada?.esPrueba),
        );
        mensaje += `\n\n${bankDetails}\n\nMándame una *FOTO* del comprobante ${porCuanto}, porfa.`;
      } catch (error) {
        this.logger.error(
          'No se pudieron obtener las cuentas para el cobro final:',
          error,
        );
        mensaje += `\n\nEn un momentico te paso los datos para la transferencia.`;
      }

      /*
       * La marca es del servicio, no del canal: es la que hace que el chat web
       * admita la subida del comprobante (`servicioEsperaComprobante`). Va
       * antes de avisar para que el boton ya este disponible cuando el cliente
       * lea el mensaje.
       */
      try {
        await this.serviciosRepository.update(servicio.id, {
          cobroFinalPendiente: true,
        });
      } catch (error) {
        this.logger.error(
          'No se pudo marcar el cobro final pendiente del servicio:',
          error,
        );
      }
    } else {
      respaldoWeb = cuenta;
    }

    await this.avisarClienteWeb(servicio, mensaje, { respaldo: respaldoWeb });
  }

  async requestReturnTransport(servicioId: string): Promise<void> {
    const servicio = await this.serviciosRepository.findOne({
      where: { id: servicioId },
      relations: {
        jefe: true,
        empleada: { jefe: true, jefeSecundario: true },
      },
    });
    if (!servicio) throw new NotFoundException('Servicio no encontrado');

    const nextReminder = new Date(Date.now() + 5 * 60_000);
    await this.serviciosRepository.update(servicio.id, {
      estadoLiquidacion: 'transporte_pendiente',
      recordatoriosRegreso: 0,
      proximoRecordatorioRegresoAt: nextReminder,
    });
    await this.avisarRegresoPendiente(servicio, {
      titulo: 'Elige el transporte de regreso',
      cuerpo: 'Un servicio terminó. Toca para cuadrar el regreso de la modelo.',
      clave: 'finalizado',
    });
    await this.liquidationSync
      .syncOfficeRecord(servicio.id)
      .catch((error) =>
        this.logger.error(
          `[requestReturnTransport] El aviso se envió, pero no se pudo sincronizar la liquidación del servicio ${servicio.id}:`,
          error,
        ),
      );
  }

  /**
   * Adelanta al jefe la decision del regreso, en cuanto la empleada dice que no
   * va a extender el servicio.
   *
   * Antes el jefe se enteraba al finalizar: cuando le llegaba la pregunta, la
   * empleada ya estaba esperando en la puerta y el chofer o el Uber empezaban a
   * buscarse desde cero. La empleada rechaza la extension quince minutos antes
   * del final, y ese margen alcanza para tener el regreso cuadrado.
   *
   * No se toca `estadoLiquidacion`: el servicio sigue en curso y marcarlo como
   * transporte pendiente lo sacaria de los activos antes de tiempo. Este aviso
   * se adelanta al de `requestReturnTransport`, no lo sustituye: si el jefe
   * resuelve en el panel, al finalizar ya no queda nada que decidir.
   */
  async notifyReturnTransportAhead(servicioId: string): Promise<void> {
    const servicio = await this.serviciosRepository.findOne({
      where: { id: servicioId },
      relations: {
        jefe: true,
        empleada: { jefe: true, jefeSecundario: true },
      },
    });
    if (!servicio || servicio.estado !== 'en_curso') return;

    const fin = servicio.horaInicioServicio
      ? new Date(
          new Date(servicio.horaInicioServicio).getTime() +
            Number(servicio.duracionPactadaHoras || 1) * 3_600_000,
        )
      : null;
    const hora = fin
      ? fin.toLocaleTimeString(APP_LOCALE, {
          hour: '2-digit',
          minute: '2-digit',
          timeZone: APP_TIME_ZONE,
        })
      : null;

    await this.avisarRegresoPendiente(servicio, {
      titulo: 'Cuadra el regreso',
      cuerpo:
        'Una modelo no va a extender su servicio' +
        (hora ? ` y termina a las ${hora}.` : '.') +
        ' Toca para elegir su transporte.',
      clave: 'adelantado',
    });
  }

  /**
   * Pide a los jefes de la modelo que elijan el transporte de regreso.
   *
   * El regreso se elige en el panel. Va a los tres jefes posibles --el del servicio, el
   * principal y el secundario de la modelo-- porque cualquiera puede
   * resolverlo y no se sabe quien esta mirando. Sin `tipo`: un regreso sin
   * resolver deja a la modelo en la puerta.
   *
   * El texto no lleva nombre de la modelo: se lee en la pantalla de bloqueo.
   */
  private async avisarRegresoPendiente(
    servicio: Servicios,
    aviso: { titulo: string; cuerpo: string; clave: string },
  ): Promise<void> {
    const jefeIds = new Set(
      [
        servicio.jefeId,
        servicio.empleada?.jefeId,
        servicio.empleada?.jefeSecundarioId,
      ].filter((id): id is string => Boolean(id)),
    );
    for (const jefeId of jefeIds) {
      await this.avisar(jefeId, {
        titulo: aviso.titulo,
        cuerpo: aviso.cuerpo,
        url: '/jefe',
        tag: `regreso-${servicio.id}`,
        requireInteraction: true,
        relatedEntityId: servicio.id,
        dedupeKey: `boss:return_transport_requested:${servicio.id}:${aviso.clave}`,
      });
    }
  }

  async processReturnTransportReminders(): Promise<void> {
    const pending = await this.serviciosRepository.find({
      where: {
        estadoLiquidacion: 'transporte_pendiente',
        proximoRecordatorioRegresoAt: LessThanOrEqual(new Date()),
      },
      relations: {
        jefe: true,
        empleada: { jefe: true, jefeSecundario: true },
      },
    });

    for (const servicio of pending) {
      const count = servicio.recordatoriosRegreso + 1;
      // La clave lleva el numero de recordatorio: cada uno es un aviso propio,
      // y dos replicas que lo procesen a la vez solo mandan uno.
      await this.avisarRegresoPendiente(servicio, {
        titulo: 'Recordatorio: regreso pendiente',
        cuerpo:
          'Una modelo sigue sin transporte de vuelta. Toca para elegirlo.',
        clave: `recordatorio-${count}`,
      }).catch((error) =>
        this.logger.error('Error sending return reminder:', error),
      );
      await this.serviciosRepository.update(servicio.id, {
        recordatoriosRegreso: count,
        proximoRecordatorioRegresoAt:
          count < 3 ? new Date(Date.now() + 5 * 60_000) : null,
      });
      if (count === 3) {
        // A los administradores les llega por el puente, que deriva su aviso
        // de `return_transport_escalated`.
        await this.avisar(servicio.jefeId, {
          titulo: 'Regreso sin resolver',
          cuerpo:
            'Una modelo lleva tres recordatorios sin transporte de vuelta.',
          url: '/jefe',
          tag: `regreso-${servicio.id}`,
          requireInteraction: true,
          relatedEntityId: servicio.id,
          dedupeKey: `boss:return_transport_escalated:${servicio.id}:event`,
        });
        this.realtimeEventsService.emitToBoss(servicio.jefeId, {
          type: 'return_transport_escalated',
          data: { serviceId: servicio.id },
        });
      }
    }
  }

  async chooseReturnTransport(
    servicioId: string,
    actorId: string,
    provider: 'interno' | 'uber',
  ): Promise<{ trip: Viajes; uberLink?: string }> {
    if (provider === 'uber') {
      throw new BadRequestException(
        'Para transporte externo registra plataforma, enlace compartido y costo',
      );
    }
    const result = await this.serviciosRepository.manager.transaction(
      async (manager) => {
        const servicio = await manager.findOne(Servicios, {
          where: { id: servicioId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!servicio) throw new NotFoundException('Servicio no encontrado');
        const actor = await manager.findOneBy(Usuarios, { id: actorId });
        if (
          !actor ||
          (actor.rol !== 'admin' &&
            (actor.rol !== 'jefe' || servicio.jefeId !== actor.id))
        ) {
          throw new ConflictException('No puedes decidir este regreso');
        }
        if (servicio.estadoLiquidacion !== 'transporte_pendiente') {
          throw new ConflictException(
            'El transporte de regreso ya fue elegido',
          );
        }
        const existing = await manager.findOneBy(Viajes, {
          servicioId,
          tipo: 'regreso',
        });
        if (existing)
          throw new ConflictException('El viaje de regreso ya existe');

        const trip = await manager.save(
          Viajes,
          manager.create(Viajes, {
            servicioId,
            choferId: null,
            tipo: 'regreso',
            zona: 'domicilio',
            tarifa: this.driverPayoutFor(servicio),
            driverPayout: this.driverPayoutFor(servicio),
            estado: 'notificado',
            proveedorTransporte: provider,
          }),
        );
        servicio.proximoRecordatorioRegresoAt = null;
        await manager.save(Servicios, servicio);

        return { trip, servicio };
      },
    );
    await this.liquidationSync
      .syncOfficeRecord(result.servicio.id)
      .catch((error) =>
        this.logger.error(
          `[chooseReturnTransport] El viaje ${result.trip.id} se creó, pero no se pudo sincronizar la liquidación:`,
          error,
        ),
      );

    // El transporte externo se registra aparte (arriba se rechaza): aqui solo
    // llega el interno, que queda asignado cuando un chofer acepta la oferta.
    await this.dispatchViaje(result.trip.id).catch((error) =>
      this.logger.error(
        `[chooseReturnTransport] El viaje ${result.trip.id} se creó, pero el despacho inicial falló:`,
        error,
      ),
    );
    // La modelo se entera por el push que el puente deriva de
    // `return_transport_selected`.
    this.realtimeEventsService.emitToBoss(result.servicio.jefeId, {
      type: 'return_transport_selected',
      data: { serviceId: result.servicio.id, trip: result.trip },
    });
    this.realtimeEventsService.emitToEmployee(result.servicio.empleadaId, {
      type: 'return_transport_selected',
      data: { serviceId: result.servicio.id, tripId: result.trip.id },
    });
    return { trip: result.trip };
  }

  async changeTripTransport(
    tripId: string,
    actorId: string,
    provider: 'interno' | 'uber',
  ): Promise<{ trip: Viajes; uberLink?: string }> {
    const result = await this.serviciosRepository.manager.transaction(
      async (manager) => {
        const trip = await manager.findOne(Viajes, {
          where: { id: tripId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!trip) throw new NotFoundException('Viaje no encontrado');

        const [servicio, actor] = await Promise.all([
          manager.findOneBy(Servicios, { id: trip.servicioId }),
          manager.findOneBy(Usuarios, { id: actorId }),
        ]);
        if (!servicio) throw new NotFoundException('Servicio no encontrado');
        if (
          !actor ||
          (actor.rol !== 'admin' &&
            (actor.rol !== 'jefe' || servicio.jefeId !== actor.id))
        ) {
          throw new ConflictException('No puedes modificar este viaje');
        }
        if (!['notificado', 'aceptado', 'llegado'].includes(trip.estado)) {
          throw new ConflictException(
            'El transporte no puede cambiarse cuando el viaje está en curso o finalizado',
          );
        }
        if (trip.choferId && trip.estado !== 'notificado') {
          throw new ConflictException(
            'El transporte no puede cambiarse porque el viaje ya tiene un chofer asignado',
          );
        }
        if (trip.proveedorTransporte === provider) {
          throw new ConflictException(
            `El viaje ya usa ${provider === 'uber' ? 'Uber' : 'chofer'}`,
          );
        }

        // El chofer que tenia la oferta viva: hay que quitarsela de la pantalla.
        const choferConOferta =
          trip.estado === 'notificado' ? trip.choferId : null;

        trip.proveedorTransporte = provider;
        trip.choferId = null;
        trip.ofertaExpiraEn = null;
        trip.choferesNotificados = [];
        // Un cambio de proveedor empieza el reparto de cero: con el contador
        // agotado, volver a "chofer" dejaria el viaje fuera del barrido.
        trip.repartoReintentos = 0;
        trip.repartoUltimoIntentoAt = null;
        // Cambiar de proveedor tambien levanta una detencion manual: es la
        // salida que el jefe eligio en lugar de seguir buscando.
        Object.assign(trip, this.marcaDeBusquedaLibre());
        trip.uberScreenshotUrl = null;
        trip.uberScreenshotUploadedAt = null;
        trip.horaNotificacion = new Date();
        trip.horaAceptacion = provider === 'uber' ? new Date() : null;
        trip.horaInicioViaje = null;
        trip.horaFinViaje = null;
        trip.estado = provider === 'uber' ? 'aceptado' : 'notificado';
        trip.tarifa = provider === 'uber' ? 0 : this.driverPayoutFor(servicio);
        trip.driverPayout =
          provider === 'uber' ? 0 : this.driverPayoutFor(servicio);
        servicio.transporteAgendado =
          provider === 'interno' ? 'chofer' : 'uber';
        await manager.save(Viajes, trip);

        if (trip.tipo === 'regreso') {
          servicio.estadoLiquidacion = 'transporte_pendiente';
          await manager.save(Servicios, servicio);
        }

        return { trip, servicio, choferConOferta };
      },
    );

    this.clearDispatchTimeout(tripId);
    if (result.choferConOferta) {
      this.realtimeEventsService.emitToDriver(result.choferConOferta, {
        type: 'trip_offer_released',
        data: { tripId },
      });
    }

    const servicio = await this.serviciosRepository.findOne({
      where: { id: result.servicio.id },
      relations: { empleada: { usuario: true }, jefe: true },
    });
    if (!servicio) throw new NotFoundException('Servicio no encontrado');
    await this.liquidationSync.syncOfficeRecord(servicio.id);

    if (provider === 'interno') {
      await this.dispatchViaje(result.trip.id);
      if (result.trip.tipo === 'regreso') {
        await this.sendFinalReceiptAndAward(servicio.id);
      }
    } else {
      // El viaje puede cambiar de proveedor varias veces: la hora de
      // notificacion, que se renueva en cada cambio, separa un aviso de otro.
      await this.avisar(servicio.empleada?.usuarioId, {
        titulo: 'Tu viaje cambió a Uber',
        cuerpo: 'Tu jefe te mandará los datos del coche. Toca para verlo.',
        url: '/empleada/portal',
        tag: `viaje-${result.trip.id}`,
        requireInteraction: true,
        relatedEntityId: result.trip.id,
        dedupeKey: `employee:trip_changed_to_uber:${result.trip.id}:${result.trip.horaNotificacion.getTime()}`,
      });
    }

    this.realtimeEventsService.emitToBoss(servicio.jefeId, {
      type: 'trip_transport_changed',
      data: {
        serviceId: servicio.id,
        tripId: result.trip.id,
        provider,
      },
    });
    return { trip: result.trip, uberLink: undefined };
  }

  private buildUberLinkForTrip(
    servicio: Servicios,
    tripType: 'ida' | 'regreso',
  ): string {
    const ida = tripType === 'ida';
    const pickupLat = ida
      ? servicio.empleada?.ubicacionLat
      : servicio.ubicacionClienteLat;
    const pickupLng = ida
      ? servicio.empleada?.ubicacionLng
      : servicio.ubicacionClienteLng;
    const dropoffLat = ida
      ? servicio.ubicacionClienteLat
      : servicio.empleada?.ubicacionLat;
    const dropoffLng = ida
      ? servicio.ubicacionClienteLng
      : servicio.empleada?.ubicacionLng;

    let url = 'https://m.uber.com/ul/?action=setPickup';
    if (pickupLat != null && pickupLng != null) {
      url += `&pickup[latitude]=${pickupLat}&pickup[longitude]=${pickupLng}`;
    } else {
      url += '&pickup=my_location';
    }
    if (dropoffLat != null && dropoffLng != null) {
      url += `&dropoff[latitude]=${dropoffLat}&dropoff[longitude]=${dropoffLng}`;
    }
    return url;
  }

  /**
   * Pago al chofer por el viaje. Un lugar registrado paga la tarifa fija de 60;
   * un pin cobrado por cercania a un lugar es el mismo destino en la practica,
   * asi que paga igual. Sin esta regla un pin junto a un motel "local" (cargo
   * 0 al cliente) dejaria al chofer en 0, y uno junto a un motel con cargo le
   * pagaria la mitad de ese cargo por el mismo viaje que hace a la puerta.
   */
  private driverPayoutFor(service: Servicios): number {
    return service.presetLocationId || service.cobradoComoLugarId
      ? 60
      : Number(
          service.customerTransportCharge ?? service.totalTransporte ?? 0,
        ) / 2;
  }

  /**
   * Avisa a la modelo de que ya tiene la captura de su Uber.
   *
   * Con transporte externo, esa captura es lo unico que le dice en que coche se
   * sube: sin ella no sabe ni la placa.
   *
   * El texto no dice mas de la cuenta: se lee en la pantalla de bloqueo y el
   * detalle esta detras del toque.
   */
  private async avisarCapturaDeUber(trip: Viajes): Promise<void> {
    const usuarioId = trip.servicio?.empleada?.usuarioId;
    if (!usuarioId) return;

    try {
      await this.notificationsService.notificar(usuarioId, {
        titulo: 'Ya tienes los datos de tu Uber',
        cuerpo: 'Toca para ver la captura en tu portal.',
        url: '/empleada/portal',
        tag: `uber-${trip.id}`,
        requireInteraction: true,
        relatedEntityId: trip.id,
      });
    } catch (err) {
      this.logger.error(
        'Error enviando el aviso push de la captura del Uber:',
        err,
      );
    }
  }

  async saveUberScreenshotFromDashboard(
    tripId: string,
    actorId: string,
    file: any,
  ): Promise<{ imageUrl: string }> {
    /*
     * La captura queda en el almacen y ella la ve en su portal tras el aviso.
     */
    const trip = await this.getAuthorizedUberTrip(tripId, actorId);

    const evidence = await this.uploadService.uploadEvidence({
      buffer: file.buffer,
      contentType: file.mimetype,
      folder: 'uber',
      scopeId: trip.id,
    });
    await this.viajesRepository.update(trip.id, {
      uberScreenshotUrl: evidence.url,
      uberScreenshotUploadedAt: new Date(),
    });
    await this.avisarCapturaDeUber(trip);

    return { imageUrl: evidence.url };
  }

  async confirmUberFare(
    tripId: string,
    actorId: string,
    amount: number,
    motivo?: string,
  ): Promise<Viajes> {
    if (
      !Number.isFinite(amount) ||
      amount <= 0 ||
      Math.abs(Math.round(amount * 100) - amount * 100) > 1e-8
    ) {
      throw new BadRequestException(
        'El costo debe ser positivo y tener máximo dos decimales',
      );
    }
    const trip = await this.getAuthorizedUberTrip(tripId, actorId);
    if (trip.estado === 'cancelado') {
      throw new ConflictException(
        'La tarifa no puede registrarse en un viaje cancelado',
      );
    }
    const actor = await this.usuariosRepository.findOneBy({ id: actorId });
    if (!actor) throw new ConflictException('Usuario no autorizado');

    /*
     * Corregir una tarifa ya confirmada ya no se bloquea cuando la entrega de
     * efectivo esta saldada: la sincronizacion del corte reabre la obligacion
     * por la diferencia si sube, devuelve el sobrante como ajuste si baja, y
     * anota un ajuste en la semana abierta si la semana ya se liquido. A cambio
     * la correccion exige motivo y deja asiento.
     */
    const esCorreccion =
      Boolean(trip.fareConfirmedAt) && toCents(trip.tarifa) !== toCents(amount);
    const motivoLimpio = motivo?.trim() ?? '';
    if (esCorreccion && motivoLimpio.length < 10) {
      throw new BadRequestException(
        'Indica el motivo de la corrección (mínimo 10 caracteres)',
      );
    }
    const newEstado = ['aceptado', 'en_camino', 'llegado', 'en_curso'].includes(
      trip.estado,
    )
      ? 'finalizado'
      : trip.estado;
    const cambiosDeTarifa = {
      tarifa: amount,
      fareConfirmedAt: new Date(),
      fareConfirmedByUserId: actorId,
      fareConfirmationOverride: false,
      estado: newEstado,
    };
    if (esCorreccion) {
      // La tarifa y su asiento van juntos: sin asiento no hay quien explique
      // por que cambio un importe que ya estaba en un corte.
      await this.viajesRepository.manager.transaction(async (manager) => {
        await manager.getRepository(Viajes).update(trip.id, cambiosDeTarifa);
        await manager.getRepository(ServiceAdminAudit).save(
          manager.getRepository(ServiceAdminAudit).create({
            serviceId: trip.servicioId,
            action: 'uber_fare_corrected',
            actorId: actor.id,
            actorRole: actor.rol,
            reason: motivoLimpio,
            previousState: trip.servicio?.estado ?? null,
            previousOperationalState: trip.servicio?.operationalState ?? null,
            financialSnapshot: {
              tarifa: Number(trip.tarifa),
              estado: trip.estado,
            },
            affectedDependencies: { tripId: trip.id, tipo: trip.tipo },
            result: {
              tarifa: amount,
              diferencia: fromCents(toCents(amount) - toCents(trip.tarifa)),
            },
          }),
        );
      });
    } else {
      await this.viajesRepository.update(trip.id, cambiosDeTarifa);
    }
    await this.liquidationSync.syncOfficeRecord(trip.servicioId);
    if (trip.tipo === 'regreso') {
      await this.sendFinalReceiptAndAward(trip.servicioId);
    }
    await this.cerrarLiquidacionSiProcede(trip.servicioId);
    const updated = await this.serviciosRepository.findOneBy({
      id: trip.servicioId,
    });
    this.realtimeEventsService.emitToBoss(trip.servicio.jefeId, {
      type: 'service_total_updated',
      data: {
        serviceId: trip.servicioId,
        tripId: trip.id,
        fare: amount,
        totalTransporte: updated?.totalTransporte,
        totalFinal: updated?.totalFinal,
      },
    });
    return trip;
  }

  async registerExternalTransportDetails(
    tripId: string,
    actorId: string,
    input: { platform: string; sharedLink: string; amount: number },
  ): Promise<Viajes> {
    const trip = await this.getAuthorizedUberTrip(tripId, actorId);
    return this.assignExternalTransport(
      trip.servicioId,
      actorId,
      input,
      trip.id,
    );
  }

  async assignInternalTransport(
    serviceId: string,
    actorId: string,
  ): Promise<Viajes> {
    const result = await this.serviciosRepository.manager.transaction(
      async (manager) => {
        const service = await manager
          .getRepository(Servicios)
          .createQueryBuilder('service')
          .setLock('pessimistic_write')
          .where('service.id = :serviceId', { serviceId })
          .getOne();
        if (!service) throw new NotFoundException('Servicio no encontrado');

        const [actor, employee] = await Promise.all([
          manager.findOneBy(Usuarios, { id: actorId }),
          manager.findOneBy(Empleadas, { id: service.empleadaId }),
        ]);
        if (
          !actor ||
          (actor.rol !== 'admin' &&
            (actor.rol !== 'jefe' ||
              (service.jefeId !== actor.id &&
                employee?.jefeId !== actor.id &&
                employee?.jefeSecundarioId !== actor.id)))
        ) {
          throw new ConflictException('No puedes gestionar este servicio');
        }

        const state = this.serviceOperations.currentState(service);
        const tripType =
          state === 'esperando_transporte_ida'
            ? ('ida' as const)
            : state === 'preparando_regreso'
              ? ('regreso' as const)
              : null;
        if (!tripType) {
          if (
            state === 'transporte_ida_asignado' ||
            state === 'transporte_regreso_asignado'
          ) {
            const assigned = await manager.findOne(Viajes, {
              where: {
                servicioId: service.id,
                tipo: state === 'transporte_ida_asignado' ? 'ida' : 'regreso',
              },
            });
            if (assigned) return { trip: assigned, service, dispatch: false };
          }
          throw new ConflictException(
            `El transporte interno no puede asignarse desde el estado operativo "${state}"`,
          );
        }

        let trip = await manager.findOne(Viajes, {
          where: { servicioId: service.id, tipo: tripType },
          lock: { mode: 'pessimistic_write' },
        });
        if (trip?.choferId && !['notificado', 'creado'].includes(trip.estado)) {
          throw new ConflictException(
            'El viaje ya tiene un chofer interno asignado',
          );
        }
        trip ??= manager.create(Viajes, {
          servicioId: service.id,
          tipo: tripType,
          zona: 'domicilio',
        });
        Object.assign(trip, {
          choferId: null,
          choferesNotificados: [],
          repartoReintentos: 0,
          repartoUltimoIntentoAt: null,
          proveedorTransporte: 'interno',
          externalPlatform: null,
          externalSharedLink: null,
          tarifa: this.driverPayoutFor(service),
          driverPayout: this.driverPayoutFor(service),
          fareConfirmedAt: null,
          fareConfirmedByUserId: null,
          fareConfirmationOverride: false,
          estado: 'notificado',
          horaAceptacion: null,
          horaInicioViaje: null,
          horaFinViaje: null,
        });
        trip = await manager.save(Viajes, trip);
        return { trip, service, dispatch: true };
      },
    );

    if (result.dispatch) {
      await this.dispatchViaje(result.trip.id);
      this.realtimeEventsService.emitToBoss(result.service.jefeId, {
        type: 'internal_transport_selected',
        data: { serviceId, tripId: result.trip.id, tripType: result.trip.tipo },
      });
      this.realtimeEventsService.emitToEmployee(result.service.empleadaId, {
        type: 'internal_transport_selected',
        data: { serviceId, tripId: result.trip.id, tripType: result.trip.tipo },
      });
    }
    await this.liquidationSync.syncOfficeRecord(serviceId);
    return result.trip;
  }

  async assignExternalTransport(
    serviceId: string,
    actorId: string,
    input: { platform: string; sharedLink: string; amount: number },
    expectedTripId?: string,
  ): Promise<Viajes> {
    const platform = input.platform.trim();
    const sharedLink = input.sharedLink.trim();
    if (!platform) {
      throw new BadRequestException('Indica la plataforma de transporte');
    }
    if (
      !Number.isFinite(input.amount) ||
      input.amount <= 0 ||
      Math.abs(Math.round(input.amount * 100) - input.amount * 100) > 1e-8
    ) {
      throw new BadRequestException(
        'El costo debe ser positivo y tener máximo dos decimales',
      );
    }
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(sharedLink);
    } catch {
      throw new BadRequestException('El enlace compartido no es válido');
    }
    if (parsedUrl.protocol !== 'https:') {
      throw new BadRequestException('El enlace debe usar HTTPS');
    }
    const normalizedPlatform = platform.slice(0, 50);
    const result = await this.serviciosRepository.manager.transaction(
      async (manager) => {
        const service = await manager
          .getRepository(Servicios)
          .createQueryBuilder('service')
          .setLock('pessimistic_write')
          .where('service.id = :serviceId', { serviceId })
          .getOne();
        if (!service) throw new NotFoundException('Servicio no encontrado');

        const [actor, employee] = await Promise.all([
          manager.findOneBy(Usuarios, { id: actorId }),
          manager.findOneBy(Empleadas, { id: service.empleadaId }),
        ]);
        if (
          !actor ||
          (actor.rol !== 'admin' &&
            (actor.rol !== 'jefe' ||
              (service.jefeId !== actor.id &&
                employee?.jefeId !== actor.id &&
                employee?.jefeSecundarioId !== actor.id)))
        ) {
          throw new ConflictException('No puedes gestionar este servicio');
        }

        const state = this.serviceOperations.currentState(service);
        const tripType = [
          'esperando_transporte_ida',
          'transporte_ida_asignado',
        ].includes(state)
          ? ('ida' as const)
          : ['preparando_regreso', 'transporte_regreso_asignado'].includes(
                state,
              )
            ? ('regreso' as const)
            : null;
        if (!tripType) {
          throw new ConflictException(
            `El transporte externo no puede asignarse desde el estado operativo "${state}"`,
          );
        }

        let trip = await manager.findOne(Viajes, {
          where: { servicioId: service.id, tipo: tripType },
          lock: { mode: 'pessimistic_write' },
        });
        if (expectedTripId && trip?.id !== expectedTripId) {
          throw new ConflictException('El viaje ya no es el traslado activo');
        }

        const assignedState =
          tripType === 'ida'
            ? 'transporte_ida_asignado'
            : 'transporte_regreso_asignado';
        const alreadyAssigned = state === assignedState;
        if (
          alreadyAssigned &&
          trip?.proveedorTransporte === 'uber' &&
          trip.externalPlatform === normalizedPlatform &&
          trip.externalSharedLink === sharedLink &&
          Number(trip.tarifa) === input.amount &&
          trip.fareConfirmedAt
        ) {
          return {
            trip,
            service,
            employeeUserId: employee?.usuarioId ?? null,
            assignedNow: false,
          };
        }
        if (alreadyAssigned && trip?.externalSharedLink) {
          throw new ConflictException('El transporte externo ya fue asignado');
        }
        if (
          trip?.choferId &&
          !['notificado', 'creado', 'pendiente'].includes(trip.estado)
        ) {
          throw new ConflictException(
            'El viaje ya tiene un chofer interno asignado',
          );
        }

        const now = new Date();
        trip ??= manager.create(Viajes, {
          servicioId: service.id,
          tipo: tripType,
          zona: 'domicilio',
        });
        Object.assign(trip, {
          choferId: null,
          choferesNotificados: [],
          proveedorTransporte: 'uber',
          externalPlatform: normalizedPlatform,
          externalSharedLink: sharedLink,
          tarifa: input.amount,
          driverPayout: 0,
          fareConfirmedAt: now,
          fareConfirmedByUserId: actorId,
          fareConfirmationOverride: false,
          estado: 'aceptado',
          horaAceptacion: now,
          horaInicioViaje: null,
          horaFinViaje: null,
        });
        trip = await manager.save(Viajes, trip);

        const waitingState =
          tripType === 'ida'
            ? 'esperando_transporte_ida'
            : 'preparando_regreso';
        if (state === waitingState) {
          await this.serviceOperations.transition(
            service.id,
            tripType === 'ida'
              ? 'asignar_transporte_ida'
              : 'asignar_transporte_regreso',
            { userId: actorId, type: actor.rol },
            {
              manager,
              eventType: 'EXTERNAL_TRANSPORT_ASSIGNED',
              payload: {
                tripId: trip.id,
                tripType,
                platform: normalizedPlatform,
                cost: input.amount,
              },
              patch:
                tripType === 'regreso'
                  ? { proximoRecordatorioRegresoAt: null }
                  : undefined,
            },
          );
        } else {
          await this.serviceOperations.recordEvent(
            service.id,
            'EXTERNAL_TRANSPORT_DETAILS_REGISTERED',
            { userId: actorId, type: actor.rol },
            {
              tripId: trip.id,
              tripType,
              platform: normalizedPlatform,
              cost: input.amount,
            },
            manager,
          );
        }
        return {
          trip,
          service,
          employeeUserId: employee?.usuarioId ?? null,
          assignedNow: true,
        };
      },
    );

    if (!result.assignedNow) return result.trip;
    await this.liquidationSync.syncOfficeRecord(serviceId);
    this.realtimeEventsService.emitToEmployee(result.service.empleadaId, {
      type: 'external_transport_assigned',
      data: { serviceId, tripId: result.trip.id, tripType: result.trip.tipo },
    });
    this.realtimeEventsService.emitToBoss(result.service.jefeId, {
      type: 'external_transport_assigned',
      data: { serviceId, tripId: result.trip.id, tripType: result.trip.tipo },
    });
    if (result.employeeUserId) {
      await this.avisar(result.employeeUserId, {
        titulo: 'Tu transporte está listo',
        cuerpo: 'Abre tu portal para ver el viaje.',
        url: '/empleada/servicio',
        tag: `transporte-${result.trip.id}`,
        requireInteraction: true,
        relatedEntityId: result.trip.id,
        dedupeKey: `employee:external_transport_assigned:${serviceId}:event`,
      });
    }
    return result.trip;
  }

  /**
   * Viajes cancelados que siguen esperando el cierre de su costo.
   *
   * Es la bandeja que evita que un Uber ya pagado se pierda: mientras aparezca
   * aqui, hay dinero gastado que todavia no entro a ningun corte.
   */
  async listPendingCancellationCosts(actor: Usuarios): Promise<
    Array<{
      id: string;
      tipo: 'ida' | 'regreso';
      servicioId: string;
      empleadaNombre: string | null;
      canceladoAt: Date | null;
      motivoCancelacion: string | null;
      notaCancelacion: string | null;
      uberScreenshotUrl: string | null;
    }>
  > {
    const trips = await this.viajesRepository.find({
      where: {
        canceladoConCosto: true,
        fareConfirmedAt: IsNull(),
        ...(actor.rol === 'admin' ? {} : { servicio: { jefeId: actor.id } }),
      },
      relations: { servicio: { empleada: true } },
      order: { horaNotificacion: 'DESC' },
      take: 100,
    });

    return trips.map((trip) => ({
      id: trip.id,
      tipo: trip.tipo,
      servicioId: trip.servicioId,
      empleadaNombre: trip.servicio?.empleada?.nombreArtistico ?? null,
      canceladoAt: trip.servicio?.canceladoAt ?? null,
      motivoCancelacion: trip.servicio?.motivoCancelacion ?? null,
      notaCancelacion: trip.servicio?.notaCancelacion ?? null,
      uberScreenshotUrl: trip.uberScreenshotUrl,
    }));
  }

  /**
   * Cierra el costo de un viaje cancelado que ya estaba despachado.
   *
   * Es la contraparte de la bandera que pone `cancel`: la oficina confirma la
   * tarifa que de verdad se pago, o declara con un cero que el viaje nunca
   * llego a salir. En ambos casos el viaje deja de estar pendiente y el corte
   * se recalcula con el gasto real.
   */
  async settleCancelledTripCost(
    tripId: string,
    actorId: string,
    amount: number,
    chargeToClient = false,
  ): Promise<{ settled: true; amount: number; chargeToClient: boolean }> {
    if (
      !Number.isFinite(amount) ||
      amount < 0 ||
      Math.abs(Math.round(amount * 100) - amount * 100) > 1e-8
    ) {
      throw new BadRequestException(
        'El costo no puede ser negativo y admite máximo dos decimales',
      );
    }

    const trip = await this.getAuthorizedUberTrip(tripId, actorId);
    if (!trip.canceladoConCosto) {
      throw new ConflictException(
        'Este viaje no quedó pendiente de cerrar por una cancelación',
      );
    }
    if (trip.fareConfirmedAt) {
      throw new ConflictException('El costo de este viaje ya fue cerrado');
    }

    const actor = await this.usuariosRepository.findOneBy({ id: actorId });
    if (!actor) throw new ConflictException('Usuario no autorizado');

    // Declarar que no costo nada no necesita comprobante; cobrar si.
    const hasScreenshot = Boolean(trip.uberScreenshotUrl);
    const override = amount > 0 && !hasScreenshot;
    if (override && actor.rol !== 'admin') {
      throw new ConflictException(
        'Sin captura del Uber solo un administrador puede registrar el costo',
      );
    }

    // Un viaje que no costo nada no se le puede cobrar a nadie.
    const cobrado = amount > 0 && chargeToClient;

    await this.viajesRepository.update(trip.id, {
      tarifa: amount,
      fareConfirmedAt: new Date(),
      fareConfirmedByUserId: actorId,
      fareConfirmationOverride: override,
      costoCobradoAlCliente: cobrado,
    });
    await this.liquidationSync.syncCancelledRecord(trip.servicioId);

    return { settled: true, amount, chargeToClient: cobrado };
  }

  /**
   * Corrige el motivo de una cancelacion ya registrada.
   *
   * Los servicios cancelados antes de que existiera el campo no tienen motivo,
   * y en una cancelacion apurada se elige mal. Sin poder corregirlo, el dato
   * que decide quien asume el costo se queda mal para siempre. No se toca
   * `canceladoPorUserId`: quien cancelo sigue siendo quien cancelo, aunque otro
   * complete despues el motivo.
   */
  async updateCancellationDetails(
    id: string,
    actor: Usuarios,
    dto: CancelServiceDto,
  ): Promise<{ updated: true }> {
    const service = await this.findOne(id);
    this.assertActorCanManageService(service, actor);

    if (service.estado !== 'cancelado') {
      throw new ConflictException(
        'Solo un servicio cancelado tiene motivo de cancelación',
      );
    }

    await this.serviciosRepository.update(id, {
      motivoCancelacion: dto.reason,
      notaCancelacion: dto.note?.trim() || null,
    });

    return { updated: true };
  }

  private async getAuthorizedUberTrip(
    tripId: string,
    actorId: string,
  ): Promise<Viajes> {
    const trip = await this.viajesRepository.findOne({
      where: { id: tripId },
      relations: { servicio: { jefe: true, empleada: { usuario: true } } },
    });
    if (!trip || trip.proveedorTransporte !== 'uber') {
      throw new NotFoundException('Viaje Uber no encontrado');
    }
    const actor = await this.usuariosRepository.findOneBy({ id: actorId });
    if (
      !actor ||
      (actor.rol !== 'admin' && trip.servicio.jefeId !== actor.id)
    ) {
      throw new ConflictException('No puedes modificar este viaje');
    }
    return trip;
  }

  async sendFinalReceiptAndAward(servicioId: string): Promise<void> {
    const servicio = await this.serviciosRepository.findOne({
      where: { id: servicioId },
      relations: { cliente: true, empleada: { usuario: true } },
    });
    if (!servicio || servicio.estado !== 'finalizado') return;

    /*
     * El monto definitivo lo lee en su portal. El importe no viaja en el aviso:
     * se ve en la pantalla de bloqueo. La clave es por servicio porque este
     * metodo se alcanza por varios caminos de cierre del transporte.
     */
    await this.avisar(servicio.empleada?.usuarioId, {
      titulo: 'Monto definitivo listo',
      cuerpo: 'Ya puedes ver el total final de tu servicio en tu portal.',
      url: '/empleada/portal',
      tag: `monto-${servicio.id}`,
      relatedEntityId: servicio.id,
      dedupeKey: `employee:final_amount:${servicio.id}`,
    });
    if (servicio.clienteId) {
      this.realtimeEventsService.emitToClient(servicio.clienteId, {
        type: 'service_total_updated',
        data: {
          serviceId: servicio.id,
          totalBase: servicio.totalBase,
          totalTransporte: servicio.totalTransporte,
          totalFinal: servicio.totalFinal,
        },
      });
    }
  }

  async updateUberStatus(
    tripId: string,
    actorId: string,
    action:
      | 'uber_en_route'
      | 'uber_arrived'
      | 'employee_en_route'
      | 'employee_arrived',
    forceByBoss: boolean = false,
  ): Promise<void> {
    const trip = await this.viajesRepository.findOne({
      where: { id: tripId },
      relations: {
        servicio: {
          cliente: true,
          empleada: { usuario: true, jefe: true },
          jefe: true,
        },
      },
    });
    if (!trip) throw new NotFoundException('Viaje no encontrado');
    const actor = await this.usuariosRepository.findOneBy({ id: actorId });
    if (!actor) throw new ConflictException('Usuario no autorizado');
    const bossAction = action === 'uber_en_route' || action === 'uber_arrived';
    if (bossAction && trip.proveedorTransporte !== 'uber') {
      throw new NotFoundException('Viaje Uber no encontrado');
    }
    if (
      bossAction &&
      actor.rol !== 'admin' &&
      (actor.rol !== 'jefe' || actor.id !== trip.servicio.jefeId)
    ) {
      throw new ConflictException(
        'Solo el jefe asignado puede actualizar el Uber',
      );
    }
    /*
     * En un grupal el viaje lo marca quien va en el: la responsable (titular
     * del servicio) o cualquiera de sus pasajeras. Antes solo la titular, y las
     * demas no podian avisar que ya iban en su coche.
     */
    const esPasajera =
      !bossAction &&
      !forceByBoss &&
      actor.rol === 'empleada' &&
      trip.servicio.serviceType === 'grupal' &&
      trip.servicio.empleada?.usuarioId !== actor.id &&
      (await this.esPasajeraDelViaje(trip.id, actor.id));
    if (
      !bossAction &&
      !forceByBoss &&
      !esPasajera &&
      (actor.rol !== 'empleada' ||
        trip.servicio.empleada?.usuarioId !== actor.id)
    ) {
      throw new ConflictException(
        'Solo la empleada asignada puede actualizar el viaje',
      );
    }
    if (!bossAction && forceByBoss) {
      this.assertActorCanManageService(trip.servicio, actor);
    }
    /*
     * El viaje con chofer lo avanza el chofer desde su portal. La empleada solo
     * marca su trayecto cuando el transporte es externo: la interfaz no le
     * ofrece esos botones en un viaje interno, pero la API los aceptaba y
     * dejaba el viaje terminado sin chofer y al chofer sin poder cerrarlo. El
     * jefe si puede forzarlo, que es la salida cuando un viaje se atasca.
     */
    if (!bossAction && !forceByBoss && trip.proveedorTransporte === 'interno') {
      throw new ConflictException(
        'Este viaje lo avanza el chofer desde su portal',
      );
    }
    /*
     * El estado del servicio se comprueba ANTES de escribir el viaje. Antes se
     * comprobaba al final, en `advanceOperationForTrip`: si no cuadraba, el 409
     * llegaba con el viaje ya en `en_curso` o `finalizado`.
     */
    // El estado operativo del servicio es de la responsable: el trayecto de una
    // pasajera solo mueve su propio viaje.
    if (
      !esPasajera &&
      (action === 'employee_en_route' || action === 'employee_arrived')
    ) {
      resolverAvanceDeEmpleada({
        estado: this.serviceOperations.currentState(trip.servicio),
        tieneEstadoOperativo: Boolean(trip.servicio.operationalState),
        tramo: trip.tipo,
        avance: action === 'employee_en_route' ? 'en_route' : 'arrived',
      });
    }

    let resultingState = trip.estado;
    if (action === 'uber_en_route') {
      if (trip.estado !== 'aceptado') {
        throw new ConflictException('El Uber ya no puede marcarse en camino');
      }
      if (Number(trip.tarifa) <= 0) {
        throw new ConflictException('Primero registra la tarifa del Uber');
      }
      resultingState = 'en_camino';
      await this.viajesRepository.update(trip.id, {
        estado: resultingState,
      });
    } else if (action === 'uber_arrived') {
      if (trip.estado !== 'en_camino') {
        throw new ConflictException(
          'Primero confirma que el Uber va en camino',
        );
      }
      resultingState = 'llegado';
      await this.viajesRepository.update(trip.id, { estado: resultingState });
    } else if (action === 'employee_en_route') {
      /*
       * Tambien desde 'en_camino' y 'llegado'.
       *
       * El jefe y la empleada mueven el mismo viaje por dos caminos: el jefe
       * marca el Uber en camino y luego que llego, la empleada marca que ya
       * subio. Exigir aqui 'aceptado' hacia que el segundo paso del jefe --el
       * mismo mensaje que le dice a ella "cuando subas, presiona Ya estoy en
       * el Uber"-- dejara ese boton inservible: al pulsarlo recibia "El viaje
       * ya no puede iniciarse".
       */
      if (
        ![
          'notificado',
          'creado',
          'pendiente',
          'aceptado',
          'en_camino',
          'llegado',
          'en_curso',
          'finalizado',
        ].includes(trip.estado)
      ) {
        throw new ConflictException('El viaje ya no puede iniciarse');
      }
      resultingState = 'en_curso';
      if (trip.estado !== 'en_curso' && trip.estado !== 'finalizado') {
        await this.viajesRepository.update(trip.id, {
          estado: resultingState,
          horaInicioViaje: new Date(),
        });
      } else {
        resultingState = trip.estado;
      }
    } else if (action === 'employee_arrived') {
      if (!['en_curso', 'finalizado'].includes(trip.estado))
        throw new ConflictException('Primero confirma que vas en camino');
      const now = new Date();
      resultingState = 'finalizado';
      if (trip.estado !== 'finalizado') {
        await this.viajesRepository.update(trip.id, {
          estado: resultingState,
          horaFinViaje: now,
        });
      }
      if (trip.tipo === 'regreso' && !(await this.quedaOtroRegreso(trip))) {
        // Un segundo toque sobre "llegué" es idempotente. TypeORM no admite
        // `update(id, {})`: si la llegada ya estaba registrada, no hay ninguna
        // escritura que hacer y se continúa con las comprobaciones de cierre.
        if (!trip.servicio.horaLlegadaCasa) {
          await this.serviciosRepository.update(trip.servicioId, {
            horaLlegadaCasa: now,
          });
        }
        // Quien decide si ya se puede cerrar es `cerrarLiquidacionSiProcede`,
        // que mira TODOS los viajes: aqui solo se sabe de este.
        await this.cerrarLiquidacionSiProcede(trip.servicioId);
        await this.liquidationSync
          .syncOfficeRecord(trip.servicioId)
          .catch((error) =>
            this.logger.error(
              `El viaje ${trip.id} finalizó, pero no se pudo sincronizar su liquidación`,
              error,
            ),
          );
      }
    }

    if (!esPasajera) await this.advanceOperationForTrip(trip, action, actorId);

    /*
     * Lo que marca el jefe sobre el Uber se le cuenta a la modelo. El evento en
     * vivo y su push salen siempre, para que el portal se entere sin
     * recargar. Lo que marca ella
     * misma no se le confirma: ya lo ve en la pantalla donde lo marco.
     */
    if (bossAction && trip.proveedorTransporte === 'uber') {
      this.realtimeEventsService.emitToEmployee(trip.servicio.empleadaId, {
        type: action,
        data: { tripId: trip.id, serviceId: trip.servicioId },
      });
      await this.avisar(trip.servicio.empleada?.usuarioId, {
        titulo:
          action === 'uber_arrived'
            ? 'Tu Uber ya llegó'
            : 'Tu Uber va en camino',
        cuerpo:
          action === 'uber_arrived'
            ? 'Está en el punto de recogida. Toca para verlo.'
            : 'Va a recogerte. Toca para ver los datos del coche.',
        url: '/empleada/portal',
        tag: `uber-${trip.id}`,
        requireInteraction: true,
        relatedEntityId: trip.id,
        dedupeKey: `employee:${action}:${trip.id}`,
      });
    }
    if (!bossAction) {
      if (trip.tipo === 'ida') {
        const respaldoTrayecto =
          action === 'employee_arrived'
            ? 'Ya llegué al punto que cuadramos, aquí te espero'
            : 'Ya voy en camino, nos vemos pronto';
        const redactarTrayecto = unaVez(() =>
          this.aiMessageService.generate(
            action === 'employee_arrived'
              ? 'employee_arrived'
              : 'employee_on_the_way',
            { employeeName: trip.servicio.empleada?.nombreArtistico },
            respaldoTrayecto,
          ),
        );
        await this.avisarClienteWeb(trip.servicio, redactarTrayecto, {
          respaldo: respaldoTrayecto,
        });
        if (trip.servicio.clienteId) {
          this.realtimeEventsService.emitToClient(trip.servicio.clienteId, {
            type: action,
            data: { tripId: trip.id, serviceId: trip.servicioId },
          });
        }
      }
    }
    if (
      action === 'employee_arrived' &&
      trip.tipo === 'regreso' &&
      trip.servicio.clienteId
    ) {
      // No notificar al cliente que la empleada llegó a su casa en viaje de regreso
      this.realtimeEventsService.emitToClient(trip.servicio.clienteId, {
        type: 'service_fully_completed',
        data: { serviceId: trip.servicioId, tripId: trip.id },
      });
    }
    // El jefe se entera por el push que el puente deriva de este evento.
    this.realtimeEventsService.emitToBoss(trip.servicio.jefeId, {
      type: 'trip_status_updated',
      data: {
        serviceId: trip.servicioId,
        tripId: trip.id,
        action,
        state: resultingState,
        tripType: trip.tipo,
        // El panel lo necesita para decir de quien habla el aviso. En el push
        // no va: ese se lee en la pantalla de bloqueo, a la vista de quien
        // pase, y ahi los nombres no salen nunca.
        employeeName: trip.servicio.empleada?.nombreArtistico ?? null,
      },
    });
  }

  /** Esta apartada en un grupo que sigue vivo (y su reserva no vencio). */
  private async reservadaEnGrupo(empleadaId: string): Promise<boolean> {
    const filas: unknown[] = await this.serviciosRepository.manager.query(
      `SELECT 1
         FROM service_participants p
         JOIN servicios s ON s.id = p.service_id
        WHERE p.employee_id = $1
          AND p.status IN ('reservada', 'pendiente_pago', 'activa')
          AND (p.hold_expires_at IS NULL OR p.hold_expires_at > now())
          AND s.service_type = 'grupal'
          AND s.estado IN ('pendiente', 'en_curso')
          AND s.deleted_at IS NULL
        LIMIT 1`,
      [empleadaId],
    );
    return filas.length > 0;
  }

  /** Va en este viaje como pasajera (grupales: una unidad lleva a varias). */
  private async esPasajeraDelViaje(
    tripId: string,
    usuarioId: string,
  ): Promise<boolean> {
    const filas: unknown[] = await this.viajesRepository.manager.query(
      `SELECT 1
         FROM trip_passengers tp
         JOIN empleadas e ON e.id = tp.employee_id
        WHERE tp.trip_id = $1 AND e.usuario_id = $2
        LIMIT 1`,
      [tripId, usuarioId],
    );
    return filas.length > 0;
  }

  /**
   * Un grupal tiene un regreso por unidad: la llegada a casa del servicio se
   * anota cuando termina el ultimo, no el primero. En un individual nunca hay
   * otro.
   */
  private async quedaOtroRegreso(trip: Viajes): Promise<boolean> {
    if (trip.servicio?.serviceType !== 'grupal') return false;
    return this.viajesRepository.exists({
      where: {
        servicioId: trip.servicioId,
        tipo: 'regreso',
        id: Not(trip.id),
        estado: Not(In(['finalizado', 'cancelado', 'rechazado'])),
      },
    });
  }

  private async advanceOperationForTrip(
    trip: Viajes,
    action:
      | 'uber_en_route'
      | 'uber_arrived'
      | 'employee_en_route'
      | 'employee_arrived',
    actorId: string,
  ): Promise<void> {
    const state = this.serviceOperations.currentState(trip.servicio);
    if (action === 'uber_en_route' && state === 'esperando_transporte_ida') {
      await this.markTransportAssigned(trip.servicioId, actorId, 'jefe');
      return;
    }
    if (action === 'uber_arrived') return;

    await this.markEmployeeTripProgress(
      trip.servicioId,
      trip.tipo,
      action === 'employee_en_route' ? 'en_route' : 'arrived',
      { userId: actorId, type: 'empleada' },
    );
  }
}

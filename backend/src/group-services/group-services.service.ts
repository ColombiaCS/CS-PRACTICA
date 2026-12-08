import {
  BadRequestException,
  ConflictException,
  forwardRef,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  EntityManager,
  In,
  LessThanOrEqual,
  MoreThan,
  Not,
  Repository,
} from 'typeorm';
import { Choferes } from '../drivers/entities/driver.entity';
import { Clientes } from '../clients/entities/client.entity';
import { DisciplineService } from '../discipline/discipline.service';
import { Empleadas } from '../employees/entities/employee.entity';
import { RealtimeEventsService } from '../realtime/realtime.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PaymentReceiptEvent } from '../services/entities/payment-receipt-event.entity';
import { PaymentReceiptValidations } from '../services/entities/payment-receipt-validation.entity';
import { Servicios } from '../services/entities/service.entity';
import {
  camposDeCercania,
  seleccionarPorCercania,
  UBICACION_POR_APROBAR_BLOQUEA_PAGOS,
  ubicacionVetadaPorAprobar,
} from '../transport-operations/cobro-por-cercania';
import { TransportSetting } from '../transport-operations/entities/transport-setting.entity';
import { PresetServiceLocation } from '../transport-operations/entities/preset-service-location.entity';
import { EmployeeCashObligation } from '../transport-operations/entities/employee-cash-obligation.entity';
import { Viajes } from '../trips/entities/trip.entity';
import { Usuarios } from '../users/entities/user.entity';
import {
  AddGroupParticipantDto,
  ChangeGroupDurationDto,
  ChangeGroupResponsibleDto,
  ConfigureGroupTransportDto,
  ConfirmGroupQuoteDto,
  CreateGroupRequestDto,
  ManualTransportChargeDto,
  RegisterGroupPaymentDto,
  RemoveGroupParticipantDto,
  ReserveGroupSelectionDto,
  ResolveGroupRefundDto,
  RevertPendingDurationDto,
  UpdateGroupRequestDto,
} from './dto/group-service.dto';
import { GroupServiceRequest } from './entities/group-service-request.entity';
import { GroupServiceRequestSelection } from './entities/group-service-request-selection.entity';
import { ServiceGroupAudit } from './entities/service-group-audit.entity';
import { ServiceParticipant } from './entities/service-participant.entity';
import { ServicePayment } from './entities/service-payment.entity';
import { ServiceRefund } from './entities/service-refund.entity';
import { TripPassenger } from './entities/trip-passenger.entity';
import { ConfigService } from '@nestjs/config';
import {
  ADVISORY_LOCKS,
  withAdvisoryLock,
} from '../common/scheduling/advisory-lock';
import { describeError } from '../common/errors/error-message';
import { fromCents, multiplyMoney, sumMoney, toCents } from '../common/money';
import {
  CancelServiceDto,
  CerrarPorOficinaDto,
} from '../services/dto/cancel-service.dto';
import { type CancellationReason } from '../services/cancellation-reasons';
import { OfficeLiquidationSyncService } from '../liquidations/office-liquidation-sync.service';
import { ServicesService } from '../services/services.service';
import { GroupBossAssignmentService } from './group-boss-assignment.service';
import {
  GrupoEnChatWebService,
  PLAZO_DE_PAGO_MINUTOS,
  type MensajeDelGrupo,
  type PedidoGrupalDelChat,
} from './grupo-en-chat-web.service';

type Actor = Pick<Usuarios, 'id' | 'rol'>;

/** Un chofer al que una unidad le fue quitada o cambiada de proveedor. */
type ChoferSoltado = { tripId: string; choferId: string; aceptado: boolean };

/** Lo que una cancelacion deja por hacer despues del commit. */
type CancelacionDeGrupo = {
  serviceId: string;
  jefeId: string;
  conversationId: string | null;
  porVencimiento: boolean;
  viajes: Viajes[];
  employeeIds: string[];
  usuarioIds: string[];
  reembolsoPendiente: number;
};

@Injectable()
export class GroupServicesService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(GroupServicesService.name);
  private static readonly HOLD_MS = PLAZO_DE_PAGO_MINUTOS * 60 * 1000;
  /** Cuanto espera un grupo sin pago pendiente antes de avisar que no inicia. */
  private static readonly AVISO_SIN_INICIAR_MS = 2 * 60 * 60 * 1000;
  private cleanupTimer?: NodeJS.Timeout;

  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(GroupServiceRequest)
    private readonly requests: Repository<GroupServiceRequest>,
    @InjectRepository(GroupServiceRequestSelection)
    private readonly selections: Repository<GroupServiceRequestSelection>,
    @InjectRepository(ServiceParticipant)
    private readonly participants: Repository<ServiceParticipant>,
    @InjectRepository(ServicePayment)
    private readonly payments: Repository<ServicePayment>,
    @InjectRepository(ServiceGroupAudit)
    private readonly auditRepository: Repository<ServiceGroupAudit>,
    @InjectRepository(Servicios)
    private readonly services: Repository<Servicios>,
    @InjectRepository(Empleadas)
    private readonly employees: Repository<Empleadas>,
    @InjectRepository(Viajes)
    private readonly trips: Repository<Viajes>,
    @InjectRepository(ServiceRefund)
    private readonly refunds: Repository<ServiceRefund>,
    private readonly discipline: DisciplineService,
    private readonly realtime: RealtimeEventsService,
    private readonly notifications: NotificationsService,
    private readonly config: ConfigService,
    private readonly liquidationSync: OfficeLiquidationSyncService,
    @Inject(forwardRef(() => ServicesService))
    private readonly servicesService: ServicesService,
    private readonly bossAssignment: GroupBossAssignmentService,
    private readonly grupoWeb: GrupoEnChatWebService,
  ) {}

  onModuleInit(): void {
    this.cleanupTimer = setInterval(
      () => void this.cicloDeLiberacion(),
      60_000,
    );
    this.cleanupTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
  }

  /**
   * Una pasada del temporizador. Con dos replicas cada una liberaba las mismas
   * reservas y el jefe recibia el aviso por duplicado; y sin el `catch` un
   * fallo de base de datos era un rechazo sin atender que tumbaba el proceso.
   */
  private async cicloDeLiberacion(): Promise<void> {
    try {
      await withAdvisoryLock(
        this.dataSource,
        ADVISORY_LOCKS.groupHoldRelease,
        async () => {
          await this.releaseExpiredHolds();
          await this.avisarGruposSinIniciar();
        },
      );
    } catch (error) {
      this.logger.error(
        `Error liberando reservas de grupo vencidas: ${describeError(error)}`,
      );
    }
  }

  async create(dto: CreateGroupRequestDto, actor: Actor) {
    if (!['jefe', 'admin'].includes(actor.rol)) {
      throw new ForbiddenException('No puedes crear solicitudes grupales');
    }
    const bossId =
      actor.rol === 'jefe'
        ? actor.id
        : await this.bossAssignment.resolve(dto.initialEmployeeId, actor.id);
    return this.createRequest(dto, bossId);
  }

  /**
   * Solicitud grupal desde una conversacion del chat web (decision 6 de la
   * Fase 5). La crea el jefe: el turno de la IA solo entrega la conversacion
   * al equipo cuando el cliente pide varias chicas. La conversacion pasa a
   * manos de quien organiza, para que la IA no conteste mientras se arma el
   * grupo, y desde ahi todo lo que se le dice al cliente sale por ese chat.
   */
  async createFromConversation(conversationId: string, actor: Actor) {
    if (!['jefe', 'admin'].includes(actor.rol)) {
      throw new ForbiddenException('No puedes crear solicitudes grupales');
    }
    const conversation = await this.grupoWeb.conversacionParaGrupo(
      conversationId,
      actor,
    );
    // Un cliente solo tiene una solicitud viva. Si ya la organiza otro jefe,
    // devolverla aqui le daria a este una solicitud que no puede tocar.
    const enCurso = await this.requests.findOne({
      where: {
        clientId: conversation.clientId,
        status: In([
          'esperando_jefe',
          'seleccionando',
          'reservada',
          'esperando_pago',
        ]),
      },
      select: { id: true, bossId: true },
    });
    if (enCurso && actor.rol !== 'admin' && enCurso.bossId !== actor.id) {
      throw new ConflictException(
        'El cliente ya tiene una solicitud grupal en curso con otro jefe',
      );
    }
    const bossId =
      actor.rol === 'jefe'
        ? actor.id
        : (enCurso?.bossId ??
          (await this.bossAssignment.resolve(
            conversation.employeeId,
            actor.id,
          )));
    const request = await this.createRequest(
      {
        clientId: conversation.clientId,
        initialEmployeeId: conversation.employeeId,
      },
      bossId,
      conversation.id,
    );
    await this.grupoWeb.tomarControl(conversation, actor.id);
    return this.findOne(request.id, actor);
  }

  /** Conversaciones del chat que piden un grupo y aun no tienen solicitud. */
  pendingConversations(actor: Actor): Promise<PedidoGrupalDelChat[]> {
    if (!['jefe', 'admin'].includes(actor.rol)) {
      throw new ForbiddenException('No puedes consultar solicitudes grupales');
    }
    return this.grupoWeb.pedidosPendientes(actor);
  }

  private async createRequest(
    dto: CreateGroupRequestDto,
    bossId: string,
    conversationId: string | null = null,
  ) {
    const client = await this.dataSource
      .getRepository(Clientes)
      .findOneBy({ id: dto.clientId });
    if (!client) throw new NotFoundException('Cliente no encontrado');
    await this.discipline.assertOperationallyAllowed('client', dto.clientId);

    const existing = await this.requests.findOne({
      where: {
        clientId: dto.clientId,
        status: In([
          'esperando_jefe',
          'seleccionando',
          'reservada',
          'esperando_pago',
        ]),
      },
      relations: { selections: { employee: true }, client: true, boss: true },
    });
    if (existing) {
      // Un cliente solo tiene una solicitud viva. Si ya la tenia (creada
      // a mano) y aun no hablaba por ningun chat web, se
      // le engancha este, para que la cotizacion le llegue donde escribe.
      if (conversationId && !existing.conversationId) {
        await this.requests.update(existing.id, { conversationId });
        existing.conversationId = conversationId;
        await this.audit(
          null,
          existing.id,
          bossId,
          'conversacion_web_enlazada',
          null,
          { conversationId },
        );
      }
      return existing;
    }

    const request = await this.requests.save(
      this.requests.create({
        clientId: dto.clientId,
        bossId,
        initialEmployeeId: dto.initialEmployeeId ?? null,
        bookingSessionId: dto.bookingSessionId ?? null,
        conversationId,
        serviceId: null,
        status: 'esperando_jefe',
        durationHours: null,
        paymentMethod: null,
        locationLat: null,
        locationLng: null,
        locationReference: null,
        holdExpiresAt: null,
        catalogVersion: 0,
        aiActive: false,
      }),
    );
    await this.audit(null, request.id, bossId, 'solicitud_creada', null, {
      initialEmployeeId: dto.initialEmployeeId ?? null,
      ...(conversationId ? { canal: 'web', conversationId } : {}),
    });
    this.realtime.emitToBoss(bossId, {
      type: 'group_service_request_created',
      data: request,
    });
    return this.findOne(request.id, { id: bossId, rol: 'jefe' });
  }

  async findAll(actor: Actor) {
    const solicitudes = await this.requests.find({
      where: actor.rol === 'admin' ? {} : { bossId: actor.id },
      relations: {
        client: { usuario: true },
        boss: true,
        initialEmployee: true,
        selections: { employee: true },
        service: {
          participantes: { employee: true },
          viajes: { passengers: { employee: true } },
          pagos: { receiptValidation: true },
          receiptValidations: true,
        },
      },
      order: { createdAt: 'DESC' },
    });
    // El nombre del cliente web vive en el usuario. Se
    // expone solo ese dato como clientNombre para no filtrar la entidad
    // Usuarios completa en la respuesta.
    return solicitudes.map(({ client, ...resto }) => ({
      ...resto,
      client: client ? { ...client, usuario: undefined } : client,
      clientNombre: client?.usuario?.nombre ?? null,
    }));
  }

  async findOne(id: string, actor: Actor) {
    const request = await this.requests.findOne({
      where: { id },
      relations: {
        client: true,
        boss: true,
        initialEmployee: true,
        selections: { employee: true },
        service: {
          cliente: true,
          participantes: { employee: { usuario: true } },
          viajes: { passengers: { employee: true }, chofer: true },
          pagos: { receiptValidation: true },
          receiptValidations: true,
        },
      },
    });
    if (!request) throw new NotFoundException('Solicitud grupal no encontrada');
    this.assertOwner(request, actor);
    return request;
  }

  async availableEmployees(actor: Actor) {
    if (!['jefe', 'admin'].includes(actor.rol)) {
      throw new ForbiddenException('No puedes consultar candidatas');
    }
    const employees = await this.employees.find({
      where: {
        disponible: true,
        catalogoActivo: true,
        esPrueba: false,
        // `enJornada` ademas de `activo`: una modelo que cerro su dia no debe
        // aparecer como candidata para un servicio grupal de esta noche.
        usuario: { activo: true, enJornada: true },
      },
      relations: { usuario: true, empleadaFotos: true, jefe: true },
    });
    if (!employees.length) return [];

    const ids = employees.map((employee) => employee.id);
    const conflicts = await this.dataSource.query(
      `SELECT DISTINCT employee_id
       FROM (
         SELECT employee_id
         FROM service_participants
         WHERE employee_id = ANY($1::uuid[])
           AND status IN ('reservada','pendiente_pago','activa')
           AND (hold_expires_at IS NULL OR hold_expires_at > now())
         UNION ALL
         SELECT employee_id
         FROM group_service_request_selections
         WHERE employee_id = ANY($1::uuid[])
           AND status = 'reservada' AND expires_at > now()
         UNION ALL
         SELECT empleada_id AS employee_id
         FROM servicios
         WHERE empleada_id = ANY($1::uuid[])
           AND service_type = 'individual'
           AND estado IN ('pendiente','agendado','en_curso')
         UNION ALL
         SELECT subject_id AS employee_id
         FROM disciplinary_sanctions
         WHERE subject_id = ANY($1::uuid[])
           AND subject_type = 'employee' AND status = 'active'
           AND starts_at <= now()
           AND (type = 'permanent_ban' OR ends_at > now())
       ) conflicts`,
      [ids],
    );
    const blocked = new Set<string>(
      conflicts.map((row: { employee_id: string }) => row.employee_id),
    );
    const candidates = employees.filter(
      (employee) => !blocked.has(employee.id),
    );
    return this.rankEmployeesByScore(candidates);
  }

  /**
   * Ordena candidatas por el mismo score usado en los KPIs (calificación − reportes
   * confirmados) en vez de orden alfabético, para que el jefe vea primero a las de
   * mejor desempeño al armar un servicio grupal.
   */
  private async rankEmployeesByScore(
    employees: Empleadas[],
  ): Promise<Empleadas[]> {
    if (employees.length === 0) return employees;
    const confirmedRows: Array<{ subject_id: string; confirmed: number }> =
      await this.dataSource.query(
        `SELECT subject_id, COUNT(*)::int AS confirmed
         FROM conduct_reports
         WHERE subject_type = 'employee' AND outcome = 'confirmado'
           AND created_at >= now() - interval '90 days'
           AND subject_id = ANY($1::uuid[])
         GROUP BY subject_id`,
        [employees.map((employee) => employee.id)],
      );
    const confirmedByEmployee = new Map(
      confirmedRows.map((row) => [row.subject_id, row.confirmed]),
    );
    const withScore = employees.map((employee) => {
      const rating =
        employee.promedioCalificacion != null
          ? Number(employee.promedioCalificacion)
          : 2.5;
      const confirmed = confirmedByEmployee.get(employee.id) ?? 0;
      const score = Math.max(0, Math.round((rating / 5) * 100 - confirmed * 8));
      return { employee, score };
    });
    withScore.sort(
      (a, b) =>
        b.score - a.score ||
        a.employee.nombreArtistico.localeCompare(b.employee.nombreArtistico),
    );
    return withScore.map((entry) => entry.employee);
  }

  async updateRequest(id: string, dto: UpdateGroupRequestDto, actor: Actor) {
    const request = await this.findRequestForMutation(id, actor);
    if (request.serviceId) {
      throw new ConflictException(
        'La solicitud ya generó un servicio; usa las acciones del servicio',
      );
    }
    const before = this.requestSnapshot(request);
    Object.assign(request, {
      ...(dto.durationHours !== undefined
        ? { durationHours: dto.durationHours }
        : {}),
      ...(dto.paymentMethod ? { paymentMethod: dto.paymentMethod } : {}),
      ...(dto.locationLat !== undefined
        ? { locationLat: dto.locationLat }
        : {}),
      ...(dto.locationLng !== undefined
        ? { locationLng: dto.locationLng }
        : {}),
      ...(dto.locationReference !== undefined
        ? { locationReference: dto.locationReference.trim() || null }
        : {}),
    });
    const saved = await this.requests.save(request);
    await this.audit(
      null,
      request.id,
      actor.id,
      'solicitud_actualizada',
      before,
      this.requestSnapshot(saved),
    );
    return this.findOne(id, actor);
  }

  /**
   * La conversacion con el cliente. Todo grupo nace del chat web; una solicitud
   * sin conversacion es un dato heredado y no tiene mensajes que mostrar.
   */
  async requestMessages(id: string, actor: Actor) {
    const request = await this.findOne(id, actor);
    this.assertConversacionWeb(request);
    return this.grupoWeb.mensajes(request);
  }

  async sendRequestMessage(id: string, message: string, actor: Actor) {
    const request = await this.findOne(id, actor);
    this.assertConversacionWeb(request);
    const enviado: MensajeDelGrupo = await this.grupoWeb.escribirDelJefe(
      request,
      message,
    );
    this.realtime.emitToBoss(request.bossId, {
      type: 'group_chat_message',
      data: enviado,
    });
    return enviado;
  }

  async openCatalog(id: string, actor: Actor) {
    const request = await this.findRequestForMutation(id, actor);
    if (request.serviceId)
      throw new ConflictException('La solicitud ya fue confirmada');
    // Decision 6 de la Fase 5: en el chat web el cliente no elige de un
    // catalogo con botones; las modelos las reserva el jefe desde el panel.
    throw new ConflictException(
      'El jefe elige a las modelos desde el panel; el cliente no recibe catalogo',
    );
  }

  async requestClientLocation(id: string, actor: Actor) {
    const request = await this.findOne(id, actor);
    this.assertConversacionWeb(request);
    await this.grupoWeb.pedirUbicacion(request);
    await this.audit(null, id, actor.id, 'ubicacion_solicitada', null, {
      canal: 'web',
    });
    return { sent: true };
  }

  /**
   * Todo grupo nace del chat web: sin conversacion no hay por donde hablar con
   * el cliente, y no existe otro canal al que recurrir.
   */
  private assertConversacionWeb(request: GroupServiceRequest): void {
    if (!request.conversationId)
      throw new ConflictException(
        'La solicitud no tiene conversacion en el chat web',
      );
  }

  /**
   * Usa como ubicacion del grupo el ultimo pin que el cliente mando por el
   * chat web. El pin no llega solo a la solicitud: lo
   * aplica el jefe, que es quien lo ve en la conversacion y decide si vale.
   * La cobertura no se juzga aqui, aqui.
   */
  async useChatLocation(id: string, actor: Actor) {
    const request = await this.findRequestForMutation(id, actor);
    if (request.serviceId)
      throw new ConflictException(
        'La solicitud ya generó un servicio; usa las acciones del servicio',
      );
    if (!request.conversationId)
      throw new ConflictException('La solicitud no viene del chat web');
    const pin = await this.grupoWeb.ultimaUbicacionDelCliente(
      request.conversationId,
    );
    if (!pin)
      throw new ConflictException(
        'El cliente todavía no compartió su ubicación en el chat',
      );
    const before = this.requestSnapshot(request);
    request.locationLat = pin.lat;
    request.locationLng = pin.lng;
    if (pin.address && !request.locationReference) {
      request.locationReference = pin.address.slice(0, 240);
    }
    const saved = await this.requests.save(request);
    await this.audit(null, id, actor.id, 'ubicacion_cliente_recibida', before, {
      ...this.requestSnapshot(saved),
      canal: 'web',
    });
    return this.findOne(id, actor);
  }

  async reserveSelections(
    id: string,
    dto: ReserveGroupSelectionDto,
    actor?: Actor,
  ) {
    const employeeIds = [...new Set(dto.employeeIds)];
    if (employeeIds.length < 2)
      throw new BadRequestException('Selecciona al menos dos empleadas');
    const expiresAt = new Date(Date.now() + GroupServicesService.HOLD_MS);

    await this.dataSource.transaction(async (manager) => {
      const request = await manager.findOne(GroupServiceRequest, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!request)
        throw new NotFoundException('Solicitud grupal no encontrada');
      if (actor) this.assertOwner(request, actor);
      if (
        dto.catalogVersion !== undefined &&
        dto.catalogVersion !== request.catalogVersion
      ) {
        throw new ConflictException(
          'El catálogo cambió; vuelve a abrirlo antes de confirmar',
        );
      }
      if (
        request.serviceId ||
        ['cancelada', 'vencida'].includes(request.status)
      )
        throw new ConflictException('La solicitud ya no admite selecciones');

      /*
       * Sin join en la consulta bloqueada: PostgreSQL no permite FOR UPDATE en
       * el lado nulo de un outer join, y `leftJoinAndSelect('employee.usuario')`
       * generaba exactamente eso. Reventaba con "FOR UPDATE cannot be applied
       * to nullable side of an outer join" cada vez que un cliente confirmaba
       * su selección de un servicio grupal. El mismo remedio ya se aplicó antes
       * en `services.service.ts` para un caso identico.
       */
      const employees = await manager
        .getRepository(Empleadas)
        .createQueryBuilder('employee')
        .setLock('pessimistic_write')
        .where('employee.id IN (:...employeeIds)', { employeeIds })
        .getMany();
      if (employees.length !== employeeIds.length)
        throw new BadRequestException('Una o más empleadas no existen');

      const usuarios = await manager.find(Usuarios, {
        where: { id: In(employees.map((employee) => employee.usuarioId)) },
      });
      const usuarioPorId = new Map(
        usuarios.map((usuario) => [usuario.id, usuario]),
      );
      for (const employee of employees) {
        const usuario = usuarioPorId.get(employee.usuarioId);
        if (
          !employee.disponible ||
          !employee.catalogoActivo ||
          !usuario?.activo ||
          !usuario.enJornada
        ) {
          throw new ConflictException(
            `${employee.nombreArtistico} ya no está disponible`,
          );
        }
        await this.assertEmployeeFree(manager, employee.id, id);
        await this.discipline.assertOperationallyAllowed(
          'employee',
          employee.id,
        );
      }

      await manager.update(
        GroupServiceRequestSelection,
        {
          requestId: id,
          employeeId: Not(In(employeeIds)),
          status: In(['seleccionada', 'reservada']),
        },
        { status: 'liberada' },
      );
      for (const employee of employees) {
        await manager.upsert(
          GroupServiceRequestSelection,
          {
            requestId: id,
            employeeId: employee.id,
            status: 'reservada',
            selectedBy: dto.selectedBy ?? (actor ? 'jefe' : 'cliente'),
            hourlyRateSnapshot: Number(employee.precioBaseHora),
            expiresAt,
          },
          ['requestId', 'employeeId'],
        );
      }
      request.status = 'reservada';
      request.holdExpiresAt = expiresAt;
      await manager.save(GroupServiceRequest, request);
      await manager.save(
        ServiceGroupAudit,
        manager.create(ServiceGroupAudit, {
          requestId: id,
          serviceId: null,
          actorUserId: actor?.id ?? null,
          action: 'seleccion_reservada',
          before: null,
          after: { employeeIds, expiresAt: expiresAt.toISOString() },
          reason: null,
        }),
      );
    });
    return this.findOne(
      id,
      actor ?? {
        id: (await this.requests.findOneByOrFail({ id })).bossId,
        rol: 'jefe',
      },
    );
  }

  async extendHold(id: string, actor: Actor) {
    const request = await this.findRequestForMutation(id, actor);
    // Tras cotizar tambien se puede alargar, pero solo mientras se espera el
    // pago: es justo cuando el jefe revisa un comprobante y la reserva corre.
    if (request.serviceId && request.status !== 'esperando_pago')
      throw new ConflictException('La solicitud ya fue confirmada');
    const expiresAt = new Date(Date.now() + GroupServicesService.HOLD_MS);
    await this.dataSource.transaction(async (manager) => {
      if (request.serviceId) {
        await manager.update(
          ServiceParticipant,
          { serviceId: request.serviceId, status: 'pendiente_pago' },
          { holdExpiresAt: expiresAt },
        );
      } else {
        await manager.update(
          GroupServiceRequestSelection,
          { requestId: id, status: 'reservada' },
          { expiresAt },
        );
      }
      request.holdExpiresAt = expiresAt;
      await manager.save(GroupServiceRequest, request);
    });
    await this.audit(null, id, actor.id, 'reserva_extendida', null, {
      expiresAt: expiresAt.toISOString(),
    });
    return this.findOne(id, actor);
  }

  async confirmQuote(id: string, dto: ConfirmGroupQuoteDto, actor: Actor) {
    const { serviceId, conversationId, ubicacionVetada, jefeId } =
      await this.dataSource.transaction(async (manager) => {
        const request = await manager.findOne(GroupServiceRequest, {
          where: { id },
          lock: { mode: 'pessimistic_write' },
        });
        if (!request)
          throw new NotFoundException('Solicitud grupal no encontrada');
        this.assertOwner(request, actor);
        if (request.serviceId)
          throw new ConflictException('La cotización ya fue confirmada');
        this.assertRequestComplete(request);
        // Un pago mixto no tiene reparto: no se cotiza (los pedidos viejos).
        if (request.paymentMethod === 'mixto')
          throw new BadRequestException(
            'El pago mixto no está disponible en servicios grupales',
          );
        await this.discipline.assertOperationallyAllowed(
          'client',
          request.clientId,
        );
        /*
         * Si la conversacion ya sigue otro servicio abierto, `enlazarServicio`
         * no lo pisa y el comprobante del cliente iria al otro: el grupo no se
         * podria cobrar por el chat.
         */
        if (request.conversationId) {
          await this.grupoWeb.assertConversacionSinOtroServicio(
            manager,
            request.conversationId,
          );
        }

        const selections = await manager.find(GroupServiceRequestSelection, {
          where: {
            requestId: id,
            status: 'reservada',
            expiresAt: MoreThan(new Date()),
          },
          relations: { employee: true },
        });
        if (selections.length < 2)
          throw new ConflictException(
            'Se necesitan al menos dos reservas vigentes',
          );
        if (
          !selections.some(
            (selection) => selection.employeeId === dto.responsibleEmployeeId,
          )
        ) {
          throw new BadRequestException(
            'La responsable debe pertenecer a la selección',
          );
        }
        this.validateTransportUnits(
          dto,
          selections.map((selection) => selection.employeeId),
        );
        await this.assertPersonasHabilitadas(
          manager,
          selections.map((selection) => selection.employeeId),
        );
        for (const selection of selections) {
          await this.assertEmployeeFree(manager, selection.employeeId, id);
        }

        const setting = await manager.findOneBy(TransportSetting, { id: 1 });
        const presetLocations = await manager.find(PresetServiceLocation, {
          where: { active: true },
        });
        const presetLocation = presetLocations.find(
          (location) =>
            Math.abs(Number(location.latitude) - Number(request.locationLat)) <
              0.000001 &&
            Math.abs(Number(location.longitude) - Number(request.locationLng)) <
              0.000001,
        );
        if (presetLocation?.vetoed) {
          throw new BadRequestException(
            `${presetLocation.name} está vetado: no se envían servicios a ese lugar.`,
          );
        }
        /*
         * Un pin que cae en el radio de un lugar registrado se cobra como ese
         * lugar. Si cae junto a uno vetado no se rechaza: el grupo se arma, el
         * servicio queda pendiente con la advertencia y `start` exige que el
         * jefe la apruebe expresamente (igual que `aceptar` en un individual).
         */
        const cercania = presetLocation
          ? null
          : seleccionarPorCercania(
              await manager.query('SELECT * FROM lugares_cercanos($1, $2)', [
                Number(request.locationLat),
                Number(request.locationLng),
              ]),
            );
        const cobradoComo = cercania?.lugar ?? null;
        // Un lugar de la lista cobra su propio cargo (0 si es de los locales).
        const fee = presetLocation
          ? Number(presetLocation.transportCharge ?? 0)
          : cobradoComo
            ? cobradoComo.cargo
            : Number(setting?.externalLocationFee ?? 0);
        // Mismo destino en la practica que un lugar de la lista: misma tarifa.
        const internalDriverPayout =
          presetLocation || cobradoComo ? 60 : fee / 2;
        const vehicleCount = this.billableVehicleCount(dto.transportUnits);
        const customerTransportCharge = multiplyMoney(fee, vehicleCount);
        const responsible = selections.find(
          (item) => item.employeeId === dto.responsibleEmployeeId,
        )!;
        const requiresPayment = request.paymentMethod === 'transferencia';
        const service = await manager.save(
          Servicios,
          manager.create(Servicios, {
            serviceType: 'grupal',
            empleadaId: responsible.employeeId,
            clienteId: request.clientId,
            jefeId: request.bossId,
            metodoPago: request.paymentMethod!,
            duracionPactadaHoras: Number(request.durationHours),
            duracionFinalHoras: null,
            ubicacionClienteLat: Number(request.locationLat),
            ubicacionClienteLng: Number(request.locationLng),
            presetLocationId: presetLocation?.id ?? null,
            locationNameSnapshot: presetLocation?.name ?? null,
            locationAddressSnapshot:
              presetLocation?.address ?? request.locationReference ?? null,
            ...camposDeCercania({
              lugar: cobradoComo,
              cercaDeVetado: cercania?.cercaDeVetado ?? null,
            }),
            precioBaseHoraPactado: Number(responsible.hourlyRateSnapshot),
            totalBase: 0,
            totalExtras: 0,
            totalFinal: 0,
            totalPaid: 0,
            pendingBalance: 0,
            totalTransporte: customerTransportCharge,
            customerTransportCharge,
            transportFeeSnapshot: fee,
            manualTransportAdjustment: 0,
            actualTransportCost: 0,
            estado: 'pendiente',
            estadoLiquidacion: 'cerrada',
            iaActiva: false,
          }),
        );

        /*
         * La reserva solo existe para dar tiempo de pagar. En efectivo o
         * tarjeta no hay pago que esperar: con plazo, a los 30 min las modelos
         * volvian a verse libres para otro jefe y el grupo no podia iniciar.
         */
        const holdExpiresAt = requiresPayment
          ? new Date(Date.now() + GroupServicesService.HOLD_MS)
          : null;
        for (const selection of selections) {
          await manager.save(
            ServiceParticipant,
            manager.create(ServiceParticipant, {
              serviceId: service.id,
              employeeId: selection.employeeId,
              role:
                selection.employeeId === dto.responsibleEmployeeId
                  ? 'responsable'
                  : 'participante',
              status: requiresPayment ? 'pendiente_pago' : 'reservada',
              hourlyRateSnapshot: Number(selection.hourlyRateSnapshot),
              billableHours: Number(request.durationHours),
              confirmedSubtotal: multiplyMoney(
                selection.hourlyRateSnapshot,
                Number(request.durationHours),
              ),
              holdExpiresAt,
              joinedAt: null,
              removedAt: null,
            }),
          );
        }

        for (const unit of dto.transportUnits) {
          const provider = unit.provider === 'chofer' ? 'interno' : 'uber';
          const trip = await manager.save(
            Viajes,
            manager.create(Viajes, {
              servicioId: service.id,
              choferId: null,
              tipo: unit.direction,
              unitNumber: unit.unitNumber,
              zona: 'domicilio',
              tarifa: provider === 'interno' ? internalDriverPayout : 0,
              driverPayout: provider === 'interno' ? internalDriverPayout : 0,
              estado: provider === 'interno' ? 'notificado' : 'aceptado',
              proveedorTransporte: provider,
            }),
          );
          await manager.save(
            TripPassenger,
            unit.employeeIds.map((employeeId) =>
              manager.create(TripPassenger, { tripId: trip.id, employeeId }),
            ),
          );
        }

        await manager.update(
          GroupServiceRequestSelection,
          { requestId: id, status: 'reservada' },
          { status: 'confirmada', expiresAt: holdExpiresAt ?? new Date() },
        );
        request.serviceId = service.id;
        request.status = requiresPayment ? 'esperando_pago' : 'confirmada';
        request.holdExpiresAt = holdExpiresAt;
        await manager.save(GroupServiceRequest, request);
        if (request.conversationId) {
          await this.grupoWeb.enlazarServicio(
            manager,
            request.conversationId,
            service.id,
          );
        }
        await manager.save(
          ServiceGroupAudit,
          manager.create(ServiceGroupAudit, {
            serviceId: service.id,
            requestId: id,
            actorUserId: actor.id,
            action: 'cotizacion_confirmada',
            before: null,
            after: {
              responsibleEmployeeId: dto.responsibleEmployeeId,
              employeeIds: selections.map((item) => item.employeeId),
              durationHours: request.durationHours,
              vehicleCount,
              customerTransportCharge,
            },
            reason: null,
          }),
        );
        return {
          serviceId: service.id,
          conversationId: request.conversationId,
          ubicacionVetada: cercania?.cercaDeVetado?.name ?? null,
          jefeId: request.bossId,
        };
      });
    // Al jefe duenio de la solicitud, no a quien cotiza: un admin cotiza por el.
    this.realtime.emitToBoss(jefeId, {
      type: 'group_quote_confirmed',
      data: { requestId: id, serviceId },
    });
    if (ubicacionVetada) {
      await this.avisarUbicacionVetada(serviceId, jefeId, ubicacionVetada);
    }
    const result = await this.findService(serviceId, actor);
    // En la web la cotizacion entera, saldo y cuentas incluidos: es lo
    // primero que el cliente sabe del grupo que se le armo.
    await this.grupoWeb.avisarCotizacion({ conversationId }, result);
    return result;
  }

  async registerPayment(
    serviceId: string,
    dto: RegisterGroupPaymentDto,
    actor: Actor,
  ) {
    let cobradoAlCerrar = false;
    await this.dataSource.transaction(async (manager) => {
      const service = await this.lockGroupService(manager, serviceId, actor);
      // Finalizado si se acepta: el efectivo del grupo se cobra al terminar.
      this.assertGrupoAbierto(
        service,
        ['pendiente', 'en_curso', 'finalizado'],
        'pagos',
      );
      this.exigirUbicacionAprobada(service);
      /*
       * Un pago mayor que el saldo se escondia tras GREATEST(..., 0) y el dinero
       * de mas quedaba atrapado. Solo administracion puede pasarse a proposito
       * (por ejemplo, un cliente que dejo propina por transferencia).
       */
      if (
        actor.rol !== 'admin' &&
        toCents(dto.amount) > toCents(service.pendingBalance) + 1
      ) {
        throw new ConflictException(
          'El importe supera el saldo pendiente del grupo',
        );
      }
      if (service.metodoPago === 'transferencia' && !dto.receiptValidationId) {
        throw new ConflictException(
          'La transferencia requiere un CEP confirmado',
        );
      }
      let receipt: PaymentReceiptValidations | null = null;
      if (dto.receiptValidationId) {
        receipt = await manager.findOneBy(PaymentReceiptValidations, {
          id: dto.receiptValidationId,
        });
        if (!receipt)
          throw new NotFoundException(
            'Validación de comprobante no encontrada',
          );
        if (receipt.servicioId !== serviceId)
          throw new ConflictException('El CEP pertenece a otro servicio');
        if (receipt.estado === 'PAGO_REGISTRADO')
          throw new ConflictException(
            'Este comprobante ya se aplicó al servicio',
          );
        // `banco`: abono visto entre cuentas del mismo banco, donde no hay CEP.
        if (
          !receipt.pagoConfirmadoAt ||
          !['cep', 'banco'].includes(receipt.pagoConfirmacionFuente ?? '')
        ) {
          throw new ConflictException('El pago requiere confirmación con CEP');
        }
        if (Math.abs(Number(receipt.monto) - Number(dto.amount)) > 0.009)
          throw new ConflictException(
            'El monto del pago no coincide con el CEP confirmado',
          );
      }
      const fingerprint = receipt
        ? this.receiptFingerprint(receipt)
        : dto.fingerprint?.trim() || null;
      try {
        await manager.save(
          ServicePayment,
          manager.create(ServicePayment, {
            serviceId,
            receiptValidationId: receipt?.id ?? null,
            approvedByUserId: actor.id,
            amount: dto.amount,
            status: 'aprobado',
            fingerprint,
            notes: dto.notes?.trim() || null,
          }),
        );
      } catch (error: any) {
        if (error?.code === '23505') {
          throw new ConflictException(
            'Este comprobante ya fue utilizado en otro pago',
          );
        }
        throw error;
      }
      if (receipt) {
        receipt.estado = 'PAGO_REGISTRADO';
        await manager.save(PaymentReceiptValidations, receipt);
      }
      await manager.query(
        `UPDATE servicios SET total_paid = total_paid WHERE id = $1`,
        [serviceId],
      );
      const refreshed = await manager.findOneByOrFail(Servicios, {
        id: serviceId,
      });
      if (Number(refreshed.pendingBalance) <= 0.009) {
        await this.applyPaidPendingChanges(manager, refreshed);
      }
      cobradoAlCerrar = refreshed.estado === 'finalizado';
      await manager.save(
        ServiceGroupAudit,
        manager.create(ServiceGroupAudit, {
          serviceId,
          requestId: null,
          actorUserId: actor.id,
          action: 'pago_aprobado',
          before: null,
          after: { amount: dto.amount, fingerprint },
          reason: null,
        }),
      );
    });
    // La oficina vive de lo cobrado: un pago posterior al cierre la reabre.
    if (cobradoAlCerrar) await this.sincronizarOficina(serviceId);
    const result = await this.findService(serviceId, actor);
    if (result.estado === 'en_curso' && !this.saldoBloqueaReparto(result))
      await this.dispatchPendingTrips(result, 'ida');
    await this.notifyPendingTransfer(result, { pagoRegistrado: true });
    return result;
  }

  /**
   * Anula un pago grupal ya aplicado (solo admin).
   *
   * El pago queda "rechazado" y el trigger de la base recalcula lo pagado y el
   * saldo; el comprobante vuelve a "aprobado" para poder aplicarse a otro pago o
   * marcarse como rebotado. La huella del pago se libera: el indice unico de
   * huellas incluye los pagos rechazados y, sin soltarla, el mismo comprobante
   * no se podria volver a registrar.
   */
  async voidPayment(
    serviceId: string,
    paymentId: string,
    actor: Actor,
    reason: string,
  ) {
    if (actor.rol !== 'admin') {
      throw new ForbiddenException('Solo administracion puede anular un pago');
    }
    const motivo = reason.trim();
    await this.dataSource.transaction(async (manager) => {
      await this.lockGroupService(manager, serviceId, actor);
      const payment = await manager.findOne(ServicePayment, {
        where: { id: paymentId, serviceId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!payment) throw new NotFoundException('Pago no encontrado');
      if (payment.status !== 'aprobado') {
        throw new ConflictException('Este pago ya no esta aprobado');
      }
      const receipt = payment.receiptValidationId
        ? await manager.findOne(PaymentReceiptValidations, {
            where: { id: payment.receiptValidationId },
            lock: { mode: 'pessimistic_write' },
          })
        : null;

      const before = {
        status: payment.status,
        amount: Number(payment.amount),
        fingerprint: payment.fingerprint,
        receiptState: receipt?.estado ?? null,
      };
      payment.status = 'rechazado';
      payment.fingerprint = null;
      payment.notes = [payment.notes, `Anulado: ${motivo}`]
        .filter(Boolean)
        .join(' | ')
        .slice(0, 300);
      await manager.save(ServicePayment, payment);

      if (receipt && receipt.estado === 'PAGO_REGISTRADO') {
        receipt.estado = 'APROBADO';
        await manager.save(PaymentReceiptValidations, receipt);
        await manager.save(PaymentReceiptEvent, {
          receiptId: receipt.id,
          servicioId: serviceId,
          estadoAnterior: 'PAGO_REGISTRADO',
          estadoNuevo: 'APROBADO',
          nota: motivo.slice(0, 300),
          usuarioId: actor.id,
        });
      }
      // El trigger de pagos ya recalculo total_paid; esto relanza el de totales
      // para que el saldo pendiente quede al dia en la misma transaccion.
      await manager.query(
        `UPDATE servicios SET total_paid = total_paid WHERE id = $1`,
        [serviceId],
      );
      await manager.save(
        ServiceGroupAudit,
        manager.create(ServiceGroupAudit, {
          serviceId,
          requestId: null,
          actorUserId: actor.id,
          action: 'pago_anulado',
          before,
          after: {
            status: 'rechazado',
            amount: Number(payment.amount),
            receiptState: receipt?.estado ?? null,
          },
          reason: motivo.slice(0, 300),
        }),
      );
    });
    const result = await this.findService(serviceId, actor);
    try {
      this.realtime.emitToBoss(result.jefeId, {
        type: 'group_payment_voided',
        data: { serviceId, paymentId },
      });
    } catch (error) {
      this.logger.warn(
        `No se pudo avisar la anulacion del pago ${paymentId}: ${String(error)}`,
      );
    }
    return result;
  }

  async reviewReceipt(
    validationId: string,
    decision: 'aprobado' | 'rechazado',
    actor: Actor,
    reason?: string,
  ) {
    let serviceId = '';
    await this.dataSource.transaction(async (manager) => {
      // Con la fila bloqueada: dos revisiones a la vez ganaban las dos.
      const validation = await manager.findOne(PaymentReceiptValidations, {
        where: { id: validationId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!validation) throw new NotFoundException('Comprobante no encontrado');
      if (validation.estado !== 'PENDIENTE_REVISION')
        throw new ConflictException('Este comprobante ya fue resuelto');
      if (!validation.servicioId)
        throw new ConflictException(
          'Este comprobante no está asociado a un servicio grupal',
        );
      serviceId = validation.servicioId;
      const service = await this.lockGroupService(manager, serviceId, actor);
      // Rechazar un comprobante siempre se puede; aprobarlo acredita dinero.
      if (decision === 'aprobado') {
        this.assertGrupoAbierto(
          service,
          ['pendiente', 'en_curso'],
          'aprobar comprobantes',
        );
        this.exigirUbicacionAprobada(service);
      }
      validation.revisadoPorUserId = actor.id;
      validation.revisadoAt = new Date();
      validation.estado = decision === 'aprobado' ? 'APROBADO' : 'RECHAZADO';
      await manager.save(PaymentReceiptValidations, validation);
      // Mismo rastro que el flujo individual, para el control de transferencias.
      await manager.save(PaymentReceiptEvent, {
        receiptId: validation.id,
        servicioId: serviceId,
        estadoAnterior: 'PENDIENTE_REVISION',
        estadoNuevo: validation.estado,
        nota: reason?.slice(0, 300) ?? null,
        usuarioId: actor.id,
      });
      await manager.save(
        ServiceGroupAudit,
        manager.create(ServiceGroupAudit, {
          serviceId,
          requestId: null,
          actorUserId: actor.id,
          action:
            decision === 'aprobado'
              ? 'comprobante_revisado_aprobado'
              : 'comprobante_revisado_rechazado',
          before: { estado: 'PENDIENTE_REVISION' },
          after: { estado: validation.estado },
          reason: reason ?? null,
        }),
      );
    });

    const result = await this.findService(serviceId, actor);
    if (decision === 'rechazado') {
      // Aviso al chat web del cliente; el origen decide si hay chat.
      await this.grupoWeb.avisarComprobanteRechazado(
        await this.origenWeb(serviceId),
        reason,
      );
    }
    return result;
  }

  /**
   * Aprueba la ubicacion junto a un vetado sin arrancar el grupo. Es aparte de
   * `start` porque un grupo por transferencia no puede iniciar con saldo
   * pendiente y, mientras la ubicacion esta por aprobar, tampoco puede cobrarse:
   * sin este paso quedaria atrapado. Rechazar sigue siendo `cancelService`.
   */
  async aprobarUbicacion(serviceId: string, actor: Actor) {
    await this.dataSource.transaction(async (manager) => {
      const service = await this.lockGroupService(manager, serviceId, actor);
      if (service.estado !== 'pendiente')
        throw new ConflictException('El servicio ya no está pendiente');
      if (!ubicacionVetadaPorAprobar(service))
        throw new ConflictException(
          'La ubicación de este servicio no tiene nada por aprobar',
        );
      service.cercaDeVetadoAprobadoAt = new Date();
      service.cercaDeVetadoAprobadoPor = actor.id;
      await this.guardarServicio(manager, service);
      await manager.save(
        ServiceGroupAudit,
        manager.create(ServiceGroupAudit, {
          serviceId,
          requestId: null,
          actorUserId: actor.id,
          action: 'ubicacion_aprobada',
          before: { cercaDeVetadoId: service.cercaDeVetadoId },
          after: { aprobadoPor: actor.id },
          reason: null,
        }),
      );
      this.logger.warn(
        `Ubicación del servicio grupal ${serviceId} junto a ${service.cercaDeVetadoNombre} (vetado) aprobada por ${actor.id}.`,
      );
    });
    const result = await this.findService(serviceId, actor);
    try {
      this.realtime.emitToBoss(result.jefeId, {
        type: 'group_location_approved',
        data: { serviceId },
      });
    } catch (error) {
      this.logger.warn(
        `No se pudo avisar la aprobacion de la ubicacion de ${serviceId}: ${String(error)}`,
      );
    }
    return result;
  }

  /**
   * Un grupo cancelado o finalizado ya no se modifica: sin esta guarda un pago
   * tardio se abonaba a un servicio muerto y revivia su solicitud.
   */
  private assertGrupoAbierto(
    service: Pick<Servicios, 'estado'>,
    permitidos: string[],
    accion: string,
  ): void {
    if (!permitidos.includes(service.estado)) {
      throw new ConflictException(
        `El servicio grupal está ${service.estado}: ya no admite ${accion}`,
      );
    }
  }

  /**
   * La oficina se sincroniza despues del commit y un fallo suyo no deshace lo
   * ya guardado: la modelo veria un 500 tras haber cerrado bien.
   */
  private async sincronizarOficina(serviceId: string): Promise<void> {
    try {
      await this.liquidationSync.syncOfficeRecord(serviceId);
    } catch (error) {
      this.logger.error(
        `No se pudo sincronizar la oficina del grupal ${serviceId}: ${describeError(error)}`,
      );
    }
  }

  /** Mientras la ubicacion este por aprobar no se acredita ningun pago. */
  private exigirUbicacionAprobada(service: Servicios) {
    if (ubicacionVetadaPorAprobar(service)) {
      throw new ConflictException(UBICACION_POR_APROBAR_BLOQUEA_PAGOS);
    }
  }

  async start(
    serviceId: string,
    actor: Actor,
    confirmarUbicacionVetada = false,
  ) {
    await this.dataSource.transaction(async (manager) => {
      const service = await this.lockGroupService(manager, serviceId, actor);
      if (service.estado !== 'pendiente')
        throw new ConflictException('El servicio ya no está pendiente');
      /*
       * Arrancar un grupo es aceptarlo: si el pin cayo junto a un lugar vetado
       * el jefe tiene que haber confirmado la advertencia. Aprobar no toca el
       * cargo (ya lleva la tarifa externa por vehiculo); rechazar es cancelar.
       */
      if (ubicacionVetadaPorAprobar(service)) {
        if (!confirmarUbicacionVetada) {
          throw new ConflictException(
            `La ubicación está cerca de un lugar vetado (${service.cercaDeVetadoNombre}, a ${service.cercaDeVetadoDistanciaM} m). ` +
              'Confirma la advertencia para iniciar el servicio o cancélalo.',
          );
        }
        service.cercaDeVetadoAprobadoAt = new Date();
        service.cercaDeVetadoAprobadoPor = actor.id;
        this.logger.warn(
          `Ubicación del servicio grupal ${serviceId} junto a ${service.cercaDeVetadoNombre} (vetado) aprobada por ${actor.id}.`,
        );
      }
      if (
        service.metodoPago === 'transferencia' &&
        Number(service.pendingBalance) > 0.009
      ) {
        throw new ConflictException('El servicio tiene saldo pendiente');
      }
      const participants = await manager.find(ServiceParticipant, {
        where: {
          serviceId,
          status: In(['reservada', 'pendiente_pago']),
        },
      });
      if (participants.length < 2)
        throw new ConflictException('El grupo ya no tiene dos participantes');
      await this.assertPersonasHabilitadas(
        manager,
        participants.map((participant) => participant.employeeId),
      );
      if (
        !participants.some((participant) => participant.role === 'responsable')
      )
        throw new ConflictException('El grupo no tiene responsable');

      const now = new Date();
      for (const participant of participants) {
        await this.assertEmployeeFree(
          manager,
          participant.employeeId,
          null,
          serviceId,
        );
        participant.status = 'activa';
        participant.joinedAt = now;
        participant.holdExpiresAt = null;
      }
      await manager.save(ServiceParticipant, participants);
      await manager.update(
        Empleadas,
        { id: In(participants.map((item) => item.employeeId)) },
        { disponible: false },
      );
      service.estado = 'en_curso';
      service.horaInicioServicio = now;
      service.estadoLiquidacion = 'cerrada';
      await this.guardarServicio(manager, service);
      await manager.update(
        GroupServiceRequest,
        { serviceId },
        { status: 'confirmada', holdExpiresAt: null },
      );
      await manager.save(
        ServiceGroupAudit,
        manager.create(ServiceGroupAudit, {
          serviceId,
          requestId: null,
          actorUserId: actor.id,
          action: 'servicio_iniciado',
          before: null,
          after: { participantIds: participants.map((item) => item.id) },
          reason: null,
        }),
      );
    });
    const result = await this.findService(serviceId, actor);
    // Solo la ida: los regresos salen al cerrar, no horas antes de que termine.
    await this.dispatchPendingTrips(result, 'ida');
    // Solo quienes entraron: las canceladas o retiradas no reciben el aviso.
    for (const participant of result.participantes.filter(
      (item) => item.status === 'activa',
    )) {
      this.realtime.emitToEmployee(participant.employeeId, {
        type: 'group_service_started',
        data: {
          serviceId,
          role: participant.role,
        },
      });
      this.notifyExternalBoss(result.jefeId, participant.employee);
      await this.avisarInicioALaParticipante(serviceId, participant);
    }
    return result;
  }

  /**
   * Aviso al jefe de un grupo que no puede arrancar sin su aprobacion. En su
   * propio try/catch: el grupo ya esta armado y un aviso fallido no lo deshace.
   */
  private async avisarUbicacionVetada(
    serviceId: string,
    jefeId: string,
    lugar: string,
  ) {
    this.realtime.emitToBoss(jefeId, {
      type: 'group_location_needs_approval',
      data: { serviceId, lugar },
    });
    try {
      await this.notifications.notificar(jefeId, {
        titulo: 'Grupo con ubicación por aprobar',
        cuerpo: 'La ubicación requiere tu aprobación antes de iniciar.',
        url: '/jefe?tab=grupos',
        tag: `grupo-ubicacion-${serviceId}`,
        requireInteraction: true,
        relatedEntityId: serviceId,
        dedupeKey: `group_location_approval:${serviceId}`,
      });
    } catch (err) {
      this.logger.error(
        'Error enviando el aviso push de la ubicación por aprobar:',
        err,
      );
    }
  }

  async addParticipant(
    serviceId: string,
    dto: AddGroupParticipantDto,
    actor: Actor,
  ) {
    await this.discipline.assertOperationallyAllowed(
      'employee',
      dto.employeeId,
    );
    const dispatchTripId = await this.dataSource.transaction(
      async (manager) => {
        let newInternalTripId: string | null = null;
        const service = await this.lockGroupService(manager, serviceId, actor);
        this.assertGrupoAbierto(
          service,
          ['pendiente', 'en_curso'],
          'participantes',
        );
        if (
          service.metodoPago === 'transferencia' &&
          Number(service.pendingBalance) > 0.009
        )
          throw new ConflictException(
            'Resuelve el saldo pendiente antes de otro cambio',
          );
        // Mismo remedio que en reserveSelections: sin join en la consulta
        // bloqueada, porque PostgreSQL no permite FOR UPDATE en el lado nulo
        // de un outer join.
        const employee = await manager
          .getRepository(Empleadas)
          .createQueryBuilder('employee')
          .setLock('pessimistic_write')
          .where('employee.id = :employeeId', { employeeId: dto.employeeId })
          .getOne();
        const usuario = employee
          ? await manager.findOneBy(Usuarios, { id: employee.usuarioId })
          : null;
        if (
          !employee ||
          !employee.disponible ||
          !employee.catalogoActivo ||
          !usuario?.activo
        )
          throw new ConflictException('La empleada no está disponible');
        await this.assertEmployeeFree(manager, employee.id, null, serviceId);

        const existing = await manager.findOneBy(ServiceParticipant, {
          serviceId,
          employeeId: employee.id,
        });
        if (existing && existing.status !== 'cancelada')
          throw new ConflictException('La empleada ya pertenece al servicio');

        const elapsed =
          service.estado === 'en_curso' && service.horaInicioServicio
            ? (Date.now() - service.horaInicioServicio.getTime()) / 3_600_000
            : 0;
        const remainingHours = Math.max(
          0,
          Number(service.duracionPactadaHoras) - elapsed,
        );
        if (remainingHours < 0.25)
          throw new ConflictException(
            'No quedan horas suficientes para incorporarla',
          );
        const requiresPayment = service.metodoPago === 'transferencia';
        const holdExpiresAt = new Date(
          Date.now() + GroupServicesService.HOLD_MS,
        );
        const participant = manager.create(ServiceParticipant, {
          ...(existing ? { id: existing.id } : {}),
          serviceId,
          employeeId: employee.id,
          role: 'participante',
          status: requiresPayment
            ? 'pendiente_pago'
            : service.estado === 'en_curso'
              ? 'activa'
              : 'reservada',
          hourlyRateSnapshot: Number(employee.precioBaseHora),
          billableHours: Number(remainingHours.toFixed(2)),
          confirmedSubtotal: multiplyMoney(
            employee.precioBaseHora,
            remainingHours,
          ),
          holdExpiresAt: requiresPayment ? holdExpiresAt : null,
          joinedAt:
            !requiresPayment && service.estado === 'en_curso'
              ? new Date()
              : null,
          removedAt: null,
        });
        await manager.save(ServiceParticipant, participant);

        if (dto.needsNewTransport) {
          const maxUnitRow = await manager
            .getRepository(Viajes)
            .createQueryBuilder('trip')
            .select('COALESCE(MAX(trip.unitNumber), 0)', 'max')
            .where('trip.servicioId = :serviceId', { serviceId })
            .andWhere('trip.tipo = :type', { type: 'ida' })
            .getRawOne<{ max: string }>();
          const unitNumber = Number(maxUnitRow?.max ?? 0) + 1;
          const provider =
            dto.transportProvider === 'uber' ? 'uber' : 'interno';
          const trip = await manager.save(
            Viajes,
            manager.create(Viajes, {
              servicioId: serviceId,
              choferId: null,
              tipo: 'ida',
              unitNumber,
              zona: 'domicilio',
              tarifa:
                provider === 'interno'
                  ? service.presetLocationId || service.cobradoComoLugarId
                    ? 60
                    : multiplyMoney(service.transportFeeSnapshot, 0.5)
                  : 0,
              driverPayout:
                provider === 'interno'
                  ? service.presetLocationId || service.cobradoComoLugarId
                    ? 60
                    : multiplyMoney(service.transportFeeSnapshot, 0.5)
                  : 0,
              estado: provider === 'interno' ? 'notificado' : 'aceptado',
              proveedorTransporte: provider,
            }),
          );
          await manager.save(
            TripPassenger,
            manager.create(TripPassenger, {
              tripId: trip.id,
              employeeId: employee.id,
            }),
          );
          if (provider === 'interno') newInternalTripId = trip.id;
          await this.recalculateTransportCharge(manager, service);
        }
        if (!requiresPayment && service.estado === 'en_curso')
          await manager.update(Empleadas, employee.id, { disponible: false });
        await manager.save(
          ServiceGroupAudit,
          manager.create(ServiceGroupAudit, {
            serviceId,
            requestId: null,
            actorUserId: actor.id,
            action: 'participante_agregada',
            before: null,
            after: {
              employeeId: employee.id,
              remainingHours: participant.billableHours,
              subtotal: participant.confirmedSubtotal,
              status: participant.status,
              needsNewTransport: Boolean(dto.needsNewTransport),
            },
            reason: null,
          }),
        );
        return newInternalTripId;
      },
    );
    const result = await this.findService(serviceId, actor);
    if (
      dispatchTripId &&
      result.estado === 'en_curso' &&
      !this.saldoBloqueaReparto(result)
    )
      await this.servicesService.dispatchViaje(dispatchTripId);
    await this.notifyPendingTransfer(result);
    return result;
  }

  async removeParticipant(
    serviceId: string,
    employeeId: string,
    dto: RemoveGroupParticipantDto,
    actor: Actor,
  ) {
    const liberadas = await this.dataSource.transaction(async (manager) => {
      const service = await this.lockGroupService(manager, serviceId, actor);
      this.assertGrupoAbierto(service, ['pendiente', 'en_curso'], 'retiros');
      const participant = await manager.findOneBy(ServiceParticipant, {
        serviceId,
        employeeId,
      });
      if (
        !participant ||
        ['retirada', 'cancelada'].includes(participant.status)
      )
        throw new NotFoundException('Participante activa no encontrada');
      if (participant.role === 'responsable')
        throw new ConflictException(
          'Reemplaza a la responsable antes de retirarla',
        );
      const activeCount = await manager.count(ServiceParticipant, {
        where: {
          serviceId,
          status: In(['reservada', 'pendiente_pago', 'activa']),
        },
      });
      if (activeCount <= 2)
        throw new ConflictException(
          'Un servicio grupal debe conservar al menos dos participantes',
        );
      const before = { ...participant };
      /*
       * Por defecto se cobra el subtotal completo, tambien al retirarla en
       * curso. Con `prorratear` el jefe cobra solo las horas que estuvo.
       */
      if (dto.prorratear && service.estado === 'en_curso') {
        const desde = Math.max(
          participant.joinedAt?.getTime() ?? 0,
          service.horaInicioServicio?.getTime() ?? 0,
        );
        const horas = Math.min(
          Number(participant.billableHours),
          Number(((Date.now() - desde) / 3_600_000).toFixed(2)),
        );
        participant.billableHours = Math.max(horas, 0);
        participant.confirmedSubtotal = multiplyMoney(
          participant.hourlyRateSnapshot,
          participant.billableHours,
        );
      }
      participant.status =
        service.estado === 'en_curso' ? 'retirada' : 'cancelada';
      participant.removedAt = new Date();
      participant.holdExpiresAt = null;
      await manager.save(ServiceParticipant, participant);
      /*
       * Solo se vuelve disponible quien el grupo marco como ocupada (al iniciar):
       * antes de iniciar nunca lo estuvo, y ponerla disponible pisaba un cambio
       * suyo.
       */
      if (before.status === 'activa') {
        const activeElsewhere = await manager.exists(ServiceParticipant, {
          where: {
            employeeId,
            serviceId: Not(serviceId),
            status: 'activa',
          },
        });
        if (!activeElsewhere)
          await manager.update(Empleadas, employeeId, { disponible: true });
      }
      /*
       * Sale de sus unidades: sin esto seguia de pasajera en un coche que la
       * esperaba. Retirada en curso conserva su regreso (todavia tiene que volver
       * a casa); cancelada antes de iniciar sale de todas.
       */
      const unidadesLiberadas = await this.quitarDeLasUnidades(
        manager,
        serviceId,
        employeeId,
        participant.status === 'cancelada',
      );
      if (unidadesLiberadas.canceladas > 0) {
        await this.recalculateTransportCharge(manager, service);
      }
      if (dto.manualTransportCharge) {
        service.manualTransportAdjustment = sumMoney([
          service.manualTransportAdjustment,
          dto.manualTransportCharge,
        ]);
        service.customerTransportCharge = sumMoney([
          service.customerTransportCharge,
          dto.manualTransportCharge,
        ]);
        service.totalTransporte = Number(service.customerTransportCharge);
        await this.guardarServicio(manager, service);
      }
      await this.resolverSaldoAFavor(manager, {
        serviceId,
        confirmar: dto.confirmarSaldoAFavor,
        actorId: actor.id,
        motivo: 'Retiro de una participante de un grupo ya pagado',
      });
      await manager.save(
        ServiceGroupAudit,
        manager.create(ServiceGroupAudit, {
          serviceId,
          requestId: null,
          actorUserId: actor.id,
          action: 'participante_retirada',
          before,
          after: {
            unidadesCanceladas: unidadesLiberadas.canceladas,
            status: participant.status,
            manualTransportCharge: dto.manualTransportCharge ?? 0,
            prorrateada: Boolean(dto.prorratear),
            billableHours: participant.billableHours,
          },
          reason: dto.reason,
        }),
      );
      return unidadesLiberadas;
    });
    this.avisarUnidadesSoltadas(liberadas);
    return this.findService(serviceId, actor);
  }

  /**
   * Quita a una participante de las unidades que aun no operan y cancela las que
   * se quedan sin pasajeras (soltando a su chofer). Devuelve lo que hay que
   * avisar despues del commit.
   */
  private async quitarDeLasUnidades(
    manager: EntityManager,
    serviceId: string,
    employeeId: string,
    todas: boolean,
  ): Promise<{
    sueltas: ChoferSoltado[];
    temporizadores: string[];
    canceladas: number;
  }> {
    const resultado = {
      sueltas: [] as ChoferSoltado[],
      temporizadores: [] as string[],
      canceladas: 0,
    };
    const unidades = await manager.find(Viajes, {
      where: {
        servicioId: serviceId,
        estado: In(['notificado', 'aceptado']),
        ...(todas ? {} : { tipo: 'ida' as const }),
      },
    });
    for (const unidad of unidades) {
      const pasajeras = await manager.find(TripPassenger, {
        where: { tripId: unidad.id },
      });
      if (!pasajeras.some((item) => item.employeeId === employeeId)) continue;
      await manager.delete(TripPassenger, { tripId: unidad.id, employeeId });
      if (pasajeras.length > 1) continue;
      const previo = {
        id: unidad.id,
        choferId: unidad.choferId,
        estado: unidad.estado,
      };
      unidad.estado = 'cancelado';
      unidad.ofertaExpiraEn = null;
      await manager.save(Viajes, unidad);
      await this.soltarChoferDeLaUnidad(manager, previo, resultado);
      resultado.canceladas += 1;
    }
    return resultado;
  }

  async changeResponsible(
    serviceId: string,
    dto: ChangeGroupResponsibleDto,
    actor: Actor,
  ) {
    await this.dataSource.transaction(async (manager) => {
      const service = await this.lockGroupService(manager, serviceId, actor);
      this.assertGrupoAbierto(
        service,
        ['pendiente', 'en_curso'],
        'cambio de responsable',
      );
      const current = await manager.findOneByOrFail(ServiceParticipant, {
        serviceId,
        role: 'responsable',
        status: Not('cancelada'),
      });
      const next = await manager.findOneBy(ServiceParticipant, {
        serviceId,
        employeeId: dto.employeeId,
        status: In(['reservada', 'pendiente_pago', 'activa']),
      });
      if (!next)
        throw new BadRequestException(
          'La nueva responsable debe ser una participante vigente',
        );
      if (current.id === next.id) return;
      current.role = 'participante';
      await manager.save(ServiceParticipant, current);
      next.role = 'responsable';
      await manager.save(ServiceParticipant, next);
      service.empleadaId = next.employeeId;
      service.precioBaseHoraPactado = Number(next.hourlyRateSnapshot);
      await this.guardarServicio(manager, service);
      await manager.update(
        EmployeeCashObligation,
        { serviceId, status: 'pending' },
        { employeeId: next.employeeId },
      );
      await manager.save(
        ServiceGroupAudit,
        manager.create(ServiceGroupAudit, {
          serviceId,
          requestId: null,
          actorUserId: actor.id,
          action: 'responsable_reemplazada',
          before: { employeeId: current.employeeId },
          after: { employeeId: next.employeeId },
          reason: null,
        }),
      );
    });
    return this.findService(serviceId, actor);
  }

  async changeDuration(
    serviceId: string,
    dto: ChangeGroupDurationDto,
    actor: Actor,
  ) {
    await this.dataSource.transaction(async (manager) => {
      const service = await this.lockGroupService(manager, serviceId, actor);
      this.assertGrupoAbierto(
        service,
        ['pendiente', 'en_curso'],
        'cambios de duración',
      );
      const currentHours = Number(service.duracionPactadaHoras);
      if (service.estado === 'en_curso' && dto.durationHours <= currentHours)
        throw new ConflictException(
          'Después de iniciar solamente se puede aumentar la duración',
        );
      if (service.estado !== 'en_curso' && dto.durationHours === currentHours)
        return;
      if (
        service.metodoPago === 'transferencia' &&
        Number(service.pendingBalance) > 0.009
      )
        throw new ConflictException(
          'Resuelve el saldo pendiente antes de otro cambio',
        );
      const delta = dto.durationHours - currentHours;
      const iniciado = service.estado === 'en_curso';
      /*
       * Antes de iniciar, todas las filas vivas comparten las horas del grupo, y
       * se fijan a ese valor en vez de sumarles la diferencia: una fila que ya
       * venia descuadrada (3 h en un grupo de 4) seguia descuadrada para siempre.
       * Tambien se incluyen las `activa`, que el filtro anterior dejaba fuera y
       * hacia que el total del grupo cambiara sin tocar a nadie. Con el servicio
       * en curso si se suma la diferencia, porque quien entro tarde paga solo
       * las horas que le quedan.
       */
      const participants = await manager.find(ServiceParticipant, {
        where: {
          serviceId,
          status: In(
            iniciado ? ['activa'] : ['reservada', 'pendiente_pago', 'activa'],
          ),
        },
      });
      for (const participant of participants) {
        const horas = iniciado
          ? Number((Number(participant.billableHours) + delta).toFixed(2))
          : dto.durationHours;
        participant.billableHours = horas;
        participant.confirmedSubtotal = multiplyMoney(
          participant.hourlyRateSnapshot,
          horas,
        );
      }
      await manager.save(ServiceParticipant, participants);
      if (
        service.estado === 'en_curso' &&
        service.metodoPago === 'transferencia'
      ) {
        service.pendingDurationHours = dto.durationHours;
      } else {
        service.duracionPactadaHoras = dto.durationHours;
        service.pendingDurationHours = null;
        await this.sincronizarHorasDeLaSolicitud(
          manager,
          serviceId,
          dto.durationHours,
        );
      }
      await this.guardarServicio(manager, service);
      await this.resolverSaldoAFavor(manager, {
        serviceId,
        confirmar: dto.confirmarSaldoAFavor,
        actorId: actor.id,
        motivo: 'Reducción de horas de un grupo ya pagado',
      });
      await manager.save(
        ServiceGroupAudit,
        manager.create(ServiceGroupAudit, {
          serviceId,
          requestId: null,
          actorUserId: actor.id,
          action: 'duracion_modificada',
          before: { durationHours: currentHours },
          after: {
            durationHours: dto.durationHours,
            pendingPayment: Boolean(service.pendingDurationHours),
          },
          reason: null,
        }),
      );
    });
    const result = await this.findService(serviceId, actor);
    await this.notifyPendingTransfer(result);
    return result;
  }

  async configureTransports(
    serviceId: string,
    dto: ConfigureGroupTransportDto,
    actor: Actor,
  ) {
    const cambios = await this.dataSource.transaction(async (manager) => {
      const service = await this.lockGroupService(manager, serviceId, actor);
      /*
       * Los regresos se piden al terminar: con el servicio finalizado y la
       * liquidacion esperando transporte, la oficina todavia puede armarlos
       * (antes el cierre los volvia imposibles). Nada mas se toca ya.
       */
      const soloRegresoTrasCierre =
        service.estado === 'finalizado' &&
        service.estadoLiquidacion === 'transporte_pendiente' &&
        dto.transportUnits.every((unit) => unit.direction === 'regreso');
      if (!soloRegresoTrasCierre) {
        this.assertGrupoAbierto(
          service,
          ['pendiente', 'en_curso'],
          'cambios de transporte',
        );
      }

      // Al cerrar, las participantes pasan a retiradas: son las que salieron
      // con el servicio y las unicas que necesitan regreso.
      const activeParticipants = await manager.find(ServiceParticipant, {
        where: {
          serviceId,
          status: soloRegresoTrasCierre
            ? 'retirada'
            : In(['reservada', 'pendiente_pago', 'activa']),
        },
      });
      const employeeIds = activeParticipants
        .filter(
          (item) =>
            !soloRegresoTrasCierre ||
            !service.horaFinServicio ||
            (item.removedAt && item.removedAt >= service.horaFinServicio),
        )
        .map((item) => item.employeeId);
      this.validateTransportConfiguration(dto.transportUnits, employeeIds);

      const configuredDirections = [
        ...new Set(dto.transportUnits.map((unit) => unit.direction)),
      ];
      const existingTrips = await manager.find(Viajes, {
        where: {
          servicioId: serviceId,
          tipo: In(configuredDirections),
        },
        lock: { mode: 'pessimistic_write' },
      });
      // Los pasajeros se leen aparte: FOR UPDATE no se puede aplicar al lado
      // nulable del LEFT JOIN que genera `relations`, asi que el bloqueo va
      // solo sobre los viajes.
      if (existingTrips.length > 0) {
        const pasajeros = await manager.find(TripPassenger, {
          where: { tripId: In(existingTrips.map((trip) => trip.id)) },
        });
        for (const trip of existingTrips) {
          trip.passengers = pasajeros.filter((item) => item.tripId === trip.id);
        }
      }
      const requestedKeys = new Set(
        dto.transportUnits.map(
          (unit) => `${unit.direction}:${unit.unitNumber}`,
        ),
      );
      const immutableStates = new Set([
        'en_camino',
        'llegado',
        'en_curso',
        'finalizado',
      ]);
      // Lo que hay que soltar fuera de la base una vez confirmada la escritura.
      const sueltas: ChoferSoltado[] = [];
      const temporizadores: string[] = [];
      const soltarChofer = (previo: {
        id: string;
        choferId: string | null;
        estado: string;
      }) =>
        this.soltarChoferDeLaUnidad(manager, previo, {
          sueltas,
          temporizadores,
        });

      for (const trip of existingTrips) {
        const key = `${trip.tipo}:${trip.unitNumber}`;
        if (requestedKeys.has(key)) continue;
        if (['cancelado', 'rechazado'].includes(trip.estado)) continue;
        if (immutableStates.has(trip.estado))
          throw new ConflictException(
            `La unidad ${key} ya está operando y no puede eliminarse`,
          );
        const previo = {
          id: trip.id,
          choferId: trip.choferId,
          estado: trip.estado,
        };
        trip.estado = 'cancelado';
        trip.ofertaExpiraEn = null;
        await manager.save(Viajes, trip);
        await soltarChofer(previo);
      }

      for (const unit of dto.transportUnits) {
        const provider = unit.provider === 'chofer' ? 'interno' : 'uber';
        const existente = existingTrips.find(
          (item) =>
            item.tipo === unit.direction && item.unitNumber === unit.unitNumber,
        );
        const viva =
          existente && !['cancelado', 'rechazado'].includes(existente.estado)
            ? existente
            : undefined;
        if (viva) {
          const actuales = (viva.passengers ?? [])
            .map((item) => item.employeeId)
            .sort();
          const siguientes = [...unit.employeeIds].sort();
          const mismosPasajeros = actuales.join(',') === siguientes.join(',');
          const mismoProveedor = viva.proveedorTransporte === provider;
          // La interfaz manda siempre todas las unidades: una que no cambia
          // no se reescribe, o se perdia al chofer que ya la habia aceptado.
          if (mismoProveedor && mismosPasajeros) continue;
          if (immutableStates.has(viva.estado))
            throw new ConflictException(
              `La unidad ${unit.direction}:${unit.unitNumber} ya está operando`,
            );
          if (mismoProveedor) {
            // Solo cambian las pasajeras: el chofer y su oferta se conservan.
            await manager.delete(TripPassenger, { tripId: viva.id });
            await manager.save(
              TripPassenger,
              unit.employeeIds.map((employeeId) =>
                manager.create(TripPassenger, { tripId: viva.id, employeeId }),
              ),
            );
            continue;
          }
        }
        // Unidad nueva, revivida o con otro proveedor: reparto desde cero. Se
        // limpian tambien la oferta, los choferes ya avisados y la detencion
        // manual; con el contador agotado el viaje quedaba fuera del barrido.
        const previo = existente
          ? {
              id: existente.id,
              choferId: existente.choferId,
              estado: existente.estado,
            }
          : null;
        const pagoAlChofer =
          provider === 'interno'
            ? service.presetLocationId || service.cobradoComoLugarId
              ? 60
              : multiplyMoney(service.transportFeeSnapshot, 0.5)
            : 0;
        const trip = await manager.save(
          Viajes,
          manager.create(Viajes, {
            ...(existente ? { id: existente.id } : {}),
            servicioId: serviceId,
            choferId: null,
            tipo: unit.direction,
            unitNumber: unit.unitNumber,
            zona: 'domicilio',
            tarifa: pagoAlChofer,
            driverPayout: pagoAlChofer,
            estado: provider === 'interno' ? 'notificado' : 'aceptado',
            proveedorTransporte: provider,
            ofertaExpiraEn: null,
            choferesNotificados: [],
            repartoReintentos: 0,
            repartoUltimoIntentoAt: null,
            repartoDetenidoAt: null,
            repartoDetenidoPor: null,
            repartoDetenidoPorNombre: null,
            repartoDetenidoMotivo: null,
          }),
        );
        if (previo) {
          await soltarChofer(previo);
        }
        await manager.delete(TripPassenger, { tripId: trip.id });
        await manager.save(
          TripPassenger,
          unit.employeeIds.map((employeeId) =>
            manager.create(TripPassenger, {
              tripId: trip.id,
              employeeId,
            }),
          ),
        );
      }

      // Cerrado el servicio no se vuelve a cobrar transporte al cliente.
      if (!soloRegresoTrasCierre) {
        await this.recalculateTransportCharge(manager, service);
        await this.resolverSaldoAFavor(manager, {
          serviceId,
          confirmar: dto.confirmarSaldoAFavor,
          actorId: actor.id,
          motivo: 'Unidades de transporte quitadas de un grupo ya pagado',
        });
      }
      await manager.save(
        ServiceGroupAudit,
        manager.create(ServiceGroupAudit, {
          serviceId,
          requestId: null,
          actorUserId: actor.id,
          action: 'transportes_configurados',
          before: {
            units: existingTrips.map((trip) => ({
              id: trip.id,
              direction: trip.tipo,
              unitNumber: trip.unitNumber,
              provider: trip.proveedorTransporte,
              employeeIds: trip.passengers?.map((item) => item.employeeId),
            })),
          },
          after: { units: dto.transportUnits },
          reason: null,
        }),
      );
      return { sueltas, temporizadores };
    });

    this.avisarUnidadesSoltadas(cambios);

    const result = await this.findService(serviceId, actor);
    // En curso solo sale la ida; con el servicio ya cerrado, el regreso.
    const reparte =
      result.estado === 'en_curso'
        ? !this.saldoBloqueaReparto(result)
          ? 'ida'
          : null
        : result.estado === 'finalizado'
          ? 'regreso'
          : null;
    // Reparte todo lo pendiente del tramo, no solo lo tocado: una unidad que
    // no cambio puede seguir sin repartir (grupo en transferencia con saldo).
    if (reparte) await this.dispatchPendingTrips(result, reparte);
    await this.notifyPendingTransfer(result);
    return result;
  }

  async addManualTransportCharge(
    serviceId: string,
    dto: ManualTransportChargeDto,
    actor: Actor,
  ) {
    await this.dataSource.transaction(async (manager) => {
      const service = await this.lockGroupService(manager, serviceId, actor);
      this.assertGrupoAbierto(
        service,
        ['pendiente', 'en_curso'],
        'cargos de transporte',
      );
      const before = Number(service.customerTransportCharge ?? 0);
      service.manualTransportAdjustment = sumMoney([
        service.manualTransportAdjustment,
        dto.amount,
      ]);
      service.customerTransportCharge = sumMoney([before, dto.amount]);
      service.totalTransporte = Number(service.customerTransportCharge);
      await this.guardarServicio(manager, service);
      await manager.save(
        ServiceGroupAudit,
        manager.create(ServiceGroupAudit, {
          serviceId,
          requestId: null,
          actorUserId: actor.id,
          action: 'cargo_transporte_manual',
          before: { customerTransportCharge: before },
          after: {
            customerTransportCharge: service.customerTransportCharge,
            amount: dto.amount,
          },
          reason: dto.reason,
        }),
      );
    });
    const result = await this.findService(serviceId, actor);
    await this.notifyPendingTransfer(result);
    return result;
  }

  async cancelRequest(id: string, actor: Actor) {
    const request = await this.findRequestForMutation(id, actor);
    if (request.serviceId)
      throw new ConflictException(
        'Cancela el servicio desde el flujo operativo',
      );
    await this.dataSource.transaction(async (manager) => {
      request.status = 'cancelada';
      request.holdExpiresAt = null;
      await manager.save(GroupServiceRequest, request);
      await manager.update(
        GroupServiceRequestSelection,
        { requestId: id, status: 'reservada' },
        { status: 'liberada' },
      );
      // El asiento viaja con la cancelacion: fuera de la transaccion, un fallo
      // entre las dos dejaba la solicitud cancelada sin rastro.
      await manager.save(
        ServiceGroupAudit,
        manager.create(ServiceGroupAudit, {
          serviceId: null,
          requestId: id,
          actorUserId: actor.id,
          action: 'solicitud_cancelada',
          before: null,
          after: null,
          reason: null,
        }),
      );
    });
    return { cancelled: true };
  }

  /**
   * Cancela un grupo que aun no empezo. Uno en curso solo se cierra (con la
   * responsable o con la oficina) y su anulacion es de administracion
   * (`administrativelyCancel`): cancelar a mitad de servicio dejaba el total en
   * cero sobre algo que si ocurrio.
   */
  async cancelService(
    serviceId: string,
    dto: CancelServiceDto,
    actor: Actor,
  ): Promise<{ cancelled: true; reembolsoPendiente: number }> {
    const cancelacion = await this.dataSource.transaction(async (manager) => {
      const service = await this.lockGroupService(manager, serviceId, actor);
      if (service.estado === 'cancelado') return null;
      this.assertGrupoAbierto(
        service,
        ['pendiente'],
        'cancelarse. Un grupo finalizado no se cancela y uno en curso se cierra; su anulación es de administración',
      );
      return this.cancelarGrupo(manager, service, {
        actorId: actor.id,
        reason: dto.reason,
        note: dto.note?.trim() || null,
        solicitud: 'cancelada',
      });
    });
    if (!cancelacion) return { cancelled: true, reembolsoPendiente: 0 };
    await this.despuesDeCancelar(cancelacion);
    return {
      cancelled: true,
      reembolsoPendiente: cancelacion.reembolsoPendiente,
    };
  }

  /**
   * La cancelacion de un grupo, una sola para quien la pide a mano y para el
   * vencimiento de la reserva. Corre dentro de la transaccion del llamador, con
   * el servicio ya bloqueado: antes `cancelService` competia con `start` y con
   * los pagos sin bloqueo, y el vencimiento ni siquiera cancelaba los viajes
   * (los Uber quedaban `aceptado` bajo un servicio cancelado).
   *
   * Todo lo que ocurre fuera de la base (avisos, soltar a los choferes) se
   * devuelve para hacerlo despues del commit.
   */
  private async cancelarGrupo(
    manager: EntityManager,
    service: Servicios,
    opciones: {
      actorId: string | null;
      reason: CancellationReason;
      note: string | null;
      solicitud: 'cancelada' | 'vencida';
    },
  ): Promise<CancelacionDeGrupo> {
    const serviceId = service.id;
    const estadoPrevio = service.estado;
    const ahora = new Date();
    const abiertos = Not(In(['finalizado', 'cancelado', 'rechazado']));

    const viajes = await manager.find(Viajes, {
      where: { servicioId: serviceId, estado: abiertos },
    });
    await manager.update(
      Viajes,
      { servicioId: serviceId, estado: abiertos },
      { estado: 'cancelado', ofertaExpiraEn: null },
    );

    const participantes = await manager.find(ServiceParticipant, {
      where: {
        serviceId,
        status: In(['reservada', 'pendiente_pago', 'activa']),
      },
      relations: { employee: true },
    });
    if (participantes.length) {
      await manager.update(
        ServiceParticipant,
        { id: In(participantes.map((item) => item.id)) },
        { status: 'cancelada', holdExpiresAt: null, removedAt: ahora },
      );
    }
    // `disponible = false` solo se pone al iniciar: soltar a quien nunca fue
    // marcada volvia disponible a una modelo que se puso no disponible sola.
    for (const participante of participantes) {
      if (participante.status !== 'activa') continue;
      await this.liberarDisponibilidad(manager, participante.employeeId);
    }

    const solicitud = await manager.findOneBy(GroupServiceRequest, {
      serviceId,
    });
    if (solicitud) {
      await manager.update(
        GroupServiceRequestSelection,
        {
          requestId: solicitud.id,
          status: In(['reservada', 'confirmada']),
        },
        { status: 'liberada' },
      );
      await manager.update(
        GroupServiceRequest,
        { id: solicitud.id },
        { status: opciones.solicitud, holdExpiresAt: null },
      );
    }

    await manager.update(Servicios, serviceId, {
      estado: 'cancelado',
      operationalState: 'cancelado',
      motivoCancelacion: opciones.reason,
      notaCancelacion: opciones.note,
      canceladoPorUserId: opciones.actorId,
      canceladoAt: ahora,
      employeeAcceptanceExpiresAt: null,
      esperaExpiraAt: null,
      proximoRecordatorioRegresoAt: null,
    });

    const reembolso = await this.asentarReembolso(manager, {
      serviceId,
      totalADevolver: Number(service.totalPaid),
      motivo: `Cancelación del servicio grupal (${opciones.reason})`,
      actorId: opciones.actorId,
    });

    await manager.save(
      ServiceGroupAudit,
      manager.create(ServiceGroupAudit, {
        serviceId,
        requestId: solicitud?.id ?? null,
        actorUserId: opciones.actorId,
        action: 'servicio_grupal_cancelado',
        before: { estado: estadoPrevio },
        after: {
          estado: 'cancelado',
          motivo: opciones.reason,
          reembolsoPendiente: reembolso,
        },
        reason: opciones.note,
      }),
    );

    return {
      serviceId,
      jefeId: service.jefeId,
      conversationId: solicitud?.conversationId ?? null,
      porVencimiento: opciones.solicitud === 'vencida',
      viajes,
      employeeIds: participantes.map((item) => item.employeeId),
      usuarioIds: participantes
        .map((item) => item.employee?.usuarioId)
        .filter((id): id is string => Boolean(id)),
      reembolsoPendiente: reembolso,
    };
  }

  /**
   * Deja asentado lo cobrado que aun no se devolvio. El monto es lo pagado menos
   * lo que ya tiene un reembolso vivo (una reduccion previa ya devolvio parte):
   * sin restarlo, cancelar despues pediria devolver dos veces lo mismo.
   * Devuelve el monto asentado, 0 si no habia nada que devolver.
   */
  private async asentarReembolso(
    manager: EntityManager,
    datos: {
      serviceId: string;
      /** Lo que en total se le debe devolver al cliente por este servicio. */
      totalADevolver: number;
      motivo: string;
      actorId: string | null;
    },
  ): Promise<number> {
    const [fila] = (await manager.query(
      `SELECT COALESCE(SUM(monto), 0) AS ya
         FROM reembolsos_de_servicio
        WHERE service_id = $1 AND estado <> 'descartado'`,
      [datos.serviceId],
    )) as Array<{ ya: string }>;
    const monto = fromCents(
      toCents(datos.totalADevolver) - toCents(fila?.ya ?? 0),
    );
    if (monto <= 0) return 0;
    await manager.save(
      ServiceRefund,
      manager.create(ServiceRefund, {
        serviceId: datos.serviceId,
        monto,
        estado: 'pendiente',
        motivo: datos.motivo.slice(0, 300),
        creadoPor: datos.actorId,
      }),
    );
    return monto;
  }

  /**
   * Tras un cambio que reduce lo que debe el cliente, comprueba si quedo dinero
   * a su favor. Sin confirmacion el cambio entero se revierte (lanza dentro de
   * la transaccion del llamador); con ella queda un reembolso pendiente por lo
   * que aun no se habia mandado devolver.
   */
  private async resolverSaldoAFavor(
    manager: EntityManager,
    datos: {
      serviceId: string;
      confirmar: boolean | undefined;
      actorId: string;
      motivo: string;
    },
  ): Promise<void> {
    const [fila] = (await manager.query(
      `SELECT saldo_a_favor FROM servicios WHERE id = $1`,
      [datos.serviceId],
    )) as Array<{ saldo_a_favor: string }>;
    const saldo = Number(fila?.saldo_a_favor ?? 0);
    if (saldo <= 0.009) return;
    if (!datos.confirmar) {
      throw new ConflictException(
        `Este cambio deja ${saldo.toFixed(2)} a favor del cliente. Confirma para generar un reembolso pendiente.`,
      );
    }
    await this.asentarReembolso(manager, {
      serviceId: datos.serviceId,
      totalADevolver: saldo,
      motivo: datos.motivo,
      actorId: datos.actorId,
    });
  }

  /**
   * Una unidad deja de ser de su chofer (se quito, cambio de proveedor o se
   * quedo sin pasajeras). Un chofer que ya habia aceptado queda marcado como
   * ocupado, y nada de esto pasa por finalizar ni por rechazar el viaje: sin
   * soltarlo se quedaria ocupado para siempre y el reparto dejaria de contarlo.
   * Una oferta pendiente no lo marca; solo se retira. Se libera a quien no
   * tenga otro viaje abierto (el viaje ya se guardo, asi que no se cuenta). Los
   * avisos salen despues del commit con `avisarUnidadesSoltadas`.
   */
  private async soltarChoferDeLaUnidad(
    manager: EntityManager,
    previo: { id: string; choferId: string | null; estado: string },
    destino: { sueltas: ChoferSoltado[]; temporizadores: string[] },
  ): Promise<void> {
    destino.temporizadores.push(previo.id);
    if (!previo.choferId) return;
    const aceptado = previo.estado !== 'notificado';
    destino.sueltas.push({
      tripId: previo.id,
      choferId: previo.choferId,
      aceptado,
    });
    if (!aceptado) return;
    const abiertos = await manager.count(Viajes, {
      where: {
        choferId: previo.choferId,
        estado: Not(In(['finalizado', 'cancelado', 'rechazado'])),
      },
    });
    if (abiertos === 0) {
      await manager.update(Choferes, previo.choferId, { disponible: true });
    }
  }

  /** Despues del commit: apaga los temporizadores y avisa a los choferes. */
  private avisarUnidadesSoltadas(cambios: {
    sueltas: ChoferSoltado[];
    temporizadores: string[];
  }): void {
    for (const tripId of cambios.temporizadores) {
      this.servicesService.clearDispatchTimeout(tripId);
    }
    for (const suelta of cambios.sueltas) {
      this.realtime.emitToDriver(
        suelta.choferId,
        suelta.aceptado
          ? { type: 'trip_cancelled', data: { tripIds: [suelta.tripId] } }
          : { type: 'trip_offer_released', data: { tripId: suelta.tripId } },
      );
    }
  }

  /**
   * Las personas se vuelven a comprobar al reservar, cotizar e iniciar: una
   * sancion o un cierre de jornada entre medias no se veia, y por API se podia
   * reservar a una modelo sancionada. Solo `addParticipant` lo hacia.
   */
  private async assertPersonasHabilitadas(
    manager: EntityManager,
    employeeIds: string[],
  ): Promise<void> {
    if (!employeeIds.length) return;
    const modelos = await manager.find(Empleadas, {
      where: { id: In(employeeIds) },
    });
    const usuarios = await manager.find(Usuarios, {
      where: { id: In(modelos.map((modelo) => modelo.usuarioId)) },
    });
    const usuarioPorId = new Map(usuarios.map((u) => [u.id, u]));
    for (const modelo of modelos) {
      if (!usuarioPorId.get(modelo.usuarioId)?.enJornada) {
        throw new ConflictException(
          `${modelo.nombreArtistico} no está en jornada`,
        );
      }
      await this.discipline.assertOperationallyAllowed('employee', modelo.id);
    }
  }

  /** `disponible = true` solo si no le queda otro servicio vivo. */
  private async liberarDisponibilidad(
    manager: EntityManager,
    employeeId: string,
  ): Promise<void> {
    const [fila] = (await manager.query(
      `SELECT (
          EXISTS (
            SELECT 1 FROM servicios s
             WHERE s.empleada_id = $1
               AND s.estado IN ('pendiente', 'agendado', 'en_curso')
               AND s.deleted_at IS NULL
          ) OR EXISTS (
            SELECT 1 FROM service_participants p
              JOIN servicios s ON s.id = p.service_id
             WHERE p.employee_id = $1
               AND p.status IN ('reservada', 'pendiente_pago', 'activa')
               AND s.estado IN ('pendiente', 'agendado', 'en_curso')
               AND s.deleted_at IS NULL
          )
        ) AS vivo`,
      [employeeId],
    )) as Array<{ vivo: boolean }>;
    if (!fila?.vivo) {
      await manager.update(Empleadas, employeeId, { disponible: true });
    }
  }

  /**
   * Lo que sigue a una cancelacion ya confirmada: soltar a los choferes y sus
   * temporizadores y avisar a todos. Nada de esto deshace la cancelacion, por
   * eso cada aviso va aislado.
   */
  private async despuesDeCancelar(c: CancelacionDeGrupo): Promise<void> {
    for (const viaje of c.viajes) {
      this.servicesService.clearDispatchTimeout(viaje.id);
    }
    try {
      await this.servicesService.liberarChoferesDe(c.viajes);
    } catch (error) {
      this.logger.error(
        `No se pudo liberar a los choferes del grupal ${c.serviceId}: ${describeError(error)}`,
      );
    }
    this.realtime.emitToBoss(c.jefeId, {
      type: 'group_service_cancelled',
      data: { serviceId: c.serviceId },
    });
    for (const employeeId of c.employeeIds) {
      this.realtime.emitToEmployee(employeeId, {
        type: 'group_service_cancelled',
        data: { serviceId: c.serviceId },
      });
    }
    await this.grupoWeb.avisarCancelacion(
      { conversationId: c.conversationId },
      { porVencimiento: c.porVencimiento },
    );
    await this.avisarCancelacionAChoferes(c);
    for (const usuarioId of c.usuarioIds) {
      try {
        await this.notifications.notificar(usuarioId, {
          titulo: 'Servicio cancelado',
          cuerpo: 'Un servicio grupal tuyo se canceló. Toca para verlo.',
          url: '/empleada/portal',
          tag: `grupo-cancelado-${c.serviceId}`,
          requireInteraction: true,
          relatedEntityId: c.serviceId,
          dedupeKey: `group_service_cancelled:${c.serviceId}:${usuarioId}`,
        });
      } catch (error) {
        this.logger.error(
          `No se pudo avisar la cancelación del grupal ${c.serviceId}: ${describeError(error)}`,
        );
      }
    }
  }

  private async avisarCancelacionAChoferes(c: CancelacionDeGrupo) {
    const choferIds = [
      ...new Set(
        c.viajes
          .map((viaje) => viaje.choferId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    if (!choferIds.length) return;
    try {
      const choferes = await this.dataSource
        .getRepository(Choferes)
        .find({ where: { id: In(choferIds) }, select: { usuarioId: true } });
      for (const chofer of choferes) {
        await this.notifications.notificar(chofer.usuarioId, {
          titulo: 'Viaje cancelado',
          cuerpo: 'Se canceló el servicio de uno de tus viajes.',
          url: '/chofer/portal',
          tag: `grupo-viaje-cancelado-${c.serviceId}`,
          requireInteraction: true,
          relatedEntityId: c.serviceId,
          dedupeKey: `group_trip_cancelled:${c.serviceId}:${chofer.usuarioId}`,
        });
      }
    } catch (error) {
      this.logger.error(
        `No se pudo avisar a los choferes del grupal ${c.serviceId}: ${describeError(error)}`,
      );
    }
  }

  /** Reembolsos de grupos, por defecto los que siguen pendientes. Solo admin. */
  async listRefunds(estado?: string) {
    const filtro = ['pendiente', 'pagado', 'descartado'].includes(estado ?? '')
      ? (estado as ServiceRefund['estado'])
      : 'pendiente';
    return this.refunds.find({
      where: { estado: filtro },
      order: { createdAt: 'DESC' },
      take: 200,
    });
  }

  /**
   * Cierra un reembolso: `pagado` cuando la oficina ya devolvio el dinero,
   * `descartado` (con motivo) cuando no procede. Una vez resuelto no se reabre.
   */
  async resolveRefund(
    refundId: string,
    dto: ResolveGroupRefundDto,
    actor: Actor,
  ) {
    if (actor.rol !== 'admin') {
      throw new ForbiddenException('Solo administración resuelve reembolsos');
    }
    const nota = dto.nota?.trim() || null;
    if (dto.estado === 'descartado' && (nota?.length ?? 0) < 10) {
      throw new BadRequestException(
        'Explica por qué se descarta el reembolso (al menos 10 caracteres)',
      );
    }
    return this.dataSource.transaction(async (manager) => {
      const reembolso = await manager.findOne(ServiceRefund, {
        where: { id: refundId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!reembolso) throw new NotFoundException('Reembolso no encontrado');
      if (reembolso.estado !== 'pendiente')
        throw new ConflictException('Este reembolso ya fue resuelto');
      reembolso.estado = dto.estado;
      reembolso.resueltoPor = actor.id;
      reembolso.resueltoAt = new Date();
      reembolso.notaResolucion = nota;
      const guardado = await manager.save(ServiceRefund, reembolso);
      await manager.save(
        ServiceGroupAudit,
        manager.create(ServiceGroupAudit, {
          serviceId: reembolso.serviceId,
          requestId: null,
          actorUserId: actor.id,
          action: 'reembolso_resuelto',
          before: { estado: 'pendiente', monto: Number(reembolso.monto) },
          after: { estado: dto.estado },
          reason: nota,
        }),
      );
      return guardado;
    });
  }

  async findService(serviceId: string, actor: Actor) {
    const service = await this.services.findOne({
      where: { id: serviceId },
      relations: {
        cliente: true,
        jefe: true,
        empleada: true,
        participantes: { employee: { usuario: true, jefe: true } },
        viajes: { passengers: { employee: true }, chofer: true },
        pagos: { receiptValidation: true },
        receiptValidations: true,
        extrasServicios: { extraCatalogo: true, participant: true },
      },
    });
    if (!service || service.serviceType !== 'grupal')
      throw new NotFoundException('Servicio grupal no encontrado');
    if (actor.rol !== 'admin' && service.jefeId !== actor.id)
      throw new ForbiddenException('No puedes gestionar este servicio grupal');
    return service;
  }

  /**
   * El mismo acceso, resuelto por id de usuario en vez de por chat.
   *
   * El portal se identifica con la sesion, y de ella sale un id de usuario:
   * es la unica forma en que la responsable de un grupal puede cerrarlo.
   */
  async accesoDeParticipantePorUsuario(
    serviceId: string,
    usuarioId: string,
  ): Promise<{ participant: ServiceParticipant; responsible: boolean } | null> {
    const participant = await this.participants.findOne({
      where: {
        serviceId,
        status: In(['activa', 'reservada', 'pendiente_pago']),
        employee: { usuario: { id: usuarioId } },
      },
      relations: { employee: { usuario: true } },
    });
    return participant
      ? { participant, responsible: participant.role === 'responsable' }
      : null;
  }

  /** Cierra el grupal desde el portal. Mismo camino, otra identidad. */
  async finishByResponsibleUser(serviceId: string, usuarioId: string) {
    const access = await this.accesoDeParticipantePorUsuario(
      serviceId,
      usuarioId,
    );
    if (!access?.responsible)
      throw new ForbiddenException(
        'Solamente la responsable puede finalizar el servicio',
      );
    const cerrado = await this.cerrarComoResponsable(
      serviceId,
      access.participant.employee.usuarioId,
    );
    /*
     * Un resumen y no el servicio: devolver la entidad llevaba al portal la
     * ficha completa del cliente, las fichas de las demas participantes y todos
     * los viajes.
     */
    return {
      duracion: `${Number(cerrado?.duracionFinalHoras ?? 0)} horas`,
      horasFacturadas: Number(cerrado?.duracionFinalHoras ?? 0),
      totalACobrar: Number(cerrado?.totalFinal ?? 0),
      metodoPago: cerrado?.metodoPago ?? null,
      clienteNombre: cerrado?.cliente?.nombre ?? null,
      tieneServicioSiguiente: false,
    };
  }

  /**
   * El cierre en si, ya con el permiso comprobado.
   *
   * Separado de las dos puertas de entrada para que el chat y el portal no
   * puedan divergir: el saldo pendiente, el estado y los avisos son los mismos
   * se entre por donde se entre.
   */
  private async cerrarComoResponsable(
    serviceId: string,
    actorUserId: string,
    oficina?: { motivo: string },
  ) {
    const saldoAlCerrar = { monto: 0, jefeId: '' };
    await this.dataSource.transaction(async (manager) => {
      const service = await manager.findOne(Servicios, {
        where: { id: serviceId, serviceType: 'grupal' },
        lock: { mode: 'pessimistic_write' },
      });
      if (!service)
        throw new NotFoundException('Servicio grupal no encontrado');
      if (service.estado !== 'en_curso')
        throw new ConflictException('El servicio ya no está activo');
      /*
       * La responsable no cierra con saldo por transferir: es la regla que
       * protege el cobro. La oficina si puede, con motivo, y el saldo queda
       * como deuda del cliente (asentada en la auditoria).
       */
      if (
        !oficina &&
        service.metodoPago === 'transferencia' &&
        Number(service.pendingBalance) > 0.009
      )
        throw new ConflictException(
          'No se puede finalizar mientras exista saldo pendiente',
        );
      saldoAlCerrar.jefeId = service.jefeId;
      if (service.metodoPago === 'transferencia')
        saldoAlCerrar.monto = Number(service.pendingBalance);
      const now = new Date();
      if (oficina) {
        service.cerradoPorOficinaUserId = actorUserId;
        service.cerradoPorOficinaAt = now;
        service.motivoCierreOficina = oficina.motivo;
      }
      service.estado = 'finalizado';
      service.horaFinServicio = now;
      service.duracionFinalHoras = service.horaInicioServicio
        ? Number(
            (
              (now.getTime() - service.horaInicioServicio.getTime()) /
              3_600_000
            ).toFixed(2),
          )
        : Number(service.duracionPactadaHoras);
      service.estadoLiquidacion = 'transporte_pendiente';
      service.recordatoriosRegreso = 0;
      // El recordatorio pide a la oficina que arme el regreso: si el grupo ya
      // lo trae configurado no hay nada que recordar.
      const regresosArmados = await manager.count(Viajes, {
        where: {
          servicioId: serviceId,
          tipo: 'regreso',
          estado: Not(In(['cancelado', 'rechazado'])),
        },
      });
      service.proximoRecordatorioRegresoAt =
        regresosArmados > 0 ? null : new Date(Date.now() + 5 * 60_000);
      await this.guardarServicio(manager, service);

      const active = await manager.find(ServiceParticipant, {
        where: { serviceId, status: 'activa' },
      });
      const pending = await manager.find(ServiceParticipant, {
        where: {
          serviceId,
          status: In(['reservada', 'pendiente_pago']),
        },
      });
      for (const participant of active) {
        participant.status = 'retirada';
        participant.removedAt = now;
      }
      for (const participant of pending) {
        participant.status = 'cancelada';
        participant.removedAt = now;
      }
      await manager.save(ServiceParticipant, [...active, ...pending]);
      const employeeIds = active.map((item) => item.employeeId);
      for (const employeeId of employeeIds) {
        const otherActive = await manager.exists(ServiceParticipant, {
          where: {
            employeeId,
            serviceId: Not(serviceId),
            status: 'activa',
          },
        });
        if (!otherActive)
          await manager.update(Empleadas, employeeId, { disponible: true });
      }
      await manager.save(
        ServiceGroupAudit,
        manager.create(ServiceGroupAudit, {
          serviceId,
          requestId: null,
          actorUserId,
          action: 'servicio_finalizado',
          before: null,
          after: {
            durationFinalHours: service.duracionFinalHoras,
            totalFinal: service.totalFinal,
            cierre: oficina ? 'oficina' : 'responsable',
          },
          reason: oficina?.motivo ?? null,
        }),
      );
      if (oficina && saldoAlCerrar.monto > 0.009) {
        await manager.save(
          ServiceGroupAudit,
          manager.create(ServiceGroupAudit, {
            serviceId,
            requestId: null,
            actorUserId,
            action: 'cerrado_con_saldo',
            before: null,
            after: { saldoPendiente: saldoAlCerrar.monto },
            reason: oficina.motivo,
          }),
        );
      }
    });
    // Si el sincronizado de la oficina falla, la modelo no debe ver un 500
    // tras haber cerrado bien; el barrido de la oficina lo recoge.
    await this.sincronizarOficina(serviceId);
    await this.repartirRegresosAlCerrar(serviceId);
    await this.avisarCierre(serviceId, saldoAlCerrar.jefeId);
    return this.services.findOne({
      where: { id: serviceId },
      relations: { cliente: true },
    });
  }

  /** Tras cerrar: el jefe ve el cambio en vivo y el cliente se entera. */
  private async avisarCierre(serviceId: string, jefeId: string) {
    this.realtime.emitToBoss(jefeId, {
      type: 'group_service_finished',
      data: { serviceId },
    });
    // El cierre ya esta hecho: ningun aviso que falle puede deshacerlo.
    try {
      await this.grupoWeb.avisarCierre(await this.origenWeb(serviceId));
      // Un cierre con saldo por transferir vuelve a pedirselo al cliente.
      const servicio = await this.services.findOne({
        where: { id: serviceId },
        select: { id: true, metodoPago: true, pendingBalance: true },
      });
      if (servicio) await this.notifyPendingTransfer(servicio);
    } catch (error) {
      this.logger.error(
        `No se pudo avisar el cierre del grupal ${serviceId}: ${describeError(error)}`,
      );
    }
  }

  /**
   * Cierre de la oficina (jefe del servicio o admin). Reutiliza el cierre de la
   * responsable, pero admite saldo por transferir y deja quien y por que: es la
   * salida de un grupo en curso que nadie podia cerrar (una hora mas sin pagar)
   * y que solo se podia cancelar siendo un servicio que si ocurrio.
   */
  async finishByOffice(
    serviceId: string,
    dto: CerrarPorOficinaDto,
    actor: Actor,
  ) {
    const existente = await this.services.findOne({
      where: { id: serviceId, serviceType: 'grupal' },
      select: { id: true, jefeId: true, estado: true },
    });
    if (!existente)
      throw new NotFoundException('Servicio grupal no encontrado');
    if (actor.rol !== 'admin' && existente.jefeId !== actor.id)
      throw new ForbiddenException('No puedes gestionar este servicio');
    await this.cerrarComoResponsable(serviceId, actor.id, {
      motivo: dto.motivo.trim(),
    });
    return this.findService(serviceId, actor);
  }

  /**
   * Devuelve las horas de una ampliacion en curso que el cliente no pago
   * (`pendingDurationHours`): las participantes vuelven a las horas de antes y
   * el saldo a cero. La responsable no podia cerrar con esa ampliacion colgando.
   */
  async revertPendingDuration(
    serviceId: string,
    dto: RevertPendingDurationDto,
    actor: Actor,
  ) {
    await this.dataSource.transaction(async (manager) => {
      const service = await this.lockGroupService(manager, serviceId, actor);
      this.assertGrupoAbierto(service, ['en_curso'], 'revertir una ampliación');
      const pendientes = Number(service.pendingDurationHours ?? 0);
      if (!pendientes)
        throw new ConflictException(
          'El servicio no tiene una ampliación por pagar',
        );
      const delta = pendientes - Number(service.duracionPactadaHoras);
      const participantes = await manager.find(ServiceParticipant, {
        where: { serviceId, status: 'activa' },
      });
      for (const participante of participantes) {
        const horas = Math.max(
          Number((Number(participante.billableHours) - delta).toFixed(2)),
          0,
        );
        participante.billableHours = horas;
        participante.confirmedSubtotal = multiplyMoney(
          participante.hourlyRateSnapshot,
          horas,
        );
      }
      await manager.save(ServiceParticipant, participantes);
      service.pendingDurationHours = null;
      await this.guardarServicio(manager, service);
      await this.resolverSaldoAFavor(manager, {
        serviceId,
        confirmar: dto.confirmarSaldoAFavor,
        actorId: actor.id,
        motivo: 'Ampliación de horas revertida',
      });
      await manager.save(
        ServiceGroupAudit,
        manager.create(ServiceGroupAudit, {
          serviceId,
          requestId: null,
          actorUserId: actor.id,
          action: 'ampliacion_revertida',
          before: { pendingDurationHours: pendientes },
          after: { durationHours: Number(service.duracionPactadaHoras) },
          reason: null,
        }),
      );
    });
    const result = await this.findService(serviceId, actor);
    await this.notifyPendingTransfer(result);
    return result;
  }

  /**
   * Al cerrar el servicio las modelos ya estan listas para volver: es cuando
   * salen los choferes de regreso. Un fallo aqui no deshace el cierre; el
   * barrido de viajes sin chofer lo recoge.
   */
  private async repartirRegresosAlCerrar(serviceId: string): Promise<void> {
    try {
      const regresos = await this.trips.find({
        where: {
          servicioId: serviceId,
          tipo: 'regreso',
          proveedorTransporte: 'interno',
          estado: 'notificado',
        },
        select: { id: true, choferId: true, ofertaExpiraEn: true },
      });
      await Promise.all(
        regresos
          .filter((trip) => !trip.choferId && !trip.ofertaExpiraEn)
          .map((trip) => this.servicesService.dispatchViaje(trip.id)),
      );
    } catch (error) {
      this.logger.error(
        `No se pudo repartir el regreso del grupal ${serviceId}: ${describeError(error)}`,
      );
    }
  }

  private async findRequestForMutation(id: string, actor: Actor) {
    const request = await this.requests.findOneBy({ id });
    if (!request) throw new NotFoundException('Solicitud grupal no encontrada');
    this.assertOwner(request, actor);
    if (['cancelada', 'vencida'].includes(request.status))
      throw new ConflictException('La solicitud ya no está activa');
    return request;
  }

  private assertOwner(request: GroupServiceRequest, actor: Actor): void {
    if (actor.rol !== 'admin' && request.bossId !== actor.id)
      throw new ForbiddenException('No puedes gestionar esta solicitud');
  }

  private async assertEmployeeFree(
    manager: EntityManager,
    employeeId: string,
    requestId?: string | null,
    serviceId?: string,
  ) {
    const participantConflict = await manager
      .getRepository(ServiceParticipant)
      .createQueryBuilder('participant')
      .where('participant.employeeId = :employeeId', { employeeId })
      .andWhere('participant.status IN (:...statuses)', {
        statuses: ['reservada', 'pendiente_pago', 'activa'],
      })
      .andWhere(
        '(participant.holdExpiresAt IS NULL OR participant.holdExpiresAt > :now)',
        { now: new Date() },
      )
      .andWhere(
        serviceId ? 'participant.serviceId <> :serviceId' : '1 = 1',
        serviceId ? { serviceId } : {},
      )
      .getExists();
    if (participantConflict)
      throw new ConflictException('La empleada ya está reservada');

    const selectionQb = manager
      .getRepository(GroupServiceRequestSelection)
      .createQueryBuilder('selection')
      .where('selection.employeeId = :employeeId', { employeeId })
      .andWhere('selection.status = :status', { status: 'reservada' })
      .andWhere('selection.expiresAt > :now', { now: new Date() });
    if (requestId)
      selectionQb.andWhere('selection.requestId <> :requestId', { requestId });
    if (await selectionQb.getExists())
      throw new ConflictException('La empleada ya está reservada');

    const legacyConflict = await manager.findOne(Servicios, {
      where: {
        empleadaId: employeeId,
        serviceType: 'individual',
        estado: In(['pendiente', 'agendado', 'en_curso']),
      },
    });
    if (legacyConflict)
      throw new ConflictException('La empleada tiene otro servicio vigente');
  }

  private assertRequestComplete(request: GroupServiceRequest): void {
    if (
      !request.durationHours ||
      !request.paymentMethod ||
      request.locationLat === null ||
      request.locationLng === null
    )
      throw new BadRequestException(
        'Completa duración, pago y ubicación antes de cotizar',
      );
  }

  private validateTransportUnits(
    dto: ConfirmGroupQuoteDto,
    employeeIds: string[],
  ) {
    if (!dto.transportUnits.length)
      throw new BadRequestException('Configura al menos una unidad de ida');
    const keys = new Set<string>();
    for (const unit of dto.transportUnits) {
      const key = `${unit.direction}:${unit.unitNumber}`;
      if (keys.has(key))
        throw new BadRequestException('Hay unidades de transporte duplicadas');
      keys.add(key);
      for (const employeeId of unit.employeeIds) {
        if (!employeeIds.includes(employeeId))
          throw new BadRequestException(
            'Una pasajera no pertenece a la selección',
          );
      }
    }
    const outbound = new Set(
      dto.transportUnits
        .filter((unit) => unit.direction === 'ida')
        .flatMap((unit) => unit.employeeIds),
    );
    if (employeeIds.some((id) => !outbound.has(id)))
      throw new BadRequestException(
        'Todas las participantes deben tener transporte de ida',
      );
  }

  private validateTransportConfiguration(
    units: ConfigureGroupTransportDto['transportUnits'],
    employeeIds: string[],
  ) {
    const keys = new Set<string>();
    const passengersByDirection = new Map<string, Set<string>>();
    for (const unit of units) {
      const key = `${unit.direction}:${unit.unitNumber}`;
      if (keys.has(key))
        throw new BadRequestException('Hay unidades de transporte duplicadas');
      keys.add(key);
      const assigned =
        passengersByDirection.get(unit.direction) ?? new Set<string>();
      for (const employeeId of unit.employeeIds) {
        if (!employeeIds.includes(employeeId))
          throw new BadRequestException(
            'Una pasajera no pertenece a la plantilla activa',
          );
        if (assigned.has(employeeId))
          throw new BadRequestException(
            'Una empleada no puede viajar en dos unidades del mismo sentido',
          );
        assigned.add(employeeId);
      }
      passengersByDirection.set(unit.direction, assigned);
    }
    for (const [direction, assigned] of passengersByDirection) {
      if (employeeIds.some((id) => !assigned.has(id)))
        throw new BadRequestException(
          `Todas las participantes deben tener transporte de ${direction}`,
        );
    }
  }

  private billableVehicleCount(
    units: ConfirmGroupQuoteDto['transportUnits'],
  ): number {
    const outbound = new Set(
      units
        .filter((unit) => unit.direction === 'ida')
        .map((unit) => unit.unitNumber),
    ).size;
    const returns = new Set(
      units
        .filter((unit) => unit.direction === 'regreso')
        .map((unit) => unit.unitNumber),
    ).size;
    return Math.max(outbound, returns);
  }

  /**
   * Guarda el servicio sin pisar los totales que la base ya recalculo.
   *
   * `total_base` de un grupo es la suma de sus participantes y la mantienen los
   * triggers (`actualizar_total_participantes`, `actualizar_total_pagos`). La
   * entidad cargada al bloquear el servicio queda vieja en cuanto se mutan los
   * participantes, y TypeORM escribiria esa copia vieja encima de la suma
   * viva. Por eso se releen los importes que gobierna la base justo antes de
   * guardar: asi solo viajan los campos que este flujo cambio.
   */
  private async guardarServicio(manager: EntityManager, service: Servicios) {
    const filas: Array<{
      total_base: string;
      total_extras: string;
      total_final: string;
      total_paid: string;
      pending_balance: string;
    }> = await manager.query(
      `SELECT total_base, total_extras, total_final, total_paid, pending_balance
         FROM servicios WHERE id = $1`,
      [service.id],
    );
    const vivo = filas?.[0];
    if (vivo) {
      service.totalBase = Number(vivo.total_base);
      service.totalExtras = Number(vivo.total_extras);
      service.totalFinal = Number(vivo.total_final);
      service.totalPaid = Number(vivo.total_paid);
      service.pendingBalance = Number(vivo.pending_balance);
    }
    return manager.save(Servicios, service);
  }

  private async recalculateTransportCharge(
    manager: EntityManager,
    service: Servicios,
  ) {
    const rows: Array<{ tipo: string; count: string }> = await manager.query(
      `SELECT tipo, COUNT(*)::text AS count
       FROM viajes
       WHERE servicio_id = $1 AND estado NOT IN ('cancelado','rechazado')
       GROUP BY tipo`,
      [service.id],
    );
    const ordinaryUnits = Math.max(...rows.map((row) => Number(row.count)), 0);
    service.customerTransportCharge = sumMoney([
      multiplyMoney(service.transportFeeSnapshot, ordinaryUnits),
      service.manualTransportAdjustment,
    ]);
    service.totalTransporte = Number(service.customerTransportCharge);
    await this.guardarServicio(manager, service);
  }

  private async lockGroupService(
    manager: EntityManager,
    serviceId: string,
    actor: Actor,
  ) {
    const service = await manager.findOne(Servicios, {
      where: { id: serviceId, serviceType: 'grupal' },
      lock: { mode: 'pessimistic_write' },
    });
    if (!service) throw new NotFoundException('Servicio grupal no encontrado');
    if (actor.rol !== 'admin' && service.jefeId !== actor.id)
      throw new ForbiddenException('No puedes gestionar este servicio');
    return service;
  }

  private receiptFingerprint(receipt: PaymentReceiptValidations | null) {
    if (!receipt) return null;
    const value = receipt.idSpei || receipt.folio || receipt.referencia;
    return value
      ? `${receipt.bancoOrigen ?? 'banco'}:${value}`.toLowerCase().trim()
      : null;
  }

  /**
   * Solo un transfer con saldo frena el reparto. En efectivo o tarjeta el saldo
   * existe hasta el final del servicio (se cobra al terminar), asi que exigir
   * cero dejaba las unidades nuevas de un grupo en curso sin repartir nunca.
   */
  private saldoBloqueaReparto(
    service: Pick<Servicios, 'metodoPago' | 'pendingBalance'>,
  ): boolean {
    return (
      service.metodoPago === 'transferencia' &&
      Number(service.pendingBalance) > 0.009
    );
  }

  /**
   * Reparte los viajes internos de un tramo que aun no tienen chofer ni oferta.
   * El tramo se pide a proposito: la ida sale al iniciar y el regreso al cerrar;
   * repartir ambos de una vez mandaba al chofer de regreso horas antes.
   */
  private async dispatchPendingTrips(
    service: Servicios,
    tipo: 'ida' | 'regreso',
  ) {
    await Promise.all(
      (service.viajes ?? [])
        .filter(
          (trip) =>
            trip.tipo === tipo &&
            trip.proveedorTransporte === 'interno' &&
            trip.estado === 'notificado' &&
            !trip.choferId &&
            !trip.ofertaExpiraEn,
        )
        .map((trip) => this.servicesService.dispatchViaje(trip.id)),
    );
  }

  /*
   * La cabecera del organizador lee `durationHours` de la solicitud, no del
   * servicio: al cambiar las horas comunes solo se movia el servicio y la
   * cabecera seguia mostrando las horas del pedido original aun tras recargar.
   */
  private async sincronizarHorasDeLaSolicitud(
    manager: EntityManager,
    serviceId: string,
    horas: number,
  ) {
    await manager.update(
      GroupServiceRequest,
      { serviceId },
      { durationHours: horas },
    );
  }

  private async applyPaidPendingChanges(
    manager: EntityManager,
    service: Servicios,
  ) {
    // Un servicio cancelado o finalizado ya no revive su solicitud ni sus
    // participantes aunque el saldo llegue a cero.
    if (!['pendiente', 'en_curso'].includes(service.estado)) return;
    if (service.pendingDurationHours) {
      service.duracionPactadaHoras = Number(service.pendingDurationHours);
      service.pendingDurationHours = null;
      await this.guardarServicio(manager, service);
      await this.sincronizarHorasDeLaSolicitud(
        manager,
        service.id,
        Number(service.duracionPactadaHoras),
      );
    }
    const pending = await manager.find(ServiceParticipant, {
      where: { serviceId: service.id, status: 'pendiente_pago' },
    });
    for (const participant of pending) {
      participant.status =
        service.estado === 'en_curso' ? 'activa' : 'reservada';
      participant.holdExpiresAt = null;
      if (service.estado === 'en_curso') {
        participant.joinedAt = new Date();
        await manager.update(Empleadas, participant.employeeId, {
          disponible: false,
        });
      }
    }
    if (pending.length) await manager.save(ServiceParticipant, pending);
    await manager.update(
      GroupServiceRequest,
      { serviceId: service.id },
      { status: 'confirmada', holdExpiresAt: null },
    );
  }

  /**
   * Push a cada participante al iniciar. Finalizar y agregar extras viven en
   * el portal. El texto no lleva
   * nombres ni importes porque sale en la pantalla de bloqueo. Nunca lanza:
   * el servicio ya empezo.
   */
  private async avisarInicioALaParticipante(
    serviceId: string,
    participant: ServiceParticipant,
  ): Promise<void> {
    const usuarioId = participant.employee?.usuarioId;
    if (!usuarioId) return;
    const responsable = participant.role === 'responsable';
    try {
      await this.notifications.notificar(usuarioId, {
        titulo: 'Servicio grupal iniciado',
        cuerpo: responsable
          ? 'Eres la responsable: consulta el transporte, registra extras y finaliza desde el portal.'
          : 'Puedes registrar los extras de tu catálogo desde el portal.',
        url: '/empleada/servicio',
        tag: `grupo-${serviceId}`,
        requireInteraction: true,
        relatedEntityId: serviceId,
        dedupeKey: `group_service_started:${serviceId}:${participant.employeeId}`,
      });
    } catch (error) {
      this.logger.error(
        `No se pudo avisar del inicio del grupal ${serviceId} a ${participant.employeeId}: ${String(error)}`,
      );
    }
  }

  private notifyExternalBoss(organizerBossId: string, employee?: Empleadas) {
    if (employee?.jefeId && employee.jefeId !== organizerBossId) {
      this.realtime.emitToBoss(employee.jefeId, {
        type: 'external_employee_group_assignment',
        data: { employeeId: employee.id, organizerBossId },
      });
    }
  }

  private requestSnapshot(request: GroupServiceRequest) {
    return {
      durationHours: request.durationHours,
      paymentMethod: request.paymentMethod,
      locationLat: request.locationLat,
      locationLng: request.locationLng,
      locationReference: request.locationReference,
    };
  }

  /**
   * Saldo por transferir, por cada canal del cliente. En la web, ademas, el
   * aviso de pago completo cuando un pago registrado deja el saldo en cero.
   */
  private async notifyPendingTransfer(
    service: Servicios,
    opciones: { pagoRegistrado?: boolean } = {},
  ) {
    await this.grupoWeb.avisarSaldo(
      await this.origenWeb(service.id),
      service,
      opciones,
    );
  }

  /** La conversacion web de la que nacio el servicio, si nacio de una. */
  private async origenWeb(
    serviceId: string,
  ): Promise<{ conversationId: string | null }> {
    try {
      const request = await this.requests.findOne({
        where: { serviceId },
        select: { id: true, conversationId: true },
      });
      return { conversationId: request?.conversationId ?? null };
    } catch (error) {
      // Solo decide si hay aviso web; la operacion que lo origina ya se hizo.
      this.logger.warn(
        `No se pudo leer la solicitud del servicio grupal ${serviceId}: ${String(error)}`,
      );
      return { conversationId: null };
    }
  }

  private async audit(
    serviceId: string | null,
    requestId: string | null,
    actorUserId: string | null,
    action: string,
    before: Record<string, unknown> | null,
    after: Record<string, unknown> | null,
    reason?: string,
  ) {
    await this.auditRepository.save(
      this.auditRepository.create({
        serviceId,
        requestId,
        actorUserId,
        action,
        before,
        after,
        reason: reason ?? null,
      }),
    );
  }

  /**
   * La reserva vencio con dinero o una revision en camino y se alargo: el jefe
   * tiene que saberlo para resolverlo. El push lleva clave de deduplicacion
   * por solicitud; en su propio try/catch porque la reserva ya se alargo.
   */
  private async avisarReservaConTrabajoPendiente(
    request: GroupServiceRequest,
  ): Promise<void> {
    this.realtime.emitToBoss(request.bossId, {
      type: 'group_service_hold_needs_attention',
      data: { requestId: request.id, serviceId: request.serviceId },
    });
    try {
      await this.notifications.notificar(request.bossId, {
        titulo: 'Un grupo espera tu revisión',
        cuerpo:
          'La reserva se alargó porque hay un pago o una aprobación pendiente.',
        url: '/jefe?tab=grupos',
        tag: `grupo-pendiente-${request.id}`,
        requireInteraction: true,
        relatedEntityId: request.serviceId ?? request.id,
        dedupeKey: `group_hold_attention:${request.id}`,
      });
    } catch (err) {
      this.logger.error(
        'Error enviando el aviso push de la reserva alargada:',
        err,
      );
    }
  }

  /**
   * Un grupo en efectivo o tarjeta ya cotizado no vence solo (no hay pago que
   * esperar), asi que nadie se enteraba de uno que se quedo sin iniciar. A las
   * 2 h se le avisa una vez al jefe; el grupo sigue en "por aceptar".
   */
  private async avisarGruposSinIniciar(): Promise<void> {
    const hace2h = new Date(
      Date.now() - GroupServicesService.AVISO_SIN_INICIAR_MS,
    );
    const pendientes = await this.services.find({
      where: {
        serviceType: 'grupal',
        estado: 'pendiente',
        createdAt: LessThanOrEqual(hace2h),
      },
      select: { id: true, jefeId: true, metodoPago: true },
    });
    for (const servicio of pendientes) {
      if (servicio.metodoPago === 'transferencia') continue;
      this.realtime.emitToBoss(servicio.jefeId, {
        type: 'group_service_not_started',
        data: { serviceId: servicio.id },
      });
      try {
        await this.notifications.notificar(servicio.jefeId, {
          titulo: 'Un grupo sigue sin iniciar',
          cuerpo: 'Lleva más de 2 horas por aceptar. Inícialo o cancélalo.',
          url: '/jefe?tab=grupos',
          tag: `grupo-sin-iniciar-${servicio.id}`,
          requireInteraction: true,
          relatedEntityId: servicio.id,
          // Una sola vez por grupo: el aviso no se repite en cada pasada.
          dedupeKey: `group_not_started:${servicio.id}`,
        });
      } catch (error) {
        this.logger.error(
          `No se pudo avisar del grupo sin iniciar ${servicio.id}: ${describeError(error)}`,
        );
      }
    }
  }

  private async releaseExpiredHolds() {
    const expired = await this.requests.find({
      where: {
        holdExpiresAt: MoreThan(new Date(0)),
        status: In(['seleccionando', 'reservada', 'esperando_pago']),
      },
    });
    const now = new Date();
    for (const candidata of expired.filter(
      (item) => item.holdExpiresAt && item.holdExpiresAt <= now,
    )) {
      // Las cuatro escrituras van juntas: si fallaba la del servicio la
      // solicitud seguia vigente con sus participantes ya cancelados, y la
      // siguiente pasada no los volvia a tocar. La fila se relee con bloqueo
      // porque otra replica, o el propio jefe, pudo resolverla entre medias.
      const resultado = await this.dataSource.transaction(async (manager) => {
        const actual = await manager.findOne(GroupServiceRequest, {
          where: { id: candidata.id },
          lock: { mode: 'pessimistic_write' },
        });
        if (
          !actual ||
          !['seleccionando', 'reservada', 'esperando_pago'].includes(
            actual.status,
          ) ||
          !actual.holdExpiresAt ||
          actual.holdExpiresAt > new Date()
        ) {
          return null;
        }
        let cancelacion: CancelacionDeGrupo | null = null;
        if (actual.serviceId) {
          const service = await manager.findOne(Servicios, {
            where: { id: actual.serviceId },
            lock: { mode: 'pessimistic_write' },
          });
          /*
           * Con dinero en camino la reserva no se cancela: un pago, un
           * comprobante en revision o una ubicacion que espera al jefe son
           * trabajo de otra persona, y cancelar dejaba el dinero recibido sin
           * ningun camino para aplicarse. Se alarga y se avisa.
           */
          if (service?.estado === 'pendiente') {
            const enRevision = await manager.count(PaymentReceiptValidations, {
              where: {
                servicioId: service.id,
                estado: Not(In(['RECHAZADO', 'PAGO_REGISTRADO'])),
              },
            });
            if (
              Number(service.totalPaid) > 0 ||
              enRevision > 0 ||
              ubicacionVetadaPorAprobar(service)
            ) {
              const alargada = new Date(
                Date.now() + GroupServicesService.HOLD_MS,
              );
              await manager.update(
                ServiceParticipant,
                { serviceId: service.id, status: 'pendiente_pago' },
                { holdExpiresAt: alargada },
              );
              actual.holdExpiresAt = alargada;
              return {
                request: await manager.save(GroupServiceRequest, actual),
                alargada: true,
                cancelacion: null,
              };
            }
          }
          if (service?.estado === 'pendiente') {
            cancelacion = await this.cancelarGrupo(manager, service, {
              actorId: null,
              reason: 'problema_pago',
              note: 'La reserva venció sin pago',
              solicitud: 'vencida',
            });
          }
        }
        await manager.update(
          GroupServiceRequestSelection,
          { requestId: actual.id, status: 'reservada' },
          { status: 'liberada' },
        );
        actual.status = 'vencida';
        actual.holdExpiresAt = null;
        return {
          request: await manager.save(GroupServiceRequest, actual),
          alargada: false,
          cancelacion,
        };
      });
      if (!resultado) continue;
      const { request } = resultado;
      if (resultado.alargada) {
        await this.avisarReservaConTrabajoPendiente(request);
        continue;
      }
      if (resultado.cancelacion) {
        await this.despuesDeCancelar(resultado.cancelacion);
      }
      this.realtime.emitToBoss(request.bossId, {
        type: 'group_service_hold_expired',
        data: { requestId: request.id, serviceId: request.serviceId },
      });

      /*
       * Nivel 1: la reserva se libera sola y las modelos que estaban apartadas
       * vuelven al catalogo. Si el jefe no se entera, el cliente sigue creyendo
       * que su grupo esta guardado.
       *
       * En su propio try/catch: la reserva ya se libero y un aviso que falla no
       * puede deshacer eso.
       */
      try {
        await this.notifications.notificar(request.bossId, {
          titulo: 'Se venció una reserva de grupo',
          cuerpo: 'Las modelos apartadas volvieron al catálogo.',
          url: '/jefe?tab=grupos',
          tag: `grupo-vencido-${request.id}`,
          requireInteraction: true,
        });
      } catch (err) {
        this.logger.error(
          'Error enviando el aviso push de la reserva vencida:',
          err,
        );
      }
    }
  }
}

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Not, Repository } from 'typeorm';
import {
  fromCents,
  multiplyMoney,
  percentOfCents,
  roundMoney,
  toCents,
} from '../common/money';
import { Empleadas } from '../employees/entities/employee.entity';
import { LiquidationRecord } from '../liquidations/entities/liquidation-record.entity';
import { OfficeLiquidationSyncService } from '../liquidations/office-liquidation-sync.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeEventsService } from '../realtime/realtime.service';
import { ExtensionesServicio } from '../service-extensions/entities/service-extension.entity';
import { ExtrasServicio } from '../service-extras/entities/service-extra.entity';
import { EmployeeCashObligation } from '../transport-operations/entities/employee-cash-obligation.entity';
import { Viajes } from '../trips/entities/trip.entity';
import { Usuarios } from '../users/entities/user.entity';
import {
  CambiarEstadoFinalDto,
  CorregirExtensionDto,
  CorregirExtraDto,
  CorregirServicioDto,
} from './dto/admin-service-control.dto';
import { ServiceAdminAudit } from './entities/service-admin-audit.entity';
import { Servicios } from './entities/service.entity';
import { calculateCardExtraSnapshot } from './service-financial-calculator';
import { ServicesService } from './services.service';

type ServiceStateSnapshot = {
  status: string;
  operationalState: string | null;
};

@Injectable()
export class AdminServiceLifecycleService {
  private readonly logger = new Logger(AdminServiceLifecycleService.name);

  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(Servicios)
    private readonly services: Repository<Servicios>,
    @InjectRepository(ServiceAdminAudit)
    private readonly audit: Repository<ServiceAdminAudit>,
    private readonly operationalServices: ServicesService,
    private readonly realtime: RealtimeEventsService,
    private readonly notifications: NotificationsService,
    private readonly liquidationSync: OfficeLiquidationSyncService,
  ) {}

  async administrativelyCancel(id: string, actor: Usuarios, reason: string) {
    this.assertAdmin(actor);
    const initial = await this.getWithDependencies(id);
    if (initial.deletedAt)
      throw new ConflictException('El servicio esta en la papelera');
    if (initial.administrativeVoidAt) return { changed: false, serviceId: id };
    const previous = this.stateOf(initial);

    // El camino probado de cancelacion conserva avisos, cierre de conversacion,
    // costo de Uber y sincronizacion. Los grupales se resuelven debajo porque
    // su orquestador no acepta la puerta individual.
    if (initial.estado !== 'finalizado' && initial.serviceType !== 'grupal') {
      await this.operationalServices.cancel(id, actor, {
        reason: 'otro',
        note: reason.slice(0, 500),
      });
    }

    const result = await this.dataSource.transaction(async (manager) => {
      const serviceRepository = manager.getRepository(Servicios);
      const service = await serviceRepository
        .createQueryBuilder('service')
        .setLock('pessimistic_write')
        .where('service.id = :id', { id })
        .getOne();
      if (!service) throw new NotFoundException('Servicio no encontrado');
      if (service.administrativeVoidAt)
        return { changed: false, serviceId: id };

      const dependencies = await this.countDependencies(manager, id);
      const tripRepository = manager.getRepository(Viajes);
      const activeTrips = await tripRepository.find({
        where: {
          servicioId: id,
          estado: Not(In(['finalizado', 'cancelado', 'rechazado'])),
        },
      });
      await tripRepository.update(
        {
          servicioId: id,
          estado: Not(In(['finalizado', 'cancelado', 'rechazado'])),
        },
        { estado: 'cancelado', ofertaExpiraEn: null },
      );

      service.estado = 'cancelado';
      service.operationalState = 'cancelado';
      service.canceladoAt ??= new Date();
      service.canceladoPorUserId ??= actor.id;
      service.administrativeVoidAt = new Date();
      service.administrativeVoidByUserId = actor.id;
      service.administrativeVoidReason = reason.trim();
      service.employeeAcceptanceExpiresAt = null;
      service.esperaExpiraAt = null;
      service.proximoRecordatorioRegresoAt = null;
      await serviceRepository.save(service);

      await manager
        .getRepository(LiquidationRecord)
        .update(
          { serviceId: id },
          { excludedFromCut: true, historicalServiceId: id },
        );
      await manager
        .getRepository(EmployeeCashObligation)
        .update(
          { serviceId: id },
          { administrativelyExcluded: true, historicalServiceId: id },
        );
      await manager.query(
        `UPDATE push_notification_events
            SET status = 'skipped'
          WHERE related_entity_id = $1 AND status = 'pending'`,
        [id],
      );
      await manager.query(
        `UPDATE customer_booking_sessions
            SET status = 'CANCELLED', current_requirement = NULL,
                updated_at = now(), version = version + 1
          WHERE service_id = $1 AND status <> 'CANCELLED'`,
        [id],
      );

      const participantRows = (await manager.query(
        `SELECT DISTINCT "employee_id" AS "employeeId"
           FROM service_participants
          WHERE "service_id" = $1`,
        [id],
      )) as Array<{ employeeId: string }>;
      await manager.query(
        `UPDATE service_participants
            SET status = 'cancelada', removed_at = COALESCE(removed_at, now()),
                updated_at = now()
          WHERE service_id = $1
            AND status IN ('reservada', 'pendiente_pago', 'activa')`,
        [id],
      );
      await manager.query(
        `UPDATE group_service_requests
            SET status = 'cancelada', updated_at = now()
          WHERE service_id = $1 AND status <> 'cancelada'`,
        [id],
      );

      await this.releaseResources(
        manager,
        [
          service.empleadaId,
          ...participantRows.map((participant) => participant.employeeId),
        ],
        activeTrips,
      );
      await this.saveAudit(manager, service, actor, {
        action: previous.status === 'finalizado' ? 'voided' : 'cancelled',
        reason,
        previous,
        dependencies,
        result: { status: 'cancelado', resourcesReleased: true },
      });
      return { changed: true, serviceId: id };
    });

    await this.afterLifecycleChange(initial, 'service_admin_cancelled');
    return result;
  }

  async softDelete(id: string, actor: Usuarios, reason: string) {
    this.assertAdmin(actor);
    const initial = await this.getWithDependencies(id);
    if (initial.deletedAt) return { changed: false, serviceId: id };
    const previous = this.stateOf(initial);
    await this.administrativelyCancel(id, actor, reason);

    const result = await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(Servicios);
      const service = await repository
        .createQueryBuilder('service')
        .setLock('pessimistic_write')
        .where('service.id = :id', { id })
        .getOne();
      if (!service) throw new NotFoundException('Servicio no encontrado');
      if (service.deletedAt) return { changed: false, serviceId: id };
      const dependencies = await this.countDependencies(manager, id);
      service.deletedAt = new Date();
      service.deletedByUserId = actor.id;
      service.deleteReason = reason.trim();
      service.previousStatus = previous.status;
      service.previousOperationalState = previous.operationalState;
      await repository.save(service);
      await this.saveAudit(manager, service, actor, {
        action: 'soft_deleted',
        reason,
        previous,
        dependencies,
        result: { deletedAt: service.deletedAt.toISOString() },
      });
      return { changed: true, serviceId: id };
    });
    this.realtime.emitToJefes({ type: 'service_soft_deleted', serviceId: id });
    return result;
  }

  async restore(id: string, actor: Usuarios, reason: string) {
    this.assertAdmin(actor);
    return this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(Servicios);
      const service = await repository
        .createQueryBuilder('service')
        .setLock('pessimistic_write')
        .where('service.id = :id', { id })
        .getOne();
      if (!service) throw new NotFoundException('Servicio no encontrado');
      if (!service.deletedAt) return { changed: false, serviceId: id };
      const previous = this.stateOf(service);
      const dependencies = await this.countDependencies(manager, id);
      service.deletedAt = null;
      service.deletedByUserId = null;
      service.deleteReason = null;
      service.estado = 'cancelado';
      service.operationalState = 'cancelado';
      service.administrativeReviewRequired = true;
      await repository.save(service);
      await this.saveAudit(manager, service, actor, {
        action: 'restored',
        reason,
        previous,
        dependencies,
        result: {
          status: 'cancelado',
          operationalState: 'cancelado',
          administrativeReviewRequired: true,
          resourcesReactivated: false,
        },
      });
      this.realtime.emitToJefes({
        type: 'service_restored_for_review',
        serviceId: id,
      });
      return { changed: true, serviceId: id, reviewRequired: true };
    });
  }

  async hardDelete(
    id: string,
    actor: Usuarios,
    reason: string,
    confirmation: string,
  ) {
    this.assertAdmin(actor);
    if (confirmation !== 'ELIMINAR') {
      throw new ConflictException('Escribe ELIMINAR para confirmar');
    }
    const initial = await this.getWithDependencies(id);
    if (!initial.deletedAt) {
      throw new ConflictException('El servicio debe estar en la papelera');
    }
    const previous = this.stateOf(initial);

    return this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(Servicios);
      const service = await repository
        .createQueryBuilder('service')
        .setLock('pessimistic_write')
        .where('service.id = :id', { id })
        .getOne();
      if (!service) throw new NotFoundException('Servicio no encontrado');
      if (!service.deletedAt)
        throw new ConflictException('El servicio ya no esta en la papelera');
      const dependencies = await this.countDependencies(manager, id);
      const tripRows = (await manager.query(
        `SELECT id FROM viajes WHERE servicio_id = $1`,
        [id],
      )) as Array<{ id: string }>;
      const tripIds = tripRows.map((trip) => trip.id);

      await manager.query(
        `UPDATE liquidation_records
            SET historical_service_id = COALESCE(historical_service_id, service_id),
                service_id = NULL, excluded_from_cut = true
          WHERE service_id = $1`,
        [id],
      );
      await manager.query(
        `UPDATE employee_cash_obligations
            SET historical_service_id = COALESCE(historical_service_id, service_id),
                service_id = NULL, administratively_excluded = true
          WHERE service_id = $1`,
        [id],
      );
      await manager.query(
        `UPDATE employee_reports
            SET historical_service_id = COALESCE(historical_service_id, service_id),
                service_id = NULL
          WHERE service_id = $1`,
        [id],
      );
      await manager.query(
        `UPDATE interaction_ratings
            SET historical_service_id = COALESCE(historical_service_id, service_id),
                historical_trip_id = COALESCE(historical_trip_id, trip_id),
                service_id = NULL, trip_id = NULL
          WHERE service_id = $1 OR trip_id = ANY($2::uuid[])`,
        [id, tripIds],
      );
      await manager.query(
        `UPDATE conduct_reports
            SET historical_service_id = COALESCE(historical_service_id, service_id),
                historical_trip_id = COALESCE(historical_trip_id, trip_id),
                service_id = NULL, trip_id = NULL
          WHERE service_id = $1 OR trip_id = ANY($2::uuid[])`,
        [id, tripIds],
      );
      await manager.query(
        `UPDATE customer_booking_sessions
            SET metadata = metadata || jsonb_build_object('historicalServiceId', service_id),
                service_id = NULL, updated_at = now(), version = version + 1
          WHERE service_id = $1`,
        [id],
      );

      await this.saveAudit(manager, service, actor, {
        action: 'hard_deleted',
        reason,
        previous,
        dependencies,
        result: {
          deleted: true,
          ratingsPreserved: dependencies.ratings,
        },
      });
      await repository.delete(id);
      return { deleted: true, serviceId: id };
    });
  }

  /**
   * Correccion administrativa de un servicio ya creado.
   *
   * Todo en una transaccion con la fila bloqueada: los triggers de la base
   * recalculan total_base, descuento y total_final al guardar, asi que aqui no
   * se calcula ningun importe, solo se relee. Lo derivado (registro de
   * liquidacion, efectivo de la modelo) se rehace despues con la misma ruta que
   * usa un cierre normal; si la semana ya estaba liquidada, esa ruta no la
   * reescribe y anota la diferencia como ajuste en la semana abierta.
   */
  async correct(id: string, actor: Usuarios, dto: CorregirServicioDto) {
    this.assertAdmin(actor);
    const { reason, ...pedidos } = dto;
    const campos = Object.entries(pedidos).filter(
      ([, valor]) => valor !== undefined,
    );
    if (campos.length === 0) {
      throw new BadRequestException('Indica al menos un campo por corregir');
    }

    const resultado = await this.dataSource.transaction(async (manager) => {
      const service = await this.lockService(manager, id);
      this.assertEditable(service);
      const cambiaImporte = [
        pedidos.duracionPactadaHoras,
        pedidos.precioBaseHoraPactado,
        pedidos.metodoPago,
        pedidos.descuentoClientePorcentaje,
        pedidos.customerTransportCharge,
      ].some((valor) => valor !== undefined);
      if (service.serviceType === 'grupal' && cambiaImporte) {
        throw new ConflictException(
          'Un servicio grupal cambia su importe desde el servicio grupal; aqui solo se corrigen las horas reales',
        );
      }
      if (
        (pedidos.horaFinServicio !== undefined ||
          pedidos.duracionFinalHoras !== undefined) &&
        service.estado !== 'finalizado'
      ) {
        throw new ConflictException(
          'La hora de fin y la duracion real solo se corrigen en un servicio finalizado',
        );
      }
      if (
        pedidos.horaInicioServicio !== undefined &&
        !['en_curso', 'finalizado'].includes(service.estado)
      ) {
        throw new ConflictException(
          'La hora de inicio solo se corrige en un servicio en curso o finalizado',
        );
      }

      const antes = this.foto(service);
      const dependencias = await this.countDependencies(manager, id);

      if (pedidos.duracionPactadaHoras !== undefined)
        service.duracionPactadaHoras = pedidos.duracionPactadaHoras;
      if (pedidos.precioBaseHoraPactado !== undefined)
        service.precioBaseHoraPactado = pedidos.precioBaseHoraPactado;
      if (pedidos.metodoPago !== undefined)
        service.metodoPago = pedidos.metodoPago;
      if (pedidos.descuentoClientePorcentaje !== undefined)
        service.descuentoClientePorcentaje = pedidos.descuentoClientePorcentaje;
      if (pedidos.customerTransportCharge !== undefined) {
        // El trigger suma total_transporte al total; el cargo al cliente se
        // guarda en las dos columnas, igual que el cambio de transporte grupal.
        service.customerTransportCharge = pedidos.customerTransportCharge;
        service.totalTransporte = pedidos.customerTransportCharge;
      }

      const inicio =
        pedidos.horaInicioServicio !== undefined
          ? new Date(pedidos.horaInicioServicio)
          : service.horaInicioServicio;
      const fin =
        pedidos.horaFinServicio !== undefined
          ? new Date(pedidos.horaFinServicio)
          : service.horaFinServicio;
      if (
        inicio &&
        fin &&
        new Date(fin).getTime() <= new Date(inicio).getTime()
      ) {
        throw new BadRequestException(
          'La hora de fin debe ser posterior a la de inicio',
        );
      }
      if (pedidos.horaInicioServicio !== undefined)
        service.horaInicioServicio = inicio;
      if (pedidos.horaFinServicio !== undefined) service.horaFinServicio = fin;
      if (pedidos.duracionFinalHoras !== undefined) {
        service.duracionFinalHoras = pedidos.duracionFinalHoras;
      } else if (
        (pedidos.horaInicioServicio !== undefined ||
          pedidos.horaFinServicio !== undefined) &&
        inicio &&
        fin
      ) {
        // Mismas cuentas que el cierre normal: horas reales con dos decimales.
        service.duracionFinalHoras = this.horasEntre(inicio, fin);
      }

      if (
        pedidos.duracionPactadaHoras !== undefined ||
        pedidos.precioBaseHoraPactado !== undefined
      ) {
        await this.recalcularBaseDelSnapshot(manager, service);
      }

      await manager.getRepository(Servicios).save(service);
      const despues = await this.releerFoto(manager, id);
      await this.saveAudit(manager, service, actor, {
        action: 'corrected',
        reason,
        previous: this.stateOf(service),
        dependencies: dependencias,
        financialSnapshot: antes,
        result: { campos: pedidos, despues },
      });
      return { service, despues };
    });

    return this.propagar(id, resultado.service, resultado.despues);
  }

  /**
   * Cambio entre los dos estados finales. Nunca vuelve a pendiente, agendado ni
   * en curso: el servicio ya libero a la modelo, al chofer y el dinero.
   */
  async changeFinalState(
    id: string,
    actor: Usuarios,
    dto: CambiarEstadoFinalDto,
  ) {
    this.assertAdmin(actor);

    if (dto.estado === 'cancelado') {
      const actual = await this.getWithDependencies(id);
      if (actual.estado !== 'finalizado') {
        throw new ConflictException(
          'Solo un servicio finalizado puede pasar a cancelado',
        );
      }
      // La anulacion existente ya libera recursos, excluye los registros de
      // dinero y deja su asiento ('voided').
      return this.administrativelyCancel(id, actor, dto.reason);
    }

    if (!dto.horaInicioServicio || !dto.horaFinServicio) {
      throw new BadRequestException(
        'Para finalizar un servicio cancelado indica la hora de inicio y la de fin',
      );
    }
    const inicio = new Date(dto.horaInicioServicio);
    const fin = new Date(dto.horaFinServicio);
    if (fin.getTime() <= inicio.getTime()) {
      throw new BadRequestException(
        'La hora de fin debe ser posterior a la de inicio',
      );
    }

    const resultado = await this.dataSource.transaction(async (manager) => {
      const service = await this.lockService(manager, id);
      if (service.deletedAt)
        throw new ConflictException('El servicio esta en la papelera');
      if (service.estado !== 'cancelado') {
        throw new ConflictException(
          'Solo un servicio cancelado puede pasar a finalizado',
        );
      }
      if (service.serviceType === 'grupal') {
        throw new ConflictException(
          'Un servicio grupal se finaliza desde el servicio grupal',
        );
      }
      const antes = this.foto(service);
      const previous = this.stateOf(service);
      const dependencias = await this.countDependencies(manager, id);

      service.estado = 'finalizado';
      service.operationalState = 'finalizado';
      service.horaInicioServicio = inicio;
      service.horaFinServicio = fin;
      service.duracionFinalHoras = this.horasEntre(inicio, fin);
      // Deja de ser una anulacion: sin esto el expediente seguiria diciendo
      // "anulado" sobre un servicio que ya cuenta como cumplido.
      service.administrativeVoidAt = null;
      service.administrativeVoidByUserId = null;
      service.administrativeVoidReason = null;
      service.canceladoAt = null;
      service.canceladoPorUserId = null;
      service.motivoCancelacion = null;
      service.notaCancelacion = null;
      await manager.getRepository(Servicios).save(service);

      // Las exclusiones las puso la anulacion o la cancelacion; el sync
      // posterior reescribe los importes, pero la bandera tiene que bajar antes.
      await manager
        .getRepository(LiquidationRecord)
        .update({ serviceId: id }, { excludedFromCut: false });
      await manager
        .getRepository(EmployeeCashObligation)
        .update({ serviceId: id }, { administrativelyExcluded: false });

      const despues = await this.releerFoto(manager, id);
      await this.saveAudit(manager, service, actor, {
        action: 'final_state_changed',
        reason: dto.reason,
        previous,
        dependencies: dependencias,
        financialSnapshot: antes,
        result: {
          estado: 'finalizado',
          viajesSiguenCancelados: true,
          despues,
        },
      });
      return { service, despues };
    });

    return this.propagar(id, resultado.service, resultado.despues);
  }

  async updateExtra(
    serviceId: string,
    extraId: string,
    actor: Usuarios,
    dto: CorregirExtraDto,
  ) {
    this.assertAdmin(actor);
    if (dto.precioCobrado === undefined && dto.metodoPago === undefined) {
      throw new BadRequestException('Indica el precio o el metodo de pago');
    }
    const resultado = await this.dataSource.transaction(async (manager) => {
      const service = await this.lockService(manager, serviceId);
      this.assertEditable(service);
      const repositorio = manager.getRepository(ExtrasServicio);
      const extra = await repositorio.findOne({
        where: { id: extraId, servicioId: serviceId },
      });
      if (!extra) throw new NotFoundException('Extra no encontrado');
      const antes = this.foto(service);
      const extraAntes = this.fotoDeExtra(extra);

      extra.precioCobrado = dto.precioCobrado ?? extra.precioCobrado;
      extra.metodoPago = dto.metodoPago ?? extra.metodoPago;
      // La comision de tarjeta sale del precio de cada fila: al cambiar precio o
      // metodo el snapshot se rehace con la misma regla con que se creo.
      if (extra.metodoPago === 'tarjeta') {
        const snapshot = calculateCardExtraSnapshot(extra.precioCobrado);
        extra.companyPercentageSnapshot = snapshot.companyPercentage;
        extra.commissionThresholdSnapshot = snapshot.commissionThreshold;
        extra.companyCommissionSnapshot = snapshot.companyCommission;
        extra.employeeNetSnapshot = snapshot.employeeNet;
      } else {
        extra.companyPercentageSnapshot = 0;
        extra.commissionThresholdSnapshot = null;
        extra.companyCommissionSnapshot = 0;
        extra.employeeNetSnapshot = roundMoney(extra.precioCobrado);
      }
      extra.financialSnapshotStatus = 'captured';
      await repositorio.save(extra);

      const despues = await this.releerFoto(manager, serviceId);
      await this.saveAudit(manager, service, actor, {
        action: 'extra_updated',
        reason: dto.reason,
        previous: this.stateOf(service),
        dependencies: { extraId },
        financialSnapshot: antes,
        result: { extraAntes, extraDespues: this.fotoDeExtra(extra), despues },
      });
      return { service, despues };
    });
    return this.propagar(serviceId, resultado.service, resultado.despues);
  }

  async removeExtra(
    serviceId: string,
    extraId: string,
    actor: Usuarios,
    reason: string,
  ) {
    this.assertAdmin(actor);
    const resultado = await this.dataSource.transaction(async (manager) => {
      const service = await this.lockService(manager, serviceId);
      this.assertEditable(service);
      const repositorio = manager.getRepository(ExtrasServicio);
      const extra = await repositorio.findOne({
        where: { id: extraId, servicioId: serviceId },
      });
      if (!extra) throw new NotFoundException('Extra no encontrado');
      const antes = this.foto(service);
      const extraAntes = this.fotoDeExtra(extra);
      await repositorio.delete({ id: extraId, servicioId: serviceId });
      const despues = await this.releerFoto(manager, serviceId);
      await this.saveAudit(manager, service, actor, {
        action: 'extra_removed',
        reason,
        previous: this.stateOf(service),
        dependencies: { extraId },
        financialSnapshot: antes,
        result: { extraEliminado: extraAntes, despues },
      });
      return { service, despues };
    });
    return this.propagar(serviceId, resultado.service, resultado.despues);
  }

  async updateExtension(
    serviceId: string,
    extensionId: string,
    actor: Usuarios,
    dto: CorregirExtensionDto,
  ) {
    this.assertAdmin(actor);
    if (dto.horasAgregadas === undefined && dto.montoAgregado === undefined) {
      throw new BadRequestException('Indica las horas o el monto');
    }
    const resultado = await this.dataSource.transaction(async (manager) => {
      const service = await this.lockService(manager, serviceId);
      this.assertEditable(service);
      this.assertSinGrupo(service);
      const repositorio = manager.getRepository(ExtensionesServicio);
      const extension = await repositorio.findOne({
        where: { id: extensionId, servicioId: serviceId },
      });
      if (!extension) throw new NotFoundException('Extension no encontrada');
      const antes = this.foto(service);
      const extensionAntes = this.fotoDeExtension(extension);

      const horas = dto.horasAgregadas ?? Number(extension.horasAgregadas);
      const monto = dto.montoAgregado ?? Number(extension.montoAgregado);
      // La extension suma sus horas a la duracion pactada: cambiarlas mueve la
      // duracion del servicio por la diferencia, y el trigger rehace el total.
      const diferencia = horas - Number(extension.horasAgregadas);
      if (diferencia !== 0) {
        await this.moverDuracion(manager, service, diferencia);
      }
      extension.horasAgregadas = horas;
      extension.montoAgregado = monto;
      extension.employeeExpectedSnapshot = fromCents(
        percentOfCents(
          toCents(monto),
          Number(extension.employeePercentageSnapshot),
        ),
      );
      await repositorio.save(extension);

      const despues = await this.releerFoto(manager, serviceId);
      await this.saveAudit(manager, service, actor, {
        action: 'extension_updated',
        reason: dto.reason,
        previous: this.stateOf(service),
        dependencies: { extensionId },
        financialSnapshot: antes,
        result: {
          extensionAntes,
          extensionDespues: this.fotoDeExtension(extension),
          despues,
        },
      });
      return { service, despues };
    });
    return this.propagar(serviceId, resultado.service, resultado.despues);
  }

  async removeExtension(
    serviceId: string,
    extensionId: string,
    actor: Usuarios,
    reason: string,
  ) {
    this.assertAdmin(actor);
    const resultado = await this.dataSource.transaction(async (manager) => {
      const service = await this.lockService(manager, serviceId);
      this.assertEditable(service);
      this.assertSinGrupo(service);
      const repositorio = manager.getRepository(ExtensionesServicio);
      const extension = await repositorio.findOne({
        where: { id: extensionId, servicioId: serviceId },
      });
      if (!extension) throw new NotFoundException('Extension no encontrada');
      const antes = this.foto(service);
      const extensionAntes = this.fotoDeExtension(extension);
      await this.moverDuracion(
        manager,
        service,
        -Number(extension.horasAgregadas),
      );
      await repositorio.delete({ id: extensionId, servicioId: serviceId });
      const despues = await this.releerFoto(manager, serviceId);
      await this.saveAudit(manager, service, actor, {
        action: 'extension_removed',
        reason,
        previous: this.stateOf(service),
        dependencies: { extensionId },
        financialSnapshot: antes,
        result: { extensionEliminada: extensionAntes, despues },
      });
      return { service, despues };
    });
    return this.propagar(serviceId, resultado.service, resultado.despues);
  }

  /** Bloquea la fila del servicio; todas las correcciones parten de aqui. */
  private async lockService(
    manager: EntityManager,
    id: string,
  ): Promise<Servicios> {
    const service = await manager
      .getRepository(Servicios)
      .createQueryBuilder('service')
      .setLock('pessimistic_write')
      .where('service.id = :id', { id })
      .getOne();
    if (!service) throw new NotFoundException('Servicio no encontrado');
    return service;
  }

  private assertEditable(service: Servicios): void {
    if (service.deletedAt)
      throw new ConflictException('El servicio esta en la papelera');
    if (service.administrativeVoidAt) {
      throw new ConflictException(
        'El servicio esta anulado: reabrelo con el cambio de estado antes de corregirlo',
      );
    }
  }

  private assertSinGrupo(service: Servicios): void {
    if (service.serviceType === 'grupal') {
      throw new ConflictException(
        'Un servicio grupal no tiene extensiones individuales',
      );
    }
  }

  private horasEntre(inicio: Date, fin: Date): number {
    return Number(
      (
        (new Date(fin).getTime() - new Date(inicio).getTime()) /
        3_600_000
      ).toFixed(2),
    );
  }

  /**
   * Cambia la duracion pactada por una diferencia (las horas de una extension
   * que se edita o se quita) sin salirse de los limites con que se crea un
   * servicio. La base de la modelo no se toca: lo que cambia es la parte de
   * extension, que ya se liquida aparte.
   */
  private async moverDuracion(
    manager: EntityManager,
    service: Servicios,
    diferencia: number,
  ): Promise<void> {
    const nueva = Number(
      (Number(service.duracionPactadaHoras) + diferencia).toFixed(2),
    );
    if (nueva < 0.25 || nueva > 24) {
      throw new ConflictException(
        `La duracion pactada quedaria en ${nueva} horas; debe estar entre 0.25 y 24`,
      );
    }
    service.duracionPactadaHoras = nueva;
    await manager.getRepository(Servicios).save(service);
  }

  /**
   * La base de la modelo (`service_base_amount_snapshot`) la fija el trigger
   * solo la primera vez: es el importe pactado sin extensiones. Al corregir
   * duracion o precio hay que rehacerla, o el 60 % esperado de la modelo se
   * quedaria con el importe viejo. Se calcula sobre las horas que no son de
   * extension.
   */
  private async recalcularBaseDelSnapshot(
    manager: EntityManager,
    service: Servicios,
  ): Promise<void> {
    if (service.serviceType === 'grupal') return;
    const [fila] = (await manager.query(
      `SELECT COALESCE(SUM(horas_agregadas), 0)::float AS horas
         FROM extensiones_servicio WHERE servicio_id = $1`,
      [service.id],
    )) as Array<{ horas: number }>;
    const horasBase = Math.max(
      0,
      Number(service.duracionPactadaHoras) - Number(fila?.horas ?? 0),
    );
    service.serviceBaseAmountSnapshot = multiplyMoney(
      service.precioBaseHoraPactado,
      horasBase,
    );
  }

  private async releerFoto(manager: EntityManager, id: string) {
    const fresco = await manager
      .getRepository(Servicios)
      .findOneByOrFail({ id });
    return this.foto(fresco);
  }

  /** Los campos que una correccion puede mover, para el antes y el despues. */
  private foto(service: Servicios) {
    const num = (valor: unknown) =>
      valor === null || valor === undefined ? null : Number(valor);
    const fecha = (valor: Date | null) =>
      valor ? new Date(valor).toISOString() : null;
    return {
      estado: service.estado,
      estadoOperativo: service.operationalState ?? null,
      duracionPactadaHoras: num(service.duracionPactadaHoras),
      precioBaseHoraPactado: num(service.precioBaseHoraPactado),
      metodoPago: service.metodoPago,
      descuentoClientePorcentaje: num(service.descuentoClientePorcentaje),
      customerTransportCharge: num(service.customerTransportCharge),
      horaInicioServicio: fecha(service.horaInicioServicio),
      horaFinServicio: fecha(service.horaFinServicio),
      duracionFinalHoras: num(service.duracionFinalHoras),
      totalBase: num(service.totalBase),
      totalExtras: num(service.totalExtras),
      totalTransporte: num(service.totalTransporte),
      descuentoCliente: num(service.descuentoCliente),
      totalFinal: num(service.totalFinal),
    };
  }

  private fotoDeExtra(extra: ExtrasServicio) {
    return {
      precioCobrado: Number(extra.precioCobrado),
      metodoPago: extra.metodoPago,
      comisionDeLaCasa: Number(extra.companyCommissionSnapshot),
      netoDeLaModelo: Number(extra.employeeNetSnapshot),
    };
  }

  private fotoDeExtension(extension: ExtensionesServicio) {
    return {
      horasAgregadas: Number(extension.horasAgregadas),
      montoAgregado: Number(extension.montoAgregado),
      esperadoDeLaModelo: Number(extension.employeeExpectedSnapshot),
    };
  }

  /**
   * Lo que sigue a una correccion ya confirmada: rehacer lo derivado del
   * dinero y avisar a los paneles. Nada de esto puede deshacer la correccion,
   * asi que un fallo se registra y se devuelve como aviso en vez de lanzarse.
   */
  private async propagar(
    id: string,
    service: Servicios,
    despues: Record<string, unknown>,
  ) {
    let sincronizado = true;
    if (service.estado === 'finalizado') {
      try {
        await this.liquidationSync.syncOfficeRecord(id);
      } catch (error) {
        sincronizado = false;
        this.logger.error(
          `No se pudo rehacer el registro de liquidacion del servicio ${id} tras corregirlo`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
    try {
      const evento = {
        type: 'service_total_updated',
        data: {
          serviceId: id,
          totalFinal: despues.totalFinal,
          totalExtras: despues.totalExtras,
          totalTransporte: despues.totalTransporte,
        },
      };
      this.realtime.emitToBoss(service.jefeId, evento);
      this.realtime.emitToEmployee(service.empleadaId, evento);
    } catch (error) {
      this.logger.warn(
        `No se pudo avisar la correccion del servicio ${id}: ${String(error)}`,
      );
    }
    return { changed: true, serviceId: id, sincronizado, despues };
  }

  private async getWithDependencies(id: string): Promise<Servicios> {
    const service = await this.services.findOne({
      where: { id },
      relations: {
        empleada: { usuario: true },
        viajes: true,
        extrasServicios: true,
        extensionesServicios: true,
      },
    });
    if (!service) throw new NotFoundException('Servicio no encontrado');
    return service;
  }

  private async releaseResources(
    manager: EntityManager,
    employeeIds: string[],
    trips: Viajes[],
  ): Promise<void> {
    const driverIds = [
      ...new Set(
        trips
          .map((trip) => trip.choferId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    for (const driverId of driverIds) {
      const open = await manager.getRepository(Viajes).exists({
        where: {
          choferId: driverId,
          estado: Not(In(['finalizado', 'cancelado', 'rechazado'])),
        },
      });
      if (!open) {
        await manager.query(
          `UPDATE choferes SET disponible = true WHERE id = $1`,
          [driverId],
        );
      }
      this.realtime.emitToDriver(driverId, {
        type: 'trip_cancelled',
        data: {},
      });
    }
    const uniqueEmployeeIds = [
      ...new Set(employeeIds.filter((id): id is string => Boolean(id))),
    ];
    for (const employeeId of uniqueEmployeeIds) {
      const [row] = (await manager.query(
        `SELECT (
            EXISTS (
              SELECT 1 FROM servicios service
               WHERE service.empleada_id = $1
                 AND service.estado IN ('pendiente', 'agendado', 'en_curso')
                 AND service.deleted_at IS NULL
            ) OR EXISTS (
              SELECT 1 FROM service_participants participant
              JOIN servicios service ON service.id = participant.service_id
               WHERE participant.employee_id = $1
                 AND participant.status IN ('reservada', 'pendiente_pago', 'activa')
                 AND service.estado IN ('pendiente', 'agendado', 'en_curso')
                 AND service.deleted_at IS NULL
            )
          ) AS active`,
        [employeeId],
      )) as Array<{ active: boolean }>;
      if (!row?.active) {
        await manager
          .getRepository(Empleadas)
          .update(employeeId, { disponible: true });
      }
    }
  }

  private async afterLifecycleChange(service: Servicios, eventType: string) {
    const event = { type: eventType, data: { serviceId: service.id } };
    this.realtime.emitToBoss(service.jefeId, event);
    this.realtime.emitToEmployee(service.empleadaId, event);
    const userId = service.empleada?.usuarioId;
    if (userId) {
      await this.notifications.notificar(userId, {
        titulo: 'Actualizacion administrativa',
        cuerpo: 'Un servicio requiere tu atencion en la aplicacion.',
        url: '/empleada/historial',
        tag: `admin-service-${service.id}`,
        relatedEntityId: service.id,
        dedupeKey: `${eventType}:${service.id}`,
      });
    }
  }

  private async countDependencies(manager: EntityManager, serviceId: string) {
    const rows = (await manager.query(
      `SELECT
        (SELECT COUNT(*)::int FROM viajes WHERE servicio_id = $1) AS trips,
        (SELECT COUNT(*)::int FROM extras_servicio WHERE servicio_id = $1) AS extras,
        (SELECT COUNT(*)::int FROM extensiones_servicio WHERE servicio_id = $1) AS extensions,
        (SELECT COUNT(*)::int FROM interaction_ratings WHERE service_id = $1) AS ratings,
        (SELECT COUNT(*)::int FROM liquidation_records WHERE service_id = $1) AS liquidations,
        (SELECT COUNT(*)::int FROM employee_cash_obligations WHERE service_id = $1) AS cash_obligations`,
      [serviceId],
    )) as Array<Record<string, number>>;
    return rows[0] ?? {};
  }

  private async saveAudit(
    manager: EntityManager,
    service: Servicios,
    actor: Usuarios,
    input: {
      action: ServiceAdminAudit['action'];
      reason: string;
      previous: ServiceStateSnapshot;
      dependencies: Record<string, unknown>;
      result: Record<string, unknown>;
      /** Las correcciones guardan aqui el antes completo en vez del resumen. */
      financialSnapshot?: Record<string, unknown>;
    },
  ) {
    await manager.getRepository(ServiceAdminAudit).save(
      manager.getRepository(ServiceAdminAudit).create({
        serviceId: service.id,
        action: input.action,
        actorId: actor.id,
        actorRole: actor.rol,
        reason: input.reason.trim(),
        previousState: input.previous.status,
        previousOperationalState: input.previous.operationalState,
        financialSnapshot: input.financialSnapshot ?? {
          serviceBaseAmount: Number(service.serviceBaseAmountSnapshot),
          employeePercentage: Number(service.employeePercentageSnapshot),
          totalBase: Number(service.totalBase),
          totalExtras: Number(service.totalExtras),
          totalTransport: Number(
            service.customerTransportCharge ?? service.totalTransporte,
          ),
          totalFinal: Number(service.totalFinal),
        },
        affectedDependencies: input.dependencies,
        result: input.result,
      }),
    );
  }

  private stateOf(service: Servicios): ServiceStateSnapshot {
    return {
      status: service.estado,
      operationalState: service.operationalState ?? null,
    };
  }

  private assertAdmin(actor: Usuarios): void {
    if (actor.rol !== 'admin')
      throw new ForbiddenException(
        'Solo administracion puede realizar esta accion',
      );
  }
}

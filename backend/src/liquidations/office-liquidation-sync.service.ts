import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { Servicios } from '../services/entities/service.entity';
import { LiquidationRecord } from './entities/liquidation-record.entity';
import { EmployeeCashObligation } from '../transport-operations/entities/employee-cash-obligation.entity';
import { fromCents, sumMoney, toCents } from '../common/money';
import { asentar } from './asiento';
import { CAMPOS_DE_DIFERENCIA, calcularAjuste, lugarDeAjuste } from './ajustes';
import { primerMomentoAbierto, semanaCerrada } from './semana-abierta';

/** Marca de los ajustes que devuelven a la empleada efectivo entregado de mas. */
export const LUGAR_DEVOLUCION_DE_EFECTIVO =
  'Devolucion de efectivo cobrado de mas';

@Injectable()
export class OfficeLiquidationSyncService {
  private readonly logger = new Logger(OfficeLiquidationSyncService.name);

  constructor(
    @InjectRepository(Servicios)
    private readonly services: Repository<Servicios>,
    @InjectRepository(LiquidationRecord)
    private readonly records: Repository<LiquidationRecord>,
    @InjectRepository(EmployeeCashObligation)
    private readonly cashObligations: Repository<EmployeeCashObligation>,
  ) {}

  /**
   * Fecha con la que un servicio entra al corte semanal de la empleada.
   *
   * Si el servicio termino en una semana cuyo corte ya esta confirmado, no se
   * reescribe esa semana: cuenta en la primera semana siguiente que siga abierta
   * (su lunes a medianoche, en hora de Mexico). Un registro que ya vive en una
   * semana confirmada conserva su fecha.
   */
  private async fechaDeCorteAbierto(
    employeeId: string,
    termino: Date,
    actual: Date | null,
  ): Promise<Date> {
    const manager = this.records.manager;
    if (
      actual &&
      (await semanaCerrada(manager, employeeId, new Date(actual)))
    ) {
      return new Date(actual);
    }
    return primerMomentoAbierto(manager, employeeId, termino);
  }

  /**
   * Registro de corte de un servicio cancelado.
   *
   * `syncOfficeRecord` solo corre con el servicio finalizado, asi que el Uber
   * que ya se habia pedido cuando se cancelo no llegaba a ningun corte: la
   * empresa lo pagaba y en los numeros no aparecia. El calculador ya sabia que
   * hacer con esto —un registro con `cancelled` conserva el transporte pero
   * ignora venta y comision— pero nadie escribia nunca ese registro.
   *
   * Que el cliente pague o no ese traslado no es una regla fija: si cancelo
   * tarde y el carro ya iba en camino se le cobra, y si fue un error de la
   * oficina no. Por eso el cobro sale de lo que se marco viaje por viaje al
   * cerrar el costo, y no de una politica general.
   */
  async syncCancelledRecord(
    serviceId: string,
  ): Promise<LiquidationRecord | null> {
    const service = await this.services.findOne({
      where: { id: serviceId },
      relations: { jefe: true, viajes: true },
    });

    if (!service || service.estado !== 'cancelado') {
      return null;
    }
    if (!service.empleadaId || !service.jefeId || !service.jefe) {
      return null;
    }
    if (service.jefe.rol !== 'admin' && service.jefe.rol !== 'jefe') {
      return null;
    }

    // Solo cuenta el transporte con costo ya cerrado: un Uber pendiente de
    // confirmar entraria como cero y falsearia el corte de la semana.
    const cerrados = (service.viajes ?? []).filter((trip) =>
      trip.proveedorTransporte === 'uber'
        ? Boolean(trip.fareConfirmedAt)
        : true,
    );
    const costoDe = (trip: (typeof cerrados)[number]) =>
      trip.proveedorTransporte === 'uber'
        ? Number(trip.tarifa || 0)
        : Number(trip.driverPayout || 0);

    const transportCost = sumMoney(cerrados.map(costoDe));

    // Lo que se le recupera al cliente de esos traslados. La oficina lo decide
    // viaje por viaje al cerrar el costo; lo que no se cobra lo absorbe la casa.
    const customerCharge = sumMoney(
      cerrados.filter((trip) => trip.costoCobradoAlCliente).map(costoDe),
    );

    const existing = await this.records.findOne({
      where: { serviceId: service.id, employeeId: service.empleadaId },
    });

    // Sin costo y sin registro previo no hay nada que anotar: un corte lleno de
    // cancelaciones en cero solo estorba.
    if (transportCost === 0 && !existing) {
      return null;
    }

    const value: Partial<LiquidationRecord> = {
      serviceId: service.id,
      employeeId: service.empleadaId,
      registeredByUserId: service.jefeId,
      sourceRole: service.jefe.rol,
      occurredAt: service.canceladoAt ?? service.createdAt,
      cancelled: true,
      serviceTotal: 0,
      paymentMethod: service.metodoPago,
      cashAmount: 0,
      cardAmounts: [],
      companyPercentage: 40,
      extraAmount: 0,
      companyTransportExpense: transportCost,
      customerTransportCharge: customerCharge,
      employeeUberReimbursement: 0,
      employeeCashDue: 0,
      electronicExtraAmount: 0,
      cardExtraAmount: 0,
      transportExcess: 0,
      promotion: false,
      membershipAmount: 0,
      place: null,
      hasOutboundDriver: false,
      hasReturnDriver: false,
      isFine: false,
      fineAmount: 0,
      updatedAt: new Date(),
    };

    return this.records.save(
      existing
        ? this.records.merge(existing, value)
        : this.records.create(value),
    );
  }

  async syncOfficeRecord(serviceId: string): Promise<LiquidationRecord | null> {
    const service = await this.services.findOne({
      where: { id: serviceId },
      relations: {
        jefe: true,
        viajes: true,
        extrasServicios: true,
        participantes: true,
      },
    });

    if (!service) {
      this.logger.warn(`No se sincronizó el servicio inexistente ${serviceId}`);
      return null;
    }
    if (service.estado !== 'finalizado' || !service.horaFinServicio) {
      return null;
    }
    if (!service.empleadaId || !service.jefeId || !service.jefe) {
      this.logger.warn(`El servicio ${serviceId} no tiene empleada o jefe`);
      return null;
    }
    if (service.jefe.rol !== 'admin' && service.jefe.rol !== 'jefe') {
      this.logger.warn(
        `El responsable del servicio ${serviceId} no puede registrar cortes`,
      );
      return null;
    }

    const electronic =
      service.metodoPago === 'tarjeta' ||
      service.metodoPago === 'transferencia';
    const outboundDriver = service.viajes?.some(
      (trip) => trip.tipo === 'ida' && trip.proveedorTransporte === 'interno',
    );
    const returnDriver = service.viajes?.some(
      (trip) =>
        trip.tipo === 'regreso' && trip.proveedorTransporte === 'interno',
    );
    const uberCost = sumMoney(
      (service.viajes ?? [])
        .filter(
          (trip) =>
            trip.proveedorTransporte === 'uber' &&
            !['cancelado', 'rechazado'].includes(trip.estado) &&
            Boolean(trip.fareConfirmedAt),
        )
        .map((trip) => trip.tarifa),
    );
    const customerCharge = Number(
      service.customerTransportCharge ?? service.totalTransporte ?? 0,
    );
    const employeeUberReimbursement = electronic ? uberCost : 0;
    const employeeCashDue =
      service.metodoPago === 'efectivo'
        ? fromCents(
            Math.max(0, toCents(service.totalFinal) - toCents(uberCost)),
          )
        : 0;
    const participantRows =
      service.serviceType === 'grupal' && service.participantes?.length
        ? service.participantes.filter(
            (participant) => participant.status !== 'cancelada',
          )
        : [
            {
              id: null,
              employeeId: service.empleadaId,
              role: 'responsable',
              confirmedSubtotal: Number(service.totalBase),
            },
          ];
    const values = participantRows.map((participant) => {
      const responsible = participant.role === 'responsable';
      const participantExtras =
        service.serviceType === 'grupal'
          ? (service.extrasServicios ?? []).filter(
              (extra) => extra.participantId === participant.id,
            )
          : (service.extrasServicios ?? []);
      const extraAmount =
        service.serviceType === 'grupal'
          ? sumMoney(participantExtras.map((extra) => extra.precioCobrado))
          : Number(service.totalExtras);
      const electronicParticipantExtras = sumMoney(
        participantExtras
          .filter((extra) => extra.metodoPago !== 'efectivo')
          .map((extra) => extra.precioCobrado),
      );
      // Aparte de lo electronico: solo la tarjeta paga comision en el corte.
      const cardParticipantExtras = sumMoney(
        participantExtras
          .filter((extra) => extra.metodoPago === 'tarjeta')
          .map((extra) => extra.precioCobrado),
      );
      const cardExtraItems = participantExtras
        .filter((extra) => extra.metodoPago === 'tarjeta')
        .map((extra) => ({
          amount: Number(extra.precioCobrado),
          companyCommission: Number(extra.companyCommissionSnapshot),
          employeeNet: Number(extra.employeeNetSnapshot),
          snapshotStatus: extra.financialSnapshotStatus,
        }));
      const base = Number(participant.confirmedSubtotal);
      return {
        serviceId: service.id,
        employeeId: participant.employeeId,
        registeredByUserId: service.jefeId,
        sourceRole: service.jefe.rol as 'admin' | 'jefe',
        occurredAt: service.horaFinServicio!,
        serviceTotal: base,
        paymentMethod: service.metodoPago,
        cashAmount: service.metodoPago === 'efectivo' ? base : 0,
        cardAmounts: electronic ? [base] : [],
        companyPercentage: 40,
        extraAmount,
        companyTransportExpense: 0,
        customerTransportCharge: responsible ? customerCharge : 0,
        employeeUberReimbursement: responsible ? employeeUberReimbursement : 0,
        employeeCashDue: responsible ? employeeCashDue : 0,
        electronicExtraAmount: electronicParticipantExtras,
        cardExtraAmount: cardParticipantExtras,
        cardExtraItems,
        historicalServiceId: service.id,
        excludedFromCut: false,
        transportExcess: 0,
        promotion: false,
        membershipAmount: 0,
        place: null,
        hasOutboundDriver: responsible && outboundDriver,
        hasReturnDriver: responsible && returnDriver,
        cancelled: false,
        isFine: false,
        fineAmount: 0,
        updatedAt: new Date(),
      } satisfies Partial<LiquidationRecord>;
    });

    for (const value of values) {
      const existingRecord = await this.records.findOne({
        where: {
          serviceId: value.serviceId,
          employeeId: value.employeeId,
        },
      });
      // El porcentaje que el admin fijo a mano gana al 40 por defecto.
      value.companyPercentage =
        existingRecord?.companyPercentageOverride ?? value.companyPercentage;

      /*
       * Una semana ya liquidada no se reescribe: el registro se queda como se
       * pago y la diferencia entra como un ajuste en la primera semana abierta.
       */
      if (
        existingRecord &&
        (await semanaCerrada(
          this.records.manager,
          existingRecord.employeeId,
          new Date(existingRecord.occurredAt),
        ))
      ) {
        await this.ajustarRegistroCerrado(existingRecord, value, service);
        continue;
      }

      value.occurredAt = await this.fechaDeCorteAbierto(
        value.employeeId!,
        value.occurredAt as Date,
        existingRecord?.occurredAt ?? null,
      );
      const guardado = await this.records.save(
        existingRecord
          ? this.records.merge(existingRecord, value)
          : this.records.create(value),
      );
      if (existingRecord)
        await this.reabsorberAjustesLigados(guardado, service);
    }
    await this.sincronizarEfectivo(service, employeeCashDue, uberCost);
    return this.records.findOneOrFail({
      where: { serviceId: service.id, employeeId: service.empleadaId },
    });
  }

  /**
   * Neutraliza los ajustes que quedaron ligados a un registro cuya semana ya
   * volvio a estar abierta.
   *
   * Un ajuste ligado nace porque la semana del registro estaba liquidada y el
   * registro base se quedo como se pago. Si el admin deshace esa semana, la
   * sincronizacion reescribe el base con el valor completo del servicio y el
   * ajuste, que sigue vivo en otra semana, contaria la misma diferencia por
   * segunda vez. No se borra: puede estar ya pagado y el asiento tiene que
   * seguir contando que paso. Se anota su inverso, con lo que el base mas sus
   * ajustes suman exactamente lo que vale el servicio, y repetirlo no apila
   * nada porque la segunda vez el neto ya es cero.
   */
  private async reabsorberAjustesLigados(
    base: LiquidationRecord,
    service: Servicios,
  ): Promise<void> {
    await this.records.manager.transaction(async (manager) => {
      await manager.query(
        `SELECT 1 FROM liquidation_records WHERE id = $1 FOR UPDATE`,
        [base.id],
      );
      const repositorio = manager.getRepository(LiquidationRecord);
      const previos = await repositorio.find({
        where: { adjustsRecordId: base.id },
      });
      if (previos.length === 0) return;

      const netoDinero = previos.reduce(
        (suma, ajuste) => suma + toCents(ajuste.adjustmentAmount),
        0,
      );
      const inversas = {} as Record<
        (typeof CAMPOS_DE_DIFERENCIA)[number],
        number
      >;
      let hayNeto = netoDinero !== 0;
      for (const campo of CAMPOS_DE_DIFERENCIA) {
        const neto = previos.reduce(
          (suma, ajuste) => suma + toCents(ajuste[campo]),
          0,
        );
        inversas[campo] = fromCents(-neto);
        if (neto !== 0) hayNeto = true;
      }
      if (!hayNeto) return;

      const motivo =
        'Ajuste automatico: la semana liquidada se deshizo y el registro ya recoge esa diferencia';
      const creado = await repositorio.save(
        repositorio.create({
          employeeId: base.employeeId,
          registeredByUserId: service.jefeId!,
          sourceRole: service.jefe.rol as 'admin' | 'jefe',
          occurredAt: await primerMomentoAbierto(
            manager,
            base.employeeId,
            new Date(),
          ),
          paymentMethod: base.paymentMethod,
          companyPercentage: base.companyPercentage,
          cardAmounts: [],
          historicalServiceId: base.historicalServiceId ?? base.serviceId,
          adjustsRecordId: base.id,
          adjustmentAmount: fromCents(-netoDinero),
          place: lugarDeAjuste(motivo),
          ...inversas,
        }),
      );
      await asentar(manager, {
        entityType: 'adjustment',
        entityId: creado.id,
        action: 'created',
        actorUserId: service.jefeId!,
        antes: null,
        despues: creado,
        motivo,
      });
    });
  }

  /**
   * Anota como ajuste la diferencia entre lo que ya pago una semana cerrada y
   * lo que el servicio vale ahora.
   *
   * Corre bajo bloqueo del registro base: dos resincronizaciones seguidas
   * calcularian la misma diferencia y apilarian dos ajustes iguales. Con el
   * bloqueo la segunda ya ve el primero y encuentra la diferencia en cero.
   */
  private async ajustarRegistroCerrado(
    base: LiquidationRecord,
    value: Partial<LiquidationRecord>,
    service: Servicios,
  ): Promise<void> {
    await this.records.manager.transaction(async (manager) => {
      await manager.query(
        `SELECT 1 FROM liquidation_records WHERE id = $1 FOR UPDATE`,
        [base.id],
      );
      const repositorio = manager.getRepository(LiquidationRecord);
      const previos = await repositorio.find({
        where: { adjustsRecordId: base.id },
      });
      const objetivo = {
        ...base,
        ...value,
        occurredAt: base.occurredAt,
      } as LiquidationRecord;
      const ajuste = calcularAjuste(base, previos, objetivo);
      if (!ajuste) return;

      const motivo =
        'Ajuste automatico: el servicio cambio despues de liquidar la semana';
      const creado = await repositorio.save(
        repositorio.create({
          employeeId: base.employeeId,
          registeredByUserId: service.jefeId!,
          sourceRole: service.jefe.rol as 'admin' | 'jefe',
          occurredAt: await primerMomentoAbierto(
            manager,
            base.employeeId,
            new Date(),
          ),
          paymentMethod: base.paymentMethod,
          companyPercentage: base.companyPercentage,
          cardAmounts: [],
          historicalServiceId: base.historicalServiceId ?? base.serviceId,
          adjustsRecordId: base.id,
          adjustmentAmount: ajuste.adjustmentAmount,
          place: lugarDeAjuste(motivo),
          ...ajuste.diferencias,
        }),
      );
      await asentar(manager, {
        entityType: 'adjustment',
        entityId: creado.id,
        action: 'created',
        actorUserId: service.jefeId!,
        antes: null,
        despues: creado,
        motivo,
      });
    });
  }

  /**
   * Mantiene la obligacion de efectivo coherente con el servicio.
   *
   * - Efectivo: crea o actualiza la obligacion. Si ya estaba pagada y el importe
   *   sube, la obligacion se reabre por la diferencia; si baja, el sobrante
   *   entregado vuelve a la empleada como ajuste a su favor.
   * - Dejo de ser efectivo: la obligacion deja de contar y lo que ya habia
   *   entregado se le devuelve como ajuste a su favor.
   */
  private async sincronizarEfectivo(
    service: Servicios,
    employeeCashDue: number,
    uberCost: number,
  ): Promise<void> {
    const existing = await this.cashObligations.findOneBy({
      serviceId: service.id,
    });
    const esEfectivo = service.metodoPago === 'efectivo';

    if (!esEfectivo) {
      if (!existing) return;
      if (!existing.administrativelyExcluded) {
        existing.administrativelyExcluded = true;
        existing.updatedAt = new Date();
        await this.cashObligations.save(existing);
      }
      if (toCents(existing.paidAmount) > 0) {
        await this.devolverEfectivo(service, existing.paidAmount, 0);
      }
      return;
    }

    const paidAmount = Number(existing?.paidAmount ?? 0);
    const returnTrip = service.viajes?.find((trip) => trip.tipo === 'regreso');
    const pendingUber = service.viajes?.find(
      (trip) =>
        trip.proveedorTransporte === 'uber' &&
        !['cancelado', 'rechazado'].includes(trip.estado) &&
        (trip.estado !== 'finalizado' || !trip.fareConfirmedAt),
    );
    const ready = Boolean(returnTrip) && !pendingUber;
    const pendingReason = !returnTrip
      ? 'Falta definir el viaje de regreso'
      : pendingUber
        ? `Falta confirmar el Uber de ${pendingUber.tipo}`
        : null;
    const obligationStatus =
      toCents(paidAmount) >= toCents(employeeCashDue) ? 'paid' : 'pending';
    // Volvio a efectivo una obligacion que se dio de baja por cambio de metodo.
    const reactivar =
      Boolean(existing?.administrativelyExcluded) &&
      !service.deletedAt &&
      !service.administrativeVoidAt;
    await this.cashObligations.upsert(
      {
        serviceId: service.id,
        employeeId: service.empleadaId!,
        amount: employeeCashDue,
        paidAmount,
        status: obligationStatus,
        calculationStatus:
          obligationStatus === 'paid'
            ? 'paid'
            : ready
              ? 'ready'
              : 'provisional',
        pendingReason,
        customerTotal: Number(service.totalFinal),
        uberDeduction: uberCost,
        serviceDate: service.horaFinServicio!,
        ...(reactivar ? { administrativelyExcluded: false } : {}),
        updatedAt: new Date(),
      },
      ['serviceId'],
    );
    if (existing && paidAmount > 0) {
      await this.devolverEfectivo(
        service,
        paidAmount,
        existing.administrativelyExcluded && !reactivar ? 0 : employeeCashDue,
      );
    }
  }

  /**
   * Devuelve a la empleada el efectivo entregado por encima de lo que debe.
   *
   * El importe ya devuelto se lee de los ajustes de esta misma marca, asi que
   * el calculo es idempotente y, si el servicio vuelve a subir, el siguiente
   * pase anota la devolucion en sentido contrario.
   */
  private async devolverEfectivo(
    service: Servicios,
    pagado: number,
    debido: number,
  ): Promise<void> {
    const sobrepago = Math.max(0, toCents(pagado) - toCents(debido));
    const manager: EntityManager = this.records.manager;
    const [{ total }] = (await manager.query(
      `SELECT COALESCE(SUM(adjustment_amount), 0) AS total
         FROM liquidation_records
        WHERE historical_service_id = $1 AND adjusts_record_id IS NULL
          AND place = $2`,
      [service.id, LUGAR_DEVOLUCION_DE_EFECTIVO],
    )) as Array<{ total: string }>;
    const pendiente = sobrepago - toCents(total);
    if (pendiente === 0) return;

    await manager.transaction(async (transaccion) => {
      const repositorio = transaccion.getRepository(LiquidationRecord);
      const creado = await repositorio.save(
        repositorio.create({
          employeeId: service.empleadaId!,
          registeredByUserId: service.jefeId!,
          sourceRole: service.jefe.rol as 'admin' | 'jefe',
          occurredAt: await primerMomentoAbierto(
            transaccion,
            service.empleadaId!,
            new Date(),
          ),
          serviceTotal: 0,
          paymentMethod: 'efectivo',
          companyPercentage: 40,
          cardAmounts: [],
          historicalServiceId: service.id,
          adjustmentAmount: fromCents(pendiente),
          place: LUGAR_DEVOLUCION_DE_EFECTIVO,
        }),
      );
      await asentar(transaccion, {
        entityType: 'adjustment',
        entityId: creado.id,
        action: 'created',
        actorUserId: service.jefeId!,
        antes: null,
        despues: creado,
        motivo:
          'Ajuste automatico: el efectivo entregado no coincide con lo que el servicio debe',
      });
    });
  }
}

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  EntityManager,
  In,
  IsNull,
  LessThanOrEqual,
  Repository,
} from 'typeorm';
import { Usuarios } from '../users/entities/user.entity';
import { CreateLiquidationRecordDto } from './dto/create-liquidation-record.dto';
import {
  CreateDebtDto,
  CreateDebtPaymentDto,
  UpdateDebtDto,
} from './dto/debt.dto';
import { CreateAdjustmentDto } from './dto/adjustment.dto';
import {
  ConfirmWeeklySettlementDto,
  LiquidationPeriodQueryDto,
} from './dto/liquidation-query.dto';
import { UpdateLiquidationRecordDto } from './dto/update-liquidation-record.dto';
import { LiquidationAudit } from './entities/liquidation-audit.entity';
import { LiquidationDebt } from './entities/liquidation-debt.entity';
import { LiquidationPayment } from './entities/liquidation-payment.entity';
import { LiquidationRecord } from './entities/liquidation-record.entity';
import {
  buildCutReport,
  registrosDeOficina,
  calculateOfficialCut,
  DEFAULT_CARD_EXTRA_COMMISSION,
  esAjuste,
  type CardExtraCommissionPolicy,
} from './liquidation-calculator';
import { efectivoPorEntregar } from './cuenta-de-dinero';
import { LiquidationSetting } from './entities/liquidation-setting.entity';
import { UpdateLiquidationSettingsDto } from './dto/liquidation-settings.dto';
import { EmployeeCashObligation } from '../transport-operations/entities/employee-cash-obligation.entity';
import {
  EmployeeCashPayment,
  EmployeeCashPaymentAllocation,
} from '../transport-operations/entities/employee-cash-payment.entity';
import { EmployeeWeeklySettlement } from './entities/employee-weekly-settlement.entity';
import { LiquidationsRepository } from './liquidations.repository';
import { fromCents, toCents } from '../common/money';
import { deudaVivaPorEmpleada } from './debt-balance';
import { fechaDelNegocio } from '../common/locale';
import {
  esAuditor,
  recortarReporteParaAuditor,
  veTodoElDinero,
} from './alcance';
import { SettlementsService } from '../transport-operations/settlements.service';
import { asentar } from './asiento';
import { calcularAjuste, lugarDeAjuste, registroEfectivo } from './ajustes';
import { primerMomentoAbierto, semanaCerrada } from './semana-abierta';

@Injectable()
export class LiquidationsService {
  constructor(
    private readonly repository: LiquidationsRepository,
    private readonly dataSource: DataSource,
    @InjectRepository(LiquidationDebt)
    private readonly debts: Repository<LiquidationDebt>,
    @InjectRepository(EmployeeCashObligation)
    private readonly cashObligations: Repository<EmployeeCashObligation>,
    @InjectRepository(EmployeeWeeklySettlement)
    private readonly weeklySettlements: Repository<EmployeeWeeklySettlement>,
    @InjectRepository(LiquidationSetting)
    private readonly settings: Repository<LiquidationSetting>,
    private readonly settlements: SettlementsService,
  ) {}

  /**
   * Politica vigente de comision sobre extras con tarjeta.
   *
   * Si la fila no existe todavia --una base migrada a medias, o un entorno de
   * pruebas-- se devuelven los valores por defecto en vez de fallar: un corte
   * tiene que poder calcularse siempre.
   */
  async getSettings(): Promise<LiquidationSetting> {
    const existing = await this.settings.findOneBy({ id: 1 });
    if (existing) {
      return this.settings.merge(existing, {
        cardExtraCommissionPercentage: DEFAULT_CARD_EXTRA_COMMISSION.percentage,
        cardExtraCommissionThreshold: DEFAULT_CARD_EXTRA_COMMISSION.threshold,
      });
    }

    return this.settings.create({
      id: 1,
      cardExtraCommissionPercentage: DEFAULT_CARD_EXTRA_COMMISSION.percentage,
      cardExtraCommissionThreshold: DEFAULT_CARD_EXTRA_COMMISSION.threshold,
      updatedByUserId: null,
      updatedAt: new Date(),
    });
  }

  private commissionPolicy(): CardExtraCommissionPolicy {
    return DEFAULT_CARD_EXTRA_COMMISSION;
  }

  /** Conserva el contrato anterior, pero la regla financiera ya no es editable. */
  async updateSettings(dto: UpdateLiquidationSettingsDto, actor: Usuarios) {
    if (actor.rol !== 'admin') {
      throw new ForbiddenException(
        'Solo un administrador puede cambiar los parámetros del corte',
      );
    }

    if (
      (dto.cardExtraCommissionPercentage !== undefined &&
        dto.cardExtraCommissionPercentage !==
          DEFAULT_CARD_EXTRA_COMMISSION.percentage) ||
      (dto.cardExtraCommissionThreshold !== undefined &&
        dto.cardExtraCommissionThreshold !==
          DEFAULT_CARD_EXTRA_COMMISSION.threshold)
    ) {
      throw new BadRequestException(
        'La regla de extras es fija: 15% desde $1,000 por cada extra con tarjeta',
      );
    }

    const current = await this.getSettings();
    const updated = await this.settings.save(
      this.settings.merge(current, {
        id: 1,
        cardExtraCommissionPercentage: DEFAULT_CARD_EXTRA_COMMISSION.percentage,
        cardExtraCommissionThreshold: DEFAULT_CARD_EXTRA_COMMISSION.threshold,
        updatedByUserId: actor.id,
        updatedAt: new Date(),
      }),
    );

    return updated;
  }

  private validatePeriod(query: LiquidationPeriodQueryDto) {
    if (query.startDate >= query.endDate) {
      throw new BadRequestException('startDate debe ser anterior a endDate');
    }
    const days =
      (query.endDate.getTime() - query.startDate.getTime()) / 86_400_000;
    if (days > 366) {
      throw new BadRequestException(
        'El periodo máximo permitido es de 366 días',
      );
    }
  }

  /**
   * `escritura` cierra al auditor: ve a todas, pero cualquier mutacion del
   * servicio lo rechaza aunque una ruta futura lo dejara llegar hasta aqui.
   */
  private async assertEmployeeAccess(
    employeeId: string,
    actor: Usuarios,
    escritura = false,
  ) {
    if (escritura && esAuditor(actor)) {
      throw new ForbiddenException('El perfil de auditor es de solo lectura');
    }
    const employee = await this.repository.findEmployee(employeeId);
    if (!employee) throw new NotFoundException('Empleada no encontrada');

    const allowed =
      veTodoElDinero(actor) ||
      (actor.rol === 'jefe' &&
        [employee.jefeId, employee.jefeSecundarioId].includes(actor.id)) ||
      (actor.rol === 'empleada' && employee.usuarioId === actor.id);
    if (!allowed) {
      throw new ForbiddenException('No tienes acceso a esta empleada');
    }
    return employee;
  }

  async getRecords(query: LiquidationPeriodQueryDto, actor: Usuarios) {
    this.validatePeriod(query);
    if (query.employeeId)
      await this.assertEmployeeAccess(query.employeeId, actor);
    const records = await this.repository.findRecords(
      query.startDate,
      query.endDate,
      query.employeeId,
    );
    return records.filter(
      (record) =>
        veTodoElDinero(actor) ||
        (actor.rol === 'jefe' &&
          [record.employee.jefeId, record.employee.jefeSecundarioId].includes(
            actor.id,
          )),
    );
  }

  async getActiveEmployees(query: LiquidationPeriodQueryDto, actor: Usuarios) {
    const records = await this.getRecords(query, actor);
    const unique = new Map<string, LiquidationRecord>();
    for (const record of records) unique.set(record.employeeId, record);
    return [...unique.values()].map(({ employee }) => ({
      id: employee.id,
      userId: employee.usuarioId,
      name: employee.nombreArtistico,
      active: employee.usuario.activo,
      bosses: [employee.jefe, employee.jefeSecundario]
        .filter((boss): boss is Usuarios => boss !== null)
        .map((boss) => ({ id: boss.id, name: boss.nombre ?? boss.email })),
    }));
  }

  async getReport(query: LiquidationPeriodQueryDto, actor: Usuarios) {
    if (!query.employeeId) {
      throw new BadRequestException(
        'employeeId es obligatorio para el reporte',
      );
    }
    const employee = await this.assertEmployeeAccess(query.employeeId, actor);
    const records = await this.getRecords(query, actor);
    const commission = this.commissionPolicy();
    const report = buildCutReport(records, commission);
    const weekStart = fechaDelNegocio(query.startDate);
    const existing = await this.weeklySettlements.findOneBy({
      employeeId: employee.id,
      weekStart,
    });
    const obligations = await this.cashObligations.find({
      where: {
        employeeId: employee.id,
        status: 'pending',
        calculationStatus: 'ready',
        administrativelyExcluded: false,
        serviceDate: LessThanOrEqual(query.endDate),
      },
    });
    // En centavos enteros: restar y sumar `numeric` convertido a `Number` arrastra
    // error de coma flotante y dejaba obligaciones con un centavo de mas o de menos.
    const cashOutstanding = fromCents(
      obligations.reduce(
        (sum, item) =>
          sum + Math.max(0, toCents(item.amount) - toCents(item.paidAmount)),
        0,
      ),
    );
    const grossEmployeePay = existing
      ? Number(existing.grossEmployeePay)
      : report.finalCut.employeeGrossPay;
    const cashOffset = existing
      ? Number(existing.cashOffset)
      : Math.min(grossEmployeePay, cashOutstanding);
    const netEmployeePay = existing
      ? Number(existing.netEmployeePay)
      : grossEmployeePay - cashOffset;
    report.finalCut = {
      ...report.finalCut,
      result: -netEmployeePay,
      direction: netEmployeePay > 0 ? 'company_owes_employee' : 'settled',
    };
    return {
      employee: { id: employee.id, name: employee.nombreArtistico },
      period: { startDate: query.startDate, endDate: query.endDate },
      // Los registros traen la cuenta completa de la empleada: para el
      // auditor se recortan a nombres (ver `alcance.ts`).
      ...(esAuditor(actor) ? recortarReporteParaAuditor(report) : report),
      // Viaja con el reporte para que la pantalla pueda explicar de donde sale
      // "Extras calculados" y dejar editar la regla ahi mismo.
      commissionSettings: {
        cardExtraCommissionPercentage: commission.percentage,
        cardExtraCommissionThreshold: commission.threshold,
      },
      weeklySettlement: {
        status: existing ? 'confirmed' : 'preview',
        grossEmployeePay,
        cashOutstanding,
        cashOffset,
        netEmployeePay,
        // Lo que se descontó de la paga para su deuda con la empresa.
        debtOffset: existing ? Number(existing.debtOffset) : 0,
        debtPercentage: existing?.debtPercentage ?? 0,
        // Liquidada, el efectivo exigible vivo ya es lo que quedo tras compensar:
        // el `remaining_cash_debt` guardado no baja si despues entrega en mano.
        remainingCashDebt: efectivoPorEntregar({
          confirmada: Boolean(existing),
          exigibleVivo: cashOutstanding,
          compensado: cashOffset,
        }),
        confirmedAt: existing?.confirmedAt ?? null,
      },
    };
  }

  /**
   * Corte semanal de todas las empleadas con actividad en el periodo.
   *
   * getReport resuelve una empleada por peticion, asi que la tabla del corte
   * habria necesitado una llamada por empleada. Aqui se leen los registros del
   * periodo una sola vez y se agrupan; el alcance por rol lo aplica getRecords.
   */
  async getWeeklySummary(query: LiquidationPeriodQueryDto, actor: Usuarios) {
    this.validatePeriod(query);

    // Solo los registros de oficina: son los que se pagan (ver `calculateOfficialCut`).
    const records = registrosDeOficina(
      await this.getRecords({ ...query, employeeId: undefined }, actor),
    );
    if (!records.length) return [];

    const weekStart = fechaDelNegocio(query.startDate);
    const employeeIds = [
      ...new Set(records.map((record) => record.employeeId)),
    ];

    const [settlements, obligations] = await Promise.all([
      this.weeklySettlements.find({
        where: { employeeId: In(employeeIds), weekStart },
      }),
      this.cashObligations.find({
        where: {
          employeeId: In(employeeIds),
          status: 'pending',
          calculationStatus: 'ready',
          administrativelyExcluded: false,
          serviceDate: LessThanOrEqual(query.endDate),
        },
      }),
    ]);

    const settlementByEmployee = new Map(
      settlements.map((item) => [item.employeeId, item]),
    );
    const cashByEmployee = new Map<string, number>();
    for (const item of obligations) {
      const pending = Math.max(
        0,
        toCents(item.amount) - toCents(item.paidAmount),
      );
      cashByEmployee.set(
        item.employeeId,
        (cashByEmployee.get(item.employeeId) ?? 0) + pending,
      );
    }

    const recordsByEmployee = new Map<string, typeof records>();
    for (const record of records) {
      const bucket = recordsByEmployee.get(record.employeeId) ?? [];
      bucket.push(record);
      recordsByEmployee.set(record.employeeId, bucket);
    }

    const commission = this.commissionPolicy();

    return [...recordsByEmployee.entries()]
      .map(([employeeId, employeeRecords]) => {
        const cut = calculateOfficialCut(employeeRecords, commission);
        const existing = settlementByEmployee.get(employeeId);
        const cashOutstanding = fromCents(cashByEmployee.get(employeeId) ?? 0);

        const grossEmployeePay = existing
          ? Number(existing.grossEmployeePay)
          : cut.employeeGrossPay;
        const cashOffset = existing
          ? Number(existing.cashOffset)
          : fromCents(
              Math.min(toCents(grossEmployeePay), toCents(cashOutstanding)),
            );
        const netEmployeePay = existing
          ? Number(existing.netEmployeePay)
          : fromCents(toCents(grossEmployeePay) - toCents(cashOffset));

        const employee = employeeRecords[0]?.employee;

        return {
          employeeId,
          employeeName: employee?.nombreArtistico ?? 'Empleada',
          servicesCount: cut.count,
          salesTotal: cut.salesTotal,
          companyCommission: cut.companyCommission,
          finesTotal: cut.finesTotal,
          grossEmployeePay,
          cashOutstanding,
          cashOffset,
          netEmployeePay,
          remainingCashDebt: efectivoPorEntregar({
            confirmada: Boolean(existing),
            exigibleVivo: cashOutstanding,
            compensado: cashOffset,
          }),
          status: existing ? ('confirmed' as const) : ('preview' as const),
          confirmedAt: existing?.confirmedAt ?? null,
        };
      })
      .sort((a, b) => b.netEmployeePay - a.netEmployeePay);
  }

  async confirmWeeklySettlement(
    query: ConfirmWeeklySettlementDto,
    actor: Usuarios,
  ) {
    const porcentajeADeuda = query.porcentajeADeuda ?? 0;
    if (!query.employeeId)
      throw new BadRequestException('employeeId es obligatorio');
    if (actor.rol !== 'admin')
      throw new ForbiddenException(
        'Solo un administrador puede confirmar la liquidación semanal',
      );
    this.validatePeriod(query);
    await this.assertEmployeeAccess(query.employeeId, actor);
    const records = await this.getRecords(query, actor);
    const grossEmployeePay = calculateOfficialCut(
      records,
      this.commissionPolicy(),
    ).employeeGrossPay;
    const weekStart = fechaDelNegocio(query.startDate);
    const weekEnd = fechaDelNegocio(query.endDate);
    return this.dataSource.transaction(async (manager) => {
      const settlements = manager.getRepository(EmployeeWeeklySettlement);
      const existing = await settlements.findOneBy({
        employeeId: query.employeeId!,
        weekStart,
      });
      if (existing)
        throw new ConflictException('La liquidación semanal ya fue confirmada');
      const obligations = await manager
        .getRepository(EmployeeCashObligation)
        .find({
          where: {
            employeeId: query.employeeId!,
            status: 'pending',
            calculationStatus: 'ready',
            administrativelyExcluded: false,
            serviceDate: LessThanOrEqual(query.endDate),
          },
          order: { serviceDate: 'ASC', createdAt: 'ASC' },
          lock: { mode: 'pessimistic_write' },
        });
      // Todo en centavos enteros: con `Number` el saldo de una obligacion podia
      // quedar en 4199.999999999999 y no llegar a `pagada` pese a estar saldada.
      const outstandingCents = obligations.reduce(
        (sum, item) => sum + toCents(item.amount) - toCents(item.paidAmount),
        0,
      );
      const cashOffsetCents = Math.min(
        toCents(grossEmployeePay),
        outstandingCents,
      );
      const outstanding = fromCents(outstandingCents);
      const cashOffset = fromCents(cashOffsetCents);
      let remainingOffsetCents = cashOffsetCents;
      if (cashOffsetCents > 0) {
        const payment = await manager.getRepository(EmployeeCashPayment).save({
          employeeId: query.employeeId!,
          amount: cashOffset,
          note: `Compensación del corte ${weekStart}`,
          registeredByUserId: actor.id,
          origin: 'weekly_offset',
        });
        for (const obligation of obligations) {
          if (remainingOffsetCents <= 0) break;
          const amountCents = Math.min(
            remainingOffsetCents,
            toCents(obligation.amount) - toCents(obligation.paidAmount),
          );
          const amount = fromCents(amountCents);
          obligation.paidAmount = fromCents(
            toCents(obligation.paidAmount) + amountCents,
          );
          obligation.status =
            toCents(obligation.paidAmount) >= toCents(obligation.amount)
              ? 'paid'
              : 'pending';
          if (obligation.status === 'paid')
            obligation.calculationStatus = 'paid';
          obligation.updatedAt = new Date();
          await manager.save(obligation);
          await manager.getRepository(EmployeeCashPaymentAllocation).save({
            paymentId: payment.id,
            obligationId: obligation.id,
            amount,
          });
          remainingOffsetCents -= amountCents;
        }
      }
      // La deuda con la empresa se descuenta de lo que queda despues del
      // efectivo. Va en centavos y con un porcentaje entero: el producto se
      // trunca hacia abajo, asi que nunca se descuenta mas de lo elegido.
      const debts = await manager.getRepository(LiquidationDebt).find({
        where: {
          employeeId: query.employeeId!,
          status: 'pending',
          deletedAt: IsNull(),
        },
        order: { createdAt: 'ASC' },
        lock: { mode: 'pessimistic_write' },
      });
      await this.cargarAbonos(manager, debts);
      const remainingByDebt = debts.map((debt) => ({
        debt,
        remainingCents: Math.max(
          0,
          toCents(debt.amount) - this.activePaidTotal(debt.payments),
        ),
      }));
      const debtBalanceCents = remainingByDebt.reduce(
        (sum, item) => sum + item.remainingCents,
        0,
      );
      const netAfterCashCents = toCents(grossEmployeePay) - cashOffsetCents;
      const debtOffsetCents = Math.min(
        Math.floor((netAfterCashCents * porcentajeADeuda) / 100),
        debtBalanceCents,
      );

      const settlement = await settlements.save({
        employeeId: query.employeeId!,
        weekStart,
        weekEnd,
        grossEmployeePay,
        cashOffset,
        debtOffset: fromCents(debtOffsetCents),
        debtPercentage: porcentajeADeuda,
        netEmployeePay: fromCents(netAfterCashCents - debtOffsetCents),
        remainingCashDebt: fromCents(outstandingCents - cashOffsetCents),
        confirmedByUserId: actor.id,
      });
      let remainingDebtOffsetCents = debtOffsetCents;
      for (const { debt, remainingCents } of remainingByDebt) {
        if (remainingDebtOffsetCents <= 0) break;
        const amountCents = Math.min(remainingDebtOffsetCents, remainingCents);
        if (amountCents <= 0) continue;
        await manager.getRepository(LiquidationPayment).save({
          debtId: debt.id,
          amount: fromCents(amountCents),
          note: `Descuento del corte ${weekStart} (${porcentajeADeuda} %)`,
          createdByUserId: actor.id,
          settlementId: settlement.id,
        });
        if (amountCents >= remainingCents) {
          await this.marcarEstadoDeuda(manager, debt.id, 'paid');
        }
        remainingDebtOffsetCents -= amountCents;
      }
      await this.auditWithManager(
        manager,
        'weekly_settlement',
        settlement.id,
        'confirmed',
        actor.id,
        null,
        settlement,
      );
      return settlement;
    });
  }

  /**
   * Deshace la liquidacion semanal ya confirmada de una empleada.
   *
   * Confirmar hace dos cosas: guarda la fila del corte y, si habia efectivo sin
   * entregar, crea un abono con origen `weekly_offset` que lo compensa. Por eso
   * deshacer tiene que revertir tambien ese abono; si no, el efectivo seguiria
   * figurando como entregado y el saldo de la empleada quedaria mal en la
   * direccion mas dificil de notar: a favor de la casa.
   *
   * La fila del corte se borra en vez de marcarse porque el indice unico
   * (empleada, semana) impide volver a confirmar mientras exista. Lo que
   * conserva la memoria del movimiento es el asiento de auditoria, que guarda
   * la fila entera en `beforeValue`.
   */
  async undoWeeklySettlement(
    query: LiquidationPeriodQueryDto,
    actor: Usuarios,
    reason: string,
  ) {
    if (!query.employeeId)
      throw new BadRequestException('employeeId es obligatorio');
    if (actor.rol !== 'admin')
      throw new ForbiddenException(
        'Solo un administrador puede deshacer la liquidación semanal',
      );
    this.validatePeriod(query);
    await this.assertEmployeeAccess(query.employeeId, actor);
    const weekStart = fechaDelNegocio(query.startDate);

    const settlement = await this.weeklySettlements.findOneBy({
      employeeId: query.employeeId,
      weekStart,
    });
    if (!settlement)
      throw new NotFoundException('Esa semana no está confirmada');

    /*
     * Las dos mitades van en la misma transaccion. Si solo cuajara una, el
     * efectivo quedaria contado como entregado sin corte que lo respalde, o
     * habria un corte deshecho con el efectivo aun compensado.
     */
    await this.dataSource.transaction(async (manager) => {
      /*
       * El abono de compensacion se busca por empleada, origen y semana, que es
       * exactamente como lo escribe `confirmWeeklySettlement`. Puede no existir:
       * si la empleada no debia efectivo, el corte se confirmo sin crear ninguno.
       */
      if (settlement.cashOffset > 0) {
        const compensacion = await manager
          .getRepository(EmployeeCashPayment)
          .findOne({
            where: {
              employeeId: query.employeeId!,
              origin: 'weekly_offset',
              note: `Compensación del corte ${weekStart}`,
              revertedAt: IsNull(),
            },
            order: { createdAt: 'DESC' },
          });
        if (compensacion) {
          await this.settlements.revertCashPaymentWith(
            manager,
            compensacion.id,
            actor,
            reason,
            true,
          );
        }
      }

      /*
       * Los abonos de deuda que este corte genero se anulan y cada deuda
       * recupera estado y saldo segun lo que le queda de abonos vivos: la
       * empleada no recibio ese dinero.
       *
       * Va por el ORM y no con `UPDATE ... RETURNING` crudo: TypeORM devuelve
       * en un UPDATE el par `[filas, afectadas]` y no la lista de filas, asi que
       * `debt_id` salia `undefined`, ninguna deuda se reabria y quedaban en
       * `paid` con saldo pendiente.
       */
      const abonosDelCorte = await manager
        .getRepository(LiquidationPayment)
        .find({ where: { settlementId: settlement.id, deletedAt: IsNull() } });
      if (abonosDelCorte.length > 0) {
        const ahora = new Date();
        for (const abono of abonosDelCorte) abono.deletedAt = ahora;
        await manager.getRepository(LiquidationPayment).save(abonosDelCorte);
        const deudas = await manager.getRepository(LiquidationDebt).find({
          where: {
            id: In([...new Set(abonosDelCorte.map((abono) => abono.debtId))]),
          },
          lock: { mode: 'pessimistic_write' },
        });
        await this.cargarAbonos(manager, deudas);
        for (const deuda of deudas) {
          // Con otros abonos vivos puede seguir saldada; solo se reabre si le
          // falta dinero de verdad.
          await this.marcarEstadoDeuda(
            manager,
            deuda.id,
            this.activePaidTotal(deuda.payments) >= toCents(deuda.amount)
              ? 'paid'
              : 'pending',
          );
        }
      }
      await manager
        .getRepository(EmployeeWeeklySettlement)
        .delete({ id: settlement.id });
      await this.auditWithManager(
        manager,
        'weekly_settlement',
        settlement.id,
        'reverted',
        actor.id,
        settlement,
        null,
        reason,
      );
    });

    return { undone: true, weekStart };
  }

  async createRecord(dto: CreateLiquidationRecordDto, actor: Usuarios) {
    await this.assertEmployeeAccess(dto.employeeId, actor, true);
    const record = await this.repository.createRecord({
      ...dto,
      sourceRole: actor.rol as 'admin' | 'jefe' | 'empleada',
      registeredByUserId: actor.id,
      cardAmounts: dto.cardAmounts ?? [],
    });
    await this.audit('record', record.id, 'created', actor.id, null, record);
    return record;
  }

  /**
   * Corrige un registro del corte.
   *
   * Si su semana todavia esta abierta se edita en su sitio. Si ya esta
   * liquidada no se reescribe --lo pagado no cambia--: el registro se queda y
   * la diferencia entra como un ajuste en la primera semana abierta, con su
   * asiento y su motivo.
   */
  async updateRecord(
    id: string,
    dto: UpdateLiquidationRecordDto,
    actor: Usuarios,
  ) {
    const { reason, ...cambios } = dto;
    const record = await this.repository.findRecord(id);
    if (!record) throw new NotFoundException('Registro no encontrado');
    await this.assertEmployeeAccess(record.employeeId, actor, true);
    if (esAjuste(record)) {
      throw new ConflictException(
        'Un ajuste no se edita: crea otro en sentido contrario con su motivo',
      );
    }

    if (
      await semanaCerrada(
        this.dataSource.manager,
        record.employeeId,
        new Date(record.occurredAt),
      )
    ) {
      return this.corregirRegistroCerrado(record, cambios, reason, actor);
    }

    const before = { ...record };
    Object.assign(record, cambios, { updatedAt: new Date() });
    // Un porcentaje fijado a mano sobrevive a la resincronizacion del servicio.
    if (cambios.companyPercentage !== undefined) {
      record.companyPercentageOverride = cambios.companyPercentage;
    }
    const updated = await this.repository.saveRecord(record);
    await this.audit(
      'record',
      id,
      'updated',
      actor.id,
      before,
      updated,
      reason,
    );
    return updated;
  }

  /**
   * La semana del registro ya esta liquidada: la diferencia se anota como un
   * ajuste en la primera semana abierta.
   *
   * Se calcula contra lo que ya contaban el registro y sus ajustes anteriores,
   * asi que corregir dos veces el mismo campo no apila diferencias.
   */
  private async corregirRegistroCerrado(
    base: LiquidationRecord,
    cambios: Omit<UpdateLiquidationRecordDto, 'reason'>,
    reason: string,
    actor: Usuarios,
  ) {
    return this.dataSource.transaction(async (manager) => {
      await manager.query(
        `SELECT 1 FROM liquidation_records WHERE id = $1 FOR UPDATE`,
        [base.id],
      );
      const repositorio = manager.getRepository(LiquidationRecord);
      const previos = await repositorio.find({
        where: { adjustsRecordId: base.id },
      });
      const objetivo = {
        ...registroEfectivo(base, previos),
        ...cambios,
        occurredAt: base.occurredAt,
      } as LiquidationRecord;
      const ajuste = calcularAjuste(base, previos, objetivo);
      if (!ajuste) {
        throw new BadRequestException(
          'Esos cambios no modifican lo que ya se liquido',
        );
      }

      // El porcentaje fijado se guarda en el base --es un dato, no un importe
      // liquidado-- para que la resincronizacion del servicio lo respete.
      if (cambios.companyPercentage !== undefined) {
        await repositorio.update(
          { id: base.id },
          { companyPercentageOverride: cambios.companyPercentage },
        );
      }

      const creado = await repositorio.save(
        repositorio.create({
          employeeId: base.employeeId,
          registeredByUserId: actor.id,
          sourceRole: 'admin',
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
          place: lugarDeAjuste(reason),
          ...ajuste.diferencias,
        }),
      );
      await asentar(manager, {
        entityType: 'adjustment',
        entityId: creado.id,
        action: 'created',
        actorUserId: actor.id,
        antes: base,
        despues: creado,
        motivo: reason,
      });
      return creado;
    });
  }

  /**
   * Ajuste manual con signo sobre el corte de una modelo: positivo a su favor,
   * negativo en su contra. Cubre los bonos y los pagos hechos por fuera. Queda
   * en la primera semana abierta, nunca en una ya liquidada.
   */
  async createAdjustment(
    employeeId: string,
    dto: CreateAdjustmentDto,
    actor: Usuarios,
  ) {
    if (actor.rol !== 'admin') {
      throw new ForbiddenException(
        'Solo un administrador puede ajustar el corte de una modelo',
      );
    }
    await this.assertEmployeeAccess(employeeId, actor, true);
    if (toCents(dto.amount) === 0) {
      throw new BadRequestException('El ajuste no puede ser de cero');
    }
    return this.dataSource.transaction(async (manager) => {
      const repositorio = manager.getRepository(LiquidationRecord);
      const creado = await repositorio.save(
        repositorio.create({
          employeeId,
          registeredByUserId: actor.id,
          sourceRole: 'admin',
          occurredAt: await primerMomentoAbierto(
            manager,
            employeeId,
            new Date(),
          ),
          // `service_total` es obligatorio: un ajuste manual no vende nada.
          serviceTotal: 0,
          paymentMethod: 'efectivo',
          companyPercentage: 40,
          cardAmounts: [],
          adjustmentAmount: fromCents(toCents(dto.amount)),
          place: lugarDeAjuste(dto.reason),
        }),
      );
      await asentar(manager, {
        entityType: 'adjustment',
        entityId: creado.id,
        action: 'created',
        actorUserId: actor.id,
        antes: null,
        despues: creado,
        motivo: dto.reason,
      });
      return creado;
    });
  }

  async listDebts(employeeId: string, actor: Usuarios) {
    await this.assertEmployeeAccess(employeeId, actor);
    const debts = await this.debts.find({
      where: { employeeId, deletedAt: IsNull() },
      relations: { payments: true },
      order: { createdAt: 'DESC' },
    });
    return debts.map((debt) => this.serializeDebt(debt));
  }

  /**
   * Cartera completa, para la vista de deudas del ERP.
   *
   * Sin esto la pantalla tendria que pedir las deudas empleada por empleada.
   * El alcance sigue la misma regla que assertEmployeeAccess: el admin ve toda
   * la cartera y el jefe solo la de las empleadas que tiene asignadas.
   */
  async listAllDebts(actor: Usuarios) {
    const debts = await this.debts.find({
      where: { deletedAt: IsNull() },
      relations: { payments: true, employee: true },
      order: { createdAt: 'DESC' },
    });

    const visible = debts.filter(
      (debt) =>
        veTodoElDinero(actor) ||
        (actor.rol === 'jefe' &&
          [debt.employee?.jefeId, debt.employee?.jefeSecundarioId].includes(
            actor.id,
          )),
    );

    return visible.map((debt) => ({
      ...this.serializeDebt(debt),
      employee: debt.employee
        ? {
            id: debt.employee.id,
            name: debt.employee.nombreArtistico,
            realName: esAuditor(actor) ? null : debt.employee.nombreReal,
          }
        : null,
    }));
  }

  /**
   * Deuda pendiente total del personal que el actor puede ver.
   *
   * Alimenta la tarjeta del corte semanal con la misma cuenta que /admin/dinero
   * (`deudaVivaPorEmpleada`) y el mismo alcance que la cartera. No sale de las
   * filas del corte: quien no trabajo esta semana y arrastra deuda no tiene
   * fila ahi, y la tarjeta decia 0 mientras la cartera sumaba miles.
   */
  async resumenDeudaPendiente(actor: Usuarios) {
    const debts = await this.debts.find({
      where: { deletedAt: IsNull(), status: 'pending' },
      relations: { payments: true, employee: true },
    });
    const visibles = debts.filter(
      (debt) =>
        veTodoElDinero(actor) ||
        (actor.rol === 'jefe' &&
          [debt.employee?.jefeId, debt.employee?.jefeSecundarioId].includes(
            actor.id,
          )),
    );
    const porEmpleada = deudaVivaPorEmpleada(visibles);
    let total = 0;
    let empleadas = 0;
    for (const cents of porEmpleada.values()) {
      total += cents;
      if (cents > 0) empleadas += 1;
    }
    return { total: fromCents(total), empleadas };
  }

  async createDebt(employeeId: string, dto: CreateDebtDto, actor: Usuarios) {
    await this.assertEmployeeAccess(employeeId, actor, true);
    const debt = await this.debts.save(
      this.debts.create({
        employeeId,
        amount: dto.amount,
        description: dto.description.trim(),
        createdByUserId: actor.id,
        status: 'pending',
      }),
    );
    await this.audit('debt', debt.id, 'created', actor.id, null, debt);
    return this.serializeDebt({ ...debt, payments: [] });
  }

  async deleteDebt(
    employeeId: string,
    debtId: string,
    reason: string,
    actor: Usuarios,
  ) {
    await this.assertEmployeeAccess(employeeId, actor, true);
    return this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(LiquidationDebt);
      const debt = await this.bloquearDeuda(manager, debtId, employeeId);
      if (!debt) throw new NotFoundException('Deuda no encontrada');
      /*
       * Una deuda con abonos de un corte confirmado no se borra: el corte
       * guardo "se le descontaron X" y borrar la deuda dejaria ese descuento
       * sin nada que lo explique. Primero se deshace la liquidacion.
       */
      if (
        debt.payments.some(
          (payment) => !payment.deletedAt && payment.settlementId,
        )
      ) {
        throw new ConflictException(
          'La deuda tiene descuentos de una liquidación semanal: deshaz la liquidación de la semana',
        );
      }
      debt.deletedAt = new Date();
      debt.updatedAt = new Date();
      await repository.save(debt);
      await this.auditWithManager(
        manager,
        'debt',
        debt.id,
        'deleted',
        actor.id,
        debt,
        null,
        reason,
      );
    });
  }

  /**
   * Corrige el importe o la descripcion de una deuda.
   *
   * El importe nunca baja de lo ya abonado: una deuda "pagada de mas" no tiene
   * sentido y dejaria dinero entregado sin deuda que lo respalde. El estado se
   * recalcula con los abonos vivos, asi que subir el importe de una deuda
   * saldada la reabre y bajarlo hasta lo abonado la salda.
   */
  async updateDebt(
    employeeId: string,
    debtId: string,
    dto: UpdateDebtDto,
    actor: Usuarios,
  ) {
    await this.assertEmployeeAccess(employeeId, actor, true);
    if (dto.amount === undefined && dto.description === undefined) {
      throw new BadRequestException('No hay nada que corregir en la deuda');
    }
    return this.dataSource.transaction(async (manager) => {
      const debt = await this.bloquearDeuda(manager, debtId, employeeId);
      if (!debt) throw new NotFoundException('Deuda no encontrada');
      const paidCents = this.activePaidTotal(debt.payments);
      if (dto.amount !== undefined && toCents(dto.amount) < paidCents) {
        throw new ConflictException(
          'El importe no puede ser menor que lo ya abonado',
        );
      }
      const before = { amount: debt.amount, description: debt.description };
      const amount =
        dto.amount === undefined ? debt.amount : fromCents(toCents(dto.amount));
      const description =
        dto.description === undefined
          ? debt.description
          : dto.description.trim();
      // Con UPDATE y no con `save`: ver `marcarEstadoDeuda`.
      await manager
        .getRepository(LiquidationDebt)
        .update(
          { id: debt.id },
          { amount, description, updatedAt: new Date() },
        );
      await this.marcarEstadoDeuda(
        manager,
        debt.id,
        paidCents >= toCents(amount) ? 'paid' : 'pending',
      );
      await this.auditWithManager(
        manager,
        'debt',
        debt.id,
        'updated',
        actor.id,
        before,
        { amount, description },
        dto.reason,
      );
      return this.serializeDebt({
        ...debt,
        amount,
        description,
        status: paidCents >= toCents(amount) ? 'paid' : 'pending',
      } as LiquidationDebt);
    });
  }

  async addPayment(
    employeeId: string,
    debtId: string,
    dto: CreateDebtPaymentDto,
    actor: Usuarios,
  ) {
    await this.assertEmployeeAccess(employeeId, actor, true);
    return this.dataSource.transaction(async (manager) => {
      const paymentRepository = manager.getRepository(LiquidationPayment);
      const debt = await this.bloquearDeuda(manager, debtId, employeeId);
      if (!debt) throw new NotFoundException('Deuda no encontrada');
      const paidCents = this.activePaidTotal(debt.payments);
      // En centavos: con `Number`, 0.1 + 0.2 > 0.3 rechazaba el ultimo abono
      // legitimo de una deuda.
      if (paidCents + toCents(dto.amount) > toCents(debt.amount)) {
        throw new ConflictException('El abono supera el saldo pendiente');
      }
      const payment = await paymentRepository.save(
        paymentRepository.create({
          debtId,
          amount: dto.amount,
          note: dto.note?.trim() || null,
          createdByUserId: actor.id,
        }),
      );
      debt.payments.push(payment);
      debt.status =
        paidCents + toCents(payment.amount) >= toCents(debt.amount)
          ? 'paid'
          : 'pending';
      await this.marcarEstadoDeuda(manager, debt.id, debt.status);
      await this.auditWithManager(
        manager,
        'payment',
        payment.id,
        'created',
        actor.id,
        null,
        payment,
      );
      return this.serializeDebt(debt);
    });
  }

  async deletePayment(
    employeeId: string,
    debtId: string,
    paymentId: string,
    reason: string,
    actor: Usuarios,
  ) {
    await this.assertEmployeeAccess(employeeId, actor, true);
    return this.dataSource.transaction(async (manager) => {
      const paymentRepository = manager.getRepository(LiquidationPayment);
      const debt = await this.bloquearDeuda(manager, debtId, employeeId);
      if (!debt) throw new NotFoundException('Deuda no encontrada');
      const payment = debt.payments.find(
        (item) => item.id === paymentId && !item.deletedAt,
      );
      if (!payment) throw new NotFoundException('Abono no encontrado');
      /*
       * El abono que genero una liquidacion semanal no se borra a mano: el corte
       * confirmado guardo ese descuento y la empleada ya cobro neto de el.
       * Borrarlo dejaria la deuda reabierta con el corte diciendo que se
       * descontó. Se corrige deshaciendo la liquidación de la semana.
       */
      if (payment.settlementId) {
        throw new ConflictException(
          'Este abono lo generó una liquidación semanal: deshaz la liquidación de la semana',
        );
      }
      payment.deletedAt = new Date();
      await paymentRepository.save(payment);
      debt.status = 'pending';
      await this.marcarEstadoDeuda(manager, debt.id, 'pending');
      await this.auditWithManager(
        manager,
        'payment',
        payment.id,
        'deleted',
        actor.id,
        payment,
        null,
        reason,
      );
      return this.serializeDebt(debt);
    });
  }

  /*
   * Bloquea la deuda y despues trae sus abonos aparte. Un `findOne` con
   * `relations` y `lock` arma un LEFT JOIN, y PostgreSQL rechaza FOR UPDATE
   * sobre el lado nulable de un outer join: el bloqueo va solo sobre la fila de
   * la deuda y los abonos se leen ya con ella protegida.
   */
  private async bloquearDeuda(
    manager: EntityManager,
    debtId: string,
    employeeId: string,
  ) {
    const debt = await manager.getRepository(LiquidationDebt).findOne({
      where: { id: debtId, employeeId, deletedAt: IsNull() },
      lock: { mode: 'pessimistic_write' },
    });
    if (!debt) return null;
    await this.cargarAbonos(manager, [debt]);
    return debt;
  }

  /**
   * Cambia solo el estado de la deuda, con un UPDATE.
   *
   * No se usa `save(deuda)`: la entidad lleva cargada la relacion `payments`, y
   * al guardarla TypeORM la sincroniza contra la base. Los abonos que el corte
   * acababa de insertar no estaban en esa lista (se cargo antes), asi que los
   * trataba como huerfanos y los borraba: la deuda quedaba `paid` sin ningun
   * abono, y deshacer el corte ya no tenia nada que revertir.
   */
  private async marcarEstadoDeuda(
    manager: EntityManager,
    debtId: string,
    status: LiquidationDebt['status'],
  ) {
    await manager
      .getRepository(LiquidationDebt)
      .update({ id: debtId }, { status, updatedAt: new Date() });
  }

  private async cargarAbonos(manager: EntityManager, debts: LiquidationDebt[]) {
    if (debts.length === 0) return;
    const abonos = await manager.getRepository(LiquidationPayment).find({
      where: { debtId: In(debts.map((debt) => debt.id)) },
    });
    for (const debt of debts) {
      debt.payments = abonos.filter((abono) => abono.debtId === debt.id);
    }
  }

  private activePaidTotal(payments: LiquidationPayment[] = []) {
    return payments
      .filter((payment) => !payment.deletedAt)
      .reduce((sum, payment) => sum + toCents(payment.amount), 0);
  }

  private serializeDebt(debt: LiquidationDebt) {
    const payments = (debt.payments ?? []).filter(
      (payment) => !payment.deletedAt,
    );
    const paidCents = this.activePaidTotal(payments);
    return {
      ...debt,
      payments,
      paidAmount: fromCents(paidCents),
      remainingAmount: fromCents(Math.max(0, toCents(debt.amount) - paidCents)),
    };
  }

  private audit(
    entityType: LiquidationAudit['entityType'],
    entityId: string,
    action: LiquidationAudit['action'],
    actorUserId: string,
    beforeValue: object | null,
    afterValue: object | null,
    motivo?: string | null,
  ) {
    return this.auditWithManager(
      this.dataSource.manager,
      entityType,
      entityId,
      action,
      actorUserId,
      beforeValue,
      afterValue,
      motivo,
    );
  }

  private auditWithManager(
    manager: DataSource['manager'],
    entityType: LiquidationAudit['entityType'],
    entityId: string,
    action: LiquidationAudit['action'],
    actorUserId: string,
    beforeValue: object | null,
    afterValue: object | null,
    motivo?: string | null,
  ) {
    return asentar(manager, {
      entityType,
      entityId,
      action,
      actorUserId,
      antes: beforeValue,
      despues: afterValue,
      motivo,
    });
  }
}

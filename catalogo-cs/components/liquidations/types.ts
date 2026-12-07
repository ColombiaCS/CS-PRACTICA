export type SettlementDirection =
  | "employee_owes_company"
  | "company_owes_employee"
  | "settled";

export interface LiquidationRecord {
  id: string;
  serviceId: string | null;
  employeeId: string;
  sourceRole: "admin" | "jefe" | "empleada";
  occurredAt: string;
  serviceTotal: number;
  paymentMethod: "efectivo" | "tarjeta" | "transferencia" | "mixto" | "membresia";
  cashAmount: number;
  cardAmounts: number[];
  companyPercentage: number;
  extraAmount: number;
  promotion: boolean;
  membershipAmount: number;
  companyTransportExpense: number;
  customerTransportCharge: number;
  employeeUberReimbursement: number;
  employeeCashDue: number;
  electronicExtraAmount: number;
  /** De los extras, lo cobrado con tarjeta: es lo unico que paga comision. */
  cardExtraAmount: number;
  transportExcess: number;
  place: string | null;
  cancelled: boolean;
  isFine: boolean;
  fineAmount: number;
  /** Importe con signo de un ajuste (positivo a favor de la modelo); 0 si no lo es. */
  adjustmentAmount?: number;
  /** Registro de servicio que este ajuste corrige. */
  adjustsRecordId?: string | null;
}

export type LiquidationRecordInput = Omit<
  LiquidationRecord,
  "id" | "serviceId" | "sourceRole"
>;

export interface CutResult {
  salesTotal: number;
  finesTotal: number;
  cashTotal: number;
  companyCommission: number;
  transportTotal: number;
  cardTotal: number;
  calculatedExtras: number;
  membershipTotal: number;
  promotionTotal: number;
  nearbyTripsCount: number;
  nearbyTripsCost: number;
  customerTransportCharges: number;
  employeeUberReimbursements: number;
  employeeCashDue: number;
  employeeGrossPay: number;
  result: number;
  direction: SettlementDirection;
  count: number;
  cardExtrasTotal: number;
  cardExtraCommission: number;
  /** Su parte de los servicios, sin extras ni promociones. */
  employeeServiceShare: number;
  /** Ventas por servicios sin promociones. */
  servicesBase: number;
  /** Multa que supera lo generado: se muestra, no se convierte en deuda. */
  uncoveredFines: number;
  /** Ajustes con signo del periodo: positivo a favor de la modelo. */
  adjustmentsTotal?: number;
  /** Parte de la promocion que no recibe la empleada: "de la casa". */
  promotionHouseShare: number;
}

/** Politica de comision vigente, para poder explicarla y editarla en pantalla. */
export interface LiquidationCommissionSettings {
  cardExtraCommissionPercentage: number;
  cardExtraCommissionThreshold: number;
}

/** Un servicio cuyo total no coincide (o solo se registro de un lado) entre lo que reporto la oficina y lo que reporto la empleada. */
export interface ServiceDiscrepancy {
  serviceId: string;
  officeTotal: number | null;
  employeeTotal: number | null;
  difference: number;
}

export interface LiquidationReport {
  employee: { id: string; name: string };
  period: { startDate: string; endDate: string };
  officeCut: CutResult;
  employeeCut: CutResult;
  finalCut: CutResult;
  officeRecords: LiquidationRecord[];
  employeeRecords: LiquidationRecord[];
  discrepancy: { exists: boolean; difference: number };
  serviceDiscrepancies: ServiceDiscrepancy[];
  commissionSettings: LiquidationCommissionSettings;
  weeklySettlement: {
    status: "preview" | "confirmed";
    grossEmployeePay: number;
    cashOutstanding: number;
    cashOffset: number;
    netEmployeePay: number;
    remainingCashDebt: number;
    /** Descontado de la paga para saldar su deuda con la empresa. */
    debtOffset?: number;
    debtPercentage?: number;
    confirmedAt: string | null;
  };
}

export interface LiquidationEmployee {
  id: string;
  userId: string;
  name: string;
  active: boolean;
  bosses: Array<{ id: string; name: string }>;
}

export interface LiquidationPayment {
  id: string;
  amount: number;
  note: string | null;
  createdAt: string;
  /** Corte semanal que genero este abono; no se borra a mano. */
  settlementId?: string | null;
}

export interface LiquidationDebt {
  id: string;
  employeeId: string;
  amount: number;
  description: string;
  status: "pending" | "paid";
  createdAt: string;
  payments: LiquidationPayment[];
  paidAmount: number;
  remainingAmount: number;
}

/** Una fila del corte semanal, tal como la devuelve GET /liquidations/weekly-summary. */
export interface WeeklySettlementSummary {
  employeeId: string;
  employeeName: string;
  servicesCount: number;
  salesTotal: number;
  companyCommission: number;
  finesTotal: number;
  grossEmployeePay: number;
  cashOutstanding: number;
  cashOffset: number;
  netEmployeePay: number;
  remainingCashDebt: number;
  status: "preview" | "confirmed";
  confirmedAt: string | null;
}

/** Respuesta de GET /liquidations/debt-summary: la deuda pendiente de /admin/dinero. */
export interface DebtSummary {
  total: number;
  empleadas: number;
}

/** Deuda tal como la devuelve GET /liquidations/debts, con la empleada resuelta. */
export interface DebtWithEmployee extends LiquidationDebt {
  employee: { id: string; name: string; realName: string } | null;
}

export interface CreateDebtInput {
  amount: number;
  description: string;
}

export interface CreatePaymentInput {
  amount: number;
  note?: string;
}

export interface DriverLiquidationTrip {
  id: string;
  tipo: "ida" | "regreso";
  zona: string;
  driverPayout: number;
  horaFinViaje: string | null;
}

export interface DriverLiquidationDriver {
  id: string;
  name: string;
}

export interface DriverLiquidationReport {
  driver: { id: string; name: string };
  period: { startDate: string; endDate: string };
  trips: DriverLiquidationTrip[];
  /** Ajustes manuales con signo que este corte aplica. */
  adjustments?: Array<{
    id: string;
    amount: number;
    reason: string;
    occurredAt: string;
  }>;
  adjustmentsTotal?: number;
  weeklySettlement: {
    status: "preview" | "pending" | "paid";
    totalPay: number;
    confirmedAt: string | null;
  };
}

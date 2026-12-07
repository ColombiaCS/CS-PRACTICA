import type {
  CutResult,
  LiquidationDebt,
  LiquidationReport,
  SettlementDirection,
} from "@/components/liquidations/types";

/**
 * Formas que devuelve el panel de dinero del backend.
 *
 * Viven aparte de `components/liquidations/types` porque aquellas describen el
 * corte semanal y estas describen la ficha completa de una persona: el mismo
 * dominio visto desde otra pregunta.
 */

/** Una fila del listado de personal. */
export interface MoneyOverviewRow {
  employeeId: string;
  employeeName: string;
  realName: string | null;
  active: boolean;
  /**
   * Quienes la atienden. Al auditor le llega el id sin nombre: la pestaña de
   * equipos se agrupa por id y no ve personal de la oficina.
   */
  jefes: { id: string; nombre: string | null }[];
  servicesCount: number;
  salesTotal: number;
  totalCollected: number;
  companyCommission: number;
  finesTotal: number;
  employeeGrossPay: number;
  cashOffset: number;
  /** Lo que se destinó de su paga a liquidar su deuda al cerrar la semana. */
  debtOffset: number;
  netEmployeePay: number;
  cashOutstanding: number;
  debtOutstanding: number;
  /**
   * El efectivo que sigue en su poder después de compensarlo con su pago.
   *
   * Solo se puede compensar hasta donde llega ese pago: quien cobró en efectivo
   * una semana en la que no generó nada tiene el importe entero por entregar.
   */
  remainingCashDebt: number;
  /** Pendiente de confirmar Uber: se informa, pero no cuenta en el saldo. */
  cashProvisional: number;
  /** Lo que se le paga, menos lo que debe, menos el efectivo sin entregar. */
  balance: number;
  settlementStatus: "preview" | "confirmed";
  confirmedAt: string | null;
  /** `null` cuando el periodo anterior fue cero: no hay porcentaje que valga. */
  salesDeltaPct: number | null;
}

export interface MoneyPerformance {
  servicesCount: number;
  cancelledCount: number;
  finesCount: number;
  cancelRate: number;
  averageTicket: number;
  daysWorked: number;
  servicesPerActiveDay: number;
}

export interface MoneyTrendPoint {
  weekStart: string;
  salesTotal: number;
  employeeGrossPay: number;
  servicesCount: number;
}

export interface CashObligation {
  id: string;
  serviceId: string;
  employeeId: string;
  amount: number;
  paidAmount: number;
  status: "pending" | "paid";
  calculationStatus: "provisional" | "ready" | "paid";
  pendingReason: string | null;
  serviceDate: string;
  createdAt: string;
}

export interface CashPayment {
  id: string;
  employeeId: string;
  amount: number;
  note: string | null;
  origin: "physical" | "weekly_offset";
  createdAt: string;
  /** Con fecha, el abono esta deshecho y ya no cuenta en el saldo. */
  revertedAt: string | null;
  revertedByUserId: string | null;
  revertedReason: string | null;
}

export interface WeeklySettlementBlock {
  status: "preview" | "confirmed";
  grossEmployeePay: number;
  cashOutstanding: number;
  cashOffset: number;
  netEmployeePay: number;
  debtOffset: number;
  debtPercentage: number;
  remainingCashDebt: number;
  confirmedAt: string | null;
}

export interface FilaDeCuenta {
  clave: string;
  etiqueta: string;
  signo: "+" | "-" | "=";
  /** Magnitud sin signo: el signo de la fila dice si suma o resta. */
  importe: number;
}

export interface SeccionDeCuenta {
  filas: FilaDeCuenta[];
  /** Subtotal calculado en el servidor: el cliente no suma importes. */
  total: number;
}

/** Cuenta de la semana ya armada por el backend (secciones A a E). */
export interface CuentaDeDinero {
  generado: SeccionDeCuenta & {
    comoSeCobro: { efectivo: number; transferencia: number; tarjeta: number };
  };
  ganancia: SeccionDeCuenta & {
    multaNoCubierta: number;
    diferenciaConLoLiquidado: number;
  };
  corte: SeccionDeCuenta & {
    efectivoExigible: number;
    porcentajeADeuda: number;
  };
  pendiente: {
    efectivoPorEntregar: number;
    deudaViva: number;
    efectivoProvisional: number;
  };
  saldo: SeccionDeCuenta;
  paraLaCasa: { comision: number; transporteNeto: number; promocion: number };
}

/**
 * La ficha trae tambien el reporte del corte (registros de oficina y de la
 * empleada, diferencias y politica de comision): la seccion Servicios lo
 * pinta sin pedirlo aparte, asi que ficha y corte nunca discrepan.
 */
export interface EmployeeMoneyDetail extends LiquidationReport {
  finalCut: CutResult & {
    direction: SettlementDirection;
    totalCollected: number;
    transferTotal: number;
    netCompanyShare: number;
  };
  weeklySettlement: WeeklySettlementBlock;
  performance: MoneyPerformance;
  paymentMix: { cash: number; transfer: number; card: number };
  comparison: {
    previous: {
      salesTotal: number;
      employeeGrossPay: number;
      servicesCount: number;
    };
    deltas: {
      salesTotal: number | null;
      employeeGrossPay: number | null;
      servicesCount: number | null;
    };
  };
  trend: MoneyTrendPoint[];
  debts: LiquidationDebt[];
  cashObligations: CashObligation[];
  cashPayments: CashPayment[];
  balance: {
    netEmployeePay: number;
    debtOutstanding: number;
    cashOutstanding: number;
    /** Efectivo que sigue en su poder tras el corte (el vivo). */
    remainingCashDebt: number;
    cashProvisional: number;
    /** Se le paga, menos deuda, menos efectivo por entregar. */
    total: number;
  };
  cuenta: CuentaDeDinero;
}

/** Una fila del corte de choferes (`driver-settlements/overview`). */
export interface DriverMoneyRow {
  driverId: string;
  driverName: string;
  outboundCount: number;
  outboundAmount: number;
  returnCount: number;
  returnAmount: number;
  tripsCount: number;
  finesTotal: number;
  /** Ajustes manuales con signo que este corte aplica. */
  adjustmentsTotal?: number;
  /** Lo que se le paga: viajes, ajustes y multas. */
  totalPay: number;
  status: "preview" | "pending" | "paid";
  confirmedAt: string | null;
}

export interface DriversMoneyOverview {
  drivers: DriverMoneyRow[];
  totals: {
    driversCount: number;
    tripsCount: number;
    outboundAmount: number;
    returnAmount: number;
    finesTotal: number;
    totalPay: number;
    pendingPay: number;
    paidCount: number;
  };
}

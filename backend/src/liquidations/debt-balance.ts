import { toCents } from '../common/money';

type DeudaConAbonos = {
  employeeId: string;
  amount: number | string;
  status: 'pending' | 'paid';
  deletedAt?: Date | null;
  payments?: Array<{ amount: number | string; deletedAt?: Date | null }>;
};

/**
 * Deuda viva de cada empleada, en centavos.
 *
 * Es la unica cuenta de "deuda pendiente": /admin/dinero, las fichas y la
 * tarjeta del corte semanal la usaban cada una por su lado, y la tarjeta solo
 * contaba lo que dejaba un corte confirmado, asi que decia 0 mientras la
 * cartera sumaba 2.600. Cuenta las deudas `pending` sin borrar, menos sus
 * abonos no anulados.
 */
export function deudaVivaPorEmpleada(
  deudas: DeudaConAbonos[],
): Map<string, number> {
  const porEmpleada = new Map<string, number>();
  for (const deuda of deudas) {
    if (deuda.deletedAt || deuda.status !== 'pending') continue;
    const abonado = (deuda.payments ?? [])
      .filter((pago) => !pago.deletedAt)
      .reduce((suma, pago) => suma + toCents(pago.amount), 0);
    const vivo = Math.max(0, toCents(deuda.amount) - abonado);
    porEmpleada.set(
      deuda.employeeId,
      (porEmpleada.get(deuda.employeeId) ?? 0) + vivo,
    );
  }
  return porEmpleada;
}

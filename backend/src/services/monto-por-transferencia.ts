import { roundMoney, sumMoney, toCents } from '../common/money';

/**
 * Cuanto tiene que llegar por transferencia segun el servicio ya creado.
 *
 * Es un solo criterio para pedir el comprobante, compararlo y confirmar el CEP.
 * Antes el monto salia siempre del borrador del chat: un cambio de precio no se
 * notaba, y el pago mixto y el cobro final se quedaban sin cifra.
 */
export interface ServicioPorCobrar {
  serviceType?: string | null;
  metodoPago?: string | null;
  montoTransferenciaPactado?: number | string | null;
  totalBase?: number | string | null;
  descuentoCliente?: number | string | null;
  customerTransportCharge?: number | string | null;
  totalTransporte?: number | string | null;
  totalFinal?: number | string | null;
  pendingBalance?: number | string | null;
}

/** `null`: el servicio no dice cuanto (mixto sin parte pactada, sin totales). */
export function montoPorTransferencia(
  servicio: ServicioPorCobrar,
  tipoCobro: 'reserva' | 'final' | 'grupal',
): number | null {
  if (servicio.serviceType === 'grupal') {
    return positivo(servicio.pendingBalance);
  }
  if (servicio.metodoPago === 'mixto') {
    return positivo(servicio.montoTransferenciaPactado);
  }
  // El cobro final es el total que se le acaba de decir al cliente.
  if (tipoCobro === 'final') return positivo(servicio.totalFinal);
  if (!positivo(servicio.totalBase)) return null;
  // Por adelantado se cobra la base con descuento y el transporte; los extras
  // se pagan aparte, cada uno con su metodo.
  return positivo(
    sumMoney([
      Number(servicio.totalBase),
      -Number(servicio.descuentoCliente ?? 0),
      Number(servicio.customerTransportCharge ?? servicio.totalTransporte ?? 0),
    ]),
  );
}

function positivo(valor: number | string | null | undefined): number | null {
  return valor != null && toCents(valor) > 0 ? roundMoney(valor) : null;
}

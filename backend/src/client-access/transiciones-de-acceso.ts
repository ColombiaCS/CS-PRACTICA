import { EstadoDeAcceso } from './acceso-del-cliente.constants';

export const ACCIONES_DE_ACCESO = ['conceder', 'rechazar', 'revocar'] as const;
export type AccionDeAcceso = (typeof ACCIONES_DE_ACCESO)[number];

/**
 * Que estados admite cada accion. Conceder tambien rehabilita a un rechazado o
 * revocado; rechazar solo aplica a una solicitud; revocar solo a un acceso
 * vigente. Todo lo demas es un 409: no hay estados a los que se llegue "de lado".
 */
export const TRANSICIONES_DE_ACCESO: Record<
  AccionDeAcceso,
  { desde: readonly EstadoDeAcceso[]; hacia: EstadoDeAcceso }
> = {
  conceder: {
    desde: ['en_espera', 'rechazado', 'revocado'],
    hacia: 'concedido',
  },
  rechazar: { desde: ['en_espera'], hacia: 'rechazado' },
  revocar: { desde: ['concedido'], hacia: 'revocado' },
};

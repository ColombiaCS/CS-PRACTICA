import { ConflictException } from '@nestjs/common';
import type { ServiceOperationState } from './service-operation-state';

/**
 * Que hay que hacer con el aviso de la empleada de que va en camino o de que
 * llego.
 *
 * - `avanzar`: el servicio esta donde se esperaba, hay que hacer la transicion.
 * - `ya-registrado`: ese paso ya estaba dado (un segundo toque sobre el mismo
 *   boton), o el servicio es anterior a los estados operativos y no hay nada
 *   que mover. No se hace nada y no es un error.
 *
 * Cualquier otro estado lanza un 409. La regla vive aparte de la transicion
 * para poder comprobarla ANTES de tocar el viaje: si se comprueba despues, un
 * 409 llega con el viaje ya escrito y el servicio queda descuadrado.
 */
export type ResultadoDeAvance = 'avanzar' | 'ya-registrado';

export interface ParametrosDeAvance {
  /** Estado operativo actual del servicio. */
  estado: ServiceOperationState;
  /** `false` en los servicios anteriores a los estados operativos. */
  tieneEstadoOperativo: boolean;
  tramo: 'ida' | 'regreso';
  avance: 'en_route' | 'arrived';
}

export function resolverAvanceDeEmpleada({
  estado,
  tieneEstadoOperativo,
  tramo,
  avance,
}: ParametrosDeAvance): ResultadoDeAvance {
  if (avance === 'en_route') {
    const esperado =
      tramo === 'regreso'
        ? 'transporte_regreso_asignado'
        : 'transporte_ida_asignado';
    if (estado === esperado) return 'avanzar';
    const yaEnCamino =
      tramo === 'regreso'
        ? estado === 'empleada_de_regreso'
        : estado === 'empleada_en_camino';
    if (yaEnCamino || !tieneEstadoOperativo) return 'ya-registrado';
    throw new ConflictException(
      'El transporte debe estar asignado antes de iniciar el trayecto',
    );
  }

  const esperado =
    tramo === 'regreso' ? 'empleada_de_regreso' : 'empleada_en_camino';
  if (estado === esperado) return 'avanzar';
  const yaLlego =
    tramo === 'regreso' ? estado === 'finalizado' : estado === 'empleada_llego';
  if (yaLlego || !tieneEstadoOperativo) return 'ya-registrado';
  throw new ConflictException(
    'El trayecto debe estar en camino antes de registrar la llegada',
  );
}

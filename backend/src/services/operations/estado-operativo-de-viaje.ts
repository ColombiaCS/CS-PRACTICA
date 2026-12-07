import type { ServiceOperationState } from './service-operation-state';

/**
 * Estado operativo del servicio que corresponde a un viaje corregido a mano.
 *
 * Los estados del viaje y el estado operativo del servicio avanzan por
 * caminos distintos: el chofer mueve el viaje y la empleada (o el viaje al
 * marcarse) mueve el servicio. Si el admin devuelve un viaje a `aceptado`, el
 * servicio se quedaba en `empleada_en_camino` y el siguiente "ya recogi" del
 * chofer chocaba con "el transporte debe estar asignado" (defecto CHO-13).
 *
 * Solo se mueve dentro de la franja del tramo: un servicio que ya empezo
 * (`en_curso`) no vuelve atras porque se corrija el viaje de ida, y uno cerrado
 * tampoco. Devuelve `null` cuando no hay nada que cambiar.
 */
const FRANJA_IDA: ReadonlySet<ServiceOperationState> = new Set([
  'esperando_transporte_ida',
  'aceptado',
  'transporte_ida_asignado',
  'empleada_en_camino',
  'empleada_llego',
]);

const FRANJA_REGRESO: ReadonlySet<ServiceOperationState> = new Set([
  'preparando_regreso',
  'transporte_regreso_asignado',
  'empleada_de_regreso',
]);

export function estadoOperativoParaViaje(input: {
  tramo: 'ida' | 'regreso';
  estadoViaje: string;
  estadoOperativo: ServiceOperationState;
}): ServiceOperationState | null {
  const { tramo, estadoViaje, estadoOperativo } = input;
  const franja = tramo === 'ida' ? FRANJA_IDA : FRANJA_REGRESO;
  if (!franja.has(estadoOperativo)) return null;

  let destino: ServiceOperationState | null = null;
  switch (estadoViaje) {
    case 'aceptado':
    case 'en_camino':
    case 'llegado':
      destino =
        tramo === 'ida'
          ? 'transporte_ida_asignado'
          : 'transporte_regreso_asignado';
      break;
    case 'en_curso':
      destino = tramo === 'ida' ? 'empleada_en_camino' : 'empleada_de_regreso';
      break;
    case 'finalizado':
      // El regreso terminado cierra el flujo del servicio por su propio camino
      // (cierre de liquidacion, recibo): no se decide desde una correccion.
      destino = tramo === 'ida' ? 'empleada_llego' : null;
      break;
    default:
      destino = null;
  }
  return destino && destino !== estadoOperativo ? destino : null;
}

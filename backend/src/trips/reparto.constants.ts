/**
 * Reintentos del reparto cuando no hay ningun chofer al alcance (sin ubicacion
 * reciente, fuera de turno): tantos intentos en total, separados por el
 * intervalo del barrido. Despues de eso el viaje es del jefe, que recibe un
 * aviso aparte.
 *
 * Vive aqui y no en `ServicesService` porque la entidad `Viajes` deriva de el
 * si el viaje quedo sin chofer, y importar el servicio desde la entidad seria
 * una dependencia circular.
 */
export const REPARTO_MAX_INTENTOS = 5;

/**
 * Un viaje interno sigue en `notificado` sin chofer y el barrido ya no lo
 * reintenta: nadie lo tomara por su cuenta y el jefe debe resolverlo. Es la
 * misma condicion con la que `sweepUnassignedDispatches` lo deja de recoger.
 */
export function repartoAgotado(viaje: {
  estado: string;
  choferId: string | null;
  proveedorTransporte: string;
  repartoReintentos: number;
  repartoDetenidoAt?: Date | null;
}): boolean {
  // Detenido a mano no es agotado: el jefe ya lo sabe y la pantalla le da
  // otras salidas (reanudar, Uber, asignar).
  if (viaje.repartoDetenidoAt) return false;
  return (
    viaje.proveedorTransporte === 'interno' &&
    viaje.estado === 'notificado' &&
    !viaje.choferId &&
    Number(viaje.repartoReintentos) >= REPARTO_MAX_INTENTOS
  );
}

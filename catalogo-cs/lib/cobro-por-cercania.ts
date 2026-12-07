/**
 * Textos del cobro de transporte por cercania a un lugar registrado.
 *
 * El servicio guarda con que lugar se equiparo su cobro y, si el pin cayo junto
 * a un lugar vetado, la advertencia que un jefe tiene que confirmar. Aqui solo
 * se redacta; la decision ocurre en el backend.
 */

export type CamposDeCercania = {
  cobradoComoLugarNombre?: string | null;
  cobradoComoDistanciaM?: number | null;
  cercaDeVetadoNombre?: string | null;
  cercaDeVetadoDistanciaM?: number | null;
  cercaDeVetadoAprobadoAt?: string | null;
};

const metros = (valor?: number | null): string =>
  typeof valor === "number" && Number.isFinite(valor) ? ` (a ${Math.round(valor)} m)` : "";

/** "Cobrado como: Motel X (a 45 m)", o `null` si el cobro no se equiparo a ningun lugar. */
export function cobradoComo(servicio: CamposDeCercania): string | null {
  if (!servicio.cobradoComoLugarNombre) return null;
  return `Cobrado como: ${servicio.cobradoComoLugarNombre}${metros(servicio.cobradoComoDistanciaM)}`;
}

/** La advertencia de lugar vetado, o `null` si no la hay. */
export function ubicacionCercaDeVetado(servicio: CamposDeCercania): string | null {
  if (!servicio.cercaDeVetadoNombre) return null;
  return `Ubicación cerca de un lugar vetado: ${servicio.cercaDeVetadoNombre}${metros(servicio.cercaDeVetadoDistanciaM)}`;
}

/** Hay una advertencia que ningun jefe ha confirmado todavia. */
export function advertenciaPorAprobar(servicio: CamposDeCercania): boolean {
  return Boolean(servicio.cercaDeVetadoNombre) && !servicio.cercaDeVetadoAprobadoAt;
}

/**
 * Cobro de transporte por cercania a un lugar registrado.
 *
 * La medicion de distancias vive en PostgreSQL (`lugares_cercanos`); aqui solo
 * se decide, con lo que devuelve, que lugar equipara el cobro y si hay que
 * pedir la aprobacion de un jefe.
 */

/** Un lugar registrado cerca del pin, con la distancia ya redondeada. */
export interface LugarCercano {
  id: string;
  name: string;
  distanciaM: number;
}

/** Cargo resultante de una ubicacion; `precio` es lo que se cobra al cliente. */
export interface CargoDeTransporte {
  precio: number;
  zona: string | null;
  /** Lugar con el que se equipara el cobro; gana sobre la zona y el cargo fijo. */
  lugar: LugarCercano | null;
  /**
   * Lugar vetado que cubre el pin sin que haya un lugar activo mas cerca. No
   * cambia el precio (se cobra la tarifa externa normal): obliga a que un jefe
   * apruebe la ubicacion antes de que el servicio avance.
   */
  cercaDeVetado: LugarCercano | null;
}

/** Una fila de `lugares_cercanos`, tal como la devuelve el driver. */
export interface FilaDeLugarCercano {
  id: string;
  name: string;
  distancia_m: number | string;
  transport_charge: number | string | null;
  vetado: boolean;
}

export interface SeleccionPorCercania {
  lugar: (LugarCercano & { cargo: number }) | null;
  cercaDeVetado: LugarCercano | null;
}

const aLugar = (fila: FilaDeLugarCercano): LugarCercano => ({
  id: fila.id,
  name: fila.name,
  distanciaM: Number(fila.distancia_m),
});

/**
 * Entre el mejor lugar activo y el mejor vetado en rango manda el mas cercano.
 * En empate gana el vetado: "no hay un activo mas cerca" es la condicion para
 * avisar al jefe, y con la misma distancia lo prudente es que lo mire una
 * persona antes de cobrar como un lugar que quiza no se atiende.
 */
export function seleccionarPorCercania(
  filas: readonly FilaDeLugarCercano[],
): SeleccionPorCercania {
  const activo = filas.find((fila) => !fila.vetado) ?? null;
  const vetado = filas.find((fila) => fila.vetado) ?? null;

  if (
    vetado &&
    (!activo || Number(vetado.distancia_m) <= Number(activo.distancia_m))
  ) {
    return { lugar: null, cercaDeVetado: aLugar(vetado) };
  }
  if (activo) {
    return {
      lugar: { ...aLugar(activo), cargo: Number(activo.transport_charge ?? 0) },
      cercaDeVetado: null,
    };
  }
  return { lugar: null, cercaDeVetado: null };
}

/** Campos del servicio que dejan constancia de la cercania. */
export interface CamposDeCercania {
  cobradoComoLugarId: string | null;
  cobradoComoLugarNombre: string | null;
  cobradoComoDistanciaM: number | null;
  cercaDeVetadoId: string | null;
  cercaDeVetadoNombre: string | null;
  cercaDeVetadoDistanciaM: number | null;
}

export function camposDeCercania(
  cargo: Pick<CargoDeTransporte, 'lugar' | 'cercaDeVetado'> | null,
): CamposDeCercania {
  return {
    cobradoComoLugarId: cargo?.lugar?.id ?? null,
    cobradoComoLugarNombre: cargo?.lugar?.name ?? null,
    cobradoComoDistanciaM: cargo?.lugar?.distanciaM ?? null,
    cercaDeVetadoId: cargo?.cercaDeVetado?.id ?? null,
    cercaDeVetadoNombre: cargo?.cercaDeVetado?.name ?? null,
    cercaDeVetadoDistanciaM: cargo?.cercaDeVetado?.distanciaM ?? null,
  };
}

/**
 * Mensaje de 409 cuando se intenta cobrar un grupo cuya ubicacion sigue por
 * aprobar. Es para el personal: no se reenvia al cliente tal cual.
 */
export const UBICACION_POR_APROBAR_BLOQUEA_PAGOS =
  'La ubicación del servicio está pendiente de aprobación. Apruébala antes de registrar o aprobar pagos y comprobantes.';

/** El servicio esta cerca de un lugar vetado y ningun jefe lo ha aprobado. */
export function ubicacionVetadaPorAprobar(servicio: {
  cercaDeVetadoId?: string | null;
  cercaDeVetadoAprobadoAt?: Date | null;
}): boolean {
  return Boolean(servicio.cercaDeVetadoId && !servicio.cercaDeVetadoAprobadoAt);
}

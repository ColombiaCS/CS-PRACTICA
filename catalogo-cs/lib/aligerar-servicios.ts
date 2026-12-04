import type { Service } from "@/lib/types";

/*
 * Recorta lo que el panel del jefe no usa de cada servicio antes de pasarlo
 * como prop a un componente de cliente.
 *
 * `GET /services` devuelve cada servicio con sus relaciones completas, y
 * Next serializa todo prop de cliente dentro del HTML: la ficha entera de la
 * empleada (descripcion, estilo de habla, enlaces) repetida en cada servicio,
 * los pasajeros con su empleada, el chofer con sus contadores internos y el
 * JSON de la IA de cada comprobante. Con 200 servicios el HTML pasaba de
 * 300 KB en pantallas que ni siquiera muestran la lista.
 *
 * Solo se quita lo que ni los tipos de `Service` ni los componentes leen. Los
 * refrescos por Server Action siguen trayendo el objeto completo: eso viaja
 * por fetch, no dentro del HTML.
 */

/** Campos de la ficha de la empleada que el panel de servicios no pinta. */
const CAMPOS_PESADOS_DE_EMPLEADA = [
  "descripcion",
  "estiloHabla",
  "linkX",
  "contactLabel",
  "politicaBesos",
] as const;

/** Campos del comprobante que solo usa el backend (lectura de la IA). */
const CAMPOS_INTERNOS_DE_COMPROBANTE = ["jsonIA", "draftPayload"] as const;

function sinCampos<T extends object>(
  objeto: T,
  campos: readonly string[],
): T {
  const copia = { ...objeto } as Record<string, unknown>;
  for (const campo of campos) delete copia[campo];
  return copia as T;
}

export function aligerarServicio(servicio: Service): Service {
  const { empleada, viajes, participantes, receiptValidations } = servicio;
  return {
    ...servicio,
    empleada: empleada
      ? sinCampos(empleada, CAMPOS_PESADOS_DE_EMPLEADA)
      : empleada,
    viajes: viajes?.map((viaje) => {
      // `passengers` no esta en el tipo `Trip`: solo lo lee el organizador de
      // grupos, que pide sus propios datos.
      const sinPasajeros = sinCampos(viaje, ["passengers"]);
      const { chofer } = sinPasajeros;
      return chofer
        ? {
            ...sinPasajeros,
            chofer: {
              id: chofer.id,
              nombre: chofer.nombre,
              vehiculoMarca: chofer.vehiculoMarca,
              vehiculoModelo: chofer.vehiculoModelo,
              vehiculoColor: chofer.vehiculoColor,
              vehiculoPlaca: chofer.vehiculoPlaca,
            },
          }
        : sinPasajeros;
    }),
    // La fila basta: el nombre de cada participante sale del organizador.
    participantes: participantes?.map((participante) =>
      sinCampos(participante, ["employee"]),
    ),
    receiptValidations: receiptValidations?.map((comprobante) =>
      sinCampos(comprobante, CAMPOS_INTERNOS_DE_COMPROBANTE),
    ),
  };
}

export function aligerarServicios(servicios: Service[]): Service[] {
  return servicios.map(aligerarServicio);
}

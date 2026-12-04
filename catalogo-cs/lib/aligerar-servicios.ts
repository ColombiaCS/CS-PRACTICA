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
 * Las notas largas se recortan a un extracto con su bandera de recorte.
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

/**
 * Largo del extracto de las notas en la pagina. Las notas heredadas llegan a
 * 100 KB y, como prop de cliente, viajaban enteras dentro del HTML de
 * /jefe/servicios (JEF-08). Coincide con el que corta `NotaTruncada`: el texto
 * completo se pide al pulsar "Ver completa" o al abrir el dialogo de edicion.
 */
export const LARGO_EXTRACTO_NOTA = 600;

function extracto(texto: string | null | undefined): {
  texto: string | null | undefined;
  recortada: boolean;
} {
  if (!texto || texto.length <= LARGO_EXTRACTO_NOTA) {
    return { texto, recortada: false };
  }
  return { texto: texto.slice(0, LARGO_EXTRACTO_NOTA), recortada: true };
}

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
  const notas = extracto(servicio.notas);
  const notasJefe = extracto(servicio.notasJefe);
  return {
    ...servicio,
    // Las banderas solo se añaden al recortar: quien edite la nota debe pedir
    // el texto completo y no reescribirla con el extracto.
    ...(notas.recortada
      ? { notas: notas.texto as string, notasRecortada: true }
      : {}),
    ...(notasJefe.recortada
      ? { notasJefe: notasJefe.texto, notasJefeRecortada: true }
      : {}),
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

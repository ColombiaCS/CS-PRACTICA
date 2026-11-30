import { metrosEntre } from '../common/geo';

export type ZonaDeTarifa = {
  id: string;
  nombre: string;
  centroLat: number;
  centroLng: number;
  radioM: number;
  precio: number;
  prioridad: number;
};

/**
 * Zona que le corresponde a un punto, o `null` si ninguna lo contiene.
 *
 * Contiene el punto la zona cuya distancia al centro no pasa de su radio. Si
 * varias lo contienen gana la de centro mas cercano (la mas especifica), y a
 * igual distancia la de mayor prioridad. No hay desempate arbitrario: con
 * coordenadas iguales y prioridad igual, gana la que se llama primero por
 * nombre, para que el mismo punto siempre cobre lo mismo.
 */
export function buscarZona(
  zonas: ZonaDeTarifa[],
  lat: number,
  lng: number,
): ZonaDeTarifa | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  let mejor: { zona: ZonaDeTarifa; distancia: number } | null = null;
  for (const zona of zonas) {
    const distancia = metrosEntre(lat, lng, zona.centroLat, zona.centroLng);
    if (distancia > zona.radioM) continue;
    if (
      !mejor ||
      distancia < mejor.distancia ||
      (distancia === mejor.distancia &&
        (zona.prioridad > mejor.zona.prioridad ||
          (zona.prioridad === mejor.zona.prioridad &&
            zona.nombre.localeCompare(mejor.zona.nombre, 'es') < 0)))
    ) {
      mejor = { zona, distancia };
    }
  }
  return mejor?.zona ?? null;
}

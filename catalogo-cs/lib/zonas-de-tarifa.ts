/** Una zona con precio de traslado, como la devuelve `GET /transport-operations/zones`. */
export type ZonaDeTarifa = {
  id: string;
  nombre: string;
  centroLat: number;
  centroLng: number;
  radioM: number;
  precio: number;
  prioridad: number;
  activa: boolean;
};

export type ZonaParaGuardar = Omit<ZonaDeTarifa, "id" | "activa"> & { activa?: boolean };

const RADIO_POR_DEFECTO_M = 800;

/**
 * Lee la lista que se pega en el panel: una zona por linea, con los campos
 * separados por punto y coma o por tabulador.
 *
 *   nombre ; latitud ; longitud ; precio ; radio en metros (opcional)
 *
 * Devuelve las zonas validas y, aparte, el motivo de cada linea que no sirvio,
 * para que el admin corrija en vez de perder lineas en silencio.
 */
export function leerZonas(texto: string): {
  zonas: ZonaParaGuardar[];
  errores: string[];
} {
  const zonas: ZonaParaGuardar[] = [];
  const errores: string[] = [];
  texto.split("\n").forEach((cruda, indice) => {
    const linea = cruda.trim();
    if (!linea) return;
    const numero = indice + 1;
    const campos = linea.split(/[;\t]/).map((campo) => campo.trim());
    if (campos.length < 4) {
      errores.push(`Línea ${numero}: faltan campos (nombre; latitud; longitud; precio).`);
      return;
    }
    const [nombre, lat, lng, precio, radio] = campos;
    const centroLat = Number(lat.replace(",", "."));
    const centroLng = Number(lng.replace(",", "."));
    const precioNumero = Number(precio.replace(",", "."));
    const radioM = radio ? Number(radio) : RADIO_POR_DEFECTO_M;
    if (nombre.length < 2) errores.push(`Línea ${numero}: el nombre es muy corto.`);
    else if (!Number.isFinite(centroLat) || Math.abs(centroLat) > 90)
      errores.push(`Línea ${numero}: latitud inválida.`);
    else if (!Number.isFinite(centroLng) || Math.abs(centroLng) > 180)
      errores.push(`Línea ${numero}: longitud inválida.`);
    else if (!Number.isFinite(precioNumero) || precioNumero < 0)
      errores.push(`Línea ${numero}: precio inválido.`);
    else if (!Number.isInteger(radioM) || radioM < 50 || radioM > 50_000)
      errores.push(`Línea ${numero}: el radio va de 50 a 50000 metros.`);
    else
      zonas.push({
        nombre,
        centroLat,
        centroLng,
        radioM,
        precio: precioNumero,
        prioridad: 0,
      });
  });
  return { zonas, errores };
}

/**
 * Tipos y logica pura del asistente de ayuda del personal. Sin acceso a red:
 * la guia llega del backend y el buscador local trabaja sobre ella, de modo
 * que la ayuda sigue sirviendo aunque la IA no responda.
 */

export interface PantallaEnlace {
  id: string;
  ruta: string;
  titulo: string;
}

export interface SeccionDeGuia {
  id: string;
  titulo: string;
  texto: string;
  pantallas: PantallaEnlace[];
}

export type RolDeAyuda = "admin" | "jefe" | "empleada" | "chofer" | "auditor";

export interface GuiaDelRol {
  rol: RolDeAyuda;
  version: number;
  asistenteDisponible: boolean;
  secciones: SeccionDeGuia[];
  pantallas: PantallaEnlace[];
  sugerencias: string[];
}

export type MotivoDeGuia = "sin_ia" | "limite" | "saturado" | "error" | "desviada";

export interface RespuestaDelAsistente {
  modo: "ia" | "guia";
  consultaId: string | null;
  respuesta: string;
  pantallas: PantallaEnlace[];
  secciones: SeccionDeGuia[];
  motivo?: MotivoDeGuia;
}

export interface TurnoDelHistorial {
  rol: "usuario" | "asistente";
  texto: string;
}

/** Aviso fijo bajo el titulo del chat. Sin emojis. */
export const AVISO_DEL_ASISTENTE =
  "Asistente con IA. Puede equivocarse: si algo no coincide con lo que ves en pantalla, manda la pantalla. Para casos concretos, consulta a tu jefe o al administrador.";

/** Lo que ve la persona cuando el servidor no pudo ni contestar. */
export const MENSAJE_SIN_SERVICIO =
  "El asistente no esta disponible ahora. La guia sigue funcionando.";

function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

/** Busca en la guia ya descargada; devuelve todo si la consulta esta vacia. */
export function buscarSecciones(
  secciones: SeccionDeGuia[],
  consulta: string,
): SeccionDeGuia[] {
  const terminos = normalizar(consulta)
    .split(/[^\p{Letter}\p{Number}]+/u)
    .filter((t) => t.length > 2);
  if (terminos.length === 0) return secciones;
  return secciones
    .map((s) => {
      const titulo = normalizar(s.titulo);
      const cuerpo = normalizar(s.texto);
      let puntos = 0;
      for (const t of terminos) {
        const raiz = t.length > 5 ? t.slice(0, -1) : t;
        if (titulo.includes(raiz)) puntos += 3;
        if (cuerpo.includes(raiz)) puntos += 1;
      }
      return { s, puntos };
    })
    .filter((r) => r.puntos > 0)
    .sort((a, b) => b.puntos - a.puntos)
    .map((r) => r.s);
}

/** Id de la pantalla que corresponde a la ruta actual, si esta en el catalogo. */
export function pantallaDeLaRuta(
  pantallas: PantallaEnlace[],
  ruta: string | null,
): string | undefined {
  if (!ruta) return undefined;
  return pantallas.find((p) => p.ruta === ruta)?.id;
}

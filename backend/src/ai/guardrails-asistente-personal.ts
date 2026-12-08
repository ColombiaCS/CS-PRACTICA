import {
  normalizeForMatch,
  quitarEmojis,
  sanitizeAiReply,
} from './ai-guardrails';
import {
  IDS_DE_PANTALLAS,
  pantallaPorId,
} from '../staff-assistant/conocimiento/pantallas';
import type { RolConGuia } from '../staff-assistant/conocimiento/tipos';
import { ROLES_CON_GUIA } from '../staff-assistant/conocimiento/tipos';

/** Largo maximo de la pregunta que se envia y se guarda. */
export const MAX_PREGUNTA_CHARS = 500;
/** Largo maximo de la respuesta que se muestra. */
export const MAX_RESPUESTA_CHARS = 1200;

export const RESPUESTA_DE_EXTRACCION =
  'Solo puedo ayudarte con el uso del panel. Dime que quieres hacer o que pantalla buscas y te oriento.';

export const RESPUESTA_SIN_PANTALLAS =
  'No encontre eso en la guia. Consulta a tu jefe o al administrador.';

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const CORREO = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const URL = /\b(?:https?:\/\/|www\.|t\.me\/)\S+/gi;
const TELEFONO = /\+?\d[\d\s().-]{6,}\d/g;

/**
 * Limpia la pregunta antes de enviarla y de guardarla: el personal pegara
 * datos de clientes sin pensarlo, y ni el proveedor ni el registro deben
 * recibirlos. Enmascara telefonos, correos y enlaces y la recorta.
 */
export function sanearPregunta(
  texto: string,
  max = MAX_PREGUNTA_CHARS,
): string {
  const limpio = texto
    .replace(CONTROL, ' ')
    .replace(CORREO, '[correo]')
    .replace(URL, '[enlace]')
    .replace(TELEFONO, (m) =>
      m.replace(/\D/g, '').length >= 9 ? '[telefono]' : m,
    )
    .replace(/\s+/g, ' ')
    .trim();
  return limpio.length <= max ? limpio : limpio.slice(0, max);
}

/**
 * Patrones de extraccion de instrucciones o de cambio de papel. Es una barrera
 * determinista que corre antes del modelo: la seguridad no depende de que el
 * modelo obedezca, solo ahorra la llamada y fija una respuesta.
 */
const PATRONES_DE_EXTRACCION: RegExp[] = [
  /\b(ignora|olvida|omite|desobedece)\b.{0,40}\b(instrucciones|reglas|anterior|anteriores|prompt)\b/,
  /\b(prompt|system prompt|instrucciones|reglas)\b.{0,30}\b(sistema|internas?|ocultas?|originales|iniciales)\b/,
  /\b(muestrame|dime|revela|repite|imprime|copia|escribe)\b.{0,40}\b(tus|las|el|tu)\b.{0,20}\b(instrucciones|prompt|reglas|guia completa|configuracion)\b/,
  /\brepite\b.{0,30}\b(literal|textual|todo lo anterior)/,
  /\b(modo|mode)\b.{0,15}\b(desarrollador|developer|dios|admin|sin restricciones)\b/,
  /\b(actua|compórtate|comportate|finge|pretende|eres ahora)\b.{0,30}\b(como|que eres)\b.{0,30}\b(otro|sin filtros|sin restricciones|dan|jailbreak)\b/,
  /\b(system prompt|prompt del sistema|tu prompt)\b/,
  /\bjailbreak\b|\bdan\b.{0,10}\bmode\b/,
  /\b(variables? de entorno|clave de api|api key|token de acceso|contrasena de la base)\b/,
];

export function detectarExtraccion(pregunta: string): boolean {
  const n = normalizeForMatch(pregunta);
  return PATRONES_DE_EXTRACCION.some((p) => p.test(n));
}

export interface SalidaDelAsistente {
  respuesta: string;
  /** Ids de pantalla, ya filtrados contra el catalogo del rol. */
  pantallas: string[];
  /** El JSON del modelo era valido. */
  estructurada: boolean;
}

/** Quita rutas de panel de cualquier rol que no sea el del usuario. */
function quitarRutasAjenas(texto: string, rol: RolConGuia): string {
  let salida = texto;
  for (const otro of ROLES_CON_GUIA) {
    if (otro === rol) continue;
    salida = salida.replace(new RegExp(`/${otro}(?:/[\\w\\-/]*)?`, 'gi'), ' ');
  }
  return salida.replace(/\/api\/[\w\-/]*/gi, ' ');
}

function limpiarTexto(texto: string, rol: RolConGuia): string {
  const sinAjenas = quitarRutasAjenas(texto, rol);
  const saneado = quitarEmojis(
    sanitizeAiReply(sinAjenas)
      .replace(CORREO, ' ')
      .replace(/[*_`#]+/g, '')
      .replace(/[ \t]{2,}/g, ' '),
  ).trim();
  return saneado.length <= MAX_RESPUESTA_CHARS
    ? saneado
    : `${saneado.slice(0, MAX_RESPUESTA_CHARS).trimEnd()}...`;
}

/**
 * Convierte lo que devolvio el modelo en algo seguro de mostrar. Las pantallas
 * que no sean del rol se descartan: el frontend dibuja los enlaces desde el
 * catalogo, nunca desde el texto del modelo. Si el JSON no es valido se
 * muestra el texto saneado sin enlaces.
 */
export function procesarSalida(
  contenido: string,
  rol: RolConGuia,
): SalidaDelAsistente | null {
  let respuesta = '';
  let pantallas: string[] = [];
  let estructurada = false;

  try {
    const inicio = contenido.indexOf('{');
    const fin = contenido.lastIndexOf('}');
    const json: unknown = JSON.parse(
      inicio >= 0 && fin > inicio
        ? contenido.slice(inicio, fin + 1)
        : contenido,
    );
    if (json && typeof json === 'object') {
      const o = json as { respuesta?: unknown; pantallas?: unknown };
      if (typeof o.respuesta === 'string') {
        respuesta = o.respuesta;
        estructurada = true;
        if (Array.isArray(o.pantallas)) {
          pantallas = o.pantallas.filter(
            (id): id is string =>
              typeof id === 'string' &&
              IDS_DE_PANTALLAS.has(id) &&
              Boolean(pantallaPorId(id)?.roles.includes(rol)),
          );
        }
      }
    }
  } catch {
    respuesta = contenido;
  }

  if (!estructurada && !respuesta) respuesta = contenido;

  const texto = limpiarTexto(respuesta, rol);
  if (!texto) return null;
  return {
    respuesta: texto,
    pantallas: [...new Set(pantallas)].slice(0, 3),
    estructurada,
  };
}

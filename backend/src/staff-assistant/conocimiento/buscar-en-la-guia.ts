import { normalizeForMatch, palabrasDe } from '../../ai/ai-guardrails';
import { seccionesDelRol } from './conocimiento-por-rol';
import type { RolConGuia, Seccion } from './tipos';

/** Palabras vacias que no distinguen una seccion de otra. */
const VACIAS = new Set([
  'el',
  'la',
  'los',
  'las',
  'un',
  'una',
  'de',
  'del',
  'en',
  'y',
  'o',
  'a',
  'que',
  'como',
  'donde',
  'por',
  'para',
  'mi',
  'mis',
  'se',
  'es',
  'con',
  'al',
  'lo',
  'si',
  'no',
  'puedo',
  'hago',
  'hay',
]);

function terminos(consulta: string): string[] {
  return [...palabrasDe(consulta)].filter(
    (p) => p.length > 2 && !VACIAS.has(p),
  );
}

/** Raiz laxa: "abrir" coincide con "abrirlo" y "jornadas" con "jornada". */
function coincide(palabra: string, texto: string): boolean {
  const raiz =
    palabra.length > 5 ? palabra.slice(0, palabra.length - 1) : palabra;
  return texto.includes(raiz);
}

function puntuar(seccion: Seccion, claves: string[]): number {
  const titulo = normalizeForMatch(seccion.titulo);
  const palabrasClave = seccion.palabrasClave.map(normalizeForMatch);
  const cuerpo = normalizeForMatch(seccion.texto);
  let total = 0;
  for (const clave of claves) {
    if (coincide(clave, titulo)) total += 4;
    if (palabrasClave.some((k) => coincide(clave, k) || k.includes(clave))) {
      total += 3;
    }
    if (coincide(clave, cuerpo)) total += 1;
  }
  return total;
}

/**
 * Busqueda determinista sobre la guia del rol. Es el respaldo cuando la IA no
 * responde y el buscador de la pantalla de ayuda: no necesita proveedor.
 */
export function buscarEnLaGuia(
  rol: RolConGuia,
  consulta: string,
  limite = 3,
): Seccion[] {
  const claves = terminos(consulta);
  if (claves.length === 0) return [];
  return seccionesDelRol(rol)
    .map((seccion) => ({ seccion, puntos: puntuar(seccion, claves) }))
    .filter((r) => r.puntos > 0)
    .sort((a, b) => b.puntos - a.puntos)
    .slice(0, limite)
    .map((r) => r.seccion);
}

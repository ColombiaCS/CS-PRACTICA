/** Referidos que admite un ciclo: tres amigos y vuelta a empezar. */
export const REFERIDOS_POR_CICLO = 3;

/** Tipo del beneficio que premia un ciclo completo; el numero distingue ciclos. */
export const prefijoDeBeneficio = 'referidos_';

/** Dias que el cliente tiene para usar el servicio gratis desde que se otorga. */
export const DIAS_DE_VIGENCIA_REFERIDOS = 90;

/** Alfabeto del codigo: sin 0/O ni 1/I/L, para no confundirse al dictarlo. */
const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** Largo del codigo de referido. */
export const LARGO_DEL_CODIGO = 8;

/** Codigo aleatorio legible. `azar` devuelve un entero en [0, n). */
export function generarCodigo(azar: (n: number) => number): string {
  let codigo = '';
  for (let i = 0; i < LARGO_DEL_CODIGO; i++) {
    codigo += ALFABETO[azar(ALFABETO.length)];
  }
  return codigo;
}

/** Lo que se acepta como codigo: se normaliza antes de buscarlo. */
export function normalizarCodigo(crudo: string): string | null {
  const limpio = crudo.trim().toUpperCase().replace(/[\s-]/g, '');
  return new RegExp(`^[${ALFABETO}]{${LARGO_DEL_CODIGO}}$`).test(limpio)
    ? limpio
    : null;
}

/**
 * Cuanto le queda al referidor del ciclo en curso.
 *
 * `enCiclo` son los referidos que todavia no contaron para un premio. Con tres
 * no se admite uno mas hasta que los tres terminen su servicio y el premio se
 * otorgue: quien los refirio no puede acumular amigos sin que ninguno cierre.
 */
export function cupoDelCiclo(enCiclo: number): {
  usados: number;
  maximo: number;
  disponibles: number;
} {
  const usados = Math.max(0, enCiclo);
  return {
    usados,
    maximo: REFERIDOS_POR_CICLO,
    disponibles: Math.max(0, REFERIDOS_POR_CICLO - usados),
  };
}

/** Un ciclo se premia cuando sus tres referidos ya cuadraron su servicio. */
export function cicloCompleto(cuadradosSinPremiar: number): boolean {
  return cuadradosSinPremiar >= REFERIDOS_POR_CICLO;
}

/**
 * Porcentaje de descuento de un beneficio, acotado por su tope en pesos.
 *
 * El beneficio de referidos dice 100 %, pero con un tope: sobre una base grande
 * el descuento no puede pasar de `tope`. Se traduce a un porcentaje que, aplicado
 * a la base, nunca supera el tope; va truncado a dos decimales (como lo guarda el
 * servicio) para que el redondeo jamas lo haga pasarse. Sin tope, o con una base
 * que no lo alcanza, el porcentaje queda como esta.
 */
export function porcentajeConTope(
  porcentaje: number,
  base: number,
  tope: number | null | undefined,
): number {
  if (!Number.isFinite(porcentaje) || porcentaje <= 0) return 0;
  const acotado = Math.min(porcentaje, 100);
  if (tope == null || !Number.isFinite(tope) || tope <= 0) return acotado;
  if (!Number.isFinite(base) || base <= 0) return acotado;
  const descuento = (base * acotado) / 100;
  if (descuento <= tope) return acotado;
  return Math.floor((tope / base) * 10_000) / 100;
}

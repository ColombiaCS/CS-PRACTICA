/**
 * Rutas de las pantallas de cortes y dinero segun el area que las muestra.
 *
 * Los mismos componentes sirven al panel de admin y al area de solo lectura del
 * auditor, pero cada area cuelga sus paginas de sitios distintos: las del admin
 * usan los nombres historicos (`liquidations`) y las del auditor los de su
 * menu (`cortes`). Una sola fuente evita que un enlace lleve a un area ajena.
 */
export interface RutasDeDinero {
  /** Hoja de corte de todas las personas. */
  cortes: string;
  /** Corte de una empleada, con su periodo. */
  corte: (id: string, startDate: string, endDate: string) => string;
  /** Listado del panel de dinero. */
  dinero: (startDate: string, endDate: string) => string;
  /** Ficha de dinero de una persona. */
  ficha: (id: string, startDate: string, endDate: string) => string;
}

export function rutasDeDinero(rutaBase = "/admin"): RutasDeDinero {
  const periodo = (startDate: string, endDate: string) =>
    `start=${startDate}&end=${endDate}`;
  const esAuditor = rutaBase === "/auditor";
  const cortes = `${rutaBase}/${esAuditor ? "cortes" : "liquidations"}`;
  return {
    cortes,
    corte: (id, startDate, endDate) =>
      `${cortes}/${id}?${periodo(startDate, endDate)}`,
    dinero: (startDate, endDate) =>
      `${rutaBase}/dinero?${periodo(startDate, endDate)}`,
    ficha: (id, startDate, endDate) =>
      `${rutaBase}/dinero/${id}?${periodo(startDate, endDate)}`,
  };
}

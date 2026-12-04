/**
 * Rutas de las pantallas de dinero segun el area que las muestra.
 *
 * Los mismos componentes sirven al panel de admin y al area de solo lectura del
 * auditor; cada area cuelga sus paginas de sitios distintos. Una sola fuente
 * evita que un enlace lleve a un area ajena.
 *
 * El corte de una empleada ya no tiene pantalla propia: es la seccion
 * "servicios" de su ficha. Las rutas viejas (`/admin/liquidations`,
 * `/auditor/cortes`) siguen existiendo solo para redirigir, y asi no se rompen
 * los enlaces guardados.
 */
export type PestanaDeDinero = "empleadas" | "choferes" | "equipos";

export type SeccionDeFicha =
  | "cuenta"
  | "servicios"
  | "efectivo"
  | "deudas"
  | "rendimiento";

export const SECCIONES_DE_FICHA: SeccionDeFicha[] = [
  "cuenta",
  "servicios",
  "efectivo",
  "deudas",
  "rendimiento",
];

export const PESTANAS_DE_DINERO: PestanaDeDinero[] = [
  "empleadas",
  "choferes",
  "equipos",
];

export function pestanaValida(valor?: string): PestanaDeDinero {
  return PESTANAS_DE_DINERO.find((pestana) => pestana === valor) ?? "empleadas";
}

export function seccionValida(valor?: string): SeccionDeFicha {
  return SECCIONES_DE_FICHA.find((seccion) => seccion === valor) ?? "cuenta";
}

export interface RutasDeDinero {
  /** Listado unico; la pestana y el jefe son opcionales. */
  dinero: (
    startDate: string,
    endDate: string,
    opciones?: { pestana?: PestanaDeDinero; jefe?: string },
  ) => string;
  /** Ficha de dinero de una empleada, en la seccion que se pida. */
  ficha: (
    id: string,
    startDate: string,
    endDate: string,
    seccion?: SeccionDeFicha,
  ) => string;
  /** Ficha de dinero de un chofer. */
  chofer: (id: string, startDate: string, endDate: string) => string;
}

export function rutasDeDinero(rutaBase = "/admin"): RutasDeDinero {
  const periodo = (startDate: string, endDate: string) =>
    `start=${startDate}&end=${endDate}`;
  const esAuditor = rutaBase === "/auditor";
  return {
    dinero: (startDate, endDate, opciones = {}) => {
      const extra = [
        opciones.pestana && opciones.pestana !== "empleadas"
          ? `&tab=${opciones.pestana}`
          : "",
        opciones.jefe ? `&jefe=${encodeURIComponent(opciones.jefe)}` : "",
      ].join("");
      return `${rutaBase}/dinero?${periodo(startDate, endDate)}${extra}`;
    },
    ficha: (id, startDate, endDate, seccion) =>
      `${rutaBase}/dinero/${id}?${periodo(startDate, endDate)}${
        seccion && seccion !== "cuenta" ? `&seccion=${seccion}` : ""
      }`,
    // El perfil del chofer vive en el panel de admin (P5); el auditor, que no
    // tiene ese perfil, abre una pagina propia colgada de su dinero.
    chofer: (id, startDate, endDate) =>
      esAuditor
        ? `/auditor/dinero/chofer/${id}?${periodo(startDate, endDate)}`
        : `/admin/drivers/${id}?${periodo(startDate, endDate)}`,
  };
}

/**
 * Roles que tienen guia. El cliente no esta: no usa estos paneles.
 *
 * El auditor tiene guia pero no asistente de IA: la ruta de preguntas no lo
 * nombra, de modo que su acceso sigue siendo de solo lectura.
 */
export const ROLES_CON_GUIA = [
  'admin',
  'jefe',
  'empleada',
  'chofer',
  'auditor',
] as const;
export type RolConGuia = (typeof ROLES_CON_GUIA)[number];

/** Roles que ademas pueden preguntarle al asistente de IA. */
export const ROLES_CON_ASISTENTE = [
  'admin',
  'jefe',
  'empleada',
  'chofer',
] as const;
export type RolConAsistente = (typeof ROLES_CON_ASISTENTE)[number];

/** Una pantalla del panel: la lista blanca de enlaces que puede devolver el asistente. */
export interface Pantalla {
  id: string;
  /** Ruta tal como la abre el navegador; siempre existe en `catalogo-cs/app`. */
  ruta: string;
  titulo: string;
  roles: readonly RolConGuia[];
  descripcion: string;
}

/** Un bloque de la guia: lo que se busca, se muestra y se manda al modelo. */
export interface Seccion {
  id: string;
  titulo: string;
  texto: string;
  roles: readonly RolConGuia[];
  /** Ids del catalogo de pantallas a las que remite la seccion. */
  pantallas: readonly string[];
  palabrasClave: readonly string[];
}

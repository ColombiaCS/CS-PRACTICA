import { GLOSARIO } from './glosario';
import { GUIA_ADMIN } from './guias/admin';
import { GUIA_AUDITOR } from './guias/auditor';
import { GUIA_CHOFER } from './guias/chofer';
import { GUIA_EMPLEADA } from './guias/empleada';
import { GUIA_JEFE } from './guias/jefe';
import { pantallaPorId, pantallasDelRol } from './pantallas';
import { REGLAS_DEL_NEGOCIO } from './reglas-del-negocio';
import type { RolConGuia, Seccion } from './tipos';

/**
 * Se sube con cada cambio del contenido y viaja en el registro de consultas:
 * asi se sabe con que version de la guia se dio una respuesta.
 */
export const VERSION_DEL_CONOCIMIENTO = 1;

const GUIAS: Record<RolConGuia, readonly Seccion[]> = {
  admin: GUIA_ADMIN,
  jefe: GUIA_JEFE,
  empleada: GUIA_EMPLEADA,
  chofer: GUIA_CHOFER,
  auditor: GUIA_AUDITOR,
};

/** Tope de caracteres del conocimiento por rol (unos 4 por token). */
export const PRESUPUESTO_DE_CARACTERES: Record<RolConGuia, number> = {
  admin: 40_000,
  jefe: 24_000,
  empleada: 16_000,
  chofer: 12_000,
  auditor: 12_000,
};

/**
 * Secciones de un rol: su guia, mas las reglas y el glosario que lo nombran.
 * Un rol jamas recibe una seccion que no lo nombre.
 */
export function seccionesDelRol(rol: RolConGuia): Seccion[] {
  const propias = GUIAS[rol];
  const comunes = [...REGLAS_DEL_NEGOCIO, ...GLOSARIO].filter((s) =>
    s.roles.includes(rol),
  );
  // Una regla comun a admin y jefe remite a la pantalla de cada uno: se queda
  // con las del rol para no ofrecer un enlace que su panel no tiene.
  return [...propias, ...comunes].map((s) => ({
    ...s,
    pantallas: s.pantallas.filter((id) =>
      pantallaPorId(id)?.roles.includes(rol),
    ),
  }));
}

/** Texto que se manda al modelo como contexto: catalogo de pantallas y secciones. */
export function textoDelConocimiento(rol: RolConGuia): string {
  const pantallas = pantallasDelRol(rol)
    .map((p) => `- ${p.id}: ${p.titulo}. ${p.descripcion}`)
    .join('\n');
  const secciones = seccionesDelRol(rol)
    .map((s) => `## ${s.titulo}\n${s.texto}`)
    .join('\n\n');
  return `PANTALLAS DISPONIBLES (id: titulo)\n${pantallas}\n\nGUIA\n${secciones}`;
}

/**
 * Estado del tutorial de primer uso, compartido por el proveedor y las
 * paginas de ajustes. Es logica pura: sin red ni DOM, para poder probarla.
 *
 * Se guarda en el servidor (ajuste `tutorial_portal`, un mapa por rol) y no en
 * el navegador, porque el personal cambia de telefono y el recorrido no debe
 * repetirse por eso. Al subir `VERSION_DEL_TUTORIAL` de un rol, quien ya lo vio
 * lo vuelve a ver completo.
 */

export type RolConTutorial = "chofer" | "empleada" | "jefe";
export type ComoSeCerro = "completado" | "omitido";

export type TutorialVisto = { version: number; como: ComoSeCerro; en: string };
export type TutorialPorRol = Partial<Record<RolConTutorial, TutorialVisto>>;

export const VERSION_DEL_TUTORIAL: Record<RolConTutorial, number> = {
  chofer: 1,
  empleada: 1,
  jefe: 1,
};

/** Pantalla de inicio de cada rol: unico sitio donde el recorrido se abre solo. */
const INICIO_DEL_ROL: Record<RolConTutorial, string> = {
  chofer: "/chofer/portal",
  empleada: "/empleada/portal",
  jefe: "/jefe",
};

export function esRolConTutorial(rol: unknown): rol is RolConTutorial {
  return rol === "chofer" || rol === "empleada" || rol === "jefe";
}

export function inicioDelRol(rol: RolConTutorial): string {
  return INICIO_DEL_ROL[rol];
}

/**
 * Lee lo que devolvio el servidor. Es tolerante a proposito: el backend
 * contesta `null` cuando nunca se guardo nada y el doble de pruebas contesta
 * `[]`; cualquier forma inesperada cuenta como "no visto" y nunca lanza.
 */
export function leerTutorialVisto(valor: unknown): TutorialPorRol {
  if (typeof valor !== "object" || valor === null || Array.isArray(valor)) {
    return {};
  }
  const resultado: TutorialPorRol = {};
  for (const rol of Object.keys(VERSION_DEL_TUTORIAL) as RolConTutorial[]) {
    const entrada = (valor as Record<string, unknown>)[rol];
    if (typeof entrada !== "object" || entrada === null) continue;
    const { version, como, en } = entrada as Record<string, unknown>;
    if (
      typeof version === "number" &&
      Number.isInteger(version) &&
      version >= 1 &&
      (como === "completado" || como === "omitido") &&
      typeof en === "string"
    ) {
      resultado[rol] = { version, como, en };
    }
  }
  return resultado;
}

/** Hay que mostrarlo si nunca se vio o si se vio una version anterior. */
export function debeMostrarse(rol: RolConTutorial, visto: TutorialPorRol): boolean {
  const entrada = visto[rol];
  return !entrada || entrada.version < VERSION_DEL_TUTORIAL[rol];
}

/**
 * Devuelve el mapa completo con este rol marcado. El `PUT` reemplaza el valor
 * entero, asi que se parte de lo ya guardado para no borrar el de otros roles
 * (el admin que tambien es jefe, por ejemplo).
 */
export function marcarVisto(
  actual: TutorialPorRol,
  rol: RolConTutorial,
  como: ComoSeCerro,
  ahora: Date = new Date(),
): TutorialPorRol {
  return {
    ...actual,
    [rol]: { version: VERSION_DEL_TUTORIAL[rol], como, en: ahora.toISOString() },
  };
}

/** Respaldo local por usuario, para cuando el servidor no deja guardar. */
export function claveDeRespaldo(usuarioId: string): string {
  return `cs-tutorial:${usuarioId}`;
}

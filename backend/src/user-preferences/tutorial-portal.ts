import { BadRequestException } from '@nestjs/common';

/**
 * Forma del ajuste `tutorial_portal`: el recorrido de primer uso que ve cada
 * persona del personal, uno por rol.
 *
 * El `PUT` reemplaza el valor completo, asi que el cliente fusiona antes de
 * guardar. Aqui solo se comprueba la forma: sin validar, esta clave aceptaria
 * cualquier objeto de hasta 16 KB y un cliente manipulado podria dejar basura
 * que luego rompa la lectura del tutorial.
 */
export const ROLES_CON_TUTORIAL = ['chofer', 'empleada', 'jefe'] as const;
export const FORMAS_DE_CERRAR_TUTORIAL = ['completado', 'omitido'] as const;

const VERSION_MAXIMA = 999;

export function validarTutorialPortal(value: Record<string, unknown>): void {
  for (const [rol, entrada] of Object.entries(value ?? {})) {
    if (!(ROLES_CON_TUTORIAL as readonly string[]).includes(rol)) {
      throw new BadRequestException(`Rol sin tutorial: ${rol}`);
    }
    if (
      typeof entrada !== 'object' ||
      entrada === null ||
      Array.isArray(entrada)
    ) {
      throw new BadRequestException(`El tutorial de ${rol} no es valido`);
    }
    const { version, como, en } = entrada as Record<string, unknown>;
    if (
      typeof version !== 'number' ||
      !Number.isInteger(version) ||
      version < 1 ||
      version > VERSION_MAXIMA
    ) {
      throw new BadRequestException(`Version de tutorial invalida en ${rol}`);
    }
    if (
      typeof como !== 'string' ||
      !(FORMAS_DE_CERRAR_TUTORIAL as readonly string[]).includes(como)
    ) {
      throw new BadRequestException(`Cierre de tutorial invalido en ${rol}`);
    }
    if (typeof en !== 'string' || Number.isNaN(Date.parse(en))) {
      throw new BadRequestException(`Fecha de tutorial invalida en ${rol}`);
    }
  }
}

import { SetMetadata } from '@nestjs/common';

export const ESCRITURA_DEL_AUDITOR_KEY = 'escrituraPermitidaAlAuditor';

/**
 * Marca una ruta (o un controller) que el auditor puede llamar aunque escriba.
 * Solo es para su propia cuenta (contraseña y perfil): todo lo demas queda
 * cerrado a escritura por `SoloLecturaDelAuditor`.
 */
export const EscrituraPermitidaAlAuditor = () =>
  SetMetadata(ESCRITURA_DEL_AUDITOR_KEY, true);

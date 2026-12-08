import { SetMetadata } from '@nestjs/common';

export const SIN_EXIGIR_ACCESO_DE_CLIENTE_KEY = 'sinExigirAccesoDeCliente';

/**
 * Marca una ruta (o un controller) que un cliente SIN acceso concedido puede
 * llamar: su propia cuenta, para ver su estado y verificar telefono y correo.
 *
 * La regla es cerrada por defecto: toda ruta autenticada rechaza al cliente que
 * no tiene el acceso concedido, asi que una ruta nueva nace bloqueada y solo se
 * abre con esta marca. Cada exencion esta fijada por nombre en
 * `auth/cliente-exige-acceso.spec.ts`; anadir una obliga a editar esa prueba.
 */
export const SinExigirAccesoDeCliente = () =>
  SetMetadata(SIN_EXIGIR_ACCESO_DE_CLIENTE_KEY, true);

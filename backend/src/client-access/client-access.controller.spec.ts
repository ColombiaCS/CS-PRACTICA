import { PATH_METADATA } from '@nestjs/common/constants';
import { ROLES_KEY } from '../auth/decorators/roles.decorator';
import { ClientAccessController } from './client-access.controller';

/*
 * Reparto de poderes del acceso exclusivo: solo el admin escribe, el auditor
 * lee y el jefe no tiene ninguna ruta aqui (ve el estado en la ficha del
 * cliente). Se fija por nombre para que una ruta nueva no herede permisos.
 */
describe('ClientAccessController: roles por ruta', () => {
  const rutas = Object.getOwnPropertyNames(ClientAccessController.prototype)
    .filter((clave) => clave !== 'constructor')
    .map((clave) => {
      const handler = (
        ClientAccessController.prototype as unknown as Record<string, object>
      )[clave];
      return {
        clave,
        ruta: Reflect.getMetadata(PATH_METADATA, handler) as string,
        roles: Reflect.getMetadata(ROLES_KEY, handler) as string[] | undefined,
      };
    });

  it('las escrituras son solo del admin', () => {
    const escrituras = rutas
      .filter((r) =>
        ['actualizarAjustes', 'conceder', 'rechazar', 'revocar'].includes(
          r.clave,
        ),
      )
      .map((r) => [r.clave, r.roles]);
    expect(escrituras).toEqual([
      ['actualizarAjustes', ['admin']],
      ['conceder', ['admin']],
      ['rechazar', ['admin']],
      ['revocar', ['admin']],
    ]);
  });

  it('las lecturas son del admin y el auditor, nunca del jefe ni del cliente', () => {
    for (const clave of ['ajustes', 'solicitudes', 'historial']) {
      expect(rutas.find((r) => r.clave === clave)?.roles).toEqual([
        'admin',
        'auditor',
      ]);
    }
  });

  it('la unica ruta sin rol es el modo publico', () => {
    expect(rutas.filter((r) => !r.roles).map((r) => r.clave)).toEqual(['modo']);
  });
});

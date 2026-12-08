import { PATH_METADATA } from '@nestjs/common/constants';
import { ROLES_KEY } from '../auth/decorators/roles.decorator';
import { StaffAssistantController } from './staff-assistant.controller';

/*
 * Reparto de poderes del asistente: la guia es lectura abierta al auditor,
 * preguntar y valorar no lo nombran (su acceso sigue siendo de solo lectura) y
 * leer las consultas guardadas es solo del admin. Ninguna ruta nombra al cliente.
 */
describe('StaffAssistantController: roles por ruta', () => {
  const rutas = Object.getOwnPropertyNames(StaffAssistantController.prototype)
    .filter((clave) => clave !== 'constructor')
    .map((clave) => {
      const handler = (
        StaffAssistantController.prototype as unknown as Record<string, object>
      )[clave];
      return {
        clave,
        ruta: Reflect.getMetadata(PATH_METADATA, handler) as string,
        roles: Reflect.getMetadata(ROLES_KEY, handler) as string[] | undefined,
      };
    });

  const rolesDe = (clave: string) =>
    rutas.find((r) => r.clave === clave)?.roles;

  it('toda ruta declara roles', () => {
    expect(rutas.filter((r) => !r.roles)).toEqual([]);
  });

  it('la guia incluye al auditor', () => {
    expect(rolesDe('guia')).toEqual([
      'admin',
      'jefe',
      'empleada',
      'chofer',
      'auditor',
    ]);
  });

  it('preguntar y valorar no incluyen al auditor ni al cliente', () => {
    for (const clave of ['preguntar', 'valorar']) {
      expect(rolesDe(clave)).toEqual(['admin', 'jefe', 'empleada', 'chofer']);
    }
  });

  it('las consultas guardadas son solo del admin', () => {
    expect(rolesDe('consultas')).toEqual(['admin']);
  });
});

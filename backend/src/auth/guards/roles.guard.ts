import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { Usuarios } from '../../users/entities/user.entity';

/**
 * Roles que solo entran donde la ruta los nombra. Sin esto, cualquier metodo
 * del personal que olvidara su @Roles quedaria abierto a las cuentas de
 * cliente (que cualquiera crea registrandose) y al auditor (que debe ver solo
 * cortes y dinero, no el resto del panel).
 */
export const ROLES_SOLO_DONDE_SE_NOMBRAN = ['cliente', 'auditor'];

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<string[]>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );
    const { user } = context.switchToHttp().getRequest<{ user?: Usuarios }>();
    if (!requiredRoles) {
      return !ROLES_SOLO_DONDE_SE_NOMBRAN.includes(user?.rol ?? '');
    }
    if (!user) {
      return false;
    }
    return requiredRoles.includes(user.rol);
  }
}

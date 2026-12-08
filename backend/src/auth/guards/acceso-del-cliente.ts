import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import {
  CODIGO_ACCESO_INACTIVO,
  EstadoDeAcceso,
} from '../../client-access/acceso-del-cliente.constants';
import { SIN_EXIGIR_ACCESO_DE_CLIENTE_KEY } from '../decorators/sin-exigir-acceso-de-cliente.decorator';
import type { Usuarios } from '../../users/entities/user.entity';

/**
 * Lo que `JwtStrategy.validate` adjunta al usuario cuando es cliente: el estado
 * de su ficha leido en esa misma peticion. Es `null` si no tiene ficha.
 */
export type UsuarioAutenticado = Usuarios & {
  accesoCliente?: EstadoDeAcceso | null;
};

/**
 * Tercera barrera de `JwtAuthGuard`: un cliente solo pasa si su acceso esta
 * concedido, salvo en las rutas marcadas con `@SinExigirAccesoDeCliente()`.
 *
 * Es una clase pura para probarla sin levantar passport. Al personal (admin,
 * jefe, empleada, chofer, auditor) no le afecta. El estado se lee en cada
 * peticion, asi que revocar corta al cliente aunque su token siga vigente.
 */
export class AccesoDelCliente {
  constructor(private readonly reflector: Reflector) {}

  verificar(context: ExecutionContext): void {
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: UsuarioAutenticado }>();
    const user = request.user;
    if (user?.rol !== 'cliente') return;
    if (user.accesoCliente === 'concedido') return;

    const exenta = this.reflector.getAllAndOverride<boolean | undefined>(
      SIN_EXIGIR_ACCESO_DE_CLIENTE_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (exenta) return;

    throw new ForbiddenException({
      statusCode: 403,
      codigo: CODIGO_ACCESO_INACTIVO,
      message: 'Tu acceso no está activo',
    });
  }
}

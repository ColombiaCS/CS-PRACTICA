import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { ESCRITURA_DEL_AUDITOR_KEY } from '../decorators/escritura-del-auditor.decorator';

const METODOS_DE_LECTURA = ['GET', 'HEAD', 'OPTIONS'];

/**
 * Segunda barrera del perfil de auditor: aunque una ruta de escritura le
 * nombrara el rol por error, aqui se corta por metodo HTTP. Es una clase pura
 * para probarla sin levantar el guard de passport.
 */
export class SoloLecturaDelAuditor {
  constructor(private readonly reflector: Reflector) {}

  verificar(context: ExecutionContext): void {
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: { rol?: string } }>();
    if (request.user?.rol !== 'auditor') return;
    if (METODOS_DE_LECTURA.includes(request.method)) return;

    const permitida = this.reflector.getAllAndOverride<boolean | undefined>(
      ESCRITURA_DEL_AUDITOR_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (permitida) return;

    throw new ForbiddenException('El perfil de auditor es de solo lectura');
  }
}

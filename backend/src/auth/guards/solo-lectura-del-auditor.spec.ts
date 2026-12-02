import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SoloLecturaDelAuditor } from './solo-lectura-del-auditor';

function contexto(rol: string, method: string): ExecutionContext {
  return {
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => ({ user: { rol }, method }) }),
  } as unknown as ExecutionContext;
}

function barrera(marca?: boolean): SoloLecturaDelAuditor {
  const reflector = { getAllAndOverride: () => marca } as unknown as Reflector;
  return new SoloLecturaDelAuditor(reflector);
}

describe('SoloLecturaDelAuditor', () => {
  it.each(['POST', 'PATCH', 'PUT', 'DELETE'])(
    'corta %s del auditor con 403',
    (metodo) => {
      expect(() => barrera().verificar(contexto('auditor', metodo))).toThrow(
        ForbiddenException,
      );
    },
  );

  it.each(['GET', 'HEAD', 'OPTIONS'])('deja pasar %s', (metodo) => {
    expect(() =>
      barrera().verificar(contexto('auditor', metodo)),
    ).not.toThrow();
  });

  it('deja pasar la escritura marcada como permitida', () => {
    expect(() =>
      barrera(true).verificar(contexto('auditor', 'PATCH')),
    ).not.toThrow();
  });

  it.each(['admin', 'jefe', 'empleada', 'chofer'])('no afecta a %s', (rol) => {
    expect(() => barrera().verificar(contexto(rol, 'POST'))).not.toThrow();
  });
});

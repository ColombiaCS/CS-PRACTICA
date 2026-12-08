import { ForbiddenException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SinExigirAccesoDeCliente } from '../decorators/sin-exigir-acceso-de-cliente.decorator';
import { AccesoDelCliente } from './acceso-del-cliente';

class RutaCerrada {
  listar() {
    return 1;
  }
}

class RutaDeCuenta {
  @SinExigirAccesoDeCliente()
  yo() {
    return 1;
  }
}

@SinExigirAccesoDeCliente()
class ClaseDeCuenta {
  yo() {
    return 1;
  }
}

function contexto(
  clase: new () => object,
  clave: string,
  user: object | undefined,
): ExecutionContext {
  return {
    getHandler: () => (clase.prototype as Record<string, () => unknown>)[clave],
    getClass: () => clase,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

describe('AccesoDelCliente', () => {
  const guard = new AccesoDelCliente(new Reflector());

  it.each(['en_espera', 'rechazado', 'revocado', null, undefined])(
    'corta al cliente con el acceso %s con el codigo para el frontend',
    (acceso) => {
      const ctx = contexto(RutaCerrada, 'listar', {
        rol: 'cliente',
        accesoCliente: acceso,
      });
      let error: unknown;
      try {
        guard.verificar(ctx);
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(ForbiddenException);
      expect((error as ForbiddenException).getResponse()).toMatchObject({
        codigo: 'ACCESO_CLIENTE_INACTIVO',
      });
    },
  );

  it('deja pasar al cliente con el acceso concedido', () => {
    const ctx = contexto(RutaCerrada, 'listar', {
      rol: 'cliente',
      accesoCliente: 'concedido',
    });
    expect(() => guard.verificar(ctx)).not.toThrow();
  });

  it('respeta la exencion marcada en la ruta o en la clase', () => {
    const user = { rol: 'cliente', accesoCliente: 'revocado' };
    expect(() =>
      guard.verificar(contexto(RutaDeCuenta, 'yo', user)),
    ).not.toThrow();
    expect(() =>
      guard.verificar(contexto(ClaseDeCuenta, 'yo', user)),
    ).not.toThrow();
  });

  it.each(['admin', 'jefe', 'empleada', 'chofer', 'auditor'])(
    'no afecta a %s',
    (rol) => {
      expect(() =>
        guard.verificar(contexto(RutaCerrada, 'listar', { rol })),
      ).not.toThrow();
    },
  );

  it('sin usuario no hace nada: autenticar es cosa de passport', () => {
    expect(() =>
      guard.verificar(contexto(RutaCerrada, 'listar', undefined)),
    ).not.toThrow();
  });
});

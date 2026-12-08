import { readdirSync, statSync } from 'fs';
import { join } from 'path';
import { ForbiddenException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from './decorators/roles.decorator';
import { SIN_EXIGIR_ACCESO_DE_CLIENTE_KEY } from './decorators/sin-exigir-acceso-de-cliente.decorator';
import { AccesoDelCliente } from './guards/acceso-del-cliente';
import { JwtAuthGuard } from './guards/jwt-auth.guard';

/*
 * Invariante del acceso exclusivo: la regla es cerrada por defecto. Se recorren
 * todos los controllers del repo para comprobar dos cosas:
 *  1. toda ruta autenticada rechaza al cliente sin acceso concedido, salvo las
 *     exentas, que estan fijadas por nombre mas abajo;
 *  2. toda ruta que nombra al cliente en @Roles pasa por JwtAuthGuard, que es
 *     donde se aplica la regla (sin el, una ruta de cliente quedaria abierta).
 * Anadir una exencion obliga a editar este archivo, y se vera en la revision.
 */
function controllers(dir: string): string[] {
  return readdirSync(dir).flatMap((nombre) => {
    const ruta = join(dir, nombre);
    if (statSync(ruta).isDirectory()) return controllers(ruta);
    return nombre.endsWith('.controller.ts') ? [ruta] : [];
  });
}

type Ruta = {
  nombre: string;
  clase: string;
  clave: string;
  controller: { prototype: object; name: string };
  handler: () => unknown;
  conJwt: boolean;
  roles: string[] | undefined;
  exenta: boolean;
  exentaPorClase: boolean;
};

const EXENTAS_POR_CLASE = [
  'ClientAccountsController',
  'NotificationsController',
  'UserPreferencesController',
];
const EXENTAS_POR_RUTA = ['AuthController.me'];

describe('Invariante: el cliente sin acceso concedido queda fuera', () => {
  const rutas: Ruta[] = [];

  beforeAll(() => {
    for (const archivo of controllers(join(__dirname, '..'))) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const modulo = require(archivo) as Record<string, unknown>;
      for (const exportado of Object.values(modulo)) {
        if (typeof exportado !== 'function' || !exportado.prototype) continue;
        const controller = exportado as unknown as {
          prototype: Record<string, unknown>;
          name: string;
        };
        for (const clave of Object.getOwnPropertyNames(controller.prototype)) {
          const handler = controller.prototype[clave];
          if (typeof handler !== 'function') continue;
          if (Reflect.getMetadata(METHOD_METADATA, handler) === undefined) {
            continue;
          }
          const guards = [
            ...((Reflect.getMetadata(GUARDS_METADATA, handler) as unknown[]) ??
              []),
            ...((Reflect.getMetadata(GUARDS_METADATA, controller) as
              unknown[] | undefined) ?? []),
          ];
          const exentaPorClase =
            Reflect.getMetadata(
              SIN_EXIGIR_ACCESO_DE_CLIENTE_KEY,
              controller,
            ) === true;
          rutas.push({
            nombre: `${controller.name}.${clave}`,
            clase: controller.name,
            clave,
            controller,
            handler: handler as () => unknown,
            conJwt: guards.includes(JwtAuthGuard),
            roles: (Reflect.getMetadata(ROLES_KEY, handler) ??
              Reflect.getMetadata(ROLES_KEY, controller)) as
              string[] | undefined,
            exentaPorClase,
            exenta:
              exentaPorClase ||
              Reflect.getMetadata(SIN_EXIGIR_ACCESO_DE_CLIENTE_KEY, handler) ===
                true,
          });
        }
      }
    }
  });

  function contexto(ruta: Ruta, acceso: string | null): ExecutionContext {
    return {
      getHandler: () => ruta.handler,
      getClass: () => ruta.controller,
      switchToHttp: () => ({
        getRequest: () => ({
          user: { rol: 'cliente', accesoCliente: acceso },
        }),
      }),
    } as unknown as ExecutionContext;
  }

  const guard = new AccesoDelCliente(new Reflector());

  it('encuentra las rutas de los controllers', () => {
    expect(rutas.length).toBeGreaterThan(100);
    expect(rutas.some((ruta) => ruta.roles?.includes('cliente'))).toBe(true);
  });

  it('toda ruta que nombra al cliente en @Roles pasa por JwtAuthGuard', () => {
    const sinGuard = rutas.filter(
      (ruta) => ruta.roles?.includes('cliente') && !ruta.conJwt,
    );
    expect(sinGuard.map((ruta) => ruta.nombre)).toEqual([]);
  });

  it('el canal SSE del cliente tambien pasa por JwtAuthGuard', () => {
    const sse = rutas.find(
      (ruta) => ruta.nombre === 'RealtimeController.sseCliente',
    );
    expect(sse?.conJwt).toBe(true);
    expect(sse?.exenta).toBe(false);
  });

  it('las unicas exenciones son las fijadas aqui', () => {
    const porClase = [
      ...new Set(
        rutas.filter((ruta) => ruta.exentaPorClase).map((ruta) => ruta.clase),
      ),
    ].sort();
    const porRuta = rutas
      .filter((ruta) => ruta.exenta && !ruta.exentaPorClase)
      .map((ruta) => ruta.nombre)
      .sort();
    expect(porClase).toEqual([...EXENTAS_POR_CLASE].sort());
    expect(porRuta).toEqual([...EXENTAS_POR_RUTA].sort());
  });

  it('ninguna ruta de cliente fuera de la cuenta queda abierta a quien no tiene acceso', () => {
    const delCliente = rutas.filter(
      (ruta) => ruta.conJwt && (!ruta.roles || ruta.roles.includes('cliente')),
    );
    const abiertas = delCliente
      .filter((ruta) => !ruta.exenta)
      .filter((ruta) => {
        for (const estado of [
          'en_espera',
          'rechazado',
          'revocado',
          null,
        ] as const) {
          try {
            guard.verificar(contexto(ruta, estado));
            return true;
          } catch (error) {
            if (!(error instanceof ForbiddenException)) throw error;
          }
        }
        return false;
      });
    expect(abiertas.map((ruta) => ruta.nombre)).toEqual([]);
    // Y hay rutas reales sometidas a la regla: la prueba no es vacua.
    expect(
      delCliente.filter(
        (ruta) => !ruta.exenta && ruta.roles?.includes('cliente'),
      ).length,
    ).toBeGreaterThan(15);
  });

  it('el cliente con acceso concedido pasa por todas las rutas', () => {
    for (const ruta of rutas) {
      expect(() => guard.verificar(contexto(ruta, 'concedido'))).not.toThrow();
    }
  });

  it('el personal no se ve afectado por la regla', () => {
    for (const rol of ['admin', 'jefe', 'empleada', 'chofer', 'auditor']) {
      const ruta = rutas[0];
      const ctx = {
        getHandler: () => ruta.handler,
        getClass: () => ruta.controller,
        switchToHttp: () => ({ getRequest: () => ({ user: { rol } }) }),
      } as unknown as ExecutionContext;
      expect(() => guard.verificar(ctx)).not.toThrow();
    }
  });
});

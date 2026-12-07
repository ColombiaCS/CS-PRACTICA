import { readdirSync, statSync } from 'fs';
import { join } from 'path';
import { METHOD_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import { ESCRITURA_DEL_AUDITOR_KEY } from './decorators/escritura-del-auditor.decorator';
import { ROLES_KEY } from './decorators/roles.decorator';
import { DisciplineController } from '../discipline/discipline.controller';
import { EmployeeReportsController } from '../employee-reports/employee-reports.controller';
import { PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import type { ExecutionContext } from '@nestjs/common';
import { RolesGuard } from './guards/roles.guard';

/*
 * Invariante del perfil de auditor: ninguna ruta que lo nombre en @Roles puede
 * escribir, salvo la marcada a proposito (su contraseña). Se
 * recorren todos los controllers del repo para que una ruta nueva no pueda
 * abrirse al auditor por descuido.
 */
function controllers(dir: string): string[] {
  return readdirSync(dir).flatMap((nombre) => {
    const ruta = join(dir, nombre);
    if (statSync(ruta).isDirectory()) return controllers(ruta);
    return nombre.endsWith('.controller.ts') ? [ruta] : [];
  });
}

const LECTURA = [RequestMethod.GET, RequestMethod.HEAD, RequestMethod.OPTIONS];

describe('Invariante: el auditor solo lee', () => {
  const rutas: Array<{
    nombre: string;
    metodo: RequestMethod;
    marca: boolean;
  }> = [];

  beforeAll(() => {
    for (const archivo of controllers(join(__dirname, '..'))) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const modulo = require(archivo) as Record<string, unknown>;
      for (const exportado of Object.values(modulo)) {
        if (typeof exportado !== 'function' || !exportado.prototype) continue;
        for (const clave of Object.getOwnPropertyNames(exportado.prototype)) {
          const handler = (exportado.prototype as Record<string, unknown>)[
            clave
          ];
          if (typeof handler !== 'function') continue;
          const metodo = Reflect.getMetadata(METHOD_METADATA, handler) as
            RequestMethod | undefined;
          if (metodo === undefined) continue;
          const roles = (Reflect.getMetadata(ROLES_KEY, handler) ??
            Reflect.getMetadata(ROLES_KEY, exportado)) as string[] | undefined;
          if (!roles?.includes('auditor')) continue;
          const marca =
            Reflect.getMetadata(ESCRITURA_DEL_AUDITOR_KEY, handler) === true ||
            Reflect.getMetadata(ESCRITURA_DEL_AUDITOR_KEY, exportado) === true;
          rutas.push({
            nombre: `${(exportado as { name: string }).name}.${clave}`,
            metodo,
            marca,
          });
        }
      }
    }
  });

  it('encuentra las rutas abiertas al auditor', () => {
    expect(rutas.length).toBeGreaterThan(5);
  });

  it('cada ruta del auditor es de lectura o lleva la marca explicita', () => {
    const infractoras = rutas.filter(
      (ruta) => !LECTURA.includes(ruta.metodo) && !ruta.marca,
    );
    expect(infractoras.map((ruta) => ruta.nombre)).toEqual([]);
  });

  it('las unicas escrituras marcadas son las de la cuenta propia', () => {
    const marcadas = rutas
      .filter((ruta) => ruta.marca && !LECTURA.includes(ruta.metodo))
      .map((ruta) => ruta.nombre)
      .sort();
    // Solo la contraseña: el perfil (nombre, telefono) tambien es escritura.
    expect(marcadas).toEqual(['UsersController.cambiarMiPassword']);
  });
});

/*
 * Reportes, quejas y calificaciones: el auditor ve todo y no mueve nada. Se
 * fijan por nombre las lecturas que se le abren y se exige que ninguna otra
 * ruta de esos dos modulos lo nombre; asi una escritura nueva no hereda su
 * acceso del @Roles de la clase.
 */
describe('Auditor: reportes, disciplina y calificaciones', () => {
  function rutasDe(controller: { prototype: object; name: string }) {
    return Object.getOwnPropertyNames(controller.prototype)
      .map((clave) => {
        const handler = (controller.prototype as Record<string, unknown>)[
          clave
        ] as object;
        const metodo = Reflect.getMetadata(METHOD_METADATA, handler) as
          RequestMethod | undefined;
        if (metodo === undefined) return null;
        const roles = (Reflect.getMetadata(ROLES_KEY, handler) ??
          Reflect.getMetadata(ROLES_KEY, controller)) as string[] | undefined;
        return {
          clave,
          metodo,
          ruta: Reflect.getMetadata(PATH_METADATA, handler) as string,
          auditor: Boolean(roles?.includes('auditor')),
        };
      })
      .filter((ruta) => ruta !== null);
  }

  it('lee los reportes de empleadas: listado, resumen, tolerancia y detalle', () => {
    const abiertas = rutasDe(EmployeeReportsController)
      .filter((ruta) => ruta.auditor)
      .map((ruta) => ruta.ruta)
      .sort();
    expect(abiertas).toEqual(
      ['/', ':id', ':id/history', 'dashboard-summary', 'tolerance'].sort(),
    );
  });

  it('lee la disciplina y las calificaciones de todo el sistema', () => {
    const abiertas = rutasDe(DisciplineController)
      .filter((ruta) => ruta.auditor)
      .map((ruta) => ruta.ruta)
      .sort();
    expect(abiertas).toEqual(
      [
        'appeals',
        'cases/:serviceId',
        'dossiers/:subjectType/:subjectId',
        'ratings',
        'ratings/employee/:employeeId',
        'ratings/employee/:employeeId/history',
        'ratings/overview',
        'reports',
        'sanctions',
      ].sort(),
    );
  });

  it.each([
    ['EmployeeReportsController', EmployeeReportsController],
    ['DisciplineController', DisciplineController],
  ])('%s: toda ruta del auditor es de lectura', (_nombre, controller) => {
    const infractoras = rutasDe(controller).filter(
      (ruta) => ruta.auditor && !LECTURA.includes(ruta.metodo),
    );
    expect(infractoras).toEqual([]);
  });

  it.each([
    ['EmployeeReportsController', EmployeeReportsController],
    ['DisciplineController', DisciplineController],
  ])(
    '%s: RolesGuard niega al auditor en cada escritura',
    (_nombre, controller) => {
      const guard = new RolesGuard(new Reflector());
      const escrituras = rutasDe(controller).filter(
        (ruta) => !LECTURA.includes(ruta.metodo),
      );
      expect(escrituras.length).toBeGreaterThan(3);
      for (const ruta of escrituras) {
        const contexto = {
          getHandler: () =>
            (controller.prototype as unknown as Record<string, () => void>)[
              ruta.clave
            ],
          getClass: () => controller,
          switchToHttp: () => ({
            getRequest: () => ({ user: { rol: 'auditor' } }),
          }),
        } as unknown as ExecutionContext;
        expect([ruta.clave, guard.canActivate(contexto)]).toEqual([
          ruta.clave,
          false,
        ]);
      }
    },
  );
});

import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { PANTALLAS } from './pantallas';

/*
 * El catalogo acopla el backend al frontend a proposito: si una pantalla se
 * renombra o se agrega y la guia no se entera, el asistente manda al personal
 * a una ruta muerta o ignora una pantalla nueva. En CI funciona porque se
 * clona el monorepo entero.
 */
const RAIZ = join(__dirname, '..', '..', '..', '..', 'catalogo-cs');

const LAYOUTS = [
  'components/admin/AdminLayoutClient.tsx',
  'components/jefe/JefeLayoutClient.tsx',
  'components/auditor/AuditorLayoutClient.tsx',
  'components/empleada/EmployeePortalView.tsx',
  'components/chofer/DriverPortalView.tsx',
];

describe('catalogo de pantallas', () => {
  it('cada ruta del catalogo tiene su pagina en catalogo-cs/app', () => {
    const faltantes = PANTALLAS.filter((p) => {
      const sub = p.ruta === '/' ? '' : p.ruta;
      return !existsSync(join(RAIZ, 'app', sub, 'page.tsx'));
    }).map((p) => p.ruta);
    expect(faltantes).toEqual([]);
  });

  it('no repite ids', () => {
    const ids = PANTALLAS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('cada enlace de los menus esta en el catalogo', () => {
    const rutas = new Set(PANTALLAS.map((p) => p.ruta));
    const sinCatalogar: string[] = [];
    for (const archivo of LAYOUTS) {
      const fuente = readFileSync(join(RAIZ, archivo), 'utf8');
      const hrefs = [
        ...fuente.matchAll(
          /href(?:=|:\s*)["'](\/(?:admin|jefe|empleada|chofer|auditor)[^"'?#]*)["']/g,
        ),
      ].map((m) => m[1]);
      for (const href of hrefs) {
        if (!rutas.has(href)) sinCatalogar.push(`${archivo}: ${href}`);
      }
    }
    expect(sinCatalogar).toEqual([]);
  });
});

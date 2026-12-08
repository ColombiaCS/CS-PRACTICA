import { buscarEnLaGuia } from './buscar-en-la-guia';

describe('buscarEnLaGuia', () => {
  it('encuentra la jornada del chofer', () => {
    const r = buscarEnLaGuia('chofer', 'como abro mi jornada');
    expect(r[0].id).toBe('chofer-jornada');
  });

  it('encuentra el transporte del jefe sin importar tildes', () => {
    const r = buscarEnLaGuia('jefe', 'detener la búsqueda de chofer');
    expect(r.map((s) => s.id)).toContain('jefe-transporte');
  });

  it('no devuelve secciones de otro rol', () => {
    const r = buscarEnLaGuia('chofer', 'dinero del personal cortes');
    for (const s of r) expect(s.roles).toContain('chofer');
  });

  it('devuelve vacio con una consulta sin terminos utiles', () => {
    expect(buscarEnLaGuia('admin', 'la de y')).toEqual([]);
  });

  it('respeta el limite', () => {
    expect(
      buscarEnLaGuia('admin', 'servicio dinero chat', 2).length,
    ).toBeLessThanOrEqual(2);
  });
});

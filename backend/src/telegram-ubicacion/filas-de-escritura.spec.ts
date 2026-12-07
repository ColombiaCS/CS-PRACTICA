import { filasDeEscritura } from './filas-de-escritura';

describe('filasDeEscritura', () => {
  it('saca las filas del par [filas, cantidad] de un UPDATE o DELETE', () => {
    expect(filasDeEscritura([[{ id: 1 }], 1])).toEqual([{ id: 1 }]);
  });

  it('un UPDATE que no toco nada es una lista vacia, no un par truthy', () => {
    expect(filasDeEscritura([[], 0])).toEqual([]);
  });

  it('una lista de filas (SELECT, INSERT) pasa tal cual', () => {
    expect(filasDeEscritura([{ id: 1 }, { id: 2 }])).toEqual([
      { id: 1 },
      { id: 2 },
    ]);
    expect(filasDeEscritura([])).toEqual([]);
  });

  it('nulo o indefinido es lista vacia', () => {
    expect(filasDeEscritura(undefined)).toEqual([]);
  });
});

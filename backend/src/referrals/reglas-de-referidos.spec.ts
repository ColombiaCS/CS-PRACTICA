import {
  cicloCompleto,
  cupoDelCiclo,
  generarCodigo,
  LARGO_DEL_CODIGO,
  normalizarCodigo,
  porcentajeConTope,
} from './reglas-de-referidos';

describe('generarCodigo', () => {
  it('arma un codigo del largo esperado sin caracteres ambiguos', () => {
    let n = 0;
    const codigo = generarCodigo((max) => n++ % max);
    expect(codigo).toHaveLength(LARGO_DEL_CODIGO);
    expect(codigo).toMatch(/^[A-HJKMNP-Z2-9]+$/);
  });
});

describe('normalizarCodigo', () => {
  it('acepta minusculas, espacios y guiones', () => {
    expect(normalizarCodigo(' abcd-2345 ')).toBe('ABCD2345');
  });

  it('rechaza lo que no puede ser un codigo', () => {
    expect(normalizarCodigo('')).toBeNull();
    expect(normalizarCodigo('ABC')).toBeNull();
    expect(normalizarCodigo('ABCD0OIL')).toBeNull();
  });
});

describe('cupoDelCiclo', () => {
  it('con menos de tres hay cupo', () => {
    expect(cupoDelCiclo(0)).toEqual({ usados: 0, maximo: 3, disponibles: 3 });
    expect(cupoDelCiclo(2).disponibles).toBe(1);
  });

  it('con tres se cierra hasta que el ciclo se premie', () => {
    expect(cupoDelCiclo(3).disponibles).toBe(0);
  });
});

describe('cicloCompleto', () => {
  it('solo cuando los tres cuadraron su servicio', () => {
    expect(cicloCompleto(2)).toBe(false);
    expect(cicloCompleto(3)).toBe(true);
  });
});

describe('porcentajeConTope', () => {
  it('sin tope queda el porcentaje', () => {
    expect(porcentajeConTope(100, 5000, null)).toBe(100);
  });

  it('si el descuento cabe en el tope no se toca', () => {
    expect(porcentajeConTope(100, 800, 1000)).toBe(100);
  });

  it('si lo pasa, baja el porcentaje para que el descuento sea el tope', () => {
    // 1000 de tope sobre 4000 de base es el 25 %.
    expect(porcentajeConTope(100, 4000, 1000)).toBe(25);
  });

  it('trunca a dos decimales para no pasarse nunca del tope', () => {
    const pct = porcentajeConTope(100, 3000, 1000);
    expect(pct).toBe(33.33);
    expect((3000 * pct) / 100).toBeLessThanOrEqual(1000);
  });

  it('un porcentaje invalido no descuenta nada', () => {
    expect(porcentajeConTope(0, 1000, 500)).toBe(0);
    expect(porcentajeConTope(Number.NaN, 1000, 500)).toBe(0);
  });

  it('nunca pasa de 100', () => {
    expect(porcentajeConTope(150, 100, null)).toBe(100);
  });
});

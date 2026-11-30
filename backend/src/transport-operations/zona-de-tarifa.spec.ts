import { buscarZona, type ZonaDeTarifa } from './zona-de-tarifa';

// Querétaro Centro y dos puntos conocidos para medir distancias reales.
const CENTRO = { lat: 20.5888, lng: -100.3899 };

function zona(extra: Partial<ZonaDeTarifa> & { nombre: string }): ZonaDeTarifa {
  return {
    id: extra.nombre,
    centroLat: CENTRO.lat,
    centroLng: CENTRO.lng,
    radioM: 1000,
    precio: 100,
    prioridad: 0,
    ...extra,
  };
}

describe('buscarZona', () => {
  it('devuelve la zona que contiene el punto', () => {
    const resultado = buscarZona(
      [zona({ nombre: 'Centro' })],
      CENTRO.lat,
      CENTRO.lng,
    );
    expect(resultado?.nombre).toBe('Centro');
  });

  it('un punto fuera de todos los radios no tiene zona', () => {
    // Cerca de 5 km al norte del centro.
    expect(
      buscarZona([zona({ nombre: 'Centro' })], CENTRO.lat + 0.045, CENTRO.lng),
    ).toBeNull();
  });

  it('sin zonas no hay resultado', () => {
    expect(buscarZona([], CENTRO.lat, CENTRO.lng)).toBeNull();
  });

  it('entre zonas que lo contienen gana la de centro mas cercano', () => {
    const ancha = zona({ nombre: 'Ciudad', radioM: 8000, precio: 150 });
    const cercana = zona({
      nombre: 'Colonia',
      centroLat: CENTRO.lat + 0.001,
      radioM: 500,
      precio: 90,
    });
    const resultado = buscarZona(
      [ancha, cercana],
      CENTRO.lat + 0.0008,
      CENTRO.lng,
    );
    expect(resultado?.nombre).toBe('Colonia');
  });

  it('a igual distancia gana la de mayor prioridad', () => {
    const a = zona({ nombre: 'A', prioridad: 1 });
    const b = zona({ nombre: 'B', prioridad: 5 });
    expect(buscarZona([a, b], CENTRO.lat, CENTRO.lng)?.nombre).toBe('B');
  });

  it('con todo igual desempata por nombre, siempre el mismo', () => {
    const a = zona({ nombre: 'Alfa' });
    const b = zona({ nombre: 'Beta' });
    expect(buscarZona([b, a], CENTRO.lat, CENTRO.lng)?.nombre).toBe('Alfa');
    expect(buscarZona([a, b], CENTRO.lat, CENTRO.lng)?.nombre).toBe('Alfa');
  });

  it('coordenadas no numericas no tienen zona', () => {
    expect(
      buscarZona([zona({ nombre: 'Centro' })], Number.NaN, CENTRO.lng),
    ).toBeNull();
  });
});

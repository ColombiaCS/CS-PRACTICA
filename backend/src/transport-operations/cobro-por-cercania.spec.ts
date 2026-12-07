import {
  camposDeCercania,
  seleccionarPorCercania,
  ubicacionVetadaPorAprobar,
  type FilaDeLugarCercano,
} from './cobro-por-cercania';

const fila = (extra: Partial<FilaDeLugarCercano>): FilaDeLugarCercano => ({
  id: 'a',
  name: 'Motel A',
  distancia_m: 100,
  transport_charge: '90.00',
  vetado: false,
  ...extra,
});

describe('seleccionarPorCercania', () => {
  it('sin filas en rango no hay lugar ni advertencia', () => {
    expect(seleccionarPorCercania([])).toEqual({
      lugar: null,
      cercaDeVetado: null,
    });
  });

  it('un lugar activo en rango equipara el cobro y lleva su cargo', () => {
    const { lugar, cercaDeVetado } = seleccionarPorCercania([fila({})]);

    expect(lugar).toEqual({
      id: 'a',
      name: 'Motel A',
      distanciaM: 100,
      cargo: 90,
    });
    expect(cercaDeVetado).toBeNull();
  });

  it('un lugar sin cargo (local) equipara el cobro con cero', () => {
    const { lugar } = seleccionarPorCercania([
      fila({ transport_charge: null }),
    ]);

    expect(lugar?.cargo).toBe(0);
  });

  it('solo un vetado en rango pide aprobacion y no equipara ningun cobro', () => {
    const seleccion = seleccionarPorCercania([
      fila({ id: 'v', name: 'Motel V', vetado: true, distancia_m: '40' }),
    ]);

    expect(seleccion.lugar).toBeNull();
    expect(seleccion.cercaDeVetado).toEqual({
      id: 'v',
      name: 'Motel V',
      distanciaM: 40,
    });
  });

  it('un lugar activo mas cercano que el vetado gana y no hay advertencia', () => {
    const seleccion = seleccionarPorCercania([
      fila({ distancia_m: 30 }),
      fila({ id: 'v', name: 'Motel V', vetado: true, distancia_m: 80 }),
    ]);

    expect(seleccion.lugar?.id).toBe('a');
    expect(seleccion.cercaDeVetado).toBeNull();
  });

  it('un vetado mas cercano que el activo pide aprobacion', () => {
    const seleccion = seleccionarPorCercania([
      fila({ distancia_m: 120 }),
      fila({ id: 'v', name: 'Motel V', vetado: true, distancia_m: 80 }),
    ]);

    expect(seleccion.lugar).toBeNull();
    expect(seleccion.cercaDeVetado?.id).toBe('v');
  });

  it('en empate de distancia manda el vetado: lo mira una persona', () => {
    const seleccion = seleccionarPorCercania([
      fila({ distancia_m: 80 }),
      fila({ id: 'v', name: 'Motel V', vetado: true, distancia_m: 80 }),
    ]);

    expect(seleccion.lugar).toBeNull();
    expect(seleccion.cercaDeVetado?.id).toBe('v');
  });
});

describe('camposDeCercania y ubicacionVetadaPorAprobar', () => {
  it('lleva el lugar equivalente y la advertencia a campos del servicio', () => {
    expect(
      camposDeCercania({
        lugar: { id: 'a', name: 'Motel A', distanciaM: 12 },
        cercaDeVetado: null,
      }),
    ).toEqual({
      cobradoComoLugarId: 'a',
      cobradoComoLugarNombre: 'Motel A',
      cobradoComoDistanciaM: 12,
      cercaDeVetadoId: null,
      cercaDeVetadoNombre: null,
      cercaDeVetadoDistanciaM: null,
    });
    expect(camposDeCercania(null).cobradoComoLugarId).toBeNull();
  });

  it('solo pide aprobacion con advertencia sin aprobar', () => {
    expect(ubicacionVetadaPorAprobar({})).toBe(false);
    expect(ubicacionVetadaPorAprobar({ cercaDeVetadoId: 'v' })).toBe(true);
    expect(
      ubicacionVetadaPorAprobar({
        cercaDeVetadoId: 'v',
        cercaDeVetadoAprobadoAt: new Date(),
      }),
    ).toBe(false);
  });
});

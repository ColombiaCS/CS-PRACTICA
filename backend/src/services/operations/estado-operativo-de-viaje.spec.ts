import { estadoOperativoParaViaje } from './estado-operativo-de-viaje';

/*
 * CHO-13: tras corregir el estado de un viaje, el estado operativo del servicio
 * quedaba en otro paso y el siguiente toque del chofer daba 409 con efecto
 * aplicado. El estado operativo tiene que seguir al viaje dentro de su tramo.
 */
describe('estadoOperativoParaViaje', () => {
  it('devuelve el viaje de ida a aceptado: el servicio vuelve a transporte asignado', () => {
    expect(
      estadoOperativoParaViaje({
        tramo: 'ida',
        estadoViaje: 'aceptado',
        estadoOperativo: 'empleada_en_camino',
      }),
    ).toBe('transporte_ida_asignado');
  });

  it('un viaje de ida en curso deja a la modelo en camino', () => {
    expect(
      estadoOperativoParaViaje({
        tramo: 'ida',
        estadoViaje: 'en_curso',
        estadoOperativo: 'transporte_ida_asignado',
      }),
    ).toBe('empleada_en_camino');
  });

  it('un viaje de ida finalizado deja a la modelo en el lugar', () => {
    expect(
      estadoOperativoParaViaje({
        tramo: 'ida',
        estadoViaje: 'finalizado',
        estadoOperativo: 'empleada_en_camino',
      }),
    ).toBe('empleada_llego');
  });

  it('el regreso sigue su propia franja', () => {
    expect(
      estadoOperativoParaViaje({
        tramo: 'regreso',
        estadoViaje: 'en_curso',
        estadoOperativo: 'transporte_regreso_asignado',
      }),
    ).toBe('empleada_de_regreso');
    expect(
      estadoOperativoParaViaje({
        tramo: 'regreso',
        estadoViaje: 'llegado',
        estadoOperativo: 'empleada_de_regreso',
      }),
    ).toBe('transporte_regreso_asignado');
  });

  it('no mueve un servicio que ya salio de la franja del tramo', () => {
    expect(
      estadoOperativoParaViaje({
        tramo: 'ida',
        estadoViaje: 'aceptado',
        estadoOperativo: 'en_curso',
      }),
    ).toBeNull();
    expect(
      estadoOperativoParaViaje({
        tramo: 'regreso',
        estadoViaje: 'aceptado',
        estadoOperativo: 'empleada_llego',
      }),
    ).toBeNull();
  });

  it('un regreso finalizado o un viaje cancelado no deciden el flujo del servicio', () => {
    expect(
      estadoOperativoParaViaje({
        tramo: 'regreso',
        estadoViaje: 'finalizado',
        estadoOperativo: 'empleada_de_regreso',
      }),
    ).toBeNull();
    expect(
      estadoOperativoParaViaje({
        tramo: 'ida',
        estadoViaje: 'cancelado',
        estadoOperativo: 'transporte_ida_asignado',
      }),
    ).toBeNull();
  });

  it('no devuelve nada si ya esta donde corresponde', () => {
    expect(
      estadoOperativoParaViaje({
        tramo: 'ida',
        estadoViaje: 'aceptado',
        estadoOperativo: 'transporte_ida_asignado',
      }),
    ).toBeNull();
  });
});

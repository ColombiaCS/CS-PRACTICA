import { Viajes } from './entities/trip.entity';
import { REPARTO_MAX_INTENTOS, repartoAgotado } from './reparto.constants';

const agotado = {
  estado: 'notificado',
  choferId: null,
  proveedorTransporte: 'interno',
  repartoReintentos: REPARTO_MAX_INTENTOS,
};

describe('repartoAgotado', () => {
  it('es verdadero con el viaje interno sin chofer y los intentos agotados', () => {
    expect(repartoAgotado(agotado)).toBe(true);
  });

  it('sigue buscando mientras queden intentos', () => {
    expect(
      repartoAgotado({
        ...agotado,
        repartoReintentos: REPARTO_MAX_INTENTOS - 1,
      }),
    ).toBe(false);
  });

  it('no aplica si ya hay chofer ofrecido, otro estado o es un Uber', () => {
    expect(repartoAgotado({ ...agotado, choferId: 'chofer' })).toBe(false);
    expect(repartoAgotado({ ...agotado, estado: 'aceptado' })).toBe(false);
    expect(repartoAgotado({ ...agotado, proveedorTransporte: 'uber' })).toBe(
      false,
    );
  });

  it('la entidad lo expone al cargarse como sinChoferDisponible', () => {
    const viaje = Object.assign(new Viajes(), agotado);
    viaje.calcularSinChoferDisponible();
    expect(viaje.sinChoferDisponible).toBe(true);

    viaje.repartoReintentos = 0;
    viaje.calcularSinChoferDisponible();
    expect(viaje.sinChoferDisponible).toBe(false);
  });
});

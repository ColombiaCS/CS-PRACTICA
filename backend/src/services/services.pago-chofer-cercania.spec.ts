import { ServicesService } from './services.service';

/**
 * Pago al chofer: un lugar registrado paga la tarifa fija; un pin cobrado por
 * cercania a un lugar es el mismo destino y paga igual, aunque al cliente se le
 * cobre cero o un cargo distinto. Una ubicacion externa sigue pagando la mitad
 * de lo que se le cobra al cliente.
 */
describe('ServicesService.driverPayoutFor', () => {
  const service = Object.create(ServicesService.prototype) as ServicesService;
  const pago = (servicio: Record<string, unknown>): number =>
    (
      service as unknown as { driverPayoutFor(s: unknown): number }
    ).driverPayoutFor(servicio);

  it('un lugar registrado paga la tarifa fija', () => {
    expect(
      pago({ presetLocationId: 'loc-1', customerTransportCharge: 800 }),
    ).toBe(60);
  });

  it('un pin cobrado como un lugar con cargo cero no deja al chofer en cero', () => {
    expect(
      pago({
        presetLocationId: null,
        cobradoComoLugarId: 'loc-1',
        customerTransportCharge: 0,
      }),
    ).toBe(60);
  });

  it('un pin cobrado como un lugar con cargo alto no le paga la mitad de ese cargo', () => {
    expect(
      pago({
        presetLocationId: null,
        cobradoComoLugarId: 'loc-1',
        customerTransportCharge: 800,
      }),
    ).toBe(60);
  });

  it('una ubicacion externa paga la mitad del cargo al cliente', () => {
    expect(
      pago({
        presetLocationId: null,
        cobradoComoLugarId: null,
        customerTransportCharge: 150,
      }),
    ).toBe(75);
  });

  it('un pin junto a un lugar vetado aprobado paga como externo', () => {
    expect(
      pago({
        presetLocationId: null,
        cobradoComoLugarId: null,
        cercaDeVetadoId: 'loc-v',
        customerTransportCharge: 150,
      }),
    ).toBe(75);
  });
});

import { ConflictException } from '@nestjs/common';
import { DriverPortalController } from './driver-portal.controller';
import type { DriverTripsService } from './driver-trips.service';

/*
 * CHO-08: perder una oferta (vencida o tomada por otro) es un 409, no un 200
 * con `aceptado: false` que cada cliente tenia que interpretar.
 */
function montar(
  resultado: Awaited<ReturnType<DriverTripsService['aceptarOferta']>>,
) {
  const trips = {
    choferDeUsuario: jest.fn().mockResolvedValue('chofer-1'),
    aceptarOferta: jest.fn().mockResolvedValue(resultado),
  };
  const controller = new DriverPortalController(
    {} as never,
    trips as never,
    {} as never,
    {} as never,
    {} as never,
  );
  return controller;
}

describe('DriverPortalController.aceptarOferta', () => {
  it('responde 409 "La oferta expiró." cuando la oferta venció', async () => {
    const controller = montar({
      aceptado: false,
      viaje: null,
      motivo: 'expirada',
    });

    const intento = controller.aceptarOferta('u1', 'viaje-1');

    await expect(intento).rejects.toBeInstanceOf(ConflictException);
    await expect(intento).rejects.toThrow('La oferta expiró.');
  });

  it('responde 409 cuando otro chofer la tomo primero', async () => {
    const controller = montar({
      aceptado: false,
      viaje: null,
      motivo: 'otro_chofer',
    });

    await expect(controller.aceptarOferta('u1', 'viaje-1')).rejects.toThrow(
      'Otro chofer tomó este viaje primero.',
    );
  });

  it('responde 200 con el viaje asignado cuando gana', async () => {
    const controller = montar({ aceptado: true, viaje: {} as never });

    await expect(controller.aceptarOferta('u1', 'viaje-1')).resolves.toEqual({
      aceptado: true,
      mensaje: 'Viaje asignado.',
    });
  });
});

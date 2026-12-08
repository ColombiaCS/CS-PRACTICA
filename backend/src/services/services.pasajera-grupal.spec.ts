import { ConflictException } from '@nestjs/common';
import { ServicesService } from './services.service';

/*
 * En un grupal el Uber de una unidad lo marca quien va en el: la responsable o
 * cualquiera de sus pasajeras. Una pasajera solo mueve su viaje, no el estado
 * operativo del servicio (que es de la responsable).
 */
type Instancia = any;

function montar(opciones: {
  esPasajera: boolean;
  serviceType?: string;
  actorUsuarioId?: string;
}) {
  const viaje: Record<string, any> = {
    id: 't1',
    servicioId: 's1',
    tipo: 'ida',
    estado: 'aceptado',
    proveedorTransporte: 'uber',
    servicio: {
      id: 's1',
      jefeId: 'jefe-1',
      serviceType: opciones.serviceType ?? 'grupal',
      empleada: { usuarioId: 'u-resp' },
    },
  };
  const update = jest.fn();
  const instancia = Object.create(ServicesService.prototype) as Instancia;
  Object.assign(instancia, {
    viajesRepository: {
      findOne: jest.fn().mockResolvedValue(viaje),
      update,
      manager: {
        query: jest
          .fn()
          .mockResolvedValue(opciones.esPasajera ? [{ '?column?': 1 }] : []),
      },
    },
    usuariosRepository: {
      findOneBy: jest.fn().mockResolvedValue({
        id: opciones.actorUsuarioId ?? 'u-pasajera',
        rol: 'empleada',
      }),
    },
    serviceOperations: { currentState: jest.fn() },
    advanceOperationForTrip: jest.fn(),
    realtimeEventsService: { emitToBoss: jest.fn(), emitToEmployee: jest.fn() },
    logger: { warn: jest.fn(), error: jest.fn() },
  });
  return { instancia, update };
}

describe('updateUberStatus de una pasajera de un grupal', () => {
  it('la pasajera marca su viaje sin mover el servicio de la responsable', async () => {
    const { instancia, update } = montar({ esPasajera: true });

    await instancia.updateUberStatus('t1', 'u-pasajera', 'employee_en_route');

    expect(update).toHaveBeenCalledWith(
      't1',
      expect.objectContaining({ estado: 'en_curso' }),
    );
    expect(instancia.advanceOperationForTrip).not.toHaveBeenCalled();
  });

  it('quien no va en la unidad sigue rechazada', async () => {
    const { instancia, update } = montar({ esPasajera: false });
    await expect(
      instancia.updateUberStatus('t1', 'u-pasajera', 'employee_en_route'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(update).not.toHaveBeenCalled();
  });

  it('en un servicio individual la pasajera no existe: solo la titular', async () => {
    const { instancia, update } = montar({
      esPasajera: true,
      serviceType: 'individual',
    });
    await expect(
      instancia.updateUberStatus('t1', 'u-pasajera', 'employee_en_route'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(update).not.toHaveBeenCalled();
  });
});

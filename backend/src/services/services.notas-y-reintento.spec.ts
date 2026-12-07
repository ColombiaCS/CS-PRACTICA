import { ConflictException, NotFoundException } from '@nestjs/common';
import { ServicesService } from './services.service';
import { REPARTO_MAX_INTENTOS } from '../trips/reparto.constants';
import type { Usuarios } from '../users/entities/user.entity';

const JEFE = { id: 'jefe-1', rol: 'jefe' } as Usuarios;
const OTRO_JEFE = { id: 'jefe-2', rol: 'jefe' } as Usuarios;
const ADMIN = { id: 'admin-1', rol: 'admin' } as Usuarios;

function crear() {
  const serviciosRepository = { findOne: jest.fn() };
  const viajesRepository = { findOne: jest.fn(), update: jest.fn() };
  const service = Object.create(ServicesService.prototype) as ServicesService;
  Object.assign(service, { serviciosRepository, viajesRepository });
  const despachar = jest
    .spyOn(service, 'dispatchViaje')
    .mockResolvedValue(undefined);
  return { service, serviciosRepository, viajesRepository, despachar };
}

describe('ServicesService.findNotesForActor', () => {
  const servicio = {
    id: 's1',
    jefeId: 'jefe-1',
    notas: 'x'.repeat(100_000),
    notasJefe: 'interna',
    empleada: { jefeId: 'jefe-1', jefeSecundarioId: null },
  };

  it('devuelve el texto completo de ambas notas a quien gestiona el servicio', async () => {
    const { service, serviciosRepository } = crear();
    serviciosRepository.findOne.mockResolvedValue(servicio);

    const notas = await service.findNotesForActor('s1', JEFE);

    expect(notas.notas).toHaveLength(100_000);
    expect(notas.notasJefe).toBe('interna');
  });

  it('el admin ve cualquier servicio', async () => {
    const { service, serviciosRepository } = crear();
    serviciosRepository.findOne.mockResolvedValue(servicio);

    await expect(service.findNotesForActor('s1', ADMIN)).resolves.toBeDefined();
  });

  it('niega a un jefe ajeno al servicio', async () => {
    const { service, serviciosRepository } = crear();
    serviciosRepository.findOne.mockResolvedValue(servicio);

    await expect(service.findNotesForActor('s1', OTRO_JEFE)).rejects.toThrow(
      ConflictException,
    );
  });

  it('responde 404 si el servicio no existe', async () => {
    const { service, serviciosRepository } = crear();
    serviciosRepository.findOne.mockResolvedValue(null);

    await expect(service.findNotesForActor('s1', JEFE)).rejects.toThrow(
      NotFoundException,
    );
  });
});

describe('ServicesService.retryDispatch', () => {
  const viajeAgotado = {
    id: 'v1',
    estado: 'notificado',
    choferId: null,
    proveedorTransporte: 'interno',
    repartoReintentos: REPARTO_MAX_INTENTOS,
    servicio: {
      jefeId: 'jefe-1',
      empleada: { jefeId: 'jefe-1', jefeSecundarioId: null },
    },
  };

  it('reinicia el contador y reparte de inmediato', async () => {
    const { service, viajesRepository, despachar } = crear();
    viajesRepository.findOne.mockResolvedValue(viajeAgotado);

    await service.retryDispatch('v1', JEFE);

    expect(viajesRepository.update).toHaveBeenCalledWith('v1', {
      repartoReintentos: 0,
      repartoUltimoIntentoAt: null,
      // Vaciar la lista permite volver a ofrecer a quien ya vencio o rechazo.
      choferesNotificados: [],
    });
    expect(despachar).toHaveBeenCalledWith('v1');
  });

  it('rechaza un viaje que aun se esta buscando o ya tiene chofer', async () => {
    const { service, viajesRepository, despachar } = crear();
    viajesRepository.findOne.mockResolvedValue({
      ...viajeAgotado,
      repartoReintentos: 2,
    });

    await expect(service.retryDispatch('v1', JEFE)).rejects.toThrow(
      ConflictException,
    );
    expect(despachar).not.toHaveBeenCalled();
  });

  it('niega a un jefe ajeno al servicio', async () => {
    const { service, viajesRepository, despachar } = crear();
    viajesRepository.findOne.mockResolvedValue(viajeAgotado);

    await expect(service.retryDispatch('v1', OTRO_JEFE)).rejects.toThrow(
      ConflictException,
    );
    expect(despachar).not.toHaveBeenCalled();
  });
});

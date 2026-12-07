import { BadRequestException, NotFoundException } from '@nestjs/common';
import { TransportOperationsService } from './transport-operations.service';

/**
 * Cargo de transporte y veto de los lugares predefinidos: un lugar vetado no
 * debe ofrecerse ni aceptar servicios aunque siga activo, y el veto tiene que
 * surtir efecto al instante (sin esperar a que caduque el cache).
 */
describe('TransportOperationsService lugares: cargo y veto', () => {
  const ACTOR = 'user-admin';

  function armar(filas: Array<Record<string, unknown>> = []) {
    const locations = {
      find: jest.fn((opciones?: { where?: Record<string, unknown> }) => {
        const where = opciones?.where ?? {};
        return Promise.resolve(
          filas.filter((fila) =>
            Object.entries(where).every(
              ([clave, valor]) => fila[clave] === valor,
            ),
          ),
        );
      }),
      findOneBy: jest.fn(({ id }: { id: string }) =>
        Promise.resolve(filas.find((fila) => fila.id === id) ?? null),
      ),
      save: jest.fn((valor: unknown) => Promise.resolve(valor)),
      create: jest.fn((valor: unknown) => valor),
    };
    const service = new TransportOperationsService(
      {} as never,
      locations as never,
      {} as never,
    );
    return { service, locations };
  }

  const motel = (extra: Record<string, unknown> = {}) => ({
    id: 'loc-1',
    name: 'Motel Uno',
    address: 'Calle 1',
    active: true,
    vetoed: false,
    transportCharge: 600,
    ...extra,
  });

  it('activeLocations pide solo los activos y no vetados', async () => {
    const { service, locations } = armar([
      motel(),
      motel({ id: 'loc-2', vetoed: true }),
    ]);

    const activas = await service.activeLocations();

    expect(locations.find).toHaveBeenCalledWith(
      expect.objectContaining({ where: { active: true, vetoed: false } }),
    );
    expect(activas.map((l) => l.id)).toEqual(['loc-1']);
  });

  it('vetar guarda motivo y fecha, e invalida el cache de activos', async () => {
    const { service, locations } = armar([motel()]);
    await service.activeLocations();
    await service.activeLocations();
    expect(locations.find).toHaveBeenCalledTimes(1);

    const vetado = await service.vetarLugar(
      'loc-1',
      '  Cliente agredido en el lugar  ',
      ACTOR,
    );

    expect(vetado).toMatchObject({
      vetoed: true,
      vetoedReason: 'Cliente agredido en el lugar',
    });
    expect(vetado.vetoedAt).toBeInstanceOf(Date);
    await service.activeLocations();
    expect(locations.find).toHaveBeenCalledTimes(2);
  });

  it('quitar el veto limpia motivo y fecha', async () => {
    const { service } = armar([
      motel({
        vetoed: true,
        vetoedReason: 'x'.repeat(12),
        vetoedAt: new Date(),
      }),
    ]);

    const saved = await service.quitarVetoDeLugar(
      'loc-1',
      'Se resolvió con el gerente',
      ACTOR,
    );

    expect(saved).toMatchObject({
      vetoed: false,
      vetoedReason: null,
      vetoedAt: null,
    });
  });

  it('vetar un lugar que no existe responde 404', async () => {
    const { service } = armar([]);
    await expect(
      service.vetarLugar('nada', 'motivo suficiente', ACTOR),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  describe('lugarElegible', () => {
    it('devuelve el lugar activo y no vetado', async () => {
      const { service } = armar([motel()]);
      await expect(service.lugarElegible('loc-1')).resolves.toMatchObject({
        id: 'loc-1',
        transportCharge: 600,
      });
    });

    it('rechaza con 400 un lugar vetado aunque este activo', async () => {
      const { service } = armar([motel({ vetoed: true })]);
      const intento = service.lugarElegible('loc-1');
      await expect(intento).rejects.toBeInstanceOf(BadRequestException);
      await expect(intento).rejects.toThrow(/vetado/);
    });

    it('rechaza con 400 un lugar inactivo o inexistente', async () => {
      const { service } = armar([motel({ active: false })]);
      await expect(service.lugarElegible('loc-1')).rejects.toThrow(
        /ya no está disponible/,
      );
      await expect(service.lugarElegible('otro')).rejects.toThrow(/no existe/);
    });
  });
});

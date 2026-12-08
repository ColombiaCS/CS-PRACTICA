import { BadRequestException } from '@nestjs/common';
import { UserPreferencesService } from './user-preferences.service';

describe('UserPreferencesService', () => {
  const query = jest.fn();
  const service = new UserPreferencesService({
    query,
    findOneBy: jest.fn(),
    delete: jest.fn(),
  } as never);

  const valido = {
    chofer: { version: 1, como: 'completado', en: '2026-01-01T10:00:00.000Z' },
  };

  beforeEach(() => query.mockReset());

  it('acepta la clave tutorial_portal con una forma valida', async () => {
    await expect(service.set('u1', 'tutorial_portal', valido)).resolves.toEqual(
      valido,
    );
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('acepta un valor vacio', async () => {
    await expect(service.set('u1', 'tutorial_portal', {})).resolves.toEqual({});
  });

  it('rechaza una clave desconocida', async () => {
    await expect(service.set('u1', 'otra_cosa', valido)).rejects.toThrow(
      BadRequestException,
    );
    expect(query).not.toHaveBeenCalled();
  });

  it.each([
    ['rol sin tutorial', { admin: valido.chofer }],
    ['entrada que no es objeto', { chofer: 'visto' }],
    ['version cero', { chofer: { ...valido.chofer, version: 0 } }],
    ['version decimal', { chofer: { ...valido.chofer, version: 1.5 } }],
    ['version enorme', { chofer: { ...valido.chofer, version: 1000 } }],
    ['cierre desconocido', { chofer: { ...valido.chofer, como: 'visto' } }],
    ['fecha invalida', { chofer: { ...valido.chofer, en: 'ayer' } }],
    ['fecha ausente', { chofer: { version: 1, como: 'omitido' } }],
  ])('rechaza la forma invalida: %s', async (_nombre, valor) => {
    await expect(
      service.set('u1', 'tutorial_portal', valor as Record<string, unknown>),
    ).rejects.toThrow(BadRequestException);
    expect(query).not.toHaveBeenCalled();
  });

  it('respeta el tope de 16 KB', async () => {
    const grande = { relleno: 'x'.repeat(17 * 1024) };
    await expect(service.set('u1', 'avisos', grande)).rejects.toThrow(
      'demasiado grande',
    );
    await expect(service.set('u1', 'tutorial_portal', grande)).rejects.toThrow(
      'demasiado grande',
    );
  });
});

import { TelegramApiFalsa } from './telegram-api.falsa';
import { TelegramEntradaService } from './telegram-entrada.service';
import type { TelegramConfig } from './telegram.config';

const config = (cambios: Partial<TelegramConfig>) =>
  ({
    modo: 'webhook',
    webhookSecret: 'secreto-de-prueba-0123456789',
    webUrl: 'https://catalogo.example.com',
    ...cambios,
  }) as TelegramConfig;

function armar(cambios: Partial<TelegramConfig>) {
  const api = new TelegramApiFalsa();
  const ubicacion = { procesar: jest.fn().mockResolvedValue(undefined) };
  const servicio = new TelegramEntradaService(
    config(cambios),
    api,
    ubicacion as never,
    {} as never,
  );
  return { servicio, api, ubicacion };
}

describe('TelegramEntradaService', () => {
  it('en modo webhook registra la URL del frontend con el secreto', async () => {
    const { servicio, api } = armar({});

    await servicio.onApplicationBootstrap();

    expect(api.webhook).toEqual({
      url: 'https://catalogo.example.com/api/telegram/webhook',
      secreto: 'secreto-de-prueba-0123456789',
    });
  });

  it('si Telegram falla al registrar, el backend arranca igual', async () => {
    const { servicio, api } = armar({});
    jest
      .spyOn(api, 'configurarWebhook')
      .mockRejectedValue(new Error('sin red'));

    await expect(servicio.onApplicationBootstrap()).resolves.toBeUndefined();
  });

  it('desactivado no llama a Telegram', async () => {
    const { servicio, api } = armar({ modo: 'desactivado' });
    const configurar = jest.spyOn(api, 'configurarWebhook');

    await servicio.onApplicationBootstrap();

    expect(configurar).not.toHaveBeenCalled();
    expect(api.webhook).toBeNull();
  });

  it('una vuelta del sondeo procesa cada update y avanza el offset', async () => {
    const { servicio, api, ubicacion } = armar({ modo: 'polling' });
    api.pendientes = [{ update_id: 41 }, { update_id: 42 }];
    const pedir = jest.spyOn(api, 'obtenerActualizaciones');

    await servicio.unaVuelta();
    await servicio.unaVuelta();

    expect(ubicacion.procesar).toHaveBeenCalledTimes(2);
    expect(pedir).toHaveBeenNthCalledWith(1, undefined, 25);
    expect(pedir).toHaveBeenNthCalledWith(2, 43, 25);
  });
});

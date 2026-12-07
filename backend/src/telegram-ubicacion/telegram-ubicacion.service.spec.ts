import { TelegramApiFalsa } from './telegram-api.falsa';
import { MENSAJES_DEL_BOT } from './mensajes-del-bot';
import { TelegramUbicacionService } from './telegram-ubicacion.service';
import type { TelegramVinculoService } from './telegram-vinculo.service';

const FECHA = 1_700_000_000;
const privado = { id: 777, type: 'private' };

const nuevo = (extra: Record<string, unknown>, id = 10) => ({
  update_id: 1,
  message: { message_id: id, chat: privado, date: FECHA, ...extra },
});

function armar() {
  const query = jest.fn().mockResolvedValue([[], 0]);
  const vinculos = {
    consumirCodigo: jest.fn(),
    empleadaDelChat: jest.fn().mockResolvedValue(null),
  };
  const locations = {
    registrarEmpleadaPorTelegram: jest
      .fn()
      .mockResolvedValue({ guardada: true }),
  };
  const api = new TelegramApiFalsa();
  const service = new TelegramUbicacionService(
    { query } as never,
    vinculos as unknown as TelegramVinculoService,
    locations as never,
    api,
  );
  return { service, query, vinculos, locations, api };
}

describe('TelegramUbicacionService', () => {
  describe('vinculacion', () => {
    it('/start con un codigo valido vincula y explica como compartir', async () => {
      const { service, vinculos, api } = armar();
      vinculos.consumirCodigo.mockResolvedValue({
        resultado: 'vinculada',
        empleadaId: 'emp-1',
      });

      await service.procesar(nuevo({ text: '/start abc' }));

      expect(vinculos.consumirCodigo).toHaveBeenCalledWith('777', 'abc');
      expect(api.enviados[0].texto).toBe(MENSAJES_DEL_BOT.vinculada);
    });

    it.each([
      ['codigo_invalido', MENSAJES_DEL_BOT.codigoInvalido],
      ['chat_ya_vinculado', MENSAJES_DEL_BOT.chatYaVinculado],
    ])(
      '/start con resultado %s responde el texto correspondiente',
      async (resultado, texto) => {
        const { service, vinculos, api } = armar();
        vinculos.consumirCodigo.mockResolvedValue({ resultado });

        await service.procesar(nuevo({ text: '/start abc' }));

        expect(api.enviados[0].texto).toBe(texto);
      },
    );

    it('un texto de un chat sin vincular recibe la pista, y vinculado los pasos', async () => {
      const { service, vinculos, api } = armar();

      await service.procesar(nuevo({ text: 'hola' }));
      vinculos.empleadaDelChat.mockResolvedValue('emp-1');
      await service.procesar(nuevo({ text: 'hola' }));

      expect(api.enviados.map((e) => e.texto)).toEqual([
        MENSAJES_DEL_BOT.sinVincular,
        MENSAJES_DEL_BOT.ayuda,
      ]);
    });

    it('un fallo al responder no lanza hacia el webhook', async () => {
      const { service, vinculos, api } = armar();
      api.bloqueados.add('777');
      vinculos.consumirCodigo.mockResolvedValue({
        resultado: 'codigo_invalido',
      });

      await expect(
        service.procesar(nuevo({ text: '/start abc' })),
      ).resolves.toBeUndefined();
    });
  });

  describe('ubicacion', () => {
    it('una ubicacion en vivo de un chat vinculado se guarda y llega al mapa y al reparto', async () => {
      const { service, query, locations } = armar();
      query.mockResolvedValue([[{ empleada_id: 'emp-1' }], 1]);

      await service.procesar(
        nuevo({
          location: { latitude: 20.59, longitude: -100.39, live_period: 28800 },
        }),
      );

      const [sql, params] = query.mock.calls[0];
      expect(sql).toContain('live_mensaje_id = $2');
      expect(sql).toContain(
        '(ultima_marca_telegram IS NULL OR ultima_marca_telegram <= $3)',
      );
      expect(params).toEqual(['777', '10', new Date(FECHA * 1000), 28800]);
      expect(locations.registrarEmpleadaPorTelegram).toHaveBeenCalledWith(
        'emp-1',
        20.59,
        -100.39,
        '777',
      );
    });

    it('guarda sin mirar la jornada: este servicio no la consulta', async () => {
      const { service, query } = armar();
      query.mockResolvedValue([[{ empleada_id: 'emp-1' }], 1]);

      await service.procesar(
        nuevo({ location: { latitude: 20, longitude: -100 } }),
      );

      expect(String(query.mock.calls[0][0])).not.toContain('en_jornada');
    });

    it('si la guarda de orden descarta la edicion, no se mueve nada', async () => {
      const { service, query, locations } = armar();
      query.mockResolvedValue([[], 0]);

      await service.procesar({
        update_id: 2,
        edited_message: {
          message_id: 10,
          chat: privado,
          date: FECHA,
          edit_date: FECHA - 600,
          location: { latitude: 20, longitude: -100, live_period: 28800 },
        },
      });

      expect(query).toHaveBeenCalledTimes(1);
      expect(locations.registrarEmpleadaPorTelegram).not.toHaveBeenCalled();
    });

    it('la ubicacion detenida marca la detencion y no escribe posicion', async () => {
      const { service, query, locations } = armar();
      query.mockResolvedValue([[{ empleada_id: 'emp-1' }], 1]);

      await service.procesar({
        update_id: 3,
        edited_message: {
          message_id: 10,
          chat: privado,
          date: FECHA,
          edit_date: FECHA + 60,
          location: { latitude: 20, longitude: -100 },
        },
      });

      expect(String(query.mock.calls[0][0])).toContain('detenida_at = now()');
      expect(locations.registrarEmpleadaPorTelegram).not.toHaveBeenCalled();
    });

    it('un chat no vinculado no mueve nada y no recibe respuesta', async () => {
      const { service, locations, api } = armar();

      await service.procesar(
        nuevo({ location: { latitude: 20, longitude: -100 } }),
      );

      expect(locations.registrarEmpleadaPorTelegram).not.toHaveBeenCalled();
      expect(api.enviados).toHaveLength(0);
    });

    it('el bloqueo del bot se anota', async () => {
      const { service, query } = armar();

      await service.procesar({
        update_id: 4,
        my_chat_member: {
          chat: privado,
          new_chat_member: { status: 'kicked' },
        },
      });

      expect(query).toHaveBeenCalledWith(
        expect.stringContaining('bloqueado_at'),
        ['777', true],
      );
    });
  });

  describe('rechazos', () => {
    it.each([
      ['un grupo', { chat: { id: -5, type: 'group' } }],
      ['un reenvio', { forward_origin: { type: 'user' } }],
    ])('ignora %s con ubicacion', async (_n, extra) => {
      const { service, query, locations } = armar();

      await service.procesar(
        nuevo({ location: { latitude: 20, longitude: -100 }, ...extra }),
      );

      expect(query).not.toHaveBeenCalled();
      expect(locations.registrarEmpleadaPorTelegram).not.toHaveBeenCalled();
    });

    it('basura en el cuerpo no lanza', async () => {
      const { service } = armar();
      for (const basura of [null, 42, 'x', [], { message: 7 }]) {
        await expect(service.procesar(basura)).resolves.toBeUndefined();
      }
    });

    it('pasado el limite por chat se descarta, y otro chat no se ve afectado', async () => {
      const { service, query } = armar();
      query.mockResolvedValue([[], 0]);
      const ubicacion = (chat: number) => ({
        update_id: 1,
        edited_message: {
          message_id: 10,
          chat: { id: chat, type: 'private' },
          date: FECHA,
          edit_date: FECHA + 1,
          location: { latitude: 20, longitude: -100, live_period: 100 },
        },
      });

      for (let i = 0; i < 40; i += 1) await service.procesar(ubicacion(777));
      expect(query).toHaveBeenCalledTimes(30);

      await service.procesar(ubicacion(888));
      expect(query).toHaveBeenCalledTimes(31);
    });

    it('un error de la base se registra y no sale hacia el webhook', async () => {
      const { service, query } = armar();
      query.mockRejectedValue(new Error('caida'));

      await expect(
        service.procesar(
          nuevo({ location: { latitude: 20, longitude: -100 } }),
        ),
      ).resolves.toBeUndefined();
    });
  });
});

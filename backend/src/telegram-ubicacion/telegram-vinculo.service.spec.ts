import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'crypto';
import { TelegramApiFalsa } from './telegram-api.falsa';
import { TelegramVinculoService } from './telegram-vinculo.service';
import type { TelegramConfig } from './telegram.config';

const config = (cambios: Partial<TelegramConfig> = {}) =>
  ({
    activo: true,
    botUsername: 'mi_bot',
    silencioMin: 10,
    ...cambios,
  }) as TelegramConfig;

function armar(
  respuestas: unknown[],
  cfg: TelegramConfig = config(),
  api = new TelegramApiFalsa(),
) {
  const query = jest.fn();
  for (const r of respuestas) {
    if (r instanceof Error) query.mockRejectedValueOnce(r);
    else query.mockResolvedValueOnce(r);
  }
  const service = new TelegramVinculoService({ query } as never, cfg, api);
  return { service, query, api };
}

describe('TelegramVinculoService', () => {
  describe('generarCodigo', () => {
    it('guarda solo el hash y devuelve los dos enlaces con el mismo codigo', async () => {
      const { service, query } = armar([
        [{ id: 'emp-1' }],
        [{ expira: new Date('2026-12-07T18:10:00Z') }],
      ]);

      const resultado = await service.generarCodigo('user-1');

      const codigo = new URL(resultado.enlace).searchParams.get('start')!;
      expect(codigo).toMatch(/^[A-Za-z0-9_-]{32}$/);
      expect(resultado.enlace).toBe(`https://t.me/mi_bot?start=${codigo}`);
      expect(resultado.enlaceApp).toBe(
        `tg://resolve?domain=mi_bot&start=${codigo}`,
      );
      expect(resultado.expiraAt).toBe('2026-12-07T18:10:00.000Z');

      const [sql, params] = query.mock.calls[1];
      expect(sql).toContain('ON CONFLICT (empleada_id)');
      expect(params[1]).toBe(createHash('sha256').update(codigo).digest('hex'));
      expect(params).not.toContain(codigo);
      expect(params[2]).toBe(10);
    });

    it('dos codigos seguidos son distintos', async () => {
      const fila = [{ expira: new Date() }];
      const { service } = armar([[{ id: 'e' }], fila, [{ id: 'e' }], fila]);
      const a = await service.generarCodigo('u');
      const b = await service.generarCodigo('u');
      expect(a.enlace).not.toBe(b.enlace);
    });

    it('sin bot activo responde 503 y no toca la base', async () => {
      const { service, query } = armar([], config({ activo: false }));
      await expect(service.generarCodigo('u')).rejects.toThrow(
        ServiceUnavailableException,
      );
      expect(query).not.toHaveBeenCalled();
    });

    it('quien no es modelo no obtiene codigo', async () => {
      const { service } = armar([[]]);
      await expect(service.generarCodigo('u')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('consumirCodigo', () => {
    it('vincula con un solo UPDATE condicionado al hash y a la caducidad', async () => {
      const { service, query } = armar([[[{ empleada_id: 'emp-1' }], 1]]);

      const resultado = await service.consumirCodigo('777', 'codigo-abc');

      expect(resultado).toEqual({
        resultado: 'vinculada',
        empleadaId: 'emp-1',
      });
      expect(query).toHaveBeenCalledTimes(1);
      const [sql, params] = query.mock.calls[0];
      expect(sql).toContain('codigo_expira_at > now()');
      expect(sql).toContain('codigo_hash = NULL');
      expect(sql).toContain('RETURNING empleada_id');
      expect(params).toEqual([
        '777',
        createHash('sha256').update('codigo-abc').digest('hex'),
      ]);
    });

    it('un codigo vencido, gastado o inventado no vincula', async () => {
      const { service } = armar([[[], 0]]);
      expect(await service.consumirCodigo('777', 'x')).toEqual({
        resultado: 'codigo_invalido',
      });
    });

    it('si el chat ya es de otra modelo (23505) no vincula', async () => {
      const unicidad = Object.assign(new Error('duplicate key'), {
        driverError: { code: '23505' },
      });
      const { service } = armar([unicidad]);
      expect(await service.consumirCodigo('777', 'x')).toEqual({
        resultado: 'chat_ya_vinculado',
      });
    });

    it('cualquier otro error de la base se propaga', async () => {
      const { service } = armar([new Error('conexion perdida')]);
      await expect(service.consumirCodigo('777', 'x')).rejects.toThrow(
        'conexion perdida',
      );
    });
  });

  describe('desvincular', () => {
    it('borra el vinculo entero y avisa al chat', async () => {
      const { service, query, api } = armar([[[{ chat_id: '777' }], 1]]);

      expect(await service.desvincular('emp-1')).toEqual({
        desvinculada: true,
      });

      expect(query.mock.calls[0][0]).toContain('DELETE FROM vinculos_telegram');
      expect(api.enviados).toHaveLength(1);
      expect(api.enviados[0].chatId).toBe('777');
    });

    it('un bot bloqueado no impide desvincular', async () => {
      const api = new TelegramApiFalsa();
      api.bloqueados.add('777');
      const { service } = armar([[[{ chat_id: '777' }], 1]], config(), api);

      expect(await service.desvincular('emp-1')).toEqual({
        desvinculada: true,
      });
    });

    it('sin vinculo no hay nada que desvincular', async () => {
      const { service, api } = armar([[[], 0]]);
      expect(await service.desvincular('emp-1')).toEqual({
        desvinculada: false,
      });
      expect(api.enviados).toHaveLength(0);
    });
  });

  describe('estadoDeEmpleada', () => {
    it('sin fila: sin vincular, pero disponible si hay bot', async () => {
      const { service } = armar([[]]);
      expect(await service.estadoDeEmpleada('emp-1')).toMatchObject({
        disponible: true,
        botUsername: 'mi_bot',
        estado: 'sin_vincular',
        ultimoUpdateAt: null,
      });
    });

    it('con el modo desactivado no se ofrece conectar', async () => {
      const { service } = armar([[]], config({ activo: false }));
      expect((await service.estadoDeEmpleada('e')).disponible).toBe(false);
    });

    it('una fila con comparticion viva y noticias de hace dos minutos', async () => {
      const hace2 = new Date(Date.now() - 2 * 60_000);
      const { service } = armar([
        [
          {
            chat_id: '777',
            vinculado_at: new Date(Date.now() - 3_600_000),
            bloqueado_at: null,
            live_mensaje_id: '10',
            live_inicio_at: new Date(Date.now() - 600_000),
            live_periodo_s: 28800,
            detenida_at: null,
            ultimo_update_at: hace2,
          },
        ],
      ]);

      const estado = await service.estadoDeEmpleada('emp-1');

      expect(estado.estado).toBe('compartiendo');
      expect(estado.minutosSinNoticias).toBe(2);
    });
  });
});

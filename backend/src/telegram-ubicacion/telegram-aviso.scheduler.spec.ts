import { ADVISORY_LOCKS } from '../common/scheduling/advisory-lock';
import { TelegramApiFalsa } from './telegram-api.falsa';
import { TelegramAvisoScheduler } from './telegram-aviso.scheduler';
import type { TelegramConfig } from './telegram.config';

const config = {
  silencioMin: 10,
  reavisoMin: 10,
  maxAvisos: 3,
  cicloActivo: false,
} as TelegramConfig;

const candidata = (extra: Record<string, unknown> = {}) => ({
  empleada_id: 'emp-1',
  chat_id: '777',
  usuario_id: 'user-1',
  jefe_id: 'jefe-1',
  ultima_ubicacion_at: new Date(Date.now() - 12 * 60_000),
  ...extra,
});

/**
 * `query` responde en orden: primero la lista de candidatas y despues, por cada
 * una, el resultado del reclamo atomico.
 */
function armar(opciones: { claimLocks?: boolean } = {}) {
  const query = jest.fn();
  const runnerQuery = jest
    .fn()
    .mockResolvedValueOnce([{ locked: opciones.claimLocks ?? true }])
    .mockResolvedValue([]);
  const dataSource = {
    query,
    createQueryRunner: () => ({
      connect: jest.fn(),
      query: runnerQuery,
      release: jest.fn(),
    }),
  };
  const notifications = { notificar: jest.fn().mockResolvedValue(1) };
  const realtime = { emitToEmployee: jest.fn(), emitToBoss: jest.fn() };
  const api = new TelegramApiFalsa();
  const scheduler = new TelegramAvisoScheduler(
    dataSource as never,
    config,
    notifications as never,
    realtime as never,
    api,
  );
  return { scheduler, query, runnerQuery, notifications, realtime, api };
}

// Un UPDATE ... RETURNING llega de TypeORM como `[filas, cantidad]`.
const reclamo = (avisos: number) => [
  [{ avisos, aviso_at: new Date('2026-12-07T18:00:00Z') }],
  1,
];

describe('TelegramAvisoScheduler', () => {
  it('corre bajo el advisory lock registrado', async () => {
    const { scheduler, runnerQuery, query } = armar();
    query.mockResolvedValueOnce([]);

    await scheduler.runCycle();

    expect(runnerQuery).toHaveBeenCalledWith(
      expect.stringContaining('pg_try_advisory_lock'),
      [ADVISORY_LOCKS.telegramUbicacionAviso],
    );
  });

  it('si otra replica tiene el lock, no consulta nada', async () => {
    const { scheduler, query } = armar({ claimLocks: false });

    await scheduler.runCycle();

    expect(query).not.toHaveBeenCalled();
  });

  it('busca candidatas por jornada, silencio y vinculo vivo', async () => {
    const { scheduler, query } = armar();
    query.mockResolvedValueOnce([]);

    await scheduler.runCycle();

    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('u.en_jornada');
    expect(sql).toContain('u.activo');
    expect(sql).toContain('v.bloqueado_at IS NULL');
    expect(sql).toContain('v.chat_id IS NOT NULL');
    expect(sql).toContain('e.ultima_ubicacion_at IS NULL');
    expect(params).toEqual([10]);
  });

  it('sin candidatas no avisa a nadie', async () => {
    const { scheduler, query, notifications, realtime, api } = armar();
    query.mockResolvedValueOnce([]);

    await scheduler.runCycle();

    expect(notifications.notificar).not.toHaveBeenCalled();
    expect(realtime.emitToEmployee).not.toHaveBeenCalled();
    expect(api.enviados).toHaveLength(0);
  });

  it('el primer aviso del episodio sale por push, por el portal, al jefe y por el bot', async () => {
    const { scheduler, query, notifications, realtime, api } = armar();
    query
      .mockResolvedValueOnce([candidata()])
      .mockResolvedValueOnce(reclamo(1));

    await scheduler.runCycle();

    expect(notifications.notificar).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({
        url: '/empleada/portal',
        tag: 'ubicacion-modelo',
        dedupeKey: `employee:telegram_ubicacion:emp-1:${new Date('2026-12-07T18:00:00Z').getTime()}`,
      }),
    );
    // Nivel 1: sin `tipo`, para que no se pueda silenciar desde preferencias.
    expect(notifications.notificar.mock.calls[0][1].tipo).toBeUndefined();
    expect(realtime.emitToEmployee).toHaveBeenCalledWith(
      'emp-1',
      expect.objectContaining({ type: 'EMPLOYEE_TELEGRAM_UBICACION' }),
    );
    expect(realtime.emitToBoss).toHaveBeenCalledWith(
      'jefe-1',
      expect.objectContaining({ type: 'EMPLOYEE_TELEGRAM_UBICACION' }),
    );
    expect(api.enviados).toHaveLength(1);
    expect(api.enviados[0]).toMatchObject({
      chatId: '777',
      opciones: { botonUbicacion: true },
    });
    expect(api.enviados[0].texto).toContain('hace 12 min');
  });

  it('los reavisos van a la modelo pero no vuelven a molestar al jefe', async () => {
    const { scheduler, query, notifications, realtime } = armar();
    query
      .mockResolvedValueOnce([candidata()])
      .mockResolvedValueOnce(reclamo(2));

    await scheduler.runCycle();

    expect(notifications.notificar).toHaveBeenCalledTimes(1);
    expect(realtime.emitToEmployee).toHaveBeenCalledTimes(1);
    expect(realtime.emitToBoss).not.toHaveBeenCalled();
  });

  it('si el reclamo atomico no devuelve fila (enfriamiento o maximo), no avisa', async () => {
    const { scheduler, query, notifications, realtime, api } = armar();
    query.mockResolvedValueOnce([candidata()]).mockResolvedValueOnce([[], 0]);

    await scheduler.runCycle();

    expect(notifications.notificar).not.toHaveBeenCalled();
    expect(realtime.emitToEmployee).not.toHaveBeenCalled();
    expect(api.enviados).toHaveLength(0);
  });

  it('el reclamo pasa el enfriamiento y el maximo por parametro', async () => {
    const { scheduler, query } = armar();
    query.mockResolvedValueOnce([candidata()]).mockResolvedValueOnce([[], 0]);

    await scheduler.runCycle();

    const [sql, params] = query.mock.calls[1];
    expect(sql).toContain('avisos_en_episodio < $3');
    expect(sql).toContain('make_interval(mins => $2)');
    expect(params).toEqual(['emp-1', 10, 3]);
  });

  it('sin ubicacion previa el texto no inventa minutos', async () => {
    const { scheduler, query, api } = armar();
    query
      .mockResolvedValueOnce([candidata({ ultima_ubicacion_at: null })])
      .mockResolvedValueOnce(reclamo(1));

    await scheduler.runCycle();

    expect(api.enviados[0].texto).toContain('todavía');
  });

  it('un bot bloqueado se anota y el push y el SSE ya habian salido', async () => {
    const { scheduler, query, notifications, api } = armar();
    api.bloqueados.add('777');
    query
      .mockResolvedValueOnce([candidata()])
      .mockResolvedValueOnce(reclamo(1))
      .mockResolvedValue([]);

    await scheduler.runCycle();

    expect(notifications.notificar).toHaveBeenCalled();
    expect(query).toHaveBeenLastCalledWith(
      expect.stringContaining('SET bloqueado_at'),
      ['emp-1'],
    );
  });

  it('con el bot desactivado el push y el SSE salen igual y no se escribe al chat', async () => {
    const { scheduler, query, notifications } = armar();
    Object.defineProperty(
      (scheduler as unknown as { api: TelegramApiFalsa }).api,
      'activa',
      { value: false },
    );
    query
      .mockResolvedValueOnce([candidata()])
      .mockResolvedValueOnce(reclamo(1));

    await scheduler.runCycle();

    expect(notifications.notificar).toHaveBeenCalled();
    expect(
      (scheduler as unknown as { api: TelegramApiFalsa }).api.enviados,
    ).toHaveLength(0);
  });

  it('un fallo con una modelo no deja sin aviso a la siguiente', async () => {
    const { scheduler, query, notifications } = armar();
    notifications.notificar
      .mockRejectedValueOnce(new Error('push caido'))
      .mockResolvedValue(1);
    query
      .mockResolvedValueOnce([
        candidata(),
        candidata({ empleada_id: 'emp-2', usuario_id: 'user-2' }),
      ])
      .mockResolvedValueOnce(reclamo(1))
      .mockResolvedValueOnce(reclamo(1));

    await scheduler.runCycle();

    expect(notifications.notificar).toHaveBeenCalledTimes(2);
  });
});

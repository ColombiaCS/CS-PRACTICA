import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ChallengeConditionsService } from './challenge-conditions.service';

const RETO = 'reto-1';
const PARTICIPANTE = 'emp-1';
const ADMIN = { id: 'admin-1', rol: 'admin' } as never;
const JEFE = { id: 'jefe-1', rol: 'jefe' } as never;

function armar(opciones: { desbloqueo?: boolean; participa?: boolean } = {}) {
  const consultas: Array<[string, unknown[]]> = [];
  const reto = {
    id: RETO,
    title: 'Semana perfecta',
    participant_type: 'employee',
    status: 'active',
    starts_at: new Date('2026-11-01T00:00:00Z'),
    ends_at: new Date('2026-12-01T00:00:00Z'),
    requiere_desbloqueo: true,
    meta_encuestas: null,
  };
  const dataSource = {
    query: jest.fn((sql: string, params: unknown[] = []) => {
      consultas.push([sql, params]);
      if (sql.includes('FROM challenges WHERE id'))
        return Promise.resolve([reto]);
      if (sql.includes('SELECT 1 FROM challenge_participants')) {
        return Promise.resolve(opciones.participa === false ? [] : [{}]);
      }
      if (sql.includes('SELECT 1 FROM challenge_conditions')) {
        return Promise.resolve([{}]);
      }
      if (sql.includes('UPDATE challenge_participants')) {
        return Promise.resolve(
          opciones.desbloqueo === false ? [] : [{ id: 'p1' }],
        );
      }
      if (sql.includes('nombre_artistico AS nombre')) {
        return Promise.resolve([{ id: PARTICIPANTE, nombre: 'Ana' }]);
      }
      if (sql.includes('FROM empleadas t')) {
        return Promise.resolve([
          { id: 'emp-2', usuario_id: 'u2' },
          { id: 'emp-3', usuario_id: 'u3' },
        ]);
      }
      return Promise.resolve([]);
    }),
  };
  const notifications = { notificar: jest.fn().mockResolvedValue(undefined) };
  const realtime = { emitToEmployee: jest.fn(), emitToDriver: jest.fn() };
  const servicio = new ChallengeConditionsService(
    dataSource as never,
    notifications as never,
    realtime as never,
  );
  return { servicio, consultas, notifications, realtime };
}

describe('ChallengeConditionsService.desbloquear', () => {
  it('desbloquea y avisa al resto de la categoria, no a quien lo desbloqueo', async () => {
    const { servicio, notifications, realtime } = armar();

    await servicio.desbloquear(RETO, PARTICIPANTE, ADMIN);

    expect(notifications.notificar).toHaveBeenCalledTimes(2);
    const [usuario, aviso] = notifications.notificar.mock.calls[0] as [
      string,
      { titulo: string; dedupeKey: string },
    ];
    expect(usuario).toBe('u2');
    expect(aviso.titulo).toBe('Ana desbloqueó un reto');
    expect(aviso.dedupeKey).toBe(
      `reto-desbloqueado:${RETO}:${PARTICIPANTE}:emp-2`,
    );
    expect(realtime.emitToEmployee).toHaveBeenCalledTimes(2);
    expect(realtime.emitToDriver).not.toHaveBeenCalled();
  });

  it('repetirlo no vuelve a avisar', async () => {
    const { servicio, notifications } = armar({ desbloqueo: false });
    await servicio.desbloquear(RETO, PARTICIPANTE, ADMIN);
    expect(notifications.notificar).not.toHaveBeenCalled();
  });

  it('solo el admin puede desbloquear', async () => {
    const { servicio, notifications } = armar();
    await expect(
      servicio.desbloquear(RETO, PARTICIPANTE, JEFE),
    ).rejects.toThrow(ForbiddenException);
    expect(notifications.notificar).not.toHaveBeenCalled();
  });

  it('una persona que no participa es 404', async () => {
    const { servicio } = armar({ participa: false });
    await expect(
      servicio.desbloquear(RETO, PARTICIPANTE, ADMIN),
    ).rejects.toThrow(NotFoundException);
  });
});

describe('ChallengeConditionsService.marcarCondicion', () => {
  it('marca una condicion como cumplida dejando quien la marco', async () => {
    const { servicio, consultas } = armar();
    await servicio.marcarCondicion(RETO, PARTICIPANTE, 'cond-1', true, ADMIN);
    const insercion = consultas.find(([sql]) =>
      sql.includes('INSERT INTO challenge_condition_progress'),
    );
    expect(insercion?.[1]).toEqual(['cond-1', PARTICIPANTE, 'admin-1']);
  });

  it('desmarcar borra el avance', async () => {
    const { servicio, consultas } = armar();
    await servicio.marcarCondicion(RETO, PARTICIPANTE, 'cond-1', false, ADMIN);
    expect(
      consultas.some(([sql]) =>
        sql.includes('DELETE FROM challenge_condition_progress'),
      ),
    ).toBe(true);
  });

  it('un jefe no puede marcar condiciones', async () => {
    const { servicio } = armar();
    await expect(
      servicio.marcarCondicion(RETO, PARTICIPANTE, 'cond-1', true, JEFE),
    ).rejects.toThrow(ForbiddenException);
  });
});

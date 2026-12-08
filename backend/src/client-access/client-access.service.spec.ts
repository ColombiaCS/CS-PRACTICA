import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { Clientes } from '../clients/entities/client.entity';
import { Mailer } from '../common/mail/mailer';
import { Usuarios } from '../users/entities/user.entity';
import { ClientAccessService } from './client-access.service';
import { AccesoDeCliente } from './entities/client-access-log.entity';

const ADMIN = { id: 'admin-1' } as Usuarios;
const CLIENTE_ID = '11111111-1111-4111-8111-111111111111';

function crear(opciones: {
  cliente?: Partial<Clientes> | null;
  enCurso?: number;
}) {
  const cliente =
    opciones.cliente === undefined
      ? { id: CLIENTE_ID, usuarioId: 'u-1', accesoEstado: 'en_espera' }
      : opciones.cliente;
  const manager = {
    findOne: jest.fn().mockResolvedValue(cliente),
    query: jest.fn().mockResolvedValue([{ total: opciones.enCurso ?? 0 }]),
    update: jest.fn().mockResolvedValue(undefined),
    create: jest.fn((_entidad: unknown, datos: object) => ({ ...datos })),
    save: jest.fn().mockResolvedValue(undefined),
  };
  const dataSource = {
    transaction: jest.fn((fn: (m: unknown) => Promise<unknown>) => fn(manager)),
    manager: {
      findOne: jest
        .fn()
        .mockResolvedValue({ id: 'u-1', email: 'cliente@example.com' }),
    },
    query: jest.fn(),
  };
  const mailer = { enviar: jest.fn().mockResolvedValue(undefined) };
  const config = {
    getOrThrow: jest.fn().mockReturnValue('https://sitio.test,http://x'),
  };
  const servicio = new ClientAccessService(
    dataSource as unknown as DataSource,
    mailer as unknown as Mailer,
    config as unknown as ConfigService,
  );
  return { servicio, manager, dataSource, mailer };
}

describe('ClientAccessService.cambiarEstado', () => {
  it('concede desde en espera, deja la bitacora con quien y por que, y avisa por correo', async () => {
    const { servicio, manager, mailer } = crear({});

    await expect(
      servicio.cambiarEstado(
        CLIENTE_ID,
        'conceder',
        { motivo: 'Recomendado por una modelo' },
        ADMIN,
      ),
    ).resolves.toEqual({ estado: 'concedido' });

    // La ficha se bloquea para serializar a dos admins sobre el mismo cliente.
    expect(manager.findOne).toHaveBeenCalledWith(
      Clientes,
      expect.objectContaining({ lock: { mode: 'pessimistic_write' } }),
    );
    expect(manager.update).toHaveBeenCalledWith(
      Clientes,
      { id: CLIENTE_ID },
      expect.objectContaining({
        accesoEstado: 'concedido',
        accesoOrigen: 'manual',
        accesoActualizadoPor: 'admin-1',
      }),
    );
    expect(manager.create).toHaveBeenCalledWith(AccesoDeCliente, {
      clienteId: CLIENTE_ID,
      estadoAnterior: 'en_espera',
      estadoNuevo: 'concedido',
      origen: 'manual',
      motivo: 'Recomendado por una modelo',
      actorUserId: 'admin-1',
    });
    const correo = (
      mailer.enviar.mock.calls[0] as [{ para: string; texto: string }]
    )[0];
    expect(correo.para).toBe('cliente@example.com');
    expect(correo.texto).toContain('https://sitio.test/ingresar');
  });

  it('un fallo del correo no deshace la concesion', async () => {
    const { servicio, mailer } = crear({});
    mailer.enviar.mockRejectedValueOnce(new Error('sin proveedor'));

    await expect(
      servicio.cambiarEstado(
        CLIENTE_ID,
        'conceder',
        { motivo: 'Aprobado' },
        ADMIN,
      ),
    ).resolves.toEqual({ estado: 'concedido' });
  });

  it('rechazar y revocar no mandan correo', async () => {
    const enEspera = crear({});
    await enEspera.servicio.cambiarEstado(
      CLIENTE_ID,
      'rechazar',
      { motivo: 'No cumple el perfil' },
      ADMIN,
    );
    const concedido = crear({
      cliente: { id: CLIENTE_ID, usuarioId: 'u-1', accesoEstado: 'concedido' },
    });
    await concedido.servicio.cambiarEstado(
      CLIENTE_ID,
      'revocar',
      { motivo: 'Conducta reportada' },
      ADMIN,
    );

    expect(enEspera.mailer.enviar).not.toHaveBeenCalled();
    expect(concedido.mailer.enviar).not.toHaveBeenCalled();
  });

  it.each([
    ['rechazar', 'concedido'],
    ['rechazar', 'revocado'],
    ['revocar', 'en_espera'],
    ['revocar', 'rechazado'],
    ['conceder', 'concedido'],
  ] as const)(
    '%s desde %s es un 409 y no escribe nada',
    async (accion, desde) => {
      const { servicio, manager } = crear({
        cliente: { id: CLIENTE_ID, usuarioId: 'u-1', accesoEstado: desde },
      });

      await expect(
        servicio.cambiarEstado(
          CLIENTE_ID,
          accion,
          { motivo: 'Motivo valido' },
          ADMIN,
        ),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(manager.update).not.toHaveBeenCalled();
      expect(manager.save).not.toHaveBeenCalled();
    },
  );

  it.each(['rechazado', 'revocado'] as const)(
    'rehabilita a un cliente %s al conceder',
    async (desde) => {
      const { servicio, manager } = crear({
        cliente: { id: CLIENTE_ID, usuarioId: 'u-1', accesoEstado: desde },
      });

      await servicio.cambiarEstado(
        CLIENTE_ID,
        'conceder',
        { motivo: 'Se revisó el caso' },
        ADMIN,
      );

      expect(manager.create).toHaveBeenCalledWith(
        AccesoDeCliente,
        expect.objectContaining({
          estadoAnterior: desde,
          estadoNuevo: 'concedido',
        }),
      );
    },
  );

  it('revocar con un servicio en curso responde 409 con su codigo', async () => {
    const { servicio, manager } = crear({
      cliente: { id: CLIENTE_ID, usuarioId: 'u-1', accesoEstado: 'concedido' },
      enCurso: 1,
    });

    const error = await servicio
      .cambiarEstado(
        CLIENTE_ID,
        'revocar',
        { motivo: 'Conducta reportada' },
        ADMIN,
      )
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toMatchObject({
      codigo: 'SERVICIO_EN_CURSO',
    });
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('revocar con un servicio en curso procede si se confirma explicitamente', async () => {
    const { servicio, manager } = crear({
      cliente: { id: CLIENTE_ID, usuarioId: 'u-1', accesoEstado: 'concedido' },
      enCurso: 2,
    });

    await expect(
      servicio.cambiarEstado(
        CLIENTE_ID,
        'revocar',
        { motivo: 'Conducta reportada', confirmarServicioEnCurso: true },
        ADMIN,
      ),
    ).resolves.toEqual({ estado: 'revocado' });
    expect(manager.update).toHaveBeenCalled();
  });

  it('un cliente inexistente es 404 y una ficha sin cuenta web es 400', async () => {
    const inexistente = crear({ cliente: null });
    await expect(
      inexistente.servicio.cambiarEstado(
        CLIENTE_ID,
        'conceder',
        { motivo: 'Motivo valido' },
        ADMIN,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);

    const sinCuenta = crear({
      cliente: { id: CLIENTE_ID, usuarioId: null, accesoEstado: 'en_espera' },
    });
    await expect(
      sinCuenta.servicio.cambiarEstado(
        CLIENTE_ID,
        'conceder',
        { motivo: 'Motivo valido' },
        ADMIN,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('ClientAccessService ajustes y purga', () => {
  it('rechaza un PATCH de ajustes vacio', async () => {
    const { servicio } = crear({});
    await expect(servicio.actualizarAjustes({}, ADMIN)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('el modo publico no revela nada mas que modo y lista de espera', async () => {
    const { servicio, dataSource } = crear({});
    dataSource.manager.findOne.mockResolvedValueOnce({
      id: 1,
      modo: 'exclusivo',
      listaDeEsperaAbierta: false,
      updatedByUserId: 'admin-1',
    });

    await expect(servicio.modoPublico()).resolves.toEqual({
      modo: 'exclusivo',
      listaDeEspera: false,
    });
  });

  it('purga solo cuentas en espera mas viejas que 90 dias y vuelve a comprobar el estado', async () => {
    const { servicio, dataSource, manager } = crear({});
    const ahora = new Date('2026-12-08T12:00:00Z');
    dataSource.query.mockResolvedValueOnce([
      { id: 'c-1', usuario_id: 'u-1' },
      { id: 'c-2', usuario_id: 'u-2' },
    ]);
    // La segunda ya no estaba en espera al borrar: otro admin la concedio.
    manager.query
      .mockResolvedValueOnce([{ id: 'c-1' }])
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce([]);

    await expect(servicio.purgarSolicitudesVencidas(ahora)).resolves.toBe(1);

    const [sql, params] = dataSource.query.mock.calls[0] as [
      string,
      [Date, number],
    ];
    expect(sql).toContain(`acceso_estado = 'en_espera'`);
    expect(params[0].toISOString()).toBe('2026-09-09T12:00:00.000Z');
    const borrados = manager.query.mock.calls.map(([consulta]) =>
      String(consulta),
    );
    expect(borrados.some((c) => c.includes('DELETE FROM usuarios'))).toBe(true);
    expect(
      borrados.filter((c) => c.includes('DELETE FROM usuarios')),
    ).toHaveLength(1);
  });

  it('una solicitud que no se puede borrar se omite y no frena al resto', async () => {
    const { servicio, dataSource, manager } = crear({});
    dataSource.query.mockResolvedValueOnce([
      { id: 'c-1', usuario_id: 'u-1' },
      { id: 'c-2', usuario_id: 'u-2' },
    ]);
    manager.query
      .mockRejectedValueOnce(new Error('violates foreign key'))
      .mockResolvedValueOnce([{ id: 'c-2' }])
      .mockResolvedValueOnce(undefined);

    await expect(servicio.purgarSolicitudesVencidas()).resolves.toBe(1);
  });

  it('una cuenta con servicio ligado (FK) queda marcada en la bitacora, el resto sigue y la consulta no la vuelve a elegir', async () => {
    const { servicio, dataSource, manager } = crear({});
    dataSource.query
      .mockResolvedValueOnce([
        { id: 'c-1', usuario_id: 'u-1' },
        { id: 'c-2', usuario_id: 'u-2' },
      ])
      .mockResolvedValueOnce(undefined);
    manager.query
      .mockRejectedValueOnce(
        Object.assign(new Error('violates foreign key'), { code: '23503' }),
      )
      .mockResolvedValueOnce([{ id: 'c-2' }])
      .mockResolvedValueOnce(undefined);

    await expect(servicio.purgarSolicitudesVencidas()).resolves.toBe(1);

    const [seleccion] = dataSource.query.mock.calls[0] as [string];
    expect(seleccion).toContain(`origen = 'purga_omitida'`);
    const [sql, params] = dataSource.query.mock.calls[1] as [string, string[]];
    expect(sql).toContain('INSERT INTO accesos_de_cliente');
    expect(params[0]).toBe('c-1');
    expect(params[1]).toBe('purga_omitida');
    expect(dataSource.query).toHaveBeenCalledTimes(2);
  });

  it('un fallo transitorio no marca la cuenta: se reintenta al dia siguiente', async () => {
    const { servicio, dataSource, manager } = crear({});
    dataSource.query.mockResolvedValueOnce([{ id: 'c-1', usuario_id: 'u-1' }]);
    manager.query.mockRejectedValueOnce(new Error('connection reset'));

    await expect(servicio.purgarSolicitudesVencidas()).resolves.toBe(0);
    expect(dataSource.query).toHaveBeenCalledTimes(1);
  });

  it('apagar el interruptor concede a los en espera con asiento en la bitacora, en una transaccion', async () => {
    const { servicio, dataSource, manager } = crear({});
    manager.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce([{ total: 3 }]);
    dataSource.query.mockResolvedValueOnce([{ total: 0 }]);

    await servicio.actualizarAjustes({ modo: 'abierto' }, ADMIN);

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    const [sql, params] = manager.query.mock.calls[1] as [string, string[]];
    expect(sql).toContain(`acceso_estado = 'en_espera'`);
    expect(sql).toContain(`acceso_estado = 'concedido'`);
    expect(sql).toContain('INSERT INTO accesos_de_cliente');
    // Rechazados y revocados no se tocan: el filtro es solo en_espera.
    expect(sql).not.toContain('rechazado');
    expect(sql).not.toContain('revocado');
    expect(params[0]).toBe('admin-1');
  });

  it('encender el modo exclusivo o tocar solo la lista de espera no concede a nadie', async () => {
    const { servicio, dataSource, manager } = crear({});
    manager.query.mockResolvedValue(undefined);
    dataSource.query.mockResolvedValue([{ total: 0 }]);

    await servicio.actualizarAjustes({ modo: 'exclusivo' }, ADMIN);
    await servicio.actualizarAjustes({ listaDeEsperaAbierta: false }, ADMIN);

    // Solo el upsert de cada llamada, sin la concesion masiva.
    expect(manager.query).toHaveBeenCalledTimes(2);
  });
});

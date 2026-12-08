import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { UploadService } from '../upload/upload.service';
import { StaffDepartureService } from './staff-departure.service';

type Consulta = { sql: string; parametros: unknown[] };

interface Escenario {
  persona?: Record<string, unknown> | null;
  servicios?: Array<{ id: string; estado: string }>;
  viajes?: Array<{ id: string; estado: string; oferta: boolean }>;
  historial?: Array<{ tabla: string; n: number }>;
  fallaElBorradoCon?: string;
  otrosAdmins?: number;
}

const PERSONA = {
  usuario_id: '11111111-1111-4111-8111-111111111111',
  rol: 'empleada',
  activo: true,
  dado_de_baja_at: null,
  empleada_id: '22222222-2222-4222-8222-222222222222',
  chofer_id: null,
  nombre: 'Valentina',
};

const ACTOR = '99999999-9999-4999-8999-999999999999';

function armar(escenario: Escenario = {}) {
  const consultas: Consulta[] = [];
  const query = jest.fn((sql: string, parametros: unknown[] = []) => {
    consultas.push({ sql, parametros });
    if (sql.includes('pg_constraint')) {
      return Promise.resolve([
        {
          tabla: 'servicios',
          columna: 'empleada_id',
          referida: 'empleadas',
          accion: 'r',
        },
        {
          tabla: 'empleada_fotos',
          columna: 'empleada_id',
          referida: 'empleadas',
          accion: 'c',
        },
      ]);
    }
    if (sql.includes('FOR UPDATE OF u')) {
      const persona =
        escenario.persona === undefined ? PERSONA : escenario.persona;
      return Promise.resolve(persona ? [persona] : []);
    }
    if (sql.includes("rol = 'admin'")) {
      return Promise.resolve([{ otros: escenario.otrosAdmins ?? 1 }]);
    }
    if (sql.includes('FROM servicios s')) {
      return Promise.resolve(escenario.servicios ?? []);
    }
    if (sql.includes('FROM viajes v')) {
      return Promise.resolve(escenario.viajes ?? []);
    }
    if (
      sql.includes('FROM group_service_requests') ||
      sql.includes('FROM solicitudes_servicio_manual')
    ) {
      return Promise.resolve([]);
    }
    if (sql.includes('UNION ALL\n') || sql.includes('AS tabla, count(*)')) {
      return Promise.resolve(escenario.historial ?? []);
    }
    if (sql.includes('foto_perfil_url AS url')) {
      return Promise.resolve([{ url: 'https://r2/perfil.jpg' }]);
    }
    if (sql.startsWith('DELETE FROM usuarios') && escenario.fallaElBorradoCon) {
      return Promise.reject(
        Object.assign(new Error('fallo simulado'), {
          driverError: { code: escenario.fallaElBorradoCon },
        }),
      );
    }
    return Promise.resolve([]);
  });
  const manager = { query };
  const dataSource = {
    query: (sql: string, parametros?: unknown[]) => query(sql, parametros),
    transaction: (trabajo: (m: typeof manager) => Promise<unknown>) =>
      trabajo(manager),
  } as unknown as DataSource;
  const deleteFile = jest.fn().mockResolvedValue(undefined);
  const upload = { deleteFile } as unknown as UploadService;
  const service = new StaffDepartureService(dataSource, upload);
  const ejecutadas = (fragmento: string) =>
    consultas.filter((c) => c.sql.includes(fragmento));
  return { service, deleteFile, ejecutadas };
}

describe('StaffDepartureService', () => {
  it('borra de verdad a quien no dejó historial y anota la bitácora', async () => {
    const { service, deleteFile, ejecutadas } = armar();

    const resultado = await service.eliminarOBaja(
      'empleada',
      PERSONA.empleada_id,
      'Nunca llegó a trabajar con la agencia',
      ACTOR,
    );

    expect(resultado.resultado).toBe('eliminado');
    expect(resultado.deleted).toBe(true);
    expect(ejecutadas('DELETE FROM usuarios')).toHaveLength(1);
    expect(ejecutadas('INSERT INTO bajas_de_personas')[0].parametros).toContain(
      'eliminado',
    );
    // Las fotos de R2 se borran solo después de confirmar el borrado.
    expect(deleteFile).toHaveBeenCalledWith('https://r2/perfil.jpg');
  });

  it('da de baja y conserva todo cuando hay historial', async () => {
    const { service, deleteFile, ejecutadas } = armar({
      historial: [{ tabla: 'servicios', n: 3 }],
    });

    const resultado = await service.eliminarOBaja(
      'empleada',
      PERSONA.empleada_id,
      'Dejó la agencia, se conserva su historial',
      ACTOR,
    );

    expect(resultado.resultado).toBe('baja');
    expect(resultado.deleted).toBe(false);
    expect(resultado.historial).toEqual(['servicios']);
    expect(resultado.mensaje).not.toMatch(/foreign|foránea|constraint/i);
    expect(ejecutadas('DELETE FROM usuarios')).toHaveLength(0);
    expect(ejecutadas('SET activo = false')).toHaveLength(1);
    expect(ejecutadas('UPDATE auth_sessions SET revoked_at')).toHaveLength(1);
    expect(deleteFile).not.toHaveBeenCalled();
  });

  it('cae a la baja si la base rechaza el borrado por una clave foránea', async () => {
    const { service, deleteFile, ejecutadas } = armar({
      fallaElBorradoCon: '23503',
    });

    const resultado = await service.eliminarOBaja(
      'empleada',
      PERSONA.empleada_id,
      'Dejó la agencia, se conserva su historial',
      ACTOR,
    );

    expect(resultado.resultado).toBe('baja');
    expect(ejecutadas('ROLLBACK TO SAVEPOINT')).toHaveLength(1);
    expect(deleteFile).not.toHaveBeenCalled();
  });

  it('un error distinto de clave foránea no se esconde como baja', async () => {
    const { service } = armar({ fallaElBorradoCon: '57014' });

    await expect(
      service.eliminarOBaja(
        'empleada',
        PERSONA.empleada_id,
        'motivo largo ok',
        ACTOR,
      ),
    ).rejects.toMatchObject({ driverError: { code: '57014' } });
  });

  it('responde 409 con cuántos y cuáles si hay servicios abiertos', async () => {
    const { service, ejecutadas } = armar({
      servicios: [
        { id: 'abcdef1234567890', estado: 'en_curso' },
        { id: '1234567890abcdef', estado: 'agendado' },
      ],
    });

    const intento = service.eliminarOBaja(
      'empleada',
      PERSONA.empleada_id,
      'Dejó la agencia, se conserva su historial',
      ACTOR,
    );

    await expect(intento).rejects.toBeInstanceOf(ConflictException);
    await expect(intento).rejects.toThrow(/2 servicios abiertos/);
    await expect(intento).rejects.toThrow(/abcdef12, en curso/);
    expect(ejecutadas('SET activo = false')).toHaveLength(0);
    expect(ejecutadas('DELETE FROM usuarios')).toHaveLength(0);
  });

  it('un chofer con una oferta abierta no se puede dar de baja', async () => {
    const { service } = armar({
      persona: {
        ...PERSONA,
        rol: 'chofer',
        empleada_id: null,
        chofer_id: 'c-1',
      },
      viajes: [{ id: 'aaaaaaaa11112222', estado: 'notificado', oferta: true }],
    });

    await expect(
      service.eliminarOBaja('chofer', 'c-1', 'motivo largo ok', ACTOR),
    ).rejects.toThrow(/1 oferta de viaje abierta/);
  });

  it('no deja quitarse a uno mismo ni al último administrador', async () => {
    const propia = armar();
    await expect(
      propia.service.eliminarOBaja(
        'usuario',
        PERSONA.usuario_id,
        'motivo largo ok',
        PERSONA.usuario_id,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    const ultimo = armar({
      persona: { ...PERSONA, rol: 'admin', empleada_id: null },
      otrosAdmins: 0,
    });
    await expect(
      ultimo.service.eliminarOBaja(
        'usuario',
        PERSONA.usuario_id,
        'motivo largo ok',
        ACTOR,
      ),
    ).rejects.toThrow(/único administrador/);
  });

  it('responde 404 si la persona no existe', async () => {
    const { service } = armar({ persona: null });

    await expect(
      service.eliminarOBaja('chofer', 'x', 'motivo largo ok', ACTOR),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('una persona ya dada de baja no se vuelve a dar de baja', async () => {
    const { service } = armar({
      persona: { ...PERSONA, activo: false, dado_de_baja_at: new Date() },
    });

    await expect(
      service.eliminarOBaja('empleada', 'x', 'motivo largo ok', ACTOR),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('reactiva a quien está de baja y lo anota', async () => {
    const { service, ejecutadas } = armar({
      persona: { ...PERSONA, activo: false, dado_de_baja_at: new Date() },
    });

    const resultado = await service.reactivar(
      'empleada',
      PERSONA.empleada_id,
      'Regresó a la agencia',
      ACTOR,
    );

    expect(resultado.resultado).toBe('reactivada');
    expect(ejecutadas('SET activo = true')).toHaveLength(1);
    expect(ejecutadas('INSERT INTO bajas_de_personas')[0].parametros).toContain(
      'reactivacion',
    );
  });

  it('no reactiva a quien no está de baja', async () => {
    const { service } = armar();

    await expect(
      service.reactivar('empleada', 'x', 'motivo largo ok', ACTOR),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

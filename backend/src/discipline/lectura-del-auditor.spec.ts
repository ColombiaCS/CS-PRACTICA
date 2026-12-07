import { ForbiddenException } from '@nestjs/common';
import { DisciplineService } from './discipline.service';

/*
 * El auditor lee la disciplina de todo el sistema, pero una lectura suya no
 * puede escribir nada: ni caducar suspensiones ni ver cuentas de personal.
 */
describe('DisciplineService: lecturas del auditor', () => {
  const AUDITOR = { id: 'aud-1', rol: 'auditor' } as never;
  const EMPLEADA = { id: 'emp-1', rol: 'empleada' } as never;

  function armar(sanciones: Array<Record<string, unknown>> = []) {
    const consulta = {
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue(sanciones),
    };
    const servicio = Object.create(
      DisciplineService.prototype,
    ) as DisciplineService;
    const expireSanctions = jest.fn();
    Object.assign(servicio, {
      expireSanctions,
      sanctions: { createQueryBuilder: jest.fn(() => consulta) },
      reports: {
        findOneBy: jest.fn().mockResolvedValue({ id: 'r1' }),
        createQueryBuilder: jest.fn(() => ({
          andWhere: jest.fn().mockReturnThis(),
          orderBy: jest.fn().mockReturnThis(),
          getMany: jest.fn().mockResolvedValue([{ id: 'r1' }]),
        })),
      },
      dataSource: { query: jest.fn() },
    });
    return { servicio, consulta, expireSanctions };
  }

  it('lista las sanciones sin caducar nada y sin acotar por jefe', async () => {
    const { servicio, consulta, expireSanctions } = armar();
    await servicio.listSanctions(AUDITOR);
    expect(expireSanctions).not.toHaveBeenCalled();
    expect(consulta.andWhere).not.toHaveBeenCalled();
  });

  it('marca como vencida la suspension que ya paso, sin guardarla', async () => {
    const { servicio } = armar([
      {
        id: 's1',
        type: 'suspension',
        status: 'active',
        endsAt: new Date(Date.now() - 1000),
      },
      {
        id: 's2',
        type: 'permanent_ban',
        status: 'active',
        endsAt: null,
      },
    ]);
    const lista = (await servicio.listSanctions(AUDITOR)) as Array<{
      id: string;
      status: string;
    }>;
    expect(lista.map((s) => [s.id, s.status])).toEqual([
      ['s1', 'expired'],
      ['s2', 'active'],
    ]);
  });

  it('lista todos los reportes de conducta con los nombres resueltos', async () => {
    const { servicio } = armar();
    const reportes = [
      {
        id: 'r1',
        reporterType: 'client',
        reporterId: 'c1',
        subjectType: 'boss',
        subjectId: 'j1',
      },
    ];
    Object.assign(servicio, {
      reports: {
        createQueryBuilder: jest.fn(() => ({
          andWhere: jest.fn().mockReturnThis(),
          orderBy: jest.fn().mockReturnThis(),
          getMany: jest.fn().mockResolvedValue(reportes),
        })),
      },
      dataSource: {
        query: jest
          .fn()
          .mockResolvedValue([{ tipo: 'client', id: 'c1', nombre: 'Roberto' }]),
      },
    });
    const [reporte] = (await servicio.listReports(AUDITOR, {})) as Array<
      Record<string, unknown>
    >;
    expect(reporte.reporterName).toBe('Roberto');
    // Una cuenta de personal no se nombra.
    expect(reporte.subjectName).toBeNull();
  });

  it('el caso de un servicio no lleva el correo del jefe', async () => {
    const { servicio } = armar();
    const query = jest
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'sv1', jefeEmail: 'jefe@ejemplo.com' }]);
    Object.assign(servicio, { dataSource: { query } });
    const caso = await servicio.getCaso('sv1', AUDITOR);
    expect(caso.servicio.jefeEmail).toBeNull();
  });

  it('una empleada sigue sin poder leer sanciones, expedientes ni casos', async () => {
    const { servicio } = armar();
    await expect(servicio.listSanctions(EMPLEADA)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(
      servicio.getDossier(EMPLEADA, 'client', 'c1'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(servicio.getCaso('sv1', EMPLEADA)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('las escrituras de disciplina rechazan al auditor', async () => {
    const { servicio } = armar();
    await expect(
      servicio.closeReport(
        'r1',
        { outcome: 'confirmado', resolution: 'x' } as never,
        AUDITOR,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});

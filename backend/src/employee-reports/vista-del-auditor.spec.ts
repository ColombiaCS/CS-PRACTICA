import { ForbiddenException } from '@nestjs/common';
import { EmployeeReportsService } from './employee-reports.service';
import {
  recortarEventoParaAuditor,
  recortarReporteParaAuditor,
} from './vista-del-auditor';
import type { EmployeeReport } from './entities/employee-report.entity';
import type { EmployeeReportHistory } from './entities/employee-report-history.entity';

const REPORTE = {
  id: 'rep-1',
  bossId: 'jefe-1',
  employeeId: 'emp-1',
  description: 'Llego tarde',
  assignedAdminId: 'adm-1',
  employee: { id: 'emp-1', nombreArtistico: 'Aurora', nombreReal: 'Ana Perez' },
  client: { id: 'cli-1', nombre: 'Roberto', telefono: '4420000000' },
  driver: { id: 'cho-1', nombre: 'Gerardo', telefono: '4421111111' },
  assignedAdmin: { id: 'adm-1', email: 'admin@ejemplo.com' },
  boss: { id: 'jefe-1', email: 'jefe@ejemplo.com' },
  service: {
    id: 'sv-1',
    estado: 'finalizado',
    calificacion: 4,
    prorrogasUsadas: 1,
    prorrogases: [],
    ubicacionClienteLat: 20.5,
    totalFinal: 5000,
  },
  history: [
    {
      id: 'h1',
      action: 'nota',
      note: 'Se reviso',
      actor: { id: 'adm-1', email: 'admin@ejemplo.com', rol: 'admin' },
    },
    { id: 'h2', action: 'creado', note: null, actor: null },
  ],
} as unknown as EmployeeReport;

describe('recortarReporteParaAuditor', () => {
  it('deja solo el nombre de las personas y ningun correo ni telefono', () => {
    const vista = recortarReporteParaAuditor(REPORTE);
    const texto = JSON.stringify(vista);
    expect(vista.client).toEqual({ id: 'cli-1', nombre: 'Roberto' });
    expect(vista.driver).toEqual({ id: 'cho-1', nombre: 'Gerardo' });
    expect(vista.employee).toEqual({ id: 'emp-1', nombreArtistico: 'Aurora' });
    for (const secreto of [
      '@ejemplo.com',
      '4420000000',
      '4421111111',
      'Ana Perez',
      'ubicacionClienteLat',
      'totalFinal',
    ]) {
      expect(texto).not.toContain(secreto);
    }
    expect(vista.assignedAdmin).toBeNull();
    expect(vista.description).toBe('Llego tarde');
  });

  it('conserva del servicio lo que sirve para juzgar el caso', () => {
    expect(recortarReporteParaAuditor(REPORTE).service).toEqual({
      id: 'sv-1',
      estado: 'finalizado',
      calificacion: 4,
      prorrogasUsadas: 1,
      prorrogases: [],
    });
  });

  it('el historial conserva la nota y el rol, no la cuenta', () => {
    const [con, sin] = recortarReporteParaAuditor(REPORTE).history;
    expect(con.note).toBe('Se reviso');
    expect(con.actor).toEqual({ rol: 'admin' });
    expect(sin.actor).toBeNull();
    expect(
      recortarEventoParaAuditor({
        actor: { rol: 'jefe', email: 'x@y.z' },
      } as unknown as EmployeeReportHistory).actor,
    ).toEqual({ rol: 'jefe' });
  });
});

describe('EmployeeReportsService para el auditor', () => {
  const AUDITOR = { id: 'aud-1', rol: 'auditor' } as never;

  function armar() {
    const qb = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getManyAndCount: jest.fn().mockResolvedValue([[REPORTE], 1]),
    };
    const servicio = Object.create(
      EmployeeReportsService.prototype,
    ) as EmployeeReportsService;
    Object.assign(servicio, {
      reports: {
        createQueryBuilder: jest.fn(() => qb),
        findOne: jest.fn().mockResolvedValue(REPORTE),
      },
    });
    return { servicio, qb };
  }

  it('lista todos los reportes, recortados y sin acotar por jefe', async () => {
    const { servicio, qb } = armar();
    const pagina = await servicio.findAll(
      { page: 1, limit: 20, bossId: 'jefe-9' } as never,
      AUDITOR,
    );
    // Ni el filtro por jefe: el auditor no maneja identidades de jefes.
    expect(qb.andWhere).not.toHaveBeenCalled();
    expect(pagina.items[0].client).toEqual({ id: 'cli-1', nombre: 'Roberto' });
  });

  it('abre el detalle de cualquier reporte, recortado', async () => {
    const { servicio } = armar();
    const detalle = await servicio.findOne('rep-1', AUDITOR);
    expect(JSON.stringify(detalle)).not.toContain('@ejemplo.com');
  });

  it('no puede gestionar: toda mutacion exige admin', () => {
    const { servicio } = armar();
    expect(() => servicio.take('rep-1', AUDITOR)).toThrow(ForbiddenException);
  });
});

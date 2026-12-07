import { ForbiddenException } from '@nestjs/common';
import {
  recortarFichaParaAuditor,
  recortarReporteParaAuditor,
} from './alcance';
import { LiquidationsService } from './liquidations.service';

/*
 * El auditor lee el dinero de cualquier jefe y no puede escribir nada: la
 * lectura se prueba aqui contra el alcance del servicio y la escritura contra
 * las barreras que quedan dentro de el, aunque una ruta lo dejara llegar.
 */

const AUDITOR = { id: 'auditor-1', rol: 'auditor' } as never;
const JEFE = { id: 'jefe-1', rol: 'jefe' } as never;
const EMPLEADA = '11111111-1111-4111-8111-111111111111';
const PERIODO = {
  startDate: new Date('2026-11-16T06:00:00Z'),
  endDate: new Date('2026-11-23T05:59:59Z'),
};

// La empleada es de otro jefe: ni principal ni secundario es el actor.
const empleadaAjena = {
  id: EMPLEADA,
  jefeId: 'jefe-otro',
  jefeSecundarioId: null,
  usuarioId: 'u-1',
};

function armar() {
  const servicio = Object.create(LiquidationsService.prototype) as never as {
    getRecords: LiquidationsService['getRecords'];
    listDebts: LiquidationsService['listDebts'];
    listAllDebts: LiquidationsService['listAllDebts'];
    createDebt: LiquidationsService['createDebt'];
    addPayment: LiquidationsService['addPayment'];
    confirmWeeklySettlement: LiquidationsService['confirmWeeklySettlement'];
    undoWeeklySettlement: LiquidationsService['undoWeeklySettlement'];
  };
  Object.assign(servicio, {
    validatePeriod: jest.fn(),
    repository: {
      findEmployee: jest.fn().mockResolvedValue(empleadaAjena),
      findRecords: jest
        .fn()
        .mockResolvedValue([
          { id: 'r1', employeeId: EMPLEADA, employee: empleadaAjena },
        ]),
    },
    debts: {
      find: jest.fn().mockResolvedValue([
        {
          id: 'd1',
          employeeId: EMPLEADA,
          amount: 100,
          payments: [],
          employee: {
            ...empleadaAjena,
            nombreArtistico: 'Ana',
            nombreReal: 'Ana Perez',
          },
        },
      ]),
    },
    dataSource: { transaction: jest.fn() },
  });
  return servicio;
}

describe('Alcance del auditor en liquidaciones', () => {
  it('ve los registros de la empleada de cualquier jefe', async () => {
    const servicio = armar();
    const registros = await servicio.getRecords(
      { ...PERIODO, employeeId: EMPLEADA } as never,
      AUDITOR,
    );
    expect(registros).toHaveLength(1);
  });

  it('un jefe ajeno sigue sin verlos', async () => {
    const servicio = armar();
    await expect(
      servicio.getRecords({ ...PERIODO, employeeId: EMPLEADA } as never, JEFE),
    ).rejects.toThrow(ForbiddenException);
  });

  it('ve las deudas de cualquier empleada, sin su nombre real', async () => {
    const servicio = armar();
    const visibles = await servicio.listAllDebts(AUDITOR);
    expect(visibles).toHaveLength(1);
    expect(visibles[0].employee).toMatchObject({ name: 'Ana', realName: null });
    expect(await servicio.listAllDebts(JEFE)).toHaveLength(0);
  });

  it('confirmar y deshacer el corte lanzan Forbidden para el auditor', async () => {
    const servicio = armar();
    const query = { ...PERIODO, employeeId: EMPLEADA } as never;
    await expect(
      servicio.confirmWeeklySettlement(query, AUDITOR),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      servicio.undoWeeklySettlement(query, AUDITOR, 'Motivo de la prueba'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('crear deuda y abonar lanzan Forbidden para el auditor', async () => {
    const servicio = armar();
    await expect(
      servicio.createDebt(EMPLEADA, { amount: 10 } as never, AUDITOR),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      servicio.addPayment(EMPLEADA, 'd1', { amount: 10 } as never, AUDITOR),
    ).rejects.toThrow(ForbiddenException);
  });

  it('recorta los datos personales de los registros del reporte', () => {
    const registro = {
      id: 'r1',
      serviceTotal: 500,
      employee: {
        id: EMPLEADA,
        nombreArtistico: 'Ana',
        nombreReal: 'Ana Perez',
        ubicacion: 'secreta',
        usuario: { email: 'a@x.com', telefono: '555' },
        jefe: { id: 'j1', nombre: 'Jefa', email: 'j@x.com' },
        jefeSecundario: null,
      },
      registeredBy: { id: 'u1', nombre: 'Op', email: 'o@x.com' },
    };
    const salida = recortarReporteParaAuditor({
      officeRecords: [registro],
      employeeRecords: [],
    } as never) as unknown as { officeRecords: Array<Record<string, unknown>> };
    const texto = JSON.stringify(salida.officeRecords[0]);
    expect(texto).not.toMatch(/a@x\.com|j@x\.com|o@x\.com|555|secreta|Perez/);
    expect(salida.officeRecords[0]).toMatchObject({
      id: 'r1',
      serviceTotal: 500,
      employee: { id: EMPLEADA, jefe: { id: 'j1' } },
      registeredBy: { id: 'u1' },
    });
    // Ni los nombres de pila de los jefes ni el de quien registro.
    expect(texto).not.toMatch(/Jefa|"Op"/);
  });

  it('la ficha no lleva ids de cuentas del personal en abonos, obligaciones ni deudas', () => {
    const salida = recortarFichaParaAuditor({
      cashPayments: [
        {
          id: 'p1',
          amount: 100,
          registeredByUserId: 'u1',
          revertedByUserId: 'u2',
        },
      ],
      cashObligations: [{ id: 'o1', amount: 50 }],
      debts: [
        {
          id: 'd1',
          amount: 200,
          createdByUserId: 'u3',
          payments: [{ id: 'a1', amount: 10, createdByUserId: 'u4' }],
        },
      ],
    });
    const texto = JSON.stringify(salida);
    expect(texto).not.toMatch(/u1|u2|u3|u4|UserId/);
    expect(salida.cashPayments[0]).toMatchObject({ id: 'p1', amount: 100 });
    expect(salida.debts[0]).toMatchObject({ id: 'd1', amount: 200 });
  });
});

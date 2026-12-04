import { EmployeeMoneyService } from './employee-money.service';
import { LiquidationsService } from './liquidations.service';
import type { LiquidationPeriodQueryDto } from './dto/liquidation-query.dto';
import type { LiquidationRecord } from './entities/liquidation-record.entity';
import type { Usuarios } from '../users/entities/user.entity';

/**
 * El servicio inyecta cinco repositorios y otro servicio. Como lo que hay que
 * comprobar son las cuentas y no el acceso a datos, se instancia sobre el
 * prototipo y se le enchufan dobles, igual que en el resto de pruebas de esta
 * carpeta.
 */
type Privados = {
  variacion(actual: number, anterior: number): number | null;
  periodoAnterior(query: LiquidationPeriodQueryDto): LiquidationPeriodQueryDto;
  rendimiento(registros: LiquidationRecord[]): {
    servicesCount: number;
    cancelledCount: number;
    finesCount: number;
    cancelRate: number;
    averageTicket: number;
    daysWorked: number;
    servicesPerActiveDay: number;
  };
};

const admin = { id: 'admin-1', rol: 'admin' } as Usuarios;

const semana = {
  startDate: new Date('2026-08-17T00:00:00.000Z'),
  endDate: new Date('2026-08-23T23:59:59.999Z'),
} as LiquidationPeriodQueryDto;

function registro(parcial: Partial<LiquidationRecord>): LiquidationRecord {
  return {
    id: Math.random().toString(36).slice(2),
    employeeId: 'emp-1',
    occurredAt: new Date('2026-08-18T15:00:00.000Z'),
    serviceTotal: 1000,
    paymentMethod: 'efectivo',
    cashAmount: 0,
    cardAmounts: [],
    companyPercentage: 40,
    extraAmount: 0,
    promotion: false,
    membershipAmount: 0,
    companyTransportExpense: 0,
    customerTransportCharge: 0,
    transportExcess: 0,
    employeeUberReimbursement: 0,
    employeeCashDue: 0,
    cancelled: false,
    isFine: false,
    fineAmount: 0,
    sourceRole: 'admin',
    ...parcial,
  } as LiquidationRecord;
}

function nuevoServicio() {
  const servicio = Object.create(
    EmployeeMoneyService.prototype,
  ) as EmployeeMoneyService;
  return { servicio, privados: servicio as unknown as Privados };
}

describe('Variacion entre periodos', () => {
  /**
   * Pasar de 0 a 5000 no es un aumento del infinito por ciento: es la primera
   * semana con actividad. La pantalla escribe "sin comparativa" en vez de un
   * numero que enganaria.
   */
  it('no inventa un porcentaje cuando no hay base', () => {
    const { privados } = nuevoServicio();
    expect(privados.variacion(5000, 0)).toBeNull();
  });

  it('calcula la subida con un decimal', () => {
    const { privados } = nuevoServicio();
    expect(privados.variacion(1100, 1000)).toBe(10);
    expect(privados.variacion(1234, 1000)).toBe(23.4);
  });

  it('calcula la bajada en negativo', () => {
    const { privados } = nuevoServicio();
    expect(privados.variacion(800, 1000)).toBe(-20);
  });
});

describe('Periodo anterior', () => {
  /**
   * Se desplaza el rango que pidio la pantalla en vez de calcular semanas
   * naturales, para que la comparativa siempre enfrente periodos del mismo
   * largo aunque el rango pedido no sea una semana.
   */
  it('desplaza el rango hacia atras conservando su duracion', () => {
    const { privados } = nuevoServicio();
    const anterior = privados.periodoAnterior(semana);
    const duracion = (rango: { startDate: Date; endDate: Date }) =>
      rango.endDate.getTime() - rango.startDate.getTime();

    expect(duracion(anterior)).toBe(duracion(semana));
    expect(anterior.endDate.getTime()).toBe(semana.startDate.getTime());
    expect(anterior.startDate.toISOString().slice(0, 10)).toBe('2026-08-10');
  });
});

describe('Rendimiento del periodo', () => {
  it('separa servicios, cancelados y multas', () => {
    const { privados } = nuevoServicio();
    const resultado = privados.rendimiento([
      registro({}),
      registro({}),
      registro({ cancelled: true }),
      registro({ isFine: true, fineAmount: 200 }),
    ]);

    expect(resultado.servicesCount).toBe(2);
    expect(resultado.cancelledCount).toBe(1);
    expect(resultado.finesCount).toBe(1);
  });

  /**
   * La tasa se mide sobre los servicios agendados —hechos mas cancelados— y no
   * sobre todos los registros: meter las multas en el denominador haria bajar
   * la tasa de cancelacion justo cuando a alguien la sancionan.
   */
  it('mide la tasa de cancelacion sin contar las multas', () => {
    const { privados } = nuevoServicio();
    const resultado = privados.rendimiento([
      registro({}),
      registro({}),
      registro({}),
      registro({ cancelled: true }),
      registro({ isFine: true, fineAmount: 500 }),
    ]);

    expect(resultado.cancelRate).toBe(25);
  });

  it('promedia el ticket solo sobre los servicios que se hicieron', () => {
    const { privados } = nuevoServicio();
    const resultado = privados.rendimiento([
      registro({ serviceTotal: 1000 }),
      registro({ serviceTotal: 2000 }),
      registro({ serviceTotal: 9999, cancelled: true }),
    ]);

    expect(resultado.averageTicket).toBe(1500);
  });

  /**
   * Distingue a quien hace cinco servicios en dos dias de quien los reparte en
   * cinco: es la diferencia entre una jornada intensa y una semana floja, y en
   * el total de servicios las dos se ven igual.
   */
  it('cuenta los dias con actividad y el ritmo por dia', () => {
    const { privados } = nuevoServicio();
    const resultado = privados.rendimiento([
      registro({ occurredAt: new Date('2026-08-18T10:00:00.000Z') }),
      registro({ occurredAt: new Date('2026-08-18T22:00:00.000Z') }),
      registro({ occurredAt: new Date('2026-08-19T10:00:00.000Z') }),
    ]);

    expect(resultado.daysWorked).toBe(2);
    expect(resultado.servicesPerActiveDay).toBe(1.5);
  });

  it('no divide entre cero cuando no hubo actividad', () => {
    const { privados } = nuevoServicio();
    const resultado = privados.rendimiento([]);

    expect(resultado.averageTicket).toBe(0);
    expect(resultado.cancelRate).toBe(0);
    expect(resultado.servicesPerActiveDay).toBe(0);
  });
});

describe('Listado de dinero por empleada', () => {
  function montar(datos: {
    registros?: LiquidationRecord[];
    anteriores?: LiquidationRecord[];
    empleadas?: Record<string, unknown>[];
    deudas?: Record<string, unknown>[];
    obligaciones?: Record<string, unknown>[];
    confirmadas?: Record<string, unknown>[];
  }) {
    const { servicio } = nuevoServicio();
    const interno = servicio as unknown as Record<string, unknown>;

    let llamada = 0;
    interno.liquidations = {
      getRecords: jest.fn().mockImplementation(() => {
        llamada += 1;
        return Promise.resolve(
          llamada === 1 ? (datos.registros ?? []) : (datos.anteriores ?? []),
        );
      }),
    };
    interno.employees = { find: () => Promise.resolve(datos.empleadas ?? []) };
    interno.debts = { find: () => Promise.resolve(datos.deudas ?? []) };
    interno.obligations = {
      find: () => Promise.resolve(datos.obligaciones ?? []),
    };
    interno.settlements = {
      find: () => Promise.resolve(datos.confirmadas ?? []),
    };
    return servicio;
  }

  const empleada = {
    id: 'emp-1',
    nombreArtistico: 'Vale',
    nombreReal: 'Valentina',
    jefeId: null,
    jefeSecundarioId: null,
    usuario: { activo: true },
  };

  /**
   * El numero que responde "que hago hoy con esta persona". El efectivo sin
   * entregar ya viene descontado dentro de `netEmployeePay`, asi que volver a
   * restarlo aqui lo contaria dos veces y dejaria el saldo por debajo de lo que
   * de verdad se le debe.
   */
  it('no cuenta dos veces el efectivo al calcular el saldo', async () => {
    const servicio = montar({
      registros: [registro({ serviceTotal: 1000 })],
      empleadas: [empleada],
      obligaciones: [
        {
          employeeId: 'emp-1',
          amount: 200,
          paidAmount: 0,
          status: 'pending',
          calculationStatus: 'ready',
        },
      ],
    });

    const [fila] = await servicio.overview(semana, admin);

    // 60 % de 1000 son 600 brutos; 200 se compensan con el efectivo.
    expect(fila.employeeGrossPay).toBe(600);
    expect(fila.cashOutstanding).toBe(200);
    expect(fila.cashOffset).toBe(200);
    expect(fila.netEmployeePay).toBe(400);
    expect(fila.balance).toBe(400);
  });

  /*
   * El efectivo solo se compensa hasta donde llega su pago. Lo que sobra de ahi
   * es dinero de la casa en su bolsillo, y sin contarlo el panel la daba por
   * "al dia": quince mil pesos en la calle y el filtro de quien debe vacio.
   */
  it('deja en rojo a quien tiene efectivo por encima de lo que se le paga', async () => {
    const servicio = montar({
      empleadas: [empleada],
      obligaciones: [
        {
          employeeId: 'emp-1',
          amount: 15500,
          paidAmount: 0,
          status: 'pending',
          calculationStatus: 'ready',
        },
      ],
    });

    const [fila] = await servicio.overview(semana, admin);

    // Sin servicios esta semana no hay pago con el que compensar.
    expect(fila.employeeGrossPay).toBe(0);
    expect(fila.cashOffset).toBe(0);
    expect(fila.remainingCashDebt).toBe(15500);
    expect(fila.balance).toBe(-15500);
  });

  it('solo queda por entregar lo que el pago no alcanzo a cubrir', async () => {
    const servicio = montar({
      registros: [registro({ serviceTotal: 1000 })],
      empleadas: [empleada],
      obligaciones: [
        {
          employeeId: 'emp-1',
          amount: 1000,
          paidAmount: 0,
          status: 'pending',
          calculationStatus: 'ready',
        },
      ],
    });

    const [fila] = await servicio.overview(semana, admin);

    // 600 brutos contra 1000 de efectivo: se compensan 600 y quedan 400.
    expect(fila.cashOffset).toBe(600);
    expect(fila.netEmployeePay).toBe(0);
    expect(fila.remainingCashDebt).toBe(400);
    expect(fila.balance).toBe(-400);
  });

  it('resta del saldo la deuda viva de la empleada', async () => {
    const servicio = montar({
      registros: [registro({ serviceTotal: 1000 })],
      empleadas: [empleada],
      deudas: [
        {
          employeeId: 'emp-1',
          amount: 250,
          status: 'pending',
          payments: [{ amount: 100, deletedAt: null }],
        },
      ],
    });

    const [fila] = await servicio.overview(semana, admin);

    expect(fila.debtOutstanding).toBe(150);
    expect(fila.balance).toBe(450);
  });

  /**
   * Una empleada que no trabajo esta semana pero arrastra una deuda es justo a
   * quien no se puede perder de vista. Con un listado construido solo desde los
   * registros del periodo desaparecia de la pantalla.
   */
  it('incluye a quien no trabajo pero sigue debiendo', async () => {
    const servicio = montar({
      registros: [],
      empleadas: [empleada],
      deudas: [
        {
          employeeId: 'emp-1',
          amount: 500,
          status: 'pending',
          payments: [],
        },
      ],
    });

    const filas = await servicio.overview(semana, admin);

    expect(filas).toHaveLength(1);
    expect(filas[0].servicesCount).toBe(0);
    expect(filas[0].debtOutstanding).toBe(500);
    expect(filas[0].balance).toBe(-500);
  });

  it('ignora los abonos anulados al medir la deuda', async () => {
    const servicio = montar({
      registros: [],
      empleadas: [empleada],
      deudas: [
        {
          employeeId: 'emp-1',
          amount: 500,
          status: 'pending',
          payments: [{ amount: 500, deletedAt: new Date() }],
        },
      ],
    });

    const [fila] = await servicio.overview(semana, admin);

    expect(fila.debtOutstanding).toBe(500);
  });

  /**
   * Confirmada la semana, los numeros de la fila salen de la liquidacion
   * guardada y no de recalcular el corte: si un registro cambia despues, lo que
   * se le pago a la empleada sigue siendo lo que se le pago.
   */
  it('respeta las cifras guardadas cuando la semana ya esta confirmada', async () => {
    const servicio = montar({
      registros: [registro({ serviceTotal: 1000 })],
      empleadas: [empleada],
      confirmadas: [
        {
          employeeId: 'emp-1',
          grossEmployeePay: 555,
          cashOffset: 55,
          netEmployeePay: 500,
          confirmedAt: new Date('2026-08-24T10:00:00.000Z'),
        },
      ],
    });

    const [fila] = await servicio.overview(semana, admin);

    expect(fila.settlementStatus).toBe('confirmed');
    expect(fila.employeeGrossPay).toBe(555);
    expect(fila.netEmployeePay).toBe(500);
  });

  it('compara las ventas con las del periodo anterior', async () => {
    const servicio = montar({
      registros: [registro({ serviceTotal: 1200 })],
      anteriores: [registro({ serviceTotal: 1000 })],
      empleadas: [empleada],
    });

    const [fila] = await servicio.overview(semana, admin);

    expect(fila.salesDeltaPct).toBe(20);
  });

  it('devuelve la lista vacia cuando no hay nadie que mostrar', async () => {
    const servicio = montar({});
    await expect(servicio.overview(semana, admin)).resolves.toEqual([]);
  });
});

/**
 * El saldo de la ficha y el de su fila del listado eran dos cuentas: la ficha
 * restaba la deuda y no el efectivo por entregar. Aqui las dos lecturas salen
 * de los mismos datos, con el `LiquidationsService` de verdad detras.
 */
describe('Saldo unico entre listado y ficha', () => {
  type Mundo = {
    registros?: LiquidationRecord[];
    obligaciones?: Record<string, unknown>[];
    deudas?: Record<string, unknown>[];
    confirmada?: Record<string, unknown> | null;
  };

  const empleadaBase = {
    id: 'emp-1',
    usuarioId: 'u-emp-1',
    nombreArtistico: 'Vale',
    nombreReal: 'Valentina',
    jefeId: null as string | null,
    jefeSecundarioId: null as string | null,
    jefe: null as Record<string, unknown> | null,
    jefeSecundario: null as Record<string, unknown> | null,
    usuario: { activo: true },
  };

  /** Filtra como lo haria la base: por estado de calculo del `where`. */
  function filtrarObligaciones(
    filas: Record<string, unknown>[],
    where: { calculationStatus?: unknown },
  ) {
    const filtro = where.calculationStatus as
      { value?: string[] } | string | undefined;
    // Sin filtro (la ficha lista todas las obligaciones) pasan todas.
    if (filtro === undefined) return filas;
    const permitidos =
      typeof filtro === 'string' ? [filtro] : (filtro.value ?? []);
    return filas.filter((fila) =>
      permitidos.includes(fila.calculationStatus as string),
    );
  }

  function montar(mundo: Mundo, empleada = empleadaBase) {
    const obligaciones = (mundo.obligaciones ?? []).map((fila) => ({
      status: 'pending',
      calculationStatus: 'ready',
      employeeId: 'emp-1',
      paidAmount: 0,
      serviceDate: new Date('2026-08-18T15:00:00.000Z'),
      ...fila,
    }));
    const registros = mundo.registros ?? [];

    const liquidations = Object.create(
      LiquidationsService.prototype,
    ) as LiquidationsService;
    const interno = liquidations as unknown as Record<string, unknown>;
    interno.repository = {
      findEmployee: () => Promise.resolve(empleada),
      findRecords: () => Promise.resolve(registros),
    };
    interno.weeklySettlements = {
      findOneBy: () => Promise.resolve(mundo.confirmada ?? null),
    };
    interno.cashObligations = {
      find: ({ where }: { where: { calculationStatus?: unknown } }) =>
        Promise.resolve(filtrarObligaciones(obligaciones, where)),
    };
    liquidations.listDebts = () =>
      Promise.resolve(
        (mundo.deudas ?? []).map((deuda) => ({
          remainingAmount: Number(deuda.remainingAmount),
        })) as never,
      );

    const servicio = Object.create(
      EmployeeMoneyService.prototype,
    ) as EmployeeMoneyService;
    const dobles = servicio as unknown as Record<string, unknown>;
    dobles.liquidations = liquidations;
    dobles.employees = { find: () => Promise.resolve([empleada]) };
    dobles.debts = {
      find: () =>
        Promise.resolve(
          (mundo.deudas ?? []).map((deuda) => ({
            employeeId: 'emp-1',
            amount: Number(deuda.remainingAmount),
            status: 'pending',
            payments: [],
          })),
        ),
    };
    dobles.obligations = {
      find: ({ where }: { where: { calculationStatus?: unknown } }) =>
        Promise.resolve(filtrarObligaciones(obligaciones, where)),
    };
    dobles.cashPayments = { find: () => Promise.resolve([]) };
    dobles.settlements = {
      find: () => Promise.resolve(mundo.confirmada ? [mundo.confirmada] : []),
    };
    return servicio;
  }

  const consulta = {
    ...semana,
    employeeId: 'emp-1',
  } as LiquidationPeriodQueryDto;

  async function ambos(mundo: Mundo, actor = admin, empleada = empleadaBase) {
    const servicio = montar(mundo, empleada);
    const [fila] = await servicio.overview(semana, actor);
    const ficha = await servicio.detail(consulta, actor);
    return { fila, ficha };
  }

  const liquidada = {
    employeeId: 'emp-1',
    grossEmployeePay: 600,
    cashOffset: 600,
    debtOffset: 0,
    debtPercentage: 0,
    netEmployeePay: 0,
    remainingCashDebt: 400,
    confirmedAt: new Date('2026-08-24T10:00:00.000Z'),
  };

  it('con efectivo sin compensar, ficha y listado dan el mismo saldo', async () => {
    const { fila, ficha } = await ambos({
      registros: [registro({ serviceTotal: 1000 })],
      obligaciones: [{ amount: 1000 }],
      deudas: [{ remainingAmount: 100 }],
    });

    // 600 de ganancia, 600 compensados, 400 siguen en su poder y 100 de deuda.
    expect(fila.balance).toBe(-500);
    expect(ficha.balance.total).toBe(fila.balance);
    expect(ficha.balance.remainingCashDebt).toBe(fila.remainingCashDebt);
  });

  it('sin efectivo, el saldo es el neto menos la deuda en las dos lecturas', async () => {
    const { fila, ficha } = await ambos({
      registros: [registro({ serviceTotal: 1000 })],
      deudas: [{ remainingAmount: 150 }],
    });

    expect(fila.balance).toBe(450);
    expect(ficha.balance.total).toBe(450);
  });

  it('quien debe efectivo y no trabajo sale en contra en la ficha tambien', async () => {
    const { fila, ficha } = await ambos({ obligaciones: [{ amount: 15500 }] });

    expect(fila.balance).toBe(-15500);
    expect(ficha.balance.total).toBe(-15500);
  });

  it('liquidada la semana, el efectivo vivo manda sobre el guardado', async () => {
    // La liquidacion guardo 400 por entregar, pero ya entrego todo en mano.
    const { fila, ficha } = await ambos({
      registros: [registro({ serviceTotal: 1000 })],
      confirmada: liquidada,
    });

    expect(fila.remainingCashDebt).toBe(0);
    expect(fila.balance).toBe(0);
    expect(ficha.weeklySettlement.remainingCashDebt).toBe(0);
    expect(ficha.balance.total).toBe(0);
  });

  it('liquidada con efectivo pendiente, lo que sigue vivo cuenta una sola vez', async () => {
    // Tras el corte quedan 400 vivos (los 1000 originales menos los 600).
    const { fila, ficha } = await ambos({
      registros: [registro({ serviceTotal: 1000 })],
      obligaciones: [{ amount: 1000, paidAmount: 600 }],
      confirmada: liquidada,
    });

    expect(fila.remainingCashDebt).toBe(400);
    expect(fila.balance).toBe(-400);
    expect(ficha.balance.total).toBe(-400);
  });

  it('el efectivo provisional se informa pero no entra en el saldo', async () => {
    const { fila, ficha } = await ambos({
      registros: [registro({ serviceTotal: 1000 })],
      obligaciones: [
        { amount: 300, calculationStatus: 'provisional' },
        { amount: 200 },
      ],
    });

    expect(fila.cashProvisional).toBe(300);
    expect(fila.cashOutstanding).toBe(200);
    expect(fila.balance).toBe(400);
    expect(ficha.balance.cashProvisional).toBe(300);
    expect(ficha.balance.total).toBe(400);
  });

  describe('jefes en cada fila', () => {
    const jefe = { id: 'jefe-1', nombre: 'Andres', email: 'a@example.com' };
    const empleada = {
      ...empleadaBase,
      jefeId: 'jefe-1',
      jefe,
      jefeSecundario: jefe,
    };

    it('el admin recibe id y nombre, sin repetir al jefe principal', async () => {
      const { fila } = await ambos(
        { registros: [registro({})] },
        admin,
        empleada,
      );
      expect(fila.jefes).toEqual([{ id: 'jefe-1', nombre: 'Andres' }]);
    });

    it('el auditor recibe el id y nombre nulo', async () => {
      const auditor = { id: 'aud-1', rol: 'auditor' } as Usuarios;
      const { fila } = await ambos(
        { registros: [registro({})] },
        auditor,
        empleada,
      );
      expect(fila.jefes).toEqual([{ id: 'jefe-1', nombre: null }]);
      expect(JSON.stringify(fila)).not.toContain('Andres');
    });

    it('una empleada sin jefe sale con la lista vacia', async () => {
      const { fila } = await ambos({ registros: [registro({})] });
      expect(fila.jefes).toEqual([]);
    });
  });

  describe('bloque de cuenta de la ficha', () => {
    it('cada subtotal coincide con el corte y el saldo con la formula', async () => {
      const { ficha } = await ambos({
        registros: [
          registro({ serviceTotal: 1000, promotion: true, extraAmount: 100 }),
          registro({ isFine: true, fineAmount: 100 }),
        ],
        obligaciones: [{ amount: 200 }],
        deudas: [{ remainingAmount: 50 }],
      });
      const { cuenta, finalCut, weeklySettlement, balance } = ficha;

      expect(cuenta.generado.total).toBe(finalCut.totalCollected);
      expect(cuenta.ganancia.total).toBe(finalCut.employeeGrossPay);
      expect(cuenta.corte.total).toBe(weeklySettlement.netEmployeePay);
      expect(cuenta.saldo.total).toBe(balance.total);
      expect(cuenta.pendiente.efectivoPorEntregar).toBe(
        balance.remainingCashDebt,
      );
    });
  });
});

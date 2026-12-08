import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ROLES_KEY } from '../auth/decorators/roles.decorator';
import { PaymentReceiptEvent } from '../services/entities/payment-receipt-event.entity';
import { PaymentReceiptValidations } from '../services/entities/payment-receipt-validation.entity';
import { ReceiptDuplicateIncident } from './entities/receipt-duplicate-incident.entity';
import { ReceiptDuplicatesController } from './receipt-duplicates.controller';
import {
  DUPLICADO_DETECTADO,
  DUPLICADO_RESUELTO,
  ESTADO_DUPLICADO_POR_REVISAR,
  ReceiptDuplicatesService,
} from './receipt-duplicates.service';

const ADMIN = { id: 'admin-1', rol: 'admin' };
const JEFE = { id: 'jefe-1', rol: 'jefe' };
const OTRO_JEFE = { id: 'jefe-9', rol: 'jefe' };

function incidente(
  extra: Partial<ReceiptDuplicateIncident> = {},
): ReceiptDuplicateIncident {
  return {
    id: 'inc-1',
    receiptId: 'rec-2',
    originalReceiptId: 'rec-1',
    clienteId: 'cli-1',
    servicioId: 'srv-1',
    jefeId: 'jefe-1',
    jefeSecundarioId: null,
    claveRastreo: 'MBAN01',
    estadoPrevio: 'APROBADO',
    estado: 'pendiente',
    resueltoPorUserId: null,
    resueltoAt: null,
    notaResolucion: null,
    createdAt: new Date('2026-12-01T10:00:00Z'),
    ...extra,
  };
}

describe('ReceiptDuplicatesService', () => {
  let guardados: Array<{ entidad: unknown; datos: any }>;
  let comprobante: Partial<PaymentReceiptValidations> | null;
  let incidenteEnBase: ReceiptDuplicateIncident | null;
  let manager: {
    createQueryBuilder: jest.Mock;
    findOne: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
    query: jest.Mock;
  };
  let dataSource: {
    query: jest.Mock;
    transaction: jest.Mock;
    manager: { findOne: jest.Mock };
  };
  let realtime: { emitToJefes: jest.Mock; emitToBoss: jest.Mock };
  let afectadas: number;
  let service: ReceiptDuplicatesService;

  beforeEach(() => {
    guardados = [];
    afectadas = 1;
    comprobante = { id: 'rec-2', estado: ESTADO_DUPLICADO_POR_REVISAR };
    incidenteEnBase = incidente();
    const ejecutar = jest.fn(() => Promise.resolve({ affected: afectadas }));
    const where = jest.fn(() => ({ execute: ejecutar }));
    const set = jest.fn(() => ({ where }));
    manager = {
      createQueryBuilder: jest.fn(() => ({
        update: () => ({ set }),
      })),
      findOne: jest.fn((entidad: unknown) =>
        Promise.resolve(
          entidad === ReceiptDuplicateIncident
            ? incidenteEnBase
            : entidad === PaymentReceiptValidations
              ? comprobante
              : null,
        ),
      ),
      create: jest.fn((_entidad: unknown, datos: object) =>
        incidente({ id: 'inc-nuevo', ...datos }),
      ),
      save: jest.fn((entidad: unknown, datos: unknown) => {
        guardados.push({ entidad, datos });
        return Promise.resolve(datos);
      }),
      query: jest.fn().mockResolvedValue([]),
    };
    dataSource = {
      query: jest.fn().mockResolvedValue([]),
      transaction: jest.fn((cb: (m: typeof manager) => unknown) => cb(manager)),
      manager: {
        findOne: jest.fn(() => Promise.resolve(incidenteEnBase)),
      },
    };
    realtime = { emitToJefes: jest.fn(), emitToBoss: jest.fn() };
    service = new ReceiptDuplicatesService(dataSource as any, realtime as any);
  });

  describe('buscarOriginal', () => {
    it('sin clave no consulta nada', async () => {
      await expect(
        service.buscarOriginal(undefined, 'rec-2'),
      ).resolves.toBeNull();
      await expect(service.buscarOriginal('  ', 'rec-2')).resolves.toBeNull();
      expect(dataSource.query).not.toHaveBeenCalled();
    });

    it('compara sin distinguir mayusculas y excluye al propio comprobante', async () => {
      dataSource.query.mockResolvedValue([{ id: 'rec-1' }]);

      await expect(service.buscarOriginal(' mban01 ', 'rec-2')).resolves.toBe(
        'rec-1',
      );
      const [sql, params] = dataSource.query.mock.calls[0] as [
        string,
        unknown[],
      ];
      expect(sql).toContain('UPPER(id_spei) = UPPER($1)');
      expect(sql).toContain('pago_confirmado_at IS NOT NULL');
      expect(params).toEqual(['mban01', 'rec-2']);
    });

    it('devuelve null si nada coincide', async () => {
      await expect(service.buscarOriginal('X1', 'rec-2')).resolves.toBeNull();
    });
  });

  describe('registrar', () => {
    const entrada = {
      validationId: 'rec-2',
      originalReceiptId: 'rec-1',
      claveRastreo: 'MBAN01',
      estadoPrevio: 'APROBADO',
      clienteId: 'cli-1',
      servicioId: 'srv-1',
      jefeId: 'jefe-1',
      jefeSecundarioId: 'jefe-2',
    };

    it('retiene el comprobante, abre el incidente, deja rastro y avisa al panel', async () => {
      const creado = await service.registrar(entrada);

      expect(creado?.id).toBe('inc-nuevo');
      expect(
        guardados.find((g) => g.entidad === PaymentReceiptEvent)?.datos,
      ).toMatchObject({
        receiptId: 'rec-2',
        estadoAnterior: 'APROBADO',
        estadoNuevo: ESTADO_DUPLICADO_POR_REVISAR,
      });
      expect(realtime.emitToJefes).toHaveBeenCalledWith(
        expect.objectContaining({ type: DUPLICADO_DETECTADO }),
      );
      expect(realtime.emitToBoss).toHaveBeenCalledWith(
        'jefe-1',
        expect.objectContaining({ type: DUPLICADO_DETECTADO }),
      );
      expect(realtime.emitToBoss).toHaveBeenCalledWith(
        'jefe-2',
        expect.objectContaining({ type: DUPLICADO_DETECTADO }),
      );
    });

    it('si el comprobante ya no existe no abre nada', async () => {
      afectadas = 0;

      await expect(service.registrar(entrada)).resolves.toBeNull();
      expect(guardados).toEqual([]);
      expect(realtime.emitToJefes).not.toHaveBeenCalled();
    });

    it('nunca lanza: un fallo de base solo se registra', async () => {
      dataSource.transaction.mockRejectedValue(new Error('base caida'));

      await expect(service.registrar(entrada)).resolves.toBeNull();
    });

    it('un fallo del aviso en tiempo real no deshace el incidente', async () => {
      realtime.emitToJefes.mockImplementation(() => {
        throw new Error('sse');
      });

      await expect(service.registrar(entrada)).resolves.toMatchObject({
        id: 'inc-nuevo',
      });
    });
  });

  describe('resolver', () => {
    it('aprobar devuelve el comprobante al estado que tenia el analisis', async () => {
      const resuelto = await service.resolver(
        'inc-1',
        JEFE,
        'aprobado',
        '  es valido  ',
      );

      expect(comprobante?.estado).toBe('APROBADO');
      expect(resuelto).toMatchObject({
        estado: 'aprobado',
        resueltoPorUserId: 'jefe-1',
        notaResolucion: 'es valido',
      });
      expect(
        guardados.find((g) => g.entidad === PaymentReceiptEvent)?.datos,
      ).toMatchObject({
        estadoAnterior: ESTADO_DUPLICADO_POR_REVISAR,
        estadoNuevo: 'APROBADO',
        usuarioId: 'jefe-1',
      });
      expect(realtime.emitToJefes).toHaveBeenCalledWith(
        expect.objectContaining({ type: DUPLICADO_RESUELTO }),
      );
    });

    it('descartar marca el comprobante como DUPLICADO', async () => {
      await service.resolver('inc-1', ADMIN, 'descartado');

      expect(comprobante?.estado).toBe('DUPLICADO');
      expect(incidenteEnBase?.estado).toBe('descartado');
    });

    it('aprobar sin servicio enlazado intenta enlazarlo por la conversacion', async () => {
      incidenteEnBase = incidente({ servicioId: null });

      await service.resolver('inc-1', ADMIN, 'aprobado');

      expect(manager.query).toHaveBeenCalledTimes(1);
      expect(manager.query.mock.calls[0][0]).toContain('c.service_id');
    });

    it('no toca un comprobante que alguien ya cambio por otra via', async () => {
      comprobante = { id: 'rec-2', estado: 'REBOTADO' };

      await service.resolver('inc-1', ADMIN, 'aprobado');

      expect(comprobante.estado).toBe('REBOTADO');
      expect(incidenteEnBase?.estado).toBe('aprobado');
    });

    it('un duplicado ya resuelto responde 409', async () => {
      incidenteEnBase = incidente({ estado: 'aprobado' });

      await expect(
        service.resolver('inc-1', ADMIN, 'descartado'),
      ).rejects.toThrow(ConflictException);
      expect(realtime.emitToJefes).not.toHaveBeenCalled();
    });

    it('un jefe ajeno al equipo no puede resolverlo', async () => {
      await expect(
        service.resolver('inc-1', OTRO_JEFE, 'aprobado'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('el jefe secundario si puede', async () => {
      incidenteEnBase = incidente({ jefeSecundarioId: 'jefe-9' });

      await expect(
        service.resolver('inc-1', OTRO_JEFE, 'aprobado'),
      ).resolves.toMatchObject({ estado: 'aprobado' });
    });

    it('un duplicado inexistente responde 404', async () => {
      incidenteEnBase = null;

      await expect(
        service.resolver('inc-1', ADMIN, 'aprobado'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('listar', () => {
    it('un jefe solo ve lo de su equipo; el admin y el auditor, todo', async () => {
      dataSource.query.mockResolvedValue([]);

      await service.listar(JEFE);
      await service.listar(ADMIN);
      await service.listar(
        { id: 'aud-1', rol: 'auditor' },
        { estado: 'pendiente' },
      );

      const parametros = dataSource.query.mock.calls.map(
        (llamada) => (llamada as [string, unknown[]])[1],
      );
      expect(parametros[0]).toEqual(['jefe-1', null, null]);
      expect(parametros[2]).toEqual([null, null, null]);
      expect(parametros[4]).toEqual([null, 'pendiente', null]);
    });
  });

  describe('detalle', () => {
    it('un jefe ajeno recibe 403', async () => {
      await expect(service.detalle('inc-1', OTRO_JEFE)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('arma ambos comprobantes, el bloqueo y el conteo del cliente', async () => {
      dataSource.query.mockImplementation((sql: string) => {
        if (sql.includes('FROM payment_receipt_validations'))
          return Promise.resolve([
            { id: 'x', url: 'https://r2/x.jpg', monto: 500, confirmado: false },
          ]);
        if (sql.includes('FROM clientes'))
          return Promise.resolve([{ nombre: 'Carlos' }]);
        if (sql.includes('disciplinary_sanctions'))
          return Promise.resolve([
            { tipo: 'permanent_ban', motivo: 'Fraude', hasta: null },
          ]);
        if (sql.includes('COUNT(*)')) return Promise.resolve([{ n: 3 }]);
        return Promise.resolve([]);
      });

      const detalle = await service.detalle('inc-1', ADMIN);

      expect(detalle.cliente).toBe('Carlos');
      expect(detalle.comprobante?.url).toBe('https://r2/x.jpg');
      expect(detalle.original?.url).toBe('https://r2/x.jpg');
      expect(detalle.bloqueoDelCliente).toMatchObject({
        bloqueado: true,
        tipo: 'permanent_ban',
      });
      expect(detalle.duplicadosDelCliente).toBe(3);
    });
  });
});

describe('ReceiptDuplicatesController: roles', () => {
  const roles = (metodo: keyof ReceiptDuplicatesController) =>
    Reflect.getMetadata(
      ROLES_KEY,
      // eslint-disable-next-line @typescript-eslint/unbound-method
      ReceiptDuplicatesController.prototype[metodo],
    ) as string[];

  it('el auditor solo lee', () => {
    expect(roles('listar')).toEqual(['admin', 'jefe', 'auditor']);
    expect(roles('detalle')).toEqual(['admin', 'jefe', 'auditor']);
    expect(roles('aprobar')).toEqual(['admin', 'jefe']);
    expect(roles('descartar')).toEqual(['admin', 'jefe']);
  });
});

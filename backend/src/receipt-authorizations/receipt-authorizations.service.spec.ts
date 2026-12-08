import { ROLES_KEY } from '../auth/decorators/roles.decorator';
import { ServicesController } from '../services/services.controller';
import { ReceiptAuthorizationsController } from './receipt-authorizations.controller';
import {
  COMPROBANTE_POR_AUTORIZAR,
  ReceiptAuthorizationsService,
} from './receipt-authorizations.service';

const ENTRADA = {
  validationId: 'rec-1',
  empleadaId: 'emp-1',
  servicioId: 'srv-1',
  tipoCobro: 'reserva' as const,
};

function jefe(id: string, extra: Record<string, unknown> = {}) {
  return { id, activo: true, disponible: true, enJornada: true, ...extra };
}

describe('ReceiptAuthorizationsService', () => {
  let afectadas: number;
  let empleada: Record<string, unknown> | null;
  let usuariosActivos: Array<Record<string, unknown>>;
  let admins: Array<{ id: string }>;
  let organizador: { id: string } | null;
  let validaciones: { update: jest.Mock };
  let empleadas: { find: jest.Mock; findOne: jest.Mock };
  let usuarios: { find: jest.Mock; findOne: jest.Mock };
  let dataSource: { query: jest.Mock };
  let realtime: { emitToBosses: jest.Mock };
  let notificaciones: { notificar: jest.Mock };
  let service: ReceiptAuthorizationsService;

  beforeEach(() => {
    afectadas = 1;
    empleada = {
      id: 'emp-1',
      esPrueba: false,
      jefe: jefe('jefe-1'),
      jefeSecundario: jefe('jefe-2'),
    };
    usuariosActivos = [jefe('jefe-1'), jefe('jefe-2'), jefe('jefe-3')];
    admins = [{ id: 'admin-1' }];
    organizador = null;
    validaciones = {
      update: jest.fn(() => Promise.resolve({ affected: afectadas })),
    };
    empleadas = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn(() => Promise.resolve(empleada)),
    };
    usuarios = {
      find: jest.fn((opciones: { where: { rol: string } }) =>
        Promise.resolve(
          opciones.where.rol === 'admin' ? admins : usuariosActivos,
        ),
      ),
      findOne: jest.fn(() => Promise.resolve(organizador)),
    };
    dataSource = { query: jest.fn() };
    realtime = { emitToBosses: jest.fn() };
    notificaciones = { notificar: jest.fn().mockResolvedValue(1) };
    service = new ReceiptAuthorizationsService(
      dataSource as any,
      validaciones as any,
      empleadas as any,
      usuarios as any,
      realtime as any,
      notificaciones as any,
    );
  });

  describe('avisarComprobante', () => {
    it('avisa por tiempo real y por push al jefe principal y a los admin', async () => {
      await service.avisarComprobante(ENTRADA);

      expect(realtime.emitToBosses).toHaveBeenCalledWith(
        ['jefe-1'],
        expect.objectContaining({
          type: COMPROBANTE_POR_AUTORIZAR,
          data: expect.objectContaining({
            receiptId: 'rec-1',
            servicioId: 'srv-1',
            esPrueba: false,
          }),
        }),
      );
      const destinos = notificaciones.notificar.mock.calls.map(
        ([id, aviso]) => [id, aviso.url],
      );
      expect(destinos).toEqual([
        ['jefe-1', '/jefe/transferencias'],
        ['admin-1', '/admin/transferencias'],
      ]);
    });

    it('el texto del push es sobrio y no lleva datos del cliente ni importes', async () => {
      await service.avisarComprobante(ENTRADA);
      const [, aviso] = notificaciones.notificar.mock.calls[0];
      expect(aviso.titulo).toBe('Comprobante por autorizar');
      expect(`${aviso.titulo} ${aviso.cuerpo}`).not.toMatch(/\$|\d/);
    });

    it('el dedupe del push es por comprobante', async () => {
      await service.avisarComprobante(ENTRADA);
      for (const [, aviso] of notificaciones.notificar.mock.calls) {
        expect(aviso.dedupeKey).toBe('receipt_authorization:rec-1');
      }
    });

    it('reclama la marca con un UPDATE condicionado al estado y a no estar avisado', async () => {
      await service.avisarComprobante(ENTRADA);
      const [condicion, cambio] = validaciones.update.mock.calls[0];
      expect(condicion.id).toBe('rec-1');
      expect(JSON.stringify(condicion.autorizacionAvisadaAt)).toContain(
        'isNull',
      );
      // Ni el duplicado retenido ni el analisis fallido reclaman la marca.
      const estados: string[] = condicion.estado.value ?? [];
      expect(estados.sort()).toEqual([
        'APROBADO',
        'PENDIENTE_REVISION',
        'RECHAZADO',
      ]);
      expect(cambio.autorizacionAvisadaAt).toBeInstanceOf(Date);
    });

    it('un reanalisis no repite el aviso: la marca ya estaba puesta', async () => {
      afectadas = 0;
      await service.avisarComprobante(ENTRADA);
      expect(realtime.emitToBosses).not.toHaveBeenCalled();
      expect(notificaciones.notificar).not.toHaveBeenCalled();
    });

    it('si el principal no atiende, avisa al secundario', async () => {
      empleada = {
        ...empleada,
        jefe: jefe('jefe-1', { disponible: false }),
      };
      await service.avisarComprobante(ENTRADA);
      expect(realtime.emitToBosses).toHaveBeenCalledWith(
        ['jefe-2'],
        expect.anything(),
      );
    });

    it('si el principal cerro su jornada y no hay secundario, avisa a los jefes que atienden', async () => {
      empleada = {
        ...empleada,
        jefe: jefe('jefe-1', { enJornada: false }),
        jefeSecundario: null,
      };
      usuariosActivos = [jefe('jefe-1', { enJornada: false }), jefe('jefe-3')];
      await service.avisarComprobante(ENTRADA);
      expect(realtime.emitToBosses).toHaveBeenCalledWith(
        ['jefe-3'],
        expect.anything(),
      );
    });

    it('si ningun jefe atiende, avisa a todos los activos antes de perderlo', async () => {
      empleada = {
        ...empleada,
        jefe: jefe('jefe-1', { disponible: false }),
        jefeSecundario: jefe('jefe-2', { activo: false }),
      };
      usuariosActivos = [
        jefe('jefe-1', { disponible: false }),
        jefe('jefe-3', { enJornada: false }),
      ];
      await service.avisarComprobante(ENTRADA);
      expect(realtime.emitToBosses).toHaveBeenCalledWith(
        ['jefe-1', 'jefe-3'],
        expect.anything(),
      );
    });

    it('suma al jefe que organizo un cobro grupal', async () => {
      organizador = { id: 'jefe-9' };
      await service.avisarComprobante({
        ...ENTRADA,
        tipoCobro: 'grupal',
        jefeId: 'jefe-9',
      });
      expect(realtime.emitToBosses).toHaveBeenCalledWith(
        ['jefe-1', 'jefe-9'],
        expect.objectContaining({
          data: expect.objectContaining({ tipoCobro: 'grupal' }),
        }),
      );
    });

    it('suma al jefe que tomo el chat, que es quien verifica el pago', async () => {
      organizador = { id: 'jefe-5' };
      await service.avisarComprobante({ ...ENTRADA, atiendeId: 'jefe-5' });
      expect(realtime.emitToBosses).toHaveBeenCalledWith(
        ['jefe-1', 'jefe-5'],
        expect.anything(),
      );
    });

    it('lo de una modelo de prueba se avisa como de prueba, no como real', async () => {
      empleada = { ...empleada, esPrueba: true };
      await service.avisarComprobante(ENTRADA);
      const [, aviso] = notificaciones.notificar.mock.calls[0];
      expect(aviso.titulo).toBe('Comprobante de prueba por autorizar');
      expect(aviso.requireInteraction).toBe(false);
      expect(realtime.emitToBosses).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          data: expect.objectContaining({ esPrueba: true }),
        }),
      );
    });

    it('nunca lanza: un fallo del aviso no puede romper el analisis', async () => {
      validaciones.update.mockRejectedValue(new Error('base caida'));
      await expect(service.avisarComprobante(ENTRADA)).resolves.toBeUndefined();

      validaciones.update.mockResolvedValue({ affected: 1 });
      realtime.emitToBosses.mockImplementation(() => {
        throw new Error('sse');
      });
      await expect(service.avisarComprobante(ENTRADA)).resolves.toBeUndefined();
    });

    it('un fallo del push de un destinatario no frena a los demas', async () => {
      notificaciones.notificar
        .mockRejectedValueOnce(new Error('push'))
        .mockResolvedValue(1);
      await service.avisarComprobante(ENTRADA);
      expect(notificaciones.notificar).toHaveBeenCalledTimes(2);
    });
  });

  describe('listar', () => {
    it('el admin ve todo: sin acotar por modelos ni por jefe', async () => {
      dataSource.query
        .mockResolvedValueOnce([
          { id: 'rec-1', ubicacionPorAprobar: null, esPrueba: null },
        ])
        .mockResolvedValueOnce([{ n: 3 }]);

      const lista = await service.listar({ id: 'admin-1', rol: 'admin' });

      expect(dataSource.query.mock.calls[0][1]).toEqual([null, null]);
      expect(lista.pendientes).toBe(3);
      expect(lista.items[0]).toEqual(
        expect.objectContaining({
          id: 'rec-1',
          ubicacionPorAprobar: false,
          esPrueba: false,
        }),
      );
    });

    it('el jefe solo ve lo de las modelos a su alcance y lo que organiza', async () => {
      empleadas.find.mockResolvedValue([
        {
          id: 'emp-1',
          jefeId: 'jefe-1',
          jefeSecundarioId: null,
          jefe: jefe('jefe-1'),
          jefeSecundario: null,
        },
        {
          id: 'emp-2',
          jefeId: 'jefe-7',
          jefeSecundarioId: null,
          jefe: jefe('jefe-7'),
          jefeSecundario: null,
        },
      ]);
      dataSource.query
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ n: 0 }]);

      await service.listar({ id: 'jefe-1', rol: 'jefe' });

      expect(dataSource.query.mock.calls[0][1]).toEqual([['emp-1'], 'jefe-1']);
    });

    it('cada pestana filtra distinto y el contador es siempre el de pendientes', async () => {
      dataSource.query.mockResolvedValue([{ n: 0 }]);
      await service.listar({ id: 'admin-1', rol: 'admin' }, 'autorizado');
      expect(String(dataSource.query.mock.calls[0][0])).toContain(
        'v.pago_confirmado_at IS NOT NULL',
      );
      expect(String(dataSource.query.mock.calls[1][0])).toContain(
        'v.pago_confirmado_at IS NULL',
      );

      dataSource.query.mockClear();
      await service.listar({ id: 'admin-1', rol: 'admin' }, 'rechazado');
      const sql = String(dataSource.query.mock.calls[0][0]);
      expect(sql).toContain("'REBOTADO'");
      expect(sql).toContain('v.revisado_por_user_id IS NOT NULL');
    });

    it('el auditor ve todo, como el admin', async () => {
      dataSource.query.mockResolvedValue([{ n: 0 }]);
      await service.listar({ id: 'aud-1', rol: 'auditor' });
      expect(dataSource.query.mock.calls[0][1]).toEqual([null, null]);
    });

    it('solo cuenta lo avisado, sin confirmar, sin servicio cancelado y sin rechazo humano', async () => {
      dataSource.query.mockResolvedValue([{ n: 0 }]);
      await service.listar({ id: 'admin-1', rol: 'admin' });
      const sql = String(dataSource.query.mock.calls[1][0]);
      expect(sql).toContain('v.autorizacion_avisada_at IS NOT NULL');
      expect(sql).toContain('v.pago_confirmado_at IS NULL');
      expect(sql).toContain("s.estado <> 'cancelado'");
      expect(sql).toContain('v.revisado_por_user_id IS NULL');
      expect(sql).not.toContain('DUPLICADO_POR_REVISAR');
    });
  });
});

describe('ReceiptAuthorizationsController', () => {
  function rolesDe(clase: { prototype: object }, ruta: string): string[] {
    const handler = Object.getOwnPropertyDescriptor(clase.prototype, ruta)
      ?.value as object;
    return (Reflect.getMetadata(ROLES_KEY, handler) ??
      Reflect.getMetadata(ROLES_KEY, clase)) as string[];
  }

  it('la lista es de admin y jefe, y el auditor solo lee; el cliente queda fuera', () => {
    expect(rolesDe(ReceiptAuthorizationsController, 'listar').sort()).toEqual([
      'admin',
      'auditor',
      'jefe',
    ]);
  });

  it('delega en el servicio con la pestana pedida, sin logica propia', async () => {
    const servicio = { listar: jest.fn().mockResolvedValue({ items: [] }) };
    const controller = new ReceiptAuthorizationsController(servicio as any);
    const actor = { id: 'jefe-1', rol: 'jefe' };
    await controller.listar({ user: actor }, { estado: 'rechazado' });
    expect(servicio.listar).toHaveBeenCalledWith(actor, 'rechazado');
  });

  it('el jefe puede autorizar y rechazar (confirm-cep y mark) pero el auditor no; el control agregado sigue siendo del admin', () => {
    expect(rolesDe(ServicesController, 'confirmReceiptWithCep')).toEqual([
      'admin',
      'jefe',
    ]);
    expect(rolesDe(ServicesController, 'markReceipt')).toEqual([
      'admin',
      'jefe',
    ]);
    expect(rolesDe(ServicesController, 'findEvidence')).toEqual([
      'admin',
      'jefe',
    ]);
    expect(rolesDe(ServicesController, 'receiptsControl')).toEqual(['admin']);
  });
});

import { BadRequestException, ConflictException } from '@nestjs/common';
import { createHash } from 'crypto';
import {
  MAXIMO_DE_INTENTOS,
  MAXIMO_POR_DIA,
  TelefonoDelClienteService,
} from './telefono-del-cliente.service';

const CLIENTE = 'cliente-1';
const NUMERO = '+524421234567';

function huella(codigo: string) {
  return createHash('sha256').update(`${CLIENTE}:${codigo}`).digest('hex');
}

describe('TelefonoDelClienteService', () => {
  let cliente: Record<string, unknown>;
  let clientes: {
    findOne: jest.Mock;
    update: jest.Mock;
    createQueryBuilder: jest.Mock;
  };
  let verificaciones: {
    findOne: jest.Mock;
    count: jest.Mock;
    update: jest.Mock;
    save: jest.Mock;
    create: jest.Mock;
    increment: jest.Mock;
    manager: { transaction: jest.Mock };
  };
  let sms: { enviar: jest.Mock };
  let servicio: TelefonoDelClienteService;

  beforeEach(() => {
    cliente = {
      id: CLIENTE,
      usuarioId: 'usuario-1',
      telefono: NUMERO,
      telefonoVerificadoAt: null,
    };
    const ocupado = { getExists: jest.fn().mockResolvedValue(false) };
    const builder = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      ...ocupado,
    };
    clientes = {
      findOne: jest.fn().mockImplementation(() => Promise.resolve(cliente)),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      createQueryBuilder: jest.fn().mockReturnValue(builder),
    };
    const manager = { update: jest.fn().mockResolvedValue({ affected: 1 }) };
    verificaciones = {
      findOne: jest.fn().mockResolvedValue(null),
      count: jest.fn().mockResolvedValue(0),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      save: jest.fn().mockResolvedValue({}),
      create: jest.fn((datos: unknown) => datos),
      increment: jest.fn().mockResolvedValue({ affected: 1 }),
      manager: {
        transaction: jest.fn((trabajo: (m: typeof manager) => unknown) =>
          trabajo(manager),
        ),
      },
    };
    sms = { enviar: jest.fn().mockResolvedValue(undefined) };
    servicio = new TelefonoDelClienteService(
      clientes as never,
      verificaciones as never,
      sms as never,
    );
  });

  describe('enviarCodigo', () => {
    it('manda un codigo de seis digitos y guarda solo su huella', async () => {
      await servicio.enviarCodigo('usuario-1');

      const [sms1] = sms.enviar.mock.calls[0] as [
        { para: string; texto: string },
      ];
      const codigo = /(\d{6})/.exec(sms1.texto)?.[1] ?? '';
      expect(sms1.para).toBe(NUMERO);
      expect(codigo).toHaveLength(6);
      const guardado = verificaciones.save.mock.calls[0][0] as {
        codigoHash: string;
      };
      expect(guardado.codigoHash).toBe(huella(codigo));
      expect(JSON.stringify(guardado)).not.toContain(codigo);
    });

    it('exige un telefono guardado', async () => {
      cliente.telefono = null;
      await expect(servicio.enviarCodigo('usuario-1')).rejects.toThrow(
        BadRequestException,
      );
      expect(sms.enviar).not.toHaveBeenCalled();
    });

    it('respeta el cooldown entre un SMS y el siguiente', async () => {
      verificaciones.findOne.mockResolvedValue({ createdAt: new Date() });
      await expect(servicio.enviarCodigo('usuario-1')).rejects.toThrow(
        'Espera un minuto',
      );
      expect(sms.enviar).not.toHaveBeenCalled();
    });

    it('corta al llegar al tope diario', async () => {
      verificaciones.count.mockResolvedValue(MAXIMO_POR_DIA);
      await expect(servicio.enviarCodigo('usuario-1')).rejects.toThrow(
        'demasiados códigos',
      );
      expect(sms.enviar).not.toHaveBeenCalled();
    });

    it('no manda nada si ya esta verificado', async () => {
      cliente.telefonoVerificadoAt = new Date();
      await servicio.enviarCodigo('usuario-1');
      expect(sms.enviar).not.toHaveBeenCalled();
    });
  });

  describe('verificar', () => {
    const vigente = (extra: Record<string, unknown> = {}) => ({
      id: 'v-1',
      telefono: NUMERO,
      codigoHash: huella('123456'),
      expiraAt: new Date(Date.now() + 60_000),
      intentos: 0,
      ...extra,
    });

    it('marca el telefono como verificado con el codigo correcto', async () => {
      verificaciones.findOne.mockResolvedValue(vigente());
      await servicio.verificar('usuario-1', '123456');
      expect(verificaciones.manager.transaction).toHaveBeenCalled();
    });

    it('cuenta el intento fallido con un codigo equivocado', async () => {
      verificaciones.findOne.mockResolvedValue(vigente());
      await expect(servicio.verificar('usuario-1', '000000')).rejects.toThrow(
        'no es válido',
      );
      expect(verificaciones.increment).toHaveBeenCalledWith(
        { id: 'v-1' },
        'intentos',
        1,
      );
    });

    it('rechaza un codigo vencido', async () => {
      verificaciones.findOne.mockResolvedValue(
        vigente({ expiraAt: new Date(Date.now() - 1000) }),
      );
      await expect(servicio.verificar('usuario-1', '123456')).rejects.toThrow(
        'no es válido',
      );
    });

    it('rechaza aunque el codigo sea correcto si ya agoto los intentos', async () => {
      verificaciones.findOne.mockResolvedValue(
        vigente({ intentos: MAXIMO_DE_INTENTOS }),
      );
      await expect(servicio.verificar('usuario-1', '123456')).rejects.toThrow(
        'Demasiados intentos',
      );
    });

    it('rechaza un codigo emitido para otro numero', async () => {
      verificaciones.findOne.mockResolvedValue(
        vigente({ telefono: '+525500000000' }),
      );
      await expect(servicio.verificar('usuario-1', '123456')).rejects.toThrow(
        'no es válido',
      );
    });

    it('responde conflicto si otra cuenta verifico el numero a la vez', async () => {
      verificaciones.findOne.mockResolvedValue(vigente());
      verificaciones.manager.transaction.mockRejectedValue({ code: '23505' });
      await expect(servicio.verificar('usuario-1', '123456')).rejects.toThrow(
        ConflictException,
      );
    });
  });

  describe('cambiar', () => {
    it('guarda el numero normalizado y borra la verificacion anterior', async () => {
      const estado = await servicio.cambiar('usuario-1', '55 1234 5678');
      expect(clientes.update).toHaveBeenCalledWith(CLIENTE, {
        telefono: '+525512345678',
        telefonoVerificadoAt: null,
      });
      expect(estado).toEqual({ telefono: '*********5678', verificado: false });
    });

    it('rechaza un numero que no es un telefono', async () => {
      await expect(servicio.cambiar('usuario-1', 'abc')).rejects.toThrow(
        BadRequestException,
      );
      expect(clientes.update).not.toHaveBeenCalled();
    });

    it('rechaza un numero ya verificado en otra cuenta', async () => {
      clientes.createQueryBuilder.mockReturnValue({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getExists: jest.fn().mockResolvedValue(true),
      });
      await expect(
        servicio.cambiar('usuario-1', '55 1234 5678'),
      ).rejects.toThrow(ConflictException);
    });
  });
});

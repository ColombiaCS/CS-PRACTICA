import { ForbiddenException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { CreateUserDto } from './dto/create-user.dto';
import { Usuarios } from './entities/user.entity';
import { UsersService } from './users.service';

/**
 * `create()` era el hueco de C-1: la ruta no tenia guard y el DTO aceptaba
 * `rol: 'admin'`, asi que cualquiera podia crearse una cuenta de administrador.
 * El guard vive en el controlador; lo que se fija aqui es la otra mitad, que el
 * servicio no deje escalar privilegios ni devuelva el hash.
 */
describe('UsersService.create', () => {
  function build() {
    const saved: Usuarios[] = [];
    const repo = {
      create: jest.fn((data: Partial<Usuarios>) => ({ id: 'u-1', ...data })),
      save: jest.fn((user: Usuarios) => {
        saved.push(user);
        return Promise.resolve(user);
      }),
    } as unknown as Repository<Usuarios>;
    return { service: new UsersService(repo), repo, saved };
  }

  const dto = (rol: Usuarios['rol']) =>
    ({
      email: 'nuevo@ejemplo.com',
      password: 'contraseña-larga',
      rol,
    }) as CreateUserDto;

  const actor = (rol: Usuarios['rol']) => ({ id: 'a-1', rol }) as Usuarios;

  it('deja que un admin cree otro admin', async () => {
    const { service } = build();
    await expect(
      service.create(dto('admin'), actor('admin')),
    ).resolves.toBeDefined();
  });

  it('impide que un jefe se cree una cuenta admin', async () => {
    const { service } = build();
    await expect(service.create(dto('admin'), actor('jefe'))).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('impide crear un admin sin actor identificado', async () => {
    const { service } = build();
    await expect(service.create(dto('admin'))).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('una cuenta de auditor nace fuera de jornada', async () => {
    const { service, saved } = build();
    await service.create(dto('auditor'), actor('admin'));
    expect(saved[0].enJornada).toBe(false);
  });

  it('el resto de roles no fija la jornada al crearse', async () => {
    const { service, saved } = build();
    await service.create(dto('empleada'), actor('jefe'));
    expect(saved[0].enJornada).toBeUndefined();
  });

  it('permite a un jefe crear roles que no son admin', async () => {
    const { service } = build();
    await expect(
      service.create(dto('empleada'), actor('jefe')),
    ).resolves.toBeDefined();
  });

  it('deja que un admin cree un auditor', async () => {
    const { service } = build();
    await expect(
      service.create(dto('auditor'), actor('admin')),
    ).resolves.toBeDefined();
  });

  it('impide que un jefe cree un auditor', async () => {
    const { service } = build();
    await expect(service.create(dto('auditor'), actor('jefe'))).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('nunca devuelve el hash de la contraseña', async () => {
    const { service } = build();
    const created = await service.create(dto('empleada'), actor('admin'));
    expect(created).not.toHaveProperty('passwordHash');
  });

  it('guarda la contraseña hasheada, nunca en claro', async () => {
    const { service, saved } = build();
    await service.create(dto('empleada'), actor('admin'));
    expect(saved[0].passwordHash).toBeDefined();
    expect(saved[0].passwordHash).not.toBe('contraseña-larga');
    expect(saved[0]).not.toHaveProperty('password');
  });
});

describe('UsersService.findAll/findOne: las cuentas auditor son del admin', () => {
  function build(filas: Array<Partial<Usuarios>> = []) {
    const find = jest.fn().mockResolvedValue(filas);
    const findOne = jest.fn().mockResolvedValue(filas[0] ?? null);
    const service = new UsersService({
      find,
      findOne,
    } as unknown as Repository<Usuarios>);
    return { service, find, findOne };
  }

  it('un jefe que filtra por rol auditor no recibe nada ni consulta', async () => {
    const { service, find } = build();
    await expect(
      service.findAll('auditor', 200, 0, { rol: 'jefe' }),
    ).resolves.toEqual([]);
    expect(find).not.toHaveBeenCalled();
  });

  it('sin filtro, a un jefe se le excluyen los auditores en la consulta', async () => {
    const { service, find } = build();
    await service.findAll(undefined, 200, 0, { rol: 'jefe' });
    const donde = (find.mock.calls[0][0] as { where: { rol: object } }).where;
    expect(JSON.stringify(donde)).toContain('auditor');
    expect(donde.rol).toBeDefined();
  });

  it('el admin si lista auditores', async () => {
    const { service, find } = build();
    await service.findAll('auditor', 200, 0, { rol: 'admin' });
    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({ where: { rol: 'auditor' } }),
    );
  });

  it('un jefe no abre la ficha de un auditor, el admin si', async () => {
    const { service } = build([{ id: 'u-9', rol: 'auditor' }]);
    await expect(service.findOne('u-9', { rol: 'jefe' })).resolves.toBeNull();
    await expect(
      service.findOne('u-9', { rol: 'admin' }),
    ).resolves.toMatchObject({ id: 'u-9' });
  });
});

describe('UsersService.update: cuentas auditor', () => {
  function build(objetivo: Partial<Usuarios>) {
    const update = jest.fn().mockResolvedValue(undefined);
    const repo = {
      findOne: jest.fn().mockResolvedValue(objetivo),
      update,
    } as unknown as Repository<Usuarios>;
    return { service: new UsersService(repo), update };
  }
  const actor = (rol: Usuarios['rol']) => ({ id: 'a-1', rol }) as Usuarios;

  it('un jefe no puede modificar la cuenta de un auditor', async () => {
    const { service, update } = build({ id: 'u-9', rol: 'auditor' });
    await expect(
      service.update('u-9', { activo: false }, actor('jefe')),
    ).rejects.toThrow(ForbiddenException);
    expect(update).not.toHaveBeenCalled();
  });

  it('un jefe no puede ascender a nadie a auditor', async () => {
    const { service } = build({ id: 'u-9', rol: 'empleada' });
    await expect(
      service.update('u-9', { rol: 'auditor' }, actor('jefe')),
    ).rejects.toThrow(ForbiddenException);
  });

  it('un admin si puede poner el rol auditor', async () => {
    const { service, update } = build({ id: 'u-9', rol: 'empleada' });
    await service.update('u-9', { rol: 'auditor' }, actor('admin'));
    expect(update).toHaveBeenCalledWith('u-9', { rol: 'auditor' });
  });
});

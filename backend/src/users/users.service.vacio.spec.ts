import { Repository } from 'typeorm';
import { UpdateUserDto } from './dto/update-user.dto';
import { Usuarios } from './entities/user.entity';
import { UsersService } from './users.service';

/**
 * TypeORM rechaza un UPDATE sin valores (`UpdateValuesMissingError`): un PATCH
 * con cuerpo vacio terminaba en 500. El borrado vive ahora en
 * `StaffDepartureService`.
 */
describe('UsersService: cuerpo vacio', () => {
  function build() {
    const update = jest.fn().mockResolvedValue(undefined);
    const repo = {
      update,
      findOne: jest.fn().mockResolvedValue({ id: 'u-1', rol: 'empleada' }),
    } as unknown as Repository<Usuarios>;
    return { service: new UsersService(repo), update };
  }

  const admin = { id: 'a-1', rol: 'admin' } as Usuarios;

  it('un PATCH vacio no ejecuta el UPDATE y devuelve el usuario', async () => {
    const { service, update } = build();

    const usuario = await service.update('u-1', {} as UpdateUserDto, admin);

    expect(update).not.toHaveBeenCalled();
    expect(usuario).toBeDefined();
  });

  it('un PATCH con datos sigue actualizando', async () => {
    const { service, update } = build();

    await service.update('u-1', { nombre: 'Ana' } as UpdateUserDto, admin);

    expect(update).toHaveBeenCalledWith('u-1', { nombre: 'Ana' });
  });
});

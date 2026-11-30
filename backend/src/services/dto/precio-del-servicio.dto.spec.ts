import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateServiceDto } from './create-service.dto';
import { UpdateServiceDto } from './update-service.dto';

const UUID = '11111111-1111-4111-8111-111111111111';

const CUERPO_VALIDO = {
  empleadaId: UUID,
  clienteId: UUID,
  metodoPago: 'efectivo',
  duracionPactadaHoras: 2,
  precioBaseHoraPactado: 3000,
};

async function propiedadesConError(
  clase: new () => object,
  cuerpo: Record<string, unknown>,
): Promise<string[]> {
  const dto = plainToInstance(clase, cuerpo);
  const resultado = await validate(dto, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return resultado.map((error) => error.property);
}

describe('precio por hora al crear un servicio', () => {
  it('acepta un precio positivo', async () => {
    expect(await propiedadesConError(CreateServiceDto, CUERPO_VALIDO)).toEqual(
      [],
    );
  });

  it('acepta un precio con centavos', async () => {
    expect(
      await propiedadesConError(CreateServiceDto, {
        ...CUERPO_VALIDO,
        precioBaseHoraPactado: 2500.5,
      }),
    ).toEqual([]);
  });

  it.each([0, -100, -0.01])('rechaza %p', async (precio) => {
    expect(
      await propiedadesConError(CreateServiceDto, {
        ...CUERPO_VALIDO,
        precioBaseHoraPactado: precio,
      }),
    ).toContain('precioBaseHoraPactado');
  });

  it.each(['mil', null, undefined, NaN, Infinity])(
    'rechaza un valor que no es un numero: %p',
    async (precio) => {
      expect(
        await propiedadesConError(CreateServiceDto, {
          ...CUERPO_VALIDO,
          precioBaseHoraPactado: precio,
        }),
      ).toContain('precioBaseHoraPactado');
    },
  );

  it('el mensaje del rechazo esta en español', async () => {
    const dto = plainToInstance(CreateServiceDto, {
      ...CUERPO_VALIDO,
      precioBaseHoraPactado: -5,
    });
    const [error] = await validate(dto);
    expect(Object.values(error.constraints ?? {})).toContain(
      'El precio por hora debe ser mayor que cero',
    );
  });
});

describe('precio por hora al editar un servicio', () => {
  it('acepta un precio positivo', async () => {
    expect(
      await propiedadesConError(UpdateServiceDto, {
        precioBaseHoraPactado: 3500,
      }),
    ).toEqual([]);
  });

  it('puede no venir: editar otra cosa no toca el precio', async () => {
    expect(
      await propiedadesConError(UpdateServiceDto, { notas: 'solo una nota' }),
    ).toEqual([]);
  });

  it.each([0, -1, -3000])('rechaza %p', async (precio) => {
    expect(
      await propiedadesConError(UpdateServiceDto, {
        precioBaseHoraPactado: precio,
      }),
    ).toContain('precioBaseHoraPactado');
  });
});

import { BadRequestException, ValidationPipe } from '@nestjs/common';
import {
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { opcionesDeValidacion } from './mensajes-de-validacion';

enum Razon {
  A = 'a',
  B = 'b',
}

class Hijo {
  @IsInt()
  cantidad: number;
}

class Dto {
  @IsString()
  @MinLength(3)
  motivo: string;

  @IsOptional()
  @IsEnum(Razon)
  reason?: Razon;

  @IsOptional()
  @MaxLength(5, { message: 'Las notas no pueden pasar de 5 caracteres' })
  notas?: string;

  @IsOptional()
  @Matches(/^[A-Z]{3}-secreto$/)
  codigo?: string;

  @IsOptional()
  @Max(10)
  tope?: number;

  @IsOptional()
  @IsNotEmpty()
  nombre?: string;

  @IsOptional()
  @IsString({ each: true })
  etiquetas?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => Hijo)
  items?: Hijo[];
}

async function mensajes(cuerpo: object): Promise<string[]> {
  const pipe = new ValidationPipe(opcionesDeValidacion());
  try {
    await pipe.transform(cuerpo, { type: 'body', metatype: Dto });
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestException);
    const respuesta = (error as BadRequestException).getResponse() as {
      message: string[];
    };
    return respuesta.message;
  }
  throw new Error('la validacion deberia haber fallado');
}

describe('mensajes de validacion en español', () => {
  it('traduce los errores de fabrica con el nombre del campo', async () => {
    const lista = await mensajes({ motivo: 5 });
    expect(lista).toEqual(
      expect.arrayContaining([
        'El campo motivo debe ser un texto',
        'El campo motivo debe tener al menos 3 caracteres',
      ]),
    );
  });

  it('un campo de mas ya no sale como "property x should not exist"', async () => {
    const lista = await mensajes({ motivo: 'abc', intruso: 1 });
    expect(lista).toEqual(['El campo intruso no está permitido']);
  });

  it('un enum conserva los valores permitidos', async () => {
    const lista = await mensajes({ motivo: 'abc', reason: 'z' });
    expect(lista).toEqual([
      'El campo reason debe ser uno de estos valores: a, b',
    ]);
  });

  it('respeta los mensajes que el DTO ya trae en español', async () => {
    const lista = await mensajes({ motivo: 'abc', notas: 'demasiado largo' });
    expect(lista).toEqual(['Las notas no pueden pasar de 5 caracteres']);
  });

  it('no filtra el patron de una expresion regular ni el valor recibido', async () => {
    const lista = await mensajes({ motivo: 'abc', codigo: 'valor-ajeno-777' });
    const texto = lista.join(' ');
    expect(texto).toBe('El campo codigo no tiene un formato válido');
    expect(texto).not.toContain('secreto');
    expect(texto).not.toContain('valor-ajeno-777');
  });

  it('traduce limites, vacios y errores por elemento', async () => {
    const lista = await mensajes({
      motivo: 'abc',
      tope: 99,
      nombre: '',
      etiquetas: [1],
    });
    expect(lista).toEqual(
      expect.arrayContaining([
        'El campo tope no puede ser mayor que 10',
        'El campo nombre no puede estar vacío',
        'Cada valor de etiquetas debe ser un texto',
      ]),
    );
  });

  it('ubica los errores anidados con su ruta', async () => {
    const lista = await mensajes({
      motivo: 'abc',
      items: [{ cantidad: 'x' }],
    });
    expect(lista).toEqual([
      'El campo items.0.cantidad debe ser un número entero',
    ]);
  });

  it('ningun mensaje queda en ingles', async () => {
    const lista = await mensajes({
      motivo: 5,
      reason: 'z',
      intruso: 1,
      tope: 'x',
      items: [],
    });
    for (const mensaje of lista) {
      expect(mensaje).not.toMatch(/\b(must|should|property)\b/);
    }
  });
});

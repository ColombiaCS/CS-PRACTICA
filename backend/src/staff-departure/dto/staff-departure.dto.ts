import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';

export const MOTIVO_MINIMO_DE_BAJA = 10;

/**
 * Motivo de una baja, una eliminacion o una reactivacion. Es obligatorio y se
 * recorta antes de validar: diez espacios no explican nada. Es lo que la
 * bitacora guarda al lado de quien lo hizo.
 */
export class MotivoDeBajaDto {
  @ApiProperty({
    description: 'Por que se hace (minimo 10 caracteres)',
    example: 'Dejo de trabajar con la agencia y no tiene servicios abiertos',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString({ message: 'El motivo es obligatorio' })
  @MinLength(MOTIVO_MINIMO_DE_BAJA, {
    message: `El motivo debe tener al menos ${MOTIVO_MINIMO_DE_BAJA} caracteres`,
  })
  @MaxLength(2000)
  motivo: string;
}

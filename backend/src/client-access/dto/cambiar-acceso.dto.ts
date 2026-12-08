import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CambiarAccesoDto {
  // Se recorta antes de validar: un motivo hecho solo de espacios no es motivo.
  @ApiProperty({ minLength: 5, maxLength: 500 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(5, { message: 'Escribe el motivo (al menos 5 caracteres)' })
  @MaxLength(500)
  motivo: string;

  /**
   * Solo para revocar: confirma que se corta el acceso aunque el cliente tenga
   * un servicio en curso. Sin ella, el backend responde 409.
   */
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  confirmarServicioEnCurso?: boolean;
}

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsDateString,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  IsEnum,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateServiceDto {
  @ApiProperty()
  @IsNotEmpty()
  @IsUUID()
  empleadaId: string;

  @ApiPropertyOptional({
    description:
      'ID del cliente registrado. Opcional cuando el cliente no está registrado.',
  })
  @IsOptional()
  @IsUUID()
  clienteId?: string;

  @ApiPropertyOptional({
    description: 'Nombre libre del cliente cuando no está registrado',
  })
  @IsOptional()
  @IsString()
  @MaxLength(120, {
    message: 'El nombre del cliente no puede pasar de 120 caracteres',
  })
  clienteNombreLibre?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  jefeId?: string;

  @ApiProperty({ enum: ['efectivo', 'tarjeta', 'transferencia'] })
  @IsNotEmpty()
  @IsEnum(['efectivo', 'tarjeta', 'transferencia'])
  metodoPago: 'efectivo' | 'tarjeta' | 'transferencia';

  /**
   * Horas pactadas. En un servicio indefinido es solo la estimacion inicial
   * para reservar agenda: las horas reales se cuentan al finalizar.
   */
  @ApiProperty({ minimum: 0.5, maximum: 24 })
  @IsNotEmpty()
  @IsNumber()
  @Min(0.5)
  @Max(24)
  duracionPactadaHoras: number;

  @ApiPropertyOptional({
    description:
      'Duracion abierta: las horas se cuentan al finalizar y se redondean hacia arriba a partir de los 15 minutos',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  duracionIndefinida?: boolean;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsNumber()
  @Min(-90, { message: 'La latitud debe estar entre -90 y 90' })
  @Max(90, { message: 'La latitud debe estar entre -90 y 90' })
  ubicacionClienteLat?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsNumber()
  @Min(-180, { message: 'La longitud debe estar entre -180 y 180' })
  @Max(180, { message: 'La longitud debe estar entre -180 y 180' })
  ubicacionClienteLng?: number | null;

  // Un precio de cero o negativo da un servicio que no cobra, o que resta al
  // total: se rechaza aqui y no en el calculo.
  @ApiProperty({ minimum: 0.01 })
  @IsNotEmpty()
  @IsNumber()
  @IsPositive({ message: 'El precio por hora debe ser mayor que cero' })
  precioBaseHoraPactado: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  // Sin tope, una nota de 100 KB se guardaba y el historial la pintaba entera.
  @MaxLength(2000, { message: 'Las notas no pueden pasar de 2000 caracteres' })
  notas?: string;

  @ApiPropertyOptional({
    description: 'Fecha y hora para servicio programado',
    example: '2026-08-21T18:00:00.000Z',
  })
  @IsOptional()
  @IsDateString({}, { message: 'La fecha programada no es válida' })
  fechaProgramada?: Date | string;

  @ApiPropertyOptional({
    description: 'Tipo de agenda',
    enum: ['inmediato', 'programado'],
    default: 'inmediato',
  })
  @IsOptional()
  @IsEnum(['inmediato', 'programado'])
  tipoAgenda?: 'inmediato' | 'programado';

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  presetLocationId?: string;
}

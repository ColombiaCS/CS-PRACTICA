import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class CreateApartmentDto {
  @ApiProperty({
    description: 'Nombre publico del apartamento',
    example: 'Montecarlo 204',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  nombre: string;

  @ApiPropertyOptional({
    description: 'Direccion fisica del apartamento',
    example: 'Av. Principal 123',
  })
  @IsString()
  @IsOptional()
  @MaxLength(500)
  direccion?: string;

  @ApiPropertyOptional({
    description: 'Notas visibles para identificar el apartamento',
    example: 'Torre B, segundo piso',
  })
  @IsString()
  @IsOptional()
  // Texto libre que se pinta en la lista: sin tope entraban notas de 100 KB.
  @MaxLength(2000)
  descripcion?: string;

  @ApiPropertyOptional({
    description: 'Latitud de la ubicacion',
    example: 19.432608,
  })
  @IsNumber()
  @IsOptional()
  ubicacionLat?: number;

  @ApiPropertyOptional({
    description: 'Longitud de la ubicacion',
    example: -99.133209,
  })
  @IsNumber()
  @IsOptional()
  ubicacionLng?: number;
}

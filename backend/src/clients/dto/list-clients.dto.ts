import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import {
  ESTADOS_DE_ACCESO,
  EstadoDeAcceso,
} from '../../client-access/acceso-del-cliente.constants';

export class ListClientsDto {
  @ApiPropertyOptional({ description: 'Filtro por nombre' })
  @IsString()
  @IsOptional()
  readonly search?: string;

  @ApiPropertyOptional({ description: 'Máximo de resultados', default: 50 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  @IsOptional()
  readonly limit?: number;

  @ApiPropertyOptional({ description: 'Desplazamiento', default: 0 })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @IsOptional()
  readonly offset?: number;

  @ApiPropertyOptional({
    description: 'Filtro por estado de acceso (solo cuentas web)',
    enum: ESTADOS_DE_ACCESO,
  })
  @IsIn(ESTADOS_DE_ACCESO)
  @IsOptional()
  readonly acceso?: EstadoDeAcceso;
}

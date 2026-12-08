import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import {
  ESTADOS_DE_ACCESO,
  EstadoDeAcceso,
} from '../acceso-del-cliente.constants';

export class ListarSolicitudesDto {
  @ApiPropertyOptional({ enum: ESTADOS_DE_ACCESO, default: 'en_espera' })
  @IsOptional()
  @IsIn(ESTADOS_DE_ACCESO)
  estado?: EstadoDeAcceso;

  @ApiPropertyOptional({ default: 50, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number;
}

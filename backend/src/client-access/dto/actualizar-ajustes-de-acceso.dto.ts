import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional } from 'class-validator';
import { MODOS_DE_ACCESO, ModoDeAcceso } from '../acceso-del-cliente.constants';

export class ActualizarAjustesDeAccesoDto {
  @ApiPropertyOptional({ enum: MODOS_DE_ACCESO })
  @IsOptional()
  @IsIn(MODOS_DE_ACCESO)
  modo?: ModoDeAcceso;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  listaDeEsperaAbierta?: boolean;
}

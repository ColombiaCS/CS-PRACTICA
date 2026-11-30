import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import {
  RESPUESTAS_DE_ENCUESTA,
  type RespuestaDeEncuesta,
} from '../encuesta-de-viaje';

export class TripSurveyDto {
  @ApiProperty({ enum: RESPUESTAS_DE_ENCUESTA })
  @IsIn(RESPUESTAS_DE_ENCUESTA, { message: 'La vestimenta es bien o mal' })
  vestimenta: RespuestaDeEncuesta;

  @ApiProperty({ enum: RESPUESTAS_DE_ENCUESTA })
  @IsIn(RESPUESTAS_DE_ENCUESTA, { message: 'El trato es bien o mal' })
  trato: RespuestaDeEncuesta;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(500)
  comentario?: string;
}

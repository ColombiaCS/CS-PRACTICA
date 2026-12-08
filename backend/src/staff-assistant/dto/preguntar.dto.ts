import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PANTALLAS } from '../conocimiento/pantallas';

export const MAX_TURNOS_DE_HISTORIAL = 6;

export class TurnoDelHistorialDto {
  @IsIn(['usuario', 'asistente'])
  rol: 'usuario' | 'asistente';

  @IsString()
  @MaxLength(1200)
  texto: string;
}

export class PreguntarDto {
  @IsString()
  @Length(2, 500)
  pregunta: string;

  /** Ultimos turnos de la conversacion; el servidor los vuelve a sanear. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_TURNOS_DE_HISTORIAL)
  @ValidateNested({ each: true })
  @Type(() => TurnoDelHistorialDto)
  historial?: TurnoDelHistorialDto[];

  /** Id de pantalla del catalogo desde la que se pregunta. */
  @IsOptional()
  @IsString()
  @IsIn(PANTALLAS.map((p) => p.id))
  pantalla?: string;
}

export class ValorarConsultaDto {
  @IsBoolean()
  util: boolean;
}

export class ListarConsultasDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limite?: number;
}

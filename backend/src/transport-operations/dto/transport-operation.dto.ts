import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsLatitude,
  IsLongitude,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class UpdateTransportSettingDto {
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  externalLocationFee: number;
}

/**
 * El área que se atiende. Va en su propio DTO y su propio endpoint porque no
 * es una tarifa: cambiarla decide qué clientes existen y cuáles se rechazan
 * antes de cotizarles nada.
 */
export class UpdateCoverageAreaDto {
  @IsString() @Length(2, 80) coverageCity: string;
  @Type(() => Number) @IsLatitude() coverageCenterLat: number;
  @Type(() => Number) @IsLongitude() coverageCenterLng: number;
  /*
   * El tope de 500 km es el mismo que el CHECK de la tabla. Un radio mayor
   * dejaria de ser un area de cobertura para ser medio pais, que es justo lo
   * que esto viene a impedir.
   */
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(500)
  coverageRadiusKm: number;
}

export class SavePresetLocationDto {
  @IsString() @Length(1, 80) name: string;
  @IsString() @Length(1, 240) address: string;
  @Type(() => Number) @IsLatitude() latitude: number;
  @Type(() => Number) @IsLongitude() longitude: number;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) sortOrder?: number;
  /** Cargo de transporte al cliente por ir a este lugar; 0 es sin cargo. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100000)
  transportCharge?: number;
  /**
   * Radio en metros dentro del cual un pin del cliente se cobra como este
   * lugar. 0 desactiva el cobro por cercania de este lugar.
   */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(2000)
  radiusM?: number;
}

/** Vetar o quitar el veto de un lugar: el motivo no es opcional. */
export class VetoLocationDto {
  @IsString() @MinLength(10) @MaxLength(240) motivo: string;
}

/** Una zona con precio de traslado. */
export class SaveZoneDto {
  @IsString() @MinLength(2) @MaxLength(80) nombre: string;
  @Type(() => Number) @IsNumber() @Min(-90) @Max(90) centroLat: number;
  @Type(() => Number) @IsNumber() @Min(-180) @Max(180) centroLng: number;
  /** Radio en metros alrededor del centro. */
  @Type(() => Number) @IsInt() @Min(50) @Max(50000) radioM: number;
  @Type(() => Number) @IsNumber() @Min(0) @Max(100000) precio: number;
  @IsOptional() @Type(() => Number) @IsInt() prioridad?: number;
  @IsOptional() @IsBoolean() activa?: boolean;
}

/** Carga en bloque de la lista de zonas: crea las nuevas y actualiza por nombre. */
export class ImportZonesDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(300)
  @ValidateNested({ each: true })
  @Type(() => SaveZoneDto)
  zonas: SaveZoneDto[];
}

import { Type } from 'class-transformer';
import {
  IsNumber,
  IsOptional,
  IsString,
  Length,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreateDebtDto {
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  amount: number;

  @IsString()
  @Length(2, 300)
  description: string;
}

export class CreateDebtPaymentDto {
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  amount: number;

  @IsOptional()
  @IsString()
  @Length(1, 300)
  note?: string;
}

/**
 * Correccion de una deuda: importe y/o descripcion, siempre con motivo.
 * El importe no puede quedar por debajo de lo ya abonado (lo valida el servicio).
 */
export class UpdateDebtDto {
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  amount?: number;

  @IsOptional()
  @IsString()
  @Length(2, 300)
  description?: string;

  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  reason: string;
}

import { Type } from 'class-transformer';
import {
  IsNumber,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

/**
 * Ajuste manual con signo sobre el corte de una modelo: positivo a su favor,
 * negativo en su contra. Los bonos y los pagos hechos por fuera son un ajuste
 * mas. El motivo es obligatorio y queda en la bitacora.
 */
export class CreateAdjustmentDto {
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(-1_000_000)
  @Max(1_000_000)
  amount: number;

  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  reason: string;
}

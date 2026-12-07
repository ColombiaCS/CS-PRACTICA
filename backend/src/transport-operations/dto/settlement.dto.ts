import { Type } from 'class-transformer';
import {
  IsDateString,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  MinLength,
  MaxLength,
} from 'class-validator';

export class CashPaymentDto {
  @IsUUID() employeeId: string;
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  amount: number;
  @IsOptional() @IsString() @Length(1, 240) note?: string;
}
/** Motivo del deshacer: obligatorio para que el historial explique el cambio. */
export class RevertCashPaymentDto {
  @IsString() @MinLength(10) @MaxLength(2000) reason: string;
}
const SOLO_FECHA = {
  message: 'La fecha debe tener el formato AAAA-MM-DD',
};
export class SettlementPeriodDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/, SOLO_FECHA) startDate: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/, SOLO_FECHA) endDate: string;
}
export class DriverReportQueryDto extends SettlementPeriodDto {
  @IsUUID() driverId: string;
}

/**
 * Motivo por el que se reabre una semana ya pagada de un chofer.
 *
 * Se exige, igual que en el de la modelo: deshacer suelta los viajes para que
 * la siguiente liquidacion los recoja, y sin motivo escrito es indistinguible
 * de un descuadre.
 */
export class DeshacerLiquidacionDto {
  @IsDateString()
  startDate: string;

  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  motivo: string;
}

/**
 * Ajuste manual al pago de un chofer: a su favor (positivo) o en contra
 * (negativo). Cubre los bonos y los pagos hechos por fuera; el motivo es
 * obligatorio y queda en la bitacora.
 */
export class AjusteDeChoferDto {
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

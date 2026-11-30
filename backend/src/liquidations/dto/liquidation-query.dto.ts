import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsDate, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { finDelDia, inicioDelDia } from '../../common/dias-del-negocio';

export class LiquidationPeriodQueryDto {
  @ApiPropertyOptional({ format: 'date-time' })
  @Transform(({ value }: { value: unknown }) => inicioDelDia(value))
  @IsDate()
  startDate: Date;

  @ApiPropertyOptional({ format: 'date-time' })
  @Transform(({ value }: { value: unknown }) => finDelDia(value))
  @IsDate()
  endDate: Date;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  employeeId?: string;
}

/**
 * Confirmacion del corte semanal: ademas del periodo, el porcentaje de la paga
 * que se destina a liquidar la deuda de la empleada (0 la deja intacta).
 */
export class ConfirmWeeklySettlementDto extends LiquidationPeriodQueryDto {
  @ApiPropertyOptional({ minimum: 0, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  porcentajeADeuda?: number;
}

import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

import { LiquidationPeriodQueryDto } from './liquidation-query.dto';

/**
 * Deshacer la liquidacion semanal ya confirmada de una empleada.
 *
 * Hereda el periodo porque el corte se identifica por (empleada, semana), igual
 * que al confirmarlo: no hay un id que la pantalla conozca de antemano.
 */
export class UndoSettlementDto extends LiquidationPeriodQueryDto {
  /**
   * Por que se deshizo. Obligatorio (10 caracteres o mas, como el resto de las
   * correcciones de dinero): queda en el historial y en el asiento de auditoria.
   */
  @ApiProperty({ minLength: 10 })
  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  reason: string;
}

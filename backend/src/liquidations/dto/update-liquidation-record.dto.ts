import { OmitType, PartialType } from '@nestjs/mapped-types';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { CreateLiquidationRecordDto } from './create-liquidation-record.dto';

export class UpdateLiquidationRecordDto extends PartialType(
  OmitType(CreateLiquidationRecordDto, ['employeeId'] as const),
) {
  /** Por que se corrige el registro; queda en el asiento de auditoria. */
  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  reason: string;
}

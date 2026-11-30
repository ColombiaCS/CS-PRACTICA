import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

/** Estados que un humano puede poner a un comprobante para llevar el control. */
export const ESTADOS_MARCABLES = [
  'DUPLICADO',
  'REBOTADO',
  'RECHAZADO',
] as const;
export type EstadoMarcable = (typeof ESTADOS_MARCABLES)[number];

export class MarkReceiptDto {
  @ApiProperty({ enum: ESTADOS_MARCABLES })
  @IsIn(ESTADOS_MARCABLES, {
    message: 'El estado debe ser DUPLICADO, REBOTADO o RECHAZADO',
  })
  estado: EstadoMarcable;

  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(300)
  nota?: string;
}

import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import {
  ESTADOS_DE_DUPLICADO,
  type EstadoDeDuplicado,
} from '../entities/receipt-duplicate-incident.entity';

export class ResolveDuplicateDto {
  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(300)
  nota?: string;
}

export class ListDuplicatesQueryDto {
  @ApiPropertyOptional({ enum: ESTADOS_DE_DUPLICADO })
  @IsOptional()
  @IsIn(ESTADOS_DE_DUPLICADO)
  estado?: EstadoDeDuplicado;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  clienteId?: string;
}

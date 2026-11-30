import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class UpdatePhoneDto {
  @ApiProperty({ example: '442 123 4567' })
  @IsString()
  @MinLength(8)
  @MaxLength(25)
  telefono: string;
}

export class VerifyPhoneDto {
  @ApiProperty({ example: '123456' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @Matches(/^\d{6}$/, { message: 'El código tiene seis dígitos' })
  codigo: string;
}

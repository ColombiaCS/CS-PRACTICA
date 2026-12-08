import {
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

export class ConfirmReceiptCepDto {
  /** Va esta o `numeroReferencia`: no todos los bancos muestran la clave. */
  @ValidateIf(
    (dto: ConfirmReceiptCepDto) =>
      (!dto.numeroReferencia && !dto.folio) || dto.claveRastreo !== undefined,
  )
  @IsString({ message: 'Indica la clave de rastreo o el número de referencia' })
  @MaxLength(100)
  @Matches(/^[A-Za-z0-9-]+$/)
  claveRastreo?: string;

  /** Referencia numerica del SPEI, de hasta siete digitos. */
  @ValidateIf(
    (dto: ConfirmReceiptCepDto) =>
      (!dto.claveRastreo && !dto.folio) || dto.numeroReferencia !== undefined,
  )
  @Matches(/^\d{1,7}$/, {
    message: 'El número de referencia son de uno a siete dígitos',
  })
  numeroReferencia?: string;

  /**
   * Solo entre cuentas del mismo banco, donde no hay CEP: quien confirma vio
   * el abono en la cuenta.
   */
  @IsOptional()
  @Matches(/^[A-Za-z0-9-]{4,30}$/)
  folio?: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  fechaTransferencia: string;

  @IsString()
  @MaxLength(100)
  bancoOrigen: string;

  @IsUUID()
  cuentaDestinoId: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  monto: number;
}

import {
  IsDateString,
  IsIn,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  Validate,
  ValidatorConstraint,
  type ValidatorConstraintInterface,
} from 'class-validator';

/** Multiplos de 0.25, comparados en centesimas para no depender del flotante. */
@ValidatorConstraint({ name: 'multiploDeUnCuarto', async: false })
export class MultiploDeUnCuarto implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return typeof value === 'number' && Math.round(value * 100) % 25 === 0;
  }

  defaultMessage(): string {
    return 'Las horas van en multiplos de 0.25';
  }
}

export class AdminServiceReasonDto {
  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  reason: string;
}

export class HardDeleteServiceDto extends AdminServiceReasonDto {
  @IsString()
  confirmation: string;
}

/**
 * Correccion administrativa de un servicio. Todo es opcional salvo el motivo:
 * solo viaja lo que el admin quiere cambiar, y al menos un campo tiene que
 * venir (lo comprueba el servicio, que tambien valida contra lo ya guardado).
 *
 * Las horas pactadas van en multiplos de 0.25: es la granularidad con la que se
 * cobra y se agenda un servicio.
 */
export class CorregirServicioDto extends AdminServiceReasonDto {
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.25)
  @Max(24)
  @Validate(MultiploDeUnCuarto)
  duracionPactadaHoras?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive({ message: 'El precio por hora debe ser mayor que cero' })
  @Max(1_000_000)
  precioBaseHoraPactado?: number;

  @IsOptional()
  @IsIn(['efectivo', 'tarjeta', 'transferencia'])
  metodoPago?: 'efectivo' | 'tarjeta' | 'transferencia';

  /** Porcentaje de la base que no se cobra; el importe lo calcula el trigger. */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  descuentoClientePorcentaje?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1_000_000)
  customerTransportCharge?: number;

  @IsOptional()
  @IsDateString()
  horaInicioServicio?: string;

  @IsOptional()
  @IsDateString()
  horaFinServicio?: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(99)
  duracionFinalHoras?: number;
}

/**
 * Cambio entre los dos estados finales. Reabrir un servicio hacia pendiente,
 * agendado o en curso no existe: el dinero y los recursos ya se liberaron.
 */
export class CambiarEstadoFinalDto extends AdminServiceReasonDto {
  @IsIn(['cancelado', 'finalizado'])
  estado: 'cancelado' | 'finalizado';

  /** Solo al pasar a finalizado: sin horas reales no hay con que cobrar. */
  @IsOptional()
  @IsDateString()
  horaInicioServicio?: string;

  @IsOptional()
  @IsDateString()
  horaFinServicio?: string;
}

export class CorregirExtraDto extends AdminServiceReasonDto {
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive({ message: 'El precio del extra debe ser mayor que cero' })
  @Max(1_000_000)
  precioCobrado?: number;

  @IsOptional()
  @IsIn(['tarjeta', 'transferencia', 'efectivo'])
  metodoPago?: 'tarjeta' | 'transferencia' | 'efectivo';
}

export class CorregirExtensionDto extends AdminServiceReasonDto {
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.25)
  @Max(12)
  @Validate(MultiploDeUnCuarto)
  horasAgregadas?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive({ message: 'El monto de la extension debe ser mayor que cero' })
  @Max(1_000_000)
  montoAgregado?: number;
}

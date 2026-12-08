import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class CreateGroupRequestDto {
  @IsUUID()
  clientId: string;

  @IsOptional()
  @IsUUID()
  initialEmployeeId?: string;

  @IsOptional()
  @IsUUID()
  bookingSessionId?: string;
}

/** Solicitud grupal a partir de una conversacion del chat web. */
export class CreateGroupRequestFromConversationDto {
  @IsUUID()
  conversationId: string;
}

export class UpdateGroupRequestDto {
  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(24)
  durationHours?: number;

  @IsOptional()
  @IsEnum(['efectivo', 'tarjeta', 'transferencia'])
  paymentMethod?: 'efectivo' | 'tarjeta' | 'transferencia';

  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  locationLat?: number;

  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  locationLng?: number;

  @IsOptional()
  @IsString()
  @MaxLength(240)
  locationReference?: string;
}

export class ReserveGroupSelectionDto {
  @IsArray()
  @ArrayMinSize(2)
  @IsUUID('4', { each: true })
  employeeIds: string[];

  @IsOptional()
  @IsInt()
  @Min(0)
  catalogVersion?: number;

  @IsOptional()
  @IsEnum(['cliente', 'jefe'])
  selectedBy?: 'cliente' | 'jefe';
}

export class TransportUnitDto {
  @IsInt()
  @Min(1)
  unitNumber: number;

  @IsEnum(['ida', 'regreso'])
  direction: 'ida' | 'regreso';

  @IsEnum(['chofer', 'uber'])
  provider: 'chofer' | 'uber';

  @IsArray()
  @ArrayMinSize(1)
  @IsUUID('4', { each: true })
  employeeIds: string[];
}

export class ConfirmGroupQuoteDto {
  @IsUUID()
  responsibleEmployeeId: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TransportUnitDto)
  transportUnits: TransportUnitDto[];
}

export class StartGroupServiceDto {
  /**
   * El jefe confirma la advertencia de un pin junto a un lugar vetado. Sin ella,
   * iniciar ese grupo responde 409.
   */
  @IsOptional()
  @IsBoolean()
  confirmarUbicacionVetada?: boolean;
}

export class ConfigureGroupTransportDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => TransportUnitDto)
  transportUnits: TransportUnitDto[];

  /** Acepta que el cambio deje dinero a favor del cliente (reembolso pendiente). */
  @IsOptional()
  @IsBoolean()
  confirmarSaldoAFavor?: boolean;
}

export class RegisterGroupPaymentDto {
  @IsNumber()
  @Min(0.01)
  amount: number;

  @IsOptional()
  @IsUUID()
  receiptValidationId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  fingerprint?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string;
}

export class ReviewReceiptDto {
  @IsIn(['aprobado', 'rechazado'])
  decision: 'aprobado' | 'rechazado';

  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

/** Anulacion de un pago grupal aplicado: el motivo queda en la auditoria. */
export class VoidGroupPaymentDto {
  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  reason: string;
}

/** Cierre de un reembolso pendiente: devuelto al cliente o descartado con motivo. */
export class ResolveGroupRefundDto {
  @IsIn(['pagado', 'descartado'])
  estado: 'pagado' | 'descartado';

  @IsOptional()
  @IsString()
  @MaxLength(300)
  nota?: string;
}

export class AddGroupParticipantDto {
  @IsUUID()
  employeeId: string;

  @IsOptional()
  @IsBoolean()
  needsNewTransport?: boolean;

  @IsOptional()
  @IsEnum(['chofer', 'uber'])
  transportProvider?: 'chofer' | 'uber';
}

export class RemoveGroupParticipantDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  reason: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  manualTransportCharge?: number;

  /**
   * Con el servicio en curso cobra solo las horas que estuvo, en vez del
   * subtotal completo (que es lo normal).
   */
  @IsOptional()
  @IsBoolean()
  prorratear?: boolean;

  /** Acepta que el retiro deje dinero a favor del cliente (reembolso pendiente). */
  @IsOptional()
  @IsBoolean()
  confirmarSaldoAFavor?: boolean;
}

/** Deshacer una ampliacion de horas que el cliente no pago. */
export class RevertPendingDurationDto {
  /** Acepta que revertir deje dinero a favor del cliente (reembolso pendiente). */
  @IsOptional()
  @IsBoolean()
  confirmarSaldoAFavor?: boolean;
}

export class ChangeGroupResponsibleDto {
  @IsUUID()
  employeeId: string;
}

export class ChangeGroupDurationDto {
  @IsNumber()
  @Min(1)
  @Max(24)
  durationHours: number;

  /** Acepta que bajar las horas deje dinero a favor del cliente (reembolso pendiente). */
  @IsOptional()
  @IsBoolean()
  confirmarSaldoAFavor?: boolean;
}

export class ManualTransportChargeDto {
  @IsNumber()
  @Min(0.01)
  amount: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  reason: string;
}

export class GroupRequestMessageDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(4000)
  message: string;
}

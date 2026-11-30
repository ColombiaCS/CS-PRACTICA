import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  CHALLENGE_METRICS,
  CHALLENGE_PARTICIPANT_TYPES,
  ChallengeMetric,
  ChallengeParticipantType,
} from '../entities/challenge.entity';

export class CreateChallengeDto {
  @IsString() @MinLength(3) @MaxLength(160) title: string;

  @IsIn(CHALLENGE_PARTICIPANT_TYPES)
  participantType: ChallengeParticipantType;

  @IsIn(CHALLENGE_METRICS)
  metric: ChallengeMetric;

  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(20)
  @IsUUID('4', { each: true })
  participantIds: string[];

  @IsOptional() @IsDateString() startsAt?: string;

  @IsDateString() endsAt: string;

  /**
   * Lo que el personal tiene que cumplir para desbloquear el reto. Solo el
   * admin puede ponerlas; con condiciones el reto pide desbloqueo.
   */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MinLength(3, { each: true })
  @MaxLength(300, { each: true })
  conditions?: string[];

  /** Para retos de choferes: encuestas de fin de viaje que deben contestar. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  metaEncuestas?: number;
}

export class MarkConditionDto {
  @IsOptional() cumplida?: boolean;
}
